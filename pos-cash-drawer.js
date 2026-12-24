'use strict';

window.nsPosDrawer=(()=>{
    const {element,action,field,select,table,errorIf,formDialog}=window.nsPosTools;
    const timeZone='Asia/Colombo';
    const clock=new Intl.DateTimeFormat('en-LK',{timeStyle:'short',timeZone});
    const minor=value=>Math.round(Number(value??0)*100);
    const money=(amount,currency)=>currency+' '+Number(amount).toFixed(2);
    const kinds=new Map([
        ['opening','Opening float'],['counted','Counted cash'],
        ['cash_in','Cash added'],['cash_out','Cash removed'],['expense','Cash expense']
    ]);

    function balances(data) {
        const net=minor(data.cash_sales)+minor(data.cash_credit_payments)-minor(data.cash_returns)
            +minor(data.cash_in)-minor(data.cash_out)-minor(data.expenses);
        const expected=data.opening==null?null:minor(data.opening)+net;
        const difference=expected==null||data.counted==null?null:minor(data.counted)-expected;
        return {net:net/100,expected:expected==null?null:expected/100,difference:difference==null?null:difference/100};
    }

    function entryDialog(day,initialKind,data,after) {
        const kind=select([...kinds].map(([value,label])=>[label,value]));
        kind.value=initialKind;
        const amount=element('input');
        amount.type='number';amount.step='.01';amount.max='1000000000';amount.required=true;
        const note=element('input');note.maxLength=300;
        const noteField=field('Reason',note);
        const id=crypto.randomUUID();
        const {dialog,content,submit}=formDialog('Record drawer entry',async()=>{
            const reason=note.value.trim();
            if(note.required&&!reason) throw Error('Enter a reason for this cash movement.');
            const {error}=await sb.from('pos_cash_drawer_entries').insert({
                id,drawer_day:day,kind:kind.value,amount:amount.valueAsNumber,note:reason
            });
            if(error&&error.code!=='23505') throw Error(error.message);
            await after();
        });
        submit.textContent='Save drawer entry';
        function updateFields() {
            const isFigure=kind.value==='opening'||kind.value==='counted';
            amount.min=isFigure?'0':'.01';
            amount.value=isFigure?data[kind.value]??'':'';
            noteField.hidden=isFigure;
            note.required=!isFigure;
            if(isFigure) note.value='';
        }
        kind.onchange=updateFields;
        updateFields();
        content.append(element('p',day),field('Entry type',kind),field('Amount',amount),noteField);
        document.body.append(dialog);
        dialog.showModal();
    }

    function render(root,currency,initialDay) {
        const activeDay=element('input');
        activeDay.type='date';
        // Date inputs use ISO order regardless of the browser locale.
        const today=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone}).format(new Date());
        activeDay.value=initialDay||today;
        activeDay.max=today;
        const status=element('p');status.setAttribute('role','status');
        const output=element('div');
        const filters=element('div',undefined,'pos-filters');
        filters.append(field('Drawer date (Sri Lanka time)',activeDay),action('Refresh drawer',load));
        root.append(element('h2','Cash drawer'),filters,status,output);
        activeDay.onchange=load;
        let sequence=0;

        function display(day,data) {
            const values=balances(data);
            const figures=table(['Cash activity','Amount'],[
                ['Opening float',data.opening==null?'Set opening float':money(data.opening,currency)],
                ['Cash sales after change',money(data.cash_sales,currency)],
                ['Credit payments received in cash',money(data.cash_credit_payments,currency)],
                ['Cash sale returns',money(-Number(data.cash_returns),currency)],
                ['Cash added',money(data.cash_in,currency)],
                ['Cash removed',money(-Number(data.cash_out),currency)],
                ['Cash expenses',money(-Number(data.expenses),currency)],
                ['Net cash movement',money(values.net,currency)],
                ['Expected cash',values.expected==null?'Set opening float':money(values.expected,currency)],
                ['Counted cash',data.counted==null?'Record physical count':money(data.counted,currency)],
                ['Difference',values.difference==null?'—':money(values.difference,currency)]
            ]);
            const group=element('div',undefined,'pos-action-group');
            for(const [label,kind] of [['Set opening float','opening'],['Record cash count','counted'],['Add cash movement','cash_in']]) {
                group.append(action(label,()=>entryDialog(day,kind,data,load)));
            }
            const note=element('p','Card, bank, unpaid credit and catalog cost stay out of this balance. Record an expense here only if it was paid from this drawer.');
            const body=element('div',undefined,'pos-table-scroll');
            body.append(figures);
            output.replaceChildren(group,body,note);
            if(Number(data.credit_deposits)||Number(data.credit_refunds)) {
                output.append(element('p','Credit deposits '+money(data.credit_deposits,currency)+' and credit refunds payable '+
                    money(data.credit_refunds,currency)+' have no recorded tender. Add a cash movement only if cash moved.'));
            }
            if(data.recent.length) {
                const list=element('div',undefined,'pos-table-scroll');
                list.append(table(['Recorded at','Movement','Amount','Reason'],data.recent.map(entry=>[
                    clock.format(new Date(entry.created_at)),kinds.get(entry.kind),money(entry.amount,currency),entry.note
                ])));
                output.append(element('h3','Recent cash movements'),list);
            }
        }

        async function load() {
            const ticket=++sequence;
            const day=activeDay.value;
            output.replaceChildren();
            if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>today) {
                status.textContent='Select a valid drawer date.';
                return;
            }
            status.textContent='Loading cash drawer…';
            try {
                const data=errorIf(await sb.rpc('pos_cash_drawer_snapshot',{p_day:day}));
                if(ticket!==sequence||!root.isConnected) return;
                if(!data) throw Error('Cash drawer is unavailable for this account.');
                display(day,data);
                status.textContent='';
            } catch(error) {
                if(ticket===sequence&&root.isConnected) status.textContent=error.message;
            }
        }
        return load();
    }

    return {balances,render};
})();
