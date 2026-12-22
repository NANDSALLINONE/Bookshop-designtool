(()=>{
'use strict';

const $c=id=>document.getElementById(id);
const clone=structuredClone;
const btn=(label,fn)=>{
    const button=document.createElement('button');
    button.type='button';
    button.textContent=label;
    button.onclick=()=>Promise.resolve().then(fn).catch(error=>nsNotify(error.message));
    return button;
};
const products={...PRODUCTS,cv:'CV Editor'};
const views={name_sticker:'v-des',cover:'v-des',shapes:'v-shp',cv:'v-cv'};
const sessions=new Map();
const initial=new Map();
let active, busy=false, db, status, timer;

function snapshot(product) {
    return product==='cv'?clone(cvCloud.get()):nsStudioProjectState.snapshot(product);
}

function restorePayload(product,payload,preview=true) {
    if (product==='cv') {
        cvCloud.set(clone(payload));
    } else {
        nsStudioProjectState.restore(product,payload,preview);
    }
    window.dispatchEvent(new CustomEvent('ns-project-restored',{detail:{resetHistory:true}}));
}

function makeInitial() {
    if (initial.size) return;
    const stickers=snapshot('name_sticker');
    const cover=clone(stickers);
    cover.defaults={...cover.defaults,s1:'36',s2:'22'};
    cover.controls.fp=true;
    cover.guides=[];
    initial.set('name_sticker',stickers);
    initial.set('cover',cover);
    initial.set('shapes',snapshot('shapes'));
    initial.set('cv',snapshot('cv'));
}

function blank(product,state) {
    const data=clone(initial.get(product)||state.initial);
    if (product==='cv') data.data={name:'',title:'',contact:'',photo:'',sections:[]};
    else data.guides=[];
    return data;
}

function database() {
    if (!db) db=new Promise((resolve,reject)=>{
        const request=indexedDB.open('ns-studio-project-recovery',1);
        request.onupgradeneeded=()=>request.result.createObjectStore('drafts');
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error);
    });
    return db;
}

async function readDraft(key) {
    const connection=await database();
    return new Promise((resolve,reject)=>{
        const request=connection.transaction('drafts').objectStore('drafts').get(key);
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error);
    });
}

async function writeDraft(state,draft) {
    const connection=await database();
    return new Promise((resolve,reject)=>{
        const tx=connection.transaction('drafts','readwrite');
        const store=tx.objectStore('drafts');
        const request=store.get(state.key);
        const revision=crypto.randomUUID();
        let conflict=false;
        request.onsuccess=()=>{
            if ((request.result?.revision??null)!==state.revision) {
                conflict=true;
                tx.abort();
                return;
            }
            store.put({revision,draft},state.key);
        };
        tx.oncomplete=()=>{
            state.revision=revision;
            resolve();
        };
        tx.onabort=()=>reject(conflict
            ? new Error('Another tab changed this recovery slot. Save this project by name to keep your changes.')
            : tx.error);
    });
}

function showStatus(state=active) {
    if (!status || state!==active) return;
    if (!state) {status.textContent='';status.title='';return;}
    const name=state.current?.name||'Untitled';
    const hint=state.loading?'Checking recovery…':state.error?state.error:state.dirty
        ? state.backedUp?'Recovery saved on this device':'Saving recovery…'
        : state.current?'Saved project':'New project';
    status.textContent=name+' · '+hint;
    status.title=status.textContent;
}

function persist(state,data=snapshot(state.product),force=false) {
    if (!state.ready) return;
    const serialized=JSON.stringify(data);
    state.last=data;
    state.dirty=serialized!==state.baseline;
    if (!force && serialized===state.queued) return;
    state.queued=serialized;
    // A clean initial workspace does not claim a slot until it has changes.
    if (!state.dirty && !state.hasDraft && !force) {showStatus(state);return;}
    const draft=state.dirty ? {payload:data,current:state.current,savedAt:Date.now()} : null;
    state.hasDraft=!!draft;
    state.backedUp=false;
    showStatus(state);
    state.writes=state.writes.then(()=>writeDraft(state,draft)).then(()=>{
        state.error='';
        if (serialized===state.queued) state.backedUp=!!draft;
        showStatus(state);
    }).catch(error=>{
        state.error=error?.message||'Recovery could not be saved on this device.';
        state.backedUp=false;
        showStatus(state);
    });
}

function capture() {
    if (active?.ready) persist(active);
}

async function initialize(state) {
    try {
        const stored=await readDraft(state.key);
        state.revision=stored?.revision??null;
        state.recovered=stored?.draft??null;
        state.hasDraft=!!state.recovered;
    } catch {
        state.error='Device recovery is unavailable. Save by name to keep your changes.';
    }
}

async function activate(product) {
    active=undefined;
    if (!$c('project-menu').hidden) $c('project-menu').hidden=!Object.hasOwn(products,product);
    if (!Object.hasOwn(products,product) || !me?.id) {showStatus();return;}
    makeInitial();
    const key=me.id+':'+product;
    if (!sessions.has(key)) {
        const opened=snapshot(product);
        const state={key,product,initial:opened,baseline:JSON.stringify(opened),last:opened,
            revision:null,current:null,writes:Promise.resolve(),loading:true};
        sessions.set(key,state);
        state.opening=initialize(state);
    }
    const state=active=sessions.get(key);
    showStatus();
    if (!state.ready) {
        const view=$c(views[product]);
        view.inert=true;
        await state.opening;
        if (active!==state) {
            if (views[active?.product]!==view.id) view.inert=false;
            return;
        }
        try {
            if (state.recovered) {
                restorePayload(product,state.recovered.payload);
                state.current=state.recovered.current;
                state.baseline=null;
                state.last=snapshot(product);
                state.queued=JSON.stringify(state.last);
                state.dirty=true;
                state.backedUp=true;
                nsNotify((state.current?.name||'Untitled')+' recovered from this device.');
            }
        } catch {
            restorePayload(product,state.initial,false);
            state.error='Could not open the local recovery. Save new work by name.';
        } finally {
            state.ready=true;
            state.loading=false;
            view.inert=false;
            showStatus();
        }
    }
}

async function query(request) {
    const {data,error}=await request;
    if (error) throw Error(error.message);
    return data;
}

function run(action) {
    if (busy || !active?.ready) return;
    const state=active;
    busy=true;
    return Promise.resolve().then(()=>action(state)).finally(()=>{busy=false;});
}

async function save(state,asCopy=false) {
    const prior=state.current;
    let name=prior?.name;
    if (!prior || asCopy) {
        name=(await nsAsk(asCopy?'Save project as':'Name this project',prior?prior.name.slice(0,115)+' copy':''))?.trim();
        if (!name) return false;
        if (name.length>120) throw Error('Use a project name of 120 characters or fewer.');
    }
    if (active!==state) return false;
    const payload=snapshot(state.product);
    const record={name,product:state.product,payload,updated_at:new Date().toISOString()};
    const projects=sb.from('personal_projects');
    const saved=await query(prior && !asCopy
        ? projects.update(record).eq('id',prior.id).select('id,name').single()
        : projects.insert(record).select('id,name').single());
    state.current={id:saved.id,name:saved.name};
    state.baseline=JSON.stringify(payload);
    persist(state,active===state?snapshot(state.product):state.last,true);
    nsNotify('Saved “'+saved.name+'”.');
    return true;
}

function replacementChoice(state) {
    const dialog=document.createElement('dialog');
    dialog.className='pos-dialog ns-confirm';
    dialog.setAttribute('aria-labelledby','ns-replace-title');
    const form=document.createElement('form');
    form.method='dialog';
    form.innerHTML='<h3 id="ns-replace-title">Unsaved changes</h3><p></p><div class="ns-project-choice"><button value="cancel" autofocus>Cancel</button><button value="discard">Discard changes</button><button value="save" class="p">Save project</button></div>';
    form.querySelector('p').textContent=state.current
        ? 'This will replace the current workspace and its recovery backup. Save “'+state.current.name+'” first to keep the changes.'
        : 'This will replace the autosaved Untitled draft for this editor. Save it with a name first to keep it.';
    dialog.append(form);
    document.body.append(dialog);
    return new Promise(resolve=>{
        dialog.addEventListener('close',()=>{
            resolve(dialog.returnValue);
            dialog.remove();
        },{once:true});
        dialog.showModal();
    });
}

async function approveReplacement(state) {
    persist(state);
    if (!state.dirty) return true;
    const choice=await replacementChoice(state);
    return choice==='discard'||(choice==='save'&&await save(state));
}

function replace(state,payload,current,preview) {
    restorePayload(state.product,payload,preview);
    const data=snapshot(state.product);
    state.current=current;
    state.baseline=JSON.stringify(data);
    persist(state,data,true);
}

async function startNew(state) {
    if (await approveReplacement(state) && active===state) {
        replace(state,blank(state.product,state),null,false);
        nsNotify('New Untitled project.');
    }
}

async function openProject(state,record) {
    if (!$c('t-'+record.product)) throw Error('This product is not enabled for your account.');
    if (record.product!==state.product) {
        tab(record.product);
        state=active;
        if (!state) return;
        await state.opening;
        if (!state.ready||active!==state) return;
    }
    if (await approveReplacement(state) && active===state) {
        replace(state,record.payload,{id:record.id,name:record.name},true);
        $c('cloud-dialog').close();
    }
}

async function list() {
    const dialog=$c('cloud-dialog');
    if (!dialog.open) dialog.showModal();
    const root=$c('cloud-list');
    root.replaceChildren();
    $c('cloud-status').textContent='Loading…';
    try {
        const items=await query(sb.from('personal_projects').select('*').order('updated_at',{ascending:false}));
        $c('cloud-status').textContent=items.length+' saved projects';
        for (const record of items) {
            const line=document.createElement('div');
            line.className='cloud-row';
            const title=document.createElement('span');
            title.textContent=record.name+' · '+(products[record.product]||record.product)+' · '+new Date(record.updated_at).toLocaleDateString();
            line.append(title,btn('Open',()=>run(state=>openProject(state,record))),btn('Rename',async()=>{
                const name=(await nsAsk('New name',record.name))?.trim();
                if (!name) return;
                if (name.length>120) throw Error('Use a project name of 120 characters or fewer.');
                await query(sb.from('personal_projects').update({name}).eq('id',record.id));
                for (const state of sessions.values()) {
                    if (state.current?.id!==record.id) continue;
                    state.current={id:record.id,name};
                    if (state.dirty) persist(state,state===active?snapshot(state.product):state.last,true);
                    showStatus(state);
                }
                await list();
            }),btn('Duplicate',async()=>{
                await query(sb.from('personal_projects').insert({name:(record.name+' copy').slice(0,120),product:record.product,payload:record.payload}));
                await list();
            }),btn('Delete',async()=>{
                if (!await nsConfirm('Delete '+record.name+'?')) return;
                await query(sb.from('personal_projects').delete().eq('id',record.id));
                for (const state of sessions.values()) {
                    if (state.current?.id!==record.id) continue;
                    state.current=null;
                    state.baseline=null;
                    persist(state,state===active?snapshot(state.product):state.last,true);
                }
                await list();
            }));
            root.append(line);
        }
    } catch(error) {$c('cloud-status').textContent=error.message;}
}

async function logoData(f){if(!f||!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>10000000)throw Error('Choose PNG, JPEG or WebP under 10 MB.');const u=URL.createObjectURL(f);try{const im=new Image();im.src=u;await im.decode();const c=document.createElement('canvas'),s=Math.min(1,512/Math.max(im.width,im.height));c.width=Math.max(1,Math.round(im.width*s));c.height=Math.max(1,Math.round(im.height*s));c.getContext('2d').drawImage(im,0,0,c.width,c.height);return c.toDataURL('image/png')}finally{URL.revokeObjectURL(u)}}
async function setLogo(id,f){await query(sb.from('business_logos').upsert({user_id:id,image:await logoData(f)}));if(id===me.id)await branding()}
const brand=document.querySelector('header.brand img'), original=brand?.src;
async function branding(){if(!brand)return;const {data,error}=await sb.from('business_logos').select('image').eq('user_id',me.id).maybeSingle();if(!error)brand.src=/^data:image\/png;base64,/.test(data?.image||'')?data.image:original;}
const input=document.createElement('input');input.type='file';input.accept='image/png,image/jpeg,image/webp';const label=document.createElement('label');label.textContent='Business logo (optional)';label.append(input);$c('umsg').before(label);window.saveNewBusinessLogo=async id=>{if(input.files[0]){await setLogo(id,input.files[0]);input.value=''}};
const oldUsers=loadUsers;loadUsers=async function(){await oldUsers();const table=$c('ulist');const h=document.createElement('th');h.textContent='Business logo';table.rows[0]?.append(h);for(const row of [...table.rows].slice(1)){const id=row.querySelector('[data-id]')?.dataset.id;if(!id)continue;const td=row.insertCell(),f=document.createElement('input');f.type='file';f.accept=input.accept;f.onchange=async()=>{try{await setLogo(id,f.files[0]);nsNotify('Logo saved')}catch(e){nsNotify(e.message)}};td.append(f,btn('Remove',async()=>{if(await nsConfirm('Remove business logo?')){await query(sb.from('business_logos').delete().eq('user_id',id));if(id===me.id)await branding();nsNotify('Logo removed')}}));}};

function setup() {
    if ($c('app').classList.contains('hide') || !$c('nav').children.length || $c('cloud-nav')) return;
    const open=btn('My Projects',list);
    open.id='cloud-nav';
    status=$c('project-status');
    $c('project-actions').append(btn('New project',()=>run(startNew)),open,
        btn('Save',()=>run(state=>save(state))),btn('Save As…',()=>run(state=>save(state,true))));
    branding();
}
document.addEventListener('DOMContentLoaded',()=>{
    const previousTab=window.tab;
    window.tab=function(project) {
        capture();
        return previousTab.call(this,project);
    };
    window.addEventListener('ns-workspace',event=>{
        setup();
        if (me?.id && !initial.size) makeInitial();
        activate(event.detail);
    });
    new MutationObserver(setup).observe($c('nav'),{childList:true});
    new MutationObserver(setup).observe($c('app'),{attributes:true,attributeFilter:['class']});
    setup();
    // Preview tools also edit state without native input events, including drags and undo/redo.
    setInterval(()=>{if (document.visibilityState==='visible') capture();},1250);
    for (const event of ['input','change','ns-edit-completed']) {
        window.addEventListener(event,()=>{
            if (!active?.ready) return;
            clearTimeout(timer);
            timer=setTimeout(capture,350);
        });
    }
    document.addEventListener('visibilitychange',()=>{if (document.hidden) capture();});
    window.addEventListener('pagehide',capture);
    document.addEventListener('keydown',event=>{
        if (!active?.ready || !(event.ctrlKey||event.metaKey) || event.altKey || event.isComposing ||
            event.key.toLowerCase()!=='s' || document.querySelector('dialog[open]')) return;
        event.preventDefault();
        run(state=>save(state,event.shiftKey))?.catch(error=>nsNotify(error.message));
    });
});
})();
