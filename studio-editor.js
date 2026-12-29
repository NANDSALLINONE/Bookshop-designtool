'use strict';

function enhanceStudioEditor(editor, {element, button, capture}) {
    const {section, box, side} = editor;
    const work = box.parentElement;
    const rowEditor = side.querySelector('.vertical-editor');
    const layers = element('div', 'studio-layers');
    layers.setAttribute('role', 'group');
    layers.setAttribute('aria-label', 'Text layers');
    const layerHead = element('div', 'studio-layer-heading');
    layerHead.append(element('h3', '', 'Text layers'), editor.changeFonts);
    rowEditor.before(layerHead, layers);

    function rowIndex() {
        return Number(rowEditor.dataset.row);
    }
    function layerEntries(row) {
        const names = currentStickerLineNames(row);
        return stickerLineKeys.map((key, index) => [key, names[index]])
            .concat((row.extra || []).map((_, index) => ['extra:' + index, 'Extra line ' + (index + 1)]));
    }
    let activeLayer = 'n';
    function updateLayerSelection() {
        for (const control of layers.children) {
            control.setAttribute('aria-pressed', String(control.dataset.layer === activeLayer));
        }
    }
    function refreshLayers() {
        const focusedLayer = layers.contains(document.activeElement) && document.activeElement.dataset.layer;
        const row = rows[rowIndex()];
        const entries = row ? layerEntries(row) : [];
        if (!entries.some(([key]) => key === activeLayer)) activeLayer = 'n';
        layers.replaceChildren(...entries.map(([key, name]) => {
            const control = button(name, () => openText(row, key));
            control.dataset.layer = key;
            return control;
        }));
        textTool.disabled = keyboardTool.disabled = templateTool.disabled = moveLabelTool.disabled = !row;
        portraitSheetTool.hidden = mode !== 'name_sticker';
        moveLabelTool.hidden = mode !== 'name_sticker';
        updateLayerSelection();
        if (focusedLayer) layers.querySelector('[data-layer="' + focusedLayer + '"]')?.focus({preventScroll:true});
    }
    const toolBar = element('div', 'studio-canvas-tools');
    toolBar.setAttribute('role', 'group');
    toolBar.setAttribute('aria-label', 'Canvas tools');
    const moveTool = button('Move / resize', () => setCanvasTool('move'));
    const textTool = button('Edit text', () => {
        setCanvasTool('text');
        openText(rows[rowIndex()], activeLayer);
    });
    const templateTool = button('Templates', () => {
        const picker = rowEditor.querySelector('.dpk');
        if (picker) openPick(picker, templateTool);
    });
    templateTool.dataset.templateTrigger = '';
    const keyboardTool = button('Sinhala keyboard', () => openText(rows[rowIndex()], activeLayer, true));
    const ideasTool = button('Design ideas', openIdeas);
    moveTool.dataset.toolIcon = 'move';
    textTool.dataset.toolIcon = 'text';
    templateTool.dataset.toolIcon = 'templates';
    keyboardTool.dataset.toolIcon = 'keyboard';
    ideasTool.dataset.toolIcon = 'ideas';
    const primaryTools = element('div', 'studio-tool-group');
    const extraTools = element('div', 'studio-tool-group');
    primaryTools.append(moveTool, textTool, templateTool);
    const artTool=button('Generate AI artwork',()=>{
        const product=mode;
        nsSuiteArt.open(product,art=>nsSuiteArt.saveTemplate(product,art));
    });
    const portraitSheetTool = button('Subject sticker sheet',() => openSubjectStickerSheet());
    const moveLabelTool = button('Move text label',() => editor.enableTextArrangement?.(rowIndex(),activeLayer));
    extraTools.append(keyboardTool, ideasTool, artTool, portraitSheetTool, moveLabelTool);
    toolBar.append(primaryTools, extraTools);
    work.prepend(toolBar);

    function setCanvasTool(tool) {
        section.dataset.canvasTool = tool;
        if (tool==='text') editor.disableArrangement?.();
        moveTool.setAttribute('aria-pressed', String(tool === 'move'));
        textTool.setAttribute('aria-pressed', String(tool === 'text'));
        work.querySelector('.canvas-tip').textContent = tool === 'text'
            ? 'Click a line on the page to edit it.'
            : 'Drag a text area to move it. Double-click a line to edit.';
    }
    editor.setCanvasTool = setCanvasTool;
    setCanvasTool('move');
    function editPreview(event) {
        const line = event.target.closest('[data-text-layer]');
        const item = line?.closest('[data-row]');
        if (!item) return;
        const row = rows[Number(item.dataset.row)];
        if (!row) return;
        // Double-click also works in Move mode after the pointer gesture ends.
        if (rowIndex() !== Number(item.dataset.row)) selectRow('rows', Number(item.dataset.row));
        if (event.target.closest('[data-school-caption]')) {
            editor.editPrintedLabelFont(line.dataset.textLayer);
            return;
        }
        openText(row, line.dataset.textLayer);
    }
    box.addEventListener('click', event => {
        if (section.dataset.canvasTool === 'text') editPreview(event);
    });
    box.addEventListener('ns-canvas-edit-text', editPreview);
    box.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || !event.target.matches('.stk[data-row]')) return;
        const line = event.target.querySelector('[data-text-layer="' + activeLayer + '"]') ||
            event.target.querySelector('[data-text-layer]');
        if (line) {
            event.preventDefault();
            line.dispatchEvent(new Event('ns-canvas-edit-text', {bubbles:true}));
        }
    });
    rowEditor.addEventListener('focusin', rememberLayer);
    $('optional-line-settings').addEventListener('focusin', rememberLayer);
    function rememberLayer(event) {
        const key = event.target.dataset.textLayer;
        if (!key) return;
        activeLayer = key;
        updateLayerSelection();
    }
    const layerObserver = new MutationObserver(refreshLayers);
    layerObserver.observe(rowEditor, {childList:true});
    layerObserver.observe($('optional-line-settings'), {childList:true});
    refreshLayers();

    function makeDialog(title) {
        closePick();
        const dialog = element('dialog', 'studio-dialog');
        const heading = element('h2', '', title);
        const actions = element('div', 'studio-dialog-actions');
        heading.id = 'studio-dialog-title';
        dialog.setAttribute('aria-labelledby', heading.id);
        dialog.append(heading);
        document.body.append(dialog);
        dialog.addEventListener('close', () => dialog.remove(), {once:true});
        return {dialog, heading, actions};
    }
    function field(label, control) {
        const wrapper = element('label', 'studio-field');
        wrapper.append(element('span', '', label), control);
        return wrapper;
    }

    const unicodeGroups = [
        ['Vowels', 'අ ආ ඇ ඈ ඉ ඊ උ ඌ ඍ ඎ ඏ ඐ එ ඒ ඓ ඔ ඕ ඖ'],
        ['Consonants', 'ක ඛ ග ඝ ඞ ඟ ච ඡ ජ ඣ ඤ ඥ ඦ ට ඨ ඩ ඪ ණ ඬ ත ථ ද ධ න ඳ ප ඵ බ භ ම ඹ ය ර ල ව ශ ෂ ස හ ළ ෆ'],
        ['Vowel signs & marks', 'ා ැ ෑ ි ී ු ූ ෘ ෲ ෟ ෳ ෙ ේ ෛ ො ෝ ෞ ් ං ඃ']
    ];
    const legacyRows = [
        ['`1234567890-=', '~!@#$%^&*()_+'],
        ['qwertyuiop[]\\', 'QWERTYUIOP{}|'],
        ["asdfghjkl;'", 'ASDFGHJKL:"'],
        ['zxcvbnm,./', 'ZXCVBNM<>?']
    ];
    async function legacyCharacters(url) {
        if (!url) return [];
        const [{create}, response] = await Promise.all([
            import('./vendor/fontkit-3.1.1.js'),
            fetch(url)
        ]);
        if (!response.ok) throw new Error('Could not read the legacy font');
        const face = create(new Uint8Array(await response.arrayBuffer()));
        const extended = [];
        const privateUse = [];
        // Use the uploaded font's mappings so browser fallback glyphs never become keys.
        for (const code of [...new Set(face.characterSet)].sort((a, b) => a - b)) {
            if (code < 0x80 || code > 0x10FFFF || (code >= 0x0D80 && code <= 0x0DFF)) continue;
            const char = String.fromCodePoint(code);
            if (/[\p{Cc}\p{Cs}\p{Default_Ignorable_Code_Point}]/u.test(char)) continue;
            const glyph = face.glyphForCodePoint(code);
            if (!glyph.id) continue;
            const {minX, minY, maxX, maxY} = glyph.bbox;
            if (!(maxX > minX && maxY > minY)) continue;
            const group = /\p{Co}/u.test(char) ? privateUse : extended;
            group.push(char);
        }
        return [['Extended characters', extended], ['Private-use characters', privateUse]]
            .filter(([, characters]) => characters.length);
    }

    function openText(row, key, showKeyboard = false) {
        if (!row || !rows.includes(row) || document.querySelector('.studio-dialog[open]')) return;
        const layer = layerEntries(row).find(([id]) => id === key);
        if (!layer) return;
        activeLayer = key;
        updateLayerSelection();
        const isExtra = key.startsWith('extra:');
        const index = isExtra ? Number(key.split(':')[1]) : -1;
        const stored = isExtra ? row.extra[index] : null;
        const existing = isExtra && stored && typeof stored === 'object' ? stored : {text:stored ?? ''};
        const initial = String(isExtra ? existing.text ?? '' : row[key] ?? '');
        const inherited = isExtra ? row.style?.f2 || defaults.rows.f2 || $('f2').value : stickerLineFont(row, key);
        const usesSchoolFields = !isExtra && Boolean(schoolLabelSettings(row));
        const initialFont = (usesSchoolFields ? schoolFieldStyle(row.style,key,'value').font : existing.font) || inherited;
        const catalog = new Map([...BASE, ...fonts.map(font => [font.name, font.kind])]);
        const initialEncoding = catalog.get(initialFont) === 'legacy' ? 'legacy' : 'unicode';
        const {dialog, actions} = makeDialog(layer[1]);
        const encoding = element('select');
        encoding.add(new Option('Unicode / English', 'unicode'));
        encoding.add(new Option('Legacy Sinhala', 'legacy'));
        encoding.value = initialEncoding;
        const font = element('select');
        font.dataset.fontPicker = '';
        font.setAttribute('aria-label','Font for this line');
        const multiline = Boolean(designs.find(design => design.id === row.d)?.config?.fieldLayout) ||
            (key === 'sc' && !!schoolLabelSettings(row));
        const value = element(multiline ? 'textarea' : 'input');
        if (multiline) value.rows = 3;
        else value.type = 'text';
        value.value = initial;
        value.autofocus = true;
        value.spellcheck = false;
        const settings = element('div', 'studio-text-settings');
        settings.append(field('Text format', encoding), field('Font for this line', font));
        const spacing = element('input');
        spacing.type = 'number';
        spacing.min = '75';
        spacing.max = '180';
        spacing.step = '1';
        spacing.required = true;
        spacing.value = row.style?.lineSpacing?.[key] ?? 100;
        settings.append(field('Line spacing (%)', spacing));
        const help = element('p', 'studio-help');
        help.setAttribute('aria-live', 'polite');
        const keyboard = element('div', 'studio-keyboard');
        keyboard.setAttribute('role', 'group');
        keyboard.setAttribute('aria-label', 'Sinhala keyboard');
        keyboard.hidden = !showKeyboard;
        const toggle = button('Sinhala keyboard', () => {
            keyboard.hidden = !keyboard.hidden;
            toggle.setAttribute('aria-expanded', String(!keyboard.hidden));
        });
        keyboard.id = 'studio-sinhala-keys';
        toggle.setAttribute('aria-controls', keyboard.id);
        toggle.setAttribute('aria-expanded', String(showKeyboard));
        const conversionTools = element('div','studio-keys studio-key-actions');
        const toLegacy = button('Convert to legacy text',()=>convert('legacy'));
        const toUnicode = button('Convert to Unicode text',()=>convert('unicode'));
        const preview = element('div','studio-help');
        preview.setAttribute('aria-label','Text preview in selected font');
        preview.style.cssText = 'border:1px solid var(--bd);border-radius:6px;padding:8px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:18px';
        conversionTools.append(toLegacy,toUnicode);
        const save = button('Apply text & font', saveText, 'p');
        actions.append(button('Cancel', () => dialog.close()), save);
        dialog.append(settings, field('Text', value), conversionTools, preview, help, toggle, keyboard, actions);
        const pickedFont = { [initialEncoding]:initialFont };
        let rawCodec = initialEncoding==='legacy' && !sinhalaText.test(initial) ? stickerLegacyProfile(initialFont) : '';
        let lastFont = initialFont;
        let message = '';
        let shifted = false;
        let moreKeysOpen = false;
        const characterCache = new Map();

        function loadFonts() {
            const legacy = encoding.value === 'legacy';
            const available = [...catalog].filter(([name, kind]) =>
                (legacy ? kind === 'legacy' : kind !== 'legacy') && !fontLoadErrors.has(name));
            font.replaceChildren(...available.map(([name]) => new Option(name, name)));
            const preferred = pickedFont[encoding.value] || (legacy ? available[0]?.[0] : 'Noto Sans Sinhala');
            if (preferred === initialFont && !fontLoadErrors.has(initialFont) && !available.some(([name]) => name === initialFont)) {
                font.add(new Option(initialFont, initialFont));
            }
            if ([...font.options].some(option => option.value === preferred)) font.value = preferred;
            updateKeyboard();
        }
        function convert(target) {
            message = '';
            if (target==='legacy') {
                const codec = stickerLegacyProfile(font.value);
                const converted = nsSinhalaLegacy.toLegacy(value.value,codec);
                if (converted) {
                    value.value = converted;
                    rawCodec = codec;
                    message = 'Converted to legacy text. Switch to Unicode to convert it back.';
                } else message = 'This selection could not be converted as one legacy string. Keep the Unicode text to preserve mixed or unsupported characters.';
            } else {
                const decoded = nsSinhalaLegacy.toUnicode(value.value,rawCodec || stickerLegacyProfile(lastFont));
                if (decoded) {
                    value.value = decoded;
                    rawCodec = '';
                    encoding.value = 'unicode';
                    loadFonts();
                    lastFont = font.value;
                    message = 'Converted to Unicode text.';
                } else message = 'This legacy mapping could not be detected or decoded. The original text was kept.';
            }
            validate();
        }
        function switchFont() {
            const nextCodec = encoding.value==='legacy' ? stickerLegacyProfile(font.value) : '';
            if (value.value && !sinhalaText.test(value.value) && rawCodec && nextCodec!==rawCodec) {
                const decoded = nsSinhalaLegacy.toUnicode(value.value,rawCodec);
                if (decoded) {
                    value.value = decoded;
                    rawCodec = '';
                    message = nextCodec ? 'Converted from the previous legacy font for this preview.' : 'Converted to Unicode text.';
                } else message = 'Could not convert the existing legacy text. Choose its original font or replace the text.';
            }
            lastFont = font.value;
            validate();
        }
        function validation() {
            if (!font.value) return 'Upload a working legacy font in Fonts, then return to this line.';
            if (rawCodec && value.value && !sinhalaText.test(value.value) &&
                (encoding.value!=='legacy' || stickerLegacyProfile(font.value)!==rawCodec)) {
                return 'This text is still encoded for the previous legacy font. Restore that font or replace the text.';
            }
            if (initial && value.value===initial && initialEncoding==='legacy' && !rawCodec &&
                !sinhalaText.test(value.value) && font.value!==initialFont) {
                return 'The original legacy mapping was not identified. Keep its original font or replace the text.';
            }
            return '';
        }
        function validate() {
            const problem = validation();
            const unicode = sinhalaText.test(value.value);
            const legacy = encoding.value==='legacy';
            const codec = stickerLegacyProfile(font.value);
            preview.style.fontFamily = fontStack(font.value,true);
            renderStickerText(preview,value.value,font.value,true);
            preview.hidden = !value.value;
            value.style.fontFamily = fontStack(legacy && unicode ? 'Noto Sans Sinhala' : font.value,true);
            toLegacy.disabled = !legacy || !unicode || !nsSinhalaLegacy.canEncode(codec);
            toUnicode.disabled = unicode || !value.value || !(rawCodec || (legacy && codec));
            help.textContent = problem || message || (legacy && unicode
                ? nsSinhalaLegacy.canEncode(codec)
                    ? 'The preview converts supported Sinhala automatically. Applying keeps your Unicode text editable.'
                    : 'A reverse mapping is unavailable for this font. Unicode text stays in a Sinhala Unicode font.'
                : legacy
                    ? 'Use the legacy keys or convert back to Unicode. Type Sinhala Unicode directly for an automatic legacy preview.'
                    : 'Type or paste Unicode and English. Choose Legacy Sinhala to preview your text in a legacy font.');
            save.disabled = Boolean(problem);
        }
        function saveText() {
            if (validation() || !spacing.reportValidity() || !rows.includes(row)) return;
            capture();
            if (isExtra) {
                row.extra[index] = {...existing, text:value.value};
                if (font.value !== initialFont) row.extra[index].font = font.value;
            } else {
                row[key] = value.value;
                if (font.value !== initialFont) {
                    const style = row.style ??= {};
                    if (usesSchoolFields) (((style.schoolFieldStyles ??= {})[key] ??= {}).value ??= {}).font = font.value;
                    else (style.lineFonts ??= {})[key] = font.value;
                }
            }
            if (+spacing.value !== 100) ((row.style ??= {}).lineSpacing ??= {})[key] = +spacing.value;
            else if (row.style?.lineSpacing) delete row.style.lineSpacing[key];
            dialog.close();
            renderRows();
            gen();
            capture();
            if (!dialog.contains(document.activeElement) && document.activeElement !== document.body) return;
            const control = [...layers.children].find(item => item.dataset.layer === key);
            (control?.getClientRects().length ? control : textTool).focus({preventScroll:true});
        }
        function type(text, remove = false) {
            let start = value.selectionStart;
            const end = value.selectionEnd;
            if (remove && start === end && start > 0) start -= [...value.value.slice(0, start)].at(-1).length;
            if (encoding.value==='legacy' && sinhalaText.test(value.value) && !remove && text.trim()) {
                message = 'Convert the Unicode text first to append legacy keyboard characters, or keep typing Unicode.';
                validate();
                return;
            }
            value.setRangeText(text, start, end, 'end');
            if (sinhalaText.test(value.value) || !value.value) rawCodec = '';
            else if (encoding.value==='legacy') rawCodec = stickerLegacyProfile(font.value);
            value.focus({preventScroll:true});
            validate();
        }
        function keyButton(label, text, fontFamily) {
            const control = button(label, () => type(text));
            if (fontFamily) control.style.fontFamily = fontFamily;
            control.addEventListener('pointerdown', event => event.preventDefault());
            return control;
        }
        function extraLegacyKeys(fontFamily) {
            const details = element('details', 'studio-legacy-characters');
            details.append(element('summary', '', 'More characters'));
            details.open = moreKeysOpen;
            const url = fonts.find(item => item.name === font.value)?.url;
            const status = element('p', 'studio-help');
            status.setAttribute('role', 'status');
            details.append(status);
            let rendered = false;
            async function showCharacters() {
                if (rendered || !details.open) return;
                rendered = true;
                status.textContent = 'Loading additional characters…';
                if (!characterCache.has(url)) {
                    characterCache.set(url, legacyCharacters(url).catch(error => {
                        characterCache.delete(url);
                        throw error;
                    }));
                }
                let groups;
                try {
                    groups = await characterCache.get(url);
                } catch {
                    status.textContent = 'Could not load additional characters. Close and reopen More characters to retry.';
                    rendered = false;
                    return;
                }
                if (!details.isConnected) return;
                if (!groups.length) {
                    status.textContent = 'No additional characters found in this font.';
                    return;
                }
                status.remove();
                const palette = element('div', 'studio-legacy-palette');
                for (const [label, characters] of groups) {
                    const keys = element('div', 'studio-keys');
                    keys.setAttribute('role', 'group');
                    keys.setAttribute('aria-label', label);
                    for (const char of characters) {
                        const code = 'U+' + char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
                        const control = keyButton('', char);
                        control.classList.add('studio-legacy-key');
                        control.title = 'Legacy character ' + code;
                        control.setAttribute('aria-label', control.title);
                        const glyph = element('span', 'studio-legacy-glyph', char);
                        glyph.style.fontFamily = fontFamily;
                        glyph.dataset.x = '';
                        control.append(glyph, element('small', '', code));
                        keys.append(control);
                    }
                    palette.append(element('div', 'studio-key-label', label), keys);
                }
                details.append(palette);
            }
            details.addEventListener('toggle', () => {
                if (!details.isConnected) return;
                moreKeysOpen = details.open;
                showCharacters();
            });
            showCharacters();
            return details;
        }
        function updateKeyboard() {
            keyboard.replaceChildren();
            const legacy = encoding.value === 'legacy';
            const fontFamily = fontStack(legacy ? font.value : 'Noto Sans Sinhala');
            value.style.fontFamily = fontStack(font.value);
            if (legacy && !font.value) {
                validate();
                return;
            }
            if (legacy) {
                for (const pair of legacyRows) {
                    const group = element('div', 'studio-keys');
                    for (const char of pair[Number(shifted)]) {
                        const control = keyButton(char, char, fontFamily);
                        control.title = 'Physical key ' + char;
                        control.setAttribute('aria-label', 'Legacy key ' + char);
                        group.append(control);
                    }
                    keyboard.append(group);
                }
            } else {
                for (const [caption, chars] of unicodeGroups) {
                    const group = element('div', 'studio-keys');
                    for (const char of chars.split(' ')) {
                        group.append(keyButton(caption === 'Vowel signs & marks' ? '◌' + char : char, char, fontFamily));
                    }
                    keyboard.append(element('div', 'studio-key-label', caption), group);
                }
            }
            const bottom = element('div', 'studio-keys studio-key-actions');
            if (legacy) {
                const shift = button('Shift', () => {
                    shifted = !shifted;
                    updateKeyboard();
                    keyboard.querySelector('[data-shift]').focus();
                });
                shift.dataset.shift = '';
                shift.setAttribute('aria-pressed', String(shifted));
                bottom.append(shift);
            } else {
                bottom.append(keyButton('යංසය', '්\u200Dය', fontFamily), keyButton('රකාරාංශය', '්\u200Dර', fontFamily));
            }
            bottom.append(keyButton('Space', ' '), button('Backspace', () => type('', true)));
            keyboard.append(bottom);
            if (legacy) keyboard.append(extraLegacyKeys(fontFamily));
            validate();
        }
        encoding.addEventListener('change', () => {
            message = '';
            loadFonts();
            switchFont();
        });
        font.addEventListener('change', () => {
            pickedFont[encoding.value] = font.value;
            message = '';
            switchFont();
            updateKeyboard();
        });
        value.addEventListener('input', () => {
            message = '';
            if (!value.value || sinhalaText.test(value.value)) rawCodec = '';
            else if (encoding.value==='legacy' && !rawCodec) rawCodec = stickerLegacyProfile(font.value);
            validate();
        });
        value.addEventListener('keydown', event => {
            if (event.key === 'Enter' && !event.isComposing && (!multiline || event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                saveText();
            }
        });
        loadFonts();
        dialog.showModal();
    }

    function openIdeas() {
        const {dialog, actions} = makeDialog('Design ideas');
        const product = mode === 'cover' ? 'school book cover' : 'name sticker';
        const brief = element('textarea');
        brief.rows = 3;
        brief.maxLength = 600;
        brief.placeholder = 'For example, a space theme with a dark blue background';
        const output = element('div', 'studio-idea-output');
        output.tabIndex = 0;
        const status = element('p', 'studio-help');
        status.setAttribute('role', 'status');
        const hints = button('Show design tips', () => {
            status.textContent = 'Design tips';
            output.textContent = mode === 'cover'
                ? 'Use a heading for the title and keep the name, class and school together below it. Use a quiet part of the artwork behind the text. Check the design at Fit to page before printing.'
                : 'Make the name the largest line. Use strong contrast around the small class and subject text. Keep the text area inside the artwork borders and test one printed sheet.';
        });
        const generate = button('Ask AI', askAI, 'p');
        actions.append(button('Close', () => dialog.close()), hints, generate);
        dialog.append(field('Design brief (English)', brief), status, output, actions);
        const model = globalThis.LanguageModel;
        const abort = new AbortController();
        dialog.addEventListener('close', () => abort.abort(), {once:true});
        generate.disabled = true;
        status.textContent = 'Checking for your browser’s built-in AI…';
        Promise.resolve().then(() => model?.availability()).then(availability => {
            if (abort.signal.aborted) return;
            generate.disabled = !['available','downloadable','downloading'].includes(availability);
            status.textContent = generate.disabled
                ? 'Built-in AI is unavailable on this device. Design tips are available.'
                : 'Only your brief and the design type are sent to your browser’s on-device model.';
        }).catch(() => {status.textContent = 'AI availability could not be checked. Design tips are available.';});
        async function askAI() {
            if (!brief.value.trim()) {
                status.textContent = 'Enter a design brief first.';
                brief.focus();
                return;
            }
            let session;
            generate.disabled = true;
            output.textContent = '';
            status.textContent = 'Preparing the on-device AI…';
            try {
                session = await model.create({signal:abort.signal, monitor(monitor) {
                    monitor.addEventListener('downloadprogress', event => {
                        status.textContent = 'Downloading the browser model… ' + Math.round(event.loaded * 100) + '%';
                    });
                }});
                status.textContent = 'Generating ideas…';
                const result = await session.prompt(
                    'Suggest a concise design for a ' + product + '. Give a layout, three colour hex codes and a typography idea. Respond in plain English for a print designer. Design brief: ' + brief.value.trim(),
                    {signal:abort.signal}
                );
                output.textContent = result;
                status.textContent = 'AI suggestion';
            } catch (error) {
                if (!abort.signal.aborted) status.textContent = 'AI could not generate an idea. Try again or use the design tips.';
            } finally {
                session?.destroy();
                if (!abort.signal.aborted) generate.disabled = false;
            }
        }
        dialog.showModal();
    }
}
