'use strict';

window.nsPosDrawer=(()=>{
    const {element,action,field,select,table,pagedTable,errorIf,formDialog}=window.nsPosTools;
    const timeZone='Asia/Colombo';
    const clock=new Intl.DateTimeFormat('en-LK',{timeStyle:'short',timeZone});
    const minor=value=>Math.round(Number(value??0)*100);
    const money=(amount,currency)=>currency+' '+Number(amount).toFixed(2);
    const kinds=new Map([
        ['opening','Opening float'],['counted','Counted cash'],['closed','Closing cash'],
        ['cash_in','Cash added'],['cash_out','Cash removed'],['cost_set_aside','Cost set-aside'],['expense','Cash expense']
    ]);

    function balances(data) {
        const income=minor(data.cash_sales)+minor(data.cash_credit_payments)-minor(data.cash_returns)-minor(data.cash_credit_refunds);
        const remaining=income-minor(data.cost_set_aside)-minor(data.expenses);
        const net=income+minor(data.cash_in)-minor(data.cash_out)-minor(data.expenses);
        const expected=data.opening==null?null:minor(data.opening)+net;
        const difference=expected==null||data.counted==null?null:minor(data.counted)-expected;
        const netCost=minor(data.net_cash_cost??data.cash_sale_cost);
        return {income:income/100,remaining:remaining/100,
            netCost:netCost/100,suggestedCost:Math.max(0,netCost-minor(data.cost_set_aside))/100,
            net:net/100,expected:expected==null?null:expected/100,difference:difference==null?null:difference/100};
    }

    function entryDialog(day,initialKind,data,after) {
        const fixed=['opening','counted','closed','cost_set_aside','expense'].includes(initialKind);
        const kind=select([...kinds].filter(([value])=>fixed?value===initialKind:value==='cash_in'||value==='cash_out')
            .map(([value,label])=>[label,value]));
        kind.value=initialKind;
        const amount=element('input');
        amount.type='number';amount.step='.01';amount.max='1000000000';amount.required=true;
        const note=element('input');note.maxLength=300;
        const noteField=field('Reason',note);
        const id=crypto.randomUUID();
        const {dialog,content,submit}=formDialog(fixed?kinds.get(initialKind):'Record drawer entry',async()=>{
            const reason=note.value.trim();
            if(note.required&&!reason) throw Error('Enter a reason for this cash movement.');
            const {error}=await sb.from('pos_cash_drawer_entries').insert({
                id,drawer_day:day,kind:kind.value,amount:amount.valueAsNumber,note:reason
            });
            if(error&&error.code!=='23505') throw Error(error.message);
            await after();
        });
        submit.textContent=initialKind==='closed'?'Save closing balance':'Save drawer entry';
        function updateFields() {
            const isFigure=['opening','counted','closed'].includes(kind.value);
            amount.min=isFigure?'0':'.01';
            if(kind.value==='closed') amount.value=data.counted??'';
            else if(kind.value==='cost_set_aside') {
                amount.value=balances(data).suggestedCost||'';
                note.value='Stock cost set aside';
            } else amount.value=isFigure?data[kind.value]??'':'';
            noteField.hidden=isFigure;
            note.required=!isFigure;
            if(isFigure) note.value='';
        }
        kind.onchange=updateFields;
        updateFields();
        content.append(element('p',day));
        if(initialKind==='closed') content.append(element('p',
            'Count the cash left in the drawer after all withdrawals. This amount becomes the next day’s opening cash.'));
        if(initialKind==='cost_set_aside') content.append(element('p',
            'Enter the cash you physically took out to set aside for stock costs. The suggestion uses saved invoice costs for cash sales and cash credit payments, with return adjustments.'));
        if(!fixed) content.append(field('Entry type',kind));
        content.append(field(initialKind==='closed'?'Actual cash left in drawer':'Amount',amount),noteField);
        document.body.append(dialog);
        dialog.showModal();
    }

    async function viewDayEntries(day,currency) {
        const dialog=element('dialog',undefined,'pos-dialog ns-pos-dialog');
        const title='Cash drawer entries · '+day;
        dialog.setAttribute('aria-label',title);
        const status=element('p','Loading entries…');status.setAttribute('role','status');
        const results=pagedTable(['Recorded at','Entry','Amount','Reason'],entry=>[
            clock.format(new Date(entry.created_at)),kinds.get(entry.kind),money(entry.amount,currency),entry.note
        ],'No drawer entries for this date.');
        dialog.append(element('h2',title),status,results.root,action('Close',()=>dialog.close()));
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        document.body.append(dialog);
        dialog.showModal();
        try {
            const rows=[];
            for(let offset=0;dialog.open;offset+=500) {
                const page=errorIf(await sb.from('pos_cash_drawer_entries').select('kind,amount,note,created_at')
                    .eq('drawer_day',day).order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+499));
                rows.push(...page);
                if(page.length<500) break;
            }
            if(dialog.open) {
                results.set(rows);
                status.textContent='';
            }
        } catch(error) {
            if(dialog.open) status.textContent=error.message;
        }
    }

    function render(root,currency,initialDay) {
        const activeDay=element('input');
        activeDay.type='date';
        // Date inputs use ISO order regardless of the browser locale.
        const today=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone}).format(new Date());
        activeDay.value=initialDay||today;
        activeDay.max=today;
        const status=element('p');status.setAttribute('role','status');
        const output=element('div',undefined,'drawer-output');
        output.setAttribute('aria-busy','false');
        const filters=element('div',undefined,'pos-filters');
        filters.append(field('Drawer date (Sri Lanka time)',activeDay),action('Refresh drawer',load));
        const header=element('header',undefined,'drawer-header');
        header.append(element('h1','Cash Drawer'),filters);
        root.append(header,status,output);
        activeDay.onchange=load;
        let sequence=0;

        function overview(data,values) {
            const panel=element('section',undefined,'drawer-overview');
            const heading=element('h2','Daily cash overview');
            const group=element('div',undefined,'drawer-figures');
            const tiles=[
                ['Expected drawer cash',values.expected,'primary'],
                ['Cash income after returns',values.income,'income'],
                ['Cash credit repayments',Number(data.cash_credit_payments||0),'credit'],
                ['Cash expenses',Number(data.expenses||0),'expenses'],
                ['Cost set aside',Number(data.cost_set_aside||0),'cost'],
                ['Income left after cost and expenses',values.remaining,'remaining'],
                ['Opening balance',data.opening,'balance'],
                ['Recorded closing balance',data.closed_balance,'balance']
            ];
            const activityKinds=['income','credit','expenses','cost'];
            const scale=Math.max(1,...tiles.filter(([, ,kind])=>activityKinds.includes(kind)).map(([,amount])=>Math.abs(amount)));
            for(const [label,amount,kind] of tiles) {
                const card=element('div',undefined,'drawer-figure');
                card.dataset.kind=kind;
                card.append(element('span',label),
                    element('strong',amount==null?'—':money(amount,currency)));
                if(activityKinds.includes(kind)) {
                    const track=element('div',undefined,'drawer-track');
                    const bar=element('div');
                    track.setAttribute('aria-hidden','true');
                    bar.style.inlineSize=(Math.abs(amount)/scale*100)+'%';
                    track.append(bar);
                    card.append(track);
                }
                group.append(card);
            }
            panel.append(heading,group);
            return panel;
        }

        function display(day,data) {
            const values=balances(data);
            const figures=table(['Cash activity','Amount'],[
                ['Opening float',data.opening==null?'Set opening float':money(data.opening,currency)+
                    (data.opening_carried_from?' (carried from '+data.opening_carried_from+')':'')],
                ['Cash sales after change',money(data.cash_sales,currency)],
                ['Credit payments received in cash',money(data.cash_credit_payments,currency)],
                ['Cash sale returns',money(-Number(data.cash_returns),currency)],
                ['Credit refunds paid in cash',money(-Number(data.cash_credit_refunds||0),currency)],
                ['Cash added',money(data.cash_in,currency)],
                ['Cash removed',money(-Number(data.cash_removed_other??data.cash_out),currency)],
                ['Cost set aside',money(-Number(data.cost_set_aside||0),currency)],
                ['Cash expenses',money(-Number(data.expenses),currency)],
                ['Net cash movement',money(values.net,currency)],
                ['Expected cash',values.expected==null?'Set opening float':money(values.expected,currency)],
                ['Counted cash',data.counted==null?'Record physical count':money(data.counted,currency)],
                ['Difference',values.difference==null?'—':money(values.difference,currency)],
                ['Closing cash',data.closed_balance==null?'Drawer open':money(data.closed_balance,currency)]
            ]);
            const group=element('div',undefined,'pos-action-group');
            for(const [label,kind] of [['Set opening float','opening'],['Record cash count','counted'],
                ['Add cash movement','cash_in'],['Set aside cost','cost_set_aside'],['Record expense','expense'],
                [data.closed_at?'Update closing balance':'Close drawer','closed']]) {
                group.append(action(label,()=>entryDialog(day,kind,data,load)));
            }
            group.append(action('View all entries',()=>viewDayEntries(day,currency)));
            const note=element('p','Record expenses and cost set-asides when cash physically leaves this drawer. Credit payments marked Card or Bank are excluded from drawer cash.');
            const body=element('div',undefined,'pos-table-scroll');
            body.append(figures);
            const ledger=element('div',undefined,'pos-table-scroll');
            ledger.append(table(['Daily cash ledger','Amount'],[
                ['Cash income after returns',money(values.income,currency)],
                ['Cost set aside',money(-Number(data.cost_set_aside||0),currency)],
                ['Cash expenses',money(-Number(data.expenses),currency)],
                ['Income remaining after cost and expenses',money(values.remaining,currency)]
            ]));
            const costPanel=element('section',undefined,'drawer-cost-panel');
            costPanel.append(element('h3','Cost to set aside'),element('strong',money(values.suggestedCost,currency)));
            if(data.net_cash_cost!=null) {
                const detail=element('div',undefined,'pos-table-scroll');
                detail.append(table(['Invoice cost breakdown','Amount'],[
                    ['Cash sale cost before returns',money(Number(data.cash_sale_cost)+Number(data.cash_return_cost),currency)],
                    ['Cash sale returns',money(-Number(data.cash_return_cost),currency)],
                    ['Cost covered by cash credit payments',money(data.credit_payment_cost,currency)],
                    ['Credit return cost adjustment',money(data.credit_return_cost_adjustment,currency)],
                    ['Net cost for the day',money(values.netCost,currency)]
                ]));
                costPanel.append(detail);
            }
            const missing=Number(data.missing_cash_cost)||0;
            const missingCredit=Number(data.credit_invoices_missing_cost)||0;
            if(missing||missingCredit) costPanel.append(element('p',
                'Some recorded costs are missing ('+missing+' cash sale or return lines, '+missingCredit+' credit invoices).'));
            output.replaceChildren(overview(data,values),group,costPanel,element('h3','Cash activity'),body,
                element('h3','Daily cash ledger'),ledger,note);
            if(Number(data.credit_deposits)) {
                output.append(element('p','Credit deposits with no recorded tender: '+money(data.credit_deposits,currency)+
                    '. Record a cash movement if cash changed hands.'));
            }
            if(Number(data.credit_refunds)) {
                output.append(element('p','Refunds on this day’s credit returns without a recorded payout: '+
                    money(data.credit_refunds,currency)+'. Open the return history to check the payment status.'));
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
            output.setAttribute('aria-busy','false');
            if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>today) {
                status.textContent='Select a valid drawer date.';
                return;
            }
            status.textContent='Loading cash drawer…';
            output.setAttribute('aria-busy','true');
            try {
                const data=errorIf(await sb.rpc('pos_cash_drawer_snapshot',{p_day:day}));
                if(ticket!==sequence||!root.isConnected) return;
                if(!data) throw Error('Cash drawer is unavailable for this account.');
                display(day,data);
                status.textContent='';
            } catch(error) {
                if(ticket===sequence&&root.isConnected) status.textContent=error.message;
            } finally {
                if(ticket===sequence)output.setAttribute('aria-busy','false');
            }
        }
        return load();
    }

    return {balances,render};
})();
