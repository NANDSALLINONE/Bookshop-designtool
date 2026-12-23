'use strict';

const nsSuitePayments = (() => {
    const plans = [
        { id: 'studio', name: 'Studio', price: 790,
            features: ['Name stickers, cover pages and shapes', 'PDF export and printing'] },
        { id: 'counter', name: 'Counter', price: 1490,
            features: ['Everything in Studio', 'POS billing, receipts and sales reports'] },
        { id: 'business', name: 'Business', price: 2490,
            features: ['Everything in Counter', 'Inventory and stock controls'] }
    ];
    const destinations = {
        live: 'https://www.payhere.lk/pay/checkout',
        sandbox: 'https://sandbox.payhere.lk/pay/checkout'
    };
    const statuses = {
        awaiting_payment: 'Awaiting payment', pending: 'Pending with PayHere', paid: 'Paid',
        failed: 'Failed', cancelled: 'Cancelled', charged_back: 'Charged back'
    };
    const dates = new Intl.DateTimeFormat('en-LK', { dateStyle: 'medium', timeZone: 'Asia/Colombo' });
    const format = value => new Intl.NumberFormat('en-LK').format(value);
    const referencePattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
    const requiredCheckoutFields = ['merchant_id', 'order_id', 'items', 'amount', 'currency', 'hash',
        'return_url', 'cancel_url', 'notify_url'];

    function element(tag, content, className) {
        const node = document.createElement(tag);
        if (content) node.textContent = content;
        if (className) node.className = className;
        return node;
    }
    function button(label, click) {
        const node = element('button', label);
        node.type = 'button';
        node.addEventListener('click', click);
        return node;
    }
    async function call(body) {
        const {data, error} = await sb.functions.invoke('suite-payments', { body });
        if (!error) return data;
        const detail = await error.context?.json?.().catch(() => null);
        throw new Error(detail?.error || 'Online checkout is temporarily unavailable.');
    }
    function billingField(name, title, autocomplete, type = 'text') {
        const label = element('label', '', 'studio-field');
        const input = element('input');
        input.name = name;
        input.type = type;
        input.autocomplete = autocomplete;
        input.maxLength = 120;
        input.required = true;
        label.append(element('span', title), input);
        return label;
    }
    function postCheckout(config, values) {
        if (!Object.hasOwn(destinations, config.mode)) throw new Error('Online checkout is unavailable.');
        const form = element('form');
        form.hidden = true;
        form.method = 'post';
        form.action = destinations[config.mode];
        const fields = config.fields;
        if (!fields || requiredCheckoutFields.some(key => typeof fields[key] !== 'string' || !fields[key])) {
            throw new Error('The checkout response is incomplete. Please try again.');
        }
        const parameters = {
            ...Object.fromEntries(requiredCheckoutFields.map(key => [key, fields[key]])),
            ...values, country: 'Sri Lanka'
        };
        for (const [name, value] of Object.entries(parameters)) {
            const input = element('input');
            input.type = 'hidden';
            input.name = name;
            input.value = value;
            form.append(input);
        }
        document.body.append(form);
        form.submit();
    }

    function open(user, admin, returned = null) {
        if (document.querySelector('.ns-payments[open]')) return;
        const dialog = element('dialog', '', 'studio-dialog ns-payments');
        const title = element('h2', 'Plans & payments');
        title.id = 'ns-payment-title';
        dialog.setAttribute('aria-labelledby', title.id);
        const close = button('Close', () => dialog.close());
        close.autofocus = true;
        const header = element('header', '', 'ns-payment-header');
        header.append(title, close);
        const modeInfo = element('p', 'Checking checkout availability…', 'ns-payment-message');
        modeInfo.setAttribute('role', 'status');
        const selector = element('fieldset', '', 'ns-payment-plans');
        selector.append(element('legend', 'Choose a plan'));
        const grid = element('div', '', 'ns-payment-plan-grid');
        for (const plan of plans) {
            const card = element('label', '', 'ns-payment-plan');
            const radio = element('input');
            radio.type = 'radio';
            radio.name = 'plan';
            radio.value = plan.id;
            radio.checked = plan.id === 'studio';
            const copy = element('span', '', 'ns-payment-plan-copy');
            const price = element('span', '', 'ns-payment-price');
            price.append(element('strong', 'LKR ' + format(plan.price)), element('span', ' / shop / month'));
            const features = element('ul');
            features.append(...plan.features.map(feature => element('li', feature)));
            copy.append(element('strong', plan.name), price, features);
            card.append(radio, copy);
            grid.append(card);
        }
        selector.append(grid);
        const checkout = element('form');
        checkout.append(selector);
        const billing = element('details', '', 'ns-payment-billing');
        billing.append(element('summary', 'Billing details'));
        const fields = element('div', '', 'ns-payment-field-grid');
        fields.append(
            billingField('first_name', 'First name', 'given-name'),
            billingField('last_name', 'Last name', 'family-name'),
            billingField('email', 'Email', 'email', 'email'),
            billingField('phone', 'Phone number', 'tel', 'tel'),
            billingField('address', 'Address', 'street-address'),
            billingField('city', 'City', 'address-level2')
        );
        fields.querySelector('[name=email]').value = user.email || '';
        billing.append(fields);
        const pay = element('button', 'Continue to PayHere', 'p');
        pay.type = 'submit';
        pay.disabled = true;
        const chargeSummary = element('p', '', 'ns-payment-summary');
        const actions = element('div', '', 'ns-payment-actions');
        actions.append(chargeSummary, button('Pay with LankaQR',()=>{
            nsSuiteLankaQR.open({user,admin,plans,selectedPlan:selected().id});
        }), pay);
        const checkoutStatus = element('p', '', 'ns-payment-message');
        checkoutStatus.setAttribute('role', 'status');
        checkout.append(billing, actions, checkoutStatus);
        checkout.addEventListener('invalid', () => { billing.open = true; }, true);

        const historySection = element('section', '', 'ns-payment-history');
        const historyHeader = element('header', '', 'ns-payment-header');
        const historyTitle = element('h3', admin ? 'Recent payments for all accounts' : 'Your payment history');
        const historyStatus = element('p', '', 'ns-payment-message');
        historyStatus.setAttribute('role', 'status');
        const list = element('ul', '', 'ns-payment-list');
        const refresh = button('Refresh payments', () => refreshPayments());
        historyHeader.append(historyTitle, refresh);
        historySection.append(historyHeader, historyStatus, list);
        dialog.append(header, modeInfo, checkout, historySection);
        document.body.append(dialog);
        dialog.showModal();

        let mode = 'disabled';
        let poll;
        let loading = false;
        let opening = false;
        let remainingPolls = 9;
        dialog.addEventListener('close', () => {
            clearTimeout(poll);
            dialog.remove();
        }, { once: true });

        function selected() {
            return plans.find(plan => plan.id === checkout.elements.plan.value);
        }
        function updateTotal() {
            chargeSummary.textContent = 'One payment of LKR ' + format(selected().price) + '. Renew manually each month.';
        }
        selector.addEventListener('change', updateTotal);
        updateTotal();

        async function refreshPayments() {
            if (loading || !dialog.open) return;
            clearTimeout(poll);
            loading = true;
            refresh.disabled = true;
            historyStatus.textContent = 'Checking payments…';
            try {
                const columns = 'id,plan,amount_minor,status,environment,created_at,paid_at,profiles(shop,email)';
                let query = sb.from('suite_payments').select(columns);
                if (!admin) query = query.eq('user_id', user.id);
                const requests = [query.order('created_at', {ascending: false}).limit(20)];
                if (returned) {
                    requests.push(sb.from('suite_payments').select(columns)
                        .eq('user_id', user.id).eq('id', returned.id).maybeSingle());
                }
                const [{data, error}, recent] = await Promise.all(requests);
                if (!dialog.open) return;
                if (error || recent?.error) throw new Error('Could not load payment history.');
                list.replaceChildren();
                for (const order of data || []) {
                    const item = element('li', '', 'ns-payment-entry');
                    const plan = plans.find(entry => entry.id === order.plan);
                    const details = element('div');
                    const account = admin ? [order.profiles?.shop, order.profiles?.email].filter(Boolean).join(' · ') : '';
                    details.append(
                        element('strong', (plan?.name || 'Plan') + ' · LKR ' + format(order.amount_minor / 100)),
                        element('small', [account, dates.format(new Date(order.paid_at || order.created_at)), order.id]
                            .filter(Boolean).join(' · '))
                    );
                    const status = element('span',
                        (order.environment === 'sandbox' ? 'Test · ' : '') + (statuses[order.status] || 'Unknown'),
                        'ns-payment-state');
                    status.dataset.status = order.status;
                    item.append(details, status);
                    list.append(item);
                }
                historyStatus.textContent = data?.length ? '' : 'No payments yet.';
                if (!returned) return;
                const order = recent?.data;
                if (!order) {
                    historyStatus.textContent = 'This payment reference is unavailable for your account.';
                    return;
                }
                if (order.status === 'paid') {
                    historyStatus.textContent = order.environment === 'sandbox'
                        ? 'Sandbox payment confirmed. No money was charged.'
                        : 'Payment confirmed. The shop’s plan is activated by the N&S team.';
                } else if (['failed', 'cancelled', 'charged_back'].includes(order.status)) {
                    historyStatus.textContent = 'PayHere status: ' + statuses[order.status] + '.';
                } else {
                    historyStatus.textContent = returned.marker === 'cancelled'
                        ? 'You left the checkout. Check payment status before trying again.'
                        : 'Waiting for PayHere confirmation. Use Refresh payments to check again.';
                    if (returned.marker !== 'cancelled' && remainingPolls-- > 0) poll = setTimeout(refreshPayments, 3000);
                }
            } catch {
                if (dialog.open) historyStatus.textContent = 'Could not load payment history. Try refreshing.';
            } finally {
                loading = false;
                refresh.disabled = false;
            }
        }
        checkout.addEventListener('submit', async event => {
            event.preventDefault();
            if (opening || mode === 'disabled') return;
            opening = true;
            pay.disabled = true;
            checkoutStatus.textContent = 'Preparing your checkout…';
            try {
                const info = Object.fromEntries(new FormData(checkout));
                delete info.plan;
                for (const key of Object.keys(info)) info[key] = info[key].trim();
                if (Object.values(info).some(value => !value)) throw new Error('Complete the billing details.');
                const config = await call({action: 'checkout', plan: selected().id});
                if (!dialog.open) return;
                if (config.mode !== mode) throw new Error('Payment availability changed. Reopen Plans & payments to try again.');
                checkoutStatus.textContent = 'Opening PayHere…';
                postCheckout(config, info);
            } catch (error) {
                if (dialog.open) checkoutStatus.textContent = error.message;
                opening = false;
                pay.disabled = false;
            }
        });
        call({action: 'status'}).then(data => {
            if (!dialog.open) return;
            if (Object.hasOwn(destinations, data?.paymentMode)) {
                mode = data.paymentMode;
                pay.disabled = false;
                modeInfo.textContent = mode === 'sandbox' ? 'Sandbox checkout. No money will be charged.' :
                    'PayHere handles the payment. N&S activates your selected plan after payment is confirmed.';
            } else {
                modeInfo.textContent = 'PayHere checkout is not available yet.';
            }
        }).catch(error => { if (dialog.open) modeInfo.textContent = error.message; });
        refreshPayments();
    }

    function attach(container, user, admin) {
        const trigger = button('Plans & payments', () => open(user, admin));
        trigger.dataset.suitePaymentTrigger = '';
        trigger.type = 'button';
        container.append(trigger);
        const url = new URL(location.href);
        const marker = url.searchParams.get('billing');
        const id = url.searchParams.get('order');
        if (!['returned', 'cancelled'].includes(marker) || !referencePattern.test(id || '')) return;
        url.searchParams.delete('billing');
        url.searchParams.delete('order');
        history.replaceState(history.state, '', url);
        // Let workspace initialization and the language selector finish first.
        setTimeout(() => {
            const welcome = document.getElementById('lm');
            if (!welcome || welcome.classList.contains('hide')) {
                open(user, admin, {id, marker});
                return;
            }
            const observer = new MutationObserver(() => {
                if (!welcome.classList.contains('hide')) return;
                observer.disconnect();
                open(user, admin, {id, marker});
            });
            observer.observe(welcome, {attributes: true, attributeFilter: ['class']});
        }, 0);
    }
    return {attach};
})();
