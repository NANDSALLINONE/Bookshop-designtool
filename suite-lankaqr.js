'use strict';

const nsSuiteLankaQR=(()=>{
    const settingsTable='suite_lankaqr_settings';
    const ordersTable='suite_lankaqr_orders';
    const statuses={pending:'Pending verification',verified:'Payment verified',rejected:'Rejected'};
    const referencePattern=/^[A-Z0-9][A-Z0-9 -]{3,62}[A-Z0-9]$/;
    const format=new Intl.NumberFormat('en-LK');
    const sameReference=value=>value.toUpperCase().replace(/[ -]/g,'');
    const dateFormat=new Intl.DateTimeFormat('en-LK',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Colombo'});

    async function readQrFile(file) {
        if (!['image/png','image/jpeg'].includes(file.type)||file.size>750000) {
            throw Error('Choose the original PNG or JPEG merchant QR image, up to 750 KB.');
        }
        const url=URL.createObjectURL(file);
        try {
            const image=new Image();
            image.src=url;
            await image.decode();
            if (Math.min(image.naturalWidth,image.naturalHeight)<160) throw Error('The QR image is too small. Use the original merchant QR.');
        } finally {URL.revokeObjectURL(url);}
        return new Promise((resolve,reject)=>{
            const reader=new FileReader();
            reader.onload=()=>resolve(reader.result);
            reader.onerror=()=>reject(Error('Could not read the QR image.'));
            reader.readAsDataURL(file);
        });
    }

    function open({user,admin,plans,selectedPlan}) {
        if (document.querySelector('.ns-lankaqr[open]')) return;
        const dialog=document.createElement('dialog');
        dialog.className='studio-dialog ns-payments ns-lankaqr';
        dialog.setAttribute('aria-labelledby','ns-lankaqr-title');
        dialog.innerHTML=`
            <header class="ns-payment-header">
                <h2 id="ns-lankaqr-title">Pay with LankaQR</h2>
                <button type="button" data-close autofocus>Close</button>
            </header>
            <p role="status" data-qr-status></p>
            <form data-order hidden>
                <label>Plan <select name="plan"></select></label>
                <p data-amount></p>
                <p>Scan the merchant QR using a LankaQR-enabled app. Check the merchant name, then pay the exact amount shown. Enter the reference from the completed transaction.</p>
                <figure>
                    <img data-qr alt="LankaQR merchant payment code">
                    <figcaption data-merchant></figcaption>
                </figure>
                <label>Transaction reference <input name="reference" maxlength="64" required autocomplete="off" spellcheck="false"></label>
                <button type="submit" class="p">Submit for verification</button>
                <p>One payment covers one month. N&amp;S verifies the payment and activates the plan manually.</p>
            </form>
            <details data-config hidden>
                <summary>Merchant QR settings</summary>
                <form>
                    <label>Merchant name shown by the payment app <input name="merchant" minlength="2" maxlength="100" required></label>
                    <label>Official merchant QR image <input type="file" name="file" accept="image/png,image/jpeg"></label>
                    <p>Use the static merchant QR issued by Dialog Pay Business. Leave the image field empty to keep the current QR.</p>
                    <label class="ns-qr-checkbox"><input type="checkbox" name="enabled"> Show LankaQR checkout to customers</label>
                    <button type="submit" class="p">Save QR settings</button>
                </form>
            </details>
            <section class="ns-payment-history">
                <header class="ns-payment-header">
                    <h3 data-history-heading>Your LankaQR payments</h3>
                    <button type="button" data-refresh>Refresh</button>
                </header>
                <p data-history-status role="status"></p>
                <ul class="ns-payment-list"></ul>
            </section>`;
        const find=selector=>dialog.querySelector(selector);
        const status=find('[data-qr-status]'),orderForm=find('[data-order]'),config=find('[data-config]');
        const configForm=config.querySelector('form'),entries=find('.ns-payment-list');
        const historyStatus=find('[data-history-status]');
        orderForm.elements.plan.append(...plans.map(plan=>new Option(plan.name,plan.id)));
        orderForm.elements.plan.value=plans.some(plan=>plan.id===selectedPlan)?selectedPlan:plans[0].id;
        let current,historyRequest=0;
        const planOf=id=>plans.find(plan=>plan.id===id);
        const total=()=>find('[data-amount]').textContent='Pay LKR '+format.format(planOf(orderForm.elements.plan.value).price);
        const explain=message=>{status.textContent=message;};
        const disabled=(form,value)=>form.querySelectorAll('input,select,button').forEach(control=>{control.disabled=value;});
        orderForm.elements.plan.onchange=total;
        total();
        find('[data-close]').onclick=()=>dialog.close();
        find('[data-refresh]').onclick=refreshHistory;
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        config.hidden=!admin;
        if (admin) find('[data-history-heading]').textContent='LankaQR verification queue';

        function renderSettings(data) {
            current=data;
            orderForm.hidden=!data?.enabled;
            if (data?.enabled) {
                find('[data-qr]').src=data.qr_image;
                find('[data-merchant]').textContent='Merchant: '+data.merchant_name;
            } else {
                find('[data-qr]').removeAttribute('src');
            }
            if (!admin) return;
            configForm.elements.merchant.value=data?.merchant_name||'';
            configForm.elements.enabled.checked=Boolean(data?.enabled);
            configForm.elements.file.value='';
        }

        async function loadSettings() {
            explain('Checking LankaQR availability…');
            const {data,error}=await sb.from(settingsTable).select('merchant_name,qr_image,enabled').eq('id',1).maybeSingle();
            if (error) throw Error('LankaQR settings are temporarily unavailable.');
            if (!dialog.open) return;
            renderSettings(data);
            explain(data?.enabled?'':admin?'Upload and enable your merchant QR in Merchant QR settings.':'LankaQR is awaiting merchant activation.');
        }

        function reviewButton(text,handler) {
            const button=document.createElement('button');
            button.type='button';
            button.textContent=text;
            button.onclick=handler;
            return button;
        }

        async function review(order,decision,controls) {
            const instruction=decision==='verified'
                ?'Verify only after checking the received LKR '+format.format(order.amount_lkr)+' and reference '+order.transaction_reference+' in the Dialog Pay Business transaction history. Verify this payment and add 30 days of access?'
                :'Reject the submitted reference '+order.transaction_reference+'?';
            if (!window.confirm(instruction)) return;
            controls.forEach(control=>{control.disabled=true;});
            try {
                const {data,error}=await sb.from(ordersTable).update({
                    status:decision,reviewed_by:user.id,reviewed_at:new Date().toISOString()
                }).eq('id',order.id).eq('status','pending').select('id').maybeSingle();
                if (error?.code==='23505') throw Error('That transaction reference has already been verified.');
                if (error||!data) throw Error(error?.message||'Could not update the payment. Refresh and try again.');
                await refreshHistory();
                explain(decision==='verified'?'Payment verified and 30 days of access added.':'Payment rejected.');
            } catch(error) {
                explain(error.message);
            } finally {controls.forEach(control=>{control.disabled=false;});}
        }

        async function refreshHistory() {
            const request=++historyRequest;
            historyStatus.textContent='Loading LankaQR payments…';
            let query=sb.from(ordersTable).select('id,plan,amount_lkr,transaction_reference,status,created_at,profiles(shop,email)');
            if (admin) query=query.order('status',{ascending:true});
            const {data,error}=await query.order('created_at',{ascending:false}).limit(30);
            if (!dialog.open||request!==historyRequest) return;
            if (error) {historyStatus.textContent='Could not load LankaQR payments.';return;}
            entries.replaceChildren();
            for (const order of data||[]) {
                const item=document.createElement('li');
                item.className='ns-payment-entry';
                const details=document.createElement('div');
                const name=document.createElement('strong');
                name.textContent=(planOf(order.plan)?.name||'Plan')+' · LKR '+format.format(order.amount_lkr);
                const ref=document.createElement('small');
                const customer=admin?[order.profiles?.shop,order.profiles?.email].filter(Boolean):[];
                ref.textContent=[...customer,'Ref: '+order.transaction_reference,dateFormat.format(new Date(order.created_at))].join(' · ');
                details.append(name,ref);
                const state=document.createElement('span');
                state.className='ns-payment-state';
                state.dataset.status=order.status;
                state.textContent=statuses[order.status];
                item.append(details,state);
                if (admin&&order.status==='pending') {
                    const controls=[
                        reviewButton('Verify payment',()=>review(order,'verified',controls)),
                        reviewButton('Reject',()=>review(order,'rejected',controls))
                    ];
                    const wrapper=document.createElement('div');
                    wrapper.className='ns-qr-review';
                    wrapper.append(...controls);
                    item.append(wrapper);
                }
                entries.append(item);
            }
            historyStatus.textContent=data?.length?'':'No LankaQR payments yet.';
        }

        orderForm.onsubmit=async event=>{
            event.preventDefault();
            const ref=orderForm.elements.reference.value.trim().toUpperCase().replace(/\s+/g,' ');
            if (!current?.enabled||!referencePattern.test(ref)||sameReference(ref).length<5) {
                explain('Enter the payment app’s transaction reference. Use at least five letters or numbers.');
                return;
            }
            disabled(orderForm,true);
            try {
                const {error}=await sb.from(ordersTable).insert({
                    plan:orderForm.elements.plan.value,transaction_reference:ref
                });
                if (error?.code==='23505') throw Error('This reference is already pending for your account.');
                if (error) throw Error('Could not send the reference. Check your connection and try again.');
                orderForm.elements.reference.value='';
                explain('Reference submitted. Your payment is pending manual verification.');
                await refreshHistory();
            } catch(error) {explain(error.message);}
            finally {disabled(orderForm,false);}
        };
        configForm.onsubmit=async event=>{
            event.preventDefault();
            if (!admin) return;
            const merchant=configForm.elements.merchant.value.trim();
            const file=configForm.elements.file.files[0];
            if (merchant.length<2) {explain('Enter the name shown by the payment app.');return;}
            disabled(configForm,true);
            try {
                const qrImage=file?await readQrFile(file):current?.qr_image;
                if (!qrImage) throw Error('Upload the official merchant QR first.');
                const {data,error}=await sb.from(settingsTable).upsert({
                    id:1,merchant_name:merchant,qr_image:qrImage,enabled:configForm.elements.enabled.checked
                }).select('merchant_name,qr_image,enabled').single();
                if (error) throw Error('Could not save LankaQR settings.');
                renderSettings(data);
                explain(data.enabled?'LankaQR is available to customers.':'LankaQR is hidden from customers.');
            } catch(error) {explain(error.message);}
            finally {disabled(configForm,false);}
        };

        document.body.append(dialog);
        dialog.showModal();
        loadSettings().catch(error=>explain(error.message));
        refreshHistory().catch(()=>{historyStatus.textContent='Could not load LankaQR payments.';});
    }

    return {open};
})();
