'use strict';

window.nsPosLabels=(()=>{
    const {element,action,field,select,table}=window.nsPosTools;
    const sizes={
        '30x16':{width:30,height:16},
        mini:{width:30,height:20},
        '38x25':{width:38,height:25},
        '40x20':{width:40,height:20},
        compact:{width:40,height:25},
        short:{width:50,height:25},
        standard:{width:50,height:30},
        '60x15':{width:60,height:15},
        wide:{width:60,height:40},
        '70x30':{width:70,height:30},
        '75x25':{width:75,height:25},
        '100x50':{width:100,height:50},
        '100x150':{width:100,height:150}
    };
    const papers={a4:{width:210,height:297},a5:{width:148,height:210},letter:{width:215.9,height:279.4}};
    const maximumLabels=500;
    const maximumReceiptCopies=100000;
    const regularModuleWidth=.254;
    const compactModuleWidth=.2032;
    const quietModules=10;
    const compactQuietWidth=2.54;
    const compactEdge=.4;
    const mmToPx=96/25.4;
    const minimumBarHeight=3.4;
    const number=new Intl.NumberFormat('en-LK',{minimumFractionDigits:2,maximumFractionDigits:2});
    const sinhalaFont=new URL('education-noto-sinhala.woff',document.baseURI);
    const tamilFont=new URL('education-noto-tamil.woff',document.baseURI);
    const labelStyles=`
        @font-face{font-family:"POS Label Sinhala";src:url("${sinhalaFont}") format("woff");font-display:swap}
        @font-face{font-family:"POS Label Tamil";src:url("${tamilFont}") format("woff");font-display:swap}
        .ns-print-label{box-sizing:border-box;width:var(--label-width);height:var(--label-height);padding:var(--label-pad-y) var(--label-pad-x);color:#000;background:#fff;font-family:Arial,"POS Label Sinhala","POS Label Tamil","Nirmala UI",sans-serif;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:var(--label-spacing);text-align:center;overflow:hidden;break-inside:avoid}
        .ns-print-label>*{flex:none;max-width:100%}
        .ns-label-shop{font-size:var(--label-shop-font,8pt);line-height:1.15;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
        .ns-label-shop[data-wrap]{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;overflow-wrap:anywhere}
        .ns-label-name{font-size:var(--label-name-font,8pt);line-height:1.18;font-weight:600;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:var(--label-name-lines,3);overflow:hidden;overflow-wrap:anywhere}
        .ns-label-price{font-size:var(--label-price-font,12pt);line-height:1.1;font-weight:700;white-space:nowrap;overflow:hidden}
        .ns-label-code{font-size:var(--label-code-font,7pt);line-height:1;white-space:nowrap;max-width:100%;overflow:hidden}
        .ns-print-label svg{display:block;height:var(--label-bars,7mm);max-width:none;shape-rendering:crispEdges;flex:none}
        .ns-label-fitting{position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;contain:layout style}
    `;

    function barcodeSvg(code,labelWidth,paddingX,dpi) {
        // The SVG width is measured in barcode modules, including the quiet zone.
        if(!code) throw Error('No barcode saved. Use Price only or edit the product');
        if(!/^[\x20-\x7e]+$/.test(code)||code!==code.trim()||code.length>120) throw Error('Use a valid POS barcode');
        if(!window.JsBarcode) throw Error('The barcode generator did not load');
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        window.JsBarcode(svg,code,{format:'CODE128',width:1,height:28,displayValue:false,
            margin:0,marginLeft:quietModules,marginRight:quietModules,background:'#fff',lineColor:'#000'});
        const modules=parseFloat(svg.getAttribute('width'));
        const barModules=modules-2*quietModules;
        if(!(barModules>0)) throw Error('Barcode could not be generated');
        let moduleWidth=Math.min(.5,(labelWidth-2*paddingX)/modules);
        if(moduleWidth<regularModuleWidth) {
            // Use the white margins of the label as part of the quiet zones.
            moduleWidth=Math.min((labelWidth-2*compactEdge)/modules,
                (labelWidth-2*compactQuietWidth)/barModules);
            if(moduleWidth<compactModuleWidth) {
                const minimum=Math.max(modules*compactModuleWidth+2*compactEdge,
                    barModules*compactModuleWidth+2*compactQuietWidth);
                throw Error('Barcode needs at least '+(Math.ceil(minimum*10)/10)+' mm width. Choose a wider size');
            }
            if(moduleWidth<regularModuleWidth) svg.dataset.compactBarcode='';
        }
        let width=modules*moduleWidth;
        if(dpi) {
            // Align the edges to whole printer dots so repeated columns rasterize the same way.
            const dot=25.4/dpi;
            const maxDots=moduleWidth/dot;
            const wholeDots=Math.floor(maxDots);
            const moduleDots=wholeDots*dot>=compactModuleWidth
                ?wholeDots:Math.max(compactModuleWidth/dot,Math.floor(maxDots*16)/16);
            const group=svg.querySelector('g');
            const quiet=Math.floor(quietModules*moduleDots);
            const dots=Math.round(barModules*moduleDots)+2*quiet;
            group.setAttribute('transform',`translate(${quiet}, 0)`);
            for(const bar of group.querySelectorAll('rect')) {
                const x=Number(bar.getAttribute('x'));
                const end=x+Number(bar.getAttribute('width'));
                const startDot=Math.round(x*moduleDots);
                bar.setAttribute('x',startDot);
                bar.setAttribute('width',Math.round(end*moduleDots)-startDot);
            }
            svg.querySelector('rect').setAttribute('width',dots);
            svg.setAttribute('viewBox',`0 0 ${dots} 28`);
            width=dots*dot;
            if(moduleDots*dot<regularModuleWidth)svg.dataset.compactBarcode='';
        }
        svg.setAttribute('preserveAspectRatio','none');
        svg.style.width=width+'mm';
        svg.setAttribute('aria-hidden','true');
        return svg;
    }

    function createLabel(product,{size,dpi},mode,currency,shopName,fittingArea) {
        const label=element('article',undefined,'ns-print-label');
        label.style.setProperty('--label-width',size.width+'mm');
        label.style.setProperty('--label-height',size.height+'mm');
        const scale=Math.min(1.8,size.width/50,size.height/28);
        const paddingX=Math.min(2,size.width*.035);
        const paddingY=Math.min(1.4,size.height*.045);
        const gap=Math.max(.18,.48*scale);
        label.style.setProperty('--label-pad-x',paddingX+'mm');
        let bars=Math.max(minimumBarHeight,7*scale);
        const shop=element('div',shopName,'ns-label-shop');
        const title=element('div',product.name,'ns-label-name');
        label.append(shop,title);
        const singleLines=[[shop,'shop',8*scale,3]];
        if(mode!=='barcode') {
            const value=Number(product.price);
            if(product.price==null||!Number.isFinite(value)||value<0) throw Error('No valid selling price saved');
            const price=element('div',currency+' '+number.format(value),'ns-label-price');
            singleLines.push([price,'price',12*scale,4.5]);
            label.append(price);
        }
        if(mode!=='price') {
            const code=String(product.barcode??'');
            const digits=element('div',code,'ns-label-code');
            singleLines.push([digits,'code',7*scale,4]);
            const barcode=barcodeSvg(code,size.width,paddingX,dpi);
            if('compactBarcode' in barcode.dataset) {
                bars=Math.max(bars,Math.min(6.25,size.height*.32));
            }
            label.append(barcode,digits);
        }
        fittingArea.append(label);
        try {
            for(const factor of [1,.9,.8,.7]) {
                delete label.dataset.shortenedText;
                delete shop.dataset.wrap;
                const fittedPadding=paddingY*factor;
                const fittedGap=gap*factor;
                label.style.setProperty('--label-pad-y',fittedPadding+'mm');
                label.style.setProperty('--label-spacing',fittedGap+'mm');
                label.style.setProperty('--label-bars',Math.max(minimumBarHeight,bars*factor)+'mm');
                for(const [line,name,preferred,minimum] of singleLines) {
                    const font='--label-'+name+'-font';
                    const points=Math.max(minimum,preferred*factor);
                    label.style.setProperty(font,points+'pt');
                    if(line.scrollWidth>line.clientWidth&&line.clientWidth>0) {
                        const fitted=Math.max(minimum,points*line.clientWidth/line.scrollWidth*.98);
                        label.style.setProperty(font,fitted+'pt');
                    }
                    if(line.scrollWidth>line.clientWidth+1) {
                        if(line!==shop) throw Error('The '+(name==='price'?'price':'barcode number')+' does not fit. Choose a wider label');
                        shop.dataset.wrap='';
                        if(shop.scrollHeight>shop.clientHeight+1)label.dataset.shortenedText='';
                    }
                }
                const otherHeight=[...label.children].reduce((height,child)=>
                    height+(child===title?0:child.getBoundingClientRect().height),0);
                const titleSpace=(size.height-2*fittedPadding-(label.children.length-1)*fittedGap)*mmToPx-otherHeight;
                const minimumTitle=3.5;
                let points=Math.max(minimumTitle,8*scale*factor);
                for(;;) {
                    label.style.setProperty('--label-name-font',points+'pt');
                    const lines=Math.floor((titleSpace+.02)/(points*96/72*1.18));
                    label.style.setProperty('--label-name-lines',Math.max(1,lines));
                    if(lines>0&&title.scrollHeight<=title.clientHeight+1) return label;
                    if(points===minimumTitle) {
                        if(lines>0&&factor===.7) {
                            label.dataset.shortenedText='';
                            return label;
                        }
                        break;
                    }
                    points=Math.max(minimumTitle,points-.25);
                }
            }
            throw Error('The label is too short for this content. Choose a taller label or use fewer fields');
        } finally {
            label.remove();
        }
    }

    function printLabels(rows,layout,test=false) {
        const {size,width,height,columns,rowsPerSheet,top,right,bottom,left,gapX,gapY,thermal,includedGap}=layout;
        const popup=window.open('','_blank');
        if(!popup) throw Error('Allow print pop-ups for this site and try again.');
        const doc=popup.document;
        doc.title=test?'Label alignment test':'Price and barcode labels';
        doc.documentElement.lang='en';
        const toolbar=doc.createElement('header');
        const printButton=doc.createElement('button');
        printButton.type='button';printButton.textContent='Print labels';
        let printRequested=false;
        printButton.onclick=()=>{
            printRequested=true;
            popup.print();
        };
        toolbar.append(printButton,doc.createTextNode(
            ` Match the printer paper size to ${millimetres(width)} × ${millimetres(height)} mm. Use Actual size (100%), no margins, and turn off headers and footers.`+
            (thermal?(includedGap?' The page height already includes '+millimetres(includedGap)+' mm of feed gap.':
                ' Let the printer handle the gap between rows.'):'')
        ));
        const capacity=columns*rowsPerSheet;
        const style=doc.createElement('style');
        style.textContent=labelStyles+`
            @page{size:${width}mm ${height}mm;margin:0}
            body{margin:0;font:14px Arial,sans-serif;background:#e9eef3}
            header{padding:12px;background:#fff}
            .ns-label-sheet{box-sizing:border-box;width:${width}mm;height:${height}mm;padding:${top}mm ${right}mm ${bottom}mm ${left}mm;background:#fff;display:grid;align-content:start;justify-content:start;grid-template-columns:repeat(${columns},${size.width}mm);grid-auto-rows:${size.height}mm;gap:${gapY}mm ${gapX}mm;margin:10px auto;overflow:hidden}
            .ns-label-test-mark{box-sizing:border-box;border:.2mm solid black;min-width:0;padding:.5mm;font-size:6pt;overflow:hidden}
            .ns-label-test-sheet{grid-template-rows:repeat(${rowsPerSheet},${size.height}mm)}
            @media screen{.ns-print-label{outline:1px dotted #b6bec9;outline-offset:-1px}}
            @media print{body{background:#fff}header{display:none}.ns-label-sheet{margin:0;break-inside:avoid;break-after:page}.ns-label-sheet:last-child{break-after:auto}}
        `;
        doc.head.append(style);
        const pages=doc.createDocumentFragment();
        let sheet,count=0;
        if(test) {
            sheet=doc.createElement('section');
            sheet.className='ns-label-sheet ns-label-test-sheet';
            // Mark the first row and the far edge of the last row so sheet pitch is easy to check.
            const mark=(row,column)=>{
                const box=doc.createElement('div');
                box.className='ns-label-test-mark';
                box.style.gridArea=`${row} / ${column}`;
                box.textContent=`${millimetres(size.width)} × ${millimetres(size.height)} mm`;
                sheet.append(box);
            };
            for(let col=1;col<=columns;col++)mark(1,col);
            if(rowsPerSheet>1) {
                mark(rowsPerSheet,1);
                if(columns>1)mark(rowsPerSheet,columns);
            }
            pages.append(sheet);
        }
        for(const {label,copies} of rows) for(let i=0;i<copies;i++) {
            if(count%capacity===0) {
                sheet=doc.createElement('section');
                sheet.className='ns-label-sheet';
                pages.append(sheet);
            }
            sheet.append(doc.importNode(label,true));
            count++;
        }
        doc.body.append(toolbar,pages);
        popup.focus();
        doc.body.getBoundingClientRect();
        let fontTimeout;
        Promise.race([doc.fonts.ready,new Promise(resolve=>{fontTimeout=setTimeout(resolve,2000);})]).then(()=>{
            clearTimeout(fontTimeout);
            if(!popup.closed&&!printRequested)printButton.click();
        });
    }

    function millimetres(value) {
        return Number(value.toFixed(2));
    }

    function receiptProducts(items,receipt) {
        const byId=new Map(items.map(item=>[String(item.id),item]));
        return receipt.lines.map(line=>{
            const id=String(line.item);
            const item=byId.get(id);
            return {...item,id,name:item?.name||line.name,receiptQty:Number(line.qty),receiptPrice:line.sale_price};
        });
    }

    function batchRows(rows,index) {
        let start=(index-1)*maximumLabels;
        let remaining=maximumLabels;
        const batch=[];
        for(const row of rows) {
            if(start>=row.copies) {
                start-=row.copies;
                continue;
            }
            const copies=Math.min(row.copies-start,remaining);
            batch.push({...row,copies});
            remaining-=copies;
            if(!remaining)break;
            start=0;
        }
        return batch;
    }

    function render(body,{items,currency,stockOnly=false,initial=null,allowStock=false,shop='',receipt=null,ownerId='local'}) {
        const heading=element('h2','Price and barcode labels');
        const catalog=receipt?receiptProducts(items,receipt):items;
        const layout=element('div',undefined,'ns-label-layout');
        const settings=element('section',undefined,'pos-panel ns-label-settings');
        const products=element('section',undefined,'pos-panel ns-label-products');
        const preview=element('section',undefined,'pos-panel ns-label-preview');
        const controls=element('div',undefined,'pos-filters');
        const search=element('input');
        search.type='search';search.placeholder='Name, barcode or category';
        search.value=initial?.name||'';
        const sources=select([['All products and services','all'],...(allowStock?[['Tracked stock only','stock']]:[])]);
        sources.value=stockOnly&&allowStock?'stock':'all';
        const mode=select([['Price and barcode','both'],['Price only','price'],['Barcode only','barcode']]);
        const priceSource=select([['Current selling price','current'],['Selling price recorded on GRN','receipt']]);
        const shopName=element('input');shopName.maxLength=120;shopName.value=String(shop||'').slice(0,120);
        const paper=select([['A4 sheet','a4'],['A5 sheet','a5'],['Letter sheet','letter'],
            ['Thermal label roll','thermal'],['Custom paper','custom']]);
        const orientation=select([['Portrait','portrait'],['Landscape','landscape']]);
        const sizeSelect=select([...Object.entries(sizes).map(([id,size])=>[size.width+' × '+size.height+' mm',id]),['Custom label','custom']]);
        sizeSelect.value='standard';
        function measurement(min,max,value='',step='any') {
            const control=element('input');
            control.type='number';control.min=min;control.max=max;control.step=step;control.value=value;
            return control;
        }
        const labelWidth=measurement(5,500,50),labelHeight=measurement(5,500,30);
        const paperWidth=measurement(5,1200,210),paperHeight=measurement(5,1200,297);
        const margins=[measurement(0,200),measurement(0,200),measurement(0,200),measurement(0,200)];
        const gapX=measurement(0,100),gapY=measurement(0,100);
        const across=measurement(1,20,1,'1'),rollWidth=measurement(5,1200);
        const feedGap=measurement(0,100);
        const feed=select([['Printer handles the gap','driver'],['Include the gap in the page','page']]);
        const resolution=select([['203 DPI','203'],['300 DPI','300'],['600 DPI','600'],['Use vector sizing','0']]);
        rollWidth.placeholder='Auto';
        const labelFields=[field('Label width (mm)',labelWidth),field('Label height (mm)',labelHeight)];
        const paperFields=[field('Paper width (mm)',paperWidth),field('Paper height (mm)',paperHeight)];
        const orientationField=field('Sheet orientation',orientation);
        const acrossField=field('Labels across the roll',across);
        const rollWidthField=field('Roll width (mm)',rollWidth);
        const feedField=field('Roll feed gap',feed);
        const feedGapField=field('Feed gap in the page (mm)',feedGap);
        const resolutionField=field('Roll printer resolution',resolution);
        const gapXField=field('Horizontal gap (mm)',gapX),gapYField=field('Vertical gap (mm)',gapY);
        const sizeInfo=element('p',undefined,'ns-label-size-info');
        const rollHelp=element('p','Measure the liner width and the space between labels. Use the margins to align the first label. Leave the width blank to calculate it from the labels, gaps and margins.','ns-label-roll-help');
        const setupStatus=element('span',undefined,'ns-label-setup-status');
        setupStatus.setAttribute('role','status');
        const settingsKey='ns-price-label-layout-v1:'+ownerId;
        let saved={};
        try {saved=JSON.parse(localStorage.getItem(settingsKey))||{};} catch {}
        const savedPaper=saved.paper;
        if([...paper.options].some(option=>option.value===savedPaper))paper.value=savedPaper;
        const layoutControls={size:sizeSelect,labelWidth,labelHeight,paperWidth,paperHeight,orientation,
            across,rollWidth,feed,feedGap,resolution,gapX,gapY,top:margins[0],right:margins[1],bottom:margins[2],left:margins[3]};
        const values=()=>Object.fromEntries(Object.entries(layoutControls).map(([key,control])=>[key,control.value]));
        const defaultLayout=values();
        const restoreLayout=layout=>{
            for(const [key,control] of Object.entries(layoutControls))control.value=layout[key]??defaultLayout[key];
        };
        restoreLayout(saved.layouts?.[paper.value]||defaultLayout);
        let activePaper=paper.value;
        const drafts={};
        function read(control,label,fallback) {
            if(!control.validity.badInput&&control.value===''&&fallback!=null) return fallback;
            const value=control.valueAsNumber;
            if(!control.validity.valid||!Number.isFinite(value)) throw Error('Enter a valid '+label);
            return value;
        }
        function readLayout() {
            const thermal=paper.value==='thermal';
            const custom=paper.value==='custom';
            const defaultMargin=thermal?0:8;
            margins.forEach(control=>{control.placeholder=defaultMargin;control.dataset.x='';});
            labelFields.forEach(wrapper=>wrapper.hidden=sizeSelect.value!=='custom');
            paperFields.forEach(wrapper=>wrapper.hidden=!custom);
            orientationField.hidden=thermal||custom;
            acrossField.hidden=rollWidthField.hidden=feedField.hidden=resolutionField.hidden=rollHelp.hidden=!thermal;
            gapXField.hidden=thermal&&across.valueAsNumber===1;
            gapYField.hidden=thermal;
            feedGapField.hidden=!thermal||feed.value!=='page';
            const size=sizes[sizeSelect.value]||{width:read(labelWidth,'label width in mm'),height:read(labelHeight,'label height in mm')};
            const [top,right,bottom,left]=margins.map((control,i)=>read(control,['top margin','right margin','bottom margin','left margin'][i]+' in mm',defaultMargin));
            if(thermal) {
                const columns=read(across,'number of labels across the roll (1–20)');
                const gap=columns===1?0:read(gapX,'horizontal gap in mm',2);
                const occupied=left+columns*size.width+(columns-1)*gap+right;
                const width=read(rollWidth,'roll width in mm',occupied);
                if(width+1e-8<occupied) throw Error('The roll needs at least '+millimetres(occupied)+' mm width for these labels, gaps and margins');
                if(width>1200) throw Error('The roll width must be 1200 mm or less');
                const includedGap=feed.value==='page'?read(feedGap,'feed gap in mm',0):0;
                return {width,height:top+size.height+bottom+includedGap,size,top,right,bottom:bottom+includedGap,left,
                    gapX:gap,gapY:0,columns,rowsPerSheet:1,thermal,includedGap,dpi:Number(resolution.value)};
            }
            const preset=papers[paper.value];
            const sheet=custom?{width:read(paperWidth,'paper width in mm'),height:read(paperHeight,'paper height in mm')}:
                orientation.value==='landscape'?{width:preset.height,height:preset.width}:preset;
            const horizontal=read(gapX,'horizontal gap in mm',2);
            const vertical=read(gapY,'vertical gap in mm',2);
            const columns=Math.floor((sheet.width-left-right+horizontal+1e-8)/(size.width+horizontal));
            const rowsPerSheet=Math.floor((sheet.height-top-bottom+vertical+1e-8)/(size.height+vertical));
            if(columns<1||rowsPerSheet<1) throw Error('The label and margins do not fit on the selected paper');
            return {...sheet,size,top,right,bottom,left,gapX:horizontal,gapY:vertical,columns,rowsPerSheet,thermal};
        }
        const status=element('p',undefined,'ns-label-status');
        status.setAttribute('role','status');
        const previewArea=element('div',undefined,'ns-label-preview-grid');
        const list=element('div',undefined,'pos-table-scroll');
        const results=element('p',undefined,'ns-label-results');
        const more=action('Show more',()=>{visibleLimit+=25;renderItems();});
        const style=element('style',labelStyles);
        const fittingArea=element('div',undefined,'ns-label-fitting');
        fittingArea.setAttribute('aria-hidden','true');
        const selected=new Map(initial?[[String(initial.id),{item:initial,copies:1}]]:[]);
        function useReceiptQuantities() {
            selected.clear();
            for(const item of catalog) {
                const qty=item.receiptQty;
                selected.set(String(item.id),{item,copies:Number.isSafeInteger(qty)&&qty>0?qty:null});
            }
        }
        if(receipt) useReceiptQuantities();
        const currencyCode=String(currency||'LKR').trim().slice(0,8)||'LKR';
        let visibleLimit=25,printable=[],printLayout,waitingForFonts;
        const batch=element('input');
        batch.type='number';batch.min='1';batch.step='1';batch.value='1';
        const batchField=field('Print batch (up to '+maximumLabels+' labels)',batch);
        batchField.hidden=true;
        const print=action('Print labels',()=>printLabels(receipt?batchRows(printable,batch.valueAsNumber):printable,printLayout),'p');
        const test=action('Print alignment test',()=>printLabels([],printLayout,true));
        const save=action('Save print setup',()=>{
            const setup={paper:paper.value,layouts:{...saved.layouts,[paper.value]:values()}};
            localStorage.setItem(settingsKey,JSON.stringify(setup));
            saved=setup;
            setupStatus.textContent='Print setup saved on this device.';
        });
        function resetBatch() {batch.value='1';updatePreview();}
        const clear=action('Clear selection',()=>{selected.clear();renderItems();resetBatch();});
        const buttons=element('div',undefined,'pos-action-group');
        buttons.append(print,test,save,clear);
        for(const [label,control] of [['Shop name on labels',shopName],['Label content',mode],['Label size',sizeSelect],['Paper',paper]])
            controls.append(field(label,control));
        if(receipt) {
            controls.append(field('Price on labels',priceSource),batchField);
            buttons.append(action('Use GRN quantities',()=>{useReceiptQuantities();renderItems();resetBatch();}));
        }
        controls.append(...labelFields,orientationField,...paperFields,acrossField,rollWidthField,
            ...margins.map((control,index)=>
                field(['Top margin (mm)','Right margin (mm)','Bottom margin (mm)','Left margin (mm)'][index],control)),
            gapXField,gapYField,feedField,feedGapField,resolutionField);
        settings.append(element('h3','Print settings'),controls,rollHelp,sizeInfo,buttons,setupStatus,status);
        const productFilters=element('div',undefined,'pos-filters');
        productFilters.append(field(receipt?'Find products on this GRN':'Find products or services',search));
        if(!receipt) productFilters.append(field('Catalog',sources));
        products.append(element('h3','Select labels'),productFilters,results,list,more);
        preview.append(element('h3','Label preview'),previewArea);
        layout.append(settings,products,preview);
        body.append(style,heading);
        if(receipt) body.append(element('p','GRN-'+receipt.number+(receipt.supplier_name?' · '+receipt.supplier_name:'')));
        body.append(layout,fittingArea);

        function updatePreview() {
            const total=[...selected.values()].reduce((count,row)=>count+(row.copies??0),0);
            const batchCount=Math.max(1,Math.ceil(total/maximumLabels));
            batch.max=String(batchCount);
            batchField.hidden=!receipt||batchCount===1;
            if(batchField.hidden)batch.value='1';
            const validBatch=Number.isInteger(batch.valueAsNumber)&&batch.validity.valid;
            print.textContent=receipt&&batchCount>1?'Print batch':'Print labels';
            const errors=[];
            let hasCompactBarcode=false,hasShortenedText=false;
            printable=[];
            previewArea.replaceChildren();
            clear.disabled=!selected.size;
            test.disabled=save.disabled=true;
            sizeInfo.textContent='';
            try {
                printLayout=readLayout();
                const {size,width,height,columns,rowsPerSheet,thermal}=printLayout;
                sizeInfo.textContent=`${millimetres(size.width)} × ${millimetres(size.height)} mm labels · ${millimetres(width)} × ${millimetres(height)} mm print page · `+
                    (thermal?`${columns} across per roll row`:`${columns} × ${rowsPerSheet} labels per sheet`);
                test.disabled=save.disabled=false;
                if(!shopName.value.trim()) throw Error('Enter a shop name for your labels');
            } catch(error) {
                status.textContent=error.message+'.';
                print.disabled=true;
                return;
            }
            for(const row of selected.values()) {
                try {
                    if(row.copies===null) throw Error('Enter a whole-number label count for the received quantity ('+row.item.receiptQty+')');
                    const recorded=receipt&&priceSource.value==='receipt';
                    if(recorded&&mode.value!=='barcode'&&row.item.receiptPrice==null)
                        throw Error('No selling price was recorded on this GRN. Choose Current selling price');
                    const item=recorded?{...row.item,price:row.item.receiptPrice}:row.item;
                    const label=createLabel(item,printLayout,mode.value,currencyCode,shopName.value.trim(),fittingArea);
                    hasCompactBarcode ||= Boolean(label.querySelector('[data-compact-barcode]'));
                    hasShortenedText ||= 'shortenedText' in label.dataset;
                    printable.push({label,copies:row.copies});
                    if(previewArea.children.length<6) previewArea.append(label.cloneNode(true));
                } catch(error) {
                    errors.push(row.item.name+': '+error.message+'.');
                }
            }
            if(!selected.size) previewArea.append(element('p','Select products to preview their labels.'));
            if(document.fonts.status==='loading'&&!waitingForFonts) {
                waitingForFonts=document.fonts.ready;
                waitingForFonts.then(()=>{
                    waitingForFonts=null;
                    if(body.isConnected) updatePreview();
                });
            }
            status.textContent=errors.length?errors.slice(0,2).join(' ')+(errors.length>2?' '+(errors.length-2)+' more item(s) need attention.':''):
                !receipt&&total>maximumLabels?'Select up to '+maximumLabels+' labels per print job.':
                    !validBatch?'Choose a batch from 1 to '+batchCount+'.':
                    total?total+' label'+(total===1?'':'s')+' ready · '+printLayout.columns+' × '+printLayout.rowsPerSheet+' per page.'+
                        (batchCount>1?' Batch '+batch.value+' of '+batchCount+'.':'')+' Print at 100% scale.'+
                        (hasCompactBarcode?' Test one compact label with your scanner before printing the batch.':'')+
                        (hasShortenedText?' Long shop or product names are shortened to fit.':''):'Choose at least one product.';
            print.disabled=!total||(!receipt&&total>maximumLabels)||!validBatch||errors.length>0||Boolean(waitingForFonts);
        }

        function renderItems() {
            const term=search.value.trim().toLocaleLowerCase();
            const available=catalog.filter(item=>(receipt||sources.value!=='stock'||item.tracked)&&
                [item.name,item.barcode,item.category].some(value=>String(value??'').toLocaleLowerCase().includes(term)));
            const visible=available.slice(0,visibleLimit);
            const rows=visible.map(item=>{
                const id=String(item.id);
                const checkbox=element('input');
                checkbox.type='checkbox';
                checkbox.checked=selected.has(id);
                checkbox.setAttribute('aria-label','Select '+item.name);
                const copies=element('input');
                copies.type='number';copies.min='1';copies.max=receipt?maximumReceiptCopies:maximumLabels;copies.step='1';
                copies.disabled=!checkbox.checked;
                copies.value=selected.has(id)?selected.get(id).copies??'':1;
                copies.setAttribute('aria-label','Copies for '+item.name);
                checkbox.onchange=()=>{
                    if(checkbox.checked) selected.set(id,{item,copies:copies.valueAsNumber||1});
                    else selected.delete(id);
                    copies.disabled=!checkbox.checked;
                    resetBatch();
                };
                copies.onchange=()=>{
                    if(!receipt) copies.value=String(Math.max(1,Math.min(+copies.max,Math.trunc(copies.valueAsNumber)||1)));
                    if(selected.has(id)) selected.get(id).copies=copies.validity.valid&&Number.isInteger(copies.valueAsNumber)
                        ?copies.valueAsNumber:null;
                    resetBatch();
                };
                const price=receipt&&priceSource.value==='receipt'?item.receiptPrice:item.price;
                return [checkbox,item.name+(item.active===false?' (inactive)':''),item.barcode||'—',
                    price==null?'—':currencyCode+' '+number.format(price),
                    ...(receipt?[item.receiptQty]:[]),copies];
            });
            list.replaceChildren();
            if(rows.length) list.append(table(['Select','Product or service','Barcode','Selling price',...(receipt?['Received quantity']:[]),'Copies'],rows));
            results.textContent=rows.length?rows.length+' of '+available.length+' results':'No matching products or services.';
            more.hidden=available.length<=visibleLimit;
        }
        search.addEventListener('input',()=>{visibleLimit=25;renderItems();});
        sources.addEventListener('change',()=>{visibleLimit=25;renderItems();});
        priceSource.addEventListener('change',()=>{renderItems();updatePreview();});
        batch.addEventListener('input',updatePreview);
        paper.addEventListener('change',()=>{
            const previous=values();
            drafts[activePaper]=previous;
            activePaper=paper.value;
            restoreLayout(drafts[activePaper]||saved.layouts?.[activePaper]||
                {...defaultLayout,size:previous.size,labelWidth:previous.labelWidth,labelHeight:previous.labelHeight});
            setupStatus.textContent='';
            updatePreview();
        });
        for(const control of Object.values(layoutControls)) {
            control.addEventListener('input',()=>{
                setupStatus.textContent='';
                updatePreview();
            });
        }
        mode.addEventListener('change',updatePreview);
        shopName.addEventListener('input',updatePreview);
        renderItems();
        updatePreview();
    }
    return {render};
})();
