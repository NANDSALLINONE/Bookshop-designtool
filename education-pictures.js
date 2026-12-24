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
    const sizes = new Map();
    let editingPicture;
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
                <button type="button" id="edu-import-bulk">Add personal pictures in bulk</button>
                <button type="button" id="edu-ai">Generate AI illustration</button>
                <button type="button" id="edu-online">Find online pictures</button>
                <button type="button" id="edu-share" hidden>＋ Publish shared picture</button>
                <button type="button" class="p" id="edu-print" disabled>Print</button>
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
                </header>
                <div class="edu-stage" id="edu-stage" aria-label="A4 page preview"></div>
                <div class="ns-bottom-controls edu-pagination" aria-label="Page controls">
                    <button type="button" id="edu-prev" aria-label="Previous page">‹</button>
                    <span id="edu-page-count" aria-live="polite"></span>
                    <button type="button" id="edu-next" aria-label="Next page">›</button>
                    <button type="button" id="edu-zoom-out" aria-label="Zoom out">−</button>
                    <input type="range" id="edu-zoom" min="5" max="200" value="100" aria-label="Picture sheet zoom">
                    <button type="button" id="edu-zoom-in" aria-label="Zoom in">+</button>
                    <output id="edu-zoom-value">100%</output>
                    <button type="button" id="edu-actual">100%</button>
                    <button type="button" id="edu-fit">Fit page</button>
                    <button type="button" id="edu-pdf" disabled>Save PDF</button>
                </div>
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
                    <fieldset id="edu-picture-size-panel" hidden>
                        <legend>Individual picture size</legend>
                        <p id="edu-picture-size-name"></p>
                        <div class="edu-dimensions">
                            <label>Width (mm)<input type="number" id="edu-picture-width" min="30" step="0.1"></label>
                            <label>Height (mm)<input type="number" id="edu-picture-height" min="25" step="0.1"></label>
                        </div>
                        <button type="button" id="edu-picture-size-apply">Apply size</button>
                        <button type="button" id="edu-picture-size-reset">Use default</button>
                        <p class="edu-help">Drag the corner handle on the A4 preview or enter dimensions here.</p>
                        <p id="edu-picture-size-status" role="status"></p>
                    </fieldset>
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
                <button type="button" id="edu-import-online">Find and share an online picture</button>
                <label>Image (PNG, JPG or WebP up to 8 MB)
                    <input type="file" id="edu-file" accept="image/png,image/jpeg,image/webp" required>
                </label>
                <div class="edu-filters">
                    <label>Grade<select id="edu-import-grade"></select></label>
                    <label>Category<input list="edu-categories" id="edu-import-category" required maxlength="55" placeholder="Choose or type a category"></label>
                </div>
                <datalist id="edu-categories"></datalist>
                <label>Subject <select id="edu-import-subject"></select></label>
                <div class="edu-title-translation">
                    <label><input id="edu-import-auto-title" type="checkbox" checked> Auto-translate titles</label>
                    <button type="button" id="edu-import-translate">Translate titles</button>
                </div>
                <p id="edu-import-translation-status" role="status">Enter one title in Sinhala, English, or Tamil.</p>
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
        <dialog id="edu-bulk-dialog" class="studio-dialog edu-dialog edu-bulk" aria-labelledby="edu-bulk-heading">
            <form id="edu-bulk-form">
                <h2 id="edu-bulk-heading">Add personal pictures in bulk</h2>
                <label>PNG, JPG or WebP files (up to 8 MB each)
                    <input id="edu-bulk-files" type="file" accept="image/png,image/jpeg,image/webp" multiple required>
                </label>
                <div class="edu-filters">
                    <label>Category <input list="edu-categories" id="edu-bulk-category" maxlength="55" required></label>
                    <label>Grade <select id="edu-bulk-grade"></select></label>
                </div>
                <p class="edu-help">Enter titles manually or translate the titles in this batch.</p>
                <button type="button" id="edu-bulk-translate" disabled>Translate missing titles</button>
                <div id="edu-bulk-rows"></div>
                <p id="edu-bulk-status" role="status"></p>
                <div class="edu-toolbar-actions">
                    <button type="button" id="edu-bulk-close">Cancel</button>
                    <button type="submit" id="edu-bulk-save" class="p">Add pictures</button>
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
        if (inGallery && item.credit && !item.shared) {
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
            if (!activeLanguages.includes(lang) || !item.titles[index]) continue;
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
        return {width,height,pageWidth,pageHeight,landscape,captions,margin,gap,minHeight,columns,rows,valid,
            capacity:columns*rows,borders:find('borders').checked};
    }

    function sizeFor(item,layout) {
        const size=sizes.get(item.id);
        return size ? {
            width:Math.min(size.width,layout.pageWidth-2*layout.margin),
            height:Math.max(layout.minHeight,Math.min(size.height,layout.pageHeight-2*layout.margin))
        } : layout;
    }

    function updateSizePanel(layout) {
        const item=selectedPictures().find(item=>item.id===editingPicture);
        find('picture-size-panel').hidden=!item;
        if (!item) return;
        const {width,height}=sizeFor(item,layout);
        find('picture-size-name').textContent=item.titles[1];
        find('picture-width').max=layout.pageWidth-2*layout.margin;
        find('picture-height').min=layout.minHeight;
        find('picture-height').max=layout.pageHeight-2*layout.margin;
        find('picture-width').value=width;
        find('picture-height').value=height;
        find('picture-size-reset').disabled=!sizes.has(item.id);
        find('picture-size-status').textContent='';
    }

    function resizeHandle(figure,item,layout,sheet) {
        const handle=node('button','edu-resize-handle','↘');
        handle.type='button';
        handle.setAttribute('aria-label','Resize '+item.titles[1]);
        const select=()=>{
            editingPicture=item.id;
            updateSizePanel(layout);
            for (const card of find('stage').querySelectorAll('.edu-figure')) {
                card.classList.toggle('edu-sizing',card===figure);
            }
        };
        handle.onclick=()=>{select();find('picture-width').focus();};
        handle.onpointerdown=event=>{
            if (!event.isPrimary || event.button!==0) return;
            event.preventDefault();
            select();
            handle.setPointerCapture(event.pointerId);
            const start=sizeFor(item,layout);
            const pixelsPerMm=sheet.getBoundingClientRect().width/layout.pageWidth;
            const outline=node('span','edu-resize-outline');
            figure.append(outline);
            let width=start.width,height=start.height,moved=false;
            handle.onpointermove=move=>{
                const dx=(move.clientX-event.clientX)/pixelsPerMm,dy=(move.clientY-event.clientY)/pixelsPerMm;
                if (!moved && Math.hypot(dx,dy)<1) return;
                moved=true;
                const clamp=(value,min,max)=>Math.round(Math.min(max,Math.max(min,value))*10)/10;
                width=clamp(start.width+dx,30,layout.pageWidth-2*layout.margin);
                height=clamp(start.height+dy,layout.minHeight,layout.pageHeight-2*layout.margin);
                outline.style.width=width+'mm';
                outline.style.height=height+'mm';
                find('picture-width').value=width;
                find('picture-height').value=height;
            };
            handle.onlostpointercapture=()=>{
                handle.onpointermove=null;
                outline.remove();
                updateSizePanel(layout);
            };
            handle.onpointerup=()=>{
                if (moved) applyPictureSize(width,height);
                else find('picture-width').focus();
            };
        };
        figure.append(handle);
    }

    function makeSheet(layout, items, index, editable=false) {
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
        grid.style.gap = layout.gap+'mm';
        for (const row of items) {
            const line=node('div','edu-sheet-row');
            line.style.gap=layout.gap+'mm';
            for (const item of row) {
                const {width,height}=sizeFor(item,layout);
                const figure = node('figure',layout.borders?'edu-figure edu-cut':'edu-figure');
                figure.style.width=width+'mm';
                figure.style.height=height+'mm';
                const artwork = node('div','edu-figure-art');
                artwork.append(imageFor(item));
                figure.append(artwork);
                if (layout.captions.length) {
                    const caption = node('figcaption');
                    const fontSize = Math.min(13, Math.max(7.5, width*.28));
                    caption.style.fontSize = fontSize+'pt';
                    figure.style.setProperty('--edu-caption-max',Math.min(height*.48, layout.captions.length*5.6+1)+'mm');
                    addCaption(caption,item,layout.captions);
                    figure.append(caption);
                }
                if (editable) {
                    figure.classList.toggle('edu-sizing',editingPicture===item.id);
                    figure.dataset.sizingId=item.id;
                    resizeHandle(figure,item,layout,sheet);
                }
                line.append(figure);
            }
            grid.append(line);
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
        if (!layout.valid || !items.length) return [];
        const maxWidth=layout.pageWidth-2*layout.margin, maxHeight=layout.pageHeight-2*layout.margin;
        const pages=[];
        let page=[], row=[], usedHeight=0, rowWidth=0, rowHeight=0;
        function add(item,repeat=false) {
            const {width,height}=sizeFor(item,layout);
            const newRow=row.length>0 && rowWidth+layout.gap+width>maxWidth+.001;
            const top=newRow ? usedHeight+rowHeight+layout.gap : usedHeight;
            const nextHeight=newRow ? height : Math.max(rowHeight,height);
            if (top+nextHeight>maxHeight+.001) {
                if (repeat) return false;
                pages.push(page);
                page=[]; row=[]; usedHeight=0; rowWidth=0; rowHeight=0;
            } else if (newRow) {
                usedHeight=top;
                row=[]; rowWidth=0; rowHeight=0;
            }
            if (!row.length) page.push(row);
            rowWidth+=row.length ? layout.gap+width : width;
            rowHeight=Math.max(rowHeight,height);
            row.push(item);
            return true;
        }
        items.forEach(item=>add(item));
        if (find('fill').checked) {
            let repeated=0;
            while (add(items[repeated%items.length],true)) repeated++;
        }
        pages.push(page);
        return pages;
    }

    function applyPictureSize(width,height) {
        const layout=getLayout();
        if (!editingPicture || !selected.has(editingPicture)) return;
        if (!(width>=30 && height>=layout.minHeight && width<=layout.pageWidth-2*layout.margin && height<=layout.pageHeight-2*layout.margin)) {
            find('picture-size-status').textContent=`Enter dimensions within the A4 margins (minimum 30 × ${layout.minHeight} mm).`;
            return;
        }
        sizes.set(editingPicture,{width,height});
        const pages=pagesFor(layout,selectedPictures());
        const contains=rows=>rows?.some(row=>row.some(item=>item.id===editingPicture));
        if (!contains(pages[pageIndex])) pageIndex=Math.max(0,pages.findIndex(contains));
        renderWorksheet();
    }

    function selectedPictures() {
        const all = new Map(combined().map(item=>[item.id,item]));
        return [...selected].map(id=>all.get(id)).filter(Boolean);
    }

    let previewZoom=1, autoFit=true, savingPdf=false;
    function renderWorksheet() {
        reflectSelection();
        const items = selectedPictures();
        const layout = getLayout();
        const pages = pagesFor(layout,items);
        pageIndex = Math.min(pageIndex,Math.max(0,pages.length-1));
        const stage = find('stage');
        stage.replaceChildren(makeSheet(layout,pages[pageIndex]||[],pageIndex,true));
        updateSizePanel(layout);
        find('page-count').textContent = pages.length ? `${pageIndex+1} / ${pages.length}` : '—';
        find('warning').textContent = !layout.valid ? 'Enter a size that fits the A4 sheet and leaves room for the titles.'
            : items.some(item=>sizes.has(item.id)) ? 'Individual sizes are arranged within the A4 margins.'
            : `${layout.columns} × ${layout.rows} · Up to ${layout.capacity} pictures per page`;
        find('warning').classList.toggle('edu-invalid',!layout.valid);
        find('credit-note').hidden = !items.some(item=>item.credit);
        find('prev').disabled = pageIndex===0;
        find('next').disabled = pageIndex+1>=pages.length;
        find('print').disabled = !pages.length || !!printStage;
        find('pdf').disabled = !pages.length || savingPdf;
        find('clear').disabled = !items.length;
        find('selected-title').textContent = `Selected pictures (${items.length})`;
        find('selected').replaceChildren(...items.map(item=>{
            const row = node('li');
            const title = node('button','edu-edit-size',item.titles[1]);
            title.type='button';
            title.setAttribute('aria-label','Edit size of '+item.titles[1]);
            title.onclick=()=>{
                editingPicture=item.id;
                const page=pages.findIndex(rows=>rows.some(row=>row.some(picture=>picture.id===item.id)));
                if (page>=0) pageIndex=page;
                renderWorksheet();
                find('picture-width').focus();
            };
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
            if(autoFit)previewZoom=Math.min(1,availableWidth/sheet.offsetWidth,availableHeight/sheet.offsetHeight);
            previewZoom=Math.max(.05,Math.min(2,previewZoom));
            sheet.style.zoom=String(previewZoom);
            find('zoom').value=Math.round(previewZoom*100);
            find('zoom-value').textContent=Math.round(previewZoom*100)+'%';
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
        sizes.clear();
        editingPicture=undefined;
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
            if(await nsPrinting.printDesign(layout.landscape?297:210,layout.landscape?210:297)) cleanup();
        } catch(error) {
            cleanup();
            nsNotify(error.message||'The picture sheet could not be printed.');
        }
    }

    const importFields=languages.map(lang=>find('import-'+lang));
    let translationTimer, translationRequest, sourceInput;
    const autoTitles=find('import-auto-title');
    const translationStatus=find('import-translation-status');
    const generatedTitles=new Map();

    function cancelImportTranslation() {
        clearTimeout(translationTimer);
        translationRequest?.abort();
    }

    async function translateImportTitles(input) {
        cancelImportTranslation();
        const title=input?.value.trim();
        if (!title) {translationStatus.textContent='Enter one title to translate.';return;}
        sourceInput=input;
        const controller=translationRequest=new AbortController();
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]);
        translationStatus.textContent='Suggesting titles…';
        const result=await nsEducationOnline.translateTitles(title,input.lang,combined(),signal);
        if (controller.signal.aborted || input.value.trim()!==title || !find('dialog').open) return;
        for (const [index,field] of importFields.entries()) {
            if (field===input || (field.value.trim() && generatedTitles.get(field)!==field.value)) continue;
            field.value=result.titles[index]||'';
            generatedTitles.set(field,field.value);
        }
        const missing=importFields.some(field=>!field.value.trim());
        translationStatus.textContent=missing
            ?'Some translations are unavailable. Enter the missing titles manually.'
            :result.correction?'Review the suggested spelling: '+result.correction:'Review the translated titles before saving.';
    }

    function queueImportTranslation(input) {
        cancelImportTranslation();
        sourceInput=input;
        generatedTitles.delete(input);
        for (const [field,value] of generatedTitles) {
            if (field.value===value) field.value='';
        }
        generatedTitles.clear();
        if (autoTitles.checked&&input.value.trim()) translationTimer=setTimeout(()=>translateImportTitles(input),550);
        else translationStatus.textContent='Enter one title to translate.';
    }
    for (const input of importFields) input.addEventListener('input',event=>{
        if (!event.isComposing) queueImportTranslation(input);
    });
    autoTitles.onchange=()=>{
        if (!autoTitles.checked) {cancelImportTranslation();translationStatus.textContent='Automatic translation is off.';return;}
        const input=sourceInput?.value.trim()?sourceInput:importFields.find(field=>field.value.trim());
        if (input) translateImportTitles(input);
    };
    find('import-translate').onclick=()=>translateImportTitles(
        sourceInput?.value.trim()?sourceInput:importFields.find(field=>field.value.trim())
    );
    find('dialog').addEventListener('close',cancelImportTranslation);

    function openPictureForm(publish) {
        if (publish && !isAdmin()) return;
        publishMode=publish;
        sharedAttempt=undefined;
        find('dialog-title').textContent=publish ? 'Publish an educational picture' : 'Add to your picture collection';
        find('dialog-description').textContent=publish
            ? 'This image will appear in Educational Pictures for all active users. Choose a picture you have permission to share.'
            : 'Imported pictures are saved on this device for this account.';
        find('save').textContent=publish ? 'Publish for everyone' : 'Save picture';
        find('import-online').hidden=publish;
        cancelImportTranslation();
        generatedTitles.clear();
        sourceInput=undefined;
        find('form').reset();
        translationStatus.textContent='Enter one title in Sinhala, English, or Tamil.';
        find('import-error').textContent = '';
        find('import-grade').value = find('grade').value;
        find('import-category').value = find('category').value;
        find('import-subject').value = find('subject').value;
        find('dialog').showModal();
    }
    function openOnlineSearch(grade) {
        const items=combined().filter(item=>!item.file);
        nsEducationOnline.open({
            items, categories:[...new Set([...categories,...items.map(item=>item.category)])],
            grade, published:async ({existing,ids,count})=>{
                find('type').value='shared';
                for (const filter of ['grade','category','subject','query']) find(filter).value='';
                ids.forEach(id=>selected.add(id));
                await refreshShared();
                nsNotify(existing?'Already in the shared library.':`${count} picture${count===1?'':'s'} shared with all active users.`);
            }
        });
    }

    const bulkForm=find('bulk-form'),bulkFiles=find('bulk-files'),bulkDialog=find('bulk-dialog');
    const bulkStatus=find('bulk-status'),bulkSave=find('bulk-save'),bulkTranslate=find('bulk-translate');
    let bulkTranslation;
    bulkTranslate.onclick=async()=>{
        const rows=[...find('bulk-rows').children];
        if (!rows.length||bulkTranslate.disabled) return;
        const controller=bulkTranslation=new AbortController();
        const catalogue=combined();
        bulkTranslate.disabled=true;
        for (const [index,row] of rows.entries()) {
            if (controller.signal.aborted) return;
            const fields=[...row.querySelectorAll('input')];
            const source=fields.find(input=>input.lang==='en'&&input.value.trim())||fields.find(input=>input.value.trim());
            if (!source || fields.every(input=>input.value.trim())) continue;
            bulkStatus.textContent=`Translating titles for picture ${index+1} of ${rows.length}…`;
            const text=source.value.trim();
            const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]);
            const {titles}=await nsEducationOnline.translateTitles(text,source.lang,catalogue,signal);
            if (controller.signal.aborted) return;
            if (source.value.trim()!==text) continue;
            fields.forEach((input,i)=>{if (!input.value.trim()&&titles[i]) input.value=titles[i];});
        }
        bulkTranslate.disabled=false;
        bulkStatus.textContent=rows.some(row=>[...row.querySelectorAll('input')].some(input=>!input.value.trim()))
            ?'Review the translations. Some titles can be entered manually.' : 'Review the translated titles before adding the pictures.';
    };
    bulkDialog.addEventListener('close',()=>bulkTranslation?.abort());
    find('import-bulk').onclick=()=>{
        bulkForm.reset();
        find('bulk-rows').replaceChildren();
        bulkTranslate.disabled=true;
        bulkStatus.textContent='';
        find('bulk-category').value=find('category').value;
        find('bulk-grade').value=find('grade').value;
        bulkDialog.showModal();
    };
    bulkFiles.onchange=()=>{
        bulkTranslation?.abort();
        const files=[...bulkFiles.files];
        bulkTranslate.disabled=!files.length;
        find('bulk-rows').replaceChildren(...files.map(file=>{
            const row=node('fieldset','edu-bulk-row');
            row.append(node('legend','',file.name));
            for (const [i,language] of ['Sinhala','English','Tamil'].entries()) {
                const label=node('label','',language);
                const input=node('input');
                input.lang=languages[i];
                input.maxLength=64;
                if (input.lang==='en') {
                    input.required=true;
                    input.value=file.name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').trim().slice(0,64);
                }
                label.append(input);
                row.append(label);
            }
            return row;
        }));
        bulkStatus.textContent=files.length?`${files.length} files selected`:'';
    };
    find('bulk-close').onclick=()=>bulkDialog.close();
    bulkDialog.addEventListener('cancel',event=>{if (bulkSave.disabled) event.preventDefault();});
    bulkForm.onsubmit=async event=>{
        event.preventDefault();
        if (bulkSave.disabled || !owner) return;
        const files=[...bulkFiles.files];
        const category=find('bulk-category').value.trim(),grade=Number(find('bulk-grade').value);
        if (!category || !files.length) {bulkStatus.textContent='Choose files and enter a category.';return;}
        bulkTranslation?.abort();
        const account=owner,records=[],failed=[];
        const rows=[...find('bulk-rows').children];
        const group=[...find('category').options].find(option=>textKey(option.value)===textKey(category))?.value||category;
        const controls=[...bulkForm.querySelectorAll('button,input,select')];
        controls.forEach(control=>{control.disabled=true;});
        bulkStatus.textContent='Checking and saving pictures…';
        try {
            for (const [index,file] of files.entries()) {
                const captions=[...rows[index].querySelectorAll('input')].map(input=>input.value.trim());
                if (!captions[1] || !supportedImages.includes(file.type) || file.size>maxCustomBytes) {failed.push(file.name);continue;}
                const url=URL.createObjectURL(file);
                try {
                    const image=new Image();
                    image.src=url;
                    await image.decode();
                    records.push({id:crypto.randomUUID(),titles:captions,category:group,grades:grade?[grade]:grades,subjects:[],owner:account,file,url});
                } catch {URL.revokeObjectURL(url);failed.push(file.name);}
            }
            if (records.length) {
                await transaction('readwrite',store=>{
                    let request;
                    for (const {url,...record} of records) request=store.add(record);
                    return request;
                });
                if (owner===account) {
                    custom.push(...records);
                    records.forEach(record=>selected.add(record.id));
                    updateCategories();
                    for (const filter of ['category','grade','subject','query']) find(filter).value='';
                    find('type').value='import';
                    pageIndex=0;
                    renderGallery();
                    renderWorksheet();
                } else records.forEach(record=>URL.revokeObjectURL(record.url));
            }
            const message=`${records.length} pictures added`+(failed.length?' · Could not open '+failed.join(', '):'');
            if (failed.length) {
                bulkForm.reset();
                find('bulk-rows').replaceChildren();
                bulkStatus.textContent=message;
            } else {
                nsNotify(message);
                bulkDialog.close();
            }
        } catch {
            records.forEach(record=>URL.revokeObjectURL(record.url));
            bulkStatus.textContent='Device storage could not save the batch. Try again.';
        } finally {
            controls.forEach(control=>{control.disabled=false;});
            bulkTranslate.disabled=!bulkFiles.files.length;
        }
    };
    find('picture-size-apply').onclick=()=>applyPictureSize(find('picture-width').valueAsNumber,find('picture-height').valueAsNumber);
    find('picture-size-reset').onclick=()=>{
        sizes.delete(editingPicture);
        renderWorksheet();
    };
    find('ai').onclick=()=>nsSuiteArt.open('education',art=>{
        const transfer=new DataTransfer();
        transfer.items.add(new File([art.blob],art.blob.type==='image/png'?'ai-illustration.png':'ai-illustration.jpg',{type:art.blob.type}));
        openPictureForm(false);
        find('file').files=transfer.files;
        find('import-category').value='AI Illustrations';
        const language=/[\u0d80-\u0dff]/.test(art.name)?'si':/[\u0b80-\u0bff]/.test(art.name)?'ta':'en';
        const input=find('import-'+language);
        input.value=art.name;
        queueImportTranslation(input);
    });
    find('import').onclick = ()=>openPictureForm(false);
    find('online').onclick=()=>openOnlineSearch(Number(find('grade').value));
    find('import-online').onclick=()=>{
        const grade=Number(find('import-grade').value);
        find('dialog').close();
        openOnlineSearch(grade);
    };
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
                await nsEducationShared.publish(record,image);
                sharedRequest++;
                shared=[{...record,shared:true},...shared.filter(item=>item.id!==record.id)];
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
    find('clear').onclick = ()=>{selected.clear();sizes.clear();editingPicture=undefined;renderWorksheet();};
    find('prev').onclick = ()=>{pageIndex=Math.max(0,pageIndex-1);renderWorksheet();find('stage').scrollTo(0,0);};
    find('next').onclick = ()=>{pageIndex++;renderWorksheet();find('stage').scrollTo(0,0);};
    find('print').onclick = printWorksheet;
    const setZoom=zoom=>{autoFit=false;previewZoom=zoom;fitPreview();};
    find('zoom').oninput=()=>setZoom(Number(find('zoom').value)/100);
    find('zoom-out').onclick=()=>setZoom(previewZoom-.1);
    find('zoom-in').onclick=()=>setZoom(previewZoom+.1);
    find('actual').onclick=()=>setZoom(1);
    find('fit').onclick=()=>{autoFit=true;fitPreview();};
    nsDesignOutput.wheel(find('stage'),()=>find('stage').firstElementChild,factor=>setZoom(previewZoom*factor));
    find('pdf').onclick=async()=>{
        const items=selectedPictures(), layout=getLayout(), pages=pagesFor(layout,items);
        if(savingPdf||!pages.length)return;
        savingPdf=true;find('pdf').disabled=true;
        try {
            const sheets=pages.map((pictures,index)=>makeSheet(layout,pictures,index));
            sheets.push(...creditPages(layout,items));
            await nsDesignOutput.savePages(sheets,layout.landscape?297:210,layout.landscape?210:297,
                'Educational-Pictures.pdf',async stage=>{
                    await Promise.all([...stage.querySelectorAll('img')].map(img=>imageLoads.get(img)||img.decode()));
                    fitTitles(stage);
                });
            nsNotify('Educational pictures PDF saved.');
        } catch(error) {nsNotify('Could not save the educational pictures PDF. '+error.message);}
        finally {savingPdf=false;find('pdf').disabled=!pagesFor(getLayout(),selectedPictures()).length;}
    };
    new ResizeObserver(fitPreview).observe(find('stage'));
    window.addEventListener('ns-workspace',event=>{
        if (event.detail!=='education') return;
        const account = me?.id;
        find('share').hidden=!isAdmin();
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
