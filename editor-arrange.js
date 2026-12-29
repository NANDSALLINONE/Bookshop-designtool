'use strict';

window.attachCanvasArrangement = (editor, capture) => {
    const {box,section,kind} = editor;
    const shapes = kind==='shapeRows';
    const work = box.parentElement;
    const toolbar = document.createElement('div');
    toolbar.className = 'arrange-toolbar';
    toolbar.setAttribute('role','group');
    toolbar.setAttribute('aria-label','Arrange selection');
    toolbar.hidden = true;
    const status = document.createElement('span');
    status.setAttribute('role','status');

    function button(text,action) {
        const control = document.createElement('button');
        control.type = 'button';
        control.textContent = text;
        control.onclick = action;
        return control;
    }
    const toggle = button('Multi-select',()=>setActive(!enabled));
    toggle.dataset.toolIcon = 'select';
    toggle.setAttribute('aria-pressed','false');
    const actions = [
        ['Align left','left'],['Align center','center'],['Align right','right'],
        ['Equal horizontal spacing','horizontal'],['Equal vertical spacing','vertical']
    ].map(([label,operation])=>{
        const control = button(label,()=>arrange(operation));
        control.dataset.toolIcon = operation;
        control.dataset.minimum = ['horizontal','vertical'].includes(operation) ? '3' : '2';
        return control;
    });
    const clear = button('Clear selection',clearSelection);
    clear.dataset.toolIcon = 'clear';
    toolbar.append(status,...actions,clear);
    editor.actions.append(toggle);
    box.before(toolbar);

    const outline = document.createElement('div');
    outline.className = 'arrange-outlines';
    outline.setAttribute('aria-hidden','true');
    let enabled=false, selected=[], pageIndex=-1, stickerIndex=-1, gesture=null, frame=0;

    function currentPage() {
        const pages = [...box.querySelectorAll(':scope > .page')];
        const index = pages.findIndex(page=>!page.hasAttribute('data-inactive'));
        return {page:pages[index],index};
    }
    function identity(node, page) {
        const sticker = node.closest('.stk[data-row]');
        if (!sticker || sticker.parentElement!==page) return null;
        return {
            row:Number(sticker.dataset.row),
            copy:shapes ? Number(sticker.dataset.copy) : [...page.querySelectorAll('.stk[data-row]')].indexOf(sticker),
            layer:shapes ? '' : node.dataset.textLayer,
        };
    }
    function same(a,b) {
        return a.row===b.row && a.copy===b.copy && a.layer===b.layer;
    }
    function candidate(event) {
        return event.target.closest(shapes ? '.shp[data-row]' : '.ln[data-text-layer]');
    }
    function selectedNodes(page) {
        const stickers = [...page.querySelectorAll('.stk[data-row]')];
        return selected.map(id=>{
            if (shapes) return stickers.find(el=>Number(el.dataset.row)===id.row && Number(el.dataset.copy)===id.copy);
            const sticker = stickers[id.copy];
            if (Number(sticker?.dataset.row)!==id.row) return null;
            return [...sticker.querySelectorAll('.ln[data-text-layer]')].find(el=>el.dataset.textLayer===id.layer);
        }).filter(Boolean);
    }
    function clearSelection() {
        selected=[];
        pageIndex=stickerIndex=-1;
        schedule();
    }
    editor.disableArrangement = ()=>{if (enabled) setActive(false);};
    editor.enableTextArrangement = (row,key) => {
        setActive(true);
        clearSelection();
        const {page,index}=currentPage();
        const sticker=page?.querySelector('.stk[data-row="'+row+'"]');
        const line=[...(sticker?.querySelectorAll('.ln[data-text-layer]')||[])].find(node=>node.dataset.textLayer===key);
        if (!line) return;
        addSelection(identity(line,page),index);
        line.tabIndex=0;
        line.dataset.arrangeFocus='';
        line.focus({preventScroll:true});
    };
    function setActive(on) {
        enabled = on;
        toolbar.hidden = !on;
        toggle.setAttribute('aria-pressed',String(on));
        section.classList.toggle('arrange-mode',on);
        if (on) editor.setCanvasTool?.('move');
        else {
            clearSelection();
            outline.remove();
        }
        schedule();
    }
    function addSelection(id,index) {
        if (index!==pageIndex || (!shapes && stickerIndex!==id.copy)) selected = [];
        pageIndex=index;
        stickerIndex=id.copy;
        selected.push(id);
        schedule();
    }
    function removeSelection(id) {
        selected = selected.filter(item=>!same(item,id));
        schedule();
    }
    function schedule() {
        if (!frame) frame = requestAnimationFrame(draw);
    }
    function pageMeasurement(page) {
        const rect = page.getBoundingClientRect();
        const width = parseFloat(page.style.width), height = parseFloat(page.style.height);
        return {rect,width,height,sx:rect.width/width,sy:rect.height/height};
    }
    function measureNode(node,map) {
        const {rect,sx,sy,width,height} = map;
        if (shapes) {
            const x = parseFloat(node.style.left), y = parseFloat(node.style.top);
            return {node,x,y,w:parseFloat(node.style.width),h:parseFloat(node.style.height),
                left:0,top:$('shape-show-ruler').checked ? +$('smg').value+shapeRulerHeight : 0,right:width,bottom:height};
        }
        const range = document.createRange();
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect(), line = node.getBoundingClientRect();
        const sticker = node.closest('.stk'), parent = node.closest('.t');
        const bounds = (getComputedStyle(parent).overflow==='hidden' ? parent : sticker).getBoundingClientRect();
        const x = Math.max(text.left,line.left);
        const right = Math.min(text.right,line.right);
        return {node,x:(x-rect.left)/sx,y:(line.top-rect.top)/sy,w:Math.max(0,right-x)/sx,h:line.height/sy,
            left:(bounds.left-rect.left)/sx,top:(bounds.top-rect.top)/sy,
            right:(bounds.right-rect.left)/sx,bottom:(bounds.bottom-rect.top)/sy};
    }
    function draw() {
        frame=0;
        if (!enabled) {
            if (!shapes) box.querySelectorAll('.ln[data-arrange-focus]').forEach(node=>{
                node.removeAttribute('tabindex');
                delete node.dataset.arrangeFocus;
            });
            return;
        }
        const {page,index} = currentPage();
        if (!shapes) page?.querySelectorAll('.ln[data-text-layer]').forEach(node=>{
            node.tabIndex=0;
            node.dataset.arrangeFocus='';
        });
        if (pageIndex!==-1 && index!==pageIndex) clearSelection();
        const nodes = page ? selectedNodes(page) : [];
        const count = nodes.length;
        status.textContent = count ? (shapes?`${count} selected`:`${count} selected · Drag or use arrow keys`)
            : shapes ? 'Select shapes on this page' : 'Select a text label and drag to move it';
        for (const control of actions) control.disabled = count<Number(control.dataset.minimum);
        clear.disabled = !count;
        if (!count) {
            outline.remove();
            return;
        }
        const map = pageMeasurement(page);
        const boxes = gesture?.items || nodes.map(node=>measureNode(node,map));
        outline.replaceChildren(...boxes.map(b=>{
            const indicator = document.createElement('span');
            const change = gesture?.delta || {x:0,y:0};
            Object.assign(indicator.style,{
                left:(b.x+change.x)+'mm',top:(b.y+change.y)+'mm',width:b.w+'mm',height:b.h+'mm'
            });
            return indicator;
        }));
        if (outline.parentNode!==page) page.append(outline);
    }
    function save(items,changes) {
        capture();
        for (const [index,item] of items.entries()) {
            const delta=changes[index];
            const sticker=item.node.closest('.stk');
            const row=entries(kind)[Number(sticker.dataset.row)];
            if (shapes) {
                (row.positions??={})[sticker.dataset.copy] = {x:item.x+delta.x,y:item.y+delta.y};
                continue;
            }
            const key=item.node.dataset.textLayer;
            const {w,h}=sticker._artwork;
            let position;
            if (key.startsWith('extra:')) {
                const n=Number(key.split(':')[1]);
                const line=row.extra[n];
                if (typeof line==='string') row.extra[n]={text:line};
                position=(row.extra[n].arrangeOffset??={x:0,y:0});
            } else {
                const layout=((row.style??={}).layout??={});
                position=((layout.lineOffsets??={})[key]??={x:0,y:0});
            }
            position.x=(Number(position.x)||0)+100*delta.x/w;
            position.y=(Number(position.y)||0)+100*delta.y/h;
        }
        (shapes?genShapes:gen)();
        capture();
        schedule();
    }
    function envelope(items) {
        return {
            left:Math.min(...items.map(b=>b.x)), right:Math.max(...items.map(b=>b.x+b.w)),
            top:Math.min(...items.map(b=>b.y)), bottom:Math.max(...items.map(b=>b.y+b.h))
        };
    }
    function arrange(operation) {
        const {page} = currentPage();
        if (!page) return;
        const map = pageMeasurement(page);
        const items = selectedNodes(page).map(node=>measureNode(node,map));
        const bounds = envelope(items);
        const changes = items.map(()=>({x:0,y:0}));
        if (['left','center','right'].includes(operation)) {
            const factor={left:0,center:0.5,right:1}[operation];
            const target=bounds.left+(bounds.right-bounds.left)*factor;
            items.forEach((b,i)=>{changes[i].x=target-b.x-b.w*factor;});
        } else {
            const horizontal=operation==='horizontal';
            const [axis,size,first,last]=horizontal?['x','w','left','right']:['y','h','top','bottom'];
            const gap=(bounds[last]-bounds[first]-items.reduce((sum,b)=>sum+b[size],0))/(items.length-1);
            if (gap<-0.02) return nsNotify('Move the outer items farther apart to make room for equal spacing.');
            let cursor=bounds[first];
            const order=items.map((_,i)=>i).sort((a,b)=>items[a][axis]-items[b][axis]);
            for (const i of order) {
                changes[i][axis]=cursor-items[i][axis];
                cursor+=items[i][size]+gap;
            }
        }
        for (const [i,b] of items.entries()) {
            const {x,y}=changes[i];
            if (b.x+x<b.left-0.02 || b.x+b.w+x>b.right+0.02 ||
                b.y+y<b.top-0.02 || b.y+b.h+y>b.bottom+0.02) {
                return nsNotify('This arrangement would move part of the selection outside its editing area.');
            }
        }
        save(items,changes);
    }

    box.addEventListener('pointerdown',event=>{
        if (event.button!==0 || (!enabled && !event.shiftKey)) return;
        const node=candidate(event);
        const {page,index}=currentPage();
        const id=node&&page?identity(node,page):null;
        if (!id) {
            if (enabled) clearSelection();
            return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!enabled) setActive(true);
        const already=index===pageIndex && selected.some(existing=>same(existing,id));
        if (!already) addSelection(id,index);
        const map=pageMeasurement(page);
        gesture={id,already,pointer:event.pointerId,x:event.clientX,y:event.clientY,map,
            items:selectedNodes(page).map(el=>measureNode(el,map)),index};
        box.setPointerCapture(event.pointerId);
    },true);
    function move(event) {
        if (event.pointerId!==gesture?.pointer) return;
        const g=gesture;
        const dx=event.clientX-g.x,dy=event.clientY-g.y;
        if (!g.delta && Math.hypot(dx,dy)<3) return;
        const dimensions=envelope(g.items);
        const lowerX=Math.max(...g.items.map(b=>Math.min(0,b.left-b.x)));
        const lowerY=Math.max(...g.items.map(b=>Math.min(0,b.top-b.y)));
        const upperX=Math.min(...g.items.map(b=>Math.max(0,b.right-b.x-b.w)));
        const upperY=Math.min(...g.items.map(b=>Math.max(0,b.bottom-b.y-b.h)));
        const x=dimensions.left,y=dimensions.top,w=dimensions.right-x,h=dimensions.bottom-y;
        const {sx,sy}=g.map;
        const result={x:x+Math.max(lowerX,Math.min(upperX,dx/sx)),y:y+Math.max(lowerY,Math.min(upperY,dy/sy)),w,h};
        editor.alignCanvasDrag({pageIndex:g.index,min:0,pageAxes:{
            x:{origin:0,mmPerUnit:1,mmPerPixel:1/sx,min:x+lowerX,max:x+upperX+w},
            y:{origin:0,mmPerUnit:1,mmPerPixel:1/sy,min:y+lowerY,max:y+upperY+h}
        }},result,false,event.altKey);
        g.delta={x:result.x-x,y:result.y-y};
        schedule();
    }
    box.addEventListener('pointermove',move,true);
    function finish(event) {
        if (event.pointerId!==gesture?.pointer) return;
        if (event.type==='pointerup') move(event);
        const completed=gesture;
        gesture=null;
        editor.clearCanvasSnap();
        if (event.type==='pointerup') {
            if (completed.delta && completed.items.every(item=>item.node.isConnected)) {
                save(completed.items,completed.items.map(()=>completed.delta));
            }
            else if (completed.already) removeSelection(completed.id);
        }
        schedule();
    }
    for (const event of ['pointerup','pointercancel','lostpointercapture']) box.addEventListener(event,finish,true);
    box.addEventListener('keydown',event=>{
        if (!enabled) return;
        if (event.key==='Escape') {
            setActive(false);
            return;
        }
        const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
        if (direction && !shapes && !event.altKey && !event.ctrlKey && !event.metaKey) {
            const {page}=currentPage();
            const nodes=page ? selectedNodes(page) : [];
            if (!nodes.length) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            const move=event.shiftKey?1:.25;
            const map=pageMeasurement(page);
            const items=nodes.map(node=>measureNode(node,map));
            const delta={x:direction[0]*move,y:direction[1]*move};
            if (items.some(b=>b.x+delta.x<b.left-.02||b.x+b.w+delta.x>b.right+.02||
                b.y+delta.y<b.top-.02||b.y+b.h+delta.y>b.bottom+.02)) return;
            const layer=candidate(event);
            const focused=nodes.includes(layer)?nodes.indexOf(layer):-1;
            save(items,items.map(()=>delta));
            const nextPage=currentPage().page;
            if (focused>=0 && nextPage) {
                const next=selectedNodes(nextPage)[focused];
                if (next) {
                    next.tabIndex=0;
                    next.dataset.arrangeFocus='';
                    next.focus({preventScroll:true});
                }
            }
            return;
        }
        if (event.key!==' ' && event.key!=='Enter') return;
        const node=candidate(event);
        const {page,index}=currentPage();
        const id=node&&page?identity(node,page):null;
        if (!id) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (index===pageIndex && selected.some(existing=>same(existing,id))) removeSelection(id);
        else addSelection(id,index);
    },true);
    box.addEventListener('ns-preview-layout',schedule);
    new MutationObserver(schedule).observe(box,{childList:true});
    window.addEventListener('ns-workspace',()=>{setActive(false);});
    window.addEventListener('ns-project-restored',clearSelection);
};
