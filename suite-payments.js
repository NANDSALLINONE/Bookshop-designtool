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
    const amountFormat = new Intl.NumberFormat('en-LK');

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
    function open(user, admin) {
        if (document.querySelector('.ns-payments[open]')) return;
        const dialog = element('dialog', '', 'studio-dialog ns-payments');
        const title = element('h2', 'Plans & payments');
        title.id = 'ns-payment-title';
        dialog.setAttribute('aria-labelledby', title.id);
        const close = button('Close', () => dialog.close());
        close.autofocus = true;
        const header = element('header', '', 'ns-payment-header');
        header.append(title, close);
        const paymentInfo = element('p', 'Pay with Dialog LankaQR and submit your transaction reference for verification.', 'ns-payment-message');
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
            price.append(element('strong', 'LKR ' + amountFormat.format(plan.price)), element('span', ' / shop / month'));
            const features = element('ul');
            features.append(...plan.features.map(feature => element('li', feature)));
            copy.append(element('strong', plan.name), price, features);
            card.append(radio, copy);
            grid.append(card);
        }
        selector.append(grid);
        const chargeSummary = element('p', '', 'ns-payment-summary');
        const actions = element('div', '', 'ns-payment-actions');
        function selected() {
            return plans.find(plan => plan.id === selector.querySelector('input:checked').value);
        }
        function updateTotal() {
            chargeSummary.textContent = 'One payment of LKR ' + amountFormat.format(selected().price)
                + '. Renew manually each month.';
        }
        actions.append(chargeSummary, button('Pay with LankaQR', () => {
            nsSuiteLankaQR.open({user, admin, plans, selectedPlan: selected().id});
        }));
        selector.addEventListener('change', updateTotal);
        updateTotal();
        dialog.append(header, paymentInfo, selector, actions);
        dialog.addEventListener('close', () => dialog.remove(), {once: true});
        document.body.append(dialog);
        dialog.showModal();
    }

    function attach(container, user, admin) {
        const trigger = button('Plans & payments', () => open(user, admin));
        trigger.dataset.suitePaymentTrigger = '';
        container.append(trigger);
    }
    return {attach};
})();
