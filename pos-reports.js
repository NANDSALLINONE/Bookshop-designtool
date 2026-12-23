'use strict';

window.nsPosReports = (() => {
    const {element,action,field,table,errorIf,printDocument,csvFile,returnSale,printReturn}=window.nsPosTools;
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
            if(!isReturn) collected.set(payment,(collected.get(payment)||0)+Number(event.total));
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

    const costHeaders=['Product or service','Barcode','Current unit cost','Recorded net cost','Net quantity','Lines without cost'];
    function costLookup(catalog,products,currency,query,dateRange) {
        const panel=element('section',undefined,'pos-panel pos-cost-lookup');
        const heading=element('h3','Product and service costs');
        const search=element('input');search.type='search';search.value=query;
        search.placeholder='Name, barcode or category';
        const controls=element('div',undefined,'pos-filters');
        controls.append(field('Find a product or service',search));
        const output=element('div',undefined,'pos-table-scroll');
        const status=element('p',undefined,'pos-cost-status');
        status.setAttribute('role','status');
        const more=action('Show more',()=>{limit+=25;update();});
        const rollups=new Map(products.filter(p=>p.itemId).map(p=>[p.itemId,p]));
        const catalogIds=new Set(catalog.map(item=>String(item.id)));
        const records=[
            ...catalog.map(item=>({name:item.name,barcode:item.barcode,category:item.category,
                active:item.active,cost:item.unit_cost,recorded:rollups.get(String(item.id))})),
            ...products.filter(p=>!catalogIds.has(p.itemId)).map(p=>({name:p.name,recorded:p}))
        ].sort((a,b)=>a.name.localeCompare(b.name));
        let limit=25;
        function matching() {
            const term=search.value.trim().toLocaleLowerCase();
            return records.filter(record=>[record.name,record.barcode,record.category].some(
                value=>String(value||'').toLocaleLowerCase().includes(term)));
        }
        function rows(records) {
            return records.map(({name,barcode,active,cost,recorded})=>[
                name+(active===false?' (inactive)':''),barcode||'—',
                cost==null?'—':money(cost),recorded?.known?money(recorded.cost)+(recorded.unknown?' (partial)':''):'—',
                recorded?recorded.qty:'—',recorded?recorded.unknown:'—'
            ]);
        }
        function update() {
            const found=matching();
            output.replaceChildren();
            if(found.length) output.append(table(costHeaders,rows(found.slice(0,limit))));
            status.textContent=found.length?(Math.min(found.length,limit)+' of '+found.length+' results'):'No matching products or services.';
            more.hidden=found.length<=limit;
        }
        search.addEventListener('input',()=>{limit=25;update();});
        const costCsv=action('Export cost results CSV',()=>{
            csvFile('product-costs-'+stamp()+'.csv',[
                ['Period',dateRange,'Currency',currency],
                costHeaders,...rows(matching())
            ]);
        });
        controls.append(costCsv);
        panel.append(heading,element('p',
            'Current unit cost comes from the catalog. Recorded net cost uses the unit costs saved on sales and returns in the selected dates. Currency: '+currency+'.'),
            controls,status,output,more);
        update();
        return {panel,search};
    }

    function section(title,headers,rows,chart) {
        const panel=element('section',undefined,'pos-panel');
        panel.append(element('h3',title));
        if(chart&&rows.length)panel.append(chart);
        if(rows.length) {
            const wrap=element('div',undefined,'pos-table-scroll');
            wrap.append(table(headers,rows));
            panel.append(wrap);
        } else panel.append(element('p','No activity in this period.'));
        return panel;
    }

    async function render(body,{dashboard,currency,reprint,reloadStock,items}) {
        const today=new Date();
        const from=element('input');from.type='date';
        const to=element('input');to.type='date';to.value=localDate(today);
        if(dashboard) today.setUTCDate(today.getUTCDate()-6);
        from.value=localDate(today);
        const filters=element('div',undefined,'pos-filters');
        const output=element('div',undefined,'pos-report-output');
        const status=element('p');status.setAttribute('role','status');
        const header=element('header',undefined,dashboard?'pos-overview-header':'pos-reports-header');
        header.append(element('h1',dashboard?'Sales dashboard':'Sales reports'),filters);
        body.append(header,status,output);
        filters.append(field('From (Sri Lanka time)',from),field('To (Sri Lanka time)',to));
        let sequence=0,disposeChart,costSearch;
        async function load() {
            const ticket=++sequence;
            const previousSearch=costSearch?.value||'';
            disposeChart?.();
            output.replaceChildren();
            const startDate=from.value,endDate=to.value;
            const start=new Date(startDate+'T00:00:00+05:30'),end=new Date(endDate+'T00:00:00+05:30');
            if(!Number.isFinite(+start)||!Number.isFinite(+end)||start>end) {
                status.textContent='Select a valid date range.';
                return;
            }
            const dateRange=startDate===endDate?startDate:startDate+' to '+endDate;
            end.setUTCDate(end.getUTCDate()+1);
            status.textContent='Loading sales and returns…';
            try {
                const sales=[],returns=[];
                let salesDone=false,returnsDone=false;
                for(let offset=0;!salesDone||!returnsDone;offset+=500) {
                    const [salePage,returnPage]=await Promise.all([
                        salesDone?[]:sb.from('pos_sales').select('*')
                            .gte('created_at',start.toISOString()).lt('created_at',end.toISOString())
                            .order('created_at',{ascending:false}).order('id').range(offset,offset+499).then(errorIf),
                        returnsDone?[]:sb.rpc('pos_return_history',{
                            p_start:start.toISOString(),p_end:end.toISOString(),p_offset:offset
                        }).then(errorIf)
                    ]);
                    if(ticket!==sequence||!body.isConnected)return;
                    sales.push(...salePage);
                    returns.push(...returnPage);
                    salesDone=salePage.length<500;
                    returnsDone=returnPage.length<500;
                }
                const result=summarize(sales,returns,items);
                const totals=result.total;
                status.textContent='';
                if(dashboard) {
                    const time=trendSeries(result,startDate,endDate);
                    disposeChart=nsPosDashboard.render(output,result,time.rows,time.label,currency);
                    return;
                }
                const margin=totals.knownRevenue-totals.cost;
                const lookup=costLookup(items,result.products,currency,previousSearch,dateRange);
                costSearch=lookup.search;
                const actions=element('div',undefined,'pos-action-group');
                const dailyHeaders=['Date','Net sales','Recorded cost','Known-cost gross profit','Bills','Refunds'];
                const productHeaders=['Product or service','Net quantity','Net sales','Recorded cost','Known-cost gross profit','Lines without cost'];
                const dayRows=result.daily.map(([date,d])=>[date,money(d.sales),money(d.cost),money(d.knownRevenue-d.cost),d.bills,money(d.refunds)]);
                const productRows=result.products.map(p=>[p.name,p.qty,money(p.sales),money(p.cost),money(p.knownRevenue-p.cost),p.unknown]);
                const paymentRows=result.payments.map(([name,value])=>[name,money(value)]);
                const salesRows=sales.map(sale=>[sale.number,clock.format(new Date(sale.created_at)),money(sale.total),sale.payment]);
                const returnRows=returns.map(receipt=>[receipt.number,clock.format(new Date(receipt.created_at)),money(receipt.total),receipt.payment]);
                function printReport(detail) {
                    const content=element('div');
                    content.append(element('p',dateRange+' · '+currency),
                        element('p',`Net sales ${money(totals.sales)} · Recorded cost ${money(totals.cost)} · Known-cost gross profit ${money(margin)} · ${totals.bills} bills · Refunds ${money(totals.refunds)}`),
                        element('h2','Daily summary'),table(dailyHeaders,dayRows),
                        element('h2','Payments'),table(['Method','Net sales'],paymentRows),
                        element('h2','Products'),table(productHeaders,productRows));
                    if(detail) content.append(element('h2','All sales in range'),table(['Invoice','Date','Total','Payment'],salesRows),
                        element('h2','All returns in range'),table(['Original invoice','Date','Refund','Payment'],returnRows));
                    printDocument(detail?'Sales report pack':'Sales summary',content);
                }
                function reportCsv() {
                    csvFile('sales-reports-'+stamp()+'.csv',[
                        ['Summary','Period','Net sales','Recorded cost','Known-cost gross profit','Bills','Refunds'],
                        ['Sales summary',dateRange,money(totals.sales),money(totals.cost),money(margin),totals.bills,money(totals.refunds)],
                        [],dailyHeaders,...dayRows,[],productHeaders,...productRows,[],['Payment method','Net sales'],...paymentRows,
                        [],['Invoice','Date','Total','Payment'],...salesRows,[],['Return: original invoice','Date','Refund','Payment'],...returnRows
                    ]);
                }
                actions.append(action('Print summary',()=>printReport(false)),action('Print full report pack',()=>printReport(true)),
                    action('Export reports CSV',reportCsv));
                const reportTools=element('section',undefined,'pos-panel pos-report-generator');
                reportTools.append(element('h3','Generate reports'),element('p',dateRange+' · '+currency),actions);
                output.append(reportTools,lookup.panel,
                    section('Daily sales report',dailyHeaders,dayRows),
                    section('Product and service sales report',productHeaders,productRows),
                    section('Payment method report',['Method','Net sales'],paymentRows),
                    section('Sales history',['Invoice','Date','Total','Payment','',''],salesRows.map((row,i)=>[
                        ...row,action('Reprint',()=>reprint(sales[i])),action('Return items',()=>returnSale(sales[i],{
                            currency,reload:()=>Promise.all([reloadStock(),load()])
                        }))
                    ])),
                    section('Return history',['Original invoice','Date','Refund','Payment',''],returnRows.map((row,i)=>[
                        ...row,action('Print return',()=>printReturn(returns[i],currency))
                    ]))
                );
            } catch(error) {
                if(sequence===ticket) status.textContent=error.message;
            }
        }
        for(const [label,days] of [['Today',0],['Yesterday',-1],['Last 7 days',6],['Last 30 days',29]]) {
            filters.append(action(label,()=>{
                const date=new Date();
                if(days===-1){date.setUTCDate(date.getUTCDate()-1);from.value=to.value=localDate(date);}
                else{to.value=localDate(date);date.setUTCDate(date.getUTCDate()-days);from.value=localDate(date);}
                return load();
            }));
        }
        filters.append(action('Apply dates',load));
        await load();
    }
    return {render};
})();
