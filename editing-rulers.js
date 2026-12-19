'use strict';

(() => {
    const changeEvent = 'ns-editing-guides-changed';
    const guideStore = new Map();
    const preferenceKey = 'ns.editing-rulers.v1';
    const units = {mm:1,cm:10,in:25.4,pt:25.4/72,px:25.4/96};
    const unitNames = {mm:'Millimetres',cm:'Centimetres',in:'Inches',pt:'Points',px:'Pixels at 96 dpi'};
    const preferences = {rulers:true,guides:true,grid:false,snap:false,snapGuides:true,snapGrid:true,gridSpacing:5,unit:'mm'};
    const validSpacing = value => Number.isFinite(value) && value>=0.5 && value<=100;
    const displayMeasure = mm => String(Number((mm/units[preferences.unit]).toFixed(5)));
    const physicalMeasure = value => value*units[preferences.unit];
    const measurementFields = new WeakMap();
    try {
        const stored = JSON.parse(localStorage.getItem(preferenceKey));
        for (const key of Object.keys(preferences)) {
            if (key==='gridSpacing' ? validSpacing(stored?.[key]) : key==='unit' ? Object.hasOwn(units,stored?.unit) : typeof stored?.[key]==='boolean') preferences[key] = stored[key];
        }
    } catch { /* The editor still works when local storage is unavailable. */ }

    function guides(product) {
        if (!guideStore.has(product)) guideStore.set(product,[]);
        return guideStore.get(product);
    }
    window.snapshotEditingGuides = product => guides(product).map(guide => ({...guide}));
    window.restoreEditingGuides = (product, saved) => {
        guideStore.set(product,Array.isArray(saved) ? saved.filter(guide => guide &&
            ['x','y'].includes(guide.axis) && Number.isInteger(guide.page) && guide.page>=0 &&
            Number.isFinite(guide.mm) && guide.mm>=0).map(({axis,page,mm})=>({axis,page,mm})) : []);
        window.dispatchEvent(new Event(changeEvent));
    };
    function setPreference(key, value) {
        preferences[key] = value;
        try { localStorage.setItem(preferenceKey,JSON.stringify(preferences)); } catch {}
        window.dispatchEvent(new Event(changeEvent));
    }
    function recordGuideChange() {
        window.dispatchEvent(new Event(changeEvent));
        window.dispatchEvent(new Event('ns-edit-completed'));
    }
    function create(tag,className,value) {
        const item = document.createElement(tag);
        if (className) item.className = className;
        if (value) item.textContent = value;
        return item;
    }
    function button(label, fn) {
        const control = create('button','',label);
        control.type = 'button';
        control.onclick = fn;
        return control;
    }
    function unitPicker(compact) {
        const select = create('select');
        select.setAttribute('aria-label','Measurement units');
        for (const [unit,name] of Object.entries(unitNames)) {
            const option = create('option','',compact ? unit : `${name} (${unit})`);
            option.value = unit;
            option.title = name;
            select.append(option);
        }
        select.value = preferences.unit;
        return select;
    }
    function measurementField(name, read, write, minimum, caption) {
        const input = create('input','property-measure');
        input.type = 'number';
        input.step = 'any';
        input.inputMode = 'decimal';
        const display = mm => String(Number((mm/units[preferences.unit]).toFixed(8)));
        const captionFor = () => `${name} (${preferences.unit})`;
        const sync = () => {
            const label = captionFor();
            if (caption) caption.textContent = label;
            else input.setAttribute('aria-label',label);
            if (minimum !== undefined) input.min = display(minimum);
            const mm = read();
            const value = mm === '' || !Number.isFinite(+mm) ? '' : display(+mm);
            if (input.value !== value) input.value = value;
        };
        input.addEventListener('input', () => {
            const mm = physicalMeasure(input.valueAsNumber);
            if (Number.isFinite(mm) && input.validity.valid && input.valueAsNumber !== +display(+read())) {
                write(Math.max(minimum ?? -Infinity,Number(mm.toFixed(8))),'input');
            }
        });
        input.addEventListener('change', () => {
            if (input.value !== '' && input.validity.valid) write(+read(),'change');
            sync();
        });
        input.addEventListener('blur',sync);
        measurementFields.set(input,sync);
        sync();
        return input;
    }
    window.syncEditingMeasurements = () => {
        for (const input of document.querySelectorAll('.property-measure')) measurementFields.get(input)?.();
        for (const group of document.querySelectorAll('[data-custom-paper]')) {
            group.hidden = document.getElementById(group.dataset.customPaper).value !== 'c';
        }
        for (const cell of document.querySelectorAll('#srows [data-bulk-measure]')) {
            cell.textContent = `${cell.dataset.bulkMeasure} (${preferences.unit})`;
        }
    };
    window.bindEditingMeasurement = (source,name,caption = null) => {
        const input = measurementField(name,()=>source.value,(mm,event)=>{
            source.value = mm;
            source.dispatchEvent(new Event(event,{bubbles:true}));
        },source.min === '' ? undefined : +source.min,caption);
        source.hidden = true;
        source.after(input);
        if (caption) input.closest('label').after(source);
        source.addEventListener('input',()=>{
            if (document.activeElement !== input) measurementFields.get(input)();
        });
        source.addEventListener('ns-measurement-sync',measurementFields.get(input));
        return input;
    };
    window.bindEditingPaper = (paper, source) => {
        const group = create('div','custom-paper-dimensions');
        group.dataset.customPaper = paper.id;
        group.hidden = paper.value !== 'c';
        paper.closest('label').after(group);
        for (const [axis, name] of ['Paper width','Paper height'].entries()) {
            const label = create('label');
            const caption = create('span');
            const input = measurementField(name,()=>source.value.split(',')[axis],(mm,event)=>{
                const pair = source.value.split(',');
                pair[axis] = mm;
                source.value = pair.join(',');
                source.dispatchEvent(new Event(event,{bubbles:true}));
            },0.01,caption);
            label.append(caption,input);
            group.append(label);
        }
        paper.addEventListener('change',syncEditingMeasurements);
    };
    window.addEventListener(changeEvent,syncEditingMeasurements);
    window.addEventListener('ns-project-restored',syncEditingMeasurements);
    function svgElement(tag, attributes) {
        const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
        for (const [key,value] of Object.entries(attributes)) node.setAttribute(key,value);
        return node;
    }
    const number = value => Math.round(value*100)/100;

    window.attachEditingRulers = editor => {
        const {box,actions,kind} = editor;
        const work = box.parentElement;
        const product = () => kind==='shapeRows' ? 'shapes' : mode;
        const overlay = create('div','editing-ruler-overlay');
        overlay.setAttribute('data-x','');
        const corner = create('div','editing-ruler-corner','mm');
        const viewport = create('div','editing-guide-viewport');
        const guideSvg = svgElement('svg',{'aria-hidden':'true'});
        const gridSvg = svgElement('svg',{'aria-hidden':'true',class:'editing-grid-layer'});
        const patternId = box.id+'-editing-grid';
        const defs = svgElement('defs',{});
        const pattern = svgElement('pattern',{id:patternId,patternUnits:'userSpaceOnUse'});
        const gridPath = svgElement('path',{class:'editing-grid-lines'});
        pattern.append(gridPath);
        defs.append(pattern);
        const gridRect = svgElement('rect',{fill:`url(#${patternId})`});
        gridSvg.append(defs,gridRect);
        viewport.append(gridSvg,guideSvg);
        const rulers = {};
        for (const axis of ['x','y']) {
            const rail = create('div','editing-ruler editing-ruler-'+axis);
            const ticks = svgElement('svg',{'aria-hidden':'true'});
            rail.append(ticks);
            rulers[axis] = {rail,ticks};
            rail.addEventListener('pointerdown',event=>startDrag(event,axis));
            rail.addEventListener('pointermove',moveDrag);
            rail.addEventListener('pointerup',endDrag);
            rail.addEventListener('pointercancel',cancelDrag);
            rail.addEventListener('lostpointercapture',cancelDrag);
        }
        overlay.append(viewport,corner,rulers.x.rail,rulers.y.rail);
        work.append(overlay);
        const dialog = makeGuideDialog();
        const toggle = button('Hide rulers',()=>setPreference('rulers',!preferences.rulers));
        const manage = button('Guides',openGuideDialog);
        const gridToggle = button('Show grid',()=>setPreference('grid',!preferences.grid));
        const snapToggle = button('Snap off',()=>setPreference('snap',!preferences.snap));
        snapToggle.title = 'Adjust snap targets and grid spacing in Guides';
        toggle.dataset.toolIcon = 'ruler';
        gridToggle.dataset.toolIcon = 'grid';
        snapToggle.dataset.toolIcon = 'snap';
        manage.dataset.toolIcon = 'guides';
        const unitLabel = create('label','editor-unit-picker');
        unitLabel.dataset.toolIcon = 'ruler';
        unitLabel.title = 'Units for editing rulers, guides and the grid';
        const toolbarUnit = unitPicker(true);
        toolbarUnit.onchange = ()=>setPreference('unit',toolbarUnit.value);
        unitLabel.append(create('span','','Units'),toolbarUnit);
        actions.children[2].after(unitLabel,toggle,gridToggle,snapToggle,manage);
        let frame=0, drag=null, snapMarks=[];

        function snapAxis(axis, position, extent, bounds, transform, resize, activeGuides) {
            const {origin,mmPerUnit,mmPerPixel} = transform;
            const range = mmPerPixel*7;
            const offsets = resize ? [0] : [0,extent/2,extent];
            function closest(targetAt) {
                let best;
                for (const offset of offsets) {
                    const mm = origin+(position+offset)*mmPerUnit;
                    for (const target of targetAt(mm)) {
                        const distance = Math.abs(target-mm);
                        const next = position+(target-mm)/mmPerUnit;
                        if (distance>range || next<bounds[0]-0.000001 || next>bounds[1]+0.000001) continue;
                        if (!best || distance<best.distance) best = {next,distance,axis,mm:target};
                    }
                }
                return best;
            }
            const guidesOnAxis = activeGuides.filter(guide=>guide.axis===axis).map(guide=>guide.mm);
            const guide = preferences.snapGuides ? closest(()=>guidesOnAxis) : null;
            return guide || (preferences.snapGrid ? closest(mm=>{
                const step = preferences.gridSpacing;
                return [Math.floor(mm/step)*step,Math.ceil(mm/step)*step];
            }) : null);
        }
        editor.alignCanvasDrag = (model, geometry, resize, bypass) => {
            snapMarks = [];
            if (!bypass && preferences.snap) {
                const pageGuides = guides(product()).filter(guide=>guide.page===model.pageIndex);
                for (const [axis,dimension] of [['x','w'],['y','h']]) {
                    const map = model.pageAxes[axis];
                    const position = geometry[axis]+(resize ? geometry[dimension] : 0);
                    const bounds = resize ? [geometry[axis]+model.min,map.max] : [map.min,map.max-geometry[dimension]];
                    const snapped = snapAxis(axis,position,geometry[dimension],bounds,map,resize,pageGuides);
                    if (!snapped) continue;
                    if (resize) geometry[dimension] = snapped.next-geometry[axis];
                    else geometry[axis] = snapped.next;
                    snapMarks.push(snapped);
                }
            }
            schedule();
        };
        editor.clearCanvasSnap = () => {
            snapMarks = [];
            schedule();
        };

        function measure() {
            const pages = Array.from(box.children).filter(child=>child.classList.contains('page'));
            const index = pages.findIndex(page=>!page.hasAttribute('data-inactive'));
            const page = pages[index];
            if (!page || !box.clientWidth || !box.clientHeight) return null;
            const view = box.getBoundingClientRect(), paper = page.getBoundingClientRect();
            const left = view.left+box.clientLeft, top = view.top+box.clientTop;
            const width = parseFloat(page.style.width), height = parseFloat(page.style.height);
            const sx = paper.width/width, sy = paper.height/height;
            if (!(sx>0 && sy>0)) return null;
            return {index,left,top,width,height,sx,sy,x:paper.left-left,y:paper.top-top,
                viewWidth:box.clientWidth,viewHeight:box.clientHeight};
        }
        function schedule() {
            if (!frame) frame = requestAnimationFrame(render);
        }
        function drawTicks(axis, origin, scale, length, space) {
            const {ticks,rail} = rulers[axis];
            const horizontal = axis==='x';
            const unit = units[preferences.unit];
            const stops = preferences.unit==='in' ? [0.25,0.5,1,2,4,8,16,32,64] : [0.1,0.2,0.5,1,2,5,10,20,50,100,200,500,1000];
            const major = stops.find(n=>n*unit*scale>=37) || stops.at(-1);
            const divisions = preferences.unit==='in' ? 4 : 5;
            const minor = major*unit/divisions;
            const first = Math.max(0,Math.ceil(-origin/(minor*scale)));
            const last = Math.floor(Math.min(length,(space-origin)/scale)/minor);
            const depth = horizontal ? rail.clientHeight : rail.clientWidth;
            ticks.replaceChildren();
            let strokes='';
            for (let step=first;step<=last;step++) {
                const mm = step*minor, px = origin+mm*scale;
                const labelled = step%divisions===0;
                const from = depth-(labelled ? 9 : 5);
                strokes += horizontal ? `M${px} ${from}V${depth}` : `M${from} ${px}H${depth}`;
                if (labelled) {
                    const label = svgElement('text',horizontal ? {x:px+2,y:10} : {x:depth-11,y:px+3,'text-anchor':'end'});
                    label.textContent = String(Number((step*major/divisions).toFixed(4)));
                    ticks.append(label);
                }
            }
            ticks.prepend(svgElement('path',{d:strokes}));
        }
        function drawGrid(g) {
            gridSvg.toggleAttribute('hidden',!preferences.grid);
            if (!preferences.grid) return;
            const sx = g.sx*preferences.gridSpacing;
            const sy = g.sy*preferences.gridSpacing;
            for (const [key,value] of Object.entries({x:g.x,y:g.y,width:sx,height:sy})) pattern.setAttribute(key,value);
            gridPath.setAttribute('d',`M0 ${sy}V0H${sx}`);
            for (const [key,value] of Object.entries({x:g.x,y:g.y,width:g.width*g.sx,height:g.height*g.sy})) {
                gridRect.setAttribute(key,value);
            }
        }
        function drawGuides(g) {
            guideSvg.replaceChildren();
            rulers.x.rail.querySelectorAll('.editing-guide-marker').forEach(marker=>marker.remove());
            rulers.y.rail.querySelectorAll('.editing-guide-marker').forEach(marker=>marker.remove());
            const pageGuides = preferences.guides ? guides(product()).filter(guide=>guide.page===g.index && guide!==drag?.guide) : [];
            if (drag?.mm!==undefined && drag.index===g.index && drag.product===product()) {
                pageGuides.push({axis:drag.axis,mm:drag.mm,preview:true});
            }
            for (const guide of pageGuides) {
                const vertical = guide.axis==='x';
                if (guide.mm>(vertical ? g.width : g.height)) continue;
                const pos = vertical ? g.x+g.sx*guide.mm : g.y+g.sy*guide.mm;
                const space = vertical ? g.viewWidth : g.viewHeight;
                if (pos<0 || pos>space) continue;
                const coords = vertical ? {x1:pos,x2:pos,y1:g.y,y2:g.y+g.height*g.sy}
                    : {x1:g.x,x2:g.x+g.width*g.sx,y1:pos,y2:pos};
                guideSvg.append(svgElement('line',coords));
                if (preferences.rulers && !guide.preview) {
                    const marker = create('span','editing-guide-marker');
                    marker.guide = guide;
                    marker.style[vertical?'left':'top'] = pos+'px';
                    marker.title = `${vertical?'Vertical':'Horizontal'} guide · ${displayMeasure(guide.mm)} ${preferences.unit}`;
                    rulers[guide.axis].rail.append(marker);
                }
            }
            for (const {axis,mm} of snapMarks) {
                const vertical = axis==='x';
                const pos = vertical ? g.x+g.sx*mm : g.y+g.sy*mm;
                guideSvg.append(svgElement('line',vertical
                    ? {x1:pos,x2:pos,y1:g.y,y2:g.y+g.height*g.sy,class:'editing-snap-mark'}
                    : {x1:g.x,x2:g.x+g.width*g.sx,y1:pos,y2:pos,class:'editing-snap-mark'}));
            }
        }
        function render() {
            frame = 0;
            const hasPage = Boolean(box.querySelector(':scope > .page'));
            work.classList.toggle('has-editing-rulers',preferences.rulers && hasPage);
            corner.textContent = preferences.unit;
            toggle.textContent = preferences.rulers ? 'Hide rulers' : 'Show rulers';
            toggle.setAttribute('aria-label',toggle.textContent);
            gridToggle.textContent = preferences.grid ? 'Hide grid' : 'Show grid';
            snapToggle.textContent = preferences.snap ? 'Snap on' : 'Snap off';
            gridToggle.setAttribute('aria-pressed',String(preferences.grid));
            snapToggle.setAttribute('aria-pressed',String(preferences.snap));
            overlay.hidden = !hasPage || (!preferences.rulers && !preferences.guides && !preferences.grid && !snapMarks.length);
            if (overlay.hidden) {
                guideSvg.replaceChildren();
                return;
            }
            const g = measure();
            if (!g) {
                overlay.hidden = true;
                return;
            }
            overlay.classList.toggle('rulers-hidden',!preferences.rulers);
            const area = work.getBoundingClientRect();
            const leftGutter = preferences.rulers ? rulers.y.rail.offsetWidth : 0;
            const topGutter = preferences.rulers ? rulers.x.rail.offsetHeight : 0;
            overlay.style.left = g.left-area.left-work.clientLeft-leftGutter+'px';
            overlay.style.top = g.top-area.top-work.clientTop-topGutter+'px';
            overlay.style.width = leftGutter+g.viewWidth+'px';
            overlay.style.height = topGutter+g.viewHeight+'px';
            if (preferences.rulers) {
                drawTicks('x',g.x,g.sx,g.width,g.viewWidth);
                drawTicks('y',g.y,g.sy,g.height,g.viewHeight);
            }
            drawGrid(g);
            drawGuides(g);
        }
        function startDrag(event, railAxis) {
            if (event.button!==0 || drag) return;
            const page = measure();
            if (!page) return;
            const guide = event.target.closest('.editing-guide-marker')?.guide;
            const axis = guide?.axis || (railAxis==='x'?'y':'x');
            drag = {axis,guide,pointer:event.pointerId,index:page.index,product:product()};
            event.currentTarget.setPointerCapture(event.pointerId);
            event.preventDefault();
        }
        function moveDrag(event) {
            if (event.pointerId!==drag?.pointer) return;
            const g = measure();
            if (!g || g.index!==drag.index || product()!==drag.product) {
                drag.mm = undefined;
                return;
            }
            const x = event.clientX-g.left, y = event.clientY-g.top;
            const px = (x-g.x)/g.sx, py = (y-g.y)/g.sy;
            const inside = x>=0 && y>=0 && x<=g.viewWidth && y<=g.viewHeight &&
                px>=-0.05 && py>=-0.05 && px<=g.width+0.05 && py<=g.height+0.05;
            drag.mm = inside ? number(Math.max(0,Math.min(drag.axis==='x'?g.width:g.height,drag.axis==='x'?px:py))) : undefined;
            schedule();
        }
        function endDrag(event) {
            if (event.pointerId!==drag?.pointer) return;
            moveDrag(event);
            const {axis,guide,mm,index,product:key} = drag;
            drag = null;
            if (mm===undefined) return schedule();
            if (guide) guide.mm = mm;
            else guides(key).push({axis,page:index,mm});
            if (!preferences.guides) setPreference('guides',true);
            recordGuideChange();
        }
        function cancelDrag(event) {
            if (event.pointerId!==drag?.pointer) return;
            drag = null;
            schedule();
        }

        function makeGuideDialog() {
            const dialog = create('dialog','studio-dialog editing-guides-dialog');
            const heading = create('h2','','Editing guides');
            heading.id = box.id+'-guide-title';
            dialog.setAttribute('aria-labelledby',heading.id);
            const form = create('form','editing-guide-form');
            const snapping = create('fieldset','editing-snap-settings');
            snapping.innerHTML = `<legend>Grid and snapping</legend>
                <label class="editing-guide-visibility"><input type="checkbox" data-preference="snapGuides"> Snap to guides</label>
                <label class="editing-guide-visibility"><input type="checkbox" data-preference="snapGrid"> Snap to grid</label>
                <label class="studio-field" data-unit-field>Measurement units</label>
                <label class="studio-field"><span data-grid-label>Grid spacing (mm)</span><input type="number" step="any" data-grid-spacing></label>
                <p class="studio-help">Turn on Snap in the toolbar. Selected targets remain active when hidden. Hold Alt while dragging to move freely.</p>`;
            form.innerHTML = `<p class="studio-help">Drag from the top ruler for a horizontal guide, or from the left ruler for a vertical guide. Drag a blue ruler marker to move its guide.</p>
                <label class="editing-guide-visibility"><input type="checkbox" data-show-guides> Show guides</label>
                <div class="editing-guide-fields">
                    <label class="studio-field">Direction<select name="axis"><option value="x">Vertical</option><option value="y">Horizontal</option></select></label>
                    <label class="studio-field"><span data-position-label>Position (mm)</span><input name="position" type="number" min="0" step="any" required></label>
                </div>
                <button type="submit" class="p">Add guide</button>`;
            const status = create('p','studio-help');
            status.setAttribute('role','status');
            const list = create('ul','editing-guide-list');
            const footer = create('div','studio-dialog-actions');
            footer.append(button('Close',()=>dialog.close()));
            dialog.append(heading,snapping,form,status,list,footer);
            const targets = [...snapping.querySelectorAll('[data-preference]')];
            for (const target of targets) target.onchange = ()=>setPreference(target.dataset.preference,target.checked);
            const spacing = snapping.querySelector('[data-grid-spacing]');
            const unitControl = unitPicker(false);
            unitControl.dataset.measureUnit = '';
            snapping.querySelector('[data-unit-field]').append(unitControl);
            unitControl.onchange = ()=>{
                const mm = physicalMeasure(position.valueAsNumber);
                setPreference('unit',unitControl.value);
                if (Number.isFinite(mm)) position.value = displayMeasure(mm);
            };
            spacing.onchange = ()=>{
                const mm = number(physicalMeasure(spacing.valueAsNumber));
                if (!spacing.reportValidity() || !validSpacing(mm)) {
                    spacing.value = displayMeasure(preferences.gridSpacing);
                    return;
                }
                setPreference('gridSpacing',mm);
            };
            work.append(dialog);
            const axis = form.elements.axis, position = form.elements.position;
            const visibility = form.querySelector('[data-show-guides]');
            visibility.onchange = ()=>setPreference('guides',visibility.checked);
            function setMax() {
                const view = measure();
                const max = view ? (axis.value==='x'?view.width:view.height) : 0;
                position.max = displayMeasure(max);
                return max;
            }
            axis.onchange = ()=>{setMax();};
            form.onsubmit = event => {
                event.preventDefault();
                const page = measure();
                if (!page || !form.reportValidity()) return;
                guides(product()).push({axis:axis.value,page:page.index,mm:number(physicalMeasure(position.valueAsNumber))});
                if (!preferences.guides) setPreference('guides',true);
                recordGuideChange();
                position.focus();
                position.select();
            };
            function update() {
                visibility.checked = preferences.guides;
                for (const target of targets) target.checked = preferences[target.dataset.preference];
                unitControl.value = preferences.unit;
                spacing.min = displayMeasure(0.5);
                spacing.max = displayMeasure(100);
                spacing.value = displayMeasure(preferences.gridSpacing);
                snapping.querySelector('[data-grid-label]').textContent = `Grid spacing (${preferences.unit})`;
                form.querySelector('[data-position-label]').textContent = `Position (${preferences.unit})`;
                setMax();
                const page = measure();
                const rows = guides(product()).filter(guide=>guide.page===page?.index);
                status.textContent = page ? `Page ${page.index+1} · ${rows.length} ${rows.length===1?'guide':'guides'}` : 'Generate a page to add guides.';
                list.replaceChildren();
                for (const guide of rows) {
                    const row = create('li');
                    const label = create('label','studio-field',(guide.axis==='x'?'Vertical':'Horizontal')+` (${preferences.unit})`);
                    const input = create('input');
                    input.type = 'number';
                    input.min = '0';
                    input.max = displayMeasure(guide.axis==='x'?page.width:page.height);
                    input.step = 'any';
                    input.required = true;
                    input.value = displayMeasure(guide.mm);
                    input.onchange = ()=>{
                        if (!input.reportValidity()) {
                            input.value = displayMeasure(guide.mm);
                            return;
                        }
                        guide.mm = number(physicalMeasure(input.valueAsNumber));
                        schedule();
                        window.dispatchEvent(new Event('ns-edit-completed'));
                    };
                    label.append(input);
                    const remove = button('Remove',()=>{
                        const all = guides(product());
                        all.splice(all.indexOf(guide),1);
                        recordGuideChange();
                        position.focus({preventScroll:true});
                    });
                    remove.setAttribute('aria-label',`Remove ${guide.axis==='x'?'vertical':'horizontal'} guide at ${displayMeasure(guide.mm)} ${preferences.unit}`);
                    row.append(label,remove);
                    list.append(row);
                }
            }
            dialog.prepare = ()=>{position.value = displayMeasure(Math.min(10,setMax())); update();};
            window.addEventListener(changeEvent,()=>{if (dialog.open) update();});
            return dialog;
        }
        function openGuideDialog() {
            if (!measure()) {
                nsNotify('Generate a page before adding editing guides.');
                return;
            }
            dialog.prepare();
            dialog.showModal();
        }
        box.addEventListener('ns-preview-layout',schedule);
        box.addEventListener('scroll',schedule,{passive:true});
        new MutationObserver(schedule).observe(box,{childList:true});
        const resize = new ResizeObserver(schedule);
        resize.observe(box);
        resize.observe(work);
        window.addEventListener(changeEvent,()=>{
            toolbarUnit.value = preferences.unit;
            schedule();
        });
        window.addEventListener('ns-workspace',schedule);
        schedule();
    };
})();
