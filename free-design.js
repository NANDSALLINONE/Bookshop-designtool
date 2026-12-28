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
    const limit = 50, maxPages = 20, maxPathNodes = 500;
    const maximumSide=6000, maximumPixels=24000000, dpi=300, gridStep=32;
    const units={mm:1,cm:10,in:25.4,px:25.4/dpi};
    const imageFits=[['stretch','Stretch'],['contain','Fit inside'],['cover','Fill and crop']];
    const shapeLayer=layer=>['rectangle','ellipse','path'].includes(layer.type);
    const validCanvas=(width,height)=>[width,height].every(n=>Number.isInteger(n)&&n>=64&&n<=maximumSide)&&width*height<=maximumPixels;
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
            color: '#ffffff', transparent: false, pages: [{layers:[]}]};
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
        function openPaper(hash) {
            const url = new URL('Paper-Studio.html?v=4c17205'+hash, location.href);
            const panel = document.createElement('dialog');
            panel.setAttribute('aria-label','Paper Studio');
            panel.style.cssText='position:fixed;inset:0;margin:0;padding:0;width:100%;height:100%;max-width:none;max-height:none;border:none;background:#edf2fa;display:flex;flex-direction:column';
            const bar = document.createElement('div');
            bar.style.cssText='display:flex;gap:15px;align-items:center;background:#122748;color:white;padding:6px 14px;font:14px system-ui';
            const back = document.createElement('button');
            back.type='button';
            back.textContent='← Design Studio';
            back.style.cssText='background:white;color:#122748;border:0;border-radius:6px;padding:7px 12px;cursor:pointer';
            const status = document.createElement('span');
            status.textContent='Opening '+(hash?'Image to text':'Paper Studio')+'…';
            const link = document.createElement('a');
            link.href=url.href;
            link.textContent='Open in this tab';
            link.style.cssText='color:white;margin-left:auto';
            const frame = document.createElement('iframe');
            frame.title='Paper Studio and Image to text';
            frame.style.cssText='width:100%;flex:1;min-height:0;border:none;display:block';
            let initial,edited=false;
            frame.onload=()=>{
                try {
                    if(!frame.contentDocument?.getElementById('desk')?.children.length)throw Error();
                    status.textContent='Save your draft before leaving';
                    const doc=frame.contentDocument;
                    initial=doc.querySelector('section').innerHTML;
                    doc.addEventListener('input',()=>{edited=true});
                    new MutationObserver(()=>{edited=true}).observe(doc.getElementById('desk'),{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['src','width','style']});
                    link.remove();
                } catch {status.textContent='Unable to load the editor here. Try the direct link.'}
            };
            frame.src=url.href;
            function leave(){
                let changed=true;
                try {changed=changed && (frame.contentDocument.querySelector('#result')?.value || frame.contentDocument.querySelector('section')?.innerHTML!==initial || edited)}catch{}
                if(changed&&!confirm('Leave without saving? Unsaved edits or scanned text will be lost.'))return;
                panel.close();
                panel.remove();
            }
            back.onclick=leave;
            panel.oncancel=e=>{e.preventDefault();leave()};
            bar.append(back,status,link);
            panel.append(bar,frame);
            document.body.append(panel);
            panel.showModal();
        }

        tile(['Paper Studio','Create A4 exams, add logos and number questions','¶'],()=>openPaper(''));
        tile(['Image to text','Scan Sinhala and English on this device','▤'],()=>openPaper('#ocr'));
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
        const pages=project?.pages??[{layers:project?.layers}];
        if (!project || !Array.isArray(pages) || !pages.length || pages.length>maxPages ||
            !pages.every(page=>Array.isArray(page?.layers)&&page.layers.length<=limit) ||
            !validCanvas(project.width,project.height))
            throw Error('This project is invalid or too large.');
        const design = {
            title: String(project.title || 'Untitled Artwork').slice(0, 100),
            width: project.width, height: project.height,
            mmWidth: value(project.mmWidth, 5, 1500, project.width / 300 * 25.4),
            mmHeight: value(project.mmHeight, 5, 1500, project.height / 300 * 25.4),
            color: safeColor(project.color, '#ffffff'), transparent: Boolean(project.transparent),
            pages: pages.map(page=>({layers:page.layers.map(layer => {
                if (!layer || !['text','image','rectangle','ellipse','line','path'].includes(layer.type)) throw Error('This project contains an invalid layer.');
                const result = {id:newId(), name:String(layer.name || layer.type).slice(0,100), type:layer.type,
                    x:value(layer.x,-24000,24000,0), y:value(layer.y,-24000,24000,0), w:value(layer.w,12,24000,100), h:value(layer.h,12,24000,100),
                    angle:value(layer.angle,-360,360,0), opacity:value(layer.opacity,0,1,1), hidden:Boolean(layer.hidden), locked:Boolean(layer.locked),
                    color:safeColor(layer.color,'#244665'), flippedX:Boolean(layer.flippedX), flippedY:Boolean(layer.flippedY)};
                Object.assign(result,{shadow:Boolean(layer.shadow),shadowColor:safeColor(layer.shadowColor,'#000000'),
                    shadowBlur:value(layer.shadowBlur,0,200,14),shadowX:value(layer.shadowX,-200,200,8),
                    shadowY:value(layer.shadowY,-200,200,12),shadowOpacity:value(layer.shadowOpacity,0,1,.35)});
                if (layer.type === 'image') {
                    if (typeof layer.src !== 'string' || layer.src.length > 26000000 || !imageData.test(layer.src))
                        throw Error('This project contains an unsupported image.');
                    result.src=layer.src;
                    result.imageFit=imageFits.some(([id])=>id===layer.imageFit)?layer.imageFit:'stretch';
                }
                if (layer.type === 'text') Object.assign(result, {text:String(layer.text || '').slice(0,4000),
                    font:String(layer.font || 'Arial').slice(0,100), fontSize:value(layer.fontSize,8,1000,48),
                    bold:Boolean(layer.bold), italic:Boolean(layer.italic), underline:Boolean(layer.underline),
                    lineSpacing:value(layer.lineSpacing,.8,3,1.22),
                    align:['left','center','right'].includes(layer.align)?layer.align:'left'});
                if (layer.type!=='line') Object.assign(result,{
                    strokeColor:safeColor(layer.strokeColor,'#192744'), strokeWidth:value(layer.strokeWidth,0,1000,0)
                });
                if (shapeLayer(layer)) Object.assign(result, {
                    gradient:Boolean(layer.gradient), gradientColor:safeColor(layer.gradientColor,'#8b7be8'),
                    gradientAngle:value(layer.gradientAngle,0,360,0), cornerRadius:value(layer.cornerRadius,0,12000,0)
                });
                if(layer.type==='path') {
                    result.closed=Boolean(layer.closed);
                    if(!Array.isArray(layer.nodes)||layer.nodes.length<(result.closed?3:2)||layer.nodes.length>maxPathNodes)
                        throw Error('This project contains an invalid path.');
                    result.nodes=layer.nodes.map(node=>({
                        x:value(node?.x,0,1),y:value(node?.y,0,1),
                        dx:value(node?.dx,-1,1,0),dy:value(node?.dy,-1,1,0)
                    }));
                }
                return result;
            })}))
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
    function tracePath(ctx,nodes,closed) {
        const [first]=nodes;
        ctx.moveTo(first.x,first.y);
        const end=nodes.length+(closed?1:0);
        for(let i=1;i<end;i++) {
            const a=nodes[i-1],b=nodes[i%nodes.length];
            ctx.bezierCurveTo(a.x+a.dx,a.y+a.dy,b.x-b.dx,b.y-b.dy,b.x,b.y);
        }
        if(closed)ctx.closePath();
    }
    function insideLasso(x,y,points) {
        let inside=false;
        for(let i=0,j=points.length-1;i<points.length;j=i++) {
            const [a,b]=points[i],[c,d]=points[j];
            if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a) inside=!inside;
        }
        return inside;
    }
    function traceLasso(ctx,points) {
        ctx.beginPath();
        ctx.moveTo(...points[0]);
        for(const point of points.slice(1))ctx.lineTo(...point);
        ctx.closePath();
    }
    const editors=new WeakMap();

    function mount(root, key, back, preset) {
        let project = blank(preset), selection = [], active = false, gesture, saveTimer, epoch = 0, processing = false;
        const undo = [], redo = [], images = new Map();
        let pageIndex=0, zoom=1, autoFit=true;
        const layers=(doc=project,index=pageIndex)=>doc.pages[index].layers;
        const withLayers=(items,doc=project,index=pageIndex)=>({...doc,
            pages:doc.pages.map((page,n)=>n===index?{...page,layers:items}:page)});
        const snapshot=()=>({project,selection,pageIndex});
        let tool='select', space=false, pan, gridVisible=false, snap=false, autoSelect=true, multiSelect=false;
        let alignTarget='selection',easyMode=true,transformExpanded=false,lasso,cutRegion,penPointer,penNodes=[],penHover=null;
        const preferenceKey='ns-design-auto-select:'+key;
        const easyPreference='ns-design-easy-mode:'+key;
        try {
            autoSelect=localStorage.getItem(preferenceKey)!=='off';
            easyMode=localStorage.getItem(easyPreference)!=='off';
        } catch {}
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
        const preview = make('div','','fd-preview'), pageBar=make('div','','ns-bottom-controls');
        pageBar.setAttribute('aria-label','Page controls');
        preview.append(stage,pageBar);
        const sidebar = make('aside','','fd-sidebar');
        sidebar.id=root.id+'-panels';
        sidebar.setAttribute('aria-label','Editing panels');
        const rail = make('div','','fd-tool-rail');
        rail.id=root.id+'-tools';
        rail.setAttribute('role','group');
        rail.setAttribute('aria-label','Design tools');
        const options=make('div','','fd-tool-options');
        const material = disclosure('Canvas');
        const layersPanel = disclosure('Layers',stack);
        const propPanel = disclosure('Properties',inspector);
        sidebar.append(material,layersPanel,propPanel);
        layout.append(rail,preview,sidebar);
        toolbar.append(heading,actions,options);
        function disclosure(label,content) {
            const section=make('details','','fd-panel');
            section.open=true;
            section.append(make('summary',label));
            if(content)section.append(content);
            return section;
        }
        root.replaceChildren(toolbar,layout,message);

        function report(text) { message.textContent = text; }
        function button(label, fn, icon) {
            const b = make('button', label);
            b.type = 'button';
            if(icon){b.dataset.toolIcon=icon;b.setAttribute('aria-label',label);}
            b.onclick = event => {
                try { Promise.resolve(fn(event)).catch(error => report(error.message)); }
                catch (error) { report(error.message); }
            };
            return b;
        }
        function field(target,label,input,fn) {
            const wrapper = make('label', '', 'fd-field');
            input.setAttribute('aria-label',label);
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
                if (layers().length>=limit) throw Error('This artwork has reached 50 layers.');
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
                if(data?.format!=='ns-free-design'||![1,2].includes(data.version)) throw Error('Choose an N&S Free Design project.');
                const loaded=normalize(data.design);
                if(project.pages.some(page=>page.layers.length)&&!window.confirm('Replace the current artwork? Save the project first if you want to keep a separate copy.')) return;
                clearDrawing(false);epoch++;
                commit(loaded,[],0);
                report('Artwork opened.');
            } catch(error) {report(error instanceof SyntaxError?'This file is not a valid artwork project.':error.message);}
        };
        const selectTool=button('Select',()=>useTool('select'),'select');
        selectTool.setAttribute('aria-keyshortcuts','V');
        const panTool=button('Hand',()=>useTool('hand'),'hand');
        panTool.setAttribute('aria-keyshortcuts','H');
        const lassoTool=button('Lasso',()=>useTool('lasso'),'lasso');
        lassoTool.setAttribute('aria-keyshortcuts','L');
        const penTool=button('Pen',()=>useTool('pen'),'pen');
        penTool.setAttribute('aria-keyshortcuts','P');
        rail.append(selectTool,lassoTool,penTool,panTool,button('+ Text',()=>{useTool('select');add('text');},'text'),
            button('+ Image',()=>{useTool('select');pick.click();},'image'),
            button('+ Rectangle',()=>{useTool('select');add('rectangle');},'rectangle'),
            button('+ Ellipse',()=>{useTool('select');add('ellipse');},'ellipse'),
            button('+ Line',()=>{useTool('select');add('line');},'line'));
        const toolContext=make('div','','fd-contextual');
        const toolHint=make('span','','fd-tool-hint');
        const lassoActions=make('div','','fd-rotate-actions');
        const lassoMode=field(lassoActions,'Lasso mode',select([
            ['layers','Select layers'],['image','Cut image area']
        ],'layers'),()=>clearDrawing());
        const cutButton=button('Cut to new layer',cutLassoImage);
        lassoActions.append(cutButton);
        const penActions=make('div','','fd-buttons');
        const finishPen=button('Finish path',()=>completePath(false));
        const closePen=button('Close path',()=>completePath(true));
        penActions.append(finishPen,closePen,button('Cancel path',clearDrawing));
        const rotateActions=make('div','','fd-rotate-actions');
        rotateActions.setAttribute('role','group');
        rotateActions.setAttribute('aria-label','Layer rotation');
        const angleField=field(rotateActions,'Rotate (°)',input('number',0,-360,360),angle=>rotateSelected(Number(angle)));
        rotateActions.append(button('−15°',()=>rotateSelected(activeLayer().angle-15),'rotate-left'),
            button('+15°',()=>rotateSelected(activeLayer().angle+15),'rotate-right'));
        toolContext.append(lassoActions,toolHint,penActions,rotateActions);
        toolbar.append(toolContext);
        function updateToolOptions() {
            const current=activeLayer();
            const artworkTool=tool==='lasso'||tool==='pen';
            toolHint.textContent=tool==='lasso'?(lassoMode.value==='image'
                ?(lassoImage()?'Draw around the part of the image to cut.':'Select one visible, unlocked image layer in Layers.')
                :'Draw around layer centers to select them. Hold Shift to add to the selection.'):
                tool==='pen'?'Click for corners, drag for curves, then finish or close the path.':'';
            toolHint.hidden=!artworkTool;
            lassoActions.hidden=tool!=='lasso';
            cutButton.hidden=lassoMode.value!=='image';
            cutButton.disabled=processing||!cutRegion||cutRegion.layer!==lassoImage();
            penActions.hidden=tool!=='pen';
            finishPen.disabled=penNodes.length<2;
            closePen.disabled=penNodes.length<3;
            rotateActions.hidden=tool!=='select'||selection.length!==1||!current||current.locked;
            angleField.value=current?Math.round(current.angle*10)/10:0;
            toolContext.hidden=!artworkTool&&rotateActions.hidden;
        }
        function useTool(mode) {
            if(mode!==tool) clearDrawing();
            tool=mode;
            selectTool.setAttribute('aria-pressed',String(mode==='select'));
            panTool.setAttribute('aria-pressed',String(mode==='hand'));
            lassoTool.setAttribute('aria-pressed',String(mode==='lasso'));
            penTool.setAttribute('aria-pressed',String(mode==='pen'));
            stage.classList.toggle('fd-hand',mode==='hand'||space);
            stage.classList.toggle('fd-drawing',mode==='lasso'||mode==='pen');
            updateToolOptions();
        }
        function togglePanel(label,element,icon,cls) {
            const control=button(label,()=>{
                const hidden=layout.classList.toggle(cls);
                element.hidden=hidden;
                control.setAttribute('aria-expanded',String(!hidden));
            },icon);
            control.setAttribute('aria-controls',element.id);
            control.setAttribute('aria-expanded','true');
            return control;
        }
        const undoButton=button('Undo',()=>step(undo,redo),'undo'),redoButton=button('Redo',()=>step(redo,undo),'redo');
        const printButton=button('Print',printArtwork,'print');
        const easyButton=button('Easy mode',()=>{
            easyMode=!easyMode;
            easyButton.setAttribute('aria-pressed',String(easyMode));
            viewPanel.open=!easyMode;
            try {localStorage.setItem(easyPreference,easyMode?'on':'off');} catch {}
            render();
        });
        easyButton.setAttribute('aria-pressed',String(easyMode));
        actions.append(button('All tools',back,'templates'),button('New',()=>newProject(presetPicker.value),'add'),
            button('Open project',()=>open.click(),'folder'),button('Save project',saveProject,'save'),undoButton,redoButton,
            printButton,easyButton,togglePanel('Tools',rail,'tools','fd-tools-hidden'),
            togglePanel('Properties',sidebar,'properties','fd-panels-hidden'),pick,open);
        const auto=input('checkbox',autoSelect);
        const grid=input('checkbox',gridVisible), snapControl=input('checkbox',snap);
        const viewFields=make('div','','fd-view-fields');
        const viewPanel=make('details','','fd-view-options');
        viewPanel.open=!easyMode;
        viewPanel.append(make('summary','View options'),viewFields);
        field(viewFields,'Auto-select layer',auto,checked=>{
            autoSelect=checked;
            try {localStorage.setItem(preferenceKey,checked?'on':'off');} catch {}
        });
        field(viewFields,'Show grid',grid,checked=>{gridVisible=checked;drawPreview();});
        field(viewFields,'Snap to grid',snapControl,checked=>{snap=checked;});
        options.append(button('Canvas size',()=>canvasDialog(false),'canvas'),viewPanel);
        const prev=button('‹',()=>selectPage(pageIndex-1)), next=button('›',()=>selectPage(pageIndex+1));
        prev.setAttribute('aria-label','Previous page');
        next.setAttribute('aria-label','Next page');
        const count=make('span');
        count.setAttribute('aria-live','polite');
        const addPage=button('+ Page',()=>{
            if(project.pages.length>=maxPages)return;
            commit({...project,pages:[...project.pages,{layers:[]}]},[],project.pages.length);
            stage.scrollTo(0,0);
        },'add');
        const copyPage=button('Duplicate page',()=>{
            if(project.pages.length>=maxPages)return;
            const pages=[...project.pages];
            pages.splice(pageIndex+1,0,{layers:layers().map(layer=>({...layer,id:newId()}))});
            commit({...project,pages},[],pageIndex+1);
            stage.scrollTo(0,0);
        },'duplicate');
        const deletePage=button('Remove page',()=>{
            if(project.pages.length<2)return;
            if(layers().length&&!window.confirm('Remove this page and its layers?'))return;
            const pages=project.pages.filter((_,i)=>i!==pageIndex);
            commit({...project,pages},[],Math.min(pageIndex,pages.length-1));
            stage.scrollTo(0,0);
        });
        const zoomRange=input('range',100,5,300);
        zoomRange.setAttribute('aria-label','Artwork zoom');
        zoomRange.oninput=()=>setZoom(Number(zoomRange.value)/100);
        const zoomText=make('output','100%');
        const zoomOut=button('−',()=>setZoom(zoom-.1)),zoomIn=button('+',()=>setZoom(zoom+.1));
        zoomOut.setAttribute('aria-label','Zoom out');
        zoomIn.setAttribute('aria-label','Zoom in');
        pageBar.append(prev,count,next,addPage,copyPage,deletePage,zoomOut,zoomRange,zoomIn,zoomText,
            button('100%',()=>setZoom(1)),button('Fit page',()=>{autoFit=true;fit();stage.scrollTo(0,0);}),
            button('Save PNG',()=>exportArt(false),'image'),button('Save PDF',()=>exportArt(true),'pdf'));
        nsDesignOutput.wheel(stage,()=>wrap,factor=>{if(!gesture)setZoom(zoom*factor);});
        const presetPicker=select([...Object.entries(presets).map(([id,[name]])=>[id,name]),['custom','Custom size…']],preset);
        const format=make('div','','fd-format');
        field(format,'New canvas preset',presetPicker,()=>{});
        const docSettings=make('div');
        material.append(format,docSettings);
        const multiButton=button('Multi-select',()=>{
            multiSelect=!multiSelect;
            multiButton.setAttribute('aria-pressed',String(multiSelect));
        });
        multiButton.setAttribute('aria-pressed','false');
        const layerActions=make('div','','fd-buttons');
        layerActions.append(multiButton,button('Clear selection',()=>{selection=[];render();}));
        layersPanel.insertBefore(layerActions,stack);

        function scheduleSave() {
            clearTimeout(saveTimer);
            const snapshot=project;
            saveTimer=setTimeout(()=>draft(key,snapshot).catch(()=>report('Automatic recovery is unavailable. Use Save project to keep your work.')),250);
        }
        function updated() { render(); scheduleSave(); }
        function selectPage(index) {
            if(index<0||index>=project.pages.length||gesture)return;
            clearDrawing(false);
            pageIndex=index;selection=[];render();stage.scrollTo(0,0);
        }
        function commit(next, ids=selection, index=pageIndex) {
            if(index!==pageIndex||next.pages.length!==project.pages.length) clearDrawing(false);
            undo.push(snapshot());
            if(undo.length>35) undo.shift();
            redo.length=0;
            project=next;selection=ids;pageIndex=index;
            updated();
        }
        function step(from,to) {
            if(!from.length||gesture) return;
            clearDrawing(false);
            to.push(snapshot());
            ({project,selection,pageIndex}=from.pop());
            updated();
        }
        function stateFor(id) { return layers().find(layer=>layer.id===id); }
        const selectedLayers=()=>layers().filter(layer=>selection.includes(layer.id));
        const movableLayers=()=>selectedLayers().filter(layer=>!layer.locked&&!layer.hidden);
        const alignableLayers=()=>selection.length===1?selectedLayers().filter(layer=>!layer.locked):movableLayers();
        const activeLayer=()=>stateFor(selection.at(-1));
        function toggleLayer(id) {
            selection=selection.includes(id)?selection.filter(item=>item!==id):[...selection,id];
        }
        function editLayers(changes) {
            if(!changes.size)return;
            commit(withLayers(layers().map(layer=>changes.has(layer.id)?{...layer,...changes.get(layer.id)}:layer)));
        }
        function patch(id,fields) { commit(withLayers(layers().map(layer=>layer.id===id?{...layer,...fields}:layer))); }
        function add(type, details={}) {
            if(layers().length>=limit) throw Error('This artwork has reached 50 layers.');
            const w=details.w||project.width*.46,h=details.h||Math.max(12,project.height*(type==='text'?.22:type==='line'?.015:.35));
            const layer={id:newId(),type,name:{image:'Image',text:'Text',ellipse:'Ellipse',rectangle:'Rectangle',line:'Line',path:'Pen path'}[type],
                x:(project.width-w)/2,y:(project.height-h)/2,w,h,angle:0,opacity:1,hidden:false,locked:false,
                text:'Add your text',font:'Arial',fontSize:Math.round(project.width*.055),bold:false,align:'left',color:'#244665',...details};
            commit(withLayers([...layers(),layer]),[layer.id]);
            if(type==='text') inspector.querySelector('textarea')?.focus();
        }
        function replaceProject(next) {
            if(project.pages.some(page=>page.layers.length)&&!window.confirm('Start a new artwork? Save the current project first if you want to keep a separate copy.'))return false;
            clearDrawing(false);epoch++;autoFit=true;commit(next,[],0);
            stage.scrollTo(0,0);
            report('New artwork. Undo restores the previous project.');
            return true;
        }
        function newProject(preset) {
            if(preset==='custom')canvasDialog(true);else replaceProject(blank(preset));
        }
        function canvasDialog(create) {
            const dialog=make('dialog','','fd-canvas-dialog');
            const form=make('form');
            const title=create?'New custom canvas':'Resize canvas';
            dialog.setAttribute('aria-label',title);
            form.append(make('h2',title));
            const unit=select([['mm','Millimeters'],['cm','Centimeters'],['in','Inches'],['px','Pixels']],'mm');
            const width=input('number',project.mmWidth),height=input('number',project.mmHeight);
            for(const control of [width,height]) {control.required=true;control.step='any';control.min='.01';}
            let previous='mm';
            field(form,'Unit',unit,chosen=>{
                for(const control of [width,height]) {
                    const current=Number(control.value);
                    if(current>0)control.value=Number((current*units[previous]/units[chosen]).toFixed(chosen==='px'?0:3));
                }
                previous=chosen;
            });
            field(form,'Canvas width',width,()=>{});
            field(form,'Canvas height',height,()=>{});
            const treatment=select([['keep','Keep layer positions'],['center','Center existing artwork'],['scale','Scale artwork to fit']],'keep');
            if(!create)field(form,'Existing artwork',treatment,()=>{});
            form.append(make('small','Dimensions apply to every page. Custom sizes use 300 pixels per inch.'));
            const error=make('p','','fd-form-error');error.setAttribute('role','alert');
            const controls=make('div','','fd-buttons');
            const confirm=make('button',create?'Create canvas':'Apply size');
            confirm.type='submit';confirm.className='p';
            controls.append(button('Cancel',()=>dialog.close()),confirm);
            form.append(error,controls);
            dialog.append(form);
            form.onsubmit=event=>{
                event.preventDefault();
                const mmWidth=Number(width.value)*units[unit.value],mmHeight=Number(height.value)*units[unit.value];
                const w=Math.round(mmWidth*dpi/25.4),h=Math.round(mmHeight*dpi/25.4);
                if(!validCanvas(w,h)) {
                    error.textContent='Use 64 to 6,000 pixels per side, with at most 24 million pixels total.';
                    return;
                }
                const size={width:w,height:h,mmWidth,mmHeight};
                if(create) {if(replaceProject({...blank(preset),...size}))dialog.close();return;}
                resizeCanvas(size,treatment.value);dialog.close();
            };
            dialog.addEventListener('close',()=>dialog.remove(),{once:true});
            document.body.append(dialog);
            dialog.showModal();
            width.select();
        }
        function resizeCanvas(size, treatment) {
            const scale=treatment==='scale'?Math.min(size.width/project.width,size.height/project.height):1;
            const dx=treatment==='keep'?0:(size.width-project.width*scale)/2;
            const dy=treatment==='keep'?0:(size.height-project.height*scale)/2;
            const pages=treatment==='keep'?project.pages:project.pages.map(page=>({layers:page.layers.map(layer=>({
                ...layer,x:value(layer.x*scale+dx,-24000,24000),y:value(layer.y*scale+dy,-24000,24000),
                w:value(layer.w*scale,12,24000),h:value(layer.h*scale,12,24000),
                ...(layer.type==='text'?{fontSize:value(layer.fontSize*scale,8,1000)}:{}),
                ...(shapeLayer(layer)?{cornerRadius:value((layer.cornerRadius||0)*scale,0,12000)}:{}),
                ...(layer.type!=='line'?{strokeWidth:value((layer.strokeWidth||0)*scale,0,1000)}:{}),
                ...(layer.shadow?{shadowBlur:value((layer.shadowBlur??14)*scale,0,200),
                    shadowX:value((layer.shadowX??8)*scale,-200,200),shadowY:value((layer.shadowY??12)*scale,-200,200)}:{})
            }))}));
            clearDrawing(false);epoch++;autoFit=true;
            commit({...project,...size,pages});
            stage.scrollTo(0,0);
            report('Canvas resized on all pages.');
        }
        function layerBounds(layer) {
            const a=radians(layer.angle);
            const halfWidth=(Math.abs(Math.cos(a)*layer.w)+Math.abs(Math.sin(a)*layer.h))/2;
            const halfHeight=(Math.abs(Math.sin(a)*layer.w)+Math.abs(Math.cos(a)*layer.h))/2;
            const center=layer.x+layer.w/2,middle=layer.y+layer.h/2;
            return {left:center-halfWidth,right:center+halfWidth,top:middle-halfHeight,bottom:middle+halfHeight,center,middle};
        }
        function selectionBounds(boxes) {
            const left=Math.min(...boxes.map(box=>box.left)),right=Math.max(...boxes.map(box=>box.right));
            const top=Math.min(...boxes.map(box=>box.top)),bottom=Math.max(...boxes.map(box=>box.bottom));
            return {left,right,top,bottom,center:(left+right)/2,middle:(top+bottom)/2};
        }
        function alignSelection(edge,toCanvas) {
            const items=alignableLayers(),boxes=items.map(layerBounds);
            if(!items.length)return;
            const target=toCanvas
                ?{left:0,right:project.width,top:0,bottom:project.height,center:project.width/2,middle:project.height/2}
                :selectionBounds(boxes);
            const axis=['left','center','right'].includes(edge)?'x':'y';
            editLayers(new Map(items.map((layer,index)=>[
                layer.id,{[axis]:value(layer[axis]+target[edge]-boxes[index][edge],-24000,24000)}
            ])));
        }
        function distributeSelection(axis) {
            const start=axis==='x'?'left':'top',end=axis==='x'?'right':'bottom';
            const items=movableLayers().map(layer=>({layer,box:layerBounds(layer)}))
                .sort((a,b)=>a.box[start]-b.box[start]);
            if(items.length<3)return;
            const bounds=selectionBounds(items.map(item=>item.box));
            const extent=item=>item.box[end]-item.box[start];
            const gap=(bounds[end]-bounds[start]-items.reduce((sum,item)=>sum+extent(item),0))/(items.length-1);
            let position=bounds[start];
            editLayers(new Map(items.map(item=>{
                const next=value(item.layer[axis]+position-item.box[start],-24000,24000);
                position+=extent(item)+gap;
                return [item.layer.id,{[axis]:next}];
            })));
        }
        function moveLayers(items,dx,dy) {
            if(!items.length)return new Map();
            const xs=items.map(layer=>layer.x),ys=items.map(layer=>layer.y);
            dx=value(dx,-24000-Math.min(...xs),24000-Math.max(...xs));
            dy=value(dy,-24000-Math.min(...ys),24000-Math.max(...ys));
            return new Map(items.map(layer=>[layer.id,{x:layer.x+dx,y:layer.y+dy}]));
        }
        function layerOrder(id, delta) {
            const ordered=[...layers()];
            const n=ordered.findIndex(layer=>layer.id===id),target=n+delta;
            if(target<0||target>=ordered.length)return;
            [ordered[n],ordered[target]]=[ordered[target],ordered[n]];
            commit(withLayers(ordered));
        }
        function duplicateSelection() {
            const editable=selectedLayers().filter(layer=>!layer.locked);
            if(!editable.length)return;
            if(layers().length+editable.length>limit) throw Error('This page supports up to 50 layers.');
            const copies=editable.map(layer=>({...layer,id:newId(),name:(layer.name+' copy').slice(0,100),
                x:value(layer.x+24,-24000,24000),y:value(layer.y+24,-24000,24000)}));
            commit(withLayers([...layers(),...copies]),copies.map(layer=>layer.id));
        }
        function removeSelection() {
            const ids=new Set(selectedLayers().filter(layer=>!layer.locked).map(layer=>layer.id));
            if(!ids.size)return;
            commit(withLayers(layers().filter(item=>!ids.has(item.id))),selection.filter(id=>!ids.has(id)));
        }
        function rotateSelected(angle) {
            const layer=activeLayer();
            if(selection.length===1&&layer&&!layer.locked&&Number.isFinite(angle))
                patch(layer.id,{angle:((angle%360)+360)%360});
        }
        function clearDrawing(redraw=true) {
            lasso=null;cutRegion=null;penPointer=null;penNodes=[];penHover=null;
            if(redraw!==false){updateToolOptions();drawPreview();}
        }
        function completePath(closed) {
            if(penNodes.length<(closed?3:2)||penPointer)return;
            if(layers().length>=limit) throw Error('This page supports up to 50 layers.');
            const xs=penNodes.flatMap(node=>[node.x-node.dx,node.x+node.dx]);
            const ys=penNodes.flatMap(node=>[node.y-node.dy,node.y+node.dy]);
            const x=Math.min(...xs),y=Math.min(...ys);
            const w=Math.max(12,Math.max(...xs)-x),h=Math.max(12,Math.max(...ys)-y);
            const nodes=penNodes.map(node=>({x:(node.x-x)/w,y:(node.y-y)/h,dx:node.dx/w,dy:node.dy/h}));
            clearDrawing(false);useTool('select');
            add('path',{nodes,closed,x,y,w,h,strokeWidth:closed?0:Math.max(3,Math.round(project.width*.004))});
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
        function paintImage(ctx,layer,img) {
            const {w,h}=layer;
            if(!layer.imageFit||layer.imageFit==='stretch') {
                ctx.drawImage(img,0,0,w,h);
                return;
            }
            const scales=[w/img.naturalWidth,h/img.naturalHeight];
            const scale=layer.imageFit==='cover'?Math.max(...scales):Math.min(...scales);
            if(layer.imageFit==='cover') {
                const width=w/scale,height=h/scale;
                ctx.drawImage(img,(img.naturalWidth-width)/2,(img.naturalHeight-height)/2,width,height,0,0,w,h);
            } else {
                const width=img.naturalWidth*scale,height=img.naturalHeight*scale;
                ctx.drawImage(img,(w-width)/2,(h-height)/2,width,height);
            }
        }
        function lassoImage() {
            const layer=activeLayer();
            return selection.length===1&&layer?.type==='image'&&!layer.hidden&&!layer.locked?layer:null;
        }
        async function cutLassoImage() {
            const layer=lassoImage(),region=cutRegion;
            if(processing||!region||region.layer!==layer)return;
            if(layers().length>=limit)throw Error('This page supports up to 50 layers.');
            const original=project,index=pageIndex;
            processing=true;updateToolOptions();
            try {
                const image=await imageFor(layer.src).ready;
                const {w,h,angle}=layer;
                const remaining=make('canvas'),piece=make('canvas');
                const scale=Math.min(3200/Math.max(w,h),Math.sqrt(4000000/(w*h)),
                    Math.max(1,Math.min(image.naturalWidth/w,image.naturalHeight/h)));
                remaining.width=Math.max(1,Math.round(w*scale));
                remaining.height=Math.max(1,Math.round(h*scale));
                const sx=remaining.width/w,sy=remaining.height/h;
                const flipX=layer.flippedX?-1:1,flipY=layer.flippedY?-1:1;
                const points=region.points.map(([x,y])=>{
                    const [dx,dy]=rotate(x-layer.x-w/2,y-layer.y-h/2,-radians(angle));
                    return [(w/2+dx*flipX)*sx,(h/2+dy*flipY)*sy];
                });
                function cropBounds(axis,edge,minimum) {
                    const coordinates=points.map(point=>point[axis]);
                    const start=Math.max(0,Math.floor(Math.min(...coordinates)));
                    const end=Math.min(edge,Math.ceil(Math.max(...coordinates)));
                    if(end<=start)throw Error('Draw the lasso over part of the selected image.');
                    const size=Math.min(edge,Math.max(end-start,Math.ceil(minimum)));
                    return [value(Math.floor((start+end-size)/2),0,edge-size),size];
                }
                const [left,width]=cropBounds(0,remaining.width,12*sx);
                const [top,height]=cropBounds(1,remaining.height,12*sy);
                const base=remaining.getContext('2d');
                base.scale(sx,sy);paintImage(base,layer,image);base.resetTransform();
                piece.width=width;piece.height=height;
                const cut=piece.getContext('2d',{willReadFrequently:true});
                cut.translate(-left,-top);
                traceLasso(cut,points);cut.clip('evenodd');cut.drawImage(remaining,0,0);
                const pixels=cut.getImageData(0,0,width,height).data;
                if(!pixels.some((channel,i)=>i%4===3&&channel))
                    throw Error('The selection contains no visible image pixels.');
                base.globalCompositeOperation='destination-out';
                traceLasso(base,points);base.fill('evenodd');
                const [remainingSrc,pieceSrc]=await Promise.all([remaining,piece].map(async canvas=>
                    fileData(await blobOf(canvas,'image/png'))));
                if(project!==original||pageIndex!==index||cutRegion!==region||lassoImage()!==layer)
                    return report('The selection changed. Draw it again to cut it out.');
                const [dx,dy]=rotate(((left+width/2)/sx-w/2)*flipX,((top+height/2)/sy-h/2)*flipY,radians(angle));
                const cutWidth=Math.max(12,width/sx),cutHeight=Math.max(12,height/sy);
                const extracted={...layer,id:newId(),name:(layer.name.slice(0,93)+' cutout').slice(0,100),
                    src:pieceSrc,imageFit:'stretch',shadow:false,strokeWidth:0,w:cutWidth,h:cutHeight,
                    x:layer.x+(w-cutWidth)/2+dx,y:layer.y+(h-cutHeight)/2+dy};
                const next=layers().flatMap(item=>item.id===layer.id
                    ?[{...layer,src:remainingSrc,imageFit:'stretch'},extracted]:[item]);
                useTool('select');
                commit(withLayers(next),[extracted.id]);
                report('Image cutout added as a new layer.');
            } finally {
                processing=false;updateToolOptions();
            }
        }
        function applyStroke(ctx,layer,width=layer.strokeWidth) {
            ctx.strokeStyle=layer.strokeColor||'#192744';
            ctx.lineWidth=width;
            ctx.lineJoin='round';
            ctx.lineCap='round';
        }
        function paintShape(ctx,layer) {
            const {w,h}=layer;
            if(layer.gradient) {
                const a=radians(layer.gradientAngle||0),x=Math.cos(a),y=Math.sin(a);
                const length=(Math.abs(w*x)+Math.abs(h*y))/2;
                const fill=ctx.createLinearGradient(w/2-x*length,h/2-y*length,w/2+x*length,h/2+y*length);
                fill.addColorStop(0,layer.color);
                fill.addColorStop(1,layer.gradientColor||'#8b7be8');
                ctx.fillStyle=fill;
            }
            ctx.beginPath();
            const open=layer.type==='path'&&!layer.closed;
            if(layer.type==='path')tracePath(ctx,layer.nodes.map(node=>({
                x:node.x*w,y:node.y*h,dx:node.dx*w,dy:node.dy*h
            })),layer.closed);
            else if(layer.type==='ellipse') ctx.ellipse(w/2,h/2,w/2,h/2,0,0,Math.PI*2);
            else ctx.roundRect(0,0,w,h,Math.min(layer.cornerRadius||0,w/2,h/2));
            if(!open)ctx.fill();
            if(layer.strokeWidth>0) {
                if(!open) {
                    ctx.clip();
                    ctx.shadowColor='transparent';
                }
                applyStroke(ctx,layer,layer.strokeWidth*(open?1:2));
                ctx.stroke();
            }
        }
        function paint(target, design, items, white=false) {
            const {width,height}=design;
            if(target.width!==width)target.width=width;
            if(target.height!==height)target.height=height;
            const ctx=target.getContext('2d');
            ctx.clearRect(0,0,width,height);
            if(white||!design.transparent) {
                ctx.fillStyle=design.transparent?'#fff':design.color;
                ctx.fillRect(0,0,width,height);
            }
            for(const layer of items) {
                if(layer.hidden) continue;
                ctx.save();
                ctx.translate(layer.x+layer.w/2,layer.y+layer.h/2);
                ctx.rotate(radians(layer.angle));
                if(layer.type==='image')ctx.scale(layer.flippedX?-1:1,layer.flippedY?-1:1);
                ctx.translate(-layer.w/2,-layer.h/2);
                ctx.globalAlpha=layer.opacity;
                ctx.fillStyle=layer.color;
                if(layer.shadow) {
                    const alpha=Math.round((layer.shadowOpacity??.35)*255).toString(16).padStart(2,'0');
                    ctx.shadowColor=(layer.shadowColor||'#000000')+alpha;
                    ctx.shadowBlur=layer.shadowBlur??14;
                    ctx.shadowOffsetX=layer.shadowX??8;
                    ctx.shadowOffsetY=layer.shadowY??12;
                }
                if(layer.type==='image') {
                    const {img}=imageFor(layer.src);
                    if(img.complete&&img.naturalWidth)paintImage(ctx,layer,img);
                    if(layer.strokeWidth>0) {
                        const width=Math.min(layer.strokeWidth,layer.w/2,layer.h/2);
                        ctx.shadowColor='transparent';
                        applyStroke(ctx,layer,width);
                        ctx.strokeRect(width/2,width/2,layer.w-width,layer.h-width);
                    }
                } else if(layer.type==='text') {
                    ctx.beginPath();ctx.rect(0,0,layer.w,layer.h);ctx.clip();
                    ctx.font=(layer.italic?'italic ':'')+(layer.bold?'bold ':'')+layer.fontSize+'px '+fontStack(layer.font);
                    ctx.textAlign=layer.align;ctx.textBaseline='top';
                    const x=layer.align==='center'?layer.w/2:layer.align==='right'?layer.w:0;
                    const spacing=layer.fontSize*(layer.lineSpacing??1.22);
                    textLines(ctx,layer.text,layer.w).forEach((line,index)=>{
                        const y=index*spacing;
                        if(y>=layer.h)return;
                        if(layer.strokeWidth>0) {
                            applyStroke(ctx,layer);
                            ctx.strokeText(line,x,y);
                        }
                        ctx.fillText(line,x,y);
                        if(layer.underline&&line) {
                            const width=ctx.measureText(line).width;
                            const offset=layer.align==='center'?width/2:layer.align==='right'?width:0;
                            ctx.fillRect(x-offset,y+layer.fontSize*1.02,width,Math.max(1,layer.fontSize*.055));
                        }
                    });
                } else if(shapeLayer(layer)) paintShape(ctx,layer);
                else ctx.fillRect(0,0,layer.w,layer.h);
                ctx.restore();
            }
            return ctx;
        }
        function drawPreview() {
            const ctx=paint(sheet,project,layers());
            if(gridVisible&&gridStep*zoom>=6) {
                ctx.save();ctx.strokeStyle='#5974a65c';ctx.lineWidth=Math.min(2,1/zoom);ctx.beginPath();
                for(let x=gridStep;x<project.width;x+=gridStep){ctx.moveTo(x,0);ctx.lineTo(x,project.height);}
                for(let y=gridStep;y<project.height;y+=gridStep){ctx.moveTo(0,y);ctx.lineTo(project.width,y);}
                ctx.stroke();ctx.restore();
            }
            const scale=project.width/Math.max(1,sheet.getBoundingClientRect().width);
            for(const layer of selectedLayers()) {
                if(layer.hidden) continue;
                ctx.save();
                ctx.translate(layer.x+layer.w/2,layer.y+layer.h/2);ctx.rotate(radians(layer.angle));
                ctx.lineWidth=2*scale;ctx.strokeStyle=layer.locked?'#db8a18':'#6755df';
                ctx.strokeRect(-layer.w/2,-layer.h/2,layer.w,layer.h);
                if(tool==='select'&&!layer.locked&&selection.length===1) {
                    ctx.fillStyle='#fff';
                    ctx.fillRect(layer.w/2-5*scale,layer.h/2-5*scale,10*scale,10*scale);
                    ctx.strokeRect(layer.w/2-5*scale,layer.h/2-5*scale,10*scale,10*scale);
                    ctx.beginPath();ctx.moveTo(0,-layer.h/2);ctx.lineTo(0,-layer.h/2-22*scale);ctx.stroke();
                    ctx.beginPath();ctx.arc(0,-layer.h/2-22*scale,5*scale,0,2*Math.PI);ctx.fill();ctx.stroke();
                }
                ctx.restore();
            }
            const outline=lasso?.points||(cutRegion?.layer===lassoImage()?cutRegion?.points:null);
            if(outline||penNodes.length) {
                ctx.save();
                ctx.strokeStyle='#6755df';ctx.fillStyle='#6755df26';ctx.lineWidth=1.5*scale;
                ctx.beginPath();
                if(outline) {
                    traceLasso(ctx,outline);ctx.fill('evenodd');ctx.setLineDash([4*scale,3*scale]);ctx.stroke();
                } else {
                    const nodes=penHover&&!penPointer?[...penNodes,penHover]:penNodes;
                    tracePath(ctx,nodes,false);ctx.stroke();
                    for(const node of penNodes) {
                        ctx.fillStyle='#fff';
                        ctx.beginPath();ctx.arc(node.x,node.y,4*scale,0,2*Math.PI);ctx.fill();ctx.stroke();
                    }
                    if(penPointer) {
                        const {x,y,dx,dy}=penNodes.at(-1);
                        ctx.beginPath();ctx.moveTo(x-dx,y-dy);ctx.lineTo(x+dx,y+dy);ctx.stroke();
                    }
                }
                ctx.restore();
            }
        }
        function setZoom(scale) {autoFit=false;zoom=scale;fit();}
        function fit() {
            const width=stage.clientWidth,height=stage.clientHeight;
            if(autoFit&&width&&height)zoom=Math.min(1,(width-56)/project.width,(height-56)/project.height);
            zoom=value(zoom,.05,3,1);
            zoomRange.value=Math.round(zoom*100);
            zoomText.textContent=Math.round(zoom*100)+'%';
            wrap.style.width=project.width*zoom+'px';
            wrap.style.aspectRatio=project.width+' / '+project.height;
            drawPreview();
        }
        function cleanImageCache() {
            const used=new Set([project,...undo.map(s=>s.project),...redo.map(s=>s.project)]
                .flatMap(design=>design.pages.flatMap(page=>page.layers.filter(layer=>layer.type==='image').map(layer=>layer.src))));
            for(const src of images.keys()) if(!used.has(src)) images.delete(src);
        }
        function alignmentControls(multiple=false) {
            const panel=disclosure(multiple?'Align and distribute':'Align to canvas');
            panel.open=multiple;
            const wrap=make('div');
            const target=select([['selection','Selected layers'],['canvas','Canvas']],alignTarget);
            if(multiple) field(wrap,'Align to',target,next=>{alignTarget=next;});
            const buttons=make('div','','fd-buttons');
            const count=alignableLayers().length;
            for(const [label,edge,icon] of [['Left','left','left'],['Center horizontally','center','center'],
                ['Right','right','right'],['Top','top','up'],['Center vertically','middle','vertical'],['Bottom','bottom','down']]) {
                const action=button(label,()=>alignSelection(edge,!multiple||target.value==='canvas'),icon);
                action.disabled=!count;
                buttons.append(action);
            }
            if(multiple) {
                for(const [label,axis] of [['Space horizontally','x'],['Space vertically','y']]) {
                    const action=button(label,()=>distributeSelection(axis));
                    action.disabled=count<3;
                    buttons.append(action);
                }
            }
            wrap.append(buttons);
            panel.append(wrap);
            return panel;
        }
        function render() {
            fit();cleanImageCache();
            updateToolOptions();
            undoButton.disabled=!undo.length;redoButton.disabled=!redo.length;
            empty.hidden=layers().length>0;
            count.textContent=(pageIndex+1)+' / '+project.pages.length;
            prev.disabled=pageIndex===0;next.disabled=pageIndex+1>=project.pages.length;
            addPage.disabled=copyPage.disabled=project.pages.length>=maxPages;deletePage.disabled=project.pages.length<2;
            const current=activeLayer();
            docSettings.replaceChildren();
            field(docSettings,'Project name',input('text',project.title),title=>commit({...project,title:title.trim().slice(0,100)||'Untitled Artwork'}));
            field(docSettings,'Page color',input('color',project.color),color=>commit({...project,color,transparent:false}));
            field(docSettings,'Transparent background',input('checkbox',project.transparent),transparent=>commit({...project,transparent}));
            docSettings.append(make('small',project.width+' × '+project.height+' px · '+project.mmWidth+' × '+project.mmHeight+' mm'));
            const layerScroll=stack.scrollTop;
            stack.replaceChildren();
            for(const layer of layers().slice().reverse()) {
                const row=make('div','','fd-layer');
                row.classList.toggle('selected',selection.includes(layer.id));
                const choose=button(layer.name,event=>{
                    if(multiSelect||event.shiftKey||event.ctrlKey||event.metaKey)toggleLayer(layer.id);
                    else selection=[layer.id];
                    render();
                    stack.querySelector('[data-layer-id="'+layer.id+'"]')?.focus({preventScroll:true});
                });
                choose.className='fd-layer-name';
                choose.dataset.layerId=layer.id;
                choose.setAttribute('aria-pressed',String(selection.includes(layer.id)));
                const visibility=button(layer.hidden?'Show':'Hide',()=>patch(layer.id,{hidden:!layer.hidden}),layer.hidden?'hidden':'visible');
                const lock=button(layer.locked?'Unlock':'Lock',()=>patch(layer.id,{locked:!layer.locked}),layer.locked?'locked':'unlock');
                visibility.setAttribute('aria-label',(layer.hidden?'Show ':'Hide ')+layer.name);
                lock.setAttribute('aria-label',(layer.locked?'Unlock ':'Lock ')+layer.name);
                row.append(choose,visibility,lock);
                stack.append(row);
            }
            stack.scrollTop=layerScroll;
            inspector.replaceChildren();
            if(!current) {inspector.append(make('p','Select a layer to edit its properties.'));return;}
            if(selection.length>1) {
                const editable=selectedLayers().filter(layer=>!layer.locked).length;
                inspector.append(make('p',selection.length+' layers selected'));
                const controls=make('div','','fd-buttons');
                const copy=button('Duplicate selected',duplicateSelection,'duplicate');
                const remove=button('Delete selected',removeSelection,'clear');
                copy.disabled=!editable||layers().length+editable>limit;
                remove.disabled=!editable;
                controls.append(copy,remove);
                inspector.append(alignmentControls(true),controls);
                return;
            }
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
                        undo.push(snapshot());if(undo.length>35)undo.shift();
                        redo.length=0;started=true;
                    }
                    project=withLayers(layers().map(layer=>layer.id===current.id?{...layer,text:text.value}:layer));
                    drawPreview();undoButton.disabled=false;redoButton.disabled=true;scheduleSave();
                };
                const available=new Map([['Arial','Arial'],['Georgia','Georgia'],['Nirmala UI','Nirmala UI'],
                    ['Noto Sans Sinhala','Noto Sans Sinhala'],['Noto Sans Tamil','Noto Sans Tamil'],...fontChoices()]);
                if(!available.has(current.font))available.set(current.font,current.font);
                field(inspector,'Font',select([...available],current.font),font=>edit({font}));
                field(inspector,'Text size (px)',input('number',current.fontSize,8,1000),fontSize=>edit({fontSize:value(fontSize,8,1000,current.fontSize)}));
                field(inspector,'Bold',input('checkbox',current.bold),bold=>edit({bold}));
                field(inspector,'Italic',input('checkbox',current.italic),italic=>edit({italic}));
                field(inspector,'Underline',input('checkbox',current.underline),underline=>edit({underline}));
                const spacing=input('number',Math.round((current.lineSpacing??1.22)*100),80,300);
                field(inspector,'Line spacing (%)',spacing,next=>edit({lineSpacing:value(next,80,300,122)/100}));
                field(inspector,'Alignment',select([['left','Left'],['center','Center'],['right','Right']],current.align),align=>edit({align}));
            }
            if(shapeLayer(current)) {
                const appearance=make('div');
                if(current.type!=='path'||current.closed) {
                    field(appearance,'Fill',select([['solid','Solid'],['gradient','Gradient']],current.gradient?'gradient':'solid'),
                        fill=>edit({gradient:fill==='gradient'}));
                    field(appearance,current.gradient?'Start color':'Fill color',input('color',current.color),color=>edit({color}));
                    if(current.gradient) {
                        field(appearance,'End color',input('color',current.gradientColor||'#8b7be8'),gradientColor=>edit({gradientColor}));
                        field(appearance,'Gradient angle (°)',input('number',current.gradientAngle||0,0,360),
                            angle=>edit({gradientAngle:value(angle,0,360)}));
                    }
                }
                if(current.type==='rectangle') field(appearance,'Corner radius (px)',input('number',current.cornerRadius||0,0,12000),
                    radius=>edit({cornerRadius:value(radius,0,12000)}));
                if(appearance.childElementCount)inspector.append(disclosure('Appearance',appearance));
            } else if(current.type==='image') {
                field(inspector,'Image fit',select(imageFits,current.imageFit||'stretch'),imageFit=>edit({imageFit}));
            } else field(inspector,'Color',input('color',current.color),color=>edit({color}));
            const grid=make('div','','fd-number-grid');
            for(const [label,key,min,max] of [['X','x',-24000,24000],['Y','y',-24000,24000],['Width','w',12,24000],['Height','h',12,24000],
                ['Rotate °','angle',-360,360],['Opacity %','opacity',0,100]]) {
                const unit=key==='opacity'?100:1;
                field(grid,label,input('number',Math.round(current[key]*unit),min,max),next=>edit({[key]:value(next,min,max,current[key]*unit)/unit}));
            }
            const transform=disclosure('Transform',grid);
            transform.open=!easyMode||transformExpanded;
            transform.ontoggle=()=>{if(easyMode&&transform.isConnected)transformExpanded=transform.open;};
            inspector.append(transform);
            const effects=make('div');
            if(current.type!=='line') {
                field(effects,'Stroke width (px)',input('number',current.strokeWidth||0,0,1000),
                    width=>edit({strokeWidth:value(width,0,1000)}));
                if(current.strokeWidth) field(effects,'Stroke color',input('color',current.strokeColor||'#192744'),
                    strokeColor=>edit({strokeColor}));
            }
            field(effects,'Drop shadow',input('checkbox',current.shadow),shadow=>edit({shadow}));
            if(current.shadow) {
                field(effects,'Shadow color',input('color',current.shadowColor||'#000000'),shadowColor=>edit({shadowColor}));
                for(const [label,key,defaultValue,min,max,unit] of [
                    ['Shadow opacity (%)','shadowOpacity',.35,0,100,100],['Shadow blur (px)','shadowBlur',14,0,200,1],
                    ['Shadow X (px)','shadowX',8,-200,200,1],['Shadow Y (px)','shadowY',12,-200,200,1]
                ]) field(effects,label,input('number',Math.round((current[key]??defaultValue)*unit),min,max),
                    next=>edit({[key]:value(next,min,max,defaultValue*unit)/unit}));
            }
            inspector.append(disclosure('Stroke and Shadow',effects));
            const controls=make('div','','fd-buttons');
            controls.append(button('Move up',()=>layerOrder(current.id,1),'up'),button('Move down',()=>layerOrder(current.id,-1),'down'),
                button('Duplicate',duplicateSelection,'duplicate'),button('Delete',removeSelection,'clear'));
            inspector.append(alignmentControls());
            if(current.type==='image') {
                const cut=button('AI Remove Background',()=>removeBackground(current),'ideas');
                cut.title='Processes the picture on this device. The first use downloads the model.';
                cut.disabled=processing;
                controls.append(cut,button('Flip horizontal',()=>edit({flippedX:!current.flippedX}),'horizontal'),
                    button('Flip vertical',()=>edit({flippedY:!current.flippedY}),'vertical'));
            }
            inspector.append(controls);
        }
        async function removeBackground(layer) {
            if(processing)return;
            const ticket=epoch, sourcePage=pageIndex;
            processing=true;render();
            try {
                const img=await imageFor(layer.src).ready;
                const src=await nsDesignMask.cutout(img,report);
                const current=stateFor(layer.id);
                if(epoch!==ticket||sourcePage!==pageIndex||!current||current.src!==layer.src||current.locked) return report('The image layer changed. Select it and try again.');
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
            if(event.button!==0||tool==='hand'||space)return;
            const [x,y]=point(event);
            if(tool==='lasso'||tool==='pen') {
                sheet.focus({preventScroll:true});
                const scale=project.width/sheet.getBoundingClientRect().width;
                if(tool==='lasso') {
                    const imageMode=lassoMode.value==='image',layer=imageMode?lassoImage():null;
                    if(imageMode&&(!layer||processing))return;
                    cutRegion=null;updateToolOptions();
                    lasso={id:event.pointerId,points:[[x,y]],step:2*scale,
                        additive:event.shiftKey||event.ctrlKey||event.metaKey,layer};
                } else {
                    const first=penNodes[0];
                    if(penNodes.length>=3&&Math.hypot(x-first.x,y-first.y)<=12*scale) {
                        completePath(true);return;
                    }
                    if(penNodes.length>=maxPathNodes) {report('Finish this path before adding more points.');return;}
                    penNodes.push({x,y,dx:0,dy:0});penPointer=event.pointerId;penHover=null;
                    updateToolOptions();
                }
                sheet.setPointerCapture(event.pointerId);
                drawPreview();
                return;
            }
            const layer=activeLayer();
            const [hx,hy]=layer?selectedCorner(layer):[-10000,-10000];
            const radius=16*project.width/sheet.getBoundingClientRect().width;
            const additive=event.shiftKey||event.ctrlKey||event.metaKey;
            const transformable=!additive&&selection.length===1&&layer&&!layer.hidden&&!layer.locked;
            const corner=transformable?rotate(0,-layer.h/2-radius*22/16,radians(layer.angle)):[Infinity,Infinity];
            const turning=transformable&&Math.hypot(x-layer.x-layer.w/2-corner[0],y-layer.y-layer.h/2-corner[1])<=radius*.65;
            const resize=transformable&&!turning&&Math.hypot(x-hx,y-hy)<=radius;
            const contains=item=>{
                if(!item||item.hidden)return false;
                const [dx,dy]=rotate(x-item.x-item.w/2,y-item.y-item.h/2,-radians(item.angle));
                if(item.type==='ellipse')return (2*dx/item.w)**2+(2*dy/item.h)**2<=1;
                return Math.abs(dx)<=item.w/2&&Math.abs(dy)<=item.h/2;
            };
            const candidates=autoSelect||additive?layers().slice():selectedLayers();
            const hit=resize||turning?layer:candidates.reverse().find(contains);
            if(additive) {
                if(hit)toggleLayer(hit.id);
                render();sheet.focus({preventScroll:true});
                return;
            }
            if(hit&&!selection.includes(hit.id)) selection=[hit.id];
            else if(!hit&&autoSelect) selection=[];
            render();sheet.focus({preventScroll:true});
            if(!hit||hit.locked)return;
            gesture={pointer:event.pointerId,project,layer:hit,items:movableLayers(),x,y,resize,turning};
            sheet.setPointerCapture(event.pointerId);
        };
        sheet.onpointermove=event=>{
            if(lasso?.id===event.pointerId) {
                const [x,y]=point(event),[lastX,lastY]=lasso.points.at(-1);
                if(lasso.points.length<4096&&Math.hypot(x-lastX,y-lastY)>=lasso.step) {
                    lasso.points.push([x,y]);drawPreview();
                }
                return;
            }
            if(tool==='pen') {
                const [x,y]=point(event);
                if(penPointer===event.pointerId) {
                    const node=penNodes.at(-1);
                    node.dx=value(x,0,project.width)-node.x;node.dy=value(y,0,project.height)-node.y;
                } else if(penNodes.length) penHover={x,y,dx:0,dy:0};
                if(penNodes.length)drawPreview();
                return;
            }
            if(gesture?.pointer!==event.pointerId)return;
            const [x,y]=point(event), g=gesture,l=g.layer;
            let dx=x-g.x,dy=y-g.y;
            if(Math.hypot(dx,dy)<1&&!g.changed)return;
            g.changed=true;
            const snapValue=n=>snap&&!event.altKey?Math.round(n/gridStep)*gridStep:n;
            let changes;
            if(g.turning) {
                const cx=l.x+l.w/2,cy=l.y+l.h/2;
                const angle=l.angle+(Math.atan2(y-cy,x-cx)-Math.atan2(g.y-cy,g.x-cx))*180/Math.PI;
                changes=new Map([[l.id,{angle:((event.shiftKey?Math.round(angle/15)*15:angle)%360+360)%360}]]);
            } else if(g.resize) {
                const angle=radians(l.angle);
                [dx,dy]=rotate(dx,dy,-angle);
                let w=value(l.w+dx,12,24000),h=value(l.h+dy,12,24000);
                if(l.type==='image') {
                    const scale=Math.min(w/l.w,h/l.h);
                    w=Math.max(12,l.w*scale);h=Math.max(12,l.h*scale);
                }
                const [cx,cy]=rotate((w-l.w)/2,(h-l.h)/2,angle);
                changes=new Map([[l.id,{w,h,x:l.x+(l.w-w)/2+cx,y:l.y+(l.h-h)/2+cy}]]);
            } else changes=moveLayers(g.items,snapValue(l.x+dx)-l.x,snapValue(l.y+dy)-l.y);
            project=withLayers(layers(g.project).map(layer=>changes.has(layer.id)?{...layer,...changes.get(layer.id)}:layer),g.project);
            drawPreview();
        };
        function endGesture(event, cancelled) {
            if(lasso?.id===event.pointerId) {
                const {points,additive,layer}=lasso;lasso=null;
                if(!cancelled&&points.length>=3) {
                    if(layer)cutRegion={points,layer};
                    else {
                        const inside=layers().filter(layer=>!layer.hidden&&insideLasso(layer.x+layer.w/2,layer.y+layer.h/2,points));
                        selection=[...new Set([...(additive?selection:[]),...inside.map(layer=>layer.id)])];
                    }
                }
                render();
                return;
            }
            if(penPointer===event.pointerId) {
                penPointer=null;
                if(cancelled)penNodes.pop();
                updateToolOptions();drawPreview();
                return;
            }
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
        stage.addEventListener('pointerdown',event=>{
            if(event.button!==0||!(tool==='hand'||space)||gesture)return;
            pan={id:event.pointerId,x:event.clientX,y:event.clientY,left:stage.scrollLeft,top:stage.scrollTop};
            stage.setPointerCapture(event.pointerId);
            stage.classList.add('fd-panning');
        });
        stage.addEventListener('pointermove',event=>{
            if(pan?.id!==event.pointerId)return;
            stage.scrollLeft=pan.left+pan.x-event.clientX;
            stage.scrollTop=pan.top+pan.y-event.clientY;
        });
        function stopPan(event) {
            if(pan?.id!==event.pointerId)return;
            pan=null;stage.classList.remove('fd-panning');
        }
        for(const kind of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(kind,stopPan);
        document.addEventListener('keydown',event=>{
            if(!active||root.classList.contains('hide')||event.isComposing||
                !root.isConnected||event.target.closest('input,textarea,select,[contenteditable],dialog'))return;
            const k=event.key.toLowerCase();
            if((event.ctrlKey||event.metaKey)&&['z','y'].includes(k)) {
                event.preventDefault();
                if(k==='z'&&!event.shiftKey&&tool==='pen'&&penNodes.length&&!penPointer) {
                    penNodes.pop();updateToolOptions();drawPreview();
                } else if(k==='y'||event.shiftKey)step(redo,undo);else step(undo,redo);
            } else if(k==='escape'&&(penNodes.length||lasso||cutRegion)) {
                event.preventDefault();clearDrawing();
            } else if(k==='enter'&&event.target===sheet&&tool==='pen') {
                event.preventDefault();
                try {completePath(event.shiftKey);} catch(error) {report(error.message);}
            } else if(k==='delete'&&selection.length) {
                event.preventDefault();removeSelection();
            } else if(!event.altKey&&!event.ctrlKey&&!event.metaKey) {
                const directions={arrowleft:[-1,0],arrowright:[1,0],arrowup:[0,-1],arrowdown:[0,1]};
                if(directions[k]&&selection.length&&!gesture) {
                    event.preventDefault();
                    const [dx,dy]=directions[k],step=event.shiftKey?10:1;
                    editLayers(moveLayers(movableLayers(),dx*step,dy*step));
                } else if(['v','h','l','p'].includes(k))useTool({v:'select',h:'hand',l:'lasso',p:'pen'}[k]);
                else if(k===' '&&event.target===sheet){event.preventDefault();space=true;useTool(tool);}
            }
        });
        function releaseSpace() {if(space){space=false;useTool(tool);}}
        document.addEventListener('keyup',event=>{if(event.key===' ')releaseSpace();});
        window.addEventListener('blur',releaseSpace);
        new ResizeObserver(()=>{if(active&&!root.classList.contains('hide')) drawPreview();}).observe(wrap);
        new ResizeObserver(()=>{if(active&&!root.classList.contains('hide'))fit();}).observe(stage);
        document.fonts.ready.then(()=>{if(active)drawPreview();});
        function fileName() {return project.title.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim()||'Artwork';}
        function saveProject() {
            download(new Blob([JSON.stringify({format:'ns-free-design',version:2,design:project})],{type:'application/json'}),fileName()+'.nsdesign');
            report('Editable project saved.');
        }
        async function printArtwork() {
            if(document.body.classList.contains('ns-art-printing'))return;
            const design=project;
            printButton.disabled=true;
            const canvas=make('canvas');
            try {
                await waitForArtwork(design.pages);
                const pages=[];
                for(const page of design.pages) {
                    paint(canvas,design,page.layers,true);
                    pages.push(await blobOf(canvas,'image/jpeg',.96));
                }
                await nsDesignOutput.printArtwork(pages,design.mmWidth,design.mmHeight);
            } finally {printButton.disabled=false;}
        }
        async function waitForArtwork(pages) {
            await Promise.all(pages.flatMap(page=>page.layers.filter(layer=>!layer.hidden&&layer.type==='image')
                .map(layer=>imageFor(layer.src).ready)));
            if(document.fonts) await document.fonts.ready;
        }
        async function exportArt(pdf) {
            const design=project,name=fileName(),index=pageIndex;
            const pages=pdf?design.pages:[design.pages[index]];
            await waitForArtwork(pages);
            const canvas=make('canvas');
            if(!pdf) {
                paint(canvas,design, pages[0].layers);
                download(await blobOf(canvas,'image/png'),name+(design.pages.length>1?'-page-'+(index+1):'')+'.png');
                return;
            }
            const output=[];
            for(const page of pages) {
                paint(canvas,design,page.layers,true);
                const data=new Uint8Array(await (await blobOf(canvas,'image/jpeg',.95)).arrayBuffer());
                output.push({w:canvas.width,h:canvas.height,data});
            }
            download(makePdf(output,design.mmWidth,design.mmHeight),name+'.pdf');
        }
        useTool('select');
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
