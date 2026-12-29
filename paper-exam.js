(() => {
    'use strict';
    const byId = id => document.getElementById(id);
    const paperDesk = byId('desk');
    if (!paperDesk || byId('examGenerate')) return;

    const pdfDist = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/';
    const kind = file => file?.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'image';
    const themeNames = ['colour', 'grayscale', 'mono'];
    const word = /[\p{L}\p{N}]/gu;
    const controls = byId('paperView').querySelector('header .toolbar');
    const panel = byId('paperView').querySelector('.panel');
    const styles = document.createElement('style');
    styles.textContent = `
        .exam-head{display:flex;align-items:center;gap:4mm;padding-bottom:3mm;border-bottom:1.2pt solid #a8823b;margin-bottom:2mm;line-height:1.25}
        .exam-head img{width:24mm;max-height:23mm;object-fit:contain}
        .exam-head strong{font-size:11pt;color:#14274c}
        .exam-head h2{font-size:22pt;color:#14274c;margin:1mm 0}
        .exam-meta{display:flex;justify-content:space-between;flex-wrap:wrap;gap:2mm;margin:0 0 5mm}
        .exam-question{display:flex;gap:3mm;padding:1.8mm 2.5mm;margin:3mm 0 1.5mm;background:#edf1f7;color:#14274c;font-weight:bold;line-height:1.4}
        .exam-question>span:nth-child(2){flex:1;min-width:0}
        .exam-question>span:last-child{font-weight:normal;white-space:nowrap}
        .exam-block{padding:2.5mm 3mm;background:#edf1f7;margin:2mm 0;white-space:pre-wrap}
        .exam-text{margin:0 0 2mm;line-height:1.55;white-space:pre-wrap}
        .exam-figure{margin:2mm 0;text-align:center}
        .exam-figure img{max-width:100%;max-height:175mm;object-fit:contain}
        .exam-source img{max-height:235mm}
        .exam-answer{height:8mm;border-bottom:1px solid #aeb7c5}
        article:has(.exam-head,.exam-question,.exam-text,.exam-block){font-family:Arial,LocalSi,sans-serif;print-color-adjust:exact}
        #desk:has(.exam-marker-grayscale) article{filter:grayscale(1)}
        #desk:has(.exam-marker-mono) article :is(.exam-head,.exam-question,.exam-block){background:white;color:black;border-color:black}
        #desk:has(.exam-marker-mono) article :is(.exam-head strong,.exam-head h2){color:black}
        #desk:has(.exam-marker-mono) article :is(img, section){filter:grayscale(1)}
        .exam-marker{display:none}
        #examGenerate{width:min(960px,96%);max-height:94dvh;overflow:auto}
        #examGenerate label,#examManual label{margin-bottom:7px}
        #examGenerate .exam-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
        #examGenerate .exam-review{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-top:8px}
        #examGenerate #examPreview{width:100%;max-height:340px;object-fit:contain}
        #examGenerate #examText{width:100%;min-height:300px;resize:vertical;font-family:Arial,LocalSi,sans-serif}
        #examGenerate #examStatus{margin:8px 0}
        #examGenerate #examPictureMap label{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;overflow-wrap:anywhere}
        @media print{
            article>section{caret-color:transparent}
            #desk:has(.exam-marker-grayscale) article,#desk:has(.exam-marker-mono) article section{filter:none}
            #desk:has(:is(.exam-marker-grayscale,.exam-marker-mono)) article :is(section,section *){color:#171717!important}
            #desk:has(.exam-marker-grayscale) article :is(.exam-question,.exam-block){background:#eee}
            #desk:has(.exam-marker-grayscale) article img{filter:grayscale(1)}
            #desk:has(.exam-marker-grayscale) article .exam-head{border-color:#888}
        }
        @media(max-width:620px){#examGenerate .exam-grid,#examGenerate .exam-review{grid-template-columns:1fr}}
    `;
    document.head.append(styles);

    const modes = '<option value="colour">Colour</option><option value="grayscale">Grayscale</option><option value="mono">Black &amp; white</option>';
    const languages = '<option value="eng">English</option><option value="sin">සිංහල</option><option value="sin+eng">සිංහල + English</option>';
    controls.insertAdjacentHTML('beforeend', '<button type="button" id="examImport" class="primary">Generate exam from scans</button>');
    panel.insertAdjacentHTML('afterbegin', `
        <details open><summary>Exam layout</summary><div class="controls">
          <div class="toolbar"><button type="button" data-exam-tool="header">Exam header</button><button type="button" data-exam-tool="question">Question + marks</button></div>
          <div class="toolbar"><button type="button" data-exam-tool="passage">Passage / notice</button><button type="button" data-exam-tool="bank">Word bank</button><button type="button" id="examLines">Ruled lines</button></div>
          <label>Paper colour mode<select id="examMode">${modes}</select></label>
        </div></details>`);
    document.body.insertAdjacentHTML('beforeend', `
        <dialog id="examManual">
          <form id="examForm">
            <h2 id="examManualTitle"></h2>
            <div id="examManualFields"></div>
            <div class="toolbar"><button class="primary">Insert</button><button type="button" id="examManualClose">Cancel</button></div>
          </form>
        </dialog>
        <dialog id="examGenerate">
          <h2>Generate an exam paper</h2>
          <div class="exam-grid">
            <label>PDF or scan images<input id="examSource" type="file" multiple accept="application/pdf,.pdf,image/png,image/jpeg,image/webp"></label>
            <label>School logo<input id="examLogo" type="file" accept="image/png,image/jpeg,image/webp"></label>
            <label>Question pictures<input id="examPictures" type="file" multiple accept="image/png,image/jpeg,image/webp"></label>
            <label>School / academy<input id="examSchool"></label>
            <label>Paper title<input id="examTitle"></label>
            <label>Duration<input id="examDuration"></label>
            <label>Recognition language<select id="examLanguage">${languages}</select></label>
            <label>Colour mode<select id="examImportMode">${modes}</select></label>
            <label>Layout<select id="examReadMode"><option value="auto">PDF text or OCR</option><option value="scan">OCR every page</option></select></label>
          </div>
          <div class="toolbar">
            <button type="button" id="examRead" class="primary">Read pages</button>
            <button type="button" id="examClose">Close</button>
          </div>
          <p id="examStatus" class="help" role="status"></p>
          <section id="examReview" hidden>
            <div class="toolbar">
              <label>Source page<select id="examPage"></select></label>
              <label><span><input id="examKeepScan" type="checkbox"> Use the source image for this page</span></label>
            </div>
            <div class="exam-review">
              <img id="examPreview" alt="Original source page">
              <label>Editable text<textarea id="examText" spellcheck="false"></textarea></label>
            </div>
            <p class="help">Check handwriting, question numbers, marks and blanks against the scan. Put each main question on its own line, for example (01) Question text (10 marks).</p>
            <div id="examPictureMap"></div>
            <button type="button" id="examCreate" class="primary">Create editable paper</button>
          </section>
        </dialog>`);

    const manual = byId('examManual');
    const generate = byId('examGenerate');
    const mode = byId('examMode');
    const status = byId('examStatus');
    const review = byId('examReview');
    const pageSelect = byId('examPage');
    const editor = byId('examText');
    let manualTool, busy = false, sourcePages = [], figures = [], library;

    function element(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text) node.textContent = text;
        return node;
    }

    function imageBlock(src, cls = '') {
        const box = element('div', 'exam-figure ' + cls);
        const image = element('img');
        image.src = src;
        image.alt = cls ? 'Original exam page' : 'Question illustration';
        box.append(image);
        return box;
    }

    function headerBlock({school, title, duration, logo, language}) {
        const block = element('div');
        const header = element('div', 'exam-head');
        if (logo) {
            const image = element('img');
            image.src = logo;
            image.alt = 'School logo';
            header.append(image);
        }
        const heading = element('div');
        heading.append(element('strong', '', school), element('h2', '', title),
            element('div', '', duration));
        header.append(heading);
        const meta = element('div', 'exam-meta');
        const sinhala = language === 'sin';
        meta.append(element('span', '', (sinhala ? 'නම' : 'Name') + ' _________________________'),
            element('span', '', (sinhala ? 'දිනය' : 'Date') + ' ____ / ____ / ______'));
        block.append(header, meta);
        return block;
    }

    function questionBlock(number, text, marks) {
        const block = element('div', 'exam-question');
        block.append(element('span', '', number), element('span', '', text), element('span', '', marks));
        return block;
    }

    function applyMode(value) {
        paperDesk.querySelector('.exam-marker')?.remove();
        paperDesk.firstElementChild.firstElementChild.prepend(element('div', 'exam-marker exam-marker-' + value));
        mode.value = value;
        changePaper();
    }

    new MutationObserver(() => {
        mode.value = themeNames.find(name => paperDesk.querySelector('.exam-marker-' + name)) || 'colour';
        const indicator = byId('sheet');
        const count = paperDesk.querySelectorAll('.exam-question,.q').length;
        const description = paperDesk.children.length + ' pages · ' + count + ' questions';
        if (indicator.textContent !== description) indicator.textContent = description;
    }).observe(paperDesk, {childList:true, subtree:true});
    mode.onchange = () => applyMode(mode.value);

    const manualFields = {
        header: '<label>School / academy<input name="school"></label><label>Paper title<input name="title" required></label><label>Duration<input name="duration"></label><label>Field language<select name="language">' + languages + '</select></label><label>Logo<input name="logo" type="file" accept="image/png,image/jpeg,image/webp"></label>',
        question: '<label>Question number<input name="number" required></label><label>Question<textarea name="question" rows="4" required></textarea></label><label>Marks label<input name="marks" placeholder="(10 marks)"></label>',
        passage: '<label>Passage or notice<textarea name="body" rows="7" required></textarea></label>',
        bank: '<label>Words or choices<textarea name="body" rows="4" required></textarea></label>'
    };
    const labels = {header:'Exam header', question:'Question and marks', passage:'Passage or notice', bank:'Word bank'};
    for (const button of panel.querySelectorAll('[data-exam-tool]')) {
        button.onclick = () => {
            rememberPaperSelection();
            manualTool = button.dataset.examTool;
            byId('examManualTitle').textContent = labels[manualTool];
            const fields = byId('examManualFields');
            fields.innerHTML = manualFields[manualTool];
            if (manualTool === 'question') fields.querySelector('input').value =
                '(' + String(Number(byId('qs').value) + paperDesk.querySelectorAll('.q,.exam-question').length).padStart(2,'0') + ')';
            manual.showModal();
        };
    }
    byId('examManualClose').onclick = () => manual.close();
    byId('examForm').onsubmit = async event => {
        event.preventDefault();
        const submit = event.submitter;
        submit.disabled = true;
        try {
            const values = Object.fromEntries(new FormData(event.currentTarget));
            let block;
            if (manualTool === 'header') {
                const logo = values.logo.size ? await photoSrc(values.logo) : '';
                block = headerBlock({...values, logo});
            } else if (manualTool === 'question') {
                block = questionBlock(values.number, values.question, values.marks);
            } else {
                block = element('div', 'exam-block', values.body);
                if (manualTool === 'bank') block.style.textAlign = 'center';
            }
            manual.close();
            insertExamBlock(block);
        } catch (error) {
            alert(error.message);
        } finally {
            submit.disabled = false;
        }
    };
    function insertExamBlock(...blocks) {
        const selected = range?.startContainer;
        let anchor = selected?.nodeType === Node.ELEMENT_NODE ? selected : selected?.parentElement;
        while (anchor && anchor !== current && anchor.parentElement !== current) anchor = anchor.parentElement;
        const point = anchor?.parentElement === current ? anchor.nextSibling : null;
        const end = element('div');
        end.append(element('br'));
        for (const block of [...blocks,end]) current.insertBefore(block,point);
        place(end);
        changePaper();
    }

    byId('examLines').onclick = () => {
        const n = Math.min(25, Math.max(1, Number(byId('count').value) || 1));
        insertExamBlock(...Array.from({length:n}, () => {
            const line = element('div','exam-answer');
            line.append(element('br'));
            return line;
        }));
    };

    function pdfText(items) {
        let text = '';
        let lastY;
        for (const item of items) {
            if (!('str' in item)) continue;
            const y = item.transform[5];
            if (lastY !== undefined && Math.abs(lastY-y) > Math.max(1, item.height*.4) && !text.endsWith('\n')) text += '\n';
            text += item.str;
            text += item.hasEOL ? '\n' : ' ';
            lastY = y;
        }
        return text.trim();
    }

    async function hasScannedPage(pdfPage, ops, pageArea) {
        const {fnArray, argsArray} = await pdfPage.getOperatorList();
        const stack = [];
        let area = 1;
        for (let i=0; i<fnArray.length; i++) {
            const operation = fnArray[i];
            if (operation === ops.save) stack.push(area);
            else if (operation === ops.restore) area = stack.pop() ?? 1;
            else if (operation === ops.transform) {
                const [a,b,c,d] = argsArray[i];
                area *= Math.abs(a*d-b*c);
            } else if ((operation === ops.paintImageXObject || operation === ops.paintInlineImageXObject) &&
                       area >= pageArea*.72) return true;
        }
        return false;
    }

    async function readPdf(file, ingest) {
        library ||= import(pdfDist + 'legacy/build/pdf.min.mjs').catch(error => {
            library = undefined;
            throw error;
        });
        const pdfjs = await library;
        pdfjs.GlobalWorkerOptions.workerSrc = pdfDist + 'legacy/build/pdf.worker.min.mjs';
        const task = pdfjs.getDocument({data:await file.arrayBuffer(), isEvalSupported:false,
            wasmUrl:pdfDist+'wasm/', cMapUrl:pdfDist+'cmaps/', cMapPacked:true, standardFontDataUrl:pdfDist+'standard_fonts/'});
        try {
            const pdf = await task.promise;
            for (let index=1; index<=pdf.numPages; index++) {
                status.textContent = 'Reading ' + file.name + ' · ' + index + ' / ' + pdf.numPages;
                const pdfPage = await pdf.getPage(index);
                const base = pdfPage.getViewport({scale:1});
                const viewport = pdfPage.getViewport({scale:Math.min(3.1,2200/Math.max(base.width,base.height))});
                const canvas = element('canvas');
                canvas.width = Math.ceil(viewport.width);
                canvas.height = Math.ceil(viewport.height);
                await pdfPage.render({canvasContext:canvas.getContext('2d'), viewport}).promise;
                const useText = byId('examReadMode').value === 'auto' &&
                    !await hasScannedPage(pdfPage,pdfjs.OPS,base.width*base.height);
                const layer = useText ? pdfText((await pdfPage.getTextContent()).items) : '';
                await ingest(canvas.toDataURL('image/jpeg',.91), layer);
                pdfPage.cleanup();
            }
        } finally {
            await task.destroy();
        }
    }

    function showReview() {
        const selected = sourcePages[Number(pageSelect.value)];
        if (!selected) return;
        editor.value = selected.text;
        byId('examPreview').src = selected.src;
        byId('examKeepScan').checked = selected.keep;
        editor.disabled = selected.keep;
    }

    function populateReview() {
        pageSelect.replaceChildren(...sourcePages.map((item,index) => new Option(
            'Page ' + (index+1) + (item.confidence === null ? ' · PDF text' : ' · OCR ' + item.confidence + '%'), index)));
        const map = byId('examPictureMap');
        map.replaceChildren(...figures.map((figure,index) => {
            const label = element('label', '', figure.file.name);
            const select = element('select');
            select.append(new Option('After all questions', 'end'), ...sourcePages.map((_,i) => new Option('After source page ' + (i+1), i)));
            select.value = figure.position;
            select.onchange = () => figure.position = select.value;
            label.append(select);
            const question = element('input');
            question.placeholder = 'Optional question number';
            question.setAttribute('aria-label','Question number for picture '+(index+1));
            question.value = figure.question;
            question.oninput = () => figure.question = question.value.trim();
            label.append(question);
            return label;
        }));
        review.hidden = !sourcePages.length;
        showReview();
    }

    pageSelect.onchange = showReview;
    editor.oninput = () => sourcePages[Number(pageSelect.value)].text = editor.value;
    byId('examKeepScan').onchange = event => {
        sourcePages[Number(pageSelect.value)].keep = event.target.checked;
        showReview();
    };
    byId('examRead').onclick = async () => {
        const files = [...byId('examSource').files];
        if (!files.length || busy) {
            if (!files.length) status.textContent = 'Choose a PDF or scan images.';
            return;
        }
        if (sourcePages.length && !confirm('Read the files again and replace the text in this review?')) return;
        busy = true;
        sourcePages = [];
        review.hidden = true;
        const buttons = [...generate.querySelectorAll('button,input,select,textarea')];
        buttons.forEach(control => control.disabled = true);
        let ocr;
        const language = byId('examLanguage').value;
        async function ingest(src, extracted) {
            let text = extracted, confidence = null;
            if ((text.match(word)?.length || 0) < 55) {
                status.textContent = 'Recognizing page ' + (sourcePages.length+1) + '…';
                try {
                    ocr ||= await Tesseract.createWorker(language,1,{workerPath:workerURL,corePath:coreURL,workerBlobURL:false,cacheMethod:'none'});
                    const {data} = await ocr.recognize(src);
                    text = data.text.trim() ? data.text : extracted;
                    confidence = Math.round(data.confidence);
                } catch (error) {
                    console.error(error);
                    confidence = 0;
                }
            }
            sourcePages.push({src,text,confidence,keep:!text.trim()});
        }
        try {
            for (const file of files) {
                if (kind(file)==='pdf') await readPdf(file,ingest);
                else await ingest(await photoSrc(file), '');
            }
            status.textContent = 'Review the recognized text before creating the paper.';
        } catch (error) {
            console.error(error);
            status.textContent = 'A source could not be opened. For a PDF, check your connection or upload page images. Pages already read are available below.';
        } finally {
            try { await ocr?.terminate(); } catch (error) { console.error(error); }
            busy = false;
            buttons.forEach(control => control.disabled = false);
            populateReview();
        }
    };

    byId('examPictures').onchange = event => {
        figures = [...event.target.files].map(file => ({file,position:'end',question:''}));
        populateReview();
    };
    byId('examSource').onchange = () => {
        if (sourcePages.length) status.textContent = 'Use Read pages to load the newly selected sources.';
    };
    byId('examImport').onclick = () => {
        if (!sourcePages.length) byId('examImportMode').value = mode.value;
        generate.showModal();
    };
    byId('examClose').onclick = () => generate.close();
    generate.addEventListener('cancel', event => { if (busy) event.preventDefault(); });

    const mainQuestion = /^\s*(?:\((\d{1,2})\)|(\d{1,2})[.)-])\s*(.+)$/u;
    function formatText(text) {
        const blocks = [];
        let body = [];
        const flush = () => {
            if (body.length) blocks.push(element('div','exam-text',body.join('\n')));
            body = [];
        };
        for (const line of text.replace(/\r/g,'').split('\n')) {
            const match = line.match(mainQuestion);
            // Ordinary numbered exercises remain text unless visibly marked as main questions.
            if (match && (match[1]?.length === 2 || /\(\s*\d+\s*(?:marks?|ලකුණු)\s*\)\s*$/iu.test(line))) {
                flush();
                const [,number,plain,content] = match;
                const parts = content.match(/^(.*?)\s*(\(\s*\d+\s*(?:marks?|ලකුණු)\s*\))$/iu);
                blocks.push(questionBlock('('+(number||plain)+')',parts?.[1]||content,parts?.[2]||''));
            } else if (line.trim()) body.push(line);
            else flush();
        }
        flush();
        return blocks;
    }

    function appendFit(block) {
        current.append(block);
        if (current.scrollHeight <= current.clientHeight + 2) return;
        block.remove();
        // Keep a question together with the start of its following material.
        const tail = current.lastElementChild;
        if (tail?.classList.contains('exam-question') && current.children.length > 1) {
            tail.remove();
            page('');
            current.append(tail);
        } else if (current.children.length) {
            page('');
        }
        current.append(block);
        if (current.scrollHeight <= current.clientHeight + 2 || !block.classList.contains('exam-text')) return;
        const lines = block.textContent.match(/\S+\s*|\s+/gu) || [];
        block.remove();
        let section = element('div','exam-text');
        current.append(section);
        for (const part of lines) {
            const before = section.textContent;
            section.textContent += part;
            if (before && current.scrollHeight > current.clientHeight + 2) {
                section.textContent = before;
                page('');
                section = element('div','exam-text',part);
                current.append(section);
            }
        }
    }

    byId('examCreate').onclick = async () => {
        if (busy || !sourcePages.length) return;
        if (!sourcePages.some(item => item.keep || item.text.trim())) {
            status.textContent = 'Enter text or choose to use a source image.';
            return;
        }
        if (dirty && !confirm('Replace the current paper? Save a draft first to keep it.')) return;
        busy = true;
        const create = byId('examCreate');
        create.disabled = true;
        const close = byId('examClose');
        close.disabled = true;
        try {
            const logoFile = byId('examLogo').files[0];
            const logo = logoFile ? await photoSrc(logoFile) : '';
            const pictures = await Promise.all(figures.map(async figure =>
                ({...figure, node:imageBlock(await photoSrc(figure.file))})));
            const language = byId('examLanguage').value;
            const title = byId('examTitle').value.trim() || (language === 'sin' ? 'ප්‍රශ්න පත්‍රය' : 'Examination Paper');
            const header = headerBlock({title,logo,language,school:byId('examSchool').value.trim(),duration:byId('examDuration').value.trim()});
            const chunks = sourcePages.map(item => item.keep ? [imageBlock(item.src,'exam-source')] : formatText(item.text));
            const blocks = [header,...chunks.flat(),...pictures.map(item => item.node)];
            await Promise.all(blocks.flatMap(block =>
                [...block.querySelectorAll('img')].map(image => image.decode())));
            await document.fonts.ready;
            desk.replaceChildren();
            setMark();
            qs.value = ps.value = 1;
            frame.value = 'None';
            foot.value = 'Right';
            page('');
            appendFit(header);
            applyMode(byId('examImportMode').value);
            const assigned = new Set();
            chunks.forEach((chunk,index) => {
                if (sourcePages[index].keep && current.children.length) page('');
                let numbered = '';
                const pushFigures = () => {
                    for (const picture of pictures) {
                        if (picture.question && picture.question.replace(/^0+/,'') === numbered) {
                            appendFit(picture.node);
                            assigned.add(picture);
                        }
                    }
                };
                for (const block of chunk) {
                    if (block.classList.contains('exam-question')) {
                        pushFigures();
                        numbered = block.firstElementChild.textContent.replace(/\D/g,'').replace(/^0+/,'');
                    }
                    appendFit(block);
                }
                pushFigures();
                for (const picture of pictures) {
                    if (!assigned.has(picture) && picture.position === String(index) && !picture.question) {
                        appendFit(picture.node);
                        assigned.add(picture);
                    }
                }
            });
            for (const picture of pictures) if (!assigned.has(picture)) appendFit(picture.node);
            place(desk.firstElementChild.firstElementChild);
            desk.scrollTop = 0;
            changePaper();
            generate.close();
        } catch (error) {
            console.error(error);
            status.textContent = 'Could not create the paper. Check the logo and pictures and try again.';
        } finally {
            busy = false;
            create.disabled = false;
            close.disabled = false;
        }
    };
})();
