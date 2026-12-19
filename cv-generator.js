'use strict';

(() => {
    const opener = document.getElementById('cv-generate');
    const dialog = document.getElementById('cv-generator');
    const form = dialog.querySelector('form');
    const fields = form.elements;
    const draft = dialog.querySelector('.cv-draft-stage');
    const status = dialog.querySelector('[role=status]');
    const ai = dialog.querySelector('#cv-ai-summary');
    const basicFields = dialog.querySelector('.cv-main-fields');
    const buildButton = dialog.querySelector('#cv-build-draft');
    let previousCV, request;
    const undo = document.getElementById('cv-undo-generate');

    function facts() {
        return Object.fromEntries(['name','title','contact','profile','experience','education','skills','certifications','languages']
            .map(key => [key, fields.namedItem(key).value.trim()]));
    }
    const sections = [
        ['experience','Work Experience'], ['education','Education'], ['skills','Skills'],
        ['certifications','Certifications'], ['languages','Languages']
    ];
    function makeDraft(input) {
        const {name,title,contact} = input;
        const summary = fields.namedItem('summary').value.trim();
        const result = {name,title,contact,photo:'',sections:[]};
        // Preserve user-entered facts as written. Only the optional profile summary may be rewritten.
        if (summary) result.sections.push({title:'Professional Summary',lines:[{text:summary}]});
        for (const [key, heading] of sections) {
            const lines = input[key].split(/\r?\n/u).map(text => text.trim()).filter(Boolean);
            if (lines.length) result.sections.push({title:heading,lines:lines.map(text => ({text,bullet:key==='skills'}))});
        }
        return result;
    }
    function renderDraft() {
        const preview = dialog.querySelector('.cv-draft-preview');
        preview.replaceChildren();
        const output = makeDraft(facts());
        function add(parent, tag, text) {
            const element = document.createElement(tag);
            element.textContent = text;
            parent.append(element);
        }
        add(preview,'h3',output.name);
        [output.title,output.contact].filter(Boolean).forEach(text => add(preview,'p',text));
        for (const section of output.sections) {
            add(preview,'h4',section.title);
            for (const line of section.lines) add(preview,'p',(line.bullet?'• ':'')+line.text);
        }
    }
    opener.addEventListener('click', () => {
        if (dialog.open) return;
        request?.abort();
        form.reset();
        status.textContent = '';
        draft.hidden = true;
        basicFields.hidden = buildButton.hidden = false;
        const existing = cvCloud.get().data;
        fields.namedItem('name').value = existing.name === 'Your Name' ? '' : existing.name || '';
        dialog.showModal();
    });
    form.addEventListener('submit', event => {
        event.preventDefault();
        if (buildButton.hidden) return;
        const input = facts();
        if (!input.name || !input.title) {
            status.textContent = 'Enter a name and a target job title.';
            fields.namedItem(input.name?'title':'name').focus();
            return;
        }
        const summary = fields.namedItem('summary');
        if (draft.hidden) summary.value = input.profile;
        draft.hidden = false;
        basicFields.hidden = buildButton.hidden = true;
        renderDraft();
        updateAI(input);
        dialog.querySelector('#cv-draft-heading').focus();
    });
    dialog.querySelector('#cv-edit-details').addEventListener('click', () => {
        request?.abort();
        draft.hidden = true;
        basicFields.hidden = buildButton.hidden = false;
        status.textContent = '';
        fields.namedItem('name').focus();
    });
    fields.namedItem('summary').addEventListener('input', renderDraft);
    function aiSource(input) {
        const pairs = [['profile','Profile notes'],...sections];
        return pairs.filter(([key]) => input[key]).map(([key, heading]) => heading+': '+input[key]).join('\n');
    }
    async function updateAI(input) {
        ai.disabled = true;
        const model = globalThis.LanguageModel;
        if (!aiSource(input)) {
            status.textContent = 'Add profile notes, experience, education or skills to use AI.';
            return;
        }
        try {
            const availability = await model?.availability();
            if (draft.hidden || !dialog.open) return;
            ai.disabled = !['available','downloadable','downloading'].includes(availability);
            status.textContent = ai.disabled ? 'Built-in AI is unavailable. You can edit the summary yourself.' : '';
        } catch {
            status.textContent = 'AI availability could not be checked. The editable draft is ready.';
        }
    }
    ai.addEventListener('click', async () => {
        const input = facts();
        const source = aiSource(input);
        const model = globalThis.LanguageModel;
        if (!model || !source || draft.hidden) return;
        const controller = new AbortController();
        request?.abort();
        request = controller;
        ai.disabled = true;
        fields.namedItem('summary').readOnly = true;
        status.textContent = 'Preparing on-device AI…';
        let session;
        try {
            session = await model.create({signal:controller.signal, monitor(monitor) {
                monitor.addEventListener('downloadprogress', event => {
                    if (!controller.signal.aborted) status.textContent = 'Downloading the browser model… '+Math.round(event.loaded*100)+'%';
                });
            }});
            status.textContent = 'Drafting a profile summary…';
            const answer = (await session.prompt(
                'Write a short, factual professional profile in English (up to 65 words) for the target role below. Use only facts stated by the candidate, and do not add employers, qualifications, dates, achievements, metrics, or years of experience. If the target role is aspirational, do not claim experience in it. Return only the summary, without a title or markdown.\nTarget role: '+input.title+'\nCandidate facts:\n'+source.slice(0,4200),
                {signal:controller.signal}
            )).trim();
            if (controller.signal.aborted) return;
            if (!answer || answer.length > 600) throw new Error('Invalid summary');
            fields.namedItem('summary').value = answer;
            renderDraft();
            status.textContent = 'Review the AI wording for accuracy before using this draft.';
        } catch {
            if (!controller.signal.aborted) status.textContent = 'AI could not finish the summary. You can edit it yourself.';
        } finally {
            session?.destroy();
            if (request===controller) {
                request = null;
                fields.namedItem('summary').readOnly = false;
                if (!controller.signal.aborted) ai.disabled = false;
            }
        }
    });
    dialog.querySelector('#cv-use-draft').addEventListener('click', () => {
        if (draft.hidden || !form.reportValidity()) return;
        const input = facts();
        if (!input.name || !input.title) return;
        previousCV = structuredClone(cvCloud.get());
        cvCloud.set({data:makeDraft(input),settings:previousCV.settings});
        undo.hidden = false;
        dialog.close();
    });
    undo.addEventListener('click', async () => {
        if (!previousCV || !(await nsConfirm('Restore the previous CV and discard this draft?'))) return;
        cvCloud.set(previousCV);
        previousCV = null;
        undo.hidden = true;
    });
    dialog.querySelector('#cv-generator-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => request?.abort());
})();
