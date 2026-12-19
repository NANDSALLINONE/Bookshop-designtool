'use strict';

const shapePrintControls = ['spaper','spaper-custom','sori','smg','sgp','sgpy','shape-cut-marks','shape-show-ruler'];
const shapeRulerHeight = 8;

function shapeRulerLines(x, y) {
    const lines = [[x,y,x+50,y]];
    for (let mm=0; mm<=50; mm++) {
        const height = mm%10===0 ? 3 : mm%5===0 ? 2 : 1;
        lines.push([x+mm,y,x+mm,y+height]);
    }
    return lines;
}

function shapeCutLines(rectangles, width, height, rulerBottom = 0) {
    const lines = new Map();
    const offset = 0.45;
    const maxLength = 3;
    // Find the first piece of nearby artwork in each mark's direction.
    function add(x, y, horizontal, direction, own) {
        const start = horizontal ? x : y;
        const across = horizontal ? y : x;
        const limit = horizontal ? (direction>0 ? width : 0) : (direction>0 ? height : rulerBottom);
        let distance = (limit-start)*direction;
        for (const area of rectangles) {
            if (area===own) continue;
            const low = horizontal ? area.y : area.x;
            const high = low+(horizontal ? area.h : area.w);
            if (across<low-0.01 || across>high+0.01) continue;
            const near = horizontal ? area.x : area.y;
            const far = near+(horizontal ? area.w : area.h);
            const distances = direction>0 ? [near-start,far-start] : [start-far,start-near];
            if (distances[1]<=0.01) continue;
            distance = Math.min(distance, Math.max(0,distances[0])/2);
            if (distance<=offset+0.2) return;
        }
        const extent = Math.min(maxLength+offset,distance-0.15);
        if (extent<=offset+0.2) return;
        const a = start+direction*offset, b = start+direction*extent;
        const min = Math.min(a,b), max = Math.max(a,b);
        const segment = horizontal ? [min,y,max,y] : [x,min,x,max];
        lines.set(segment.map(n=>n.toFixed(3)).join(','),segment);
    }
    for (const rect of rectangles) {
        for (const dx of [-1,1]) {
            for (const dy of [-1,1]) {
                const x = rect.x+(dx>0 ? rect.w : 0), y = rect.y+(dy>0 ? rect.h : 0);
                if (x<0 || x>width || y<rulerBottom || y>height) continue;
                add(x,y,true,dx,rect);
                add(x,y,false,dy,rect);
            }
        }
    }
    return [...lines.values()];
}

function shapeGuideLayer(lines, labels, width, height) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const overlay = document.createElementNS(svgNS,'svg');
    overlay.classList.add('shape-guide-layer');
    overlay.setAttribute('aria-hidden','true');
    overlay.setAttribute('viewBox',`0 0 ${width} ${height}`);
    const path = document.createElementNS(svgNS,'path');
    path.setAttribute('d',lines.map(([x1,y1,x2,y2])=>`M${x1} ${y1}L${x2} ${y2}`).join(''));
    path.setAttribute('fill','none');
    path.setAttribute('stroke','black');
    path.setAttribute('stroke-width','0.2');
    overlay.append(path);
    for (const {x,y,text} of labels) {
        const label = document.createElementNS(svgNS,'text');
        label.setAttribute('x',x);
        label.setAttribute('y',y);
        label.setAttribute('font-size','2.4');
        label.setAttribute('font-family','Arial, sans-serif');
        label.textContent = text;
        overlay.append(label);
    }
    return overlay;
}

function addShapeGuides(page, rectangles, {pw,ph,margin,ruler,cutMarks}) {
    const lines = ruler ? shapeRulerLines(margin,margin+1) : [];
    const labels = ruler ? [{x:margin,y:margin+6.5,text:'0'}, {x:margin+42,y:margin+6.5,text:'50 mm'}] : [];
    if (cutMarks) lines.push(...shapeCutLines(rectangles,pw,ph,ruler ? margin+shapeRulerHeight : 0));
    if (!lines.length) return;
    page._shapeGuides = {lines,labels};
    page.append(shapeGuideLayer(lines,labels,pw,ph));
}

function drawShapeGuides(ctx, page, width, height) {
    if (!page._shapeGuides) return;
    const {lines,labels} = page._shapeGuides;
    const w = ctx.canvas.width/width, h = ctx.canvas.height/height;
    ctx.save();
    ctx.scale(w,h);
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#000';
    ctx.lineWidth = 0.2;
    ctx.font = '2.4px Arial, sans-serif';
    ctx.beginPath();
    for (const [x1,y1,x2,y2] of lines) {
        ctx.moveTo(x1,y1);
        ctx.lineTo(x2,y2);
    }
    ctx.stroke();
    for (const {x,y,text} of labels) ctx.fillText(text,x,y);
    ctx.restore();
}

function calibrationArtwork(showRuler) {
    const lines = [[20,70,70,70],[70,70,70,120],[70,120,20,120],[20,120,20,70]];
    const labels = [
        {x:20,y:26,size:6,text:'Shapes Print calibration sheet'},
        {x:20,y:34,size:3.5,text:'Print on A4 at Actual size or 100%. Turn off Fit to page.'},
        {x:20,y:40,size:3.5,text:'Measure the square edge to edge. Each side should be 50 mm.'},
        {x:20,y:126,size:3.5,text:'50 x 50 mm reference square'}
    ];
    if (showRuler) {
        lines.push(...shapeRulerLines(20,53));
        labels.push({x:20,y:61,size:3,text:'0'},{x:63,y:61,size:3,text:'50 mm'});
    }
    return {lines,labels};
}

function openShapeCalibration() {
    const dialog = $('shape-calibration-dialog');
    updateShapeCalibration();
    dialog.showModal();
}

function updateShapeCalibration() {
    const {lines,labels} = calibrationArtwork($('calibration-ruler').checked);
    const preview = shapeGuideLayer(lines,labels,210,297);
    [...preview.querySelectorAll('text')].forEach((label,i)=>label.setAttribute('font-size',labels[i].size));
    $('calibration-preview').replaceChildren(preview);
}

function saveShapeCalibration() {
    const {lines,labels} = calibrationArtwork($('calibration-ruler').checked);
    const point = mm => (mm*72/25.4).toFixed(4);
    const commands = [
        '0 G 0 g 0.5669 w',
        ...lines.map(([x1,y1,x2,y2])=>`${point(x1)} ${point(297-y1)} m ${point(x2)} ${point(297-y2)} l`),
        'S',
        ...labels.map(({x,y,size,text})=>`BT /F1 ${point(size)} Tf ${point(x)} ${point(297-y)} Td (${text}) Tj ET`)
    ].join('\n');
    download(makePdf([{commands}],210,297),'shapes-scale-test-A4.pdf');
}

function openShapeReprint() {
    const rowControl = $('shape-reprint-row');
    const dialog = $('shape-reprint-dialog');
    rowControl.replaceChildren();
    let preferred = '';
    const selectedRow = $('v-shp').querySelector('.vertical-editor').dataset.row;
    for (const [index,row] of shapeRows.entries()) {
        if (!row.numbering?.enabled) continue;
        const run = shapeNumberRun(row.numbering);
        if (run.error || !validShapeSize(row)) continue;
        rowControl.add(new Option(`Row ${index+1} · ${SH[row.sh][0]} · ${run.label(0)} to ${run.label(run.count-1)}`,index));
        if (String(index)===selectedRow) preferred = String(index);
    }
    if (preferred) rowControl.value = preferred;
    if (!rowControl.options.length) {
        nsNotify('Enable numbering and enter a valid range for at least one shape row.');
        return;
    }
    $('shape-reprint-status').textContent = '';
    $('shape-reprint-numbers').value = '';
    dialog.showModal();
}

function shapeReprintCopies(input, numbering) {
    const start = Number(numbering.start);
    const end = Number(numbering.end);
    const increment = Number(numbering.step);
    const delta = end<start ? -increment : increment;
    const size = shapeNumberRun(numbering).count;
    const parts = input.trim().split(/\s*[,;\n]\s*/u);
    const requested = new Set();
    for (const part of parts) {
        const match = part.trim().match(/^(\d{1,9})(?:\s*[-–]\s*(\d{1,9}))?$/u);
        if (!match) throw Error('Enter numbers or ranges, for example 3, 8–12.');
        const a = Number(match[1]), b = Number(match[2] ?? match[1]);
        const min = Math.min(a,b), max = Math.max(a,b);
        let found = false;
        for (let copy=0;copy<size;copy++) {
            const value = start+copy*delta;
            if (min<=value && value<=max) {
                requested.add(copy);
                found = true;
            }
        }
        if (!found) throw Error('No numbers in this row match '+part.trim()+'.');
    }
    return requested;
}

function saveShapeReprint(event) {
    event.preventDefault();
    const rowNumber = Number($('shape-reprint-row').value);
    const row = structuredClone(shapeRows[rowNumber]);
    const status = $('shape-reprint-status');
    let copies;
    try {
        if (!row?.numbering?.enabled || shapeNumberRun(row.numbering).error || !validShapeSize(row)) {
            throw Error('This numbered row is no longer available. Close and reopen Reprint selected.');
        }
        copies = shapeReprintCopies($('shape-reprint-numbers').value,row.numbering);
    } catch (error) {
        status.textContent = error.message;
        return;
    }
    const settings = shapeOutputSettings();
    if (!validShapeOutput(settings)) {
        status.textContent = 'Set valid paper, margin and gaps before reprinting.';
        return;
    }
    $('shape-reprint-dialog').close();
    exportPdf(stage=>buildShapes(stage,{settings,reprint:{row,copies}}),`shapes-reprint-row-${rowNumber+1}-${stamp()}.pdf`);
}
