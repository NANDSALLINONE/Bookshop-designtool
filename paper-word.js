(() => {
    'use strict';
    const desk = document.getElementById('desk');
    if (!desk) return;
    const toolbar = document.querySelector('#paperView header .toolbar');
    const action = document.createElement('button');
    action.type = 'button';
    action.textContent = 'Download Word';
    action.id = 'paperDownloadWord';
    toolbar.insertBefore(action,toolbar.querySelector('button.primary'));
    const report = document.createElement('span');
    report.setAttribute('role','status');
    report.className = 'help';
    toolbar.append(report);

    const namespace = 'http://schemas.openxmlformats.org';
    const word = namespace+'/wordprocessingml/2006/main';
    const rel = namespace+'/officeDocument/2006/relationships';
    const wp = namespace+'/drawingml/2006/wordprocessingDrawing';
    const draw = namespace+'/drawingml/2006/main';
    const pic = namespace+'/drawingml/2006/picture';
    const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const escape = value => String(value ?? '').replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'')
        .replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));
    const pixels = value => parseFloat(value) || 0;
    const twips = px => Math.round(px*15);
    const emu = px => Math.round(px*9525);
    const mm = value => Math.round(value*1440/25.4);
    const pageWidth = mm(210), pageHeight = mm(297), margin = mm(17);
    const contentWidth = pageWidth-2*margin;
    const line = '<w:br/>';
    const wordFonts = 'Iskoola Pota';
    const sinhala = /[\u0D80-\u0DFF]/u;
    const noPrint = 'script,style,button,.exam-marker,.picture-handle';
    const isBlock = 'div,p,h1,h2,h3,h4,h5,h6,section,table,ul,ol,hr,blockquote';

    const relation = (id,type,target) => `<Relationship Id="${id}" Type="${rel}/${type}" Target="${escape(target)}"/>`;
    const relations = items => header+`<Relationships xmlns="${namespace}/package/2006/relationships">${items.join('')}</Relationships>`;
    const border = (color='B2BAC8',size=4) => `w:val="single" w:sz="${size}" w:color="${color}"`;

    function rgb(value, mode) {
        const [r,g,b] = (value.match(/[\d.]+/g)||[]).map(Number);
        if (r===undefined || b===undefined) return '';
        const gray = Math.round(.2126*r+.7152*g+.0722*b);
        return (mode==='colour'?[r,g,b]:[gray,gray,gray]).map(v=>v.toString(16).padStart(2,'0')).join('').toUpperCase();
    }
    function family(style) {
        const chosen = style.fontFamily.split(',')[0].replace(/^['"]|['"]$/g,'').trim();
        return /^(LocalSi|NS Picture Sinhala)$/i.test(chosen) ? wordFonts : chosen || 'Arial';
    }
    function textStyle(node, text, mode) {
        const style = getComputedStyle(node);
        const size = Math.max(2,Math.round(pixels(style.fontSize)*1.5));
        const chosen = family(style);
        const f = escape(chosen);
        const complex = /^(Arial|Times New Roman|Georgia|Segoe UI|sans-serif)$/i.test(chosen) ? wordFonts : f;
        const shade = mode==='mono' ? '000000' : rgb(style.color,mode);
        const language = sinhala.test(text) ? 'si-LK' : 'en-GB';
        return `<w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${language==='si-LK'?complex:f}"/>`+
            (Number(style.fontWeight)>=600 ? '<w:b/><w:bCs/>' : '')+
            (style.fontStyle.startsWith('italic') ? '<w:i/><w:iCs/>' : '')+
            ((node.closest('u') || style.textDecorationLine.includes('underline')) ? '<w:u w:val="single"/>' : '')+
            (style.textDecorationLine.includes('line-through') ? '<w:strike/>' : '')+
            (node.closest('sup') ? '<w:vertAlign w:val="superscript"/>' : node.closest('sub') ? '<w:vertAlign w:val="subscript"/>' : '')+
            (shade ? `<w:color w:val="${shade}"/>` : '')+
            `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:val="${language}" w:bidi="si-LK"/></w:rPr>`;
    }
    function stringRun(node, text, mode) {
        return text.split(/(\n|\t)/).map(part => part ? `<w:r>${textStyle(node,part,mode)}${part==='\n'?line:part==='\t'?'<w:tab/>':`<w:t xml:space="preserve">${escape(part)}</w:t>`}</w:r>` : '').join('');
    }
    function para(content='', properties='') {
        return `<w:p><w:pPr>${properties}</w:pPr>${content}</w:p>`;
    }
    function paragraphStyle(node,{after, alignment, fill, keep, rule, height}={}) {
        const style = getComputedStyle(node);
        const align = alignment || ({start:'left',end:'right',justify:'both'}[style.textAlign] || style.textAlign);
        const spacing = height !== undefined ? height : twips(pixels(style.lineHeight));
        const breaks = twips(after ?? pixels(style.marginBottom));
        return (keep?'<w:keepNext/>':'')+
            (rule?`<w:pBdr><w:bottom ${border()}/><w:between ${border()}/></w:pBdr>`:'')+
            (fill?`<w:shd w:val="clear" w:fill="${fill}"/>`:'')+
            `<w:spacing w:before="0" w:after="${Math.max(0,breaks)}"${spacing?` w:line="${spacing}" w:lineRule="${rule?'exact':'atLeast'}"`:''}/>`+
            (/^(left|right|center|both)$/.test(align)?`<w:jc w:val="${align}"/>`:'');
    }

    async function imageBytes(image, mode) {
        const source = image.getAttribute('src');
        if (!source?.startsWith('data:image/')) throw new Error('An image could not be exported. Reinsert it as a local picture.');
        if (!image.complete || !image.naturalWidth) await image.decode();
        const png = /^data:image\/png;base64,/.test(source);
        const jpg = /^data:image\/jpe?g;base64,/.test(source);
        const gray = mode!=='colour' || getComputedStyle(image).filter.includes('grayscale');
        if ((png || jpg) && !gray) return {data:source.split(',')[1],ext:png?'png':'jpg'};
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d');
        if (gray) context.filter = 'grayscale(1)';
        context.drawImage(image,0,0);
        return {data:canvas.toDataURL('image/png').split(',')[1],ext:'png'};
    }
    function imagePosition(image, width, box) {
        const h = width*image.naturalHeight/image.naturalWidth;
        const parent = box || image;
        const css = getComputedStyle(parent);
        return {width:emu(width),height:emu(h),angle:Math.round(pixels(css.rotate)*60000),
            flip:box?.dataset.flip === 'true' || css.scale==='-1 1' || getComputedStyle(image).scale==='-1 1',
            x:emu(pixels(css.left)),y:emu(pixels(css.top)),behind:box?.hasAttribute('data-behind')};
    }

    async function build() {
        if (typeof JSZip === 'undefined') throw new Error('Word export could not load. Reload Paper Studio and try again.');
        const pages = [...desk.querySelectorAll(':scope > article')];
        if (!pages.length) throw new Error('Create a page first.');
        await document.fonts.ready;
        const mode = ['grayscale','mono'].find(name=>desk.querySelector('.exam-marker-'+name)) || 'colour';
        const zip = new JSZip();
        const links = [relation('rIdFooter','footer','footer1.xml'),relation('rIdStyles','styles','styles.xml')];
        const media = new Map();
        let imageNumber = 0;
        let questionNumber = Math.max(1,+document.getElementById('qs').value||1);

        async function drawing(image, max, box) {
            const key = image.src;
            if (!media.has(key)) media.set(key,imageBytes(image,mode).then(file => {
                const id = 'rIdImage'+(media.size);
                const path = 'media/image'+(media.size)+'.'+file.ext;
                return {file,id,path};
            }));
            // The serializer visits one picture at a time; reuse the relationship on repeated pages.
            const item = await media.get(key);
            if (!zip.file('word/'+item.path)) {
                zip.file('word/'+item.path,item.file.data,{base64:true});
                links.push(relation(item.id,'image',item.path));
            }
            const natural = pixels(getComputedStyle(image).width) || image.naturalWidth;
            const width = box ? pixels(getComputedStyle(box).width) || natural : Math.min(natural,max/15);
            const size = imagePosition(image,width,box);
            const id = ++imageNumber;
            const label = escape(image.alt || 'Picture '+id);
            const extent = `<wp:extent cx="${size.width}" cy="${size.height}"/>`;
            const lock = `<wp:docPr id="${id}" name="Picture ${id}" descr="${label}"/><wp:cNvGraphicFramePr/>`;
            const graphic = `<a:graphic><a:graphicData uri="${pic}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${item.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm rot="${size.angle}" flipH="${size.flip?1:0}"><a:off x="0" y="0"/><a:ext cx="${size.width}" cy="${size.height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
            const drawing = box
                ? `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="${size.behind?1:0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${size.x}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${size.y}</wp:posOffset></wp:positionV>${extent}<wp:wrapNone/>${lock}${graphic}</wp:anchor>`
                : `<wp:inline distT="0" distB="0" distL="0" distR="0">${extent}${lock}${graphic}</wp:inline>`;
            return `<w:r><w:drawing>${drawing}</w:drawing></w:r>`;
        }
        async function inline(node,max) {
            if (node.nodeType === Node.TEXT_NODE) {
                let text = node.nodeValue;
                const style = getComputedStyle(node.parentElement);
                if (!style.whiteSpace.includes('pre')) text = text.replace(/\s+/g,' ');
                return stringRun(node.parentElement,text,mode);
            }
            if (node.nodeType!==Node.ELEMENT_NODE || node.matches(noPrint) || node.hidden) return '';
            if (node.tagName==='BR') return '<w:r>'+line+'</w:r>';
            if (node.tagName==='IMG') return drawing(node,max);
            let out = '';
            for (const child of node.childNodes) out += await inline(child,max);
            return out;
        }
        function table(rows,widths,{edges=false,shade='',bottom=false}={}) {
            const w = widths.reduce((sum,n)=>sum+n,0);
            const edgesXml = edges ? '<w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(side=>`<w:${side} ${border()}/>`).join('')+'</w:tblBorders>' :
                bottom ? `<w:tblBorders><w:bottom ${border(mode==='colour'?'A8823B':mode==='mono'?'000000':'888888',8)}/></w:tblBorders>` : '';
            return `<w:tbl><w:tblPr><w:tblW w:w="${w}" w:type="dxa"/>${edgesXml}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="45" w:type="dxa"/><w:left w:w="65" w:type="dxa"/><w:bottom w:w="45" w:type="dxa"/><w:right w:w="65" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(n=>`<w:gridCol w:w="${n}"/>`).join('')}</w:tblGrid>${rows.map(row=>`<w:tr><w:trPr><w:cantSplit/></w:trPr>${row.map((cell,i)=>`<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/>${shade?`<w:shd w:val="clear" w:fill="${shade}"/>`:''}<w:vAlign w:val="center"/></w:tcPr>${cell||para()}${cell?.endsWith('</w:tbl>')?para():''}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
        }
        function questionShade() {
            return mode==='colour'?'EDF1F7':mode==='grayscale'?'EFEFEF':'';
        }
        async function renderBlock(node,max) {
            const cls = node.classList;
            if (cls.contains('exam-head') || cls.contains('exam-question') || cls.contains('exam-meta')) {
                const children = [...node.children];
                const widths = cls.contains('exam-head') && children.length===2 ? [mm(29),max-mm(29)] :
                    cls.contains('exam-question') && children.length===3 ? [mm(14),max-mm(43),mm(29)] :
                    children.map((_,index)=>Math.floor(max/children.length)+(index===0?max%children.length:0));
                const cells = [];
                for (const [i,child] of children.entries()) {
                    if (child.tagName==='IMG') cells.push(para(await inline(child,widths[i]-130)));
                    else if (cls.contains('exam-head')) {
                        let heading = '';
                        for (const part of child.children) heading += para(await inline(part,widths[i]-130),paragraphStyle(part,{after:0,keep:true}));
                        cells.push(heading);
                    } else cells.push(para(await inline(child,widths[i]-130),paragraphStyle(child,{
                        after:0,keep:cls.contains('exam-question'),alignment:i===children.length-1?'right':'left'
                    })));
                }
                return table([cells],widths,{shade:cls.contains('exam-question')?questionShade():'',bottom:cls.contains('exam-head')})+
                    (cls.contains('exam-head') ? para('','<w:spacing w:after="0" w:line="45" w:lineRule="exact"/>') : '');
            }
            const style = getComputedStyle(node);
            if (node.matches('hr,.exam-answer') || pixels(style.borderBottomWidth)>0 && !node.textContent.trim() && !node.querySelector('img'))
                return para('',paragraphStyle(node,{rule:true,height:Math.max(140,twips(node.offsetHeight)),after:0}));
            if (node.tagName==='TABLE') {
                const rows = [];
                const count = Math.max(1,...[...node.rows].map(row=>row.cells.length));
                const representative = [...node.rows].find(row=>row.cells.length===count);
                const measured = representative ? [...representative.cells].map(cell=>cell.offsetWidth) : [1];
                const total = measured.reduce((sum,n)=>sum+n,0) || count;
                const widths = measured.map(n=>Math.max(100,Math.floor(max*(n||1)/total)));
                for (const row of node.rows) {
                    const cells = [];
                    for (const [i,cell] of [...row.cells].entries()) cells.push(await blocks(cell,widths[i]-130));
                    while (cells.length<count) cells.push(para());
                    rows.push(cells);
                }
                return table(rows,widths,{edges:true});
            }
            if (node.matches('ul,ol')) {
                let out = '', number = 0;
                for (const li of node.children) {
                    if (li.tagName!=='LI') continue;
                    out += para(stringRun(li,node.tagName==='UL'?'•  ': (++number)+'.  ',mode)+await inline(li,max),paragraphStyle(li,{after:3}));
                }
                return out;
            }
            if (cls.contains('q')) {
                const marker = String(questionNumber++).padStart(2,'0')+'.';
                return table([[para(stringRun(node,marker,mode),'<w:keepNext/>'),await blocks(node,max-mm(13)-130)]],
                    [mm(13),max-mm(13)]);
            }
            if (node.querySelector(isBlock) && !node.matches('.exam-block,.exam-figure')) return blocks(node,max);
            return para(await inline(node,max),paragraphStyle(node,{
                after:cls.contains('exam-text') ? 4 : undefined,
                fill:cls.contains('exam-block') ? questionShade() : '',
                alignment:cls.contains('exam-figure') ? 'center' : '',
                keep:node.matches('h1,h2,h3')
            }));
        }
        async function blocks(node,max) {
            let out = '', runs = '';
            const flush = () => {
                if (runs) out += para(runs,paragraphStyle(node,{after:0}));
                runs = '';
            };
            for (const child of node.childNodes) {
                if (child.nodeType===Node.ELEMENT_NODE && (child.hidden || child.matches(noPrint))) continue;
                if (child.nodeType===Node.ELEMENT_NODE && child.matches(isBlock)) {
                    flush();
                    out += await renderBlock(child,max);
                } else if (child.nodeType!==Node.TEXT_NODE || child.nodeValue.trim() || runs) {
                    runs += await inline(child,max);
                }
            }
            flush();
            return out || para();
        }

        let body = '';
        for (const [index,page] of pages.entries()) {
            if (index) body += para('<w:r><w:br w:type="page"/></w:r>','<w:spacing w:after="0" w:line="20" w:lineRule="exact"/>');
            const floating = page.querySelectorAll(':scope > .paper-picture, :scope > .mark:has(img)');
            if (floating.length) {
                let anchors = '';
                for (const box of floating) {
                    const image = box.querySelector('img');
                    if (!image) continue;
                    if (box.classList.contains('mark')) {
                        const base = page.getBoundingClientRect();
                        const bounds = image.getBoundingClientRect();
                        const scale = base.width/page.offsetWidth;
                        const fake = document.createElement('div');
                        fake.style.cssText = `position:absolute;left:${(bounds.left-base.left)/scale}px;top:${(bounds.top-base.top)/scale}px;width:${image.offsetWidth}px;visibility:hidden`;
                        fake.setAttribute('data-behind','true');
                        page.append(fake);
                        try { anchors += await drawing(image,contentWidth,fake); } finally { fake.remove(); }
                    } else anchors += await drawing(image,contentWidth,box);
                }
                if (anchors) body += para(anchors,'<w:spacing w:after="0" w:line="20" w:lineRule="exact"/>');
            }
            body += await blocks(page.querySelector(':scope > section'),contentWidth);
        }
        const footer = document.getElementById('foot').value;
        const frame = document.getElementById('frame').value;
        const borderKind = {Solid:'single',Double:'double',Dotted:'dotted'}[frame];
        const frameXml = borderKind ? '<w:pgBorders w:offsetFrom="page">'+['top','left','bottom','right'].map(side=>
            `<w:${side} w:val="${borderKind}" w:sz="${borderKind==='double'?12:6}" w:space="28" w:color="172944"/>`
        ).join('')+'</w:pgBorders>' : '';
        const section = `<w:sectPr>${footer==='None'?'':'<w:footerReference w:type="default" r:id="rIdFooter"/>'}<w:pgSz w:w="${pageWidth}" w:h="${pageHeight}"/><w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="430" w:footer="500" w:gutter="0"/>${frameXml}<w:pgNumType w:start="${Math.max(1,+document.getElementById('ps').value||1)}"/></w:sectPr>`;
        zip.file('word/document.xml',header+`<w:document xmlns:w="${word}" xmlns:r="${rel}" xmlns:wp="${wp}" xmlns:a="${draw}" xmlns:pic="${pic}"><w:body>${body}${section}</w:body></w:document>`);
        zip.file('word/styles.xml',header+`<w:styles xmlns:w="${word}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="${wordFonts}"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-GB" w:bidi="si-LK"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`);
        zip.file('word/footer1.xml',header+`<w:ftr xmlns:w="${word}"><w:p><w:pPr><w:jc w:val="${footer==='Center'?'center':'right'}"/></w:pPr><w:r><w:t xml:space="preserve">Page </w:t></w:r><w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>`);
        zip.file('word/_rels/document.xml.rels',relations(links));
        zip.file('_rels/.rels',relations([relation('rId1','officeDocument','word/document.xml')]));
        zip.file('[Content_Types].xml',header+`<Types xmlns="${namespace}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`);
        return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
    }

    action.onclick = async () => {
        action.disabled = true;
        report.textContent = 'Preparing editable Word file…';
        try {
            const file = await build();
            const title = (desk.querySelector('.exam-head h2')?.textContent || 'Paper').trim().replace(/[\\/:*?"<>|]/g,'-').slice(0,100) || 'Paper';
            const url = URL.createObjectURL(file);
            const link = document.createElement('a');
            link.href = url;
            link.download = title+'.docx';
            link.click();
            setTimeout(()=>URL.revokeObjectURL(url),10000);
            report.textContent = 'Word file downloaded.';
        } catch (error) {
            console.error(error);
            report.textContent = error.message || 'Word export failed.';
        } finally {
            action.disabled = false;
        }
    };
})();
