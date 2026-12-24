'use strict';

window.nsFreeDesign = (() => {
    const presets = {
        square: ['Square artwork', 1200, 1200, 101.6, 101.6],
        a4: ['A4 portrait', 2480, 3508, 210, 297],
        card: ['Name card · 90 × 54 mm', 1063, 638, 90, 54],
        wide: ['Landscape artwork', 1600, 1000, 135.47, 84.67]
    };
    const routes = {
        free: ['Free Design', 'Create layered artwork from a blank page', '✦'],
        card: ['Name Card Designer', 'Design a 90 × 54 mm business card', '▱'],
        name_sticker: ['Name Stickers', 'Make personalized school and book labels', 'Aa'],
        cover: ['Cover Pages', 'Design covers for books and documents', '▤'],
        education: ['Educational Picture Print', 'Arrange and print multilingual picture sheets', '▨'],
        cv: ['CV Creator', 'Create and format a professional CV', '▧'],
        dsn: ['Templates', 'Browse sticker and cover page designs', '⊞'],
        shapes: ['Shapes Print', 'Lay out shapes and numbered print sheets', '◇']
    };
    const limit = 50;
    const make = (tag, label, cls) => {
        const el = document.createElement(tag);
        if (label) el.textContent = label;
        if (cls) el.className = cls;
        return el;
    };
    const value = (n, min, max, fallback = min) => Number.isFinite(Number(n)) ? Math.max(min, Math.min(max, Number(n))) : fallback;
    const blank = preset => {
        const [,width,height,mmWidth,mmHeight] = presets[preset];
        return {title: preset === 'card' ? 'Untitled Name Card' : 'Untitled Artwork', width, height, mmWidth, mmHeight,
            color: '#ffffff', transparent: false, layers: []};
    };
    const safeColor = (color, fallback) => /^#[a-f0-9]{6}$/i.test(color || '') ? color : fallback;
    const imageData = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
    const newId = () => crypto.randomUUID();

    function menu(host, available, navigate, pos) {
        host.classList.add('fd-menu');
        const grid = make('div', '', 'fd-tiles');
        function tile([title, hint, symbol], action, style = '') {
            const button = make('button', '', 'fd-tile ' + style);
            button.type = 'button';
            const glyph = make('span', symbol, 'fd-tile-icon');
            glyph.setAttribute('aria-hidden','true');
            const text = make('div');
            text.append(make('strong', title), make('small', hint));
            button.append(glyph, text);
            button.onclick = action;
            grid.append(button);
        }
        for (const [id, details] of Object.entries(routes)) {
            if (available.includes(id) || id === 'free' || id === 'card')
                tile(details, () => navigate(id), id === 'free' ? 'fd-featured' : '');
        }
        if (pos) tile(['Point of Sale', 'Open billing and business tools', '▣'], pos);
        host.append(grid);
    }

    let database;
    function drafts() {
        return database ||= new Promise((resolve, reject) => {
            const request = indexedDB.open('ns-free-design', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('drafts');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }
    async function draft(key, design) {
        const db = await drafts();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction('drafts', design ? 'readwrite' : 'readonly');
            const store = transaction.objectStore('drafts');
            const request = design ? store.put(design, key) : store.get(key);
            transaction.oncomplete = () => resolve(request.result);
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    }
    function normalize(project) {
        if (!project || !Array.isArray(project.layers) || project.layers.length > limit ||
            ![project.width, project.height].every(n => Number.isInteger(n) && n >= 64 && n <= 4096))
            throw Error('This project is invalid or too large.');
        const design = {
            title: String(project.title || 'Untitled Artwork').slice(0, 100),
            width: project.width, height: project.height,
            mmWidth: value(project.mmWidth, 10, 1500, project.width / 300 * 25.4),
            mmHeight: value(project.mmHeight, 10, 1500, project.height / 300 * 25.4),
            color: safeColor(project.color, '#ffffff'), transparent: Boolean(project.transparent),
            layers: project.layers.map(layer => {
                if (!layer || !['text','image','rectangle','ellipse'].includes(layer.type)) throw Error('This project contains an invalid layer.');
                const result = {id:newId(), name:String(layer.name || layer.type).slice(0,100), type:layer.type,
                    x:value(layer.x,-8192,8192,0), y:value(layer.y,-8192,8192,0), w:value(layer.w,12,8192,100), h:value(layer.h,12,8192,100),
                    angle:value(layer.angle,-360,360,0), opacity:value(layer.opacity,0,1,1), hidden:Boolean(layer.hidden), locked:Boolean(layer.locked),
                    color:safeColor(layer.color,'#244665')};
                if (layer.type === 'image') {
                    if (typeof layer.src !== 'string' || layer.src.length > 26000000 || !imageData.test(layer.src))
                        throw Error('This project contains an unsupported image.');
                    result.src=layer.src;
                }
                if (layer.type === 'text') Object.assign(result, {text:String(layer.text || '').slice(0,4000),
                    font:String(layer.font || 'Arial').slice(0,100), fontSize:value(layer.fontSize,8,1000,48),
                    bold:Boolean(layer.bold), align:['left','center','right'].includes(layer.align)?layer.align:'left'});
                return result;
            })
        };
        return design;
    }
    const fileData = blob => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(Error('Could not read this image.'));
        reader.readAsDataURL(blob);
    });
    const blobOf = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob(blob =>
        blob ? resolve(blob) : reject(Error('Could not export this artwork.')), type, quality));
    const rotate = (x, y, angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
    const radians = angle => angle * Math.PI / 180;
    const selectedCorner = layer => {
        const [dx,dy] = rotate(layer.w / 2, layer.h / 2, radians(layer.angle));
        return [layer.x+layer.w/2+dx, layer.y+layer.h/2+dy];
    };
    const editors=new WeakMap();

    function mount(root, key, back, preset) {
        let project = blank(preset), selection = null, active = false, gesture, saveTimer, epoch = 0, processing = false;
        const undo = [], redo = [], images = new Map();
        const stack = make('div', '', 'fd-stack');
        const inspector = make('div', '', 'fd-properties');
        const sheet = make('canvas');
        sheet.tabIndex=0;
        sheet.setAttribute('aria-label','Artwork canvas. Use Layers to select objects.');
        const stage = make('div', '', 'fd-stage');
        const wrap = make('div', '', 'fd-sheet');
        const empty = make('p', 'Add text, a picture, or a shape', 'fd-empty');
        wrap.append(sheet, empty);
        stage.append(wrap);
        const message = make('p', '', 'fd-status');
        message.setAttribute('role','status');
        const toolbar = make('div','','fd-toolbar');
        const actions = make('div','','fd-buttons');
        const heading = make('div','','fd-heading');
        heading.append(make('h1',preset==='card'?'Name Card Designer':'Free Design'));
        const layout = make('div','','fd-layout');
        const sidebar = make('aside','','fd-sidebar');
        const material = make('div','','fd-document');
        const layersPanel = make('section');
        layersPanel.append(make('h2','Layers'),stack);
        const propPanel = make('section');
        propPanel.append(make('h2','Properties'),inspector);
        sidebar.append(material,layersPanel,propPanel);
        layout.append(stage,sidebar);
        toolbar.append(heading,actions);
        root.replaceChildren(toolbar,layout,message);

        function report(text) { message.textContent = text; }
        function button(label, fn) {
            const b = make('button', label);
            b.type = 'button';
            b.onclick = () => {
                try { Promise.resolve(fn()).catch(error => report(error.message)); }
                catch (error) { report(error.message); }
            };
            return b;
        }
        function field(target,label,input,fn) {
            const wrapper = make('label', '', 'fd-field');
            wrapper.append(make('span',label),input);
            target.append(wrapper);
            input.onchange = () => fn(input.type === 'checkbox' ? input.checked : input.value);
            return input;
        }
        function input(type, current, min, max) {
            const control = make('input');
            control.type = type;
            if (type === 'checkbox') control.checked = current;
            else control.value = current;
            if (min != null) control.min = min;
            if (max != null) control.max = max;
            return control;
        }
        function select(choices, current) {
            const control = make('select');
            for (const [key,label] of choices) control.add(new Option(label,key));
            control.value = current;
            return control;
        }
        const pick = make('input');
        pick.type='file'; pick.accept='image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp'; pick.hidden=true;
        pick.onchange=async()=>{
            const file=pick.files[0];pick.value='';
            if (!file) return;
            const ticket=epoch;
            try {
                if (file.size>25000000) throw Error('Choose an image smaller than 25 MB.');
                if (project.layers.length>=limit) throw Error('This artwork has reached 50 layers.');
                const source=await createImageBitmap(file);
                let preview;
                try {
                    const scale=Math.min(1,3200/Math.max(source.width,source.height));
                    preview=make('canvas');preview.width=Math.round(source.width*scale);preview.height=Math.round(source.height*scale);
                    preview.getContext('2d').drawImage(source,0,0,preview.width,preview.height);
                } finally { source.close(); }
                const src=await fileData(await blobOf(preview,file.type==='image/jpeg'?'image/jpeg':'image/webp',.94));
                if (epoch!==ticket) return;
                const ratio=Math.min(project.width*.7/preview.width, project.height*.7/preview.height, 1);
                add('image', {name:file.name,src,w:Math.max(12,preview.width*ratio),h:Math.max(12,preview.height*ratio)});
            } catch (error) { report(error.message); }
        };
        const open = make('input');open.type='file';open.accept='.nsdesign,.json,application/json';open.hidden=true;
        open.onchange=async()=>{
            const file=open.files[0];open.value='';
            if(!file)return;
            try {
                if(file.size>90000000) throw Error('This artwork file is too large.');
                const data=JSON.parse(await file.text());
                if(data?.format!=='ns-free-design'||data.version!==1) throw Error('Choose an N&S Free Design project.');
                const loaded=normalize(data.design);
                if(project.layers.length&&!window.confirm('Replace the current artwork? Save the project first if you want to keep a separate copy.')) return;
                epoch++;
                commit(loaded, null);
                report('Artwork opened.');
            } catch(error) {report(error instanceof SyntaxError?'This file is not a valid artwork project.':error.message);}
        };
        actions.append(button('All tools',back),button('New',()=>newProject(presetPicker.value)),
            button('+ Text',()=>add('text')),button('+ Image',()=>pick.click()),
            button('+ Rectangle',()=>add('rectangle')),button('+ Ellipse',()=>add('ellipse')));
        const undoButton=button('Undo',()=>step(undo,redo)),redoButton=button('Redo',()=>step(redo,undo));
        actions.append(undoButton,redoButton,button('Open project',()=>open.click()),button('Save project',saveProject),
            button('PNG',()=>exportArt(false)),button('PDF',()=>exportArt(true)),pick,open);
        const presetPicker=select(Object.entries(presets).map(([id,[name]])=>[id,name]),preset);
        const format=make('div','','fd-format');
        field(format,'New canvas preset',presetPicker,()=>{});
        const docSettings=make('div');
        material.append(make('h2','Canvas'),format,docSettings);

        function scheduleSave() {
            clearTimeout(saveTimer);
            const snapshot=project;
            saveTimer=setTimeout(()=>draft(key,snapshot).catch(()=>report('Automatic recovery is unavailable. Use Save project to keep your work.')),250);
        }
        function updated() { render(); scheduleSave(); }
        function commit(next, id=selection) {
            undo.push({project,selection});
            if(undo.length>35) undo.shift();
            redo.length=0;
            project=next;selection=id;
            updated();
        }
        function step(from,to) {
            if(!from.length||gesture) return;
            to.push({project,selection});
            ({project,selection}=from.pop());
            updated();
        }
        function stateFor(id) { return project.layers.find(layer=>layer.id===id); }
        function patch(id,fields) { commit({...project,layers:project.layers.map(layer=>layer.id===id?{...layer,...fields}:layer)}); }
        function add(type, details={}) {
            if(project.layers.length>=limit) throw Error('This artwork has reached 50 layers.');
            const w=details.w||project.width*.46,h=details.h||project.height*(type==='text'?.22:.35);
            const layer={id:newId(),type,name:{image:'Image',text:'Text',ellipse:'Ellipse',rectangle:'Rectangle'}[type],
                x:(project.width-w)/2,y:(project.height-h)/2,w,h,angle:0,opacity:1,hidden:false,locked:false,
                text:'Add your text',font:'Arial',fontSize:Math.round(project.width*.055),bold:false,align:'left',color:'#244665',...details};
            commit({...project,layers:[...project.layers,layer]},layer.id);
            if(type==='text') inspector.querySelector('textarea')?.focus();
        }
        function newProject(preset) {
            if(project.layers.length&&!window.confirm('Start a new artwork? Save the current project first if you want to keep a separate copy.')) return;
            epoch++;
            commit(blank(preset),null);
            report('New artwork. Use Undo to return to the previous canvas.');
        }
        function layerOrder(id, delta) {
            const n=project.layers.findIndex(layer=>layer.id===id), target=n+delta;
            if(target<0||target>=project.layers.length)return;
            const layers=[...project.layers];
            [layers[n],layers[target]]=[layers[target],layers[n]];
            commit({...project,layers});
        }
        function duplicate(layer) {
            if(project.layers.length>=limit) throw Error('This artwork has reached 50 layers.');
            const item={...layer,id:newId(),name:(layer.name+' copy').slice(0,100),x:layer.x+24,y:layer.y+24,locked:false};
            commit({...project,layers:[...project.layers,item]},item.id);
        }
        function remove(layer) {
            if (!layer || layer.locked) return;
            commit({...project,layers:project.layers.filter(item=>item.id!==layer.id)},null);
        }
        function imageFor(src) {
            if(!images.has(src)) {
                const img = new Image();
                const ready = new Promise((resolve,reject)=>{
                    img.onload=()=>resolve(img);
                    img.onerror=()=>reject(Error('An image could not be opened.'));
                });
                ready.then(()=>drawPreview(),()=>{});
                images.set(src,{img,ready});
                img.src=src;
            }
            return images.get(src);
        }
        function textLines(ctx, text, width) {
            const result=[];
            for(const paragraph of text.split('\n')) {
                let line='';
                for(const word of paragraph.split(/(\s+)/).filter(Boolean)) {
                    if(line.trim()&&ctx.measureText(line+word).width>width) {
                        result.push(line.trimEnd());line=word.trimStart();
                    } else line+=word;
                }
                result.push(line.trimEnd());
            }
            return result;
        }
        function paint(target, design, white=false) {
            const {width,height,layers}=design;
            if(target.width!==width)target.width=width;
            if(target.height!==height)target.height=height;
            const ctx=target.getContext('2d');
            ctx.clearRect(0,0,width,height);
            if(white||!design.transparent) {
                ctx.fillStyle=design.transparent?'#fff':design.color;
                ctx.fillRect(0,0,width,height);
            }
            for(const layer of layers) {
                if(layer.hidden) continue;
                ctx.save();
                ctx.translate(layer.x+layer.w/2,layer.y+layer.h/2);
                ctx.rotate(radians(layer.angle));
                ctx.translate(-layer.w/2,-layer.h/2);
                ctx.globalAlpha=layer.opacity;
                ctx.fillStyle=layer.color;
                if(layer.type==='image') {
                    const {img}=imageFor(layer.src);
                    if(img.complete&&img.naturalWidth)ctx.drawImage(img,0,0,layer.w,layer.h);
                } else if(layer.type==='text') {
                    ctx.beginPath();ctx.rect(0,0,layer.w,layer.h);ctx.clip();
                    ctx.font=(layer.bold?'bold ':'')+layer.fontSize+'px '+fontStack(layer.font);
                    ctx.textAlign=layer.align;ctx.textBaseline='top';
                    const x=layer.align==='center'?layer.w/2:layer.align==='right'?layer.w:0;
                    textLines(ctx,layer.text,layer.w).forEach((line,index)=>ctx.fillText(line,x,index*layer.fontSize*1.22));
                } else if(layer.type==='ellipse') {
                    ctx.beginPath();ctx.ellipse(layer.w/2,layer.h/2,layer.w/2,layer.h/2,0,0,Math.PI*2);ctx.fill();
                } else ctx.fillRect(0,0,layer.w,layer.h);
                ctx.restore();
            }
            return ctx;
        }
        function drawPreview() {
            const ctx=paint(sheet,project);
            const layer=stateFor(selection);
            const scale=project.width/Math.max(1,sheet.getBoundingClientRect().width);
            if(layer&&!layer.hidden) {
                ctx.save();
                ctx.translate(layer.x+layer.w/2,layer.y+layer.h/2);ctx.rotate(radians(layer.angle));
                ctx.lineWidth=2*scale;ctx.strokeStyle=layer.locked?'#db8a18':'#6755df';
                ctx.strokeRect(-layer.w/2,-layer.h/2,layer.w,layer.h);
                if(!layer.locked) {ctx.fillStyle='#fff';ctx.fillRect(layer.w/2-5*scale,layer.h/2-5*scale,10*scale,10*scale);
                    ctx.strokeRect(layer.w/2-5*scale,layer.h/2-5*scale,10*scale,10*scale);}
                ctx.restore();
            }
        }
        function fit() {
            const scale=Math.min(680/project.height,1);
            wrap.style.width=Math.min(1300,project.width*scale)+'px';
            wrap.style.aspectRatio=project.width+' / '+project.height;
            drawPreview();
        }
        function cleanImageCache() {
            const used=new Set([project,...undo.map(s=>s.project),...redo.map(s=>s.project)]
                .flatMap(design=>design.layers.filter(layer=>layer.type==='image').map(layer=>layer.src)));
            for(const src of images.keys()) if(!used.has(src)) images.delete(src);
        }
        function render() {
            fit();cleanImageCache();
            undoButton.disabled=!undo.length;redoButton.disabled=!redo.length;
            empty.hidden=project.layers.length>0;
            const current=stateFor(selection);
            docSettings.replaceChildren();
            field(docSettings,'Project name',input('text',project.title),title=>commit({...project,title:title.trim().slice(0,100)||'Untitled Artwork'}));
            field(docSettings,'Page color',input('color',project.color),color=>commit({...project,color,transparent:false}));
            field(docSettings,'Transparent background',input('checkbox',project.transparent),transparent=>commit({...project,transparent}));
            docSettings.append(make('small',project.width+' × '+project.height+' px · '+project.mmWidth+' × '+project.mmHeight+' mm'));
            stack.replaceChildren();
            for(const layer of project.layers.slice().reverse()) {
                const row=make('div','','fd-layer');
                row.classList.toggle('selected',layer.id===selection);
                const choose=button(layer.name,()=>{selection=layer.id;render();stack.querySelector('.selected .fd-layer-name')?.focus();});
                choose.className='fd-layer-name';
                choose.setAttribute('aria-pressed',String(layer.id===selection));
                const visibility=button(layer.hidden?'Show':'Hide',()=>patch(layer.id,{hidden:!layer.hidden}));
                const lock=button(layer.locked?'Unlock':'Lock',()=>patch(layer.id,{locked:!layer.locked}));
                visibility.setAttribute('aria-label',(layer.hidden?'Show ':'Hide ')+layer.name);
                lock.setAttribute('aria-label',(layer.locked?'Unlock ':'Lock ')+layer.name);
                row.append(choose,visibility,lock);
                stack.append(row);
            }
            inspector.replaceChildren();
            if(!current) {inspector.append(make('p','Select a layer to edit its properties.'));return;}
            const edit=fields=>patch(current.id,fields);
            if(current.locked) {inspector.append(make('p','Unlock this layer to edit it.'));return;}
            field(inspector,'Layer name',input('text',current.name),name=>edit({name:name.trim().slice(0,100)||current.name}));
            if(current.type==='text') {
                const text=make('textarea');text.value=current.text;
                text.maxLength=4000;text.rows=4;
                // During typing, retain caret and refresh only the artwork.
                let started=false;
                text.onfocus=()=>{started=false;};
                field(inspector,'Text',text,()=>{});
                text.oninput=()=>{
                    if(!started) {
                        undo.push({project,selection});if(undo.length>35)undo.shift();
                        redo.length=0;started=true;
                    }
                    project={...project,layers:project.layers.map(layer=>layer.id===current.id?{...layer,text:text.value}:layer)};
                    drawPreview();undoButton.disabled=false;redoButton.disabled=true;scheduleSave();
                };
                const available=new Map([['Arial','Arial'],['Georgia','Georgia'],['Nirmala UI','Nirmala UI'],
                    ['Noto Sans Sinhala','Noto Sans Sinhala'],['Noto Sans Tamil','Noto Sans Tamil'],...fontChoices()]);
                if(!available.has(current.font))available.set(current.font,current.font);
                field(inspector,'Font',select([...available],current.font),font=>edit({font}));
                field(inspector,'Text size (px)',input('number',current.fontSize,8,1000),fontSize=>edit({fontSize:value(fontSize,8,1000,current.fontSize)}));
                field(inspector,'Bold',input('checkbox',current.bold),bold=>edit({bold}));
                field(inspector,'Alignment',select([['left','Left'],['center','Center'],['right','Right']],current.align),align=>edit({align}));
            }
            if(current.type!=='image')field(inspector,'Color',input('color',current.color),color=>edit({color}));
            const grid=make('div','','fd-number-grid');
            for(const [label,key,min,max] of [['X','x',-8192,8192],['Y','y',-8192,8192],['Width','w',12,8192],['Height','h',12,8192],
                ['Rotate °','angle',-360,360],['Opacity %','opacity',0,100]]) {
                const unit=key==='opacity'?100:1;
                field(grid,label,input('number',Math.round(current[key]*unit),min,max),next=>edit({[key]:value(next,min,max,current[key]*unit)/unit}));
            }
            inspector.append(grid);
            const controls=make('div','','fd-buttons');
            controls.append(button('Move up',()=>layerOrder(current.id,1)),button('Move down',()=>layerOrder(current.id,-1)),
                button('Duplicate',()=>duplicate(current)),button('Delete',()=>remove(current)));
            if(current.type==='image') {
                const cut=button('AI Remove Background',()=>removeBackground(current));
                cut.title='Processes the picture on this device. The first use downloads the model.';
                cut.disabled=processing;
                controls.append(cut);
            }
            inspector.append(controls);
        }
        async function removeBackground(layer) {
            if(processing)return;
            const ticket=epoch;
            processing=true;render();
            try {
                const img=await imageFor(layer.src).ready;
                const src=await nsDesignMask.cutout(img,report);
                const current=stateFor(layer.id);
                if(epoch!==ticket||!current||current.src!==layer.src||current.locked) return report('The image layer changed. Select it and try again.');
                patch(layer.id,{src});
                report('Background removed. Use Undo to recover the original.');
            } catch(error) {
                report(error.message||'Background removal could not run on this device.');
            } finally {processing=false;render();}
        }
        function point(event) {
            const box=sheet.getBoundingClientRect();
            return [(event.clientX-box.left)*project.width/box.width,(event.clientY-box.top)*project.height/box.height];
        }
        sheet.onpointerdown=event=>{
            if(event.button!==0)return;
            const [x,y]=point(event);
            const layer=stateFor(selection);
            const [hx,hy]=layer?selectedCorner(layer):[-10000,-10000];
            const radius=16*project.width/sheet.getBoundingClientRect().width;
            const resize=layer&&!layer.hidden&&!layer.locked&&Math.hypot(x-hx,y-hy)<=radius;
            const hit=resize?layer:project.layers.slice().reverse().find(item=>{
                if(item.hidden) return false;
                const [dx,dy]=rotate(x-item.x-item.w/2,y-item.y-item.h/2,-radians(item.angle));
                return Math.abs(dx)<=item.w/2&&Math.abs(dy)<=item.h/2;
            });
            selection=hit?.id||null;render();sheet.focus({preventScroll:true});
            if(!hit||hit.locked)return;
            gesture={pointer:event.pointerId,project,layer:hit,x,y,resize};
            sheet.setPointerCapture(event.pointerId);
        };
        sheet.onpointermove=event=>{
            if(gesture?.pointer!==event.pointerId)return;
            const [x,y]=point(event), g=gesture,l=g.layer;
            let dx=x-g.x,dy=y-g.y;
            if(Math.hypot(dx,dy)<1&&!g.changed)return;
            g.changed=true;
            let next={...l,x:value(l.x+dx,-8192,8192),y:value(l.y+dy,-8192,8192)};
            if(g.resize) {
                const angle=radians(l.angle);
                [dx,dy]=rotate(dx,dy,-angle);
                let w=value(l.w+dx,12,8192),h=value(l.h+dy,12,8192);
                if(l.type==='image') {
                    const scale=Math.min(w/l.w,h/l.h);
                    w=Math.max(12,l.w*scale);h=Math.max(12,l.h*scale);
                }
                const [cx,cy]=rotate((w-l.w)/2,(h-l.h)/2,angle);
                next={...l,w,h,x:l.x+(l.w-w)/2+cx,y:l.y+(l.h-h)/2+cy};
            }
            project={...g.project,layers:g.project.layers.map(layer=>layer.id===l.id?next:layer)};
            drawPreview();
        };
        function endGesture(event, cancelled) {
            if(gesture?.pointer!==event.pointerId)return;
            const previous=gesture;gesture=null;
            if(cancelled) {project=previous.project;render();}
            else if(previous.changed) {
                const next=project;project=previous.project;commit(next);
            }
        }
        sheet.onpointerup=event=>endGesture(event,false);
        sheet.onpointercancel=event=>endGesture(event,true);
        sheet.onlostpointercapture=event=>endGesture(event,true);
        document.addEventListener('keydown',event=>{
            if(!active||root.classList.contains('hide')||event.isComposing||
                !root.isConnected||event.target.closest('input,textarea,select,[contenteditable],dialog'))return;
            const k=event.key.toLowerCase();
            if((event.ctrlKey||event.metaKey)&&['z','y'].includes(k)) {
                event.preventDefault();
                if(k==='y'||event.shiftKey)step(redo,undo);else step(undo,redo);
            } else if(k==='delete'&&selection) {
                event.preventDefault();remove(stateFor(selection));
            }
        });
        new ResizeObserver(()=>{if(active&&!root.classList.contains('hide')) drawPreview();}).observe(wrap);
        document.fonts.ready.then(()=>{if(active)drawPreview();});
        function fileName() {return project.title.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim()||'Artwork';}
        function saveProject() {
            download(new Blob([JSON.stringify({format:'ns-free-design',version:1,design:project})],{type:'application/json'}),fileName()+'.nsdesign');
            report('Editable project saved.');
        }
        async function exportArt(pdf) {
            const design=project,name=fileName();
            await Promise.all(design.layers.filter(layer=>!layer.hidden&&layer.type==='image').map(layer=>imageFor(layer.src).ready));
            if(document.fonts) await document.fonts.ready;
            const canvas=make('canvas');paint(canvas,design,pdf);
            if(!pdf) {download(await blobOf(canvas,'image/png'),name+'.png');return;}
            const data=new Uint8Array(await (await blobOf(canvas,'image/jpeg',.95)).arrayBuffer());
            download(makePdf([{w:canvas.width,h:canvas.height,data}],design.mmWidth,design.mmHeight),name+'.pdf');
        }
        render();
        const restore=draft(key).then(saved=>{if(saved&&epoch===0&&!undo.length) {project=normalize(saved);render();}})
            .catch(()=>report('Automatic recovery is unavailable. Use Save project to keep your work.'));
        return {activate() {active=true;fit();return restore;}};
    }
    function show(root,key,back,preset) {
        let editor=editors.get(root);
        if(editor?.key!==key) {
            editor={key,controller:mount(root,key,back,preset)};
            editors.set(root,editor);
        }
        editor.controller.activate();
    }
    return {menu,show};
})();
