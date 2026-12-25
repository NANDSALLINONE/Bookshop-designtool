'use strict';

window.nsPosReports = (() => {
    const {element,action,field,select,categoryChoices,matchItem,pagedTable,table,errorIf,
        printDocument,csvFile,returnSale,printReturn}=window.nsPosTools;
    const timezone='Asia/Colombo';
    const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'});
    const clock=new Intl.DateTimeFormat('en-LK',{timeZone:timezone,dateStyle:'medium',timeStyle:'short'});
    const localDate=date=>calendar.format(date);
    const hourFormat=new Intl.DateTimeFormat('en-GB',{timeZone:timezone,hour:'2-digit',hourCycle:'h23'});
    const shortDate=new Intl.DateTimeFormat('en-LK',{timeZone:timezone,month:'short',day:'numeric'});
    const money=value=>Number(value).toFixed(2);
    const minor=value=>Math.round(Number(value)*100);
    const stats=()=>({sales:0,cost:0,knownRevenue:0,known:0,unknown:0,qty:0,bills:0,refunds:0});

    function summarize(sales,returns,catalog) {
        const daily=new Map(), hourly=new Map(), payments=new Map(), collected=new Map(), products=new Map();
        const total=stats();
        const knownProducts=new Map();
        for(const item of catalog) {
            const name=item.name;
            knownProducts.set(name,knownProducts.has(name)?null:String(item.id));
        }
        for(const {lines} of [...sales,...returns]) {
            for(const line of lines) if(line.item) {
                const known=knownProducts.get(line.name);
                knownProducts.set(line.name,known===undefined||known===String(line.item)?String(line.item):null);
            }
        }
        function bucket(map,key) {
            if(!map.has(key)) map.set(key,stats());
            return map.get(key);
        }
        function record(event,isReturn) {
            const sign=isReturn?-1:1;
            const stamp=new Date(event.created_at);
            const date=localDate(stamp);
            const day=bucket(daily,date);
            const hour=bucket(hourly,hourFormat.format(stamp));
            const payment=event.payment||'Other';
            payments.set(payment,(payments.get(payment)||0)+sign*Number(event.total));
            if(!isReturn) {
                const method=payment==='Credit'?'Credit deposits':payment;
                const value=payment==='Credit'?Number(event.received||0):Number(event.total);
                if(value) collected.set(method,(collected.get(method)||0)+value);
            }
            const net=minor(event.total);
            const gross=event.lines.reduce((sum,line)=>sum+minor(line.amount),0);
            let grossSoFar=0;
            for(const line of event.lines) {
                const previous=grossSoFar;
                grossSoFar+=minor(line.amount);
                const revenue=isReturn ? minor(line.amount) :
                    gross ? Math.round(grossSoFar*net/gross)-Math.round(previous*net/gross) : 0;
                const cost=line.cost==null?null:minor(Number(line.cost)*Number(line.qty));
                const productId=line.item||(!Object.hasOwn(line,'item')?knownProducts.get(line.name):null);
                const product=bucket(products,productId?'item:'+productId:'legacy:'+line.name);
                product.name=line.name;
                product.itemId=productId==null?null:String(productId);
                for(const totals of [product,day,hour,total]) {
                    totals.sales+=sign*revenue/100;
                    totals.qty+=sign*Number(line.qty);
                    if(cost===null) totals.unknown++;
                    else {
                        totals.known++;
                        totals.cost+=sign*cost/100;
                        totals.knownRevenue+=sign*revenue/100;
                    }
                }
            }
            // Invoice totals remain authoritative, including for incomplete legacy line data.
            if(gross===0 && net!==0) {
                day.sales+=sign*net/100;
                hour.sales+=sign*net/100;
                total.sales+=sign*net/100;
            }
            if(isReturn){
                day.refunds+=net/100;hour.refunds+=net/100;total.refunds+=net/100;
            } else {
                day.bills++;hour.bills++;total.bills++;
            }
        }
        sales.forEach(sale=>record(sale,false));
        returns.forEach(receipt=>record(receipt,true));
        return {total,hourly,collected:[...collected].sort((a,b)=>b[1]-a[1]),
            daily:[...daily].sort(([a],[b])=>a.localeCompare(b)),
            payments:[...payments].sort((a,b)=>b[1]-a[1]),
            products:[...products.values()].sort((a,b)=>b.sales-a.sales)
        };
    }

    function trendSeries(result,from,to) {
        if(from===to) {
            return {label:'Hourly',rows:Array.from({length:24},(_,i)=>{
                const hour=String(i).padStart(2,'0');
                return [hour+':00',result.hourly.get(hour)||stats()];
            })};
        }
        const start=new Date(from+'T00:00:00+05:30'),end=new Date(to+'T00:00:00+05:30');
        const days=Math.round((end-start)/86400000)+1;
        if(days<=62){
            const byDay=new Map(result.daily);
            return {label:'Daily',rows:Array.from({length:days},(_,i)=>{
                const date=new Date(start.getTime()+i*86400000);
                return [shortDate.format(date),byDay.get(localDate(date))||stats()];
            })};
        }
        const months=new Map();
        for(const [day,values] of result.daily) {
            const month=day.slice(0,7);
            if(!months.has(month)) months.set(month,stats());
            const total=months.get(month);
            for(const key of ['sales','cost','knownRevenue','bills']) total[key]+=values[key];
        }
        return {label:'Monthly',rows:[...months]};
    }

    function dateFields(filters,change,daysBack=0) {
        const from=element('input');from.type='date';
        const to=element('input');to.type='date';
        const presets=element('div',undefined,'pos-action-group pos-date-presets');
        const container=element('div',undefined,'pos-report-dates');
        function set(days) {
            const today=new Date();
            to.value=localDate(today);
            today.setUTCDate(today.getUTCDate()-Math.abs(days));
            from.value=localDate(today);
            if(days<0) to.value=from.value;
        }
        set(daysBack);
        for(const [label,days] of [['Today',0],['Yesterday',-1],['Last 7 days',6],['Last 30 days',29]]) {
            presets.append(action(label,()=>{set(days);return change();}));
        }
        container.append(field('From (Sri Lanka time)',from),field('To (Sri Lanka time)',to),presets);
        filters.append(container);
        function read() {
            const first=from.value,last=to.value;
            const start=new Date(first+'T00:00:00+05:30'),end=new Date(last+'T00:00:00+05:30');
            if(!Number.isFinite(+start)||!Number.isFinite(+end)||start>end) throw Error('Select a valid date range.');
            end.setUTCDate(end.getUTCDate()+1);
            return {first,last,start:start.toISOString(),end:end.toISOString(),caption:first===last?first:first+' to '+last};
        }
        return {container,read};
    }

    async function pages(fetch,live) {
        const rows=[];
        for(let offset=0;live();offset+=500) {
            const page=errorIf(await fetch(offset));
            rows.push(...page);
            if(page.length<500)break;
        }
        return rows;
    }

    function transactions(date,{sales,returns,payment},live) {
        return Promise.all([
            sales?pages(offset=>{
                let query=sb.from('pos_sales').select('*')
                    .gte('created_at',date.start).lt('created_at',date.end);
                if(payment) query=query.eq('payment',payment);
                return query.order('created_at',{ascending:false}).order('id').range(offset,offset+499);
            },live):[],
            returns?pages(offset=>sb.rpc('pos_return_history',{
                p_start:date.start,p_end:date.end,p_offset:offset
            }),live).then(rows=>payment?rows.filter(row=>row.payment===payment):rows):[]
        ]);
    }

    async function dashboardView(body,{currency,items}) {
        const filters=element('div',undefined,'pos-filters');
        const header=element('header',undefined,'pos-overview-header');
        const status=element('p');status.setAttribute('role','status');
        const output=element('div',undefined,'pos-report-output');
        const payment=select([['All sales',''],['Exclude credit sales','exclude-credit'],['Credit only','Credit'],
            ['Cash only','Cash'],['Card only','Card'],['Bank only','Bank']]);
        header.append(element('h1','Sales dashboard'));
        body.append(header,filters,status,output);
        const dates=dateFields(filters,load,6);
        filters.append(field('Sales to show',payment),action('Apply dates',load));
        payment.onchange=load;
        let sequence=0,disposeChart;
        async function load() {
            const ticket=++sequence;
            const live=()=>ticket===sequence&&body.isConnected;
            disposeChart?.();
            output.replaceChildren();
            try {
                const date=dates.read();
                status.textContent='Loading sales and returns…';
                const selected=payment.value;
                const excludeCredit=selected==='exclude-credit';
                const [sales,returns]=await transactions(date,{sales:true,returns:true,payment:excludeCredit?'':selected},live);
                if(!live())return;
                const included=row=>!excludeCredit||row.payment!=='Credit';
                const result=summarize(sales.filter(included),returns.filter(included),items);
                const time=trendSeries(result,date.first,date.last);
                disposeChart=nsPosDashboard.render(output,result,time.rows,time.label,currency);
                status.textContent='';
            } catch(error) {
                if(live()) status.textContent=error.message;
            }
        }
        await load();
    }

    const reportTypes={
        'cash-ledger':{title:'Daily cash ledger',ledger:true},
        daily:{title:'Daily sales report',sales:true,returns:true,payment:true},
        'product-sales':{title:'Product and service sales report',sales:true,returns:true,category:true},
        payments:{title:'Payment method report',sales:true,returns:true,payment:true},
        sales:{title:'Sales history',sales:true,payment:true},
        credit:{title:'Credit sales report',credit:true},
        returns:{title:'Return history',returns:true,payment:true},
        costs:{title:'Product and service costs',sales:true,returns:true,category:true},
        catalog:{title:'Product and service catalog',category:true},
        stock:{title:'Stock on hand',category:true,stock:true},
        movements:{title:'Stock movement report',category:true,stock:true,movements:true}
    };
    const productColumns=['Product or service','Category','Barcode'];
    const stockStates={
        all:()=>true,
        low:item=>Number(item.qty)>0&&Number(item.qty)<=5,
        out:item=>Number(item.qty)<=0,
        available:item=>Number(item.qty)>0
    };
    const categoryName=item=>String(item.category??'').trim()||'Uncategorized';
    const numeric=value=>value==null?'':Number(value);
    function stockValueInCents(qty,unitPrice) {
        const cents=Math.abs(qty)*minor(unitPrice);
        return Math.sign(qty)*Math.round(cents+Number.EPSILON*cents);
    }

    function reportContent(type,items,sales,returns,stockMoves,filters) {
        const itemById=new Map(items.map(item=>[String(item.id),item]));
        function rowSet(headers,rows,amounts=[],extra={}) {return {headers,rows,amounts,...extra};}
        function itemMatches(item) {
            return matchItem(item,filters.term,filters.category);
        }
        function fields(item) {
            return [item.name,categoryName(item),item.barcode??''];
        }

        if(type==='sales'||type==='returns') {
            const isSales=type==='sales';
            const entries=isSales?sales:returns;
            return rowSet(isSales?['Invoice','Date','Total','Payment']:
                ['Original invoice','Date','Return total','Original payment','Applied to credit','Refund amount','Refund method / status','Paid at'],
                entries.map(entry=>[entry.number,clock.format(new Date(entry.created_at)),Number(entry.total),entry.payment,
                    ...(isSales?[]:[entry.credit_applied==null?'':Number(entry.credit_applied),Number(entry.cash_refund??entry.total),
                        window.nsPosTools.refundMethodLabel(entry),
                        entry.refund_paid_at?clock.format(new Date(entry.refund_paid_at)):''])]),
                isSales?[2]:[2,4,5],{entries});
        }
        if(type==='catalog') return rowSet([...productColumns,'Selling price','Current unit cost','Status'],
            items.filter(itemMatches).map(item=>[...fields(item),numeric(item.price),numeric(item.unit_cost),item.active?'Active':'Inactive']),[3,4]);
        if(type==='stock') {
            const matched=items.filter(item=>item.tracked&&stockStates[filters.stockStatus](item)&&itemMatches(item));
            let costTotal=0,sellingTotal=0,missingCost=0;
            const rows=matched.map(item=>{
                const qty=Number(item.qty), unitCost=numeric(item.unit_cost), price=Number(item.price);
                const costValue=unitCost===''?null:stockValueInCents(qty,unitCost);
                const sellingValue=stockValueInCents(qty,price);
                if(costValue===null&&qty!==0)missingCost++;
                costTotal+=costValue??0;
                sellingTotal+=sellingValue;
                return [...fields(item),qty,unitCost,costValue===null?'':costValue/100,
                    price,sellingValue/100,item.active?'Active':'Inactive'];
            });
            const note=missingCost?missingCost+' item(s) with stock have no recorded unit cost. Their selling value is included.':
                'Stock values use current quantities, recorded unit costs and catalog selling prices.';
            return rowSet([...productColumns,'Quantity on hand','Unit cost','Stock cost value',
                'Selling price','Stock selling value','Status'],rows,[4,5,6,7],{
                totals:[[missingCost?'Total known stock cost value':'Total stock cost value',costTotal/100],
                    ['Total stock selling value',sellingTotal/100]],
                note
            });
        }
        if(type==='movements') {
            const matched=stockMoves.filter(move=>itemMatches(itemById.get(String(move.item))||{name:move.item}));
            return rowSet(['Date','Product','Category','Quantity change','Reason'],matched.map(move=>{
                const item=itemById.get(String(move.item))||{name:move.item};
                return [clock.format(new Date(move.created_at)),item.name,categoryName(item),Number(move.delta),move.reason];
            }));
        }

        const result=summarize(sales,returns,items);
        if(type==='daily') return rowSet(
            ['Date','Net sales','Recorded cost','Known-cost gross profit','Bills','Refunds'],
            result.daily.map(([day,value])=>[day,value.sales,value.cost,value.knownRevenue-value.cost,value.bills,value.refunds]),
            [1,2,3,5],{note:result.total.unknown+' transaction line(s) have no saved cost.'}
        );
        if(type==='payments') return rowSet(['Payment method','Net sales'],result.payments,[1]);

        function productEntry(totals) {
            return itemById.get(totals.itemId)||{name:totals.name};
        }
        if(type==='product-sales') return rowSet(
            [...productColumns,'Net quantity','Net sales','Recorded cost','Known-cost gross profit','Lines without cost'],
            result.products.filter(product=>itemMatches(productEntry(product))).map(product=>[
                ...fields(productEntry(product)),product.qty,product.sales,product.known?product.cost:'',
                product.known?product.knownRevenue-product.cost:'',product.unknown
            ]),[4,5,6]
        );

        const rollups=new Map(result.products.filter(product=>product.itemId).map(product=>[product.itemId,product]));
        const records=[
            ...items.map(item=>({item,totals:rollups.get(String(item.id))})),
            ...result.products.filter(product=>!itemById.has(product.itemId)).map(totals=>({item:{name:totals.name},totals}))
        ].sort((a,b)=>a.item.name.localeCompare(b.item.name));
        return rowSet([...productColumns,'Current unit cost','Recorded net cost','Net quantity','Lines without cost'],
            records.filter(record=>itemMatches(record.item)).map(({item,totals})=>[
                ...fields(item),numeric(item.unit_cost),totals?.known?totals.cost:'',totals?.qty??'',totals?.unknown??''
            ]),[3,4],{note:'Current unit cost comes from the catalog. Recorded net cost uses the costs saved on sales and returns in the selected dates.'});
    }

    function appendReport(output,report,{type,title,caption,currency,reprint,refresh,generate}) {
        const panel=element('section',undefined,'pos-panel pos-generated-report');
        const subtitle=[...caption,currency].join(' · ');
        const titleRow=element('header',undefined,'pos-report-result-header');
        const heading=element('div');
        heading.append(element('h3',title),element('p',subtitle));
        const buttons=element('div',undefined,'pos-action-group');
        const formatAmounts=(row,formatter)=>row.map((value,index)=>
            report.amounts.includes(index)&&typeof value==='number'?formatter(value):value);
        const displayRow=row=>formatAmounts(row,money);
        const headers=report.entries?[...report.headers,'Actions']:report.headers;
        function totalsSummary() {
            const summary=element('div',undefined,'pos-report-note');
            for(const [label,value] of report.totals) {
                const line=element('p');
                line.append(document.createTextNode(label+' for filtered results '),
                    element('strong',currency+' '+money(value)));
                summary.append(line);
            }
            return summary;
        }
        function rowsForScreen(row,index) {
            const cells=displayRow(row);
            if(report.entries) {
                const entry=report.entries[index];
                const controls=element('div',undefined,'pos-action-group');
                if(type==='sales') controls.append(
                    action('Reprint',()=>reprint(entry)),
                    action('Return items',()=>returnSale(entry,{currency,reload:async()=>{
                        await refresh();
                        await generate();
                    }}))
                );
                else controls.append(action('Print return',()=>printReturn(entry,currency)));
                cells.push(controls);
            }
            return cells;
        }
        const listing=pagedTable(headers,index=>rowsForScreen(report.rows[index],index),'No records match these parameters.');
        listing.set(report.rows.map((_,index)=>index));
        buttons.append(
            action('Print report',()=>{
                const content=element('div');
                content.append(element('p',subtitle));
                if(report.totals)content.append(totalsSummary());
                if(report.note)content.append(element('p',report.note));
                content.append(table(report.headers,report.rows.map(displayRow)));
                printDocument(title,content);
            }),
            action('Export CSV',()=>csvFile(type+'-report-'+stamp()+'.csv',[
                [title,...caption,'Currency',currency],[],report.headers,...report.rows.map(row=>formatAmounts(row,value=>Number(money(value))))
            ]))
        );
        titleRow.append(heading,buttons);
        panel.append(titleRow);
        if(report.totals)panel.append(totalsSummary());
        if(report.note)panel.append(element('p',report.note,'pos-report-note'));
        panel.append(listing.root);
        output.append(panel);
    }

    async function cashLedgerReport(date,monthly,live) {
        const rows=[];
        const last=Date.parse(date.last);
        const dayMs=86400000;
        for(let start=Date.parse(date.first);start<=last&&live();start+=8*dayMs) {
            const days=Array.from({length:Math.min(8,(last-start)/dayMs+1)},(_,offset)=>
                new Date(start+offset*dayMs).toISOString().slice(0,10));
            const snapshots=await Promise.all(days.map(day=>
                sb.rpc('pos_cash_drawer_snapshot',{p_day:day}).then(errorIf)));
            rows.push(...snapshots.map((data,index)=>[days[index],numeric(data.opening),
                nsPosDrawer.balances(data).income,Number(data.cost_set_aside??0),Number(data.expenses??0),
                numeric(data.closed_balance)]));
        }
        if(!live()) return;
        const months=new Map();
        for(const [day,opening,income,cost,expense,closing] of rows) {
            const key=day.slice(0,7);
            if(!months.has(key)) months.set(key,{first:day,last:day,opening,income:0,cost:0,expense:0,closing:''});
            const month=months.get(key);
            month.income+=minor(income);
            month.cost+=minor(cost);
            month.expense+=minor(expense);
            month.last=day;
            month.closing=closing;
        }
        return {
            headers:[monthly?'Period within month':'Date','Opening balance','Net cash income','Cost set aside','Cash expenses','Closing balance'],
            rows:monthly?[...months.values()].map(({first,last,opening,income,cost,expense,closing})=>
                [first===last?first:first+' to '+last,opening,income/100,cost/100,expense/100,closing]):rows,
            amounts:[1,2,3,4,5],
            note:'Net cash income includes cash sales and cash credit repayments after cash refunds. Closing shows recorded cash. Blank balances mean no balance is available for that boundary date. Monthly balances use the first and last dates included in each month.'
        };
    }

    function reportView(body,{currency,reprint,reloadStock,loadItems,items,stockEnabled}) {
        const filters=element('div',undefined,'pos-filters pos-report-parameters');
        const form=element('form',undefined,'pos-panel pos-report-generator');
        const output=element('div',undefined,'pos-report-output');
        const status=element('p',undefined,'pos-report-status');status.setAttribute('role','status');
        const type=select(Object.entries(reportTypes).filter(([,spec])=>!spec.stock||stockEnabled)
            .map(([id,spec])=>[spec.title,id]));
        const category=select(categoryChoices(items,{all:true,uncategorized:true}));
        const search=element('input');search.type='search';search.placeholder='Name, barcode or category';
        const payment=select([['All payment methods',''],['Cash','Cash'],['Card','Card'],['Bank','Bank'],['Credit','Credit']]);
        const creditStatus=nsPosCredit.statuses();
        const creditSearch=element('input');creditSearch.type='search';creditSearch.placeholder='Name, phone or invoice';
        const creditStatusField=field('Credit status',creditStatus),creditSearchField=field('Credit customer search',creditSearch);
        const stockStatus=select([['All stock statuses','all'],['Low stock (up to 5)','low'],['Out of stock','out'],['In stock','available']]);
        const categoryField=field('Category',category),searchField=field('Product or service search',search);
        const paymentField=field('Payment method',payment),stockField=field('Stock status',stockStatus);
        const ledgerGrouping=select([['Daily detail','daily'],['Monthly summary','monthly']]);
        const ledgerField=field('Group cash ledger by',ledgerGrouping);
        const submit=element('button','Generate report','p');
        submit.type='submit';
        let sequence=0;
        filters.append(field('Report type',type));
        const dates=dateFields(filters,invalidate);
        filters.append(ledgerField,categoryField,searchField,paymentField,stockField,creditStatusField,creditSearchField);
        form.append(element('h3','Generate reports'),filters,submit);
        body.append(element('h1','Sales reports'),form,status,output);

        function timed(spec) {return Boolean(spec.sales||spec.returns||spec.movements||spec.credit||spec.ledger);}
        function invalidate() {
            sequence++;
            output.replaceChildren();
            submit.disabled=false;
            const spec=reportTypes[type.value];
            dates.container.hidden=!timed(spec);
            categoryField.hidden=searchField.hidden=!spec.category;
            paymentField.hidden=!spec.payment;
            ledgerField.hidden=!spec.ledger;
            stockField.hidden=type.value!=='stock';
            creditStatusField.hidden=creditSearchField.hidden=!spec.credit;
            status.textContent='Choose your parameters, then generate the report.';
        }
        type.addEventListener('change',()=>{
            category.value='';
            search.value='';
            payment.value='';
            stockStatus.value='all';
            creditStatus.value='open';
            creditSearch.value='';
        });
        form.addEventListener('input',invalidate);
        form.addEventListener('change',invalidate);
        form.addEventListener('submit',event=>{event.preventDefault();generate();});
        invalidate();

        async function generate() {
            const ticket=++sequence;
            const live=()=>ticket===sequence&&body.isConnected;
            submit.disabled=true;
            output.replaceChildren();
            status.textContent='Generating report…';
            try {
                const id=type.value,spec=reportTypes[id];
                const selected={
                    category:spec.category?category.value:'',
                    term:spec.category?search.value.trim().toLowerCase():'',
                    payment:spec.payment?payment.value:'',stockStatus:stockStatus.value
                };
                const date=timed(spec)?dates.read():null;
                const caption=[date?.caption||'Current catalog'];
                if(spec.ledger) {
                    const monthly=ledgerGrouping.value==='monthly';
                    const report=await cashLedgerReport(date,monthly,live);
                    if(!live()) return;
                    status.textContent='';
                    appendReport(output,report,{type:id,title:monthly?'Monthly cash ledger summary':spec.title,caption,currency});
                    return;
                }
                if(spec.credit) {
                    const creditFilter=creditStatus.value;
                    const term=creditSearch.value.trim().toLocaleLowerCase();
                    caption.push(creditStatus.selectedOptions[0].textContent);
                    if(term) caption.push('Search: '+creditSearch.value.trim());
                    const sales=await nsPosCredit.list({date,live});
                    if(!live()) return;
                    const matching=sales.filter(sale=>nsPosCredit.matches(sale,term,creditFilter));
                    const total=matching.reduce((sum,sale)=>sum+minor(nsPosCredit.amounts(sale).outstanding),0)/100;
                    const report={headers:nsPosCredit.headers,rows:matching.map(nsPosCredit.row),amounts:[4,5,6,7,8],
                        note:'Current outstanding for invoices issued in the selected dates: '+currency+' '+money(total)+'.'};
                    caption.push('Outstanding '+money(total));
                    status.textContent='';
                    appendReport(output,report,{type:id,title:spec.title,caption,currency});
                    return;
                }
                if(selected.category) caption.push(category.selectedOptions[0].textContent);
                if(selected.term) caption.push('Search: '+search.value.trim());
                if(selected.payment) caption.push(selected.payment);
                if(id==='stock'&&selected.stockStatus!=='all') caption.push(stockStatus.selectedOptions[0].textContent);
                const [[sales,returns],catalog]=await Promise.all([
                    transactions(date,{...spec,payment:selected.payment},live),
                    spec.category?loadItems():items
                ]);
                const stockMoves=spec.movements&&live()?await pages(offset=>sb.from('pos_movements')
                    .select('id,item,delta,reason,created_at').gte('created_at',date.start).lt('created_at',date.end)
                    .order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+499),live):[];
                if(!live())return;
                const report=reportContent(id,catalog,sales,returns,stockMoves,selected);
                status.textContent='';
                appendReport(output,report,{type:id,title:spec.title,caption,currency,reprint,generate,refresh:reloadStock});
            } catch(error) {
                if(live()) status.textContent=error.message;
            } finally {
                if(live()) submit.disabled=false;
            }
        }
    }

    async function render(body,options) {
        if(options.dashboard) return dashboardView(body,options);
        reportView(body,options);
    }
    return {render};
})();
