'use strict';

window.nsPosDashboard=(()=>{
    const {element}=window.nsPosTools;
    const colors=['#3158c9','#098576','#9450b8','#aa6015','#a53365','#60728f'];
    const compact=new Intl.NumberFormat('en-LK',{notation:'compact',maximumFractionDigits:1});
    const exact=new Intl.NumberFormat('en-LK',{minimumFractionDigits:2,maximumFractionDigits:2});

    function card(label,value,series,color) {
        const panel=element('section',undefined,'pos-overview-card');
        const copy=element('div');
        copy.append(element('h3',label),element('strong',value));
        const bars=element('div',undefined,'pos-sparkbars');
        bars.setAttribute('aria-hidden','true');
        bars.style.setProperty('--series',color);
        const samples=series.slice(-16);
        const max=Math.max(1,...samples.map(value=>Math.abs(value)));
        for(const value of samples) {
            const bar=element('span');
            bar.style.height=Math.max(value===0?3:9,Math.abs(value)*100/max)+'%';
            if(value<0) bar.className='loss';
            bars.append(bar);
        }
        panel.append(copy,bars);
        return panel;
    }

    function trend(rows,currency,granularity) {
        const panel=element('section',undefined,'pos-overview-panel pos-overview-trend');
        const heading=element('header',undefined,'pos-overview-chart-title');
        const legend=element('p',undefined,'pos-chart-legend');
        legend.append(element('span','Net sales','sales-key'),element('span','Recorded cost','cost-key'));
        heading.append(element('h3',granularity+' sales vs cost'),legend);
        const canvas=element('canvas',undefined,'pos-trend-canvas');
        canvas.tabIndex=0;
        canvas.setAttribute('role','img');
        canvas.setAttribute('aria-label','Net sales and recorded cost over time. Use the left and right arrow keys to review each point.');
        const detail=element('p','Select a point to see its values.','pos-trend-detail');
        detail.setAttribute('role','status');
        panel.append(heading,canvas,detail);
        let active=-1,geometry;
        const keys=['sales','cost'];
        const maximum=rows.reduce((max,[,r])=>Math.max(max,r.sales,r.cost),1);
        const minimum=rows.reduce((min,[,r])=>Math.min(min,r.sales,r.cost),0);
        const step=10**Math.floor(Math.log10((maximum-minimum)/4));
        const upper=Math.ceil(maximum/step)*step;
        const lower=Math.floor(minimum/step)*step;

        function draw() {
            const width=canvas.clientWidth,height=canvas.clientHeight;
            if(!width||!height)return;
            const scale=Math.min(2,window.devicePixelRatio||1);
            canvas.width=Math.round(width*scale);
            canvas.height=Math.round(height*scale);
            const ctx=canvas.getContext('2d');
            if(!ctx)return;
            ctx.scale(scale,scale);
            const left=48,right=width-16,top=16,bottom=height-32;
            const span=Math.max(1,right-left);
            const x=index=>left+(rows.length===1?span/2:index*span/(rows.length-1));
            const y=value=>bottom-(value-lower)*(bottom-top)/(upper-lower);
            geometry={left,span};
            ctx.font='11px system-ui, sans-serif';
            ctx.fillStyle='#526282';
            ctx.strokeStyle='#dce5f1';
            ctx.textAlign='right';
            for(let lane=0;lane<=4;lane++) {
                const value=lower+(upper-lower)*lane/4, row=y(value);
                ctx.beginPath();ctx.moveTo(left,row);ctx.lineTo(right,row);ctx.stroke();
                ctx.fillText(compact.format(value),left-7,row+4);
            }
            ctx.textAlign='center';
            const labels=Math.min(rows.length,width<500?4:8);
            for(let i=0;i<labels;i++) {
                const index=labels===1?0:Math.round(i*(rows.length-1)/(labels-1));
                ctx.fillText(rows[index][0],Math.max(28,Math.min(width-28,x(index))),height-10);
            }
            keys.forEach((key,series)=>{
                const points=rows.map(([,r],index)=>[x(index),y(r[key])]);
                if(!points.length)return;
                const color=colors[series];
                ctx.beginPath();
                points.forEach(([px,py],index)=>index?ctx.lineTo(px,py):ctx.moveTo(px,py));
                if(series===0 && points.length>1) {
                    ctx.save();
                    ctx.lineTo(points.at(-1)[0],y(0));ctx.lineTo(points[0][0],y(0));ctx.closePath();
                    const shade=ctx.createLinearGradient(0,top,0,bottom);
                    shade.addColorStop(0,'rgba(49, 88, 201, .24)');
                    shade.addColorStop(1,'rgba(49, 88, 201, .035)');
                    ctx.fillStyle=shade;ctx.fill();ctx.restore();
                    ctx.beginPath();
                    points.forEach(([px,py],index)=>index?ctx.lineTo(px,py):ctx.moveTo(px,py));
                }
                ctx.lineWidth=2.25;ctx.lineJoin='round';ctx.strokeStyle=color;ctx.stroke();
                ctx.fillStyle=color;
                if(points.length<=32) for(const [px,py] of points) {
                    ctx.beginPath();ctx.arc(px,py,2.6,0,2*Math.PI);ctx.fill();
                }
            });
            if(active>=0) {
                const line=x(active);
                ctx.strokeStyle='#667792';ctx.lineWidth=1;ctx.setLineDash([4,3]);
                ctx.beginPath();ctx.moveTo(line,top);ctx.lineTo(line,bottom);ctx.stroke();
            }
        }
        function select(index) {
            if(index===active||!rows[index])return;
            active=index;
            const [label,values]=rows[index];
            detail.textContent=label+' · Net sales '+currency+' '+exact.format(values.sales)
                +' · Recorded cost '+currency+' '+exact.format(values.cost);
            draw();
        }
        canvas.addEventListener('pointermove',event=>{
            if(!geometry||!rows.length)return;
            const x=event.clientX-canvas.getBoundingClientRect().left-geometry.left;
            select(Math.max(0,Math.min(rows.length-1,Math.round(x*(rows.length-1)/geometry.span))));
        });
        canvas.addEventListener('keydown',event=>{
            if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)||!rows.length)return;
            event.preventDefault();
            const index=({Home:0,End:rows.length-1,ArrowLeft:Math.max(0,active-1),ArrowRight:Math.min(rows.length-1,active+1)})[event.key];
            select(index);
        });
        const observer=new ResizeObserver(()=>{if(canvas.isConnected)draw();else observer.disconnect();});
        observer.observe(canvas);
        return {panel,dispose:()=>observer.disconnect()};
    }

    function share(title,entries,currency) {
        const panel=element('section',undefined,'pos-overview-panel');
        panel.append(element('h3',title));
        const positive=entries.filter(([,value])=>value>0);
        if(!positive.length) {
            panel.append(element('p','No sales in this period.','pos-overview-empty'));
            return panel;
        }
        const groups=positive.slice(0,5);
        if(positive.length>5) groups.push(['Other',positive.slice(5).reduce((sum,[,value])=>sum+value,0)]);
        const total=groups.reduce((sum,[,value])=>sum+value,0);
        const visual=element('div',undefined,'pos-share-layout');
        const ring=element('div',undefined,'pos-share-ring');
        ring.setAttribute('aria-hidden','true');
        const center=element('span',currency+' '+compact.format(total));
        ring.append(center);
        const legend=element('ul',undefined,'pos-share-legend');
        let endpoint=0;
        const stops=groups.map(([name,value],index)=>{
            const start=endpoint;
            endpoint+=100*value/total;
            const shade=colors[index];
            const line=element('li');
            const key=element('span',name);
            key.style.setProperty('--series',shade);
            line.append(key,element('strong',currency+' '+exact.format(value)));
            legend.append(line);
            return shade+' '+start+'% '+endpoint+'%';
        });
        ring.style.background='conic-gradient('+stops.join(', ')+')';
        visual.append(ring,legend);
        panel.append(visual);
        return panel;
    }

    function render(output,result,series,granularity,currency) {
        output.classList.add('pos-overview');
        const totals=result.total;
        const cards=element('div',undefined,'pos-overview-metrics');
        const values=key=>series.map(([,r])=>key(r));
        const monetary=value=>currency+' '+exact.format(value);
        cards.append(
            card('Net sales',monetary(totals.sales),values(r=>r.sales),colors[0]),
            card('Recorded cost',monetary(totals.cost),values(r=>r.cost),colors[1]),
            card('Gross profit',monetary(totals.knownRevenue-totals.cost),values(r=>r.knownRevenue-r.cost),colors[2]),
            card('Bills',String(totals.bills),values(r=>r.bills),colors[3])
        );
        const chart=trend(series,currency,granularity);
        const shares=element('div',undefined,'pos-overview-shares');
        shares.append(share('Collected sales by payment method',result.collected,currency),
            share('Top products and services',result.products.map(p=>[p.name,p.sales]),currency));
        output.append(cards,chart.panel,shares);
        if(totals.unknown) output.append(element('p',
            totals.unknown+' transaction line(s) have no recorded cost. Gross profit uses lines with known costs.','pos-overview-note'));
        return chart.dispose;
    }

    return {render};
})();
