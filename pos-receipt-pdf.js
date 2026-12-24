window.nsPosReceiptPdf=(()=>{
    const money=value=>Number(value??0).toFixed(2);
    const dimensions={'80mm':[80,180],A5:[148,210],A4:[210,297]};
    function discountText(line) {
        if(Number(line.discount_percent)>0) return money(line.discount_percent)+'% off';
        if(Number(line.discount_per_unit)>0) return money(line.discount_per_unit)+' off / unit';
        return '';
    }
    function summary(sale,currency) {
        const itemDiscount=sale.lines.reduce((sum,line)=>sum+Math.round(Number(line.discount_amount||0)*100),0)/100;
        const credit=sale.payment==='Credit';
        const balances=credit?nsPosCredit.amounts(sale):null;
        return [
            ['Subtotal',money(Number(sale.total)+Number(sale.discount||0)+itemDiscount)],
            ...(itemDiscount?[['Item discounts',money(itemDiscount)]]:[]),
            ['Bill discount',money(sale.discount)],
            ['Total',currency+' '+money(sale.total)],
            ...(credit?[
                ['Paid toward invoice',money(balances.paid)],
                ...(balances.creditApplied?[['Returns applied to credit',money(balances.creditApplied)]]:[]),
                ['Credit outstanding',money(balances.outstanding)]
            ]:[
                [String(sale.payment||'Payment')+' received',money(sale.received)],
                ['Balance',money(Number(sale.received)-Number(sale.total))]
            ])
        ];
    }
    async function build(sale,shop,config=sale.config||{},html) {
        const [pageWidth,pageHeight]=dimensions[Object.hasOwn(dimensions,config.paper)?config.paper:'80mm'];
        const thermal=pageWidth===80;
        const template=['modern','corporate','minimal'].includes(config.template)?config.template:'modern';
        const receiptNumber=String(config.prefix||'INV-')+String(sale.number??'');
        const filename=(receiptNumber.replace(/[^a-z0-9_-]/gi,'-').slice(0,80)||'receipt')+'.pdf';
        if(html&&window.nsDesktop?.receiptPdf) {
            try {
                const data=await window.nsDesktop.receiptPdf(html,{width:pageWidth,height:pageHeight});
                return new File([new Uint8Array(data)],filename,{type:'application/pdf'});
            } catch(error) {
                console.warn('Using the browser receipt PDF renderer.',error);
            }
        }
        const width=Math.round(pageWidth*96/25.4),height=Math.round(pageHeight*96/25.4);
        const canvas=document.createElement('canvas');
        const density=2;
        canvas.width=width*density;
        canvas.height=height*density;
        const ctx=canvas.getContext('2d');
        if(!ctx) throw Error('Could not prepare the receipt PDF.');
        ctx.scale(density,density);
        const accent=/^#[0-9a-f]{6}$/i.test(config.accent||'')?config.accent:'#eab308';
        const fillHeaders=!thermal&&template!=='minimal';
        const rgb=accent.slice(1).match(/../g).map(value=>parseInt(value,16));
        const headerInk=rgb[0]*.299+rgb[1]*.587+rgb[2]*.114>150?'#111':'#fff';
        const margin=thermal?14:36,right=width-margin,usable=right-margin;
        const lineHeight=thermal?16:18, size=thermal?11:13;
        const quantityX=margin+Math.round(usable*.59);
        const priceX=margin+Math.round(usable*.79);
        const descriptionWidth=quantityX-margin-(thermal?36:58);
        const title=String(config.title||(thermal?'Receipt':'Invoice'));
        const fontFamily='"Noto Sans Sinhala","Noto Sans Tamil",Arial,sans-serif';
        if(document.fonts) {
            const text=[shop,config.name,sale.customer,...sale.lines.map(line=>line.name)].join(' ');
            await Promise.all(['Noto Sans Sinhala','Noto Sans Tamil'].map(family=>
                document.fonts.load(size+'px "'+family+'"',text).catch(()=>{})));
        }
        let logo;
        if(config.showLogo!==false&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(config.logo||'')) {
            const image=new Image();
            image.src=config.logo;
            await image.decode().then(()=>{logo=image;}).catch(()=>{});
        }
        const pages=[];
        let y;
        function font(px=size,weight=400) {ctx.font=weight+' '+px+'px '+fontFamily;}
        function text(value,x,baseline,maxWidth,align='left') {
            ctx.textAlign=align;
            ctx.fillText(String(value),x,baseline,maxWidth);
        }
        function wrap(value,maxWidth) {
            const wrapped=[];
            for(const paragraph of String(value??'').split(/\r?\n/)) {
                let line='';
                for(const word of paragraph.split(/\s+/).filter(Boolean)) {
                    const combined=line?line+' '+word:word;
                    if(line&&ctx.measureText(combined).width>maxWidth) {
                        wrapped.push(line);
                        line=word;
                    } else line=combined;
                }
                wrapped.push(line);
            }
            return wrapped;
        }
        function rule() {
            ctx.fillStyle='#d0d5df';
            ctx.fillRect(margin,y,right-margin,1);
            ctx.fillStyle='#19263d';
            y+=8;
        }
        function pageHeader(first,table) {
            ctx.fillStyle='#fff';
            ctx.fillRect(0,0,width,height);
            if(fillHeaders) {
                ctx.fillStyle=accent;
                ctx.fillRect(margin-11,margin,4,height-margin*2);
            }
            ctx.fillStyle='#171717';
            y=margin+19;
            if(first&&logo) {
                const scale=Math.min((thermal?130:170)/logo.naturalWidth,52/logo.naturalHeight,1);
                ctx.drawImage(logo,margin,y-10,logo.naturalWidth*scale,logo.naturalHeight*scale);
                y+=logo.naturalHeight*scale+7;
            }
            font(thermal?16:22,700);
            text(config.name||shop||'Business',thermal?width/2:margin,y,usable,thermal?'center':'left');
            if(template==='corporate') {
                ctx.fillStyle=accent;
                ctx.fillRect(margin,y+7,usable,3);
                ctx.fillStyle='#171717';
                y+=12;
            }
            y+=lineHeight+3;
            font(size,700);
            text(title+'  '+receiptNumber,margin,y,usable);
            y+=lineHeight;
            font();
            if(first) {
                for(const value of [config.address,config.phone,new Date(sale.created_at).toLocaleString(),
                    'Bill to: '+(sale.customer||'Walk-in customer'),nsPosCredit.contact(sale)]) {
                    if(!value) continue;
                    for(const line of wrap(value,usable)) {
                        text(line,margin,y,usable);
                        y+=lineHeight;
                    }
                }
            }
            rule();
            if(table) {
                if(fillHeaders) {
                    ctx.fillStyle=accent;
                    ctx.fillRect(margin,y-size-2,usable,lineHeight+3);
                    ctx.fillStyle=headerInk;
                }
                font(size,700);
                text('Description',margin,y,descriptionWidth);
                text('Qty',quantityX,y,34,'right');
                text('Price',priceX,y,usable*.18,'right');
                text('Total',right,y,usable*.19,'right');
                y+=6;
                rule();
                y+=lineHeight-3;
                font();
            }
        }
        async function capturePage() {
            const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.93));
            if(!jpeg) throw Error('Could not render the receipt PDF.');
            pages.push({data:new Uint8Array(await jpeg.arrayBuffer()),w:canvas.width,h:canvas.height});
        }
        async function ensureSpace(needed,table=false) {
            if(y+needed<=height-margin) return;
            await capturePage();
            pageHeader(false,table);
        }
        pageHeader(true,true);
        for(const item of sale.lines) {
            const details=discountText(item);
            const lines=wrap(item.name,descriptionWidth);
            if(details) lines.push(...wrap(details,descriptionWidth));
            await ensureSpace(lineHeight*2,true);
            text(item.qty,quantityX,y,36,'right');
            text(money(item.price),priceX,y,usable*.18,'right');
            text(money(item.amount),right,y,usable*.19,'right');
            for(const line of lines) {
                await ensureSpace(lineHeight,true);
                text(line,margin,y,descriptionWidth);
                y+=lineHeight;
            }
        }
        const totals=summary(sale,config.currency||'LKR');
        await ensureSpace((totals.length+1)*lineHeight);
        rule();
        for(const [label,value] of totals) {
            if(label==='Total') {
                ctx.fillStyle=thermal?'#171717':accent;
                ctx.fillRect(margin,y-size-3,usable,2);
                ctx.fillStyle='#171717';
                y+=4;
            }
            font(label==='Total'?size+2:size,label==='Total'?700:400);
            text(label,margin,y,usable*.54);
            text(value,right,y,usable*.45,'right');
            y+=lineHeight;
        }
        font();
        const notes=sale.config?.ns_bill_details||{};
        for(const value of [notes.warranty&&'Warranty: '+notes.warranty,notes.remark&&'Remarks: '+notes.remark,config.footer]) {
            if(!value) continue;
            y+=6;
            for(const line of wrap(value,usable)) {
                await ensureSpace(lineHeight);
                text(line,margin,y,usable);
                y+=lineHeight;
            }
        }
        await capturePage();
        return new File([makePdf(pages,pageWidth,pageHeight)],filename,{type:'application/pdf'});
    }
    return {build,discountText,summary};
})();
