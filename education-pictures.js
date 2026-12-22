'use strict';

(() => {
    const root = document.getElementById('v-education');
    const {categories, pictures, illustrate} = nsEducationCatalog;
    const photos = nsEducationPhotoCatalog;
    const photoThumbnails = new Map(photos.map((item,index)=>[item.id,index]));
    const thumbnailColumns = 8;
    const thumbnailRows = Math.ceil(photos.length/thumbnailColumns);
    const illustrationSubjects = {
        Environment:['Environmental Activities','Languages'],
        'Plants & Animals':['Environmental Activities','Science'],
        Health:['Health & Physical Education','Science'],
        Science:['Science'],
        Mathematics:['Mathematics'],
        Geography:['Geography'],
        ICT:['ICT'],
        'Sri Lankan Life':['Environmental Activities','Civic Education','Languages']
    };
    for (const item of pictures) item.subjects = illustrationSubjects[item.category];
    const grades = Array.from({length:11},(_,i)=>i+1);
    const languages = ['si','en','ta'];
    const supportedImages = ['image/jpeg','image/png','image/webp'];
    const maxCustomBytes = 8 * 1024 * 1024;
    const selected = new Set();
    let custom = [], shared = [], pageIndex = 0, printStage, database, owner;
    let publishMode = false, sharedRequest = 0, sharedAttempt;
    const sharedUrls = new Map();
    const imageLoads = new WeakMap();
    const thumbnailIds = new WeakMap();
    const thumbnailObserver = new IntersectionObserver(entries=>{
        for (const {target,isIntersecting} of entries) {
            if (!isIntersecting) continue;
            thumbnailObserver.unobserve(target);
            attachSharedPicture(target,thumbnailIds.get(target),true).catch(()=>{});
        }
    },{rootMargin:'160px'});
    const find = id => document.getElementById('edu-' + id);
    root.innerHTML = `
        <header class="edu-toolbar">
            <div>
                <h1 id="edu-title">Educational Pictures</h1>
                <p>Photos and illustrations for Sri Lankan Grades 1–11</p>
            </div>
            <div class="edu-toolbar-actions">
                <button type="button" id="edu-import">＋ Add personal picture</button>
                <button type="button" id="edu-share" hidden>＋ Publish shared picture</button>
                <button type="button" id="edu-bulk" hidden>＋ Bulk upload</button>
                <button type="button" class="p" id="edu-print" disabled>Print / Save PDF</button>
            </div>
        </header>
        <div class="edu-work">
            <aside class="edu-browser" aria-label="Picture collection">
                <h2>Picture collection</h2>
                <div class="edu-filters">
                    <label>Grade <select id="edu-grade"></select></label>
                    <label>Category <select id="edu-category"></select></label>
                    <label>Subject <select id="edu-subject"></select></label>
                    <label>Picture type <select id="edu-type"><option value="">All types</option><option value="photo">Real photos</option><option value="illustration">Illustrations</option><option value="shared">Shared pictures</option><option value="import">My pictures</option></select></label>
                    <label class="edu-wide">Search pictures <input id="edu-query" type="search" placeholder="Search in Sinhala, English or Tamil"></label>
                </div>
                <div class="edu-library-bar">
                    <small id="edu-count" role="status"></small>
                    <button type="button" id="edu-add-all">Add shown</button>
                </div>
                <div class="edu-gallery" id="edu-gallery"></div>
                <div class="edu-reference">
                    <a href="https://e-thaksalawa.moe.gov.lk/lcms/?lang=en" target="_blank" rel="noopener">Curriculum reference ↗</a>
                    <a href="education-photos/credits.html?v=2" target="_blank" rel="noopener">Photo credits ↗</a>
                    <span id="edu-shared-status" role="status"></span>
                    <button id="edu-retry-shared" type="button" hidden>Retry shared library</button>
                </div>
            </aside>
            <div class="edu-preview">
                <header class="edu-preview-header">
                    <h2>Sheet preview</h2>
                    <div aria-label="Preview pages" class="edu-pagination">
                        <button type="button" id="edu-prev" aria-label="Previous page">‹</button>
                        <span id="edu-page-count"></span>
                        <button type="button" id="edu-next" aria-label="Next page">›</button>
                    </div>
                </header>
                <div class="edu-stage" id="edu-stage" aria-label="A4 page preview"></div>
            </div>
            <aside class="edu-properties" aria-label="A4 settings">
                <h2>A4 layout</h2>
                <div class="edu-options">
                    <label>Orientation
                        <select id="edu-orientation"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select>
                    </label>
                    <label>Picture size
                        <select id="edu-size"><option value="55,40">Small · 55 × 40 mm</option><option value="80,60" selected>Medium · 80 × 60 mm</option><option value="120,90">Large · 120 × 90 mm</option><option value="custom">Custom size</option></select>
                    </label>
                    <div class="edu-dimensions" id="edu-dimensions" hidden>
                        <label>Width (mm)<input type="number" id="edu-width" min="30" max="277" step="any" value="80"></label>
                        <label>Height (mm)<input type="number" id="edu-height" min="25" max="277" step="any" value="60"></label>
                    </div>
                    <fieldset>
                        <legend>Title languages</legend>
                        <label class="edu-check"><input type="checkbox" id="edu-si" checked> <span lang="si">සිංහල</span></label>
                        <label class="edu-check"><input type="checkbox" id="edu-en" checked> English</label>
                        <label class="edu-check"><input type="checkbox" id="edu-ta" checked> <span lang="ta">தமிழ்</span></label>
                    </fieldset>
                    <label class="edu-check"><input type="checkbox" id="edu-borders" checked> Show cutting borders</label>
                    <label class="edu-check"><input type="checkbox" id="edu-fill"> Repeat selection to fill last page</label>
                    <p class="edu-help">Size includes titles. Print at 100% scale on A4 for accurate dimensions.</p>
                    <p class="edu-warning" id="edu-warning" role="status"></p>
                    <p class="edu-help" id="edu-credit-note" hidden>Printing adds a photo credits page after the picture sheets.</p>
                </div>
                <div class="edu-selection-header">
                    <h2 id="edu-selected-title">Selected pictures</h2>
                    <button type="button" id="edu-clear" disabled>Clear</button>
                </div>
                <ul id="edu-selected" class="edu-selection" aria-labelledby="edu-selected-title"></ul>
            </aside>
        </div>
        <dialog id="edu-dialog" class="studio-dialog edu-dialog" aria-labelledby="edu-dialog-title">
            <form id="edu-form">
                <h2 id="edu-dialog-title">Add to your picture collection</h2>
                <p id="edu-dialog-description">Imported pictures are saved on this device for this account.</p>
                <label>Image (PNG, JPG or WebP up to 8 MB)
                    <input type="file" id="edu-file" accept="image/png,image/jpeg,image/webp" required>
                </label>
                <div class="edu-filters">
                    <label>Grade<select id="edu-import-grade"></select></label>
                    <label>Category<input list="edu-categories" id="edu-import-category" required maxlength="55" placeholder="Choose or type a category"></label>
                </div>
                <datalist id="edu-categories"></datalist>
                <label>Subject <select id="edu-import-subject"></select></label>
                <label>Sinhala title<input id="edu-import-si" lang="si" required maxlength="64"></label>
                <label>English title<input id="edu-import-en" lang="en" required maxlength="64"></label>
                <label>Tamil title<input id="edu-import-ta" lang="ta" required maxlength="64"></label>
                <p class="edu-warning" id="edu-import-error" role="status"></p>
                <div class="edu-toolbar-actions">
                    <button type="button" id="edu-cancel">Cancel</button>
                    <button type="submit" id="edu-save" class="p">Save picture</button>
                </div>
            </form>
        </dialog>
        <dialog id="edu-bulk-dialog" class="studio-dialog edu-dialog edu-bulk-dialog" aria-labelledby="edu-bulk-title">
            <form id="edu-bulk-form">
                <h2 id="edu-bulk-title">Bulk upload shared pictures</h2>
                <p>Choose multiple images and enter three titles for each. Grade, category and subject apply to the whole batch.</p>
                <fieldset id="edu-bulk-fields">
                    <label>Add images (PNG, JPG or WebP, up to 8 MB each)
                        <input type="file" id="edu-bulk-files" accept="image/png,image/jpeg,image/webp" multiple>
                    </label>
                    <div class="edu-filters">
                        <label>Grade<select id="edu-bulk-grade"></select></label>
                        <label>Category<input list="edu-categories" id="edu-bulk-category" required maxlength="55"></label>
                        <label>Subject<select id="edu-bulk-subject"></select></label>
                    </div>
                    <div id="edu-bulk-queue"></div>
                </fieldset>
                <p id="edu-bulk-status" role="status"></p>
                <div class="edu-toolbar-actions">
                    <button type="button" id="edu-bulk-close">Close</button>
                    <button type="submit" id="edu-bulk-save" class="p" disabled>Publish batch</button>
                </div>
            </form>
        </dialog>
        <dialog id="edu-manage-dialog" class="studio-dialog edu-dialog" aria-labelledby="edu-manage-title">
            <form id="edu-manage-form">
                <h2 id="edu-manage-title">Manage shared picture</h2>
                <fieldset id="edu-manage-fields"></fieldset>
                <p id="edu-manage-status" role="status"></p>
                <div class="edu-toolbar-actions">
                    <button type="button" id="edu-manage-delete">Delete shared picture</button>
                    <button type="button" id="edu-manage-close">Cancel</button>
                    <button type="submit" id="edu-manage-save" class="p">Save titles</button>
                </div>
            </form>
        </dialog>`;

    const node = (tag, name, content) => {
        const element = document.createElement(tag);
        if (name) element.className = name;
        if (content) element.textContent = content;
        return element;
    };
    const textKey = text => text.normalize('NFC').toLocaleLowerCase().trim();
    const combined = () => [...shared,...photos,...pictures,...custom];
    const isAdmin = () => me?.active===true && me.role==='admin';
    const typeFor = item => item.shared ? 'shared' : item.credit ? 'photo' : item.file ? 'import' : 'illustration';
    const asOptions = (select, values, all) => {
        const previous = select.value;
        select.replaceChildren(...(all ? [new Option(all,'')] : []),
            ...values.map(value=>new Option(typeof value==='number' ? 'Grade '+value : value,value)));
        if ([...select.options].some(option=>option.value===previous)) select.value = previous;
    };
    asOptions(find('grade'),grades,'All grades');
    asOptions(find('import-grade'),grades,'All grades');
    asOptions(find('bulk-grade'),grades,'All grades');

    function updateCategories() {
        const items = combined();
        const available = [...new Set([...categories,...items.map(item=>item.category)])].sort();
        const subjects = [...new Set(items.flatMap(item=>item.subjects||[]))].sort();
        asOptions(find('category'),available,'All categories');
        asOptions(find('subject'),subjects,'All subjects');
        asOptions(find('import-subject'),subjects,'General / unassigned');
        asOptions(find('bulk-subject'),subjects,'General / unassigned');
        find('categories').replaceChildren(...available.map(value=>new Option(value)));
    }

    function sharedPictureUrl(id,thumbnail) {
        const key=id+(thumbnail?'/thumb':'/photo');
        if (!sharedUrls.has(key)) {
            const pending=nsEducationShared.read(id,thumbnail).then(url=>{
                if (sharedUrls.get(key)!==pending) {
                    URL.revokeObjectURL(url);
                    throw new Error('The picture library changed. Please try again.');
                }
                return url;
            }).catch(error=>{
                if (sharedUrls.get(key)===pending) sharedUrls.delete(key);
                throw error;
            });
            sharedUrls.set(key,pending);
        }
        return sharedUrls.get(key);
    }

    async function attachSharedPicture(image,id,thumbnail) {
        image.src=await sharedPictureUrl(id,thumbnail);
        await image.decode();
    }

    function imageFor(item, inGallery=false) {
        if (item.draw) return illustrate(item);
        if (inGallery && item.credit) {
            const thumbnail = node('span','edu-photo-thumbnail');
            const index = photoThumbnails.get(item.id);
            const column = index%thumbnailColumns, row = Math.floor(index/thumbnailColumns);
            thumbnail.style.backgroundSize = `${100*thumbnailColumns}% ${100*thumbnailRows}%`;
            thumbnail.style.backgroundPosition = `${100*column/(thumbnailColumns-1)}% ${thumbnailRows>1?100*row/(thumbnailRows-1):0}%`;
            thumbnail.setAttribute('aria-hidden','true');
            return thumbnail;
        }
        const image = node('img');
        image.alt = item.titles[1];
        if (!item.shared) {
            image.src = item.file ? item.url : 'education-photos/'+item.id+'.jpg';
        } else if (inGallery) {
            thumbnailIds.set(image,item.id);
            thumbnailObserver.observe(image);
        } else {
            const pending=attachSharedPicture(image,item.id,false);
            pending.catch(()=>{});
            imageLoads.set(image,pending);
        }
        return image;
    }

    function addCaption(parent, item, activeLanguages) {
        for (const [index, lang] of languages.entries()) {
            if (!activeLanguages.includes(lang)) continue;
            const line = node('span','',item.titles[index]);
            line.lang = lang;
            parent.append(line);
        }
    }

    function toggle(item) {
        if (selected.has(item.id)) selected.delete(item.id);
        else selected.add(item.id);
        pageIndex = 0;
        renderWorksheet();
    }

    function visiblePictures() {
        const grade = +find('grade').value;
        const category = find('category').value;
        const subject = find('subject').value;
        const type = find('type').value;
        const query = textKey(find('query').value);
        return combined().filter(item=>(!grade||item.grades.includes(grade)) &&
            (!category||item.category===category) && (!subject||item.subjects?.includes(subject)) &&
            (!type||typeFor(item)===type) &&
            [...item.titles,item.category,...(item.subjects||[])].some(text=>textKey(text).includes(query)));
    }

    function renderGallery() {
        const items = visiblePictures();
        const gallery = find('gallery');
        find('count').textContent = `${items.length} picture${items.length===1?'':'s'}`;
        find('add-all').disabled = !items.some(item=>!selected.has(item.id));
        thumbnailObserver.disconnect();
        gallery.replaceChildren();
        if (!items.length) gallery.append(node('p','edu-help','No pictures match these filters.'));
        for (const item of items) {
            const tile = node('div','edu-tile');
            const button = node('button','edu-pick');
            button.type = 'button';
            button.dataset.picture = item.id;
            button.setAttribute('aria-label',item.titles[1]);
            button.addEventListener('click',()=>toggle(item));
            const illustration = node('div','edu-art');
            illustration.append(imageFor(item,true));
            const caption = node('div','edu-card-caption');
            addCaption(caption,item,languages);
            if (item.shared) caption.append(node('small','edu-shared-label','Shared library'));
            button.append(illustration,caption);
            tile.append(button);
            if (item.shared && isAdmin()) {
                const manage = node('button','edu-shared-manage','Edit');
                manage.type='button';
                manage.setAttribute('aria-label','Edit or delete '+item.titles[1]);
                manage.addEventListener('click',()=>openManage(item));
                tile.append(manage);
            }
            if (item.credit) {
                const source = node('a','edu-photo-source','↗');
                source.href = item.credit.source;
                source.target = '_blank';
                source.rel = 'noopener';
                source.title = 'Photo source and licence';
                source.setAttribute('aria-label','Photo source for '+item.titles[1]);
                tile.append(source);
            }
            if (item.file) {
                const remove = node('button','edu-remove','×');
                remove.type = 'button';
                remove.setAttribute('aria-label','Delete imported picture '+item.titles[1]);
                remove.title = 'Delete imported picture';
                remove.addEventListener('click',async ()=>{
                    if (!window.confirm(`Delete “${item.titles[1]}” from this device?`)) return;
                    try {
                        await transaction('readwrite',store=>store.delete(item.id));
                        selected.delete(item.id);
                        custom = custom.filter(candidate=>candidate.id!==item.id);
                        URL.revokeObjectURL(item.url);
                        updateCategories();
                        renderGallery();
                        renderWorksheet();
                        find('import').focus();
                    } catch { nsNotify('The picture could not be deleted.'); }
                });
                tile.append(remove);
            }
            gallery.append(tile);
        }
        reflectSelection();
    }

    function reflectSelection() {
        for (const button of find('gallery').querySelectorAll('[data-picture]')) {
            button.setAttribute('aria-pressed',String(selected.has(button.dataset.picture)));
        }
        find('add-all').disabled = !visiblePictures().some(item=>!selected.has(item.id));
    }

    // Each cell's outside dimensions include its title and optional cutting border.
    function getLayout() {
        const landscape = find('orientation').value==='landscape';
        const [pageWidth,pageHeight] = landscape ? [297,210] : [210,297];
        const size = find('size').value;
        find('dimensions').hidden = size!=='custom';
        const [width,height] = size==='custom'
            ? [find('width').valueAsNumber,find('height').valueAsNumber] : size.split(',').map(Number);
        const captions = languages.filter(lang=>find(lang).checked);
        const margin = 8, gap = 4;
        const minHeight = captions.length ? Math.max(25,13+4.5*captions.length) : 25;
        const valid = width>=30 && height>=minHeight && width<=pageWidth-2*margin && height<=pageHeight-2*margin;
        const columns = valid ? Math.floor((pageWidth-2*margin+gap)/(width+gap)) : 0;
        const rows = valid ? Math.floor((pageHeight-2*margin+gap)/(height+gap)) : 0;
        return {width,height,pageWidth,pageHeight,landscape,captions,margin,gap,columns,rows,valid,
            capacity:columns*rows,borders:find('borders').checked};
    }

    function makeSheet(layout, items, index) {
        const sheet = node('div','edu-sheet');
        sheet.setAttribute('aria-label',`A4 page ${index+1}`);
        sheet.style.setProperty('--edu-page-w',layout.pageWidth+'mm');
        sheet.style.setProperty('--edu-page-h',layout.pageHeight+'mm');
        sheet.style.setProperty('--edu-margin',layout.margin+'mm');
        if (!items.length) {
            sheet.append(node('p','edu-empty','Select pictures from the collection.'));
            return sheet;
        }
        const grid = node('div','edu-sheet-grid');
        grid.style.gridTemplateColumns = `repeat(${layout.columns}, ${layout.width}mm)`;
        grid.style.gridAutoRows = layout.height+'mm';
        grid.style.gap = layout.gap+'mm';
        for (const item of items) {
            const figure = node('figure',layout.borders?'edu-figure edu-cut':'edu-figure');
            const artwork = node('div','edu-figure-art');
            artwork.append(imageFor(item));
            figure.append(artwork);
            if (layout.captions.length) {
                const caption = node('figcaption');
                const fontSize = Math.min(13, Math.max(7.5, layout.width*.28));
                caption.style.fontSize = fontSize+'pt';
                figure.style.setProperty('--edu-caption-max',Math.min(layout.height*.48, layout.captions.length*5.6+1)+'mm');
                addCaption(caption,item,layout.captions);
                figure.append(caption);
            }
            grid.append(figure);
        }
        sheet.append(grid);
        return sheet;
    }

    function fitTitles(container) {
        for (const caption of container.querySelectorAll('.edu-figure figcaption')) {
            const base = parseFloat(caption.dataset.fontSize || caption.style.fontSize);
            caption.dataset.fontSize = base;
            caption.style.fontSize = base+'pt';
            for (let font=base-.5; caption.scrollHeight>caption.clientHeight+1 && font>=5; font-=.5) {
                caption.style.fontSize = font+'pt';
            }
        }
    }

    function pagesFor(layout, items) {
        if (!layout.capacity || !items.length) return [];
        const pages = [];
        for (let i=0; i<items.length; i+=layout.capacity) pages.push(items.slice(i,i+layout.capacity));
        const last = pages.at(-1);
        if (find('fill').checked) {
            for (let i=0; last.length<layout.capacity; i++) last.push(items[i%items.length]);
        }
        return pages;
    }

    function selectedPictures() {
        const all = new Map(combined().map(item=>[item.id,item]));
        return [...selected].map(id=>all.get(id)).filter(Boolean);
    }

    function renderWorksheet() {
        reflectSelection();
        const items = selectedPictures();
        const layout = getLayout();
        const pages = pagesFor(layout,items);
        pageIndex = Math.min(pageIndex,Math.max(0,pages.length-1));
        const stage = find('stage');
        stage.replaceChildren(makeSheet(layout,pages[pageIndex]||[],pageIndex));
        find('page-count').textContent = pages.length ? `${pageIndex+1} / ${pages.length}` : '—';
        find('warning').textContent = !layout.valid ? 'Enter a size that fits the A4 sheet and leaves room for the titles.'
            : `${layout.columns} × ${layout.rows} · Up to ${layout.capacity} pictures per page`;
        find('warning').classList.toggle('edu-invalid',!layout.valid);
        find('credit-note').hidden = !items.some(item=>item.credit);
        find('prev').disabled = pageIndex===0;
        find('next').disabled = pageIndex+1>=pages.length;
        find('print').disabled = !pages.length || !!printStage;
        find('clear').disabled = !items.length;
        find('selected-title').textContent = `Selected pictures (${items.length})`;
        find('selected').replaceChildren(...items.map(item=>{
            const row = node('li');
            const title = node('span','',item.titles[1]);
            const remove = node('button','','×');
            remove.type = 'button';
            remove.setAttribute('aria-label','Remove '+item.titles[1]+' from sheet');
            remove.addEventListener('click',()=>{
                toggle(item);
                (find('selected').querySelector('button') || find('import')).focus();
            });
            row.append(title,remove);
            return row;
        }));
        fitPreview();
        document.fonts.ready.then(()=>{if (stage.offsetWidth) fitTitles(stage);});
    }

    function fitPreview() {
        const stage = find('stage'), sheet = stage.firstElementChild;
        if (sheet && stage.clientWidth) {
            const availableWidth = Math.max(1,stage.clientWidth-32);
            const availableHeight = Math.max(1,stage.clientHeight-32);
            sheet.style.zoom = String(Math.min(1,availableWidth/sheet.offsetWidth,availableHeight/sheet.offsetHeight));
        }
    }

    function transaction(mode, run) {
        database ??= new Promise((resolve,reject)=>{
            const request = indexedDB.open('ns-educational-pictures',1);
            request.onupgradeneeded = () => {
                const store = request.result.createObjectStore('pictures',{keyPath:'id'});
                store.createIndex('owner','owner');
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        return database.then(db=>new Promise((resolve,reject)=>{
            const work = db.transaction('pictures',mode);
            const request = run(work.objectStore('pictures'));
            work.oncomplete = ()=>resolve(request.result);
            work.onabort = ()=>reject(work.error);
        }));
    }

    async function refreshShared() {
        const account=owner, request=++sharedRequest;
        if (!account) return;
        find('shared-status').textContent='Loading shared pictures…';
        find('retry-shared').hidden=true;
        try {
            const records=await nsEducationShared.list();
            if (request!==sharedRequest || owner!==account) return;
            const nextIds=new Set(records.map(item=>item.id));
            for (const item of shared) {
                if (!nextIds.has(item.id)) selected.delete(item.id);
            }
            shared=records;
            find('shared-status').textContent='';
            updateCategories();
            renderGallery();
            renderWorksheet();
        } catch {
            if (request!==sharedRequest || owner!==account) return;
            find('shared-status').textContent='Shared pictures could not be loaded.';
            find('retry-shared').hidden=false;
        }
    }

    async function loadCollection(account) {
        for (const item of custom) URL.revokeObjectURL(item.url);
        custom = [];
        selected.clear();
        renderGallery();
        renderWorksheet();
        try {
            const records = await transaction('readonly',store=>store.index('owner').getAll(account));
            if (owner!==account) return;
            custom = records.map(item=>({...item,url:URL.createObjectURL(item.file)}));
            updateCategories();
            renderGallery();
            renderWorksheet();
        } catch {
            nsNotify('The local picture collection could not be opened. Built-in pictures are available.');
        }
    }

    function creditPages(layout, items) {
        const credited = items.filter(item=>item.credit);
        const perPage = layout.landscape ? 8 : 12;
        const sheets = [];
        for (let i=0; i<credited.length; i+=perPage) {
            const sheet = makeSheet(layout,[],0);
            sheet.classList.add('edu-credit-sheet');
            sheet.setAttribute('aria-label','Photo credits');
            const heading = node('h2','','Photo credits');
            const description = node('p','','Licences apply to the individual photographs listed below. The photos were resized for printing.');
            const list = node('ul','edu-credits-list');
            for (const item of credited.slice(i,i+perPage)) {
                const {author,license,licenseUrl,source,originalTitle} = item.credit;
                const row = node('li');
                const details = node('p');
                const licenceLink = node('a','',license);
                licenceLink.href = licenseUrl || source;
                details.append(node('strong','',item.titles[1]),document.createTextNode(' · '+author+' · '),licenceLink);
                const sourceLink = node('a','edu-credit-url',originalTitle+' · '+source);
                sourceLink.href = source;
                row.append(details,sourceLink);
                list.append(row);
            }
            sheet.replaceChildren(heading,description,list);
            sheets.push(sheet);
        }
        return sheets;
    }

    async function printWorksheet() {
        const items = selectedPictures();
        const layout = getLayout(), pages = pagesFor(layout,items);
        if (printStage || !pages.length) return;
        const stage = node('div',layout.landscape?'edu-print-landscape':'');
        stage.id = 'edu-print-stage';
        stage.setAttribute('aria-hidden','true');
        stage.append(...pages.map((pictures,index)=>makeSheet(layout,pictures,index)),...creditPages(layout,items));
        const cleanup = ()=>{
            stage.remove();
            document.body.classList.remove('edu-printing');
            printStage = undefined;
            find('print').disabled = !pagesFor(getLayout(),selectedPictures()).length;
            window.removeEventListener('afterprint',cleanup);
        };
        printStage = stage;
        find('print').disabled = true;
        document.body.append(stage);
        try {
            await Promise.all([document.fonts.ready,...[...stage.querySelectorAll('img')].map(img=>imageLoads.get(img)||img.decode())]);
            fitTitles(stage);
            window.addEventListener('afterprint',cleanup,{once:true});
            document.body.classList.add('edu-printing');
            window.print();
        } catch {
            cleanup();
            nsNotify('The picture sheet could not be printed.');
        }
    }

    function openPictureForm(publish) {
        if (publish && !isAdmin()) return;
        publishMode=publish;
        sharedAttempt=undefined;
        find('dialog-title').textContent=publish ? 'Publish an educational picture' : 'Add to your picture collection';
        find('dialog-description').textContent=publish
            ? 'This image will appear in Educational Pictures for all active users. Choose a picture you have permission to share.'
            : 'Imported pictures are saved on this device for this account.';
        find('save').textContent=publish ? 'Publish for everyone' : 'Save picture';
        find('form').reset();
        find('import-error').textContent = '';
        find('import-grade').value = find('grade').value;
        find('import-category').value = find('category').value;
        find('import-subject').value = find('subject').value;
        find('dialog').showModal();
    }
    find('import').onclick = ()=>openPictureForm(false);
    find('share').onclick = ()=>openPictureForm(true);
    find('retry-shared').onclick = refreshShared;
    find('cancel').onclick = ()=>find('dialog').close();
    find('form').addEventListener('submit',async event=>{
        event.preventDefault();
        const save = find('save');
        if (save.disabled || (publishMode && !isAdmin())) return;
        const publish=publishMode;
        const error = find('import-error');
        const file = find('file').files[0];
        const titles = languages.map(lang=>find('import-'+lang).value.trim());
        const category = find('import-category').value.trim();
        const grade = +find('import-grade').value;
        const subject = find('import-subject').value;
        if (!file || !supportedImages.includes(file.type) || file.size>maxCustomBytes) {
            error.textContent = 'Choose a PNG, JPG or WebP image no larger than 8 MB.';
            return;
        }
        if (!category || titles.some(title=>!title)) {
            error.textContent = 'Enter a category and the three picture titles.';
            return;
        }
        save.disabled = true;
        find('cancel').disabled=true;
        const label=save.textContent;
        save.textContent=publish ? 'Publishing…' : 'Saving…';
        error.textContent = '';
        const url = URL.createObjectURL(file);
        try {
            const image = new Image();
            image.src = url;
            await image.decode();
            const matching = [...find('category').options].find(option=>textKey(option.value)===textKey(category));
            const record = {id:crypto.randomUUID(),titles,category:matching?.value||category,
                grades:grade?[grade]:grades,subjects:subject?[subject]:[]};
            if (publish) {
                const signature=JSON.stringify([titles,record.category,record.grades,record.subjects]);
                if (sharedAttempt?.file===file && sharedAttempt.signature===signature) record.id=sharedAttempt.id;
                sharedAttempt={id:record.id,file,signature};
                const published=await nsEducationShared.publish(record,image);
                sharedRequest++;
                shared=[published,...shared.filter(item=>item.id!==record.id)];
                find('shared-status').textContent='Picture published for all active users.';
                find('retry-shared').hidden=true;
                URL.revokeObjectURL(url);
            } else {
                await transaction('readwrite',store=>store.add({...record,owner,file}));
                custom.push({...record,file,url});
            }
            selected.add(record.id);
            updateCategories();
            find('category').value = record.category;
            find('grade').value = grade||'';
            find('subject').value = subject;
            find('type').value = publish ? 'shared' : 'import';
            find('query').value = '';
            renderGallery();
            renderWorksheet();
            find('dialog').close();
        } catch {
            URL.revokeObjectURL(url);
            error.textContent = publish
                ? 'The picture could not be published. Check that it opens, confirm your admin access and connection, and try again.'
                : 'Could not save this picture. Check that it opens and that device storage is available.';
        } finally {
            save.disabled = false;
            save.textContent=label;
            find('cancel').disabled=false;
        }
    });
    find('dialog').addEventListener('cancel',event=>{
        if (find('save').disabled) event.preventDefault();
    });

    function titleInputs(parent,values=[]) {
        return languages.map((lang,index)=>{
            const label=node('label','',['Sinhala title','English title','Tamil title'][index]);
            const input=node('input');
            input.required=true;
            input.maxLength=64;
            input.lang=lang;
            input.value=values[index]||'';
            label.append(input);
            parent.append(label);
            return input;
        });
    }
    const readTitles=inputs=>inputs.map(input=>input.value.trim());
    let managedItem, manageInputs;
    function openManage(item) {
        if (!isAdmin()) return;
        managedItem=item;
        const fields=find('manage-fields');
        fields.replaceChildren();
        manageInputs=titleInputs(fields,item.titles);
        find('manage-status').textContent='';
        find('manage-dialog').showModal();
    }

    async function managePicture(remove) {
        if (!isAdmin() || !managedItem || find('manage-save').disabled) return;
        const item=managedItem, titles=readTitles(manageInputs);
        const status=find('manage-status');
        if (remove) {
            if (!window.confirm(`Delete “${item.titles[1]}” from the shared library for everyone?`)) return;
        } else if (titles.some(title=>!title)) {
            status.textContent='Enter all three titles.';
            return;
        }

        const controls=['manage-fields','manage-save','manage-delete','manage-close'].map(find);
        controls.forEach(control=>control.disabled=true);
        status.textContent=remove?'Deleting shared picture…':'Saving titles…';
        try {
            if (remove) {
                await nsEducationShared.remove(item.id);
                selected.delete(item.id);
                for (const suffix of ['/thumb','/photo']) {
                    const key=item.id+suffix;
                    sharedUrls.get(key)?.then(URL.revokeObjectURL).catch(()=>{});
                    sharedUrls.delete(key);
                }
            } else {
                await nsEducationShared.editTitles(item.id,titles);
            }
            sharedRequest++;
            shared=remove ? shared.filter(row=>row.id!==item.id)
                : shared.map(row=>row.id===item.id?{...row,titles}:row);
            find('manage-dialog').close();
            updateCategories();
            renderGallery();
            renderWorksheet();
            find('shared-status').textContent=remove?'Shared picture deleted.':'Shared picture titles updated.';
        } catch {
            status.textContent=remove?'Could not delete the shared picture. Refresh the shared library and try again.'
                :'Could not save the titles. Check your connection and try again.';
        } finally {
            controls.forEach(control=>control.disabled=false);
        }
    }
    find('manage-form').onsubmit=event=>{event.preventDefault();managePicture(false);};
    find('manage-delete').onclick=()=>managePicture(true);
    find('manage-close').onclick=()=>find('manage-dialog').close();
    find('manage-dialog').addEventListener('cancel',event=>{
        if (find('manage-save').disabled) event.preventDefault();
    });

    let bulkQueue=[];
    function addBulkFile(file) {
        const row=node('fieldset','edu-bulk-row');
        row.append(node('legend','',file.name));
        const inputs=titleInputs(row,['',file.name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').slice(0,64),'']);
        const status=node('p','edu-help','Ready to publish');
        const remove=node('button','','Remove from batch');
        remove.type='button';
        const item={file,row,inputs,status,remove,id:crypto.randomUUID(),published:false};
        remove.onclick=()=>{
            bulkQueue=bulkQueue.filter(queued=>queued!==item);
            row.remove();
            find('bulk-save').disabled=!bulkQueue.some(queued=>!queued.published);
        };
        row.append(status,remove);
        find('bulk-queue').append(row);
        bulkQueue.push(item);
    }

    find('bulk').onclick=()=>{
        if (!isAdmin()) return;
        bulkQueue=[];
        find('bulk-queue').replaceChildren();
        find('bulk-form').reset();
        find('bulk-grade').value=find('grade').value;
        find('bulk-category').value=find('category').value;
        find('bulk-subject').value=find('subject').value;
        find('bulk-status').textContent='';
        find('bulk-save').disabled=true;
        find('bulk-dialog').showModal();
    };
    find('bulk-close').onclick=()=>find('bulk-dialog').close();
    find('bulk-dialog').addEventListener('cancel',event=>{
        if (find('bulk-fields').disabled) event.preventDefault();
    });
    find('bulk-files').onchange=()=>{
        const files=Array.from(find('bulk-files').files);
        const valid=files.filter(file=>supportedImages.includes(file.type)&&file.size>0&&file.size<=maxCustomBytes);
        valid.forEach(addBulkFile);
        find('bulk-files').value='';
        find('bulk-save').disabled=!bulkQueue.some(item=>!item.published);
        const rejected=files.length-valid.length;
        find('bulk-status').textContent=rejected ? `${rejected} file(s) skipped. Choose PNG, JPG or WebP images up to 8 MB each.`:'';
    };

    find('bulk-form').onsubmit=async event=>{
        event.preventDefault();
        if (!isAdmin() || find('bulk-fields').disabled) return;
        const pending=bulkQueue.filter(item=>!item.published);
        const category=find('bulk-category').value.trim();
        const matching=[...find('category').options].find(option=>textKey(option.value)===textKey(category));
        const grade=+find('bulk-grade').value, subject=find('bulk-subject').value;
        if (!pending.length || !category || pending.some(item=>readTitles(item.inputs).some(title=>!title))) {
            find('bulk-status').textContent='Enter a category and all three titles for every queued image.';
            return;
        }
        const controls=['bulk-fields','bulk-save','bulk-close'].map(find);
        controls.forEach(control=>control.disabled=true);
        const activeOwner=owner;
        try {
            for (const [index,item] of pending.entries()) {
                if (activeOwner!==owner || !isAdmin()) break;
                const record={id:item.id,shared:true,titles:readTitles(item.inputs),category:matching?.value||category,
                    grades:grade?[grade]:grades,subjects:subject?[subject]:[]};
                find('bulk-status').textContent=`Publishing ${index+1} of ${pending.length}…`;
                item.status.textContent='Publishing…';
                const url=URL.createObjectURL(item.file);
                try {
                    const image=new Image();
                    image.src=url;
                    await image.decode();
                    const published=await nsEducationShared.publish(record,image);
                    item.published=true;
                    item.row.disabled=true;
                    item.remove.hidden=true;
                    item.status.textContent='Published';
                    sharedRequest++;
                    shared=[published,...shared.filter(candidate=>candidate.id!==record.id)];
                } catch {
                    item.status.textContent='Could not publish. Retry this batch or remove the file.';
                } finally {
                    URL.revokeObjectURL(url);
                }
            }
            const published=bulkQueue.filter(item=>item.published).length;
            const remaining=bulkQueue.length-published;
            find('bulk-status').textContent=remaining
                ? `${published} published. ${remaining} still queued. Retry will only upload the remaining images.`
                : `${published} picture(s) published for active users.`;
            updateCategories();
            find('type').value='shared';
            find('category').value=matching?.value||category;
            find('grade').value=grade||'';
            find('subject').value=subject;
            find('query').value='';
            renderGallery();
            renderWorksheet();
        } finally {
            controls.forEach(control=>control.disabled=false);
            find('bulk-save').disabled=!bulkQueue.some(item=>!item.published);
        }
    };

    for (const id of ['grade','category','subject','type','query']) {
        find(id).addEventListener('input',()=>{
            find('gallery').scrollTop = 0;
            renderGallery();
        });
    }
    for (const id of ['orientation','size','width','height','si','en','ta','borders','fill']) {
        find(id).addEventListener('input',()=>{pageIndex=0;renderWorksheet();});
    }
    find('add-all').onclick = ()=>{
        visiblePictures().forEach(item=>selected.add(item.id));
        pageIndex=0;
        renderWorksheet();
    };
    find('clear').onclick = ()=>{selected.clear();renderWorksheet();};
    find('prev').onclick = ()=>{pageIndex=Math.max(0,pageIndex-1);renderWorksheet();};
    find('next').onclick = ()=>{pageIndex++;renderWorksheet();};
    find('print').onclick = printWorksheet;
    new ResizeObserver(fitPreview).observe(find('stage'));
    window.addEventListener('ns-workspace',event=>{
        if (event.detail!=='education') return;
        const account = me?.id;
        find('share').hidden=!isAdmin();
        find('bulk').hidden=!isAdmin();
        if (account && owner!==account) {
            for (const pending of sharedUrls.values()) pending.then(URL.revokeObjectURL).catch(()=>{});
            sharedUrls.clear();
            shared=[];
            owner = account;
            loadCollection(account);
        } else renderWorksheet();
        refreshShared();
    });
    updateCategories();
    renderGallery();
    renderWorksheet();
})();
