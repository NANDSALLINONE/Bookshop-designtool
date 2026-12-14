'use strict';

window.nsPosTools = (() => {
    function element(tag,text,cls) {
        const item=document.createElement(tag);
        if(text!==undefined) item.textContent=text;
        if(cls) item.className=cls;
        return item;
    }
    function action(label,handler,cls) {
        const button=element('button',label,cls);
        button.type='button';
        button.onclick=()=>Promise.resolve().then(handler).catch(error=>nsNotify(error.message));
        return button;
    }
    function field(label,control) {
        const wrapper=element('label',label);
        wrapper.append(control);
        return wrapper;
    }
    function select(choices) {
        const input=element('select');
        for(const [label,value] of choices) input.add(new Option(label,value));
        return input;
    }
    function errorIf({data,error}) {
        if(error) throw Error(error.message);
        return data;
    }
    function missing(error) {
        return ['42P01','PGRST205','PGRST202'].includes(error?.code);
    }
    function table(headings,rows) {
        const root=element('table',undefined,'pos-data-table');
        const head=root.createTHead().insertRow();
        for(const title of headings) head.append(element('th',title));
        const body=root.createTBody();
        for(const row of rows) {
            const tr=body.insertRow();
            for(const value of row) {
                const cell=tr.insertCell();
                if(value instanceof HTMLElement) cell.append(value);
                else cell.textContent=value ?? '';
            }
        }
        return root;
    }
    function printDocument(title,content) {
        const win=window.open('','_blank');
        if(!win) {nsNotify('Allow print popups to continue.');return;}
        win.document.title=title;
        const style=win.document.createElement('style');
        style.textContent='@page{size:A4;margin:14mm}body{font:12px system-ui,sans-serif;color:#18243a} table{width:100%;border-collapse:collapse} td,th{border-bottom:1px solid #ddd;text-align:left;padding:7px}thead{display:table-header-group}tr{break-inside:avoid}h2{padding-top:10px} .pos-chart-bars{display:none}button{display:none}';
        win.document.head.append(style);
        const body=win.document.body;
        body.append(win.document.importNode(element('h1',title),true));
        body.append(win.document.importNode(content,true));
        setTimeout(()=>{if(!win.closed){win.focus();win.print();}},100);
    }
    function csvFile(name,rows) {
        const escape=value=>{
            const text=String(value??'');
            // Prevent text fields from becoming formulas when opened in a spreadsheet.
            const safe=typeof value==='number'||!/^\s*[=+@\-]|^[\t\r\n]/.test(text)?text:"'"+text;
            return '"'+safe.replaceAll('"','""')+'"';
        };
        download(new Blob(['\ufeff',rows.map(row=>row.map(escape).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),name);
    }
    function formDialog(title,save) {
        const dialog=element('dialog',undefined,'pos-dialog ns-pos-dialog');
        dialog.setAttribute('aria-label',title);
        const form=element('form',undefined,'pos-dialog-fields');
        const status=element('p',undefined,'pos-error');
        status.setAttribute('role','alert');
        const submit=element('button','Save','p');
        submit.type='submit';
        const cancel=action('Close',()=>dialog.close());
        const footer=element('div',undefined,'pos-action-group');
        footer.append(cancel,submit);
        dialog.append(element('h2',title),form);
        const content=element('div',undefined,'pos-dialog-fields');
        form.append(content,status,footer);
        let saving=false;
        dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
        form.onsubmit=async event=>{
            event.preventDefault();
            if(saving) return;
            saving=true;
            submit.disabled=cancel.disabled=true;
            status.textContent='Saving…';
            try {
                await save();
                dialog.close();
            } catch(error) {
                status.textContent=error.message;
            } finally {
                saving=false;
                submit.disabled=cancel.disabled=false;
            }
        };
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        return {dialog,content,submit};
    }
    async function inventory(body,{items,reload,shop,currency}) {
        const tracked=items.filter(item=>item.tracked);
        const title=element('h2','Inventory');
        const actions=element('div',undefined,'pos-action-group');
        const filters=element('div',undefined,'pos-filters');
        const search=element('input');
        search.type='search';
        const status=select([['All statuses',''],['Low stock (5 or less)','low'],['Active','active'],['Inactive','inactive']]);
        filters.append(field('Search name, barcode or category',search),field('Stock status',status));
        const list=element('div',undefined,'pos-table-scroll');
        const history=element('div',undefined,'pos-table-scroll');
        const receiving=element('div',undefined,'pos-action-group');
        body.append(title, actions, receiving, filters, list, history);
        function visible() {
            const term=search.value.trim().toLowerCase();
            return tracked.filter(item=>
                [item.name,item.barcode,item.category].some(value=>String(value??'').toLowerCase().includes(term)) &&
                ({low:+item.qty<=5,active:item.active,inactive:!item.active})[status.value]!==false);
        }
        function render() {
            const shown=visible();
            const stockRows=shown.map(item=>[
                item.name+' | Stock: '+item.qty+(+item.qty<=5?' | LOW':''),
                item.barcode, item.category,item.active?'Active':'Inactive',
                action('Adjust stock',async()=>{
                    const change=await nsStockDialog(item);
                    if(!change)return;
                    errorIf(await sb.rpc('pos_adjust',{p_item:item.id,p_delta:change.delta,p_reason:change.reason}));
                    await reload();
                })
            ]);
            list.replaceChildren(shown.length?table(['Product and quantity','Barcode','Category','Status',''],stockRows)
                :element('p','No tracked items match the filter.'));
        }
        search.oninput=status.onchange=render;
        actions.append(
            action('Stock movement history',async()=>{
                history.textContent='Loading recent stock movements…';
                try {
                    const entries=errorIf(await sb.from('pos_movements').select('*').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(200));
                    history.replaceChildren(element('h3','Recent stock movements'),
                        table(['Date','Product','Quantity change','Reason'],entries.map(m=>[
                            new Date(m.created_at).toLocaleString(),tracked.find(i=>i.id===m.item)?.name||m.item,m.delta,m.reason
                        ])));
                } catch(error) {
                    history.textContent=error.message;
                }
            }),
            action('Export stock CSV',()=>{
                const rows=visible().map(i=>[i.name,i.barcode,i.category,Number(i.qty),i.active?'Active':'Inactive']);
                csvFile('stock-'+stamp()+'.csv',[['Product','Barcode','Category','Quantity','Status'],...rows]);
            }),
            action('Print stock summary',()=>{
                printDocument('Stock summary',table(['Product','Category','Quantity','Status'],
                    visible().map(i=>[i.name,i.category,i.qty,i.active?'Active':'Inactive'])));
            })
        );
        render();

        const statusText=element('p','Loading supplier tools…');
        receiving.append(statusText);
        try {
            const response=await sb.from('pos_suppliers').select('*').order('name');
            if(missing(response.error)){
                statusText.textContent='Suppliers and Goods Received Notes are available after the optional POS database update.';
                return;
            }
            let suppliers=errorIf(response);
            if(!body.isConnected)return;
            function supplierDialog(supplier) {
                const name=element('input');name.required=true;name.maxLength=120;name.value=supplier?.name||'';
                const contact=element('input');contact.maxLength=200;contact.value=supplier?.contact||'';
                const active=element('input');active.type='checkbox';active.checked=supplier?.active??true;
                const {dialog,content}=formDialog(supplier?'Edit supplier':'Add supplier',async()=>{
                    if(!name.value.trim())throw Error('Enter a supplier name.');
                    const record={name:name.value.trim(),contact:contact.value.trim(),active:active.checked};
                    const query=sb.from('pos_suppliers');
                    if(supplier) errorIf(await query.update(record).eq('id',supplier.id));
                    else errorIf(await query.insert(record));
                    suppliers=errorIf(await sb.from('pos_suppliers').select('*').order('name'));
                    nsNotify('Supplier saved.');
                });
                content.append(field('Supplier name',name),field('Contact or phone',contact),field('Active supplier',active));
                document.body.append(dialog);dialog.showModal();
            }
            function receiptPrint(receipt) {
                const content=element('div');
                const total=receipt.lines.filter(l=>l.cost!=null).reduce((sum,l)=>sum+Math.round(Number(l.qty)*Number(l.cost)*100)/100,0);
                content.append(element('p',shop||''),
                    element('p','Supplier: '+receipt.supplier_name),
                    element('p','Date: '+new Date(receipt.received_at).toLocaleString()),
                    element('p','Supplier reference: '+(receipt.supplier_reference||'—')),
                    table(['Product','Received quantity','Unit cost'],receipt.lines.map(l=>[
                        l.name,l.qty,l.cost==null?'—':Number(l.cost).toFixed(2)
                    ])),element('p','Known-cost total: '+currency+' '+total.toFixed(2)));
                printDocument('Goods Received Note GRN-'+receipt.number,content);
            }
            function createReceipt() {
                const options=suppliers.filter(supplier=>supplier.active);
                const products=tracked.filter(item=>item.active);
                if(!options.length||!products.length) throw Error('Receiving requires an active supplier and an active tracked product.');
                const supplier=select([['Choose a supplier',''],...options.map(s=>[s.name,s.id])]);
                supplier.required=true;
                const reference=element('input');reference.maxLength=120;
                const lines=element('div',undefined,'pos-dialog-fields');
                const entries=[];
                const receiptId=crypto.randomUUID();
                const {dialog,content,submit}=formDialog('Receive goods',async()=>{
                    const data=entries.map(entry=>({
                        item:entry.item.value,qty:Number(entry.qty.value),
                        cost:entry.cost.value===''?null:Number(entry.cost.value)
                    }));
                    if(!data.length)throw Error('Add a receipt line.');
                    if(new Set(data.map(entry=>entry.item)).size!==data.length)throw Error('Combine quantities for repeated products.');
                    const result=errorIf(await sb.rpc('pos_receive_grn',{
                        p_id:receiptId,p_supplier:supplier.value,p_reference:reference.value.trim(),p_lines:data
                    }));
                    const receipt=Array.isArray(result)?result[0]:result;
                    if(receipt?.number && Array.isArray(receipt.lines)) receiptPrint(receipt);
                    else nsNotify('Stock was posted. Open GRN history to print the receipt.');
                    // Refresh failure does not make a posted receipt appear unsaved.
                    try {await reload();}
                    catch(error) {nsNotify('Stock was posted. Refresh inventory to view the new quantities. '+error.message);}
                });
                submit.textContent='Post stock & print GRN';
                function addLine() {
                    if(entries.length>=100)throw Error('A receipt supports up to 100 products.');
                    const row=element('div',undefined,'pos-receipt-line');
                    const item=select([['Choose a product',''],...products.map(p=>[p.name,p.id])]);
                    item.required=true;
                    const qty=element('input');qty.type='number';qty.required=true;qty.min='.001';qty.step='.001';qty.max='100000';qty.value='1';
                    const cost=element('input');cost.type='number';cost.min='0';cost.step='.01';cost.max='9999999';
                    const entry={item,qty,cost};
                    row.append(field('Product',item),field('Quantity received',qty),field('Unit cost (optional)',cost),
                        action('Remove',()=>{entries.splice(entries.indexOf(entry),1);row.remove();}));
                    entries.push(entry);
                    lines.append(row);
                }
                content.append(field('Supplier',supplier),field('Supplier invoice / delivery reference',reference),
                    lines,action('Add product line',addLine),
                    element('small','Posting increases stock for every line. Receipt costs are recorded on the GRN.'));
                addLine();document.body.append(dialog);dialog.showModal();
            }
            receiving.replaceChildren(
                action('Add supplier',()=>supplierDialog(null)),
                action('Supplier list',()=>{
                    history.replaceChildren(element('h3','Suppliers'),
                        table(['Supplier','Contact','Status',''],suppliers.map(s=>[s.name,s.contact,s.active?'Active':'Inactive',
                            action('Edit',()=>supplierDialog(s))])));
                }),
                action('Receive goods / GRN',createReceipt,'p'),
                action('GRN history',async()=>{
                    const records=errorIf(await sb.from('pos_grns').select('id,number,supplier_name,supplier_reference,received_at,lines')
                        .order('received_at',{ascending:false}).order('id',{ascending:false}).limit(200));
                    history.replaceChildren(element('h3','Recent Goods Received Notes'),
                        table(['Number','Supplier','Reference','Received',''],records.map(r=>[
                            'GRN-'+r.number,r.supplier_name,r.supplier_reference,new Date(r.received_at).toLocaleString(),
                            action('Print GRN',()=>receiptPrint(r))
                        ])));
                })
            );
        } catch(error) {
            statusText.textContent=error.message;
        }
    }

    return {element,action,field,select,errorIf,missing,table,printDocument,csvFile,inventory};
})();
