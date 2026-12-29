'use strict';

function openPortraitStickerSheet() {
    const maxSubjects = 9;
    const portraitDesigns = designs.filter(design => design.product === 'name_sticker' &&
        design.config?.fieldLayout && design.config.aspect === 60 / 75);
    const builtins = portraitDesigns.filter(design => design.builtin);
    const first = selected.rows || rows[0] || {};
    const dialog = document.createElement('dialog');
    dialog.className = 'studio-dialog suite-ai-art portrait-sheet';
    dialog.setAttribute('aria-labelledby','portrait-sheet-title');
    dialog.innerHTML = `
        <form>
            <h2 id="portrait-sheet-title">Portrait subject sheet</h2>
            <p>Enter student details once. Create up to nine different stickers on one A4 page.</p>
            <fieldset class="portrait-sheet-details">
                <legend>Student details</legend>
                <label>Name <input name="student" maxlength="160" required></label>
                <label>Grade <input name="grade" maxlength="80"></label>
                <label>School <input name="school" maxlength="160"></label>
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
            <p data-ai-note hidden>Each AI design uses one attempt from the free image allowance. Mix AI and ready-made designs to fill a sheet.</p>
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
    const generated = new WeakMap();
    const inputs = () => [...list.querySelectorAll('.portrait-subject')];
    let busy = false;

    function refresh() {
        const entries = inputs();
        for (const [index, entry] of entries.entries()) {
            entry.querySelector('input').setAttribute('aria-label','Subject ' + (index + 1));
            entry.querySelector('select').setAttribute('aria-label','Artwork for subject ' + (index + 1));
            entry.querySelector('button').setAttribute('aria-label','Remove subject ' + (index + 1));
        }
        add.disabled = entries.length === maxSubjects;
        dialog.querySelector('[data-theme]').hidden = dialog.querySelector('[data-ai-note]').hidden =
            !entries.some(entry => entry.querySelector('select').value === 'ai');
    }

    function addSubject(row = {}) {
        const entry = document.createElement('div');
        entry.className = 'portrait-subject';
        const input = document.createElement('input');
        input.placeholder = 'Subject';
        input.maxLength = 80;
        input.value = row.s || '';
        const select = document.createElement('select');
        select.add(new Option('Automatic — different ready-made designs','auto'));
        select.add(new Option('Generate AI artwork for this subject','ai'));
        for (const design of portraitDesigns) select.add(new Option(design.name,String(design.id)));
        if (portraitDesigns.some(design => design.id === row.d)) select.value = String(row.d);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        remove.onclick = () => {
            entry.remove();
            if (!inputs().length) addSubject().focus();
            else {
                refresh();
                list.lastElementChild.querySelector('input').focus();
            }
        };
        select.onchange = refresh;
        entry.append(input,select,remove);
        list.append(entry);
        refresh();
        return input;
    }

    form.elements.student.value = first.n || '';
    form.elements.grade.value = first.c || '';
    form.elements.school.value = first.sc || '';
    const sameStudent = rows.filter(row => row.s?.trim() && ['n','c','sc'].every(key => row[key] === first[key]));
    for (const row of sameStudent.slice(0,maxSubjects)) addSubject(row);
    while (inputs().length < 3) addSubject();
    add.onclick = () => addSubject().focus();
    function chooseAll(choice) {
        for (const entry of inputs()) entry.querySelector('select').value = choice;
        refresh();
    }
    dialog.querySelector('[data-all-ai]').onclick = () => chooseAll('ai');
    dialog.querySelector('[data-all-auto]').onclick = () => chooseAll('auto');
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('close',() => dialog.remove(),{once:true});
    dialog.addEventListener('cancel',event => {if (busy) event.preventDefault();});

    function setBusy(value) {
        busy = value;
        for (const control of form.querySelectorAll('button,input,select')) control.disabled = value;
        if (!value) refresh();
    }

    async function saveAI(items) {
        if (!items.length) return;
        const payload = items.map(item => ({
            name: item.subject.slice(0,48) + ' · Portrait ' + item.number,
            product: 'name_sticker',
            config: portraitStickerConfig(item.art.dataUrl),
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
        const student = form.elements.student.value.trim();
        const grade = form.elements.grade.value.trim();
        const school = form.elements.school.value.trim();
        const style = theme.value.trim();
        const items = inputs().map(entry => ({
            entry, subject: entry.querySelector('input').value.trim(), choice: entry.querySelector('select').value
        })).filter(item => item.subject);
        if (!student || !items.length) {
            status.textContent = student ? 'Enter at least one subject.' : 'Enter the student name.';
            (student ? inputs()[0].querySelector('input') : form.elements.student).focus();
            return;
        }
        const reserved = new Set(items.filter(item => !['auto','ai'].includes(item.choice)).map(item => Number(item.choice)));
        const available = builtins.filter(design => !reserved.has(design.id));
        for (const [index,item] of items.entries()) {
            item.number = index + 1;
            if (item.choice === 'ai') {
                item.prompt = 'Create original school sticker artwork for the subject “' + item.subject + '”.' +
                    (style ? ' Art style: ' + style : '');
                const cached = generated.get(item.entry);
                if (cached?.prompt === item.prompt) item.art = cached.art;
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
                !await nsConfirm('Replace the current sticker rows with this portrait sheet? You can use Undo in the editor.')) return;

            const pending = items.filter(item => item.choice === 'ai' && !item.art);
            if (pending.length) {
                status.textContent = 'Checking the free AI allowance…';
                const service = await nsSuiteArt.portraitStatus();
                if (!service?.free) throw new Error('Free AI is unavailable. Choose ready-made designs for those subjects.');
                if (!service.quota) throw new Error('Could not check AI attempts. Try again or choose ready-made designs.');
                const remaining = Math.min(service.quota.accountRemaining,service.quota.sharedRemaining);
                if (pending.length > remaining) throw new Error(`AI attempts left: ${remaining}. You selected ${pending.length} new AI designs. Choose ready-made artwork for some subjects.`);
                for (const [index,item] of pending.entries()) {
                    status.textContent = `Generating artwork for ${item.subject} (${index+1} of ${pending.length})…`;
                    try {item.art = await nsSuiteArt.generatePortrait(item.prompt,'free');}
                    catch (error) {throw new Error(`${item.subject} — ${error.message} Completed designs are ready to reuse in this dialog.`);}
                    generated.set(item.entry,{prompt:item.prompt,art:item.art});
                }
            }
            await saveAI(items.filter(item => item.choice === 'ai'));

            window.dispatchEvent(new Event('ns-edit-completed'));
            const state = nsStudioProjectState.snapshot('name_sticker');
            state.rows = items.map(item => ({n:student,c:grade,sc:school,s:item.subject,d:item.id,q:1}));
            Object.assign(state.controls,{paper:'210,297',ori:'Portrait',sw:'60',sh:'75',mg:'8',gp:'3',fp:false});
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
