window.nsAsk=(title,value='',type='text')=>new Promise(resolve=>{const d=document.createElement('dialog');d.className='pos-dialog';const f=document.createElement('form');f.method='dialog';const h=document.createElement('h3');h.textContent=title;const i=document.createElement('input');i.type=type;i.value=value;if(type==='number')i.step='any';const ok=document.createElement('button');ok.textContent='Confirm';ok.value='ok';const cancel=document.createElement('button');cancel.textContent='Cancel';cancel.type='button';cancel.onclick=()=>d.close('cancel');f.append(h,i,ok,cancel);d.append(f);document.body.append(d);d.onclose=()=>{resolve(d.returnValue==='ok'?i.value:null);d.remove()};d.showModal();i.focus();i.select()});
document.addEventListener('DOMContentLoaded',()=>{for(const id of ['paper','spaper']){const s=document.getElementById(id);if(!s)continue;const i=document.createElement('input');i.id=id+'-custom';i.value='210,297';i.placeholder='Width,Height mm';i.title='Custom paper width and height in mm';s.after(i);const sync=()=>i.hidden=s.value!=='c';s.addEventListener('change',sync);sync();i.addEventListener('change',()=>{if(!/^\s*\d+(\.\d+)?\s*,\s*\d+(\.\d+)?\s*$/.test(i.value)||i.value.split(',').some(x=>+x<=0)){nsNotify('Enter positive width and height in mm');i.value='210,297'}})}});

window.nsStockDialog=item=>new Promise(resolve=>{const overlay=document.createElement('dialog');overlay.className='ns-stock-dialog';overlay.setAttribute('aria-label','Adjust inventory');overlay.innerHTML='<form class="ns-stock-form"><h2>Adjust inventory</h2><p class="stock-name"></p><label>Adjustment<select><option value="add">Add stock</option><option value="remove">Remove stock</option></select></label><label>Quantity<input type="number" min="0.001" step="any" required></label><label>Reason / reference<input required></label><p class="stock-error" role="alert"></p><div><button type="button">Cancel</button> <button type="submit">Confirm adjustment</button></div></form>';const f=overlay.querySelector('form'),q=f.querySelector('input[type=number]'),reason=f.querySelector('input:not([type])'),select=f.querySelector('select'),err=f.querySelector('.stock-error');f.querySelector('.stock-name').textContent=item.name+' | Current stock: '+item.qty;let result=null;function close(v){result=v;overlay.close()}overlay.addEventListener('close',()=>{overlay.remove();resolve(result)},{once:true});f.querySelector('button[type=button]').onclick=()=>close(null);f.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();close(null)}};f.onsubmit=e=>{e.preventDefault();const n=Number(q.value),delta=select.value==='remove'?-n:n;if(!Number.isFinite(n)||n<=0||Number(item.qty)+delta<0||!reason.value.trim()){err.textContent='Enter a valid quantity and reason. Stock cannot be negative.';return}close({delta,reason:reason.value.trim()})};document.body.append(overlay);overlay.showModal();q.focus()});

window.nsConfirm = message => new Promise(resolve => {
    const active = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'pos-dialog ns-confirm';
    dialog.setAttribute('aria-label', 'Confirm action');
    const form = document.createElement('form');
    form.method = 'dialog';
    const prompt = document.createElement('p');
    prompt.textContent = message;
    const cancel = document.createElement('button');
    cancel.value = 'cancel';
    cancel.textContent = 'Cancel';
    cancel.autofocus = true;
    const accept = document.createElement('button');
    accept.value = 'ok';
    accept.textContent = 'Confirm';
    form.append(prompt, cancel, accept);
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
        const confirmed = dialog.returnValue === 'ok';
        dialog.remove();
        if (active instanceof HTMLElement && active.isConnected) active.focus({preventScroll:true});
        resolve(confirmed);
    }, {once:true});
    dialog.showModal();
});

window.nsNotify = message => {
    let notice = document.getElementById('ns-notice');
    if (!notice) {
        notice = document.createElement('div');
        notice.id = 'ns-notice';
        notice.setAttribute('role','status');
        document.body.append(notice);
    }
    // A top-layer dialogue needs its status inside that layer.
    const dialogs = document.querySelectorAll('dialog[open]');
    (dialogs[dialogs.length-1] || document.body).append(notice);
    notice.textContent = String(message);
    notice.hidden = false;
    clearTimeout(notice.dismissTimer);
    notice.dismissTimer = setTimeout(() => {notice.hidden = true;},6500);
};
