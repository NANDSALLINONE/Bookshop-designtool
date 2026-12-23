'use strict';

window.nsPosReports = (() => {
    const {element,action,field,table,errorIf,printDocument,csvFile,returnSale,printReturn}=window.nsPosTools;
    const timezone='Asia/Colombo';
    const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'});
    const clock=new Intl.DateTimeFormat('en-LK',{timeZone:timezone,dateStyle:'medium',timeStyle:'short'});
    const localDate=date=>calendar.format(date);
    const money=value=>Number(value).toFixed(2);
    const minor=value=>Math.round(Number(value)*100);
    const stats=()=>({sales:0,cost:0,knownRevenue:0,unknown:0,qty:0,bills:0,refunds:0});

    function summarize(sales,returns) {
        const daily=new Map(), payments=new Map(), products=new Map();
        const total=stats();
        const knownProducts=new Map();
        for(const {lines} of [...sales,...returns]) {
            for(const line of lines) if(line.item) {
                const known=knownProducts.get(line.name);
                knownProducts.set(line.name,known===undefined||known===line.item?line.item:null);
            }
        }
        function bucket(map,key) {
            if(!map.has(key)) map.set(key,stats());
            return map.get(key);
        }
        function record(event,isReturn) {
            const sign=isReturn?-1:1;
            const date=localDate(new Date(event.created_at));
            const day=bucket(daily,date);
            const payment=event.payment||'Other';
            payments.set(payment,(payments.get(payment)||0)+sign*Number(event.total));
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
                for(const totals of [product,day,total]) {
                    totals.sales+=sign*revenue/100;
                    totals.qty+=sign*Number(line.qty);
                    if(cost===null) totals.unknown++;
                    else {
                        totals.cost+=sign*cost/100;
                        totals.knownRevenue+=sign*revenue/100;
                    }
                }
            }
            // Invoice totals remain authoritative, including for incomplete legacy line data.
            if(gross===0 && net!==0) {
                day.sales+=sign*net/100;
                total.sales+=sign*net/100;
            }
            if(isReturn){
                day.refunds+=net/100;total.refunds+=net/100;
            } else {
                day.bills++;total.bills++;
            }
        }
        sales.forEach(sale=>record(sale,false));
        returns.forEach(receipt=>record(receipt,true));
        return {total,
            daily:[...daily].sort(([a],[b])=>a.localeCompare(b)),
            payments:[...payments].sort((a,b)=>b[1]-a[1]),
            products:[...products.values()].sort((a,b)=>b.sales-a.sales)
        };
    }

    function comparison(rows) {
        const chart=element('div',undefined,'pos-chart-bars pos-comparison');
        chart.setAttribute('aria-hidden','true');
        const legend=element('p',undefined,'pos-chart-legend');
        legend.append(element('span','Net sales','sales-key'),element('span','Recorded cost','cost-key'));
        chart.append(legend);
        const maximum=Math.max(1,...rows.flatMap(([,values])=>[Math.abs(values.sales),Math.abs(values.cost)]));
        for(const [name,values] of rows) {
            const group=element('div',undefined,'pos-comparison-group');
            group.append(element('strong',name));
            for(const [key,label] of [['sales','Net sales'],['cost','Cost']]) {
                const row=element('div',undefined,'pos-chart-row');
                const track=element('div',undefined,'pos-track');
                const fill=element('div',undefined,'pos-chart-'+key+(values[key]<0?' pos-chart-negative':''));
                fill.style.width=(Math.abs(values[key])/maximum*100)+'%';
                track.append(fill);
                row.append(element('span',label),track,element('strong',money(values[key])));
                group.append(row);
            }
            chart.append(group);
        }
        return chart;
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

    async function render(body,{dashboard,currency,reprint,reloadStock}) {
        const from=element('input');from.type='date';from.value=localDate(new Date());
        const to=element('input');to.type='date';to.value=from.value;
        const filters=element('div',undefined,'pos-filters');
        const output=element('div',undefined,'pos-report-output');
        const status=element('p');status.setAttribute('role','status');
        body.append(element('h1',dashboard?'Business overview':'Sales reports'),filters,status,output);
        filters.append(field('From (Sri Lanka time)',from),field('To (Sri Lanka time)',to));
        let sequence=0;
        async function load() {
            const ticket=++sequence;
            output.replaceChildren();
            const start=new Date(from.value+'T00:00:00+05:30'),end=new Date(to.value+'T00:00:00+05:30');
            if(!Number.isFinite(+start)||!Number.isFinite(+end)||start>end) {
                status.textContent='Select a valid date range.';
                return;
            }
            const dateRange=from.value===to.value?from.value:from.value+' to '+to.value;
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
                const result=summarize(sales,returns);
                const totals=result.total;
                const margin=totals.knownRevenue-totals.cost;
                const cards=element('div',undefined,'pos-kpis');
                for(const [label,value] of [['Net sales',money(totals.sales)],['Recorded cost',money(totals.cost)],
                    ['Gross profit on known costs',money(margin)],['Bills',totals.bills],['Refunds',money(totals.refunds)]]) {
                    const card=element('div');
                    card.append(element('small',label),element('h2',value));
                    cards.append(card);
                }
                status.textContent='';
                output.append(cards,element('p',
                    `${totals.unknown} sale or return line(s) have no recorded cost. Cost and profit use the available costs. Sales are after discounts and returns. Currency: ${currency}.`));
                const actions=element('div',undefined,'pos-action-group');
                const dailyHeaders=['Date','Net sales','Recorded cost','Known-cost gross profit','Bills','Refunds'];
                const productHeaders=['Product','Net quantity','Net sales','Recorded cost','Known-cost gross profit','Lines without cost'];
                const dayRows=result.daily.map(([date,d])=>[date,money(d.sales),money(d.cost),money(d.knownRevenue-d.cost),d.bills,money(d.refunds)]);
                const productRows=result.products.map(p=>[p.name,p.qty,money(p.sales),money(p.cost),money(p.knownRevenue-p.cost),p.unknown]);
                const paymentRows=result.payments.map(([name,value])=>[name,money(value)]);
                const salesRows=sales.map(sale=>[sale.number,clock.format(new Date(sale.created_at)),money(sale.total),sale.payment]);
                const returnRows=returns.map(receipt=>[receipt.number,clock.format(new Date(receipt.created_at)),money(receipt.total),receipt.payment]);
                const charts=element('div',undefined,'pos-charts');
                charts.append(
                    section('Daily sales vs cost',dailyHeaders,dayRows,comparison(result.daily.slice(-31))),
                    section('Sales vs cost by product',productHeaders,productRows,
                        comparison(result.products.slice(0,10).map(p=>[p.name,p]))),
                    section('Payment methods',['Method','Net sales'],paymentRows)
                );
                if(result.daily.length>31||result.products.length>10) {
                    output.append(element('p','Charts show up to 31 active dates and 10 top products. Tables and exports cover the full period.'));
                }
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
                output.append(actions,charts);
                if(!dashboard) output.append(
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
