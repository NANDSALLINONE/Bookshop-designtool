'use strict';

const nsEducationOnline = (() => {
    const languages=['si','en','ta'];
    const names=['Sinhala','English','Tamil'];
    const licence=/^(?:CC BY(?:-SA)? [1-4]\.0|CC0|Public domain)$/i;
    const normalize=value=>String(value||'').normalize('NFC').toLocaleLowerCase().trim();
    const plain=value=>{const doc=new DOMParser().parseFromString(String(value||''),'text/html');return doc.body.textContent.trim();};

    async function request(base,params,signal) {
        const url=new URL(base);
        url.search=new URLSearchParams(params);
        const response=await fetch(url,{signal});
        if (!response.ok) throw new Error('The online service is unavailable. Try again shortly.');
        const data=await response.json();
        if (data.error) throw new Error('The online service is unavailable. Try again shortly.');
        return data;
    }

    const commons='https://commons.wikimedia.org/w/api.php';

    async function search(query,continuation,signal) {
        const data=await request(commons,{
            action:'query',format:'json',formatversion:'2',origin:'*',list:'search',
            srsearch:query+' filetype:bitmap',srnamespace:'6',srprop:'',srlimit:'40',...continuation
        },signal);
        return {pages:data.query?.search||[],next:data.continue};
    }

    async function restSearch(query,signal) {
        const result=await request('https://commons.wikimedia.org/w/rest.php/v1/search/page',{q:query,limit:'60'},signal);
        return (result.pages||[]).map(page=>({...page,pageid:page.id}));
    }

    async function licensedPhotos(pages,seen,signal) {
        const ids=pages.filter(page=>/^File:.+\.jpe?g$/i.test(page.title)&&!seen.has(page.pageid)).map(page=>page.pageid);
        const groups=[];
        for (let index=0;index<ids.length;index+=40) groups.push(ids.slice(index,index+40));
        const batches=await Promise.all(groups.map(pageIds=>request(commons,{
            action:'query',format:'json',formatversion:'2',origin:'*',pageids:pageIds.join('|'),
            prop:'imageinfo',iiprop:'mime|url|extmetadata',iilimit:'1',iiurlwidth:'330',
            iiextmetadatafilter:'Artist|LicenseShortName|Restrictions'
        },signal)));
        const byId=new Map(batches.flatMap(data=>(data.query?.pages||[]).map(page=>[page.pageid,page])));
        return ids.flatMap(id=>{
            const page=byId.get(id),info=page?.imageinfo?.[0],meta=info?.extmetadata;
            const author=plain(meta?.Artist?.value),license=plain(meta?.LicenseShortName?.value);
            if (!author || !licence.test(license) || plain(meta?.Restrictions?.value) || info?.mime!=='image/jpeg' ||
                !/^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//.test(info?.thumburl||'')) return [];
            return [{id,title:page.title.replace(/^File:/,'').replace(/\.jpe?g$/i,''),author,license,url:info.thumburl}];
        });
    }

    function oneEdit(a,b) {
        const left=Array.from(a), right=Array.from(b);
        if (Math.abs(left.length-right.length)>1 || a===b) return false;
        if (left.length>right.length) return oneEdit(b,a);
        for (let i=0;i<=left.length;i++) {
            if (left.length+1===right.length && [...right.slice(0,i),...right.slice(i+1)].join('')===a) return true;
            if (left.length!==right.length) continue;
            if (left.every((value,index)=>index===i || value===right[index])) return true;
            if (left[i]===right[i+1] && left[i+1]===right[i] &&
                left.every((value,index)=>index===i || index===i+1 || value===right[index])) return true;
        }
        return false;
    }

    function closest(value,options) {
        const word=normalize(value);
        if (Array.from(word).length<5) return '';
        const candidates=[...new Set(options.filter(candidate=>oneEdit(word,normalize(candidate))))];
        return candidates.length===1?candidates[0]:'';
    }

    const categoryTerms=[
        ['Religious Festivals', /vesak|poson|perahera|easter|deepavali|pongal|eid|christmas|වෙසක්|පොසොන්|நத்தார்|தீபாவளி/i],
        ['Avurudu & New Year', /avurudu|new year|අවුරුදු|புத்தாண்டு/i],
        ['Plants & Animals', /elephant|bird|butterfly|flower|plant|animal|fish|tree|අලියා|මල|யானை|மரம்/i],
        ['Everyday Sri Lanka', /bus|train|tuk tuk|three.wheeler|market|hopper|බස්|දුම්රිය|பேருந்து|சந்தை/i],
        ['Science', /microscope|cell|magnet|evaporation|circuit/i],
        ['ICT', /computer|keyboard|mouse|monitor|motherboard/i],
        ['Geography', /waterfall|mountain|river|forest|map/i],
        ['Agriculture & Industry', /plantation|plucking|paddy|farming/i],
        ['Arts & Music', /dance|instrument|drum|painting/i]
    ];

    function categoryFor(titles,selected,items,categories) {
        const english=normalize(titles[1]);
        const known=items.find(item=>item.titles.some((title,index)=>normalize(title)===normalize(titles[index])&&normalize(title)));
        if (known) return known.category;
        const synopsis=titles.join(' ');
        const match=categoryTerms.find(([category,test])=>categories.includes(category)&&test.test(synopsis));
        if (match) return match[0];
        const exact=categories.find(category=>normalize(category)===english);
        return exact||Array.from(titles[1]||selected?.title||titles.find(Boolean)||'').slice(0,55).join('').trim();
    }

    async function translation(value,source,target,signal) {
        if (source===target) return value;
        const result=await request('https://api.mymemory.translated.net/get',{q:value,langpair:source+'|'+target},signal);
        const label=plain(result.responseData?.translatedText||'');
        const scripts={si:/[\u0d80-\u0dff]/,en:/[a-z]/i,ta:/[\u0b80-\u0bff]/};
        return Number(result.responseStatus)===200&&!result.quotaFinished&&label.length<=64&&scripts[target].test(label)?label:'';
    }

    async function suggestions(value,source,signal) {
        const translate=(word,from,to)=>translation(word,from,to,signal).catch(()=>'');
        const english=translate(value,source,'en');
        return Promise.all(languages.map(async lang=>{
            if (lang===source) return value;
            if (lang==='en') return english;
            const direct=await translate(value,source,lang);
            if (direct||source==='en'||signal.aborted) return direct;
            const pivot=await english;
            return pivot?translate(pivot,'en',lang):'';
        }));
    }

    function lookupTitle(value,source,items) {
        const index=languages.indexOf(source);
        const options=items.filter(item=>item.titles[index]);
        const exact=options.find(item=>normalize(item.titles[index])===normalize(value));
        const correction=exact?'':closest(value,options.map(item=>item.titles[index]));
        return {correction,known:exact||options.find(item=>item.titles[index]===correction)};
    }

    async function translateTitles(value,source,items,signal) {
        const {correction,known}=lookupTitle(value,source,items);
        return {correction,titles:known?known.titles:await suggestions(correction||value,source,signal)};
    }

    function open({items,categories,grade,published}) {
        const dialog=document.createElement('dialog');
        dialog.className='studio-dialog edu-dialog edu-online';
        dialog.setAttribute('aria-labelledby','edu-online-heading');
        dialog.innerHTML=`
            <h2 id="edu-online-heading">Find and share online pictures</h2>
            <form id="edu-online-search">
                <label>Search Wikimedia Commons <input name="query" type="search" maxlength="100" required placeholder="e.g. Sri Lankan elephant"></label>
                <button type="submit">Search online</button>
            </form>
            <p id="edu-online-search-status" role="status"></p>
            <div id="edu-online-results" role="group" aria-label="Online pictures"></div>
            <button type="button" id="edu-online-more" hidden>Load more pictures</button>
            <form id="edu-online-details" hidden>
                <p id="edu-online-credit"></p>
                <div class="edu-online-title-entry">
                    <label>Title language<select name="language"><option value="en">English</option><option value="si">Sinhala</option><option value="ta">Tamil</option></select></label>
                    <label>Enter one title <input name="mainTitle" lang="en" maxlength="64" spellcheck="true"></label>
                    <button type="button" id="edu-online-suggest">Suggest titles and category</button>
                </div>
                <div class="edu-online-titles">
                    ${names.map((name,index)=>`<label>${name} title <input name="${languages[index]}" lang="${languages[index]}" maxlength="64" spellcheck="true" required></label>`).join('')}
                </div>
                <div class="edu-online-title-entry">
                    <label>Category <input name="category" list="edu-online-categories" maxlength="55" required></label>
                    <label>Grade <select name="grade"><option value="0">All grades</option>${Array.from({length:11},(_,i)=>`<option value="${i+1}">Grade ${i+1}</option>`).join('')}</select></label>
                </div>
                <datalist id="edu-online-categories"></datalist>
                <p class="edu-online-help">Title suggestions use the picture catalogue and MyMemory translation. Review them before sharing.</p>
                <p id="edu-online-status" role="status"></p>
                <div class="edu-toolbar-actions">
                    <button type="button" id="edu-online-queue">Add to batch</button>
                    <button type="submit" class="p">Share with all active users</button>
                </div>
            </form>
            <section id="edu-online-batch" hidden aria-label="Pictures to share">
                <h3>Pictures to share</h3>
                <ul id="edu-online-queued"></ul>
                <p id="edu-online-batch-status" role="status"></p>
                <button type="button" class="p" id="edu-online-publish-batch">Share batch with all active users</button>
            </section>
            <button type="button" id="edu-online-close">Close</button>`;
        const get=selector=>dialog.querySelector(selector);
        const searchForm=get('#edu-online-search'),detail=get('#edu-online-details'),result=get('#edu-online-results');
        const searchStatus=get('#edu-online-search-status'),status=get('#edu-online-status');
        const fields=detail.elements;
        const close=get('#edu-online-close');
        const categoryList=get('#edu-online-categories');
        categoryList.append(...categories.map(value=>new Option(value)));
        fields.grade.value=String(grade||0);
        const generated=new Map(), seen=new Set(), queue=new Map();
        const more=get('#edu-online-more'),batch=get('#edu-online-batch'),batchStatus=get('#edu-online-batch-status');
        let lookup;
        const queryLanguage=value=>/[\u0d80-\u0dff]/.test(value)?'si':/[\u0b80-\u0bff]/.test(value)?'ta':'en';
        let chosen, searchController, suggestController, timer, publishing=false;
        const setStatus=message=>{status.textContent=message;};

        function choose(item,button) {
            const changed=chosen?.id!==item.id;
            chosen=item;
            for (const choice of result.querySelectorAll('button')) choice.setAttribute('aria-pressed',String(choice===button));
            detail.hidden=false;
            const source=document.createElement('a');
            source.href='https://commons.wikimedia.org/?curid='+item.id;
            source.target='_blank';
            source.rel='noopener';
            source.textContent=item.license+' · source';
            get('#edu-online-credit').replaceChildren(document.createTextNode(item.author+' · '),source);
            if (changed) {
                for (const lang of languages) fields[lang].value='';
                fields.category.value='';
                generated.clear();
                setStatus('');
                fields.language.value='en';
                fields.mainTitle.lang='en';
                fields.mainTitle.value=Array.from(item.title.replace(/_/g,' ')).slice(0,64).join('');
                queueSuggestions();
            }
        }

        async function loadResults(state) {
            const controller=searchController=new AbortController();
            more.disabled=true;
            searchStatus.textContent='Searching for photos with reuse licences…';
            try {
                let pages=[];
                if (!state.started) {
                    state.started=true;
                    const language=queryLanguage(state.query);
                    const english=language==='en'?'':await translation(state.query,language,'en',controller.signal).catch(()=>'');
                    const simpler=state.query.replace(/\b(?:sri lankan?|photographs?|pictures?|photos?)\b/gi,'').replace(/\s+/g,' ').trim();
                    state.extra=[english,simpler,state.query+' Sri Lanka',state.query+' photograph']
                        .map(value=>value.trim()).filter(value=>value&&normalize(value)!==normalize(state.query));
                    pages=await restSearch(state.query,controller.signal);
                } else if (state.action) {
                    try {
                        const response=await search(state.query,state.continuation,controller.signal);
                        pages=response.pages;
                        state.continuation=response.next;
                        state.action=Boolean(response.next);
                    } catch {
                        if (controller.signal.aborted) return;
                        state.action=false;
                    }
                }
                if (!pages.length && state.extra.length) {
                    const variant=state.extra[0];
                    pages=await restSearch(variant,controller.signal);
                    state.extra.shift();
                }
                const photos=await licensedPhotos(pages,seen,controller.signal);
                if (controller.signal.aborted || lookup!==state) return;
                for (const item of photos) {
                    if (seen.has(item.id)) continue;
                    seen.add(item.id);
                    const button=document.createElement('button');
                    button.type='button';
                    button.setAttribute('aria-pressed','false');
                    const img=new Image();
                    img.alt='';
                    img.loading='lazy';
                    img.src=item.url;
                    const title=document.createElement('span');
                    title.textContent=item.title;
                    button.append(img,title);
                    button.onclick=()=>choose(item,button);
                    result.append(button);
                }
                more.hidden=!state.action&&!state.extra.length;
                searchStatus.textContent=seen.size
                    ?`${seen.size} reusable JPEG photos loaded`+(photos.length?'':' · No new matches on this page')
                    :more.hidden?'No reusable JPEG photos found. Try a shorter or English search term.':'No matches on this page. Load more pictures to continue.';
            } catch {
                if (!controller.signal.aborted) {
                    searchStatus.textContent='Online search is unavailable. Try again shortly.';
                    more.hidden=!seen.size;
                }
            } finally {
                if (lookup===state) more.disabled=false;
            }
        }

        searchForm.onsubmit=event=>{
            event.preventDefault();
            const query=searchForm.elements.query.value.trim();
            if (!query) return;
            searchController?.abort();
            result.replaceChildren();
            seen.clear();
            chosen=undefined;
            detail.hidden=true;
            more.hidden=true;
            suggestController?.abort();
            clearTimeout(timer);
            lookup={query,started:false,action:true,extra:[]};
            loadResults(lookup);
        };
        more.onclick=()=>loadResults(lookup);

        async function suggest() {
            clearTimeout(timer);
            suggestController?.abort();
            const controller=suggestController=new AbortController();
            const source=fields.language.value;
            const raw=fields.mainTitle.value.trim();
            if (!raw || !chosen || publishing) return;
            const {correction,known}=lookupTitle(raw,source,items);
            const label=correction||raw;
            const previous=languages.map(lang=>fields[lang].value);
            const previousCategory=fields.category.value;
            const selected=chosen;
            if (correction) fields.mainTitle.value=label;
            fields[source].value=label;
            generated.set(source,label);
            setStatus('Suggesting translations and a category…');
            const proposed=known?known.titles:await suggestions(label,source,controller.signal);
            if (controller.signal.aborted||fields.mainTitle.value.trim()!==label||fields.language.value!==source||chosen!==selected||publishing) return;
            for (const [i,lang] of languages.entries()) {
                if (lang===source || fields[lang].value!==previous[i]) continue;
                const value=proposed[i];
                if (value && (!previous[i] || generated.get(lang)===previous[i])) {
                    fields[lang].value=value;
                    generated.set(lang,value);
                }
            }
            const titles=languages.map(lang=>fields[lang].value.trim());
            if (fields.category.value===previousCategory) {
                fields.category.value=categoryFor(titles,chosen,items,categories);
            }
            const missing=titles.some(title=>!title);
            const newCategory=fields.category.value&&!categories.includes(fields.category.value);
            setStatus((correction?'Spelling suggestion applied. ':'')+(missing?'Some translations are unavailable. Enter the missing titles before sharing.':'Review the titles before sharing.')+
                (newCategory?' The suggested category will be added when you share.':''));
        }
        function queueSuggestions() {
            clearTimeout(timer);
            suggestController?.abort();
            timer=setTimeout(suggest,550);
        }
        function changeTitle() {
            for (const lang of languages) {
                if (fields[lang].value===generated.get(lang)) fields[lang].value='';
            }
            generated.clear();
            queueSuggestions();
        }
        fields.mainTitle.oninput=changeTitle;
        fields.language.onchange=()=>{
            fields.mainTitle.lang=fields.language.value;
            changeTitle();
        };
        get('#edu-online-suggest').onclick=suggest;
        close.onclick=()=>{if (!publishing) dialog.close();};
        dialog.addEventListener('cancel',event=>{if (publishing) event.preventDefault();});
        dialog.addEventListener('close',()=>{
            clearTimeout(timer);
            searchController?.abort();
            suggestController?.abort();
            dialog.remove();
        },{once:true});

        function currentPicture() {
            if (!chosen || !detail.reportValidity()) return null;
            const titles=languages.map(lang=>fields[lang].value.trim());
            const category=fields.category.value.trim();
            if (!category||titles.some(title=>!title)) {
                setStatus('Enter all three titles and a category.');
                return null;
            }
            return {pageId:chosen.id,titles,category,grade:Number(fields.grade.value)};
        }

        function renderQueue() {
            const list=get('#edu-online-queued');
            list.replaceChildren(...Array.from(queue.values(),picture=>{
                const row=document.createElement('li');
                const remove=document.createElement('button');
                remove.type='button';
                remove.textContent='Remove';
                remove.setAttribute('aria-label','Remove '+picture.titles[1]+' from batch');
                remove.onclick=()=>{queue.delete(picture.pageId);renderQueue();};
                row.append(document.createTextNode(picture.titles[1]),remove);
                return row;
            }));
            batch.hidden=!queue.size&&!batchStatus.textContent;
            get('#edu-online-publish-batch').disabled=!queue.size||publishing;
        }

        async function send(picture) {
            const {data,error}=await sb.functions.invoke('educational-commons-publish',{body:picture});
            if (error) {
                const info=error.context?.json?await error.context.json().catch(()=>null):null;
                throw new Error(info?.error||'Could not share the photo. Try again shortly.');
            }
            if (!data?.id) throw new Error('The shared photo could not be confirmed.');
            return data;
        }

        async function share(pictures,statusLine,bulk=false) {
            if (publishing || !pictures.length) return;
            publishing=true;
            searchController?.abort();
            suggestController?.abort();
            const controls=[...dialog.querySelectorAll('button,input,select')];
            controls.forEach(control=>{control.disabled=true;});
            const accepted=[],failed=[];
            try {
                for (const [index,picture] of pictures.entries()) {
                    statusLine.textContent=`Checking picture ${index+1} of ${pictures.length}…`;
                    try {
                        accepted.push(await send(picture));
                        queue.delete(picture.pageId);
                    } catch(error) {failed.push(picture.titles[1]+' · '+error.message);}
                }
                if (accepted.length) await published({
                    existing:accepted.every(result=>result.existing), ids:accepted.map(result=>result.id),
                    count:accepted.filter(result=>!result.existing).length
                });
                if (failed.length) {
                    statusLine.textContent=(bulk?`${accepted.length} processed. `:'')+failed.join(' | ');
                } else if (bulk || !queue.size) dialog.close();
                else setStatus('Picture shared. The remaining batch is ready to review.');
            } finally {
                publishing=false;
                controls.forEach(control=>{control.disabled=false;});
                renderQueue();
            }
        }

        get('#edu-online-queue').onclick=()=>{
            const picture=currentPicture();
            if (!picture) return;
            queue.set(picture.pageId,picture);
            batchStatus.textContent='';
            renderQueue();
            setStatus(picture.titles[1]+' added to the batch.');
        };
        detail.onsubmit=event=>{
            event.preventDefault();
            const picture=currentPicture();
            if (picture) share([picture],status);
        };
        get('#edu-online-publish-batch').onclick=()=>share([...queue.values()],batchStatus,true);
        document.getElementById('v-education').append(dialog);
        dialog.showModal();
    }

    return {open,translateTitles};
})();
