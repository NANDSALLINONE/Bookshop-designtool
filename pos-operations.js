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
    function categoryKey(name) {
        return 'category:'+String(name??'').trim().toLowerCase();
    }
    function categoryChoices(items,{all=false,uncategorized=false}={}) {
        const names=new Map();
        for(const item of items) {
            const label=String(item.category??'').trim();
            const key=categoryKey(label);
            if(label&&!names.has(key)) names.set(key,label);
        }
        const choices=[...names].sort((a,b)=>a[1].localeCompare(b[1])).map(([key,label])=>[label,key]);
        if(uncategorized) choices.unshift(['Uncategorized',categoryKey('')]);
        if(all) choices.unshift(['All categories','']);
        return choices;
    }
    function matchItem(item,term,category) {
        return (!category||categoryKey(item.category)===category) &&
            [item.name,item.barcode,item.category].some(value=>String(value??'').toLowerCase().includes(term));
    }
    function pagedTable(headings,reportRow,empty='No matching records.') {
        const root=element('div');
        const listing=element('div',undefined,'pos-table-scroll');
        const controls=element('div',undefined,'pos-paging');
        const count=element('p');
        count.setAttribute('role','status');
        const previous=action('Previous page',()=>{page--;render();});
        const next=action('Next page',()=>{page++;render();});
        controls.append(count,previous,next);
        root.append(listing,controls);
        const perPage=25;
        let data=[],page=0;
        function render() {
            const start=page*perPage;
            const last=Math.min(start+perPage,data.length);
            listing.replaceChildren(data.length?table(headings,data.slice(start,last).map(reportRow)):element('p',empty));
            count.textContent=data.length?'Showing '+(start+1)+'–'+last+' of '+data.length:'';
            previous.disabled=page===0;
            next.disabled=last>=data.length;
            previous.hidden=next.hidden=data.length<=perPage;
        }
        return {root,set(rows){data=rows;page=0;render();}};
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
            const controls=[cancel,...form.querySelectorAll('button[type="submit"]')].filter(control=>!control.disabled);
            controls.forEach(control=>control.disabled=true);
            status.textContent='Saving…';
            try {
                await save(event.submitter);
                dialog.close();
            } catch(error) {
                status.textContent=error.message;
            } finally {
                saving=false;
                controls.forEach(control=>control.disabled=false);
            }
        };
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        return {dialog,content,submit,footer};
    }
    async function inventory(body,{items,reload,shop,currency,labels,grnLabels}) {
        const tracked=items.filter(item=>item.tracked);
        const title=element('h2','Inventory');
        const actions=element('div',undefined,'pos-action-group');
        const filters=element('div',undefined,'pos-filters');
        const search=element('input');
        search.type='search';
        const status=select([['All statuses',''],['Low stock (5 or less)','low'],['Active','active'],['Inactive','inactive']]);
        filters.append(field('Search name, barcode or category',search),field('Stock status',status));
        const listing=pagedTable(['Product and quantity','Barcode','Category','Status','',''],item=>[
            item.name+' | Stock: '+item.qty+(Number(item.qty)<=5?' | LOW':''),
            item.barcode,item.category,item.active?'Active':'Inactive',
            action('Adjust stock',async()=>{
                const change=await nsStockDialog(item);
                if(!change)return;
                errorIf(await sb.rpc('pos_adjust',{p_item:item.id,p_delta:change.delta,p_reason:change.reason}));
                await reload();
            }),
            action('Price label',()=>labels(item))
        ],'No tracked items match the filter.');
        const history=element('div',undefined,'pos-table-scroll');
        const receiving=element('div',undefined,'pos-action-group');
        body.append(title, actions, receiving, filters, listing.root, history);
        function visible() {
            const term=search.value.trim().toLowerCase();
            return tracked.filter(item=>
                [item.name,item.barcode,item.category].some(value=>String(value??'').toLowerCase().includes(term)) &&
                ({low:+item.qty<=5,active:item.active,inactive:!item.active})[status.value]!==false);
        }
        const render=()=>listing.set(visible());
        search.oninput=status.onchange=render;
        actions.append(
            action('Price labels',()=>labels()),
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
                    table(['Product','Received quantity','Unit cost','Selling price at receipt'],receipt.lines.map(l=>[
                        l.name,l.qty,l.cost==null?'—':Number(l.cost).toFixed(2),
                        l.sale_price==null?'—':Number(l.sale_price).toFixed(2)
                    ])),element('p','Known-cost total: '+currency+' '+total.toFixed(2)));
                printDocument('Goods Received Note GRN-'+receipt.number,content);
            }
            async function createReceipt(existing) {
                if(existing && !errorIf(await sb.rpc('pos_grn_editable',{p_id:existing.id}))) {
                    throw Error('This GRN is locked because related stock has moved or the original stock posting could not be confirmed.');
                }
                const recordedLines=new Map((existing?.lines||[]).map(line=>[String(line.item),line]));
                const productsById=new Map(tracked.map(item=>[String(item.id),item]));
                const options=suppliers.filter(supplier=>supplier.active||supplier.id===existing?.supplier);
                const products=tracked.filter(item=>item.active||recordedLines.has(String(item.id)));
                if(!options.length||!products.length) throw Error('Receiving requires an active supplier and an active tracked product.');
                const supplier=select([['Choose a supplier',''],...options.map(s=>[s.name,s.id])]);
                supplier.required=true;
                if(existing) supplier.value=existing.supplier;
                const reference=element('input');reference.maxLength=120;reference.value=existing?.supplier_reference||'';
                const lines=element('div',undefined,'pos-dialog-fields');
                const entries=[];
                const receiptId=existing?.id||crypto.randomUUID();
                const labelSubmit=element('button','Save GRN & Print Price Labels');
                labelSubmit.type='submit';
                const {dialog,content,submit,footer}=formDialog(existing?'Edit GRN-'+existing.number:'Receive goods',async submitter=>{
                    const printPriceLabels=submitter===labelSubmit;
                    const data=entries.map(entry=>({
                        item:entry.item.value,qty:Number(entry.qty.value),
                        cost:entry.cost.value===''?null:Number(entry.cost.value)
                    }));
                    if(!data.length)throw Error('Add a receipt line.');
                    if(new Set(data.map(entry=>entry.item)).size!==data.length)throw Error('Combine quantities for repeated products.');
                    const arguments_={p_id:receiptId,p_supplier:supplier.value,p_reference:reference.value.trim(),p_lines:data};
                    if(existing) arguments_.p_expected=existing.request_payload;
                    const result=errorIf(await sb.rpc(existing?'pos_edit_grn':'pos_receive_grn',arguments_));
                    const receipt=Array.isArray(result)?result[0]:result;
                    const ready=receipt?.number&&Array.isArray(receipt.lines);
                    if(!ready) nsNotify(printPriceLabels
                        ?'Stock was updated. Open GRN history to print the price labels.'
                        :'Stock was updated. Open GRN history to print the receipt.');
                    else if(!printPriceLabels) {
                        try {receiptPrint(receipt);}
                        catch(error) {nsNotify('GRN saved. Could not open the receipt. '+error.message);}
                    }
                    // Refresh failure does not make a posted receipt appear unsaved.
                    try {await reload();}
                    catch(error) {nsNotify('Stock was posted. Refresh inventory to view the new quantities. '+error.message);}
                    if(ready&&printPriceLabels) {
                        try {grnLabels(receipt);}
                        catch(error) {nsNotify('GRN saved. Could not open price labels. '+error.message);}
                    }
                });
                submit.textContent=existing?'Save changes & print GRN':'Post stock & print GRN';
                footer.append(labelSubmit);
                function addLine(existingLine) {
                    if(entries.length>=100)throw Error('A receipt supports up to 100 products.');
                    const row=element('div',undefined,'pos-receipt-line');
                    const item=select([['Choose a product',''],...products.map(p=>[p.name,p.id])]);
                    item.required=true;
                    const qty=element('input');qty.type='number';qty.required=true;qty.min='.001';qty.step='.001';qty.max='100000';qty.value='1';
                    const cost=element('input');cost.type='number';cost.min='0';cost.step='.01';cost.max='9999999';
                    item.onchange=()=>{
                        const recorded=recordedLines.get(item.value);
                        cost.value=(recorded?recorded.cost:productsById.get(item.value)?.unit_cost)??'';
                    };
                    if(existingLine) {
                        item.value=existingLine.item;
                        qty.value=existingLine.qty;
                        cost.value=existingLine.cost??'';
                    }
                    const entry={item,qty,cost};
                    row.append(field('Product',item),field('Quantity received',qty),field('Unit cost (optional)',cost),
                        action('Remove',()=>{entries.splice(entries.indexOf(entry),1);row.remove();}));
                    entries.push(entry);
                    lines.append(row);
                }
                content.append(field('Supplier',supplier),field('Supplier invoice / delivery reference',reference),
                    lines,action('Add product line',addLine),
                    element('small',existing?'Saving adjusts stock by the quantity change. Related stock must still be untouched.':
                        'The saved product cost fills in when you select a product. Edit it here to record the supplier’s actual cost on this GRN.'));
                if(existing) existing.lines.forEach(addLine); else addLine();document.body.append(dialog);dialog.showModal();
            }
            function changeSellingPrice(receipt) {
                const matching=receipt.lines.map(line=>tracked.find(item=>String(item.id)===String(line.item))).filter(Boolean);
                if(!matching.length) throw Error('No tracked products from this GRN are available.');
                const product=select(matching.map(item=>[item.name,String(item.id)]));
                const price=element('input');
                price.type='number';price.required=true;price.min='0';price.max='9999999';price.step='.01';
                const historyPrice=element('p');
                const lookup=()=>matching.find(item=>String(item.id)===product.value);
                function fillPrice() {
                    const item=lookup();
                    price.value=item.price;
                    const saved=receipt.lines.find(line=>String(line.item)===product.value)?.sale_price;
                    historyPrice.textContent=saved==null?'Selling price at receipt was not recorded.':
                        'Selling price at receipt: '+currency+' '+Number(saved).toFixed(2);
                }
                product.onchange=fillPrice;
                fillPrice();
                const {dialog,content,submit}=formDialog('Change selling price · GRN-'+receipt.number,async()=>{
                    const item=lookup();
                    errorIf(await sb.rpc('pos_change_grn_selling_price',{
                        p_grn:receipt.id,p_item:item.id,p_price:price.valueAsNumber,p_expected_price:item.price
                    }));
                    nsNotify('Selling price updated for future sales.');
                    try {await reload();}
                    catch {nsNotify('Price saved. Refresh inventory to see the new price.');}
                });
                submit.textContent='Save selling price';
                content.append(field('Product from this GRN',product),historyPrice,field('New selling price ('+currency+')',price),
                    element('p','This updates the product price for future sales across all stock of this product. The original GRN keeps its recorded prices.'));
                document.body.append(dialog);dialog.showModal();
            }
            receiving.replaceChildren(
                action('Add supplier',()=>supplierDialog(null)),
                action('Supplier list',()=>{
                    history.replaceChildren(element('h3','Suppliers'),
                        table(['Supplier','Contact','Status',''],suppliers.map(s=>[s.name,s.contact,s.active?'Active':'Inactive',
                            action('Edit',()=>supplierDialog(s))])));
                }),
                action('Receive goods / GRN',()=>createReceipt(),'p'),
                action('GRN history',async()=>{
                    const records=errorIf(await sb.from('pos_grns').select('id,number,supplier,supplier_name,supplier_reference,received_at,lines,request_payload')
                        .order('received_at',{ascending:false}).order('id',{ascending:false}).limit(200));
                    history.replaceChildren(element('h3','Recent Goods Received Notes'),
                        table(['Number','Supplier','Reference','Received','','','',''],records.map(r=>[
                            'GRN-'+r.number,r.supplier_name,r.supplier_reference,new Date(r.received_at).toLocaleString(),
                            action('Print GRN',()=>receiptPrint(r)),action('Print price labels',()=>grnLabels(r)),
                            action('Edit GRN',()=>createReceipt(r)),
                            action('Change selling price',()=>changeSellingPrice(r))
                        ])));
                })
            );
        } catch(error) {
            statusText.textContent=error.message;
        }
    }

    const refundMethods=[['Cash','Cash'],['Card','Card'],['Bank','Bank']];
    function refundMethodLabel(receipt) {
        if(Number(receipt.cash_refund)<=0||receipt.credit_applied==null) return '—';
        if(receipt.refund_status==='paid') return receipt.refund_method;
        return receipt.refund_status==='pending'?'Pending':'Payment unrecorded';
    }

    function refundPaymentDialog(sale,receipt,currency,afterPayment,preferredMethod='') {
        const method=select([['Choose method',''],...refundMethods]);
        method.required=true;
        method.value=preferredMethod;
        const {dialog,content,submit}=formDialog('Pay refund · Invoice '+sale.number,async()=>{
            const paid=errorIf(await sb.rpc('pos_record_credit_refund',{
                p_sale:sale.id,p_return:receipt.id,p_method:method.value
            }));
            nsNotify('Refund payment recorded via '+paid.refund_method+'.');
            try { await afterPayment(paid); }
            catch { nsNotify('Refund payment was saved. Refresh POS to see the updated return.'); }
        });
        submit.textContent='Confirm refund paid';
        content.append(element('p','Refund to customer: '+currency+' '+Number(receipt.cash_refund).toFixed(2)),
            field('Refund method',method),
            element('p','Confirm after you have issued the refund. Cash deducts from the drawer on the payment date.'));
        document.body.append(dialog);
        dialog.showModal();
    }

    function printReturn(receipt,currency) {
        const content=element('div');
        content.append(element('p','Original invoice '+receipt.number+' · '+new Date(receipt.created_at).toLocaleString()),
            table(['Product','Returned quantity','Restocked','Refund'],receipt.lines.map(line=>[
                line.name,line.qty,line.restocked_item?'Yes':'—',currency+' '+Number(line.amount).toFixed(2)
            ])),element('p','Refund total: '+currency+' '+Number(receipt.total).toFixed(2)),
            element('p','Original payment method: '+receipt.payment));
        if(receipt.credit_applied!=null) content.append(
            element('p','Applied to credit: '+currency+' '+Number(receipt.credit_applied).toFixed(2)),
            element('p',(receipt.refund_status==='paid'?'Refund paid via '+receipt.refund_method:'Refund payable')+
                ': '+currency+' '+Number(receipt.cash_refund).toFixed(2))
        );
        if(receipt.refund_paid_at) content.append(element('p','Paid at: '+new Date(receipt.refund_paid_at)
            .toLocaleString('en-LK',{timeZone:'Asia/Colombo'})));
        if(receipt.remark) content.append(element('p','Remarks: '+receipt.remark));
        printDocument('Return receipt',content);
    }

    function returnSale(sale,{reload,currency}) {
        const existing=sale.config?.ns_returns||[];
        const remaining=sale.lines.map((line,index)=>Math.max(0,Math.round(1000*(
            Number(line.qty)-existing.flatMap(receipt=>receipt.lines)
                .filter(row=>row.line===index).reduce((sum,row)=>sum+Number(row.qty),0)
        ))/1000));
        const canReturn=remaining.some(qty=>qty>0);
        const isCredit=sale.payment==='Credit';
        const method=select([['Pay later',''],...refundMethods]);
        const remark=element('textarea');
        remark.maxLength=1000;
        remark.rows=2;
        const returnId=crypto.randomUUID();
        const controls=sale.lines.map((line,index)=>{
            const quantity=element('input');
            quantity.type='number';quantity.min='0';quantity.max=remaining[index];quantity.step='.001';
            quantity.placeholder='0';quantity.disabled=!remaining[index];
            quantity.setAttribute('aria-label','Return quantity for '+line.name+' (line '+(index+1)+')');
            return quantity;
        });
        const {dialog,content,submit}=formDialog('Return items · Invoice '+sale.number,async()=>{
            const lines=controls.map((input,line)=>({line,qty:Number(input.value)})).filter(entry=>entry.qty>0);
            if(!lines.length) throw Error('Enter the quantity to return.');
            const args={p_id:returnId,p_sale:sale.id,p_lines:lines,p_remark:remark.value.trim()};
            const receipt=errorIf(await sb.rpc(isCredit?'pos_record_credit_return':'pos_record_return',args));
            if(receipt.credit_applied!=null) {
                const refundLabel=receipt.refund_status==='paid'?'Refund paid via '+receipt.refund_method:'Refund payable';
                nsNotify('Return recorded. Credit reduced by '+currency+' '+Number(receipt.credit_applied).toFixed(2)+
                    '. '+refundLabel+': '+currency+' '+Number(receipt.cash_refund).toFixed(2)+'.');
            } else {
                nsNotify('Return recorded. Refund amount: '+currency+' '+Number(receipt.total).toFixed(2)+'. Issue the refund using your payment method.');
            }
            if(receipt.refund_status==='pending'&&method.value) {
                refundPaymentDialog(sale,receipt,currency,async paid=>{
                    printReturn(paid,currency);
                    await reload();
                },method.value);
            } else printReturn(receipt,currency);
            try { await reload(); } catch(error) { nsNotify('The return was saved. Refresh POS to see the updated stock.'); }
        });
        function updateSubmit() {
            submit.textContent=isCredit&&method.value?'Record return & review refund':'Record return & print';
        }
        method.onchange=updateSubmit;
        updateSubmit();
        const listing=element('div',undefined,'pos-table-scroll');
        listing.append(table(['Product','Sold','Available to return','Return quantity'],sale.lines.map((line,index)=>[
            line.name,line.qty,remaining[index],controls[index]
        ])));
        if(canReturn) {
            content.append(element('p','Tracked products are added back to stock. Discounts from the original bill are included in the refund amount.'),
                listing,field('Return remarks (optional)',remark));
            if(isCredit) content.append(field('Refund method for any amount due to the customer',method),
                element('small','The return reduces unpaid credit first. Review the exact refund amount, then confirm once you have paid it.'));
        } else {
            submit.hidden=true;
            content.append(element('p','All items on this invoice have been returned.'));
        }
        if(existing.length) {
            content.append(element('h3','Return history'));
            for(let receipt of existing) {
                const row=element('div',undefined,'pos-action-group');
                const paymentStatus=element('span',refundMethodLabel(receipt));
                row.append(action('Reprint return · '+new Date(receipt.created_at).toLocaleDateString(),
                    ()=>printReturn(receipt,currency)));
                if(isCredit&&Number(receipt.cash_refund)>0) row.append(paymentStatus);
                if(receipt.refund_status==='pending') {
                    const pay=action('Pay refund · '+currency+' '+Number(receipt.cash_refund).toFixed(2),()=>
                        refundPaymentDialog(sale,receipt,currency,async paid=>{
                            receipt=paid;
                            paymentStatus.textContent=refundMethodLabel(paid);
                            pay.remove();
                            await reload();
                        }));
                    row.append(pay);
                }
                content.append(row);
            }
        }
        document.body.append(dialog);dialog.showModal();
    }

    function findReturn(context) {
        const number=element('input');
        number.required=true;number.inputMode='numeric';number.pattern='[0-9]+';
        const {dialog,content,submit}=formDialog('Find a bill to return',async()=>{
            const sale=errorIf(await sb.from('pos_sales').select('*').eq('number',number.value.trim()).maybeSingle());
            if(!sale) throw Error('No invoice found with that number.');
            returnSale(sale,context);
        });
        submit.textContent='Find invoice';
        content.append(field('Invoice number (digits only)',number));
        document.body.append(dialog);dialog.showModal();
    }

    return {element,action,field,select,categoryKey,categoryChoices,matchItem,pagedTable,
        errorIf,missing,table,printDocument,csvFile,formDialog,inventory,returnSale,findReturn,printReturn,refundMethodLabel,refundPaymentDialog};
})();
