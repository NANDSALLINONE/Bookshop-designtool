'use strict';

function openSubjectStickerSheet() {
    const maxSubjects = 9;
    const first = selected.rows || rows[0] || {};
    const dialog = document.createElement('dialog');
    dialog.className = 'studio-dialog suite-ai-art portrait-sheet';
    dialog.setAttribute('aria-labelledby','portrait-sheet-title');
    dialog.innerHTML = `
        <form>
            <h2 id="portrait-sheet-title">Subject sticker sheet</h2>
            <p>Enter student details once. Create up to nine different stickers on one A4 page.</p>
            <label>Sticker format <select name="format" aria-label="Sticker format">
                <option value="portrait">Portrait (60 × 75 mm)</option>
                <option value="landscape">Landscape (90 × 45 mm)</option>
            </select></label>
            <label>Set font for all sticker text <select data-all-fonts aria-label="Set font for all sticker text"></select></label>
            <fieldset class="portrait-sheet-details">
                <legend>Student details</legend>
                <div data-field="n"><label>Name <input name="student" maxlength="160" required></label></div>
                <div data-field="c"><label>Grade <input name="grade" maxlength="80"></label></div>
                <div data-field="sc"><label>School <textarea name="school" maxlength="160" rows="2"></textarea></label></div>
            </fieldset>
            <fieldset>
                <legend>Subjects and artwork</legend>
                <div data-subjects></div>
                <div class="portrait-sheet-actions">
                    <button type="button" data-add>Add subject</button>
                    <button type="button" data-all-ai>Use AI for all</button>
                    <button type="button" data-all-auto>Use ready-made for all</button>
                </div>
            </fieldset>
            <label data-theme hidden>Shared AI art style (optional)
                <input name="theme" maxlength="240" placeholder="Pastel storybook animals">
            </label>
            <fieldset data-reference hidden>
                <legend>Character reference (optional)</legend>
                <label>Upload reference image <input name="reference" type="file" accept="image/jpeg,image/png,image/webp"></label>
                <p>Used for all subjects set to AI artwork. Choose one image with the character and border style you want.</p>
                <div class="portrait-reference-preview" data-reference-preview hidden>
                    <img alt="Selected character reference">
                    <button type="button" data-remove-reference>Remove reference</button>
                </div>
                <p data-reference-status aria-live="polite" hidden></p>
            </fieldset>
            <p data-ai-note hidden>All AI designs on this sheet use one free image attempt. You can mix AI and ready-made artwork.</p>
            <p role="status" aria-live="polite"></p>
            <div class="suite-ai-art-actions">
                <button type="button" data-close>Close</button>
                <button type="submit" class="p">Create A4 sheet</button>
            </div>
        </form>`;
    const form = dialog.querySelector('form');
    const list = dialog.querySelector('[data-subjects]');
    const add = dialog.querySelector('[data-add]');
    const status = dialog.querySelector('[role=status]');
    const theme = form.elements.theme;
    const referenceInput = form.elements.reference;
    const referencePreview = dialog.querySelector('[data-reference-preview]');
    const referencePicture = referencePreview.querySelector('img');
    const referenceStatus = dialog.querySelector('[data-reference-status]');
    const format = form.elements.format;
    const currentDesign = designs.find(design=>design.id===first.d);
    if (currentDesign) format.value = stickerTemplateOrientation(currentDesign.config);
    const availableDesigns = () => designs
        .filter(design => (design.product || 'name_sticker') === 'name_sticker' &&
            !design.config?.original && stickerTemplateOrientation(design.config) === format.value)
        .sort((a,b) => Number(Boolean(b.config?.fieldLayout))-Number(Boolean(a.config?.fieldLayout)));
    const generated = new WeakMap();
    const subjects = [];
    const fontOptions = fontChoices();
    const legacyFonts = new Map(fonts.filter(font => font.kind === 'legacy').map(font => [font.name,font]));
    const selectedEncodings = new Map();
    let allFont = '';
    let busy = false;
    let referenceUrl = '';
    let referenceTicket = 0;
    let preparingReference = false;

    function showReference(message='') {
        referencePreview.hidden = !referenceUrl;
        if (referenceUrl) referencePicture.src = referenceUrl;
        else referencePicture.removeAttribute('src');
        referenceStatus.hidden = !message;
        referenceStatus.textContent = message;
    }

    referenceInput.onchange = async () => {
        const file = referenceInput.files[0];
        if (!file) return;
        const ticket = ++referenceTicket;
        referenceUrl = '';
        preparingReference = true;
        showReference('Preparing reference image…');
        try {
            const url = await nsSuiteArt.prepareSubjectReference(file);
            if (ticket !== referenceTicket) return;
            referenceUrl = url;
            showReference();
        } catch (error) {
            if (ticket !== referenceTicket) return;
            referenceInput.value = '';
            showReference(error.message);
        } finally {
            if (ticket === referenceTicket) preparingReference = false;
        }
    };
    dialog.querySelector('[data-remove-reference]').onclick = () => {
        ++referenceTicket;
        preparingReference = false;
        referenceInput.value = '';
        referenceUrl = '';
        showReference();
        referenceInput.focus();
    };

    function textFont(input, initial) {
        const select = document.createElement('select');
        select.dataset.textFont = '';
        select.replaceChildren(...fontOptions.map(([name,label]) => new Option(label,name)));
        selectFontValue(select,initial);
        const apply = () => {input.style.fontFamily = fontStack(select.value,true);};
        input.spellcheck = false;
        select.addEventListener('change',apply);
        apply();
        return select;
    }

    const details = [['n','student','name'],['c','grade','grade'],['sc','school','school']].map(([key,name,label]) => {
        const input = form.elements[name];
        input.value = first[key] || '';
        const font = textFont(input,stickerLineFont(first,key));
        font.setAttribute('aria-label','Font for ' + label);
        form.querySelector('[data-field="'+key+'"]').append(font);
        return {key,input,font};
    });
    const fontAll = dialog.querySelector('[data-all-fonts]');
    fontAll.replaceChildren(new Option('Choose a font…',''),...fontOptions.map(([name,label]) => new Option(label,name)));
    fontAll.onchange = () => {
        if (!fontAll.value) return;
        allFont = fontAll.value;
        for (const select of form.querySelectorAll('[data-text-font]')) {
            select.value = allFont;
            select.dispatchEvent(new Event('change'));
        }
        fontAll.value = '';
    };

    function refresh() {
        for (const [index, subject] of subjects.entries()) {
            const {input,font,artwork,remove,aiTopic,encoding,encodingLabel,topicGroup} = subject;
            const number = index + 1;
            input.setAttribute('aria-label','Subject ' + number);
            font.setAttribute('aria-label','Font for subject ' + number);
            artwork.setAttribute('aria-label','Artwork for subject ' + number);
            remove.setAttribute('aria-label','Remove subject ' + number);
            aiTopic.setAttribute('aria-label','Subject for AI artwork ' + number + ' (English or Sinhala Unicode)');
            encoding.setAttribute('aria-label','Legacy encoding for subject ' + number);
            const legacyAI = artwork.value === 'ai' && legacyFonts.has(font.value) && Boolean(input.value.trim());
            topicGroup.hidden = !legacyAI;
            encodingLabel.hidden = Boolean(nsSinhalaLegacy.encodingFor(legacyFonts.get(font.value)));
            if (legacyAI && !subject.topicEdited) {
                aiTopic.value = nsSinhalaLegacy.toUnicode(input.value.trim(),encoding.value);
            }
            aiTopic.required = legacyAI;
        }
        add.disabled = subjects.length === maxSubjects;
        dialog.querySelector('[data-theme]').hidden = dialog.querySelector('[data-ai-note]').hidden = dialog.querySelector('[data-reference]').hidden =
            !subjects.some(entry => entry.artwork.value === 'ai');
    }

    function artworkOptions(select, preferred) {
        const choices = availableDesigns();
        select.replaceChildren(new Option('Automatic — different ready-made designs','auto'),
            new Option('Generate AI artwork for this subject','ai'),
            ...choices.map(design=>new Option(design.name,String(design.id))));
        select.value = [...select.options].some(option=>option.value===preferred) ? preferred : 'auto';
    }

    function addSubject(row = {}) {
        const entry = document.createElement('div');
        entry.className = 'portrait-subject';
        const input = document.createElement('input');
        input.placeholder = 'Subject';
        input.maxLength = 80;
        input.value = row.s || '';
        const font = textFont(input,allFont || stickerLineFont(row.s ? row : first,'s'));
        const text = document.createElement('div');
        text.className = 'portrait-subject-text';
        text.append(input,font);
        const artwork = document.createElement('select');
        artwork.dataset.artwork = '';
        artworkOptions(artwork,String(row.d));
        const topicGroup = document.createElement('div');
        topicGroup.className = 'portrait-ai-topic';
        const encodingLabel = document.createElement('label');
        encodingLabel.textContent = 'Legacy encoding for AI';
        const encoding = document.createElement('select');
        encoding.add(new Option('Choose the font encoding…',''));
        for (const [key,label] of nsSinhalaLegacy.options) encoding.add(new Option(label,key));
        encodingLabel.append(encoding);
        const topicLabel = document.createElement('label');
        topicLabel.textContent = 'Subject for AI artwork (English or Sinhala Unicode)';
        const aiTopic = document.createElement('input');
        aiTopic.maxLength = 80;
        aiTopic.placeholder = 'Auto-filled from supported legacy fonts';
        topicLabel.append(aiTopic);
        topicGroup.append(encodingLabel,topicLabel);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        const subject = {input,font,artwork,remove,aiTopic,encoding,encodingLabel,topicGroup,topicEdited:false};
        remove.onclick = () => {
            entry.remove();
            subjects.splice(subjects.indexOf(subject),1);
            if (!subjects.length) addSubject().focus();
            else {
                refresh();
                subjects.at(-1).input.focus();
            }
        };
        artwork.onchange = refresh;
        function resetTopic() {
            subject.topicEdited = false;
            refresh();
        }
        const fontEncoding = () => nsSinhalaLegacy.encodingFor(legacyFonts.get(font.value)) ||
            selectedEncodings.get(font.value) || '';
        encoding.value = fontEncoding();
        font.addEventListener('change',() => {
            encoding.value = fontEncoding();
            resetTopic();
        });
        encoding.onchange = () => {
            selectedEncodings.set(font.value,encoding.value);
            for (const other of subjects) {
                if (other.font.value !== font.value) continue;
                other.encoding.value = encoding.value;
            }
            resetTopic();
        };
        input.addEventListener('input',resetTopic);
        aiTopic.addEventListener('input',() => {subject.topicEdited = Boolean(aiTopic.value);});
        entry.append(text,artwork,remove,topicGroup);
        subjects.push(subject);
        list.append(entry);
        refresh();
        return input;
    }

    const sameStudent = rows.filter(row => row.s?.trim() && ['n','c','sc'].every(key => row[key] === first[key]));
    for (const row of sameStudent.slice(0,maxSubjects)) addSubject(row);
    while (subjects.length < 3) addSubject();
    format.onchange = () => {
        for (const {artwork} of subjects) artworkOptions(artwork,artwork.value);
        refresh();
    };
    add.onclick = () => addSubject().focus();
    function chooseAll(choice) {
        for (const entry of subjects) entry.artwork.value = choice;
        refresh();
    }
    dialog.querySelector('[data-all-ai]').onclick = () => chooseAll('ai');
    dialog.querySelector('[data-all-auto]').onclick = () => chooseAll('auto');
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('close',() => dialog.remove(),{once:true});
    dialog.addEventListener('cancel',event => {if (busy) event.preventDefault();});

    function setBusy(value) {
        busy = value;
        for (const control of form.querySelectorAll('button,input,select,textarea')) control.disabled = value;
        if (!value) refresh();
    }

    async function saveAI(items,orientation) {
        if (!items.length) return;
        const payload = items.map(item => ({
            name: item.topic.slice(0,48) + (orientation==='portrait'?' · Portrait ':' · Landscape ') + item.number,
            product: 'name_sticker',
            config: (orientation==='portrait'?generatedPortraitStickerConfig:generatedLandscapeStickerConfig)(item.art.dataUrl),
            is_public: false,
            owner: me.id
        }));
        const {data,error} = await sb.from('designs').insert(payload).select('id,name');
        if (error || data?.length !== payload.length) throw new Error('Could not save the private artwork. Try creating the sheet again.');
        const ids = new Map(data.map(record => [record.name,record.id]));
        for (const [index,item] of items.entries()) {
            item.id = ids.get(payload[index].name);
            designs.push({...payload[index],id:item.id});
        }
    }

    form.onsubmit = async event => {
        event.preventDefault();
        if (busy) return;
        const student = Object.fromEntries(details.map(({key,input}) => [key,input.value.trim()]));
        const sharedFonts = Object.fromEntries(details.map(({key,font}) => [key,font.value]));
        const style = theme.value.trim();
        const orientation = format.value;
        const items = subjects.map(entry => {
            const subject = entry.input.value.trim();
            return {entry,subject,choice:entry.artwork.value,font:entry.font.value,
                topic:entry.topicGroup.hidden ? subject : entry.aiTopic.value.trim()};
        }).filter(item => item.subject);
        if (!student.n || !items.length) {
            status.textContent = student.n ? 'Enter at least one subject.' : 'Enter the student name.';
            (student.n ? subjects[0].input : form.elements.student).focus();
            return;
        }
        const missingTopic = items.find(item => item.choice === 'ai' && (!item.topic || item.topic.length > 80));
        if (missingTopic) {
            status.textContent = 'Enter an AI subject name of up to 80 characters in English or Sinhala Unicode.';
            missingTopic.entry.aiTopic.focus();
            return;
        }
        if (preparingReference && items.some(item => item.choice === 'ai')) {
            status.textContent = 'Wait for the reference preview before creating the sheet.';
            return;
        }
        const reference = referenceUrl;
        const reserved = new Set(items.filter(item => !['auto','ai'].includes(item.choice)).map(item => Number(item.choice)));
        const available = availableDesigns().filter(design => design.builtin && !reserved.has(design.id));
        for (const [index,item] of items.entries()) {
            item.number = index + 1;
            if (item.choice === 'ai') {
                const cached = generated.get(item.entry);
                if (cached?.topic === item.topic && cached.style === style && cached.orientation === orientation && cached.reference === reference)
                    item.art = cached.art;
            } else {
                item.id = item.choice === 'auto' ? available.shift()?.id : Number(item.choice);
            }
        }
        if (items.some(item => item.choice !== 'ai' && item.id == null)) {
            status.textContent = 'Choose an artwork design for each subject.';
            return;
        }
        setBusy(true);
        try {
            if ((rows.length > 1 || rows.some(row => row.d !== -1 || ['n','c','s','sc'].some(key => row[key]?.trim()) || row.extra?.length)) &&
                !await nsConfirm('Replace the current sticker rows with this subject sheet? You can use Undo in the editor.')) return;

            const pending = items.filter(item => item.choice === 'ai' && !item.art);
            if (pending.length) {
                status.textContent = `Generating ${pending.length} subject ${pending.length===1?'design':'designs'} in one request…`;
                const artwork = await nsSuiteArt.generateSubjectSheet(pending.map(item => item.topic),style,orientation,reference);
                for (const [index,item] of pending.entries()) {
                    item.art = artwork[index];
                    generated.set(item.entry,{topic:item.topic,style,orientation,reference,art:item.art});
                }
            }
            await saveAI(items.filter(item => item.choice === 'ai'),orientation);

            window.dispatchEvent(new Event('ns-edit-completed'));
            const state = nsStudioProjectState.snapshot('name_sticker');
            state.rows = items.map(item => ({...student,s:item.subject,d:item.id,q:1,
                style:{lineFonts:{...sharedFonts,s:item.font},...(orientation==='portrait'?{stackedPortrait:true}:{})}}));
            const [sw,sh] = orientation==='portrait'?['60','75']:['90','45'];
            Object.assign(state.controls,{paper:'210,297',ori:'Portrait',sw,sh,mg:'8',gp:'3',fp:false,ratioLock:true});
            nsStudioProjectState.restore('name_sticker',state,true);
            window.dispatchEvent(new Event('ns-edit-completed'));
            dialog.close();
            nsNotify('Your A4 sticker sheet is ready. Choose Print or Save PDF.');
        } catch (error) {
            status.textContent = error.message || 'Could not create the sticker sheet. Try again.';
        } finally {setBusy(false);}
    };
    document.body.append(dialog);
    dialog.showModal();
}
