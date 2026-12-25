'use strict';

window.nsPosCredit=(()=>{
    const {element,action,field,select,pagedTable,errorIf,formDialog}=window.nsPosTools;
    const money=value=>Number(value).toFixed(2);
    const cents=value=>Math.round(Number(value||0)*100);
    const clock=new Intl.DateTimeFormat('en-LK',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Colombo'});
    const headers=['Invoice','Date','Customer','Contact number','Invoice total','Payments received',
        'Returns applied to credit','Refund payable','Outstanding'];

    function phoneNumber(value) {
        const input=String(value??'').trim();
        if(!input) return '';
        if(input.length>40||!/^\+?[0-9 ()-]+$/.test(input)) return null;
        const digits=input.replace(/\D/g,'');
        if(!input.startsWith('+')&&/^0[1-9][0-9]{8}$/.test(digits)) return '94'+digits.slice(1);
        return /^94[1-9][0-9]{8}$/.test(digits)?digits:null;
    }

    function amounts(sale) {
        const payments=sale.config?.ns_credit_payments||[];
        const paid=cents(sale.received)+payments.reduce((sum,entry)=>sum+cents(entry.amount),0);
        const returns=sale.config?.ns_returns||[];
        const creditApplied=returns.reduce((sum,entry)=>sum+cents(entry.credit_applied),0);
        const refundPayable=returns.reduce((sum,entry)=>sum+(entry.refund_status==='paid'?0:cents(entry.cash_refund)),0);
        return {paid:paid/100,creditApplied:creditApplied/100,refundPayable:refundPayable/100,
            outstanding:Math.max(0,cents(sale.total)-paid-creditApplied)/100};
    }

    function contact(sale) {
        const phone=phoneNumber(sale.config?.ns_customer_phone);
        return phone?'+'+phone:'';
    }

    function row(sale) {
        const balances=amounts(sale);
        return [sale.number,clock.format(new Date(sale.created_at)),sale.customer,contact(sale),
            Number(sale.total),balances.paid,balances.creditApplied,balances.refundPayable,balances.outstanding];
    }

    async function list({date,live=()=>true}={}) {
        const sales=[];
        for(let offset=0;live();offset+=500) {
            let query=sb.from('pos_sales').select('id,number,created_at,customer,total,received,config')
                .eq('payment','Credit');
            if(date) query=query.gte('created_at',date.start).lt('created_at',date.end);
            const page=errorIf(await query.order('created_at',{ascending:false}).order('id').range(offset,offset+499));
            sales.push(...page);
            if(page.length<500) break;
        }
        return sales;
    }

    function matches(sale,term,status) {
        const outstanding=amounts(sale).outstanding;
        if((status==='open'&&!outstanding)||(status==='settled'&&outstanding)) return false;
        return [sale.number,sale.customer,contact(sale)].some(value=>String(value??'').toLocaleLowerCase().includes(term))
            || /\d{3}/.test(term)&&contact(sale).slice(3).includes(term.replace(/^0/,''));
    }

    function statuses() {
        return select([['Outstanding','open'],['Settled','settled'],['All credit invoices','all']]);
    }

    function paymentDialog(sale,currency,refresh) {
        const max=amounts(sale).outstanding;
        const amount=element('input');
        amount.type='number';amount.min='.01';amount.max=String(max);amount.step='.01';amount.required=true;
        const method=select([['Cash','Cash'],['Card','Card'],['Bank','Bank']]);
        const note=element('input');note.maxLength=500;
        const requestId=crypto.randomUUID();
        const {dialog,content,submit}=formDialog('Record payment · Invoice '+sale.number,async()=>{
            errorIf(await sb.rpc('pos_record_credit_payment',{
                p_sale:sale.id,p_payment_id:requestId,p_amount:amount.valueAsNumber,p_method:method.value,p_note:note.value.trim()
            }));
            nsNotify('Credit payment recorded.');
            await refresh();
        });
        submit.textContent='Record payment';
        content.append(element('p',sale.customer+' · Outstanding '+currency+' '+money(max)),
            field('Amount received',amount),field('Payment method',method),field('Reference or note (optional)',note));
        document.body.append(dialog);
        dialog.showModal();
    }

    function historyDialog(sale,currency,refresh) {
        const {table,refundMethodLabel,refundPaymentDialog}=window.nsPosTools;
        const dialog=element('dialog',undefined,'pos-dialog ns-pos-dialog');
        const title='Credit history · Invoice '+sale.number;
        dialog.setAttribute('aria-label',title);
        const balances=amounts(sale);
        const payments=(sale.config?.ns_credit_payments||[]).map(entry=>[
            clock.format(new Date(entry.at)),entry.method,currency+' '+money(entry.amount),entry.note||''
        ]);
        const returns=(sale.config?.ns_returns||[]).map(entry=>[
            clock.format(new Date(entry.created_at)),currency+' '+money(entry.credit_applied),
            currency+' '+money(entry.cash_refund),refundMethodLabel(entry),
            entry.refund_paid_at?clock.format(new Date(entry.refund_paid_at)):'',
            entry.refund_status==='pending'?action('Pay refund',()=>refundPaymentDialog(sale,entry,currency,async()=>{
                dialog.close();
                await refresh();
            })):null
        ]);
        dialog.append(element('h2',title),element('p',sale.customer+' · '+contact(sale)),
            element('p','Initial payment: '+currency+' '+money(sale.received)),
            element('p','Outstanding: '+currency+' '+money(balances.outstanding)),
            element('h3','Credit payments'),table(['Date','Method','Amount','Reference or note'],payments),
            element('h3','Returns'),table(['Return date','Credit applied','Refund amount','Refund method / status','Paid at',''],returns),
            action('Close',()=>dialog.close()));
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        document.body.append(dialog);
        dialog.showModal();
    }

    async function render(body,{currency,refreshReceipt}) {
        const search=element('input');
        search.type='search';search.placeholder='Name, phone or invoice';
        const status=statuses();
        const filters=element('div',undefined,'pos-filters');
        const state=element('p');state.setAttribute('role','status');
        let sales=[],loadId=0;
        const table=pagedTable([...headers,'Actions'],sale=>{
            const values=row(sale);
            for(let i=4;i<values.length;i++) values[i]=money(values[i]);
            const buttons=element('div',undefined,'pos-action-group');
            if(amounts(sale).outstanding) buttons.append(action('Record payment',()=>paymentDialog(sale,currency,load)));
            buttons.append(action('History',()=>historyDialog(sale,currency,load)));
            return [...values,buttons];
        },'No matching credit invoices.');
        function update() {
            const shown=sales.filter(sale=>matches(sale,search.value.trim().toLocaleLowerCase(),status.value));
            state.textContent=shown.length+' invoice(s) · Outstanding '+currency+' '+money(
                shown.reduce((sum,sale)=>sum+cents(amounts(sale).outstanding),0)/100);
            table.set(shown);
        }
        async function load() {
            const ticket=++loadId;
            const live=()=>body.isConnected&&ticket===loadId;
            state.textContent='Loading credit invoices…';
            try {
                const fresh=await list({live});
                if(!live()) return;
                sales=fresh;
                refreshReceipt?.(fresh);
                update();
            } catch(error) {
                if(live()) state.textContent=error.message;
            }
        }
        filters.append(field('Find credit invoices',search),field('Credit status',status),action('Refresh',load));
        search.oninput=status.onchange=update;
        body.append(element('h1','Credit sales'),filters,state,table.root);
        await load();
    }

    return {phoneNumber,contact,amounts,headers,row,list,matches,statuses,render};
})();
