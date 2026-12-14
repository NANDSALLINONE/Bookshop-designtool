'use strict';

window.nsPosReports = (() => {
    const {element,action,field,table,errorIf,printDocument,csvFile}=window.nsPosTools;
    const localDate=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const money=value=>Number(value).toFixed(2);
    const add=(map,key,value)=>map.set(key,(map.get(key)||0)+value);

    function summarize(sales) {
        const daily=new Map(), payments=new Map(), products=new Map();
        let total=0, knownRevenue=0, knownCost=0, excluded=0;
        for(const sale of sales) {
            const local=localDate(new Date(sale.created_at));
            const amount=Number(sale.total);
            const lines=sale.lines||[];
            total+=amount;
            const day=daily.get(local)||{sales:0,knownProfit:0,bills:0};
            day.sales+=amount;
            day.bills++;
            if(lines.length&&lines.every(line=>line.cost!=null)) {
                const cost=lines.reduce((sum,line)=>sum+Number(line.cost)*Number(line.qty),0);
                knownCost+=cost;
                knownRevenue+=amount;
                day.knownProfit+=amount-cost;
            } else excluded++;
            daily.set(local,day);
            add(payments,sale.payment||'Other',amount);
            for(const line of lines) add(products,line.name,Number(line.amount));
        }
        return {total,knownCost,profit:knownRevenue-knownCost,excluded,
            daily:[...daily].sort(([left],[right])=>left.localeCompare(right)),
            payments:[...payments].sort((a,b)=>b[1]-a[1]),
            products:[...products].sort((a,b)=>b[1]-a[1])
        };
    }
    function bars(values,className='') {
        const chart=element('div',undefined,'pos-chart-bars '+className);
        chart.setAttribute('aria-hidden','true');
        const max=values.reduce((largest,[,value])=>Math.max(largest,Math.abs(value)),1);
        for(const [label,value] of values) {
            const row=element('div',undefined,'pos-chart-row');
            const track=element('div',undefined,'pos-track');
            const fill=element('div',undefined,value<0?'pos-chart-loss':'');
            fill.style.width=Math.min(100,Math.abs(value)/max*100)+'%';
            track.append(fill);
            row.append(element('span',label),track,element('strong',money(value)));
            chart.append(row);
        }
        return chart;
    }
    function reportSection(title,headers,rows,chart) {
        const panel=element('section',undefined,'pos-panel');
        panel.append(element('h3',title));
        if(chart&&rows.length)panel.append(chart);
        if(rows.length) {
            const wrap=element('div',undefined,'pos-table-scroll');
            wrap.append(table(headers,rows));
            panel.append(wrap);
        } else panel.append(element('p','No sales in this period.'));
        return panel;
    }
    function outputRows(summary,sales) {
        return [
            ['Report','Date or item','Sales','Known-cost gross profit','Bills','Payment','Invoice'],
            ['Summary','All dates',summary.total,summary.profit,sales.length,'',''],
            ['Recorded cost','Known-cost bills',summary.knownCost,'','','',''],
            ['Excluded from cost and profit','Missing cost','','',summary.excluded,'',''],
            ...summary.daily.map(([day,data])=>['Daily sales',day,data.sales,data.knownProfit,data.bills,'','']),
            ...summary.payments.map(([type,amount])=>['Payment method','',amount,'','',type,'']),
            ...summary.products.map(([name,amount])=>['Product before discounts',name,amount,'','','','']),
            ...sales.map(s=>['Sale',new Date(s.created_at).toISOString(),Number(s.total),'',1,s.payment,String(s.number)])
        ];
    }

    async function render(body,{dashboard,currency,reprint}) {
        const today=new Date();
        const from=element('input');from.type='date';from.value=localDate(today);
        const to=element('input');to.type='date';to.value=from.value;
        const filters=element('div',undefined,'pos-filters');
        const output=element('div',undefined,'pos-report-output');
        const status=element('p');status.setAttribute('role','status');
        body.append(element('h1',dashboard?'Business overview':'Sales reports'),filters,status,output);
        filters.append(field('From',from),field('To',to));
        let sequence=0;
        async function load() {
            const ticket=++sequence;
            output.replaceChildren();
            const start=new Date(from.value+'T00:00:00'),end=new Date(to.value+'T00:00:00');
            if(!Number.isFinite(+start)||!Number.isFinite(+end)||start>end) {
                status.textContent='Select a valid date range.';
                return;
            }
            const dateRange=from.value+' to '+to.value;
            end.setDate(end.getDate()+1);
            status.textContent='Loading sales…';
            try {
                const sales=[];
                for(let offset=0;;offset+=500) {
                    const page=errorIf(await sb.from('pos_sales').select('*')
                        .gte('created_at',start.toISOString()).lt('created_at',end.toISOString())
                        .order('created_at',{ascending:false}).order('id').range(offset,offset+499));
                    if(ticket!==sequence||!body.isConnected)return;
                    sales.push(...page);
                    if(page.length<500)break;
                }
                const result=summarize(sales);
                status.textContent='';
                const cards=element('div',undefined,'pos-kpis');
                for(const [label,value] of [['Sales',money(result.total)],['Recorded cost',money(result.knownCost)],
                    ['Gross profit (known-cost bills)',money(result.profit)],['Bills',sales.length]]) {
                    const card=element('div');
                    card.append(element('small',label),element('h2',value));
                    cards.append(card);
                }
                output.append(cards,element('p',
                    `${result.excluded} bill(s) excluded from cost/profit because cost is missing. Gross profit excludes operating expenses. Currency: ${currency}.`));
                const actions=element('div',undefined,'pos-action-group');
                const dailyRows=result.daily.map(([date,data])=>[date,money(data.sales),money(data.knownProfit),data.bills]);
                const salesRows=sales.map(sale=>[sale.number,new Date(sale.created_at).toLocaleString(),money(sale.total),sale.payment]);
                const products=result.products.slice(0,10);
                const dailyChart=bars(result.daily.slice(-31).map(([day,data])=>[day,data.sales]));
                const profitChart=bars(result.daily.slice(-31).map(([day,data])=>[day,data.knownProfit]));
                const charts=element('div',undefined,'pos-charts');
                charts.append(
                    reportSection('Daily sales',['Date','Sales','Known-cost gross profit','Bills'],dailyRows,dailyChart),
                    reportSection('Payment methods',['Method','Sales'],result.payments.map(([name,value])=>[name,money(value)]),bars(result.payments)),
                    reportSection('Top items before discounts',['Product','Sales'],products.map(([name,value])=>[name,money(value)]),bars(products))
                );
                const profit=element('section',undefined,'pos-panel pos-profit-graph');
                profit.append(element('h3','Daily gross profit on known-cost bills'),profitChart);
                if(result.daily.length>31) profit.append(element('p','Charts show the most recent 31 days with sales. Tables and exports cover the full period.'));
                function printReport(detail) {
                    const content=element('div');
                    content.append(element('p',dateRange+' · '+currency),
                        element('p',`Sales ${money(result.total)} · Recorded cost ${money(result.knownCost)} · Known-cost gross profit ${money(result.profit)} · ${sales.length} bills · ${result.excluded} bills with missing cost`),
                        element('h2','Daily summary'),table(['Date','Sales','Known-cost gross profit','Bills'],dailyRows),
                        element('h2','Payments'),table(['Method','Sales'],result.payments.map(([key,value])=>[key,money(value)])),
                        element('h2','Product sales before discounts'),table(['Product','Sales'],result.products.map(([key,value])=>[key,money(value)])));
                    if(detail)content.append(element('h2','All sales in range'),table(['Invoice','Date','Total','Payment'],salesRows));
                    printDocument(detail?'Sales report pack':'Sales summary',content);
                }
                actions.append(action('Print summary',()=>printReport(false)),action('Print full report pack',()=>printReport(true)),
                    action('Export reports CSV',()=>csvFile('sales-reports-'+stamp()+'.csv',outputRows(result,sales))));
                output.append(actions, charts, profit);
                if(!dashboard) output.append(reportSection('Sales history',['Invoice','Date','Total','Payment',''],
                    salesRows.map((row,i)=>[...row,action('Reprint',()=>reprint(sales[i]))])));
            } catch(error) {
                if(sequence===ticket) status.textContent=error.message;
            }
        }
        for(const [label,days] of [['Today',0],['Yesterday',-1],['Last 7 days',6],['Last 30 days',29]]) {
            filters.append(action(label,()=>{
                const date=new Date();
                if(days===-1){date.setDate(date.getDate()-1);from.value=to.value=localDate(date);}
                else{to.value=localDate(date);date.setDate(date.getDate()-days);from.value=localDate(date);}
                return load();
            }));
        }
        filters.append(action('Apply dates',load));
        await load();
    }
    return {render};
})();
