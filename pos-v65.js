(()=>{
const el=id=>document.getElementById(id), node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n}, button=(text,fn)=>{const b=node('button',text);b.onclick=()=>Promise.resolve().then(fn).catch(e=>nsNotify(e.message));return b}, query=async q=>{const {data,error}=await q;if(error)throw Error(error.message);return data};
let access={design:true,pos:'none'}, items=[],cart=[],cfg={}, saleId=crypto.randomUUID(),busy=false, current='billing';
let frequentProducts=[];const money=n=>Number(n).toFixed(2), stock=()=>access.pos==='stock';
const root=node('section');root.id='v-pos';root.className='hide';el('v-des').before(root);const home=node('section');home.id='v-home';home.className='hide';root.before(home);
const fields={name:'Business name',address:'Address',phone:'Telephone',prefix:'Invoice prefix',title:'Receipt title',footer:'Footer message',currency:'Currency',paper:'Paper size'};
function input(label,value='',type='text'){const l=node('label',label),i=node('input');i.type=type;i.value=value;l.append(i);return [l,i]}
const posSections=()=>[['dashboard','◫ Dashboard'],['billing','▣ Billing'],['drawer','Cash Drawer'],['items','◇ Products & services'],...(stock()?[['stock','▤ Inventory']]:[]),['labels','Price labels'],['credit','Credit sales'],['reports','▥ Reports'],['settings','⚙ Settings']];
function show(t,labelOptions){current=t;rememberWorkspace('pos', t);root.replaceChildren();const bar=node('div');bar.className='pos-bar';bar.setAttribute('role','navigation');bar.setAttribute('aria-label','Point of Sale');for(const [k,v] of posSections()){const b=button(v,()=>show(k));b.classList.toggle('on',k===t);if(k===t)b.setAttribute('aria-current','page');if(k==='billing'){b.textContent=v+' · F8';b.title='Open POS Billing (F8)';b.setAttribute('aria-keyshortcuts','F8');}bar.append(b)};root.append(bar);
const shortcuts=node('div');shortcuts.className='pos-shortcuts';shortcuts.setAttribute('aria-label','Point of Sale keyboard shortcuts');
for(const [key,label] of [['Ctrl+Enter','Exact payment'],['F2','Complete sale & print'],['F8','Open billing'],['F9','Print last saved bill']]) {
    const hint=node('span');hint.append(node('kbd',key),document.createTextNode(label));shortcuts.append(hint);
}
root.append(shortcuts);const body=node('div');body.className='pos-body';root.append(body);if(t==='billing')billing(body);if(t==='drawer'){const panel=node('section');panel.className='pos-panel pos-cash-drawer';body.append(panel);nsPosDrawer.render(panel,cfg.currency||'LKR');}if(t==='items')catalog(body);if(t==='credit')nsPosCredit.render(body,{
    currency:cfg.currency||'LKR',refreshReceipt:sales=>{
        const latest=sales.find(sale=>sale.id===lastReceipt?.id);
        if(latest) lastReceipt={...lastReceipt,...latest};
    }
}).catch(error=>nsNotify(error.message));if(t==='stock')inventory(body);if(t==='labels')nsPosLabels.render(body,{
    items,currency:cfg.currency||'LKR',shop:me.shop?.trim()||cfg.name,allowStock:stock(),ownerId:me.id,...labelOptions
});if(t==='reports'||t==='dashboard')reports(body,t==='dashboard').catch(e=>body.append(node('p',e.message)));if(t==='settings'){body.classList.add('pos-settings');settings(body)}}
async function loadCatalog() {
    const catalog=[];
    for(let offset=0;;offset+=500) {
        const rows=await query(sb.from('pos_items').select('*').order('name').order('id').range(offset,offset+499));
        catalog.push(...rows);
        if(rows.length<500) return catalog;
    }
}
async function refresh() {
    const [catalog,settings,recent]=await Promise.all([
        loadCatalog(),
        query(sb.from('pos_settings').select('config').maybeSingle()),
        sb.from('pos_sales').select('lines').order('created_at',{ascending:false}).limit(500)
    ]);
    items=catalog;
    cfg=settings?.config||{name:me.shop||'',currency:'LKR',paper:'80mm',prefix:'INV-',title:'Receipt',footer:'Thank you!'};
    const names=new Map(), byId=new Map(), counts=new Map();
    for(const item of items.filter(item=>item.active)) {
        names.set(item.name,names.has(item.name)?null:item.id);
        byId.set(String(item.id),item);
    }
    for(const sale of recent.data||[]) {
        const used=new Set((sale.lines||[]).map(line=>Object.hasOwn(line,'item')?line.item:names.get(line.name)).filter(id=>byId.has(String(id))).map(String));
        for(const id of used) counts.set(id,(counts.get(id)||0)+1);
    }
    frequentProducts=[...counts].sort((a,b)=>b[1]-a[1]||byId.get(a[0]).name.localeCompare(byId.get(b[0]).name))
        .slice(0,10).map(([id])=>byId.get(id));
    if(!frequentProducts.length) frequentProducts=[...byId.values()].slice(0,10);
}
function add(i){const old=cart.find(x=>x.id&&x.id===i.id);if(old)old.qty++;else cart.push({id:i.id||null,name:i.name,qty:1,price:Number(i.price)});}
function asCents(amount) {
    const scaled=amount*100;
    return Math.round(scaled+Number.EPSILON*Math.abs(scaled));
}
function billLineAmounts(line) {
    if(!Number.isFinite(line.price)||!Number.isFinite(line.qty)) return {gross:0,net:0};
    const gross=asCents(line.qty*line.price);
    if(line.discount_percent!=null) {
        const rate=Math.min(100,Math.max(0,line.discount_percent));
        return {gross,net:gross-asCents(line.qty*line.price*rate/100)};
    }
    const perUnit=Math.min(line.price,Math.max(0,line.discount_per_unit||0));
    return {gross,net:asCents(line.qty*(line.price-perUnit))};
}
let discount=0,payment='Cash',received='',customer='',customerPhone='',warranty='',remark='',lastReceipt=null;
function billing(body){body.classList.add('pos-grid');const left=node('div'),right=node('div');body.append(left,right);left.className='pos-panel';right.className='pos-panel';left.append(node('h2','Products & services'),button('Return items / find invoice',()=>nsPosTools.findReturn({reload:refresh,currency:cfg.currency||'LKR'})));const [sl,s]=input('Search / barcode');s.id='pos-billing-search';left.append(sl);const cats=node('div');cats.className='pos-cats';let category='',categoryLabel='';
left.append(cats);
const activeItems=items.filter(item=>item.active);
for(const [label,key] of [['All items',''],...nsPosTools.categoryChoices(activeItems)]) {
    const control=button(label,()=>{
        category=key;
        categoryLabel=key?label:'';
        for(const other of cats.children) other.classList.toggle('on',other===control);
        filter();
    });
    control.classList.toggle('on',!key);
    cats.append(control);
}const tiles=node('div');tiles.className='pos-tiles';const tileHeading=node('h3');left.append(tileHeading,tiles);function filter(){
    const term=s.value.trim().toLowerCase();
    tileHeading.textContent=term?'Search results':categoryLabel||'Frequently used';
    tiles.replaceChildren();
    const shown=term?activeItems.filter(item=>nsPosTools.matchItem(item,term,''))
        :category?activeItems.filter(item=>nsPosTools.categoryKey(item.category)===category):frequentProducts;
    for(const i of shown){const b=button('',()=>addToBill(i));b.append(node('span',i.tracked?'▣':'◇'),node('strong',i.name),node('em',(cfg.currency||'LKR')+' '+money(i.price)));if(stock()&&i.tracked)b.append(node('small','Stock '+i.qty));tiles.append(b)}if(!tiles.children.length)tiles.append(node('p','No matching products. Add products in Products & services, or use Custom item / service.'))}s.oninput=filter;s.onkeydown=e=>{if(e.isComposing||e.keyCode===229)return;if(e.key==='Enter'&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey){const i=items.find(i=>i.active&&i.barcode&&i.barcode===s.value.trim());if(i){e.preventDefault();addToBill(i);s.select()}}};filter();left.append(button('Custom item / service',async()=>{const name=await nsAsk('Description');if(!name?.trim())return;const p=await nsAsk('Unit price','','number');if(p===null)return;if(!p.trim()||!Number.isFinite(+p)||+p<0)throw Error('Invalid price');addToBill({name:name.trim(),price:+p})}));right.append(node('h2','Current bill'));const list=node('div');right.append(list);const [dl,d]=input('Bill discount',discount,'number'),[rl,r]=input('Amount received',received,'number'),[cl,c]=input('Customer name (optional)',customer),[phoneLabel,phone]=input('Contact number (optional)',customerPhone,'tel');const pay=node('select');for(const x of ['Cash','Card','Bank','Credit']){const o=node('option',x);o.value=x;pay.append(o)}pay.value=payment;const total=node('h2'),change=node('p');total.className='pos-total';const lineTotals=new Map();
const validation=node('p');
validation.setAttribute('role','status');
c.maxLength=200;
c.autocomplete='off';
phone.maxLength=40;
phone.placeholder='07X XXX XXXX or +94';
phone.autocomplete='off';
r.min='0';
r.step='.01';
d.min='0';
d.step='.01';
function totals() {
    let itemDiscounts=0, net=0;
    for(const line of cart) {
        const amounts=billLineAmounts(line);
        itemDiscounts+=amounts.gross-amounts.net;
        net+=amounts.net;
    }
    return {itemDiscounts,net,due:net-asCents(discount)};
}
function billIssue(values) {
    for(const line of cart) {
        const perUnit=line.discount_per_unit||0;
        const rate=line.discount_percent??0;
        if(!Number.isFinite(line.qty)||line.qty<=0||!Number.isFinite(line.price)||line.price<0) {
            return 'Enter a valid quantity and price for '+line.name+'.';
        }
        if(perUnit<0||perUnit>line.price||Math.abs(perUnit-asCents(perUnit)/100)>1e-9) {
            return 'Discount per unit for '+line.name+' must be between zero and its unit price, with up to two decimals.';
        }
        if(rate<0||rate>100||Math.abs(rate-asCents(rate)/100)>1e-9) {
            return 'Percentage discount for '+line.name+' must be between 0 and 100, with up to two decimals.';
        }
    }
    if(discount<0||asCents(discount)>values.net||Math.abs(discount-asCents(discount)/100)>1e-9) {
        return 'Bill discount must be between zero and the subtotal after item discounts, with up to two decimals.';
    }
    return '';
}
const itemSummary=node('p');
function customerIssue(values) {
    if(nsPosCredit.phoneNumber(customerPhone)===null) return 'Enter a valid 10-digit Sri Lankan contact number or +94 number.';
    if(payment!=='Credit') return '';
    if(!customer.trim()||!customerPhone.trim()) return 'Credit sales require a customer name and contact number.';
    const deposit=Number(received);
    if(deposit<0||Math.abs(deposit-asCents(deposit)/100)>1e-9||asCents(deposit)>=values.due) {
        return 'Credit sales must have an unpaid balance. Enter a smaller amount received.';
    }
    return '';
}
function calc() {
    const values=totals(),issue=billIssue(values);
    for(const [line,output] of lineTotals) {
        const amount=billLineAmounts(line);
        output.textContent=money(amount.net/100)+(amount.gross!==amount.net?' (−'+money((amount.gross-amount.net)/100)+')':'');
    }
    d.max=String(values.net/100);
    itemSummary.textContent='Item discounts: '+money(values.itemDiscounts/100);
    itemSummary.hidden=!values.itemDiscounts;
    const message=issue||customerIssue(values);
    validation.textContent=message;
    validation.hidden=!message;
    total.textContent='Total: '+(cfg.currency||'LKR')+' '+(issue?'—':money(values.due/100));
    const isCredit=payment==='Credit';
    change.textContent=(isCredit?'Credit outstanding: ':'Balance: ')+(issue?'—':
        money(isCredit?Math.max(0,values.due/100-Number(received)):Number(received)-values.due/100));
    exactPayment.hidden=isCredit;
    c.required=phone.required=isCredit;
    cl.firstChild.textContent='Customer name'+(isCredit?' (required)':' (optional)');
    phoneLabel.firstChild.textContent='Contact number'+(isCredit?' (required)':' (optional)');
}
function addToBill(item){add(item);lines();calc();}
function lines() {
    list.replaceChildren();
    lineTotals.clear();
    cart.forEach((line,index)=>{
        const row=node('div');
        row.className='pos-line';
        const [qtyLabel,qty]=input('Qty',line.qty,'number');
        const [priceLabel,price]=input('Price',line.price,'number');
        const mode=nsPosTools.select([['Fixed / unit','fixed'],['Percentage (%)','percent']]);
        mode.value=line.discount_percent==null?'fixed':'percent';
        mode.setAttribute('aria-label','Discount type for '+line.name);
        const [discountLabel,itemDiscount]=input('Discount',line.discount_percent??line.discount_per_unit??'','number');
        const amount=node('output');
        amount.setAttribute('aria-label','Line total for '+line.name);
        qty.min='.001';
        qty.step='.001';
        price.min='0';
        price.step='.01';
        itemDiscount.min='0';
        itemDiscount.step='.01';
        itemDiscount.placeholder='0.00';
        function updateDiscountInput() {
            const percent=mode.value==='percent';
            itemDiscount.max=percent?'100':price.value;
            itemDiscount.setAttribute('aria-label',(percent?'Percentage discount for ':'Discount per unit for ')+line.name);
        }
        mode.onchange=()=>{
            delete line.discount_percent;
            delete line.discount_per_unit;
            if(mode.value==='percent') line.discount_percent=0;
            itemDiscount.value='';
            updateDiscountInput();
            calc();
        };
        updateDiscountInput();
        const changeQty=value=>{line.qty=value;qty.value=value;calc();};
        qty.oninput=()=>{line.qty=qty.valueAsNumber;calc();};
        price.oninput=()=>{line.price=price.valueAsNumber;updateDiscountInput();calc();};
        itemDiscount.oninput=()=>{
            if(mode.value==='percent') line.discount_percent=Number(itemDiscount.value);
            else line.discount_per_unit=Number(itemDiscount.value);
            calc();
        };
        lineTotals.set(line,amount);
        const modeLabel=nsPosTools.field('Discount type',mode);
        modeLabel.style.maxWidth='none';
        row.append(node('strong',line.name),button('−',()=>changeQty(Math.max(.001,Math.round(((line.qty||0)-1)*1000)/1000))),
            qtyLabel,button('+',()=>changeQty(Math.round(((line.qty||0)+1)*1000)/1000)),priceLabel,
            modeLabel,discountLabel,amount,
            button('Remove',()=>{cart.splice(index,1);lines();calc();}));
        list.append(row);
    });
}
lines();
d.oninput=()=>{discount=Number(d.value);calc();};
r.oninput=()=>{received=r.value;calc();};
const customerSuggestions=nsPosCustomers.attach(c,phone,()=>{
    customer=c.value;
    customerPhone=phone.value;
    calc();
});
pay.onchange=()=>{payment=pay.value;calc();};
pay.setAttribute('aria-label','Payment method');
const optional=node('details');optional.open=Boolean(warranty||remark);
optional.append(node('summary','Warranty & remarks (optional)'));
for(const [label,value,set] of [['Warranty terms',warranty,value=>{warranty=value;}],['Bill remarks',remark,value=>{remark=value;}]]) {
    const area=node('textarea');area.value=value;area.maxLength=1000;area.rows=2;
    area.oninput=()=>set(area.value);optional.append(nsPosTools.field(label,area));
}
async function completeSale(deliver,reservePrintWindow=false) {
    if(busy)return;
    const values=totals(),issue=billIssue(values)||customerIssue(values);
    if(issue) throw Error(issue);
    busy=true;
    const popup=reservePrintWindow?window.open('','_blank'):null;
    if(popup) popup.document.title='Completing sale…';
    let saved=false;
    try {
        const result=await query(sb.rpc('pos_checkout_with_contact',{
            p_id:saleId,p_lines:cart,p_discount:discount,p_payment:payment,p_received:Number(received),
            p_customer:customer,p_phone:nsPosCredit.phoneNumber(customerPhone),p_warranty:warranty,p_remark:remark
        }));
        saved=true;
        lastReceipt=result;
        cart=[];discount=0;received='';customer='';customerPhone='';warranty='';remark='';
        if(payment==='Credit') payment='Cash';
        saleId=crypto.randomUUID();
        try {await deliver(result,popup);}
        finally {
            try {await refresh();}
            catch {nsNotify('Sale saved. Refresh POS to load updated stock.');}
            show('billing');
        }
    } finally {
        if(!saved) popup?.close();
        busy=false;
    }
}
const saleActions=node('div');
saleActions.className='pos-action-group';
const completeAndPrint=button('Complete sale & print · F2',()=>{
    const preferences=nsPrinting.preferences();
    const direct=preferences.checkout==='direct'&&nsPrinting.native();
    return completeSale((receipt,popup)=>print(receipt,undefined,preferences.checkout==='preview',popup,Boolean(direct)),!direct);
});
completeAndPrint.className='p';
completeAndPrint.id='pos-complete-sale';
completeAndPrint.setAttribute('aria-keyshortcuts','F2');
saleActions.append(completeAndPrint,
    button('Complete sale & WhatsApp PDF',()=>completeSale(receipt=>receiptActions(receipt,true))));
const printLast=button('Print last bill · F9',printLastBill);
printLast.setAttribute('aria-keyshortcuts','F9');
saleActions.append(printLast);
if(lastReceipt) saleActions.append(button('Last bill options',()=>receiptActions(lastReceipt)));
const exactPayment=button('Exact payment · Ctrl+Enter',()=>{
    const values=totals(), issue=billIssue(values);
    if(issue) throw Error(issue);
    received=money(values.due/100);
    r.value=received;
    calc();
});
exactPayment.id='pos-exact-payment';
exactPayment.setAttribute('aria-keyshortcuts','Control+Enter');
right.append(itemSummary,dl,cl,phoneLabel,customerSuggestions,pay,rl,optional,validation,total,change,exactPayment,saleActions);
calc();
}
let catalogFilter={category:'',search:''};
function catalog(body) {
    const tools=nsPosTools;
    const actions=node('div');
    actions.className='pos-action-group';
    actions.append(button('Add product / service',()=>editItem(null)),button('Price labels',()=>show('labels')));
    const categories=tools.select(tools.categoryChoices(items,{all:true,uncategorized:true}));
    categories.value=catalogFilter.category;
    if(categories.selectedIndex<0) categories.value='';
    const search=node('input');
    search.type='search';search.placeholder='Name, barcode or category';search.value=catalogFilter.search;
    const filters=node('div');
    filters.className='pos-filters';
    filters.append(tools.field('Category',categories),tools.field('Search products and services',search));
    const listing=tools.pagedTable(
        ['Product or service','Category','Barcode','Selling price','Status',''],
        item=>{
            const label=button('Price label',()=>show('labels',{initial:item}));
            label.setAttribute('aria-label','Price label for '+item.name);
            const edit=button('Edit',()=>editItem(item));
            edit.disabled=Boolean(item.tracked)&&!stock();
            if(edit.disabled) edit.title='Stock access is required to edit this product';
            const rowActions=node('div');
            rowActions.className='pos-action-group';
            rowActions.append(edit,label);
            return [item.name,String(item.category??'').trim()||'Uncategorized',item.barcode||'—',
                (cfg.currency||'LKR')+' '+money(item.price),item.active?'Active':'Inactive',rowActions];
        },'No products or services match these filters.'
    );
    function update() {
        catalogFilter={category:categories.value,search:search.value};
        const term=search.value.trim().toLowerCase();
        listing.set(items.filter(item=>tools.matchItem(item,term,categories.value)));
    }
    categories.onchange=search.oninput=update;
    body.append(node('h2','Products & services'),actions,filters,listing.root);
    update();
}

function editItem(item) {
    const tools=nsPosTools;
    const [nameLabel,name]=input('Name',item?.name??'');
    name.required=true;
    const [barcodeLabel,barcode]=input('Barcode',item?.barcode??'');
    const barcodeStatus=node('small');
    barcodeStatus.setAttribute('role','status');
    let generatingBarcode=false;
    const generateBarcode=node('button','Generate barcode');
    generateBarcode.type='button';
    function updateBarcodeButton() {
        generateBarcode.disabled=generatingBarcode||Boolean(barcode.value.trim());
    }
    barcode.oninput=()=>{
        barcodeStatus.textContent='';
        updateBarcodeButton();
    };
    generateBarcode.onclick=async()=>{
        if(generateBarcode.disabled||submit.disabled) return;
        generatingBarcode=true;
        updateBarcodeButton();
        barcodeStatus.textContent='Checking barcode availability…';
        try {
            for(let attempt=0;attempt<8;attempt++) {
                // 14 digits fit the compact Code 128 label using digit pairs.
                const random=crypto.getRandomValues(new Uint32Array(2));
                const candidate='2999'+Array.from(random,n=>String(n%100000).padStart(5,'0')).join('');
                const matches=await query(sb.from('pos_items').select('id').eq('barcode',candidate).limit(1));
                if(!dialog.open||barcode.value.trim()) return;
                if(matches.length) continue;
                barcode.value=candidate;
                barcodeStatus.textContent='Barcode generated. Save the item to keep it.';
                barcode.focus();
                return;
            }
            barcodeStatus.textContent='Could not find an unused barcode. Try again.';
        } catch(error) {
            if(dialog.open&&!barcode.value.trim()) {
                barcodeStatus.textContent='Could not check barcodes. Check your connection and try again.';
            }
        } finally {
            generatingBarcode=false;
            updateBarcodeButton();
        }
    };
    updateBarcodeButton();
    const [priceLabel,price]=input('Selling price',item?.price??'','number');
    price.min='0';price.step='.01';price.required=true;
    const [costLabel,cost]=input('Unit cost (blank = unknown)',item?.unit_cost??'','number');
    cost.min='0';cost.step='.01';
    const choices=tools.categoryChoices(items,{uncategorized:true});
    const category=tools.select([...choices,['+ Create a category','new']]);
    category.value=tools.categoryKey(item?.category);
    const [newCategoryLabel,newCategory]=input('New category name');
    function toggleCategory() {
        const creating=category.value==='new';
        newCategoryLabel.hidden=!creating;
        newCategory.disabled=!creating;
        newCategory.required=creating;
    }
    category.onchange=()=>{toggleCategory();if(!newCategory.disabled)newCategory.focus();};
    toggleCategory();
    const [trackLabel,tracked]=input('Track stock','','checkbox');
    tracked.checked=Boolean(item?.tracked);
    trackLabel.hidden=!stock();
    const [activeLabel,active]=input('Active','','checkbox');
    active.checked=item?.active??true;
    const {dialog,content,submit}=tools.formDialog(item?'Edit product or service':'Add product or service',async()=>{
        if(generatingBarcode) throw Error('Wait for the barcode check to finish, then save.');
        const cleanName=name.value.trim();
        const typed=newCategory.value.trim();
        if(!cleanName)throw Error('Enter a product or service name.');
        if(category.value==='new'&&!typed)throw Error('Enter a name for the new category.');
        const categoryId=category.value==='new'?tools.categoryKey(typed):category.value;
        const savedCategory=categoryId===tools.categoryKey('')?'':choices.find(([,key])=>key===categoryId)?.[0]||typed;
        const {error}=await sb.rpc('pos_save_item_v61',{
            p_id:item?.id||null,p_name:cleanName,p_barcode:barcode.value.trim(),p_category:savedCategory,
            p_price:price.valueAsNumber,p_tracked:stock()&&tracked.checked,p_active:active.checked,
            p_cost:cost.value===''?null:cost.valueAsNumber
        });
        if(error?.code==='23505'&&error.message?.includes('pos_items_generated_barcode_unique')) {
            throw Error('This barcode is already in use. Clear it and generate a new one, or enter another barcode.');
        }
        if(error) throw Error(error.message);
        try {
            await refresh();
            catalogFilter={category:categoryId,search:''};
            if(current==='items')show('items');
        } catch(error) {
            nsNotify('Item saved. Refresh POS to load the latest catalog.');
        }
    });
    const barcodeActions=node('div');
    barcodeActions.className='pos-action-group';
    barcodeActions.append(generateBarcode,barcodeStatus);
    content.append(nameLabel,barcodeLabel,barcodeActions,tools.field('Category',category),newCategoryLabel,priceLabel,costLabel,trackLabel,activeLabel);
    document.body.append(dialog);
    dialog.showModal();
}
function inventory(body) {
    return nsPosTools.inventory(body,{
        items,shop:cfg.name||me.shop,currency:cfg.currency||'LKR',
        labels:item=>show('labels',{stockOnly:true,initial:item}),
        grnLabels:receipt=>show('labels',{receipt}),
        reload:async()=>{await refresh();if(current==='stock'&&body.isConnected)show('stock');}
    });
}
function reports(body,dashboard) {
    return nsPosReports.render(body,{dashboard,currency:cfg.currency||'LKR',reprint:receiptActions,reloadStock:refresh,loadItems:loadCatalog,items,stockEnabled:stock()});
}
async function receiptLogo(f){if(!f||!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>10000000)throw Error('Choose PNG, JPEG or WebP under 10 MB');const u=URL.createObjectURL(f);try{const im=new Image();im.src=u;await im.decode();const c=document.createElement('canvas'),scale=Math.min(1,384/Math.max(im.width,im.height));c.width=Math.max(1,Math.round(im.width*scale));c.height=Math.max(1,Math.round(im.height*scale));c.getContext('2d').drawImage(im,0,0,c.width,c.height);return c.toDataURL('image/png')}finally{URL.revokeObjectURL(u)}}
const templates=['modern','corporate','minimal'];
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
function invoice(s,c){const thermal=c.paper==='80mm'||!c.paper, theme=/^#[0-9a-f]{6}$/i.test(c.accent||'')?c.accent:'#eab308', t=templates.includes(c.template)?c.template:'modern', logo=/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(c.logo||'')&&c.showLogo!==false?`<img class="logo" src="${c.logo}" alt="Business logo">`:'';const rgb=theme.slice(1).match(/../g).map(x=>parseInt(x,16));const ink=(rgb[0]*.299+rgb[1]*.587+rgb[2]*.114)>150?'#111':'#fff';const details=s.config?.ns_bill_details||{};const billNotes=[['Warranty',details.warranty],['Remarks',details.remark]].filter(([,value])=>value).map(([label,value])=>`<p><strong>${label}</strong>
${esc(value)}</p>`).join('');const rows=s.lines.map((x,i)=>`<tr>${thermal?'':`<td>${i+1}</td>`}<td>${esc(x.name)}${nsPosReceiptPdf.discountText(x)?`<br><small>${esc(nsPosReceiptPdf.discountText(x))}</small>`:''}</td><td>${esc(x.qty)}</td><td>${money(x.price)}</td><td>${money(x.amount)}</td></tr>`).join('');return `<!doctype html><html><head><meta charset="utf-8"><title>Invoice</title><style>@page{size:${thermal?'auto':c.paper==='A5'?'A5':'A4'};margin:${thermal?'3mm':'10mm'}}*{box-sizing:border-box}body{margin:0;color:#171717;font:${thermal?'11px':'12px'} Arial,sans-serif;max-width:${thermal?'74mm':'100%'};print-color-adjust:exact;-webkit-print-color-adjust:exact}main{padding:${thermal?'0':'5mm'};border-left:${thermal||t==='minimal'?'0':'4px solid '+theme}}header{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}h1{font-size:${thermal?'18px':'27px'};margin:8px 0;overflow-wrap:anywhere}p{margin:5px 0;white-space:pre-wrap;overflow-wrap:anywhere}.logo{max-width:${thermal?'42mm':'32mm'};max-height:24mm;object-fit:contain}.meta{display:flex;justify-content:space-between;gap:10px;margin:22px 0}.meta div:last-child{text-align:right}table{width:100%;border-collapse:collapse;table-layout:auto}th,td{padding:${thermal?'5px 1px':'10px 5px'};text-align:right;overflow-wrap:anywhere}th:nth-child(${thermal?1:2}),td:nth-child(${thermal?1:2}){text-align:left}thead{display:table-header-group;background:${thermal||t==='minimal'?'white':theme};color:${thermal||t==='minimal'?'black':ink}}tr{break-inside:avoid}tbody tr:nth-child(even){background:${thermal?'white':'#f2f3f5'}}th{border-bottom:1px solid #777}.totals{margin:16px 0 0 auto;width:${thermal?'100%':'55%'};break-inside:avoid}.totals p{display:flex;justify-content:space-between;gap:8px}.grand{font-size:16px;font-weight:bold;padding:9px 0;border-top:2px solid ${thermal?'black':theme}}footer{text-align:center;margin-top:20px;white-space:pre-wrap;overflow-wrap:anywhere}.thermal header{display:flex;flex-direction:column-reverse;align-items:center;text-align:center}.thermal .meta{display:block;margin:12px 0}.thermal .meta div:last-child{text-align:left}.corporate header{border-bottom:4px solid ${theme};padding-bottom:12px}.minimal th{border-bottom:2px solid ${theme}}@media print{body{width:100%}}</style></head><body><main class="${thermal?'thermal ':''}${t}"><header><div><h1>${esc(c.name||me.shop||'Business')}</h1><p>${esc(c.address)}</p><p>${esc(c.phone)}</p></div>${logo}</header><section class="meta"><div><strong>Bill to</strong><p>${esc(s.customer||'Walk-in customer')}</p>${nsPosCredit.contact(s)?`<p>${esc(nsPosCredit.contact(s))}</p>`:''}</div><div><strong>${esc(c.title||(thermal?'Receipt':'Invoice'))}</strong><p>${esc(c.prefix||'INV-')}${esc(s.number)}</p><p>${esc(new Date(s.created_at).toLocaleString())}</p></div></section><table><thead><tr>${thermal?'':'<th>No.</th>'}<th>Description</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table><section class="totals">${nsPosReceiptPdf.summary(s,c.currency||'LKR').map(([label,value])=>`<p${label==='Total'?' class="grand"':''}><span>${esc(label)}</span><span>${esc(value)}</span></p>`).join('')}</section>${billNotes}<footer>${esc(c.footer||'Thank you!')}</footer></main></body></html>`}
function settings(body){const controls={};body.append(node('h2','Receipt settings'),button('Backup settings',()=>nsAccountBackup.open(access.pos)),button('Printer settings',()=>nsPrinting.open()));let logo=cfg.logo||'';for(const [k,v] of Object.entries(fields)){const [l,x]=input(v,cfg[k]||'');if(k==='paper'){const s=node('select');for(const p of ['80mm','A5','A4'])s.append(node('option',p));s.value=cfg.paper||'80mm';l.replaceChild(s,x);controls[k]=s}else controls[k]=x;body.append(l)}const [al,accent]=input('Theme colour',cfg.accent||'#eab308','color');body.append(al);const [ll,showLogo]=input('Show logo','','checkbox');showLogo.checked=cfg.showLogo!==false;body.append(ll);const file=node('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';body.append(node('label','Receipt logo (optional)'),file);let template=cfg.template||'modern';const thumbs=node('div');thumbs.style.cssText='display:flex;gap:12px;flex-wrap:wrap';thumbs.className='invoice-templates';body.append(node('h3','Invoice templates'),thumbs);const sample={number:'00001',created_at:new Date().toISOString(),customer:'Sample customer',lines:[{name:'Printing service',qty:2,price:50,amount:100}],total:100,discount:0,payment:'Cash',received:100};const values=()=>({...cfg,...Object.fromEntries(Object.entries(controls).map(([k,v])=>[k,v.value])),accent:accent.value,template,logo,showLogo:showLogo.checked});function preview(){thumbs.replaceChildren();for(const t of templates){const card=node('div');card.style.cssText='width:180px;border:2px solid '+(t===template?'#34d399':'#475569')+';padding:6px;border-radius:8px';const frame=node('iframe');frame.setAttribute('sandbox','');frame.title=t+' invoice thumbnail';frame.style.cssText='width:100%;height:220px;background:white;pointer-events:none';frame.srcdoc=invoice(sample,{...values(),paper:'A5',template:t}).replace('</style>','body{zoom:.48}</style>');card.append(frame,button(t,()=>{template=t;preview()}));thumbs.append(card)}}file.onchange=async()=>{try{logo=await receiptLogo(file.files[0]);preview()}catch(e){nsNotify(e.message)}};body.append(button('Use account business logo',async()=>{const x=await query(sb.from('business_logos').select('image').eq('user_id',me.id).maybeSingle());logo=x?.image||'';if(!logo)nsNotify('No business logo uploaded for this account');preview()}),button('Remove receipt logo',()=>{logo='';preview()}));for(const x of [...Object.values(controls),accent,showLogo])x.addEventListener('change',preview);preview();body.append(button('Preview selected receipt',()=>print(sample,values(),true)),button('Save settings',async()=>{const next=values();await query(sb.from('pos_settings').upsert({owner:me.id,config:next}));cfg=next;nsNotify('Settings saved')}))}
async function printLastBill() {
    if(busy)return;
    if(lastReceipt) return print(lastReceipt);
    const popup=window.open('','_blank');
    if(!popup) {nsNotify('Allow the print preview window and try again.');return;}
    popup.document.title='Loading last saved bill…';
    try {
        const receipt=await query(sb.from('pos_sales').select('*').order('created_at',{ascending:false})
            .order('id',{ascending:false}).limit(1).maybeSingle());
        if(!receipt) {popup.close();nsNotify('There is no saved bill to print yet.');return;}
        if(!popup.closed) await print(receipt,undefined,false,popup);
    } catch(error) {popup.close();nsNotify(error.message);}
}
async function print(s,override,preview=false,popup=null,direct=false) {
    const config=override||s.config||{};
    const html=invoice(s,config);
    const desktop=nsPrinting.native();
    const printer=nsPrinting.preferences().invoice;
    const paper=['80mm','A5','A4'].includes(config.paper)?config.paper:'80mm';
    if(direct&&desktop) {
        try {
            await desktop.printDocument(html,{printer,paper});
            nsNotify('Bill sent to the printer.');
        } catch(error) {
            nsNotify('Sale saved. '+error.message+' Open Last bill options to retry.');
        }
        return;
    }
    const w=popup&&!popup.closed?popup:window.open('','_blank');
    if(!w){nsNotify('Print window unavailable. Open Last bill options or reprint from sales history.');return;}
    w.document.open();
    w.document.write(html);
    w.document.close();
    const toolbar=w.document.createElement('aside');
    toolbar.style.cssText='position:sticky;top:0;z-index:1;display:flex;gap:8px;padding:12px;background:#eef1fa';
    function control(label,fn) {
        const b=w.document.createElement('button');
        b.textContent=label;b.onclick=fn;toolbar.append(b);
        return b;
    }
    const dialogButton=control('Print dialog · F9',()=>w.print());
    dialogButton.setAttribute('aria-keyshortcuts','F9');
    w.addEventListener('keydown',event=>{
        if(event.key==='F9'&&!event.defaultPrevented&&!event.repeat&&!event.isComposing&&
            !event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey) {
            event.preventDefault();w.print();
        }
    });
    if(desktop&&printer) {
        const selected=control('Print to bill printer',async()=>{
            selected.disabled=true;
            try {await desktop.printDocument(html,{printer,paper});nsNotify('Bill sent to the printer.');}
            catch(error){status.textContent=error.message;}
            finally {selected.disabled=false;}
        });
    }
    control('Close',()=>w.close());
    const status=w.document.createElement('span');
    status.setAttribute('role','status');
    toolbar.append(status);
    const style=w.document.createElement('style');
    style.textContent='@media print{#receipt-print-controls{display:none!important}}';
    toolbar.id='receipt-print-controls';
    w.document.head.append(style);
    w.document.body.prepend(toolbar);
    await Promise.allSettled([...w.document.images].map(image=>image.decode()));
    if(w.closed)return;
    w.focus();
    if(preview)dialogButton.focus();
    else w.print();
}


function receiptActions(receipt,openWhatsApp=false) {
    const dialog=node('dialog');
    dialog.className='pos-dialog ns-pos-dialog';
    const heading=node('h2','Bill options');
    dialog.setAttribute('aria-label',heading.textContent);
    const status=node('p');
    status.setAttribute('role','status');
    const savedConfig=receipt.config||{};
    const paper=nsPosTools.select([['80 mm receipt','80mm'],['A5','A5'],['A4','A4']]);
    const template=nsPosTools.select([['Modern','modern'],['Corporate','corporate'],['Minimal','minimal']]);
    paper.value=savedConfig.paper||'80mm';
    template.value=savedConfig.template||'modern';
    const config=()=>({...savedConfig,paper:paper.value||'80mm',template:template.value||'modern'});
    const printButton=button('Print · F9',()=>print(receipt,config()));
    printButton.setAttribute('aria-keyshortcuts','F9');
    dialog.addEventListener('keydown',event=>{
        if(event.key==='F9'&&!event.defaultPrevented&&!event.repeat&&!event.isComposing&&
            !event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey) {
            event.preventDefault();printButton.click();
        }
    });
    const saveButton=button('Save PDF',async()=>{
        const file=await prepare();
        if(dialog.open) download(file,file.name);
    });
    const shareButton=button('WhatsApp PDF',prepareWhatsApp);
    const closeButton=button('Close',()=>dialog.close());
    const actions=node('div');
    actions.className='pos-action-group';
    actions.append(printButton,saveButton,shareButton,closeButton);
    const shareActions=node('div');
    shareActions.className='pos-action-group';
    shareActions.hidden=true;
    const savedContact=nsPosCredit.contact(receipt);
    dialog.append(heading);
    if(savedContact) dialog.append(node('p','Customer WhatsApp number: '+savedContact));
    dialog.append(nsPosTools.field('Paper size',paper),nsPosTools.field('Invoice template',template),actions,status,shareActions);
    let preparing;
    for(const control of [paper,template]) control.onchange=()=>{
        preparing=null;
        shareActions.hidden=true;
        shareActions.replaceChildren();
        status.textContent='';
    };
    async function prepare() {
        if(!preparing) {
            status.textContent='Preparing PDF…';
            saveButton.disabled=shareButton.disabled=paper.disabled=template.disabled=true;
            const selected=config();
            preparing=nsPosReceiptPdf.build(receipt,me.shop,selected,invoice(receipt,selected)).then(file=>{
                status.textContent='PDF ready.';
                return file;
            }).catch(error=>{
                status.textContent=error.message||'Could not prepare the bill PDF.';
                preparing=null;
                throw error;
            }).finally(()=>{saveButton.disabled=shareButton.disabled=paper.disabled=template.disabled=false;});
        }
        return preparing;
    }
    async function prepareWhatsApp() {
        const file=await prepare();
        if(!dialog.open) return;
        const payload={files:[file]};
        const canShare=typeof navigator.share==='function'&&navigator.canShare?.(payload);
        const fallback=node('a','Download PDF & open WhatsApp');
        const message=encodeURIComponent('Please find your bill attached.');
        fallback.href=savedContact?'https://wa.me/'+savedContact.slice(1)+'?text='+message:
            'https://api.whatsapp.com/send?text='+message;
        fallback.target='_blank';
        fallback.rel='noopener noreferrer';
        fallback.style.color='inherit';
        fallback.onclick=()=>download(file,file.name);
        shareActions.replaceChildren();
        if(savedContact) shareActions.append(fallback);
        if(canShare) {
            shareActions.append(button('Choose WhatsApp in share menu',async()=>{
                try {await navigator.share(payload);}
                catch(error) {
                    if(error.name!=='AbortError') status.textContent='Use the download and attach option to share this PDF.';
                }
            }));
        }
        if(!savedContact) shareActions.append(fallback);
        shareActions.hidden=false;
        status.textContent=savedContact?'Open WhatsApp to load the saved customer number, then attach the downloaded PDF.':canShare?'Choose WhatsApp in the share menu. You can also download and attach the PDF yourself.'
            :'Download the PDF, then attach it to your chat in WhatsApp.';
    }
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
    if(openWhatsApp) prepareWhatsApp().catch(error=>nsNotify(error.message));
}

const artwork=node('section'),nameCards=node('section'),designMenu=node('section'),paperStudio=node('section');
designMenu.id='v-design-menu';
designMenu.className='hide';
root.before(designMenu);
paperStudio.id='v-paper';
paperStudio.className='hide';
root.before(paperStudio);
for(const [id,section] of [['free',artwork],['card',nameCards]]) {
 section.id='v-'+id;
 section.className='fd-workspace hide';
 root.before(section);
}
const studioTab=window.tab;
const oldInit=init;
let initializing=null, initialized=false, workspace='home', loadedPOS=false, posRequest;
let studioViews=[];
let resumeDesign, resumePOS, resumeTool;
const lastView={};
const resumeKey='ns-suite-resume:';
let paperFrame,paperRoute;
function paperStudioFonts() {
 return fonts.filter(font=>!fontLoadErrors.has(font.name)).map(font=>({
  ...fontMetadata(font),face:[...document.fonts].find(face=>face.status==='loaded'&&face.family.replace(/^["']|["']$/g,'')===font.name)
 }));
}
function openPaperStudio(view) {
 paperRoute=view;
 if(!paperFrame) {
  const source=new URL('Paper-Studio.html?v=paper-word1',location.href);
  const status=node('p','Loading Paper Studio…');
  status.setAttribute('role','status');
  const fallback=node('a','Open Paper Studio directly');
  fallback.href=source.href;
  fallback.hidden=true;
  paperFrame=node('iframe');
  paperFrame.addEventListener('load',()=>{
   if(paperFrame.contentWindow?.nsPaperStudio) {
    status.hidden=true;
    paperFrame.contentWindow.nsPaperStudio.show(paperRoute,paperStudioFonts());
   } else {
    status.textContent='Paper Studio could not load in this workspace.';
    fallback.hidden=false;
   }
  });
  paperFrame.src=source.href;
  paperStudio.append(status,fallback,paperFrame);
 }
 paperFrame.title=view==='ocr'?'Image to text':'Paper Studio';
 paperFrame.contentWindow?.nsPaperStudio?.show(view,paperStudioFonts());
}
function rememberWorkspace(kind,view) {
 if(!me?.id||lastView[kind]===view)return;
 lastView[kind]=view;
 try {localStorage.setItem(resumeKey+me.id+':'+kind,view);} catch {}
}
function refreshResumeControls() {
 const design=access.design&&studioViews.includes(lastView.design);
 const pos=access.pos!=='none'&&posSections().some(([id])=>id===lastView.pos);
 if(resumeDesign)resumeDesign.hidden=!design;
 if(resumeTool)resumeTool.hidden=!design;
 if(resumePOS)resumePOS.hidden=!pos;
}
function syncNav(t) {
 const nav=el('nav');
 for(const b of nav.querySelectorAll('button[id^="t-"]')) {
  const admin=['t-usr','t-fnt'].includes(b.id);
  b.hidden=admin ? me?.role!=='admin' : workspace!=='design';
 }
 for(const b of nav.querySelectorAll('[data-module]')) {
  const active=b.dataset.module===workspace;
  b.classList.toggle('on',active);
  if(active)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
 }
 for(const b of nav.querySelectorAll('button[id^="t-"]')) {
  if(b.id==='t-'+(t==='card'?'free':t))b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
 }
 const menu=el('project-menu');
 menu.hidden=workspace!=='design'||['design-menu','education','free','card','paper','ocr'].includes(t);
 menu.open=false;
 document.querySelector('.ui').dataset.workspace=workspace;
 window.dispatchEvent(new CustomEvent('ns-workspace',{detail:t}));
}
async function openPOS() {
 if(loadedPOS||posRequest)return;
 const status=node('p','Loading Point of Sale…');
 status.setAttribute('role','status');
 root.replaceChildren(status);
 posRequest=refresh();
 try {await posRequest;loadedPOS=true;show(current);}
 catch(e) { status.textContent=e.message;root.append(button('Retry',openPOS)); }
 finally {posRequest=null;}
}
window.tab=function(t,posView='billing') {
 const admin=['usr','fnt'].includes(t);
 if(t!=='home'&&!nsSuiteSubscriptions.canWork(me))return;
 if(t==='pos'&&access.pos==='none')return;
 if(admin&&me?.role!=='admin')return;
 if(!['pos','home'].includes(t)&&!admin&&(!access.design||(t!=='design-menu'&&!studioViews.includes(t))))return;
 if(studioViews.includes(t))rememberWorkspace('design',t);
 if(t==='home'||t==='design-menu')refreshResumeControls();
 workspace=t==='pos'?'pos':t==='home'?'home':admin?'admin':'design';
 root.classList.toggle('hide',t!=='pos');
 home.classList.toggle('hide',t!=='home');
 designMenu.classList.toggle('hide',t!=='design-menu');
 artwork.classList.toggle('hide',t!=='free');
 nameCards.classList.toggle('hide',t!=='card');
 const paperView=t==='paper'||t==='ocr';
 paperStudio.classList.toggle('hide',!paperView);
 studioTab(['home','pos','design-menu','free','card','paper','ocr'].includes(t)?'__none':t);
 if(paperView)openPaperStudio(t);
 if(t==='free'||t==='card') {
  const panel=t==='card'?nameCards:artwork;
  nsFreeDesign.show(panel,me.id+':'+t,()=>tab('design-menu'),t==='card'?'card':'square');
  el('t-free')?.classList.add('on');
 }
 syncNav(t);
 if(t==='pos') {
  current=posSections().some(([id])=>id===posView)?posView:'billing';
  rememberWorkspace('pos',current);
  if(loadedPOS)show(current);
  else openPOS();
 }
};
init=function() {
 if(initialized)return Promise.resolve();
 if(initializing)return initializing;
 initializing=(async()=>{
   const {data:{user},error}=await sb.auth.getUser();
   if(error)throw error;
   if(!user){
    const missing=new Error('Your session ended. Please sign in again.');
    missing.name='AuthSessionMissingError';
    throw missing;
   }
   access=(await query(sb.from('suite_access').select('*').eq('user_id',user.id).maybeSingle()))||{design:true,pos:'none'};
   await oldInit(user,access.design);
   if(!nsSuiteSubscriptions.canWork(me))access={design:false,pos:'none'};
   if(me.role==='admin'&&nsSuiteSubscriptions.canWork(me))access={design:true,pos:'stock'};
   const nav=el('nav');
   studioViews=[...nav.querySelectorAll('button[id^="t-"]')].map(b=>b.id.slice(2)).filter(t=>!['usr','fnt'].includes(t));
   if(access.design){
    const free=button('Free Design',()=>tab('free'));
    free.id='t-free';
    free.title='Free Design';
    const mark=node('span','✦');
    mark.className='nav-icon';
    mark.setAttribute('aria-hidden','true');
    const name=node('span','Free Design');
    name.className='nav-label';
    free.replaceChildren(mark,name);
    el('suite-account').before(free);
    studioViews.push('free','card','paper','ocr');
    for(const [id,label] of [['paper','Paper Studio'],['ocr','Image to text']]){
     const tool=button(label,()=>tab(id));
     tool.id='t-'+id;
     el('suite-account').before(tool);
    }
    const dictionary=button('Dictionary',()=>nsSuiteDictionary.open());
    dictionary.id='t-dictionary';
    dictionary.type='button';
    dictionary.setAttribute('aria-haspopup','dialog');
    el('suite-account').before(dictionary);
   }
   for(const kind of ['design','pos']){
    try {lastView[kind]=localStorage.getItem(resumeKey+me.id+':'+kind);} catch {}
   }
   const modules=[['home','Home',()=>tab('home')]];
   if(access.design)modules.push(['design','Design Studio',()=>tab('design-menu')]);
   if(access.pos!=='none')modules.push(['pos','Point of Sale',()=>tab('pos')]);
   for(const [key,label,fn] of modules.reverse()) {
    const b=button(label,fn);
    b.dataset.module=key;
    nav.prepend(b);
   }
   home.replaceChildren(node('h1','Home'),node('p','Choose a workspace to get started.'));
   const workspaceMenu=node('div'),cards=node('div'),resume=node('div');
   cards.className='suite-cards';
   resume.className='ns-home-actions ns-workspace-resume';
   workspaceMenu.append(cards,resume);
   const backup=node('div');backup.className='ns-home-actions';
   if(nsSuiteSubscriptions.canWork(me)){
    backup.append(button('Local backup',()=>nsAccountBackup.open(access.pos)),button('Printer settings',()=>nsPrinting.open()),button('Dictionary',()=>nsSuiteDictionary.open()));
    if(!access.design)backup.append(button('Generate AI illustration',()=>nsSuiteArt.openDownload()));
   }
   nsSuitePayments.attach(backup,user,me.role==='admin');
   home.append(workspaceMenu,backup);
   nsSuiteSubscriptions.attachHome(workspaceMenu,backup,user,me);
   function card(kind,title,desc,fn) {
    const b=button('',fn);
    b.dataset.card=kind;
    b.append(node('strong',title),node('small',desc),node('span','Open workspace →'));
    cards.append(b);
   }
   if(access.design){
    card('design','Design Studio','Stickers, covers, artwork and other print designs',()=>tab('design-menu'));
    resumeDesign=button('Resume Design Studio',()=>tab(lastView.design));
    resume.append(resumeDesign);
    resumeTool=button('Resume last design tool',()=>tab(lastView.design));
    const actions=node('div'),tiles=node('div');
    actions.className='ns-workspace-resume';
    actions.append(button('← Home',()=>tab('home')),resumeTool);
    designMenu.append(actions,node('h1','Design Studio'),node('p','Choose a design tool.'),tiles);
    nsFreeDesign.menu(tiles,studioViews,id=>tab(id));
   }
   if(access.pos!=='none'){
    card('pos','Point of Sale',stock()?'Billing, inventory and sales reports':'Billing, products and sales reports',()=>tab('pos'));
    resumePOS=button('Resume Point of Sale',()=>tab('pos',lastView.pos));
    resume.append(resumePOS);
   }
   if(nsSuiteSubscriptions.canWork(me)&&!access.design&&access.pos==='none')home.append(node('p','Contact your administrator to enable a workspace.'));
   tab('home');
   el('app').classList.remove('hide');
   el('login').classList.add('hide');
   if(nsSuiteSubscriptions.canWork(me))nsAccountBackup.start(user.id,access.pos);
   initialized=true;
 })().finally(()=>{initializing=null});
 return initializing;
};
document.addEventListener('keydown',event=>{
    const exact=event.key==='Enter'&&event.ctrlKey;
    const functionKey=['F2','F8','F9'].includes(event.key)&&!event.ctrlKey;
    if(!(exact||functionKey)||event.repeat||event.defaultPrevented||event.isComposing||event.keyCode===229||
        event.altKey||event.metaKey||event.shiftKey||!initialized||
        access.pos==='none'||!nsSuiteSubscriptions.canWork(me)||document.querySelector('dialog[open]')) return;
    if(exact||event.key==='F2') {
        if(workspace!=='pos'||current!=='billing'||!loadedPOS||busy||!cart.length)return;
        const action=el(exact?'pos-exact-payment':'pos-complete-sale');
        if(!action||action.hidden||action.disabled)return;
        event.preventDefault();
        action.click();
        return;
    }
    if(event.key==='F9') {
        if(workspace!=='pos'||busy) return;
        event.preventDefault();
        printLastBill().catch(error=>nsNotify(error.message));
        return;
    }
    event.preventDefault();
    if(workspace==='pos'&&current==='billing'&&loadedPOS) {
        el('pos-billing-search')?.focus();
        return;
    }
    tab('pos');
    const pending=posRequest;
    if(pending) pending.then(()=>{if(workspace==='pos'&&current==='billing') el('pos-billing-search')?.focus();},()=>{});
    else el('pos-billing-search')?.focus();
});
window.addEventListener('ns-account-backup-restored',()=>{
 loadedPOS=false;
 if(access.design)loadAll().catch(error=>nsNotify(error.message));
 if(!root.classList.contains('hide'))openPOS();
});
const oldUsers=loadUsers;
loadUsers=async function(){
 await oldUsers();
 const table=el('ulist');
 table.rows[0]?.append(node('th','Suite package'));
 if(!table.rows.length)return;
 const all=await query(sb.from('suite_access').select('*'));
 for(const row of [...table.rows].slice(1)){
  const id=row.querySelector('[data-id]')?.dataset.id;
  if(!id)continue;
  const shopCell=row.cells[1];
  const [shopLabel,shop]=input('Shop name',shopCell.textContent.trim());
  shop.maxLength=120;
  const saveShop=button('Save shop name',async()=>{
   const name=shop.value.trim();
   if(!name)throw Error('Enter a shop name.');
   const saved=await query(sb.from('profiles').update({shop:name}).eq('id',id).select('shop').single());
   shop.value=saved.shop;
   if(id===me.id)me.shop=saved.shop;
   nsNotify('Shop name saved.');
  });
  shopCell.replaceChildren(shopLabel,saveShop);
  const a=all.find(x=>x.user_id===id)||{design:true,pos:'none'},td=row.insertCell(),[l,c]=input('Design Tool','','checkbox');
  c.checked=a.design;
  const s=node('select');
  for(const v of ['none','basic','stock'])s.append(node('option',v));
  s.value=a.pos;
  td.append(l,s,button('Save package',()=>query(sb.from('suite_access').upsert({user_id:id,design:c.checked,pos:s.value})).then(()=>nsNotify('Package saved'))));
 }
};
})();
