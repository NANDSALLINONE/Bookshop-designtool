'use strict';

(() => {
    const ui = document.querySelector('.ui');
    const nav = $('nav');
    const context = $('suite-context');
    const labels = {
        home: 'Home', name_sticker: 'Name Stickers', cover: 'Cover Pages', shapes: 'Shapes Print',
        cv: 'CV Editor', paper: 'Paper Studio', ocr: 'Image to text', education: 'Educational Pictures',
        dsn: 'Template Library', pos: 'Point of Sale', fnt: 'Fonts', usr: 'Users'
    };
    const icons = {
        home: '⌂', design: '✎', pos: '▣', name_sticker: '▱', cover: '▤', shapes: '◇',
        cv: '▧', paper: '¶', ocr: '▤', education: '▨', dsn: '⊞', dictionary: '▥', fnt: 'Aa', usr: '♙', 'suite-logout': '↪'
    };
    function element(tag, cls, text) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text) el.textContent = text;
        return el;
    }
    function button(label, fn, cls) {
        const control = element('button', cls, label);
        control.type = 'button';
        control.onclick = fn;
        return control;
    }
    const collapse = button('☰', () => setCollapsed(!ui.classList.contains('nav-collapsed')), 'sidebar-toggle');
    collapse.setAttribute('aria-controls', 'nav');
    ui.querySelector('.brand').prepend(collapse);
    function setCollapsed(on) {
        ui.classList.toggle('nav-collapsed', on);
        collapse.setAttribute('aria-expanded', String(!on));
        collapse.setAttribute('aria-label', on ? 'Expand sidebar' : 'Collapse sidebar');
        collapse.title = collapse.getAttribute('aria-label');
    }
    setCollapsed(matchMedia('(max-width: 1040px)').matches);

    function decorateNav() {
        for (const b of nav.querySelectorAll('button')) {
            if (b.querySelector('.nav-icon')) continue;
            const key = b.dataset.module || b.id.replace(/^t-/, '');
            if (!(key in icons)) continue;
            const label = b.textContent;
            const icon = element('span', 'nav-icon', icons[key]);
            icon.setAttribute('aria-hidden', 'true');
            b.title = label;
            b.replaceChildren(icon, element('span', 'nav-label', label));
        }
    }

    const editors = {};
    function details(title, id) {
        const wrapper = element('details', 'property-details');
        const content = element('div', 'property-fields');
        if (id) content.id = id;
        wrapper.append(element('summary', '', title), content);
        return [wrapper, content];
    }
    function configureEditor(view, kind, title) {
        const section = $('v-' + view);
        const work = section.querySelector('.work-area');
        const settings = section.querySelector('.settings-panel');
        const side = section.querySelector('.page-settings');
        const entry = side.querySelector('.entry-panel');
        const toolbar = element('div', 'editor-toolbar');
        const heading = element('h1', '', title);
        const tools = element('div', 'editor-actions');
        const undo = button('Undo', () => step(-1));
        const redo = button('Redo', () => step(1));
        const focus = button('Hide properties', () => toggleFocus(!section.classList.contains('focus-mode')));
        undo.dataset.toolIcon = 'undo';
        redo.dataset.toolIcon = 'redo';
        focus.dataset.toolIcon = 'properties';
        focus.setAttribute('aria-pressed', 'false');
        function toggleFocus(on) {
            section.classList.toggle('focus-mode', on);
            side.inert = on;
            focus.textContent = on ? 'Show properties' : 'Hide properties';
            focus.setAttribute('aria-pressed', String(on));
            closePick();
        }
        tools.append(undo, redo, focus);
        toolbar.append(heading, tools);
        tools.setAttribute('role','group');
        tools.setAttribute('aria-label','Preview and output actions');
        section.prepend(toolbar);

        const titleBar = element('div', 'property-title');
        titleBar.append(element('h2', '', 'Properties'));
        const tablist = element('div', 'property-tabs');
        tablist.setAttribute('role', 'tablist');
        tablist.setAttribute('aria-label', 'Properties');
        const scroll = element('div', 'property-scroll');
        scroll.tabIndex = 0;
        const tabs = {};
        const panes = {};
        const names = ['Content', 'Layout', 'Typography', 'Effects'];
        function show(name, moveFocus = false) {
            closePick();
            for (const key of names) {
                tabs[key].setAttribute('aria-selected', String(key === name));
                tabs[key].tabIndex = key === name ? 0 : -1;
                panes[key].hidden = key !== name;
            }
            scroll.scrollTop = 0;
            if (moveFocus) tabs[name].focus();
        }
        for (const [i, name] of names.entries()) {
            const tab = button(name, () => show(name));
            tab.id = view + '-property-tab-' + i;
            tab.setAttribute('role', 'tab');
            const panel = element('div', 'property-pane');
            panel.id = view + '-property-pane-' + i;
            panel.setAttribute('role', 'tabpanel');
            panel.setAttribute('aria-labelledby', tab.id);
            tab.setAttribute('aria-controls', panel.id);
            tab.onkeydown = e => {
                const next = {ArrowLeft:(i+3)%4, ArrowRight:(i+1)%4, Home:0, End:3}[e.key];
                if (next === undefined) return;
                e.preventDefault();
                show(names[next], true);
            };
            tabs[name] = tab;
            panes[name] = panel;
            tablist.append(tab);
            scroll.append(panel);
        }

        const fields = [...settings.querySelector('.g').children];
        const scopePanel = settings.querySelector('.scope-panel');
        const scopeHost = element('div', 'property-scope');
        scopeHost.append(scopePanel);
        const actionBar = entry.querySelector('.action-bar');
        const status = $(kind === 'rows' ? 'info' : 'sinfo');
        status.setAttribute('role', 'status');
        work.append(status);
        const actionIcons = {
            "addRow()":'add', "addShape()":'add',
            "duplicateLast('rows')":'duplicate', "duplicateLast('shapeRows')":'duplicate',
            "nsBusy(this,gen,'info')":'generate', "nsBusy(this,genShapes,'sinfo')":'generate',
            "print()":'print', "savePdf()":'pdf', "savePdfShapes()":'pdf',
            "openShapeReprint()":'reprint', "openShapeCalibration()":'calibrate'
        };
        for (const b of actionBar.querySelectorAll('button:not([hidden])')) {
            if (b.textContent === 'Clear all') continue;
            const handler = b.getAttribute('onclick');
            if (actionIcons[handler]) b.dataset.toolIcon = actionIcons[handler];
            if (handler === 'print()') b.onclick = () => printDesignPages(kind,b);
            tools.append(b);
        }
        entry.querySelector('h3').remove();
        const changeFonts = button('Change fonts', () => show('Typography', true));
        if (kind === 'rows') {
            const subjectSize = element('input');
            subjectSize.id = 'sticker-subject-size';
            subjectSize.type = 'number';
            subjectSize.min = '.5';
            subjectSize.max = '200';
            subjectSize.step = 'any';
            subjectSize.dataset.x = '';
            subjectSize.onchange = () => {
                if (subjectSize.validity.valid) updateStickerLineStyle('s', 'size', subjectSize.value);
                else paintLineFontControls();
            };
            const subjectLabel = element('label', '', 'Subject size (pt)');
            subjectLabel.append(subjectSize);
            panes.Content.append(subjectLabel);
        }
        function editPrintedLabelFont(key = 'all') {
            if (!schoolLabelSettings()) return;
            $('school-format-part').value = 'caption';
            $('school-format-field').value = key;
            $('school-field-formatting').parentElement.open = true;
            paintSchoolFieldControls();
            show('Typography');
            $('school-format-font').focus();
        }
        panes.Content.append(changeFonts, entry);
        const fontHelp = element('small', '', 'For Sinhala Unicode, use Noto Sans Sinhala. For legacy text, select the font used to type it.');
        const fontStatus = element('small', 'font-catalog-status');
        fontStatus.setAttribute('role', 'status');
        fontStatus.hidden = true;
        panes.Typography.append(fontHelp, fontStatus);
        if (kind === 'rows') {
            const [panel, lineFonts] = details('Font and style by line', 'sticker-line-fonts');
            panel.open = true;
            const help = element('small', '', 'These controls style the entered text on the right. Use School field formatting to style the printed labels.');
            help.id = 'sticker-line-format-help';
            help.hidden = true;
            lineFonts.append(help);
            for (const key of stickerLineKeys) {
                const line = element('fieldset', 'sticker-line-format');
                const legend = element('legend');
                const label = element('label');
                label.textContent = 'Font';
                const select = element('select');
                select.id = 'sticker-line-font-' + key;
                select.dataset.lineFont = key;
                select.onchange = () => updateStickerLineStyle(key, 'font', select.value);
                label.append(select);
                const sizeLabel = element('label', '', 'Size (pt)');
                const size = element('input');
                size.type = 'number';
                size.dataset.x = '';
                size.min = '.5';
                size.max = '200';
                size.step = 'any';
                size.onchange = () => {
                    if (!size.validity.valid) paintLineFontControls();
                    else updateStickerLineStyle(key, 'size', size.value);
                };
                sizeLabel.append(size);
                const toggles = element('div', 'fmtbar');
                for (const [prop,title] of [['bold','Bold'],['italic','Italic'],['underline','Underline']]) {
                    const toggle = button(title[0], () => updateStickerLineStyle(key, prop, toggle.getAttribute('aria-pressed') !== 'true'));
                    toggle.title = title;
                    toggle.dataset.lineStyle = prop;
                    toggles.append(toggle);
                }
                line.append(legend, label, sizeLabel, toggles);
                lineFonts.append(line);
            }
            panes.Typography.append(panel);
        }
        if (kind === 'rows') {
            const format = element('div', 'property-fields');
            format.id = 'sticker-format-settings';
            function addSelect(host, id, title, options, onChange) {
                const label = element('label', '', title);
                const select = element('select');
                select.id = id;
                select.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
                select.onchange = onChange;
                label.append(select);
                host.append(label);
            }
            function refreshStickerFormat() {
                renderRows();
                if ($('pages').children.length) gen();
            }
            addSelect(format, 'sticker-format', 'Sticker format', [
                ['standard', 'Standard text'], ['school', 'School label (aligned fields)']
            ], refreshStickerFormat);
            const options = element('div', 'property-fields');
            options.id = 'sticker-label-options';
            options.hidden = true;
            const sheetDefaults = element('div', 'property-fields');
            sheetDefaults.id = 'school-sheet-defaults';
            addSelect(sheetDefaults, 'sticker-label-language', 'Sheet default label language',
                schoolLabelLanguageOptions, refreshStickerFormat);
            addSelect(sheetDefaults, 'sticker-label-separator', 'Sheet default separator',
                schoolLabelSeparatorOptions, refreshStickerFormat);
            const rowOptions = element('div', 'property-fields');
            rowOptions.id = 'school-selected-row-options';
            rowOptions.hidden = true;
            options.append(sheetDefaults,rowOptions);
            for (const [id,title] of Object.entries(schoolLabelGapControls)) {
                const label = element('label', '', title);
                const gap = element('input');
                gap.id = id;
                gap.type = 'number';
                gap.min = '0';
                gap.step = 'any';
                gap.placeholder = 'Auto';
                gap.onchange = () => {
                    if (!gap.validity.valid) gap.value = '';
                    if ($('pages').children.length) gen();
                };
                label.append(gap);
                options.append(label);
            }
            options.append(button('Edit printed label fonts', () => editPrintedLabelFont()));
            format.append(options);
            panes.Content.prepend(format);
            const [schoolPanel, schoolFields] = details('School field formatting', 'school-field-formatting');
            schoolPanel.open = true;
            schoolPanel.hidden = true;
            addSelect(schoolFields, 'school-format-field', 'Field', [], paintSchoolFieldControls);
            addSelect(schoolFields, 'school-format-part', 'Format', [
                ['caption', 'Printed label on the left'], ['value', 'Entered text on the right']
            ], paintSchoolFieldControls);
            addSelect(schoolFields, 'school-format-font', 'Font', [],
                event => changeSchoolFieldStyle('font',event.target.value));
            const size = element('input');
            size.id = 'school-format-size';
            size.type = 'number';
            size.min = '.5';
            size.max = '200';
            size.step = 'any';
            size.placeholder = 'Inherited';
            size.onchange = () => changeSchoolFieldStyle('size',size.value);
            const sizeLabel = element('label', '', 'Size (pt)');
            sizeLabel.append(size);
            schoolFields.append(sizeLabel);
            const toggles = element('div', 'fmtbar');
            for (const [prop,caption] of [['bold','Bold'],['italic','Italic'],['underline','Underline']]) {
                const toggle = button(caption, () => changeSchoolFieldStyle(prop,toggle.getAttribute('aria-pressed') !== 'true'));
                toggle.dataset.schoolStyle = prop;
                toggles.append(toggle);
            }
            const color = element('input');
            color.id = 'school-format-color';
            color.type = 'color';
            color.onchange = () => changeSchoolFieldStyle('color',color.value);
            const colorLabel = element('label', '', 'Text colour');
            colorLabel.append(color);
            const fieldDetails = element('div', 'property-fields');
            fieldDetails.id = 'school-format-details';
            fieldDetails.append(toggles,colorLabel,button('Reset field formatting', () => changeSchoolFieldStyle('reset')));
            schoolFields.append(fieldDetails);
            panes.Typography.querySelector('#sticker-line-fonts').parentElement.after(schoolPanel);
            const [optional] = details('Optional text lines', 'optional-line-settings');
            panes.Content.append(optional);
            const [templates, templateFields] = details('Apply templates to all rows');
            templateFields.append(...fields.filter(f => f.matches('button') || f.querySelector('#dselb,#catFilter,#randomMode,#dfl')));
            panes.Content.append(templates);
            const [safeArea] = details('Smart text safe area', 'safe-area-settings');
            panes.Layout.append(safeArea);
        } else {
            const reset = button('Reset selected row placement', () => {
                const row = shapeRows[+entry.querySelector('.vertical-editor').dataset.row];
                if (!row) return;
                delete row.positions;
                genShapes();
            });
            panes.Layout.append(reset);
        }
        const paper = side.querySelector('.g');
        panes.Layout.prepend(paper);
        if (kind === 'rows') {
            const packingControls = element('div', 'property-fields');
            const fullPage = paper.querySelector('#fp');
            const label = element('label', '', 'Page packing');
            const packing = element('select');
            packing.id = 'sticker-packing';
            packing.append(new Option('Keep size · center on page','center'),
                new Option('Keep size · start at margins','margin'),
                new Option('Fit all stickers on one page','one'));
            label.append(packing);
            packing.onchange = () => {
                if (packing.value === 'one') fullPage.checked = false;
                gen();
            };
            fullPage.addEventListener('change',() => {
                if (fullPage.checked && packing.value === 'one') packing.value = 'center';
            });
            const orientation = button('Best orientation at current size',useBestStickerOrientation);
            packingControls.append(label,orientation);
            const dpiLabel = element('label', '', 'Save PDF quality');
            const dpi = element('select');
            dpi.id = 'sticker-pdf-dpi';
            dpi.setAttribute('aria-label','Save PDF quality');
            dpi.append(new Option('Standard','standard'),new Option('High quality · 300 DPI','300'));
            dpiLabel.append(dpi);
            paper.after(packingControls);
            packingControls.after(dpiLabel);
            window.addEventListener('ns-workspace',() => {packingControls.hidden=mode!=='name_sticker';});
        }
        const measurements = kind === 'rows'
            ? {sw:'Sticker width',sh:'Sticker height',mg:'Margin',gp:'Gap'}
            : {smg:'Margin',sgp:'Horizontal gap',sgpy:'Vertical gap'};
        for (const [id,name] of Object.entries(measurements)) {
            const source = paper.querySelector('#'+id);
            const caption = element('span');
            source.parentElement.firstChild.replaceWith(caption);
            bindEditingMeasurement(source,name,caption);
        }
        for (const id of groups[kind]) {
            const format = $('fmt-' + id);
            const fx = $('fx-' + id);
            const label = id === 'name' ? 'Name' : id === 'other' ? 'Other lines' : 'Shape & text';
            fx.querySelector('summary').textContent = label + ' effects';
            panes.Effects.append(fx);
            const ids = id === 'name' ? ['f1','s1'] : id === 'other' ? ['f2','s2'] : ['sf','sfs'];
            format.querySelector('strong').after(...ids.map(field => $(field).closest('label')));
            panes.Typography.append(format);
        }
        side.replaceChildren(titleBar, tablist, scopeHost, scroll);
        side.setAttribute('aria-label', 'Properties');
        settings.remove();
        show('Content');
        const box = $(kind === 'rows' ? 'pages' : 'spages');
        box.dataset.empty = kind === 'rows' ? 'Enter sticker details, then select Generate.' : 'Set your shape details, then select Generate.';
        const tip = element('p', 'canvas-tip', kind === 'rows'
            ? 'Select a text area to move or resize it.'
            : 'Drag a shape to position that copy. Resize changes all copies of its row.');
        work.querySelector('.zoom-bar').append(tip);
        const editor = {section, side, heading, undo, redo, box, kind, show, toggleFocus, changeFonts,
            editPrintedLabelFont, actions:tools};
        editors[view] = editor;
        return editor;
    }
    configureEditor('des', 'rows', 'Name Stickers');
    configureEditor('shp', 'shapeRows', 'Shapes Print');
    paintLineFontControls();
    nsLayoutEditor();
    const art= $('v-dsn').querySelector('fieldset');
    const artControls=details('Advanced artwork editor');
    art.replaceWith(artControls[0]);
    artControls[1].append(art);
    art.querySelector('legend').remove();

    const loginButton = $('login').querySelector('button.p');
    for (const id of ['em','pw']) $(id).addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.isComposing) loginButton.click();
    });
    $('project-actions').addEventListener('click', () => $('project-menu').open = false);
    document.addEventListener('click', e => {
        if (!$('project-menu').contains(e.target)) $('project-menu').open = false;
    });

    // Each product retains its draft while navigating. Saved projects use the same
    // existing JSON payload with optional V8 fields.
    const controls = {
        rows: ['paper','paper-custom','ori','sw','sh','mg','gp','fp','sticker-packing','sticker-pdf-dpi','ratioLock','catFilter','randomMode','dfl','dsel',...Object.keys(schoolLabelDefaults)],
        shapeRows: shapePrintControls
    };
    function snapshot(kind) {
        const values = Object.fromEntries(controls[kind].map(id => {
            const e = $(id);
            return [id, e?.type === 'checkbox' ? e.checked : e?.value];
        }));
        return structuredClone({
            rows: entries(kind), defaults: defaults[kind],
            guides: snapshotEditingGuides(kind==='rows'?mode:'shapes'),
            format: Object.fromEntries(groups[kind].map(id => [id,formatState[id]])),
            controls: values
        });
    }
    function restore(kind, state, preview, selection = -1) {
        const data = structuredClone(state);
        if (kind === 'rows') data.controls = {...schoolLabelDefaults,'sticker-packing':'center','sticker-pdf-dpi':'standard',...data.controls};
        if (kind === 'rows') rows = data.rows;
        else shapeRows = data.rows;
        restoreTypography(kind,data.defaults,data.controls);
        restoreEditingGuides(kind==='rows'?mode:'shapes',data.guides);
        Object.assign(formatState, data.format);
        for (const [id, value] of Object.entries(data.controls)) {
            const e = $(id);
            if (!e || value === undefined || id === 'dsel') continue;
            if (e.type === 'checkbox') e.checked = value;
            else e.value = value;
        }
        const paper = kind === 'rows' ? 'paper' : 'spaper';
        $(paper+'-custom').hidden = $(paper).value !== 'c';
        syncEditingMeasurements();
        selected[kind] = entries(kind)[selection] || null;
        scope[kind] = selected[kind] ? 'selected' : 'all';
        if (kind === 'rows') {
            fillDesigns();
            const val = data.controls.dsel;
            if ([...$('dsel').options].some(o => o.value === val)) {
                $('dsel').value = val;
                $('dselb').dataset.d = val;
                paintPickers($('dselb').parentElement);
            }
            renderRows();
        } else renderShapes();
        const box = $(kind === 'rows' ? 'pages' : 'spages');
        if (preview) (kind === 'rows' ? gen : genShapes)();
        else {
            box.replaceChildren();
            $(kind === 'rows' ? 'info' : 'sinfo').textContent = '';
        }
    }
    const timeline = new Map();
    const draftByMode = new Map();
    let initialStickerControls;
    const historyLimit = 30;
    let active = '';
    let pending;
    const currentEditor = () => active === 'shapes' ? editors.shp : ['name_sticker','cover'].includes(active) ? editors.des : null;
    const activeHistory = () => timeline.get(active);
    function updateHistoryButtons() {
        const editor = currentEditor();
        if (!editor) return;
        const state = activeHistory();
        editor.undo.disabled = !state || state.index === 0;
        editor.redo.disabled = !state || state.index === state.items.length - 1;
    }
    function capture() {
        clearTimeout(pending);
        const editor = currentEditor();
        if (!editor) return;
        const data = snapshot(editor.kind);
        const key = JSON.stringify(data);
        const history = activeHistory() || {index:-1,items:[]};
        if (history.items[history.index]?.key !== key) {
            history.items.splice(history.index+1,Infinity,{data,key});
            if (history.items.length > historyLimit) history.items.shift();
            history.index = history.items.length - 1;
            timeline.set(active,history);
        }
        updateHistoryButtons();
    }
    function step(direction) {
        capture();
        const editor = currentEditor();
        const history = activeHistory();
        const index = history.index+direction;
        if (!history.items[index]) return;
        history.index = index;
        restore(editor.kind,history.items[index].data,!!editor.box.children.length,entries(editor.kind).indexOf(selected[editor.kind]));
        updateHistoryButtons();
    }
    const switchMode = setMode;
    setMode = function(product) {
        capture();
        draftByMode.set(mode,{data:snapshot('rows'),preview:!!$('pages').children.length,row:rows.indexOf(selected.rows)});
        const saved = draftByMode.get(product);
        // Initialize independent drafts the first time each product is opened.
        rows = [{n:'',c:'',s:'',sc:'',q:1,d:-1}];
        delete defaults.rows.lineFonts;
        delete defaults.rows.lineFormats;
        delete defaults.rows.schoolFieldStyles;
        switchMode(product);
        if (saved) restore('rows',saved.data,saved.preview,saved.row);
        else if (initialStickerControls) {
            const state=snapshot('rows');
            state.controls={...initialStickerControls,fp:product==='cover',dsel:'-1',catFilter:''};
            restore('rows',state,false);
        }
    };
    for (const event of ['click','change','input']) document.addEventListener(event, e => {
        const editor = currentEditor();
        if (!editor) return;
        if (!e.composedPath().some(node => node instanceof Element && node.matches('.page-settings,.bulk-modal,#dpop'))) return;
        if (e.target.closest('[role=tab]')) return;
        clearTimeout(pending);
        pending = setTimeout(capture,event==='input'?320:0);
        if (event==='change' && e.target.closest('.property-pane') &&
            /^(ratioLock|paper-custom|spaper-custom|spaper|sori|smg|sgp|sgpy|shape-cut-marks|shape-show-ruler)$/.test(e.target.id) && editor.box.children.length) {
            (editor.kind==='rows'?gen:genShapes)();
        }
    });
    document.addEventListener('keydown', e => {
        if (!(e.ctrlKey||e.metaKey) || e.altKey || !currentEditor() ||
            e.target.closest('input,textarea,select,[contenteditable],dialog,.bulk-overlay')) return;
        const k=e.key.toLowerCase();
        if (k!=='z'&&k!=='y') return;
        e.preventDefault();
        step(k==='y'||e.shiftKey?1:-1);
    });
    window.addEventListener('ns-workspace', e => {
        clearTimeout(pending);
        active = e.detail;
        decorateNav();
        context.textContent = labels[active] || '';
        if (active==='home'&&!initialStickerControls) initialStickerControls=snapshot('rows').controls;
        const editor = currentEditor();
        if (editor) {
            editor.heading.textContent = labels[active];
            editor.box.dataset.empty = active==='cover' ? 'Enter cover details, then select Generate.' :
                active==='shapes' ? 'Set your shape details, then select Generate.' : 'Enter sticker details, then select Generate.';
            capture();
        }
    });
    window.nsStudioProjectState = {
        snapshot(product) {
            return snapshot(product==='shapes'?'shapeRows':'rows');
        },
        restore(product,payload,preview) {
            const kind=product==='shapes'?'shapeRows':'rows';
            const state={...payload, defaults:payload.defaults||{}, format:payload.format||{}, controls:{...payload.controls}};
            if (kind==='shapeRows') {
                state.controls.sgpy ??= state.controls.sgp ?? '3';
                state.controls['shape-cut-marks'] ??= false;
                state.controls['shape-show-ruler'] ??= false;
            }
            restore(kind,state,preview);
        }
    };
    window.addEventListener('ns-project-restored',event=>{
        if (event.detail?.resetHistory) timeline.delete(active);
        capture();
    });
    window.addEventListener('ns-edit-completed', capture);
    for (const box of [$('pages'),$('spages')]) {
        const tabs = $(box.id+'-tabs');
        tabs.addEventListener('keydown', e => {
            const buttons = [...tabs.querySelectorAll('button')];
            const i = buttons.indexOf(e.target);
            if(i<0||!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;
            const next = e.key==='Home'?0:e.key==='End'?buttons.length-1:Math.max(0,Math.min(buttons.length-1,i+(e.key==='ArrowRight'?1:-1)));
            e.preventDefault();
            buttons[next].click();
            tabs.children[next]?.focus();
        });
    }

    // Preview gestures store physical shape coordinates and normalized artwork
    // coordinates in the same model used by print and PDF.
    const clamp = (value,min,max) => Math.min(Math.max(value,min),Math.max(min,max));
    const round = value => Math.round(value*100)/100;
    const keys = ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'];
    let focusedItem;
    function setupCanvas(editor) {
        const shapes = editor.kind === 'shapeRows';
        const render = shapes ? genShapes : gen;
        const layer = element('div','selection-frame');
        layer.hidden = true;
        layer.setAttribute('data-x','');
        const grip = button('',null,'resize-grip');
        grip.title = 'Resize selection';
        grip.tabIndex = -1;
        grip.setAttribute('aria-label','Resize selection');
        layer.append(grip);
        let item = null;
        let drag = null;
        let selection = null;
        let lastTextClick = null;

        function recordSelection(next) {
            item=next;
            focusedItem=next;
            selection={row:+item.dataset.row,copy:item.dataset.copy,page:[...editor.box.children].indexOf(item.parentElement)};
            const data=entries(editor.kind)[selection.row];
            selected[editor.kind]=data;
            scope[editor.kind]='selected';
            (shapes?renderShapes:renderRows)();
            drawFrame();
        }
        function drawFrame() {
            if (!item?.isConnected || item.parentElement.hasAttribute('data-inactive')) {layer.hidden=true;return;}
            const target = shapes ? item : item.querySelector('.t');
            if (!target) {layer.hidden=true;return;}
            item.parentElement.append(layer);
            const rect = target.getBoundingClientRect();
            const page = item.parentElement.getBoundingClientRect();
            const zoom = page.width/item.parentElement.offsetWidth;
            if (!zoom) {layer.hidden=true;return;}
            Object.assign(layer.style,{
                left:(rect.left-page.left)/zoom+'px', top:(rect.top-page.top)/zoom+'px',
                width:rect.width/zoom+'px', height:rect.height/zoom+'px'
            });
            layer.hidden=false;
        }
        function getGeometry() {
            const row = entries(editor.kind)[+item.dataset.row];
            if (!row) return null;
            const page = item.parentElement;
            const pageRect = page.getBoundingClientRect();
            const pageWidth = parseFloat(page.style.width), pageHeight = parseFloat(page.style.height);
            const mmX = pageWidth/pageRect.width, mmY = pageHeight/pageRect.height;
            const pageIndex = [...editor.box.children].indexOf(page);
            const minY = shapes && $('shape-show-ruler').checked ? +$('smg').value+shapeRulerHeight : 0;
            if (shapes) return {
                row, pageIndex, x:parseFloat(item.style.left),y:parseFloat(item.style.top),w:+row.w,h:+row.h,
                unitX:mmX,unitY:mmY,minY,maxX:pageWidth,maxY:pageHeight,min:1,
                pageAxes:{
                    x:{origin:0,mmPerUnit:1,mmPerPixel:mmX,min:0,max:pageWidth},
                    y:{origin:0,mmPerUnit:1,mmPerPixel:mmY,min:minY,max:pageHeight}
                }
            };
            const parent = item.getBoundingClientRect();
            const text = item.querySelector('.t').getBoundingClientRect();
            const border = getComputedStyle(item);
            const {w,h} = item._artwork;
            const width = w/mmX, height = h/mmY;
            // Absolutely positioned text uses the inside edge of the artwork border.
            const x0 = parent.left+(parent.width-width)/2+parseFloat(border.borderLeftWidth)/(MM*mmX);
            const y0 = parent.top+(parent.height-height)/2+parseFloat(border.borderTopWidth)/(MM*mmY);
            return {
                row,pageIndex,x:clamp((text.left-x0)/width*100,0,99),
                y:clamp((text.top-y0)/height*100,0,99),
                w:clamp(text.width/width*100,1,100),h:clamp(text.height/height*100,1,100),
                unitX:100/width,unitY:100/height,minY:0,maxX:100,maxY:100,min:4,
                pageAxes:{
                    x:{origin:(x0-pageRect.left)*mmX,mmPerUnit:w/100,mmPerPixel:mmX,min:0,max:100},
                    y:{origin:(y0-pageRect.top)*mmY,mmPerUnit:h/100,mmPerPixel:mmY,min:0,max:100}
                }
            };
        }
        function update(model, dx, dy, resize, pointerEvent) {
            let {x,y,w,h,minY,maxX,maxY,min}=model;
            if (resize) {
                w=clamp(w+dx,min,maxX-x);
                h=clamp(h+dy,min,maxY-y);
            } else {
                x=clamp(x+dx,0,maxX-w);
                y=clamp(y+dy,minY,maxY-h);
            }
            const geometry = {x,y,w,h};
            if (pointerEvent) editor.alignCanvasDrag(model,geometry,resize,pointerEvent.altKey);
            return Object.fromEntries(Object.entries(geometry).map(([key,value])=>[key,round(value)]));
        }
        function commit(geometry, model, resize) {
            capture();
            const {row} = model;
            const {x,y,w,h} = geometry;
            if (shapes) {
                if(resize) {
                    row.w=w;
                    row.h=h;
                }
                (row.positions??={})[item.dataset.copy]={x,y};
                renderShapes();
            } else {
                const layout=(row.style??={}).layout??={};
                layout.custom=true;
                layout.area={x,y,w,h};
                nsLayoutEditor();
            }
            render();
            capture();
        }
        editor.box.addEventListener('pointerdown', e => {
            if(e.button!==0 || editor.section.dataset.canvasTool==='text')return;
            const resize=e.target===grip;
            const next=resize?item:e.target.closest('.stk[data-row]');
            if(!next || (!shapes&&!resize&&!e.target.closest('.t'))) {
                item=null;selection=null;layer.hidden=true;
                return;
            }
            e.preventDefault();
            if (item!==next) recordSelection(next);
            next.focus({preventScroll:true});
            const model=getGeometry();
            if (!model) return;
            drag={x:e.clientX,y:e.clientY,model,resize,rect:layer.getBoundingClientRect(),pointer:e.pointerId,
                textTarget:e.target.closest('[data-school-caption]') || e.target.closest('[data-text-layer]')};
            editor.box.setPointerCapture(e.pointerId);
            editor.box.classList.add('dragging');
        });
        editor.box.addEventListener('pointermove', e => {
            if (!drag || e.pointerId!==drag.pointer) return;
            const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
            if (!drag.next && Math.hypot(dx,dy)<3) return;
            drag.next=update(drag.model,dx*drag.model.unitX,dy*drag.model.unitY,drag.resize,e);
            const next=drag.next;
            const zoom=item.parentElement.getBoundingClientRect().width/item.parentElement.offsetWidth;
            layer.style.transform='translate('+((next.x-drag.model.x)/drag.model.unitX/zoom)+'px,'+((next.y-drag.model.y)/drag.model.unitY/zoom)+'px)';
            layer.style.width=(drag.rect.width+(next.w-drag.model.w)/drag.model.unitX)/zoom+'px';
            layer.style.height=(drag.rect.height+(next.h-drag.model.h)/drag.model.unitY)/zoom+'px';
        });
        function finish(e) {
            if (!drag || e.pointerId!==drag.pointer) return;
            const gesture=drag;
            drag=null;
            editor.box.classList.remove('dragging');
            layer.style.transform='';
            if (e.type==='pointerup' && gesture.next && item?.isConnected) {
                const m = gesture.model;
                const result = update(m,(e.clientX-gesture.x)*m.unitX,(e.clientY-gesture.y)*m.unitY,gesture.resize,e);
                commit(result,m,gesture.resize);
            } else drawFrame();
            editor.clearCanvasSnap();
            const textTarget = e.type === 'pointerup' && !gesture.next && gesture.textTarget;
            if (textTarget && lastTextClick?.target === textTarget && e.timeStamp - lastTextClick.time < 450) {
                lastTextClick = null;
                textTarget.dispatchEvent(new Event('ns-canvas-edit-text', {bubbles:true}));
            } else {
                lastTextClick = textTarget ? {target:textTarget, time:e.timeStamp} : null;
            }
        }
        for(const event of ['pointerup','pointercancel','lostpointercapture'])editor.box.addEventListener(event,finish);
        editor.box.addEventListener('focusin',e=>{
            const next = e.target.closest('.stk[data-row]');
            if(next && next!==item) recordSelection(next);
        });
        editor.box.addEventListener('keydown',e=>{
            if (e.key==='Escape') {item=null;selection=null;layer.hidden=true;return;}
            if (focusedItem!==item||e.target!==item||!keys.includes(e.key))return;
            e.preventDefault();
            const model=getGeometry();
            if(!model)return;
            const dx=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
            const dy=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0;
            commit(update(model,dx,dy,e.shiftKey),model,e.shiftKey);
            requestAnimationFrame(()=>item?.focus({preventScroll:true}));
        });
        const observer=new MutationObserver(()=>{
            editor.box.querySelectorAll('.stk[data-row]').forEach(el=>{
                if (!shapes && !el.querySelector('.t')) return;
                el.tabIndex=0;
                el.setAttribute('aria-label',(shapes?'Shape':'Text area')+' · row '+(+el.dataset.row+1)+'. Use arrows to move and Shift plus arrows to resize.');
            });
            if (selection) {
                const selector='.stk[data-row="'+selection.row+'"]'+(shapes?'[data-copy="'+selection.copy+'"]':'');
                item=shapes?editor.box.querySelector(selector):editor.box.children[selection.page]?.querySelector(selector);
                focusedItem=item;
            }
            drawFrame();
        });
        observer.observe(editor.box,{childList:true});
        $(editor.box.id+'-tabs').addEventListener('click',()=>requestAnimationFrame(drawFrame));
        editor.box.parentElement.querySelector('.zoom-bar').addEventListener('click',()=>requestAnimationFrame(drawFrame));
        editor.box.addEventListener('ns-preview-layout',()=>{if(!drag)drawFrame();});
    }
    Object.values(editors).forEach(editor=>{
        setupCanvas(editor);
        attachEditingRulers(editor);
        attachCanvasArrangement(editor,capture);
    });
    enhanceStudioEditor(editors.des, {element, button, capture});
})();
