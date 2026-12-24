'use strict';

window.nsPosCustomers=(()=>{
    const {element,errorIf}=window.nsPosTools;

    function attach(name,phone,onCustomer) {
        const suggestions=element('div',undefined,'pos-action-group');
        suggestions.setAttribute('role','group');
        suggestions.setAttribute('aria-label','Saved customer suggestions');
        suggestions.hidden=true;
        const status=element('small');
        status.setAttribute('role','status');
        const root=element('div');
        root.append(suggestions,status);
        let timer,request=0,autoName='',autoPhone='';

        function clear() {
            clearTimeout(timer);
            request++;
            suggestions.replaceChildren();
            suggestions.hidden=true;
            status.textContent='';
        }

        function select(contact) {
            name.value=contact.customer_name||'';
            phone.value=contact.phone?'+'+contact.phone:'';
            autoName=name.value;
            autoPhone=contact.phone||'';
            clear();
            onCustomer();
        }

        async function suggest(ticket,term,byPhone) {
            try {
                const rows=errorIf(await sb.rpc('pos_customer_suggestions',{p_term:term,p_phone_only:byPhone}));
                if(ticket!==request||!root.isConnected) return;
                const normalized=byPhone?nsPosCredit.phoneNumber(phone.value):'';
                const match=normalized&&rows.find(row=>row.phone===normalized&&row.customer_name);
                if(match&&!name.value.trim()) {
                    name.value=match.customer_name;
                    autoName=name.value;
                    autoPhone=match.phone;
                    onCustomer();
                    status.textContent='Saved customer loaded.';
                }
                for(const contact of rows) {
                    const label=[contact.customer_name,contact.phone?'+'+contact.phone:''].filter(Boolean).join(' · ');
                    const option=element('button',label);
                    option.type='button';
                    option.onclick=()=>{select(contact);phone.focus();};
                    suggestions.append(option);
                }
                suggestions.hidden=!rows.length;
            } catch {
                if(ticket===request&&root.isConnected) status.textContent='Could not load saved customers. You can enter details manually.';
            }
        }

        function schedule(byPhone) {
            clear();
            if(byPhone) {
                if(autoName&&name.value===autoName&&nsPosCredit.phoneNumber(phone.value)!==autoPhone) {
                    name.value='';
                    autoName='';
                    autoPhone='';
                }
            } else {
                autoName='';
                autoPhone='';
            }
            onCustomer();
            const term=(byPhone?phone.value:name.value).trim();
            if(term.length<2) return;
            const ticket=request;
            timer=setTimeout(()=>suggest(ticket,term,byPhone),220);
        }

        name.addEventListener('input',()=>schedule(false));
        phone.addEventListener('input',()=>schedule(true));
        for(const input of [name,phone]) input.addEventListener('keydown',event=>{
            if(event.key==='Escape') clear();
            if(event.key==='ArrowDown'&&!suggestions.hidden) {
                event.preventDefault();
                suggestions.firstElementChild?.focus();
            }
        });
        return root;
    }
    return {attach};
})();
