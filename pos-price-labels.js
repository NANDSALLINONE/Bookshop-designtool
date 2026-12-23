'use strict';

window.nsPosLabels=(()=>{
    const {element,action,field,select,table}=window.nsPosTools;
    const sizes={
        compact:{width:40,height:25},
        short:{width:50,height:25},
        standard:{width:50,height:30},
        wide:{width:60,height:40}
    };
    const maximumLabels=500;
    const number=new Intl.NumberFormat('en-LK',{minimumFractionDigits:2,maximumFractionDigits:2});
    const labelStyles=`
        .ns-print-label{box-sizing:border-box;width:var(--label-width);height:var(--label-height);padding:1.4mm 2mm;color:#000;background:#fff;font-family:Arial,"Noto Sans Sinhala","Nirmala UI",sans-serif;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:.55mm;text-align:center;overflow:hidden;break-inside:avoid}
        .ns-label-name{font-size:8pt;line-height:1.1;font-weight:600;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;max-width:100%;overflow-wrap:anywhere}
        .ns-label-price{font-size:12pt;line-height:1.1;font-weight:700;white-space:nowrap}
        .ns-label-code{font-size:7pt;line-height:1;white-space:nowrap;max-width:100%;overflow:hidden}
        .ns-print-label svg{display:block;height:7mm;max-width:100%;shape-rendering:crispEdges;flex:none}
    `;

    function barcodeSvg(code,availableWidth) {
        // The SVG width is measured in barcode modules, including the quiet zone.
        if(!code) throw Error('No barcode saved. Use Price only or edit the product');
        if(!/^[\x20-\x7e]+$/.test(code)||code!==code.trim()||code.length>120) throw Error('Use a valid POS barcode');
        if(!window.JsBarcode) throw Error('The barcode generator did not load');
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        window.JsBarcode(svg,code,{format:'CODE128',width:1,height:28,displayValue:false,
            margin:0,marginLeft:10,marginRight:10,background:'#fff',lineColor:'#000'});
        const modules=parseFloat(svg.getAttribute('width'));
        if(!(modules>0)) throw Error('Barcode could not be generated');
        const moduleWidth=Math.min(.5,availableWidth/modules);
        if(moduleWidth<.254) throw Error('Barcode is too long for this label. Choose a wider size');
        svg.setAttribute('preserveAspectRatio','none');
        svg.style.width=(modules*moduleWidth)+'mm';
        svg.setAttribute('aria-hidden','true');
        return svg;
    }

    function createLabel(product,size,mode,currency) {
        const label=element('article',undefined,'ns-print-label');
        label.style.setProperty('--label-width',size.width+'mm');
        label.style.setProperty('--label-height',size.height+'mm');
        label.append(element('div',product.name,'ns-label-name'));
        if(mode!=='barcode') {
            const value=Number(product.price);
            if(product.price==null||!Number.isFinite(value)||value<0) throw Error('No valid selling price saved');
            label.append(element('div',currency+' '+number.format(value),'ns-label-price'));
        }
        if(mode!=='price') {
            const code=String(product.barcode??'');
            label.append(barcodeSvg(code,size.width-4),element('div',code,'ns-label-code'));
        }
        return label;
    }

    function printLabels(rows,size,paper) {
        const popup=window.open('','_blank');
        if(!popup) throw Error('Allow print pop-ups for this site and try again.');
        const doc=popup.document;
        doc.title='Price and barcode labels';
        doc.documentElement.lang='en';
        const toolbar=doc.createElement('header');
        const printButton=doc.createElement('button');
        printButton.type='button';printButton.textContent='Print labels';
        printButton.onclick=()=>popup.print();
        toolbar.append(printButton,doc.createTextNode(' Use 100% scale or Actual size. Turn off print headers and footers.'));
        const gap=2,margin=8;
        const isA4=paper==='a4';
        const columns=isA4?Math.floor((210-2*margin+gap)/(size.width+gap)):1;
        const rowsPerSheet=isA4?Math.floor((297-2*margin+gap)/(size.height+gap)):1;
        const capacity=columns*rowsPerSheet;
        const pageSize=isA4?'A4 portrait':size.width+'mm '+size.height+'mm';
        const pageWidth=isA4?210:size.width,pageHeight=isA4?297:size.height;
        const style=doc.createElement('style');
        style.textContent=labelStyles+`
            @page{size:${pageSize};margin:0}
            body{margin:0;font:14px Arial,sans-serif;background:#e9eef3}
            header{padding:12px;background:#fff}
            .ns-label-sheet{box-sizing:border-box;width:${pageWidth}mm;height:${pageHeight}mm;padding:${isA4?margin:0}mm;background:#fff;display:grid;align-content:start;justify-content:start;grid-template-columns:repeat(${columns},${size.width}mm);grid-auto-rows:${size.height}mm;gap:${isA4?gap:0}mm;margin:10px auto;overflow:hidden}
            @media screen{.ns-print-label{outline:1px dotted #b6bec9;outline-offset:-1px}}
            @media print{body{background:#fff}header{display:none}.ns-label-sheet{margin:0;break-inside:avoid;break-after:page}.ns-label-sheet:last-child{break-after:auto}}
        `;
        doc.head.append(style);
        const pages=doc.createDocumentFragment();
        let sheet,count=0;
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
        popup.requestAnimationFrame(()=>{if(!popup.closed)popup.print();});
    }

    function render(body,{items,currency,stockOnly=false,initial=null,allowStock=false}) {
        const heading=element('h2','Price and barcode labels');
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
        const paper=select([['A4 sheet','a4'],['Thermal label roll','thermal']]);
        const sizeSelect=select(Object.entries(sizes).map(([id,size])=>[size.width+' × '+size.height+' mm',id]));
        sizeSelect.value='standard';
        const status=element('p',undefined,'ns-label-status');
        status.setAttribute('role','status');
        const previewArea=element('div',undefined,'ns-label-preview-grid');
        const list=element('div',undefined,'pos-table-scroll');
        const results=element('p',undefined,'ns-label-results');
        const more=action('Show more',()=>{visibleLimit+=25;renderItems();});
        const style=element('style',labelStyles);
        const selected=new Map(initial?[[String(initial.id),{item:initial,copies:1}]]:[]);
        const currencyCode=String(currency||'LKR').trim().slice(0,8)||'LKR';
        let visibleLimit=25,printable=[];
        const print=action('Print labels',()=>printLabels(printable,sizes[sizeSelect.value],paper.value),'p');
        const clear=action('Clear selection',()=>{selected.clear();renderItems();updatePreview();});
        const buttons=element('div',undefined,'pos-action-group');
        buttons.append(print,clear);
        for(const [label,control] of [['Label content',mode],['Label size',sizeSelect],['Paper',paper]]) controls.append(field(label,control));
        settings.append(element('h3','Print settings'),controls,buttons,status);
        const productFilters=element('div',undefined,'pos-filters');
        productFilters.append(field('Find products or services',search),field('Catalog',sources));
        products.append(element('h3','Select labels'),productFilters,results,list,more);
        preview.append(element('h3','Label preview'),previewArea);
        layout.append(settings,products,preview);
        body.append(style,heading,layout);

        function updatePreview() {
            const total=[...selected.values()].reduce((count,row)=>count+row.copies,0);
            const size=sizes[sizeSelect.value];
            const errors=[];
            printable=[];
            previewArea.replaceChildren();
            for(const row of selected.values()) {
                try {
                    const label=createLabel(row.item,size,mode.value,currencyCode);
                    printable.push({label,copies:row.copies});
                    if(previewArea.children.length<6) previewArea.append(label.cloneNode(true));
                } catch(error) {
                    errors.push(row.item.name+': '+error.message+'.');
                }
            }
            if(!selected.size) previewArea.append(element('p','Select products to preview their labels.'));
            status.textContent=errors.length?errors.slice(0,2).join(' ')+(errors.length>2?' '+(errors.length-2)+' more item(s) need attention.':''):
                total>maximumLabels?'Select up to '+maximumLabels+' labels per print job.':
                    total?total+' label'+(total===1?'':'s')+' ready. Print at 100% scale.':'Choose at least one product.';
            print.disabled=!total||total>maximumLabels||errors.length>0;
            clear.disabled=!total;
        }

        function renderItems() {
            const term=search.value.trim().toLocaleLowerCase();
            const available=items.filter(item=>(sources.value!=='stock'||item.tracked)&&
                [item.name,item.barcode,item.category].some(value=>String(value??'').toLocaleLowerCase().includes(term)));
            const visible=available.slice(0,visibleLimit);
            const rows=visible.map(item=>{
                const id=String(item.id);
                const checkbox=element('input');
                checkbox.type='checkbox';
                checkbox.checked=selected.has(id);
                checkbox.setAttribute('aria-label','Select '+item.name);
                const copies=element('input');
                copies.type='number';copies.min='1';copies.max=maximumLabels;copies.step='1';
                copies.disabled=!checkbox.checked;copies.value=selected.get(id)?.copies??1;
                copies.setAttribute('aria-label','Copies for '+item.name);
                checkbox.onchange=()=>{
                    if(checkbox.checked) selected.set(id,{item,copies:copies.valueAsNumber||1});
                    else selected.delete(id);
                    copies.disabled=!checkbox.checked;
                    updatePreview();
                };
                copies.onchange=()=>{
                    copies.value=String(Math.max(1,Math.min(maximumLabels,Math.trunc(copies.valueAsNumber)||1)));
                    if(selected.has(id)) selected.get(id).copies=Number(copies.value);
                    updatePreview();
                };
                return [checkbox,item.name+(item.active===false?' (inactive)':''),item.barcode||'—',
                    item.price==null?'—':currencyCode+' '+number.format(item.price),copies];
            });
            list.replaceChildren();
            if(rows.length) list.append(table(['Select','Product or service','Barcode','Selling price','Copies'],rows));
            results.textContent=rows.length?rows.length+' of '+available.length+' results':'No matching products or services.';
            more.hidden=available.length<=visibleLimit;
        }
        search.addEventListener('input',()=>{visibleLimit=25;renderItems();});
        sources.addEventListener('change',()=>{visibleLimit=25;renderItems();});
        for(const control of [mode,sizeSelect,paper]) control.addEventListener('change',updatePreview);
        renderItems();
        updatePreview();
    }
    return {render};
})();
