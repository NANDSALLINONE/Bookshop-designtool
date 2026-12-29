"use strict";
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth:{persistSession:true,autoRefreshToken:true}
});
const $ = (id) => document.getElementById(id);
let me;
let designs = [];
let fonts = [];
const fontLoadErrors = new Set();
const capturePreviewViewport = new WeakMap();
let rows = [{ n: '', c: '', s: '', sc: '', q: 1, d: -1 }];
let ownerMap = {};
let img = null;
const PRODUCTS = { name_sticker: 'Name Stickers', cover: 'Cover Pages', shapes: 'Shapes Print' };
const stickerLineKeys = ['n', 'c', 's', 'sc'];
const stickerLineNames = {
    name_sticker: ['Name', 'Class', 'Subject', 'School'],
    cover: ['Title / Subject', 'Name', 'Class', 'School']
};
const schoolLabelLanguages = {
    en: stickerLineNames.name_sticker,
    si: ['නම', 'ශ්‍රේණිය', 'විෂය', 'පාසල'],
    ta: ['பெயர்', 'வகுப்பு', 'பாடம்', 'பாடசாலை']
};
const schoolLabelLanguageOptions = [['en','English'], ['si','සිංහල'], ['ta','தமிழ்']];
const schoolLabelSeparatorOptions = [[':','Colon (:)'], ['-','Dash (-)']];
const schoolLabelGapControls = {
    'school-gap-before': 'Gap before separator (mm)',
    'school-gap-after': 'Gap after separator (mm)'
};
const schoolLabelDefaults = {
    'sticker-format': 'standard',
    'sticker-label-language': 'en',
    'sticker-label-separator': ':',
    ...Object.fromEntries(Object.keys(schoolLabelGapControls).map(id => [id,'']))
};
let mode = 'name_sticker';
const BASE = [
    ['Iskoola Pota', 'unicode'], ['Noto Sans Sinhala', 'unicode'], ['Arial', 'english'],
    ['Georgia', 'english'], ['Times New Roman', 'english'], ['Comic Sans MS', 'english'],
];
function sessionEnded(error) {
    return error?.name==='AuthSessionMissingError'||[
        'refresh_token_not_found','refresh_token_already_used','session_not_found','session_expired','bad_jwt','user_not_found'
    ].includes(error?.code);
}

function showSessionRestore(message,retry=false) {
    $('login').classList.add('hide');
    $('session-restore').hidden=false;
    $('session-status').textContent=message;
    $('session-retry').hidden=!retry;
}

function showLogin(message='') {
    $('session-restore').hidden=true;
    $('login').classList.remove('hide');
    $('lerr').textContent=message;
}

async function restoreSuiteSession() {
    showSessionRestore('Restoring your sign-in…');
    try {
        const {data,error}=await sb.auth.getSession();
        if (error) throw error;
        if (!data?.session) return showLogin();
        await init();
        $('session-restore').hidden=true;
    } catch(error) {
        if (sessionEnded(error)||error?.name==='SuiteInactiveAccount') {
            showLogin(error?.name==='SuiteInactiveAccount'?error.message:'Your session ended. Please sign in again.');
        } else {
            showSessionRestore('Could not reach your workspace. Check your connection and try again.',true);
        }
    }
}

async function login() {
    const button=$('login-submit');
    if (button.disabled) return;
    button.disabled=true;
    try {
        const {error}=await sb.auth.signInWithPassword({email:$('em').value.trim(),password:$('pw').value});
        if (error) return showLogin(error.message);
        $('pw').value='';
        await restoreSuiteSession();
    } catch(error) {
        showLogin(error.message||'Could not sign in. Try again.');
    } finally {
        button.disabled=false;
    }
}

async function logoutSuite() {
    const button=$('suite-logout');
    if (button) button.disabled=true;
    try {
        const {error}=await sb.auth.signOut({scope:'local'});
        if (error) throw error;
        location.reload();
    } catch {
        if (button) button.disabled=false;
        nsNotify('Could not sign out. Try again when you are connected.');
    }
}

async function init(user, designAccess) {
    if (!user) return;
    const {data,error}=await sb.from('profiles').select('*').eq('id',user.id).maybeSingle();
    if (error) throw error;
    me=data;
    if (!me) throw new Error('Your account profile is temporarily unavailable.');
    const workspaceAllowed = nsSuiteSubscriptions.canWork(me);
    const allowed = me.role === 'admin' ? Object.keys(PRODUCTS) : (me.products?.length ? me.products.filter(p => Object.hasOwn(PRODUCTS, p)) : ['name_sticker']);
    const tabs = !workspaceAllowed ? [] : [...allowed.map(p => [p, PRODUCTS[p]]),
        ['cv', 'CV Editor'], ['education', 'Educational Pictures'], ['dsn', 'Template Library'], ...(me.role === 'admin' ? [['fnt', 'Fonts'], ['usr', 'Users']] : [])];
    $('dp').innerHTML = allowed.filter(p => p !== 'shapes').map(p => `<option value="${p}">${PRODUCTS[p]}</option>`).join('');
    if (me.role !== 'admin')
        $('dvl').classList.add('hide');
    $('nav').innerHTML = tabs.map(t => `<button id="t-${t[0]}" onclick="tab('${t[0]}')">${t[1]}</button>`).join('') +
        `<span id="suite-account">${esc(me.shop || me.email || "")}</span><button id="suite-logout" onclick="logoutSuite()">Logout</button>`;
    if (workspaceAllowed && (designAccess || me.role === 'admin')) await loadAll();
    // Suite initialization selects Home after permissions are loaded.
}
async function loadAll() {
    TH.clear();
    designs = (await sb.from('designs').select('*').eq('active', true).order('id')).data || [];
    designs = designs.concat(nsBuiltins, nsCoverTemplates, nsIllustratedStickerTemplates);
    const fontResult = await sb.from('fonts').select('*').order('name');
    fonts = fontResult.data || [];
    fontLoadErrors.clear();
    if (me.role === 'admin') {
        const pr = (await sb.from('profiles').select('id,email,shop')).data || [];
        ownerMap = Object.fromEntries(pr.map((p) => [p.id, p.shop || p.email]));
    }
    await Promise.all(fonts.map(async f => {
        try {
            document.fonts.add(await nsDesignOutput.loadUploadedFont(f));
        } catch {
            fontLoadErrors.add(f.name);
        }
    }));
    populateFontMenus();
    for (const status of document.querySelectorAll('.font-catalog-status')) {
        status.hidden = !fontResult.error;
        status.textContent = fontResult.error ? 'Uploaded fonts could not be listed. Built-in fonts are available.' : '';
    }
    renderFonts();
    fillFilters();
    fillDesigns();
    renderRows();
    if (!$('v-dsn').classList.contains('hide')) renderLists();
    renderShapes();
}
function tab(t) {
    const view = t === 'shapes' ? 'shp' : t in PRODUCTS ? 'des' : t;
    ['des', 'dsn', 'fnt', 'usr', 'shp', 'cv', 'education'].forEach(x => $('v-' + x).classList.toggle('hide', x !== view));
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.id === 't-' + t));
    if ((t === 'name_sticker' || t === 'cover') && mode !== t)
        setMode(t);
    if (t in PRODUCTS) {
        const [w,h] = t === 'shapes' ? paperSize('spaper','sori') : paperSize('paper','ori');
        pageStyle(w,h);
    }
    if (t === 'dsn') switchLibraryProduct(mode);
    if (t === 'usr')
        loadUsers().catch(e => $('umsg').textContent=e.message);
}
function fontStack(family, schoolLabel = false) {
    const localFonts = schoolLabel ? '"NS Picture Sinhala", "NS Picture Tamil", ' : '';
    const fallbacks = localFonts + '"Noto Sans Sinhala", "Iskoola Pota", "Nirmala UI", "Sinhala Sangam MN", sans-serif';
    return family ? `${JSON.stringify(family)}, ${fallbacks}` : fallbacks;
}
function fontMetadata(font) {
    let params = new URLSearchParams();
    try { params = new URLSearchParams(new URL(font.url).hash.slice(1)); } catch {}
    return {name:font.name,kind:font.kind,language:params.get('language'),english:params.get('english'),format:params.get('format')};
}
function fontChoices() {
    const choices = new Map(BASE);
    for (const font of fonts) choices.set(font.name,font.kind);
    return Array.from(choices,([name,kind]) => [
        name, `${name} (${kind})`+(fontLoadErrors.has(name) ? ' · uploaded file unavailable' : '')
    ]);
}
function selectFontValue(select,value) {
    select.querySelectorAll('[data-saved-font]').forEach(option=>option.remove());
    if (![...select.options].some(option=>option.value===value)) {
        const option = new Option(value+' (unavailable)',value);
        option.dataset.savedFont = '';
        select.add(option);
    }
    select.value = value;
    window.nsFontPicker?.refresh();
}
function populateFontMenus() {
    const options = fontChoices();
    const cvFont = $('cvfont');
    if (cvFont) {
        const selected = cvFont.value;
        const cvOptions = new Map([['Noto Sans Tamil','Noto Sans Tamil'],...options]);
        cvFont.replaceChildren(...Array.from(cvOptions,([value,label])=>new Option(label,value)));
        if (selected) selectFontValue(cvFont,selected);
    }
    window.nsFontPicker?.setCatalog([...BASE.map(([name,kind])=>({name,kind})),...fonts.map(fontMetadata)]);
    for (const select of document.querySelectorAll('.fs')) {
        const value = select.value || BASE[0][0];
        select.replaceChildren(...options.map(([name,label])=>new Option(label,name)));
        selectFontValue(select,value);
    }
}
function validTypography(id,value) {
    if (id.startsWith('f') || id==='sf') return typeof value==='string' && Boolean(value.trim());
    return (typeof value==='number' || (typeof value==='string' && value.trim())) &&
        Number.isFinite(+value) && +value>0;
}
function defaultTypography(id) {
    switch (id) {
        case 's1': return mode==='cover' ? 36 : 20;
        case 's2': return mode==='cover' ? 22 : 14;
        case 'sfs': return 12;
        default: return BASE[0][0];
    }
}
function typography(kind,id,override) {
    if (validTypography(id,override)) return override;
    const value = defaults[kind][id];
    return validTypography(id,value) ? value : defaultTypography(id);
}
function restoreTypography(kind, saved, controls = {}) {
    defaults[kind] = {...saved};
    for (const id of fields[kind]) {
        if (!validTypography(id,defaults[kind][id]) && validTypography(id,controls[id])) {
            defaults[kind][id] = controls[id];
        }
    }
}
/* ---------- rows ---------- */
const sinhalaText = /\p{Script=Sinhala}/u;
function stickerLegacyProfile(name) {
    const face = fonts.find(font=>font.name===name && font.kind==='legacy');
    return face ? nsSinhalaLegacy.encodingFor({...face,...fontMetadata(face)}) : '';
}
function renderStickerText(node,text,family,localFonts) {
    node.textContent = text;
    if (!sinhalaText.test(text) || !fonts.some(font=>font.name===family && font.kind==='legacy')) return;
    const codec = fontLoadErrors.has(family) ? '' : stickerLegacyProfile(family);
    const parts = text.split(/([\p{Script=Sinhala}\u200C\u200D]+(?:[.,!?;:'’–-]+(?=[\s\p{Script=Sinhala}]|$))?)/u);
    node.replaceChildren(...parts.filter(Boolean).map(part=>{
        const span = document.createElement('span');
        const encoded = sinhalaText.test(part) ? nsSinhalaLegacy.toLegacy(part,codec) : '';
        span.textContent = encoded || part;
        if (!encoded) span.style.fontFamily = fontStack('Arial',localFonts);
        return span;
    }));
}
function stickerLineFont(row, key) {
    const group = key === 'n' ? 'f1' : 'f2';
    return row.style?.lineFonts?.[key] || defaults.rows.lineFonts?.[key] ||
        typography('rows',group,row.style?.[group]);
}
function stickerLineFormat(style, key, field) {
    const group = key === 'n' ? 'name' : 'other';
    return {
        ...(style?.[group] || formatState[group]),
        ...field?.format,
        ...defaults.rows.lineFormats?.[key],
        ...style?.lineFormats?.[key]
    };
}
function schoolLabelSettings(row) {
    if (mode !== 'name_sticker' || $('sticker-format')?.value !== 'school') return null;
    if (row && designs.find(design => design.id === row.d)?.config?.fieldLayout) return null;
    const selectedLanguage = row?.schoolLabel?.language || $('sticker-label-language').value;
    const language = Object.hasOwn(schoolLabelLanguages, selectedLanguage) ? selectedLanguage : 'en';
    const separator = (row?.schoolLabel?.separator || $('sticker-label-separator').value) === '-' ? '-' : ':';
    const gap = id => {
        const value = $(id)?.value;
        return value && Number.isFinite(+value) && +value >= 0 ? Number(value) : null;
    };
    return {language, labels:schoolLabelLanguages[language], separator,
        before:gap('school-gap-before'), after:gap('school-gap-after')};
}
function currentStickerLineNames(row) {
    return schoolLabelSettings(row)?.labels || stickerLineNames[mode];
}
function schoolLabelRowControls(row) {
    const controls = document.createElement('div');
    controls.className = 'property-fields';
    for (const [key, title, options, defaultId] of [
        ['language','Label language for this row',schoolLabelLanguageOptions,'sticker-label-language'],
        ['separator','Separator for this row',schoolLabelSeparatorOptions,'sticker-label-separator']
    ]) {
        const label = document.createElement('label');
        const select = document.createElement('select');
        select.id = 'school-row-' + key;
        label.textContent = title;
        const sheetDefault = $(defaultId).selectedOptions[0]?.textContent;
        select.replaceChildren(new Option(sheetDefault ? `Use sheet default (${sheetDefault})` : 'Use sheet default',''),
            ...options.map(([value,text]) => new Option(text,value)));
        select.value = row.schoolLabel?.[key] || '';
        select.onchange = () => {
            if (select.value) (row.schoolLabel ??= {})[key] = select.value;
            else if (row.schoolLabel) {
                delete row.schoolLabel[key];
                if (!Object.keys(row.schoolLabel).length) delete row.schoolLabel;
            }
            renderRows();
            $(select.id)?.focus({preventScroll:true});
            if ($('pages').children.length) gen();
            window.dispatchEvent(new Event('ns-edit-completed'));
        };
        label.append(select);
        controls.append(label);
    }
    return controls;
}
function schoolFieldStyle(rowStyle, key, part) {
    const group = key === 'n' ? 'name' : 'other';
    return {
        ...(rowStyle?.[group] || formatState[group]),
        ...(part === 'caption' ? {bold:true} : {}),
        ...defaults.rows.schoolFieldStyles?.[key]?.[part],
        ...rowStyle?.schoolFieldStyles?.[key]?.[part]
    };
}
function setStickerRowText(index, key, value) {
    rows[index][key] = value;
}
function renderRows() {
    const schoolLabel = schoolLabelSettings();
    if ($('sticker-format-settings')) {
        $('sticker-format-settings').hidden = mode !== 'name_sticker';
        $('sticker-label-options').hidden = !schoolLabel;
    }
    $('rows').innerHTML = heads() +
        rows.map((r, i) => `<tr class="${selected.rows===r?'selected-row':''}"><td><button type="button" onclick="selectRow('rows',${i})">${i+1}</button></td>` +
            stickerLineKeys.map(key => {
                const value = esc(r[key] ?? '');
                const attributes = `data-text-layer="${key}" style="font-family:${esc(fontStack(stickerLineFont(r,key),!!schoolLabel))}" oninput="setStickerRowText(${i},'${key}',this.value)"`;
                const control = key === 'sc' && (schoolLabel || designs.find(design=>design.id===r.d)?.config?.fieldLayout)
                    ? `<textarea ${attributes} rows="2" placeholder="Enter a school name or add a line break">\n${value}</textarea>`
                    : `<input ${attributes} value="${value}">`;
                return `<td>${control}</td>`;
            }).join('') +
            `<td><button type="button" class="dpk" data-i="${i}" data-d="${r.d}" onclick="openPick(this)"></button><td style="width:70px"><input type="number" value="${r.q}" oninput="rows[${i}].q=+this.value"><td><button onclick="rows.splice(${i},1);renderRows()">✕</button></tr>`).join('');
    paintPickers($('rows'));
}
function addRow() {
    const l = rows[rows.length - 1] || {};
    rows.push({ n: '', c: l.c || '', s: l.s || '', sc: l.sc || '', q: 1, d: l.d ?? -1 });
    renderRows();
}
['f1', 'f2'].forEach(i => $(i).onchange = renderRows);
/* ---------- rendering ---------- */
function sticker(c, lines, w, h, fa, fb, sa, sb2, style, schoolLabel) {
    const cfg = c || (schoolLabel ? {bw:.9,bs:'double'} : {});
    const portrait=isPortraitSticker(cfg);
    const visibleFields=portrait ? new Set(lines.flatMap((line,index)=>
        String(line?.text??line??'').trim()?[line?.key??stickerLineKeys[index]]:[])) : null;
    const stacked=portrait&&(cfg.stackedPortrait||style?.stackedPortrait);
    const centerSchool=portrait&&!visibleFields.has('c');
    const fieldLayout = portraitTextLayout(cfg,centerSchool,stacked,visibleFields);
    if (fieldLayout) schoolLabel = null;
    const layout=style?.layout||{};
    const safeArea=cfg.rect||cfg.textArea;
    const area=(layout.custom?layout.area:null)||safeArea||
        (layout.align||layout.vertical||layout.gap!==undefined?{x:5,y:5,w:90,h:90}:null);
    const el = document.createElement('div');
    el.className = 'stk';
    el.style.cssText = `width:${w}mm;height:${h}mm;background:linear-gradient(135deg,${cfg.b1 || '#fff'},${cfg.b2 || '#fff'});` +
        `border:${cfg.bw ?? 0.4}mm ${cfg.bs || 'solid'} ${cfg.bc || '#000'};border-radius:${cfg.br || 0}mm;padding:0 ${w * .05}mm`;
    const artwork = cfg.bg && cfg.aspect>0 && $('ratioLock').checked
        ? {w:Math.min(w,h*cfg.aspect),h:Math.min(w/cfg.aspect,h)} : {w,h};
    const boxStyle = v => ({
        left:((w-artwork.w)/2+artwork.w*v.x/100)+'mm',
        top:((h-artwork.h)/2+artwork.h*v.y/100)+'mm',
        width:artwork.w*v.w/100+'mm', height:artwork.h*v.h/100+'mm'
    });
    el._artwork=artwork;
    if(cfg.bg){const bg=document.createElement('img');bg.src=cfg.bg;bg.style.cssText='position:absolute;inset:0;width:100%;height:100%;transform:none;object-fit:fill';Object.assign(bg.style,boxStyle({x:0,y:0,w:100,h:100}));bg.alt='';el.appendChild(bg);}
    if(cfg.original && !schoolLabel)return el;
    if(cfg.rect){const r=document.createElement('div');const v=cfg.rect;r.className='art-panel';r.style.cssText=`position:absolute;left:${v.x}%;top:${v.y}%;width:${v.w}%;height:${v.h}%;background:${v.color};border:${v.border||0}px solid ${v.stroke||'#000'};border-radius:${v.radius||0}px;`;Object.assign(r.style,boxStyle(v));el.appendChild(r);}
    const t = document.createElement('div');
    if(cfg.bg){t.style.width='67%';t.style.marginRight='25%';}
    t.className = 't';
    if(area){const v=area;t.style.cssText=`position:absolute;left:${v.x}%;top:${v.y}%;width:${v.w}%;height:${v.h}%;margin:0;display:flex;flex-direction:column;justify-content:center;padding:2%;box-sizing:border-box;`;}
    if (cfg.img)
        t.style[cfg.is === 'left' ? 'paddingLeft' : 'paddingRight'] = (h * (cfg.iz || 70) / 100 * 0.9) + 'mm';
    if(area)Object.assign(t.style,boxStyle(area));
    t.style.textAlign = cfg.al || 'left';
    if(area){t.style.justifyContent=({top:'flex-start',bottom:'flex-end'})[layout.vertical]||'center';t.style.gap=(layout.gap??1)+'px';t.style.overflow='hidden';t.style.padding='1%';}
    if (schoolLabel) {
        el.classList.add('school-sticker');
        el.dataset.x = '';
        t.classList.add('school-sticker-text');
        t.style.display = 'grid';
        t.style.columnGap = '0';
        const defaultGap = area ? (layout.gap ?? 1) + 'px' : '.5em';
        t.style.setProperty('--school-gap-before', schoolLabel.before === null ? defaultGap : schoolLabel.before + 'mm');
        t.style.setProperty('--school-gap-after', schoolLabel.after === null ? defaultGap : schoolLabel.after + 'mm');
        t.style.alignContent = ({top:'start',bottom:'safe end'})[layout.vertical] || 'safe center';
        if (!area) t.style.height = '90%';
    } else {
        if (!area) t.style.maxHeight = '100%';
    }
    const fieldBoxes = new Map();
    if (fieldLayout) {
        el.classList.add('illustrated-sticker');
        el.dataset.x = '';
        t.classList.add('illustrated-sticker-text');
        t.style.cssText = 'position:absolute;inset:0';
    }
    lines.forEach((x, i) => {
        const d = document.createElement('div');
        const key = typeof x === 'object' ? x.key : stickerLineKeys[i];
        const label = schoolLabel?.labels[stickerLineKeys.indexOf(key)];
        d.className = 'ln';
        if (x?.key) d.dataset.textLayer = key;
        const offset = x?.arrangeOffset ?? layout.lineOffsets?.[x?.key];
        const moved=Number.isFinite(offset?.x) && Number.isFinite(offset?.y);
        if (moved && !fieldLayout?.[key]) {
            d.style.transform = `translate(${artwork.w*offset.x/100}mm,${artwork.h*offset.y/100}mm)`;
        }
        const text = String((typeof x==='object'?x.text:x) ?? '');
        const spacing=style?.lineSpacing?.[key];
        if (Number.isFinite(spacing)) d.dataset.lineSpacing = spacing;
        const isName = typeof x==='object' ? x.group==='name' : i===0;
        const family = x?.font || (isName ? fa : fb);
        const localFonts = Boolean(schoolLabel || fieldLayout);
        d.style.fontFamily = fontStack(family,localFonts);
        d.style.fontSize = (isName ? sa : sb2) + 'pt';
        if (!label) {
            if (stickerLineKeys.includes(key)) {
                const format = stickerLineFormat(style, key, fieldLayout?.[key]);
                paintTextFormat(d, format);
                const size = format.size || fieldLayout?.[key]?.size;
                if (size) d.style.fontSize = size + 'pt';
            } else applyFormat(d, isName ? 'name' : 'other', style);
        }
        if(area){d.style.textAlign=layout.align||d.style.textAlign||cfg.al||'center';d.style.flexShrink='0';d.style.minWidth='0';} if(typeof x==='object'){if(x.size)d.style.fontSize=x.size+'pt';if(x.color)d.style.color=x.color;}
        if (schoolLabel) {
            const value = document.createElement('span');
            value.className = 'school-sticker-value';
            value.textContent = text;
            d.style.textAlign = 'left';
            d.style.whiteSpace = 'pre-wrap';
            d.style.lineHeight = '1.25';
            if (label) {
                const caption = document.createElement('strong');
                caption.dataset.schoolCaption = '';
                caption.lang = schoolLabel.language;
                caption.textContent = label;
                const separator = document.createElement('span');
                separator.className = 'school-sticker-separator';
                separator.textContent = schoolLabel.separator;
                const captionStyle = schoolFieldStyle(style, x.key, 'caption');
                const valueStyle = schoolFieldStyle(style, x.key, 'value');
                const groupSize = parseFloat(d.style.fontSize);
                const captionSize = captionStyle.size || groupSize;
                const valueSize = valueStyle.size || groupSize;
                const rowSize = Math.max(captionSize,valueSize);
                d.style.fontSize = rowSize + 'pt';
                for (const [node,format,size] of [
                    [caption,captionStyle,captionSize], [separator,captionStyle,captionSize], [value,valueStyle,valueSize]
                ]) {
                    paintTextFormat(node,format);
                    node.style.textAlign = 'left';
                    node.style.fontSize = size / rowSize + 'em';
                    if (format.font) node.style.fontFamily = fontStack(format.font,true);
                }
                renderStickerText(caption,label,captionStyle.font || family,true);
                renderStickerText(value,text,valueStyle.font || family,true);
                d.replaceChildren(caption, separator, value);
            } else {
                d.classList.add('school-sticker-extra');
                renderStickerText(value,text,family,true);
                d.replaceChildren(value);
            }
            d.dataset.fitSize = d.style.fontSize;
        } else {
            renderStickerText(d,text,family,localFonts);
            d.dataset.stickerSize = d.style.fontSize;
        }
        if (fieldLayout) {
            const slot = fieldLayout[key] ? key : 'sc';
            let box = fieldBoxes.get(slot);
            if (!box) {
                box = document.createElement('div');
                box.className = 'illustrated-sticker-field';
                const base=fieldLayout[slot];
                const position=layout.lineOffsets?.[slot];
                Object.assign(box.style, boxStyle(Number.isFinite(position?.x)&&Number.isFinite(position?.y)
                    ? {...base,x:base.x+position.x,y:base.y+position.y} : base));
                fieldBoxes.set(slot, box);
                t.appendChild(box);
            }
            d.style.textAlign = stacked || (centerSchool && key === 'sc') ? 'center' : layout.align || d._nsFx?.align || 'center';
            d.classList.toggle('illustrated-wrap', slot === 'n' || slot === 'sc' || d.textContent.includes('\n'));
            box.appendChild(d);
        } else t.appendChild(d);
    });
    el.appendChild(t);
    if (cfg.img) {
        const im = document.createElement('img');
        im.src = cfg.img;
        im.style.height = (cfg.iz || 70) + '%';
        im.style[cfg.is === 'left' ? 'left' : 'right'] = '3%';
        el.appendChild(im);
    }
    return el;
}
function fit(root) {
    const ink = document.createElement('canvas').getContext('2d');
    const lineHeights = new Map();
    for (const line of root.querySelectorAll('.stk .ln')) {
        const cells = line.closest('.school-sticker') ? [...line.children] : [line];
        for (const cell of cells) {
            const css = getComputedStyle(cell);
            const font = `${css.fontStyle} ${css.fontWeight} 100px ${css.fontFamily}`;
            const spacing=Number(line.dataset.lineSpacing)||100;
            const key = JSON.stringify([font,cell.textContent,spacing]);
            if (!lineHeights.has(key)) {
                // Fallback glyphs and combining marks can extend beyond the selected font's box.
                ink.font = font;
                const glyphs = ink.measureText(cell.textContent);
                const ascent = glyphs.fontBoundingBoxAscent ?? 80;
                const descent = glyphs.fontBoundingBoxDescent ?? 20;
                const overhang = Math.max(0,glyphs.actualBoundingBoxAscent-ascent,glyphs.actualBoundingBoxDescent-descent);
                // Leave room for baseline rounding at small sizes and different print resolutions.
                const automatic=Math.max(1.25,(ascent+descent+2*overhang)/100+.16);
                const inkHeight=(glyphs.actualBoundingBoxAscent+glyphs.actualBoundingBoxDescent)/100;
                lineHeights.set(key,Math.max(inkHeight+.08,automatic*spacing/100));
            }
            cell.style.lineHeight = lineHeights.get(key);
        }
        line.style.fontSize = line.dataset.fitSize ?? line.dataset.stickerSize;
    }
    root.querySelectorAll('.ln:not([data-fit-size],.illustrated-sticker .ln)').forEach(d => {
        let s = parseFloat(d.style.fontSize);
        while (d.scrollWidth > d.clientWidth + 1 && s > 1) {
            s -= .5;
            d.style.fontSize = s + 'pt';
        }
    });
    for (const text of root.querySelectorAll('.stk > .t:not(.illustrated-sticker-text),.illustrated-sticker-field')) {
        const lines = [...text.children];
        const fixedField=text.classList.contains('illustrated-sticker-field');
        const overflows = () => {
            // Reserve room for glyph overhang and rounding when a preview is zoomed or exported.
            const tooTall=fixedField
                ? lines.reduce((height,line)=>height+line.getBoundingClientRect().height,0)>text.getBoundingClientRect().height*.94
                : text.scrollHeight>text.clientHeight+1;
            return tooTall||lines.some(line=>line.scrollWidth>line.clientWidth+1);
        };
        if (!overflows()) continue;
        const sizes = lines.map(line => parseFloat(line.style.fontSize));
        const resize = factor => lines.forEach((line, index) => {
            line.style.fontSize = Math.max(.5, sizes[index] * factor) + 'pt';
        });
        let low = 0, high = 1;
        for (let i = 0; i < 9; i++) {
            const middle = (low + high) / 2;
            resize(middle);
            if (overflows()) high = middle;
            else low = middle;
        }
        resize(low);
    }
}
function stickerGrid(pw,ph,w,h,m,g) {
    const across = (paper,sticker) => Math.floor((paper-2*m+g+1e-7)/(sticker+g));
    return {cols:across(pw,w),rw:across(ph,h)};
}
function fitStickerGrid(pw,ph,w,h,m,g,count) {
    const fixed=stickerGrid(pw,ph,w,h,m,g);
    if (fixed.cols>0 && fixed.rw>0 && fixed.cols*fixed.rw>=count) return {...fixed,w,h};
    let best=null;
    for (let cols=1;cols<=count;cols++) {
        const rw=Math.ceil(count/cols);
        const scale=Math.min((pw-2*m-(cols-1)*g)/(cols*w),(ph-2*m-(rw-1)*g)/(rw*h));
        if (scale>0 && (!best||scale>best.scale)) best={cols,rw,scale,w:w*scale,h:h*scale};
    }
    return best;
}
function useBestStickerOrientation() {
    const [pw,ph]=paperSize('paper','ori');
    const [w,h,m,g]=['sw','sh','mg','gp'].map(id=>+$(id).value);
    if (![pw,ph,w,h,m,g].every(Number.isFinite)||Math.min(w,h,pw-2*m,ph-2*m)<=0||m<0||g<0) {
        return nsNotify('Check the sticker size, paper, margin, and gap.');
    }
    const capacity=(width,height)=>{
        const {cols,rw}=stickerGrid(width,height,w,h,m,g);
        return cols*rw;
    };
    const current=capacity(pw,ph), alternate=capacity(ph,pw);
    if (!current&&!alternate) return nsNotify('This sticker size does not fit in either orientation.');
    if (alternate<=current) return nsNotify(`The current orientation already fits the most stickers at this size (${current} per page).`);
    window.dispatchEvent(new Event('ns-edit-completed'));
    $('ori').value=$('ori').value==='Landscape'?'Portrait':'Landscape';
    $('fp').checked=false;
    $('sticker-packing').value='margin';
    gen();
    window.dispatchEvent(new Event('ns-edit-completed'));
    nsNotify(`${$('ori').value} fits ${alternate} stickers at the current size.`);
}
function buildSheet(box, o) {
    o = o || {};
    const [pw, ph] = o.paper || paperSize('paper', 'ori');
    const m = +$('mg').value, g = +$('gp').value, fp = o.fp ?? $('fp').checked;
    const [width,height] = o.size ?? [+$('sw').value,+$('sh').value];
    const baseW = fp ? pw - 2 * m : width, baseH = fp ? ph - 2 * m : height;
    const packing=!fp && mode==='name_sticker' && o.design==null ? $('sticker-packing').value : 'center';
    const items = [];
    function invalid(message) {
        $('info').textContent=message;
        $('info').classList.add('ns-busy-error');
        return null;
    }
    if (![pw,ph,baseW,baseH,m,g].every(Number.isFinite)||Math.min(pw-2*m,ph-2*m,baseW,baseH)<=0||m<0||g<0) {
        return invalid('Check the sticker size, paper, margin, and gap.');
    }
    const fixed=stickerGrid(pw,ph,baseW,baseH,m,g);
    if (packing!=='one' && (fixed.cols<1||fixed.rw<1)) return invalid('Sticker bigger than paper');
    if (o.sample) {
        for (let i = 0; i < fixed.cols*fixed.rw; i++)
            items.push({ L: o.sample, d: o.design });
    }
    else
        rows.forEach((r,row) => {
            const schoolLabel = schoolLabelSettings(r);
            const L = stickerLineKeys.map(key => ({
                text: r[key], key,
                group: key === 'n' ? 'name' : 'other',
                font: stickerLineFont(r, key)
            })).concat((r.extra || []).map((line, index) => ({
                ...(line && typeof line === 'object' ? line : {text:line}),
                key: 'extra:' + index,
                group: 'other'
            }))).filter(line => String(line.text ?? '').trim());
            if (L.length || designs.some(d => d.id===(o.design ?? r.d) &&
                (d.config?.original || d.config?.fieldLayout || (mode==='cover' && d.product==='cover'))))
                for (let i = 0, copies=Number(r.q)||1; Number.isFinite(copies)&&i < copies; i++)
                    items.push({ L, d: o.design ?? r.randomDesigns?.[i] ?? r.d, style:r.style, row, schoolLabel });
        });
    const grid=packing==='one'
        ? fitStickerGrid(pw,ph,baseW,baseH,m,g,Math.max(1,items.length))
        : {...fixed,w:baseW,h:baseH};
    if (!grid) return invalid('The stickers cannot fit on one page with this margin and gap. Reduce either value or choose larger paper.');
    $('info').classList.remove('ns-busy-error');
    const {cols,rw,w,h,scale}=grid;
    const per=cols*rw;
    const ox = packing==='center' ? (pw - (cols * w + (cols - 1) * g)) / 2 : m;
    const oy = packing==='center' ? (ph - (rw * h + (rw - 1) * g)) / 2 : m;
    capturePreviewViewport.get(box)?.();
    box.replaceChildren();
    let pg;
    items.forEach(({ L, d, style, row, schoolLabel }, i) => {
        if (i % per === 0) {
            pg = document.createElement('div');
            pg.className = 'page';
            pg.style.cssText = `width:${pw}mm;height:${ph}mm`;
            box.appendChild(pg);
        }
        const k = i % per;
        const cfg = designs.find(x => x.id === d)?.config;
        const s = sticker(cfg,L,w,h,typography('rows','f1',style?.f1),typography('rows','f2',style?.f2),
            typography('rows','s1',style?.s1 ?? o.s1),typography('rows','s2',style?.s2 ?? o.s2),style,schoolLabel);
        s._cfg = cfg || {};
        if (row !== undefined) s.dataset.row = row;
        s.style.left = (ox + (k % cols) * (w + g)) + 'mm';
        s.style.top = (oy + Math.floor(k / cols) * (h + g)) + 'mm';
        pg.appendChild(s);
    });
    fit(box);
    return { pw, ph, cols, rw, w, h, scale, count: items.length, pages: box.children.length };
}
function pageStyle(pw, ph) {
    let st = document.getElementById('pgst');
    if (!st) {
        st = document.createElement('style');
        st.id = 'pgst';
        document.head.appendChild(st);
    }
    st.textContent = `@page{size:${pw}mm ${ph}mm;margin:0}`;
}
function gen() {
    const r = buildSheet($('pages'));
    if (!r)
        return;
    pageStyle(r.pw, r.ph);
    if (document.fonts.status === 'loading') {
        document.fonts.ready.then(() => fit($('pages')));
    }
    const unit = (mode === 'cover' ? 'cover' : 'sticker') + (r.count === 1 ? '' : 's');
    const fitted=r.scale<1?` · ${r.w.toFixed(2)} × ${r.h.toFixed(2)} mm fitted size`:'';
    $('info').textContent = `${r.count} ${unit} · ${r.cols}×${r.rw} per page · ${r.pages} page(s)${fitted}`;
    return r.count > 0;
}
/* ---------- designs (admin) ---------- */
$('im').onchange = (e) => {
    const f = e.target.files?.[0];
    if (!f)
        return;
    const r = new FileReader();
    r.onload = () => {
        const i = new Image();
        i.onload = () => {
            const k = Math.min(1, 1500 / Math.max(i.width, i.height));
            const c = document.createElement('canvas');
            c.width = i.width * k;
            c.height = i.height * k;
            c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
            img = c.toDataURL('image/png'); artAspect=i.width/i.height;
            prevD();
        };
        i.src = r.result;
    };
    r.readAsDataURL(f);
};
let artAspect=null, artFieldLayout=null, artDefaultSize=null, artStackedPortrait=false;
const dcfg = () => ({
    ...($('dp').value === 'name_sticker' && artFieldLayout ? {fieldLayout:artFieldLayout} : {}),
    ...($('dp').value === 'name_sticker' && artDefaultSize ? {defaultSize:artDefaultSize} : {}),
    ...($('dp').value === 'name_sticker' && artStackedPortrait ? {stackedPortrait:true} : {}),
    original: $('artOriginal').checked, aspect: artAspect, rect: $('artRect').checked ? Object.fromEntries(['x','y','w','h','color','border','stroke','radius'].map(k=>[k,['color','stroke'].includes(k)?$('art_'+k).value:Number($('art_'+k).value)])) : null,
    b1: $('b1').value, b2: $('b2').value, bc: $('bc').value, bw: +$('bw').value, bs: $('bs').value,
    br: +$('br').value, al: $('al').value, is: $('is').value, iz: +$('iz').value, img: $('fullbg').checked ? null : img, bg: $('fullbg').checked ? img : null, category: $('categoryName').value.trim() || 'Uncategorized',
});
function prevD() {
    const p = $('dprev');
    p.innerHTML = '';
    const cover = $('dp').value === 'cover';
    const config = dcfg();
    const [width,height] = templateStickerSize(config) || (cover ? [55,78] : [90,45]);
    const s = sticker(config, cover ? COVER_SAMPLE : SAMPLE, width, height, 'Iskoola Pota', 'Iskoola Pota', cover ? 11 : 16, cover ? 8 : 11);
    p.style.height = height+'mm';
    s.style.position = 'relative';
    p.appendChild(s);
    fit(p);
}
async function saveD() {
    if (!$('dn').value) {
        nsNotify('Name?');
        return;
    }
    const row = { name: $('dn').value, config: dcfg(), product: $('dp').value };
    if (me.role === 'admin')
        row.is_public = $('dv').value === '1';
    const { error } = editId !== null
        ? await sb.from('designs').update(row).eq('id', editId)
        : await sb.from('designs').insert({ ...row, is_public: me.role === 'admin' && $('dv').value === '1' });
    if (error) {
        nsNotify(error.message);
        return;
    }
    resetD();
    await loadAll();
}
function renderLists() {
    refreshCategorySelect($('catList'), $('fprod').value);
    const adm = me.role === 'admin';
    $('dlist').innerHTML = designs.filter(listMatch).map(d => {
        const own = d.owner === me.id;
        const product = d.product || 'name_sticker';
        return `<div class="dcard"><span class="tslot" data-id="${d.id}"></span><div class="dnm"><b>${esc(d.name)}</b><small><span>${PRODUCTS[d.product || 'name_sticker'] || d.product}</span> · <span>${d.is_public ? 'Public' : 'Personal'}</span>${adm ? ' · ' + esc(ownerMap[d.owner || ''] || '—') : ''}</small></div><div class="dbt">` +
            ($('t-'+product) ? `<button class="p" onclick="useLibraryDesign(${d.id})">Use template</button>` : '') +
            `<button onclick="designPdf(${d.id})">Save PDF</button>` +
            (d.builtin ? `<button onclick="editD(${d.id})">Customize copy</button>` : '') +
            (adm && !d.builtin ? `<button onclick="togPub(${d.id},${!d.is_public})">${d.is_public ? 'Make personal' : 'Make public'}</button>` : '') +
            (!d.builtin && (adm || (own && !d.is_public)) ? `<button onclick="editD(${d.id})">Edit</button>` : '') +
            (!d.builtin && (adm || own) ? `<button onclick="delD(${d.id})">Delete</button>` : '') + '</div></div>';
    }).join('') || 'No designs match these filters.';
    $('dlist').querySelectorAll('.tslot').forEach(s => s.replaceWith(thumbOf(+s.dataset.id, 200)));
}
function templateStickerSize(config) {
    const size = config?.defaultSize;
    return Array.isArray(size) && size.length === 2 && size.every(value => Number.isFinite(value) && value >= 5 && value <= 1000)
        ? size : null;
}
function setTemplateStickerSize(size) {
    $('fp').checked = false;
    for (const [index,id] of ['sw','sh'].entries()) {
        $(id).value = size[index];
        $(id).dispatchEvent(new Event('ns-measurement-sync'));
    }
}
function stickerTemplateOrientation(config) {
    const size=templateStickerSize(config);
    return (config?.aspect || (size?size[0]/size[1]:2)) < 1 ? 'portrait' : 'landscape';
}
function useTemplateSizeOnSheet(config) {
    const size = templateStickerSize(config);
    const w=+$('sw').value,h=+$('sh').value;
    const portrait=stickerTemplateOrientation(config)==='portrait';
    if (mode==='name_sticker' && h>0 && w>0 && (w<h)!==portrait) {
        setTemplateStickerSize(size || (portrait?[60,75]:[90,45]));
        $('ratioLock').checked=true;
    } else if (size && rows.length===1 && w===90 && h===45 && !$('fp').checked) {
        setTemplateStickerSize(size);
    }
}
function useLibraryDesign(id) {
    const design = designs.find(item => item.id === id);
    if (!design) return;
    const product = design.product || 'name_sticker';
    if (!$('t-'+product)) return;
    tab(product);
    if ($('v-des').classList.contains('hide') || mode !== product) return;
    if (!rows.length) addRow();
    const index = Number($('v-des').querySelector('.vertical-editor').dataset.row);
    const row = rows[index] || rows[0];
    row.d = id;
    delete row.randomDesigns;
    useTemplateSizeOnSheet(design.config);
    if (design.config?.fieldLayout) selectRow('rows', rows.indexOf(row));
    else renderRows();
    gen();
    window.dispatchEvent(new Event('ns-edit-completed'));
}
function renderFonts() {
    if (me.role !== 'admin') return;
    const list = $('flist');
    list.replaceChildren();
    for (const font of fonts) {
        const row = document.createElement('div');
        row.style.fontFamily = fontStack(font.name);
        row.append(document.createTextNode(font.name + ' '));
        const status = document.createElement('small');
        const meta = fontMetadata(font);
        status.style.fontFamily = 'system-ui, sans-serif';
        status.textContent = '(' + [meta.english && meta.english !== font.name ? meta.english : '',meta.format,meta.language || font.kind].filter(Boolean).join(' · ') + (fontLoadErrors.has(font.name) ? ' · uploaded file unavailable' : '') + ') ';
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Delete';
        remove.onclick = () => delF(font.id);
        row.append(status, remove);
        list.append(row);
    }
}
async function delD(id) { await sb.from('designs').update({ active: false }).eq('id', id); loadAll(); }
async function delF(id) { await sb.from('fonts').delete().eq('id', id); loadAll(); }
/* ---------- users (admin) ---------- */
async function loadUsers() {
    const { data, error } = await sb.from('profiles').select('*').order('email');
    if (error) throw Error(error.message);
    $('ulist').innerHTML = '<tr><th>Email<th>Shop<th>Role<th>Active<th>Products<th>Access period</tr>' + data.map(u => `<tr><td>${esc(u.email)}<td>${esc(u.shop || '')}
    <td><select onchange="upU('${u.id}',{role:this.value})"><option ${u.role === 'user' ? 'selected' : ''}>user</option><option ${u.role === 'admin' ? 'selected' : ''}>admin</option></select>
    <td><input type="checkbox" style="width:auto" ${u.active ? 'checked' : ''} onchange="upU('${u.id}',{active:this.checked})"><td data-id="${u.id}">${Object.keys(PRODUCTS).map(k => `<label style="flex-direction:row;display:inline-flex;gap:2px"><input type="checkbox" class="pc" value="${k}" style="width:auto" ${(u.products || []).includes(k) ? 'checked' : ''} onchange="saveP(this)">${PRODUCTS[k]}</label>`).join(' ')}<td>${u.role === 'user' ? `<span>${u.access_until ? esc(new Date(u.access_until).toLocaleString('en-LK',{timeZone:'Asia/Colombo'})) : u.active ? 'No expiry' : 'Pending access'}</span> <button type="button" data-grant="${u.id}">Grant access</button>` : 'Administrator'}</tr>`).join('');
    for (const grant of $('ulist').querySelectorAll('[data-grant]')) {
        grant.onclick=()=>nsSuiteSubscriptions.openGrant(grant.dataset.grant,grant.closest('tr').cells[0].textContent);
    }
}
async function upU(id, o) {
    const changes = Object.hasOwn(o, 'active') ? {...o, access_hold: !o.active} : o;
    const { error } = await sb.from('profiles').update(changes).eq('id', id);
    if (error)
        nsNotify(error.message);
}
// Uses the create-user Edge Function (service role stays on the server)
async function mkUser() {
    const { data, error } = await sb.functions.invoke('create-user', {
        body: { email: $('ue').value, password: $('up').value, shop: $('us').value, role: $('ur').value },
    });
    if (error || data?.error) {
        let detail=data?.error || error?.message || 'Unknown error'; try { if(error?.context instanceof Response){const body=await error.context.json();detail=body.error||body.message||detail;} }catch{} $('umsg').textContent=detail+' — check create-user deployment and Supabase Edge Function logs.';
        return;
    }
    const products = Array.from(document.querySelectorAll('.cp:checked')).map(c => c.value);
    const productResult = await sb.from('profiles').update({ products }).eq('id', data.id);
    if(productResult.error){$('umsg').textContent='Account created; product update failed: '+productResult.error.message;return;}
    if(window.saveNewBusinessLogo) {try{await window.saveNewBusinessLogo(data.id)}catch(e){$('umsg').textContent='Account created; logo failed: '+e.message;loadUsers();return;}}
    $('umsg').textContent = 'Created ✓';
    loadUsers();
}
window.addEventListener('DOMContentLoaded',()=>{
    $('session-retry').onclick=restoreSuiteSession;
    restoreSuiteSession();
    sb.auth.onAuthStateChange(event=>{
        if (event==='SIGNED_OUT'&&!$('app').classList.contains('hide')) {
            $('app').classList.add('hide');
            window.setTimeout(()=>location.reload(),0);
        }
    });
});
/* ================= multi-product additions ================= */
function heads() {
    const H = mode === 'cover' || schoolLabelSettings() ? currentStickerLineNames() : ['Name', 'Line 2 (class)', 'Line 3 (subject)', 'Line 4 (school)'];
    return '<tr><th>Row</th>' + H.map(x => '<th>' + x).join('') + '<th>Design<th>Copies<th></tr>';
}
function curDesigns() {
    const f = document.getElementById('dfl')?.value || '';
    return designs.filter(d => (d.product || 'name_sticker') === mode && dMatch(d, f) && (! $('catFilter').value || (d.config?.category||'Uncategorized') === $('catFilter').value));
}
function fillDesigns() {
    refreshCategorySelect($('catFilter'), mode);
    const select = $('dsel');
    const current = +select.value;
    select.innerHTML = dOpts(current);
    $('dselb').dataset.d = select.value;
    paintPickers($('dselb').parentNode);
}
function setMode(m) {
    mode = m;
    $('catFilter').value = '';
    const cv = m === 'cover';
    $('fp').checked = cv;
    $('s1').value = cv ? '36' : '20';
    $('s2').value = cv ? '22' : '14'; defaults.rows.s1=$('s1').value; defaults.rows.s2=$('s2').value; scope.rows='all'; selected.rows=null;
    rows.forEach(r => { r.d = -1; delete r.randomDesigns; });
    fillDesigns();
    renderRows();
    $('pages').innerHTML = '';
    $('info').textContent = '';
}
function paperSize(sel, ori) {
    const v = $(sel).value;
    const [a, b] = v === 'c' ? (document.getElementById(sel+'-custom')?.value || '210,297').split(',').map(Number) : v.split(',').map(Number);
    return $(ori).value === 'Landscape' ? [b, a] : [a, b];
}
async function saveP(el) {
    const td = el.closest('td');
    const products = Array.from(td.querySelectorAll('.pc:checked')).map(c => c.value);
    await upU(td.dataset.id, { products });
}
let shapeRows = [{ sh: 'rect', w: 50, h: 30, q: 10, fill: '#ffffff', stroke: '#000000', text: '' }];
const SH = {
    rect: ['Rectangle', '<rect x="1" y="1" width="98" height="98"/>'],
    round: ['Rounded rectangle', '<rect x="1" y="1" width="98" height="98" rx="16"/>'],
    ellipse: ['Circle / Ellipse', '<ellipse cx="50" cy="50" rx="49" ry="49"/>'],
    tri: ['Triangle', '<polygon points="50,2 98,98 2,98"/>'],
    dia: ['Diamond', '<polygon points="50,2 98,50 50,98 2,50"/>'],
    hex: ['Hexagon', '<polygon points="25,3 75,3 98,50 75,97 25,97 2,50"/>'],
    star: ['Star', '<polygon points="50,3 61,38 98,38 68,60 79,96 50,74 21,96 32,60 2,38 39,38"/>'],
    heart: ['Heart', '<path d="M50 92C10 62 2 36 20 18C35 5 50 18 50 30C50 18 65 5 80 18C98 36 90 62 50 92Z"/>'],
};
const shapeNumberDefaults = {enabled:false,start:'1',end:'50',step:'1',digits:'1',prefix:'',suffix:''};
const shapeNumberLimit = 1000;

function shapeNumberRun(numbering) {
    const {start, end, step, digits} = numbering;
    const values = [start,end,step,digits];
    if (!values.every(value => /^\d{1,9}$/u.test(String(value)))) {
        return {error:'Enter whole numbers for Start, End, Increment and Minimum digits.'};
    }
    const [first,last,increment,width] = values.map(Number);
    if (increment < 1 || width < 1 || width > 9) {
        return {error:'Use an increment of at least 1 and between 1 and 9 minimum digits.'};
    }
    const count = Math.floor(Math.abs(last-first)/increment)+1;
    if (count > shapeNumberLimit) {
        return {error:'Use at most '+shapeNumberLimit+' numbers per row. Shorten the range or increase the increment.'};
    }
    const delta = last < first ? -increment : increment;
    const label = copy => (numbering.prefix || '') + String(first+copy*delta).padStart(width,'0') + (numbering.suffix || '');
    return {count,label};
}

function shapeNumberFields(row, refresh) {
    const section = document.createElement('fieldset');
    section.className = 'shape-numbering';
    section.innerHTML = `<legend>Numbering</legend>
        <label class="shape-number-toggle"><input type="checkbox" id="shape-use-numbering"> Generate a number inside each shape</label>
        <div class="shape-number-fields">
            <label>Start<input data-sequence="start" type="number" min="0" max="999999999" step="1"></label>
            <label>End<input data-sequence="end" type="number" min="0" max="999999999" step="1"></label>
            <label>Increment<input data-sequence="step" type="number" min="1" max="999999999" step="1"></label>
            <label>Minimum digits<input data-sequence="digits" type="number" min="1" max="9" step="1"></label>
            <label>Prefix<input data-sequence="prefix" maxlength="20" placeholder="e.g. A-"></label>
            <label>Suffix<input data-sequence="suffix" maxlength="20"></label>
            <p class="shape-number-summary" role="status"></p>
        </div>`;
    const toggle = section.querySelector('input[type=checkbox]');
    const fields = section.querySelector('.shape-number-fields');
    const status = section.querySelector('.shape-number-summary');
    const numbering = {...shapeNumberDefaults,...row.numbering};
    toggle.checked = Boolean(numbering.enabled);
    fields.hidden = !toggle.checked;
    function updateSummary() {
        const run = shapeNumberRun(numbering);
        status.classList.toggle('ns-busy-error',Boolean(run.error));
        status.textContent = run.error || (run.count === 1 ? '1 shape · '+run.label(0)
            : run.count+' shapes · '+run.label(0)+' to '+run.label(run.count-1));
    }
    for (const field of fields.querySelectorAll('[data-sequence]')) {
        const key = field.dataset.sequence;
        field.value = numbering[key];
        field.addEventListener('input', () => {
            numbering[key] = field.value;
            row.numbering = {...numbering};
            updateSummary();
            refresh();
        });
    }
    toggle.addEventListener('change', () => {
        row.numbering = {...numbering,enabled:toggle.checked};
        renderShapes();
        $('shape-use-numbering')?.focus({preventScroll:true});
        refresh();
    });
    updateSummary();
    return section;
}

function renderShapes() {
    const opt = (k) => Object.keys(SH).map(x => `<option value="${x}" ${x === k ? 'selected' : ''}>${SH[x][0]}</option>`).join('');
    $('srows').innerHTML = '<tr><th>Row<th>Shape<th data-bulk-measure="Width">Width (mm)<th data-bulk-measure="Height">Height (mm)<th>Quantity<th>Fill<th>Border<th>Text<th></tr>' + shapeRows.map((r, i) => `<tr class="${selected.shapeRows===r?'selected-row':''}"><td><button type="button" onclick="selectRow('shapeRows',${i})">${i+1}</button></td><td><select onchange="shapeRows[${i}].sh=this.value">${opt(r.sh)}</select>
    <td style="width:70px"><input type="number" min="0.1" step="0.1" data-shape-measure="Width" value="${r.w}" oninput="shapeRows[${i}].w=+this.value">
    <td style="width:70px"><input type="number" min="0.1" step="0.1" data-shape-measure="Height" value="${r.h}" oninput="shapeRows[${i}].h=+this.value">
    <td style="width:70px"><input type="number" value="${r.q}" ${r.numbering?.enabled ? 'disabled title="Set the quantity with the numbering range"' : ''} oninput="shapeRows[${i}].q=+this.value">
    <td style="width:50px"><input type="color" value="${r.fill}" oninput="shapeRows[${i}].fill=this.value">
    <td style="width:50px"><input type="color" value="${r.stroke}" oninput="shapeRows[${i}].stroke=this.value">
    <td><input value="${esc(r.text ?? '')}" ${r.numbering?.enabled ? 'disabled title="The sequence supplies the text"' : ''} style="font-family:${esc(fontStack(typography('shapeRows','sf',r.style?.sf)))}" oninput="shapeRows[${i}].text=this.value">
    <td><button onclick="shapeRows.splice(${i},1);renderShapes()">✕</button></tr>`).join('');
    const table = $('srows');
    for (const source of table.querySelectorAll('[data-shape-measure]')) {
        bindEditingMeasurement(source,source.dataset.shapeMeasure);
    }
    syncEditingMeasurements();
}
$('sf').onchange = renderShapes;
function addShape() {
    const previous = shapeRows.at(-1);
    const row = {...(previous || {sh:'rect',w:50,h:30,q:10,fill:'#ffffff',stroke:'#000000',text:''})};
    delete row.numbering;
    shapeRows.push(row);
    renderShapes();
}
function shapeEl(r, ff, pt, text) {
    const el = document.createElement('div');
    el.className = 'stk shp';
    el.style.cssText = `width:${r.w}mm;height:${r.h}mm;overflow:visible`;
    el.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%" fill="${r.fill}" stroke="${r.stroke}" stroke-width="1.5">${SH[r.sh][1]}</svg>`;
    const fx=r.style?.shape||formatState.shape;el.querySelector('svg').style.filter=nsFilter(fx);el.querySelector('svg')._nsFx=fx;
    if (String(text ?? '').trim()) {
        const w = document.createElement('div');
        w.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center';
        const t = document.createElement('div');
        t.className = 'ln';
        t.textContent = text;
        t.style.cssText += `width:76%;text-align:center;font-size:${pt}pt`;
        t.style.fontFamily = fontStack(ff);
        applyFormat(t, 'shape', r.style);
        w.appendChild(t);
        el.appendChild(w);
    }
    return el;
}
function validShapeSize(row) {
    return Number.isFinite(+row.w) && Number.isFinite(+row.h) &&
        row.w>0 && row.h>0 && Object.hasOwn(SH,row.sh);
}
function shapeOutputSettings() {
    const [pw,ph] = paperSize('spaper','sori');
    return {
        pw, ph, margin:+$('smg').value, gapX:+$('sgp').value, gapY:+$('sgpy').value,
        cutMarks:$('shape-cut-marks').checked, ruler:$('shape-show-ruler').checked,
        font:typography('shapeRows','sf'), size:typography('shapeRows','sfs')
    };
}
function validShapeOutput({pw,ph,margin,gapX,gapY,ruler}) {
    return [pw,ph,margin,gapX,gapY].every(Number.isFinite) &&
        Math.min(pw,ph)>0 && Math.min(margin,gapX,gapY)>=0 &&
        pw>2*margin && ph>2*margin+(ruler ? shapeRulerHeight : 0) &&
        (!ruler || pw-2*margin>=50);
}
function buildShapes(box, {settings = shapeOutputSettings(), reprint} = {}) {
    const {pw,ph,margin,gapX,gapY,ruler,font,size} = settings;
    const top = margin+(ruler ? shapeRulerHeight : 0);
    const status = $('sinfo');
    const items = [];
    function invalid(message) {
        if (!reprint) {
            status.textContent = message;
            status.classList.add('ns-busy-error');
        }
        return null;
    }
    if (!validShapeOutput(settings)) {
        return invalid('Enter valid paper, margin and gaps. The 50 mm ruler needs at least 50 mm of printable width.');
    }
    if (!reprint) status.classList.remove('ns-busy-error');
    const source = reprint ? [reprint.row] : shapeRows;
    for (const [row,r] of source.entries()) {
        const run = r.numbering?.enabled ? shapeNumberRun(r.numbering) : null;
        if (run?.error) return invalid('Row '+(row+1)+': '+run.error);
        if (!validShapeSize(r)) continue;
        const count = run?.count ?? (r.q||0);
        for (let copy=0;copy<count;copy++) {
            if (!reprint || reprint.copies.has(copy)) items.push({r,row,copy,text:run ? run.label(copy) : r.text});
        }
    }
    items.sort((a,b) => b.r.h-a.r.h || b.r.w-a.r.w);
    capturePreviewViewport.get(box)?.();
    box.replaceChildren();
    let pg, rectangles, x, y, rowH, tooBig = 0;
    function newPage() {
        if (pg) addShapeGuides(pg,rectangles,settings);
        pg = document.createElement('div');
        pg.className = 'page';
        pg.style.cssText = `width:${pw}mm;height:${ph}mm`;
        box.appendChild(pg);
        rectangles = [];
        x = margin;
        y = top;
        rowH = 0;
    }
    newPage();
    for (const {r,row,copy,text} of items) {
        const w = +r.w, h = +r.h;
        if (w>pw-2*margin || h>ph-margin-top) tooBig++;
        if (x+w>pw-margin+0.01 && x>margin) {
            x = margin;
            y += rowH+gapY;
            rowH = 0;
        }
        if (y+h>ph-margin+0.01 && y>top) newPage();
        const el = shapeEl(r,validTypography('sf',r.style?.sf) ? r.style.sf : font,
            validTypography('sfs',r.style?.sfs) ? r.style.sfs : size,text);
        el.dataset.row = row;
        el.dataset.copy = copy;
        const place = reprint ? null : r.positions?.[copy];
        const left = Number.isFinite(place?.x) ? Math.max(0,Math.min(Math.max(0,pw-w),place.x)) : x;
        const minimumY = ruler ? top : 0;
        const above = Number.isFinite(place?.y) ? Math.max(minimumY,Math.min(Math.max(minimumY,ph-h),place.y)) : y;
        el.style.left = left+'mm';
        el.style.top = above+'mm';
        pg.appendChild(el);
        rectangles.push({x:left,y:above,w,h});
        x += w+gapX;
        rowH = Math.max(rowH,h);
    }
    addShapeGuides(pg,rectangles,settings);
    fit(box);
    return {pw,ph,count:items.length,pages:box.children.length,tooBig};
}
function genShapes() {
    const r = buildShapes($('spages'));
    if (!r) return;
    pageStyle(r.pw, r.ph);
    $('sinfo').textContent = `${r.count} shapes · ${r.pages} page(s)` + (r.tooBig ? ` · ${r.tooBig} larger than the page!` : '');
    return r.count > 0;
}
/* ---------- per-row designs & visibility ---------- */
function randomCategory(){const pool=curDesigns();if(!$('catFilter').value||!pool.length){nsNotify('Choose a category with designs first.');return;}const kind=$('randomMode').value;let bag=[];const pick=()=>{if(kind==='repeat')return pool[Math.floor(Math.random()*pool.length)].id;if(!bag.length)bag=pool.slice();return bag.splice(Math.floor(Math.random()*bag.length),1)[0].id;};const same=kind==='same'?pick():null;for(const r of rows){const n=Math.max(1,Math.min(5000,Math.ceil(Number(r.q)||1)));r.randomDesigns=Array.from({length:n},()=>same??pick());r.d=r.randomDesigns[0];}renderRows();gen();}
function dlabel(d) { return d.name + (d.is_public === false ? ' (personal)' : ''); }
function dOpts(sel) {
    const list = curDesigns(), cur = designs.find(x => x.id === sel);
    if (cur && !list.includes(cur) && (cur.product || 'name_sticker') === mode)
        list.push(cur); // keep a hidden chosen design visible
    return '<option value="-1">Plain border</option>' +
        list.map(d => `<option value="${d.id}" ${d.id === sel ? 'selected' : ''}>${esc(dlabel(d))}</option>`).join('');
}
function applyAll() {
    const id=+$('dsel').value;
    useTemplateSizeOnSheet(designs.find(item=>item.id===id)?.config);
    rows.forEach(row=>{row.d=id;delete row.randomDesigns;});
    $('dselb').dataset.d=$('dsel').value;
    renderRows();
    paintPickers($('dselb').parentNode);
    if ($('pages').children.length) gen();
}
async function togPub(id, pub) {
    const { error } = await sb.from('designs').update({ is_public: pub }).eq('id', id);
    if (error)
        nsNotify(error.message);
    loadAll();
}
/* ---------- edit & filters ---------- */
let editId = null;
function dMatch(d, own) {
    if (!own)
        return true;
    if (own === 'pub')
        return !!d.is_public;
    if (own === 'mine')
        return d.owner === me.id;
    return d.owner === own;
}
function listMatch(d) {
    const q = $('fq').value.trim().toLowerCase(), p = $('fprod').value, v = $('fvis').value;
    return (!$('catList').value || (d.config?.category||'Uncategorized')===$('catList').value) && dMatch(d, $('fown').value) && (d.product || 'name_sticker') === p &&
        (!v || String(+!!d.is_public) === v) && (!q || d.name.toLowerCase().includes(q));
}
function designCategories(product) {
    return [...new Set(designs.filter(d => (d.product || 'name_sticker') === product)
        .map(d => d.config?.category || 'Uncategorized'))].sort((a,b) => a.localeCompare(b));
}
function refreshCategorySelect(select, product) {
    const previous = select.value;
    const categories = designCategories(product);
    select.replaceChildren(new Option('All categories',''),...categories.map(c => new Option(c,c)));
    select.value = categories.includes(previous) ? previous : '';
}
function refreshDesignCategoryOptions() {
    $('categoryOptions').replaceChildren(...designCategories($('dp').value).map(c => new Option(c,c)));
}
function switchLibraryProduct(product) {
    const select = $('fprod');
    if (select.dataset.product !== product) $('catList').value = '';
    select.dataset.product = product;
    select.value = product;
    $('design-library-heading').textContent = product === 'cover' ? 'Cover page designs' : 'Name sticker designs';
    renderLists();
}
function fillFilters() {
    refreshCategorySelect($('catFilter'), mode);
    refreshCategorySelect($('catList'), $('fprod').value);
    refreshDesignCategoryOptions();
    const owners = me.role === 'admin' ? Object.entries(ownerMap).map(([id, n]) => `<option value="${id}">${n}</option>`).join('') : '';
    const base = '<option value="">All designs</option><option value="mine">My designs</option>';
    const set = (id, html) => {
        const e = $(id), v = e.value;
        e.innerHTML = html;
        e.value = v;
        if (!e.value)
            e.selectedIndex = 0;
    };
    set('fown', base + owners);
    set('dfl', base + '<option value="pub">Public only</option>' + owners);
}
function editD(id) {
    const d = designs.find(x => x.id === id);
    if (!d)
        return;
    const c = d.config;
    editId = d.builtin ? null : id;
    artAspect=c.aspect||null; artFieldLayout=c.fieldLayout||null; artDefaultSize=templateStickerSize(c); artStackedPortrait=!!c.stackedPortrait; $('artOriginal').checked=!!c.original; $('artRect').checked=!!c.rect; if(c.rect)for(const k of Object.keys(c.rect)){if($('art_'+k))$('art_'+k).value=c.rect[k];}
    img = c.bg || c.img || null; $('fullbg').checked=!!c.bg; $('categoryName').value=c.category||'';
    $('dn').value = d.name;
    $('dp').value = d.product || 'name_sticker';
    refreshDesignCategoryOptions();
    $('dv').value = d.is_public ? '1' : '0';
    $('b1').value = c.b1 || '#ffffff';
    $('b2').value = c.b2 || '#ffffff';
    $('bc').value = c.bc || '#000000';
    $('bw').value = String(c.bw ?? 1);
    $('bs').value = c.bs || 'solid';
    $('br').value = String(c.br || 0);
    $('al').value = c.al || 'left';
    $('is').value = c.is || 'right';
    $('iz').value = String(c.iz || 70);
    $('savebtn').textContent = d.builtin ? 'Save as new design' : 'Update design';
    $('cancelbtn').classList.remove('hide');
    prevD();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}
function resetD() {
    editId = null; artAspect=null; artFieldLayout=null; artDefaultSize=null; artStackedPortrait=false; $('artOriginal').checked=false; $('artRect').checked=false;
    img = null; $('fullbg').checked=false; $('categoryName').value='';
    $('dn').value = '';
    $('im').value = '';
    $('savebtn').textContent = 'Save design';
    $('cancelbtn').classList.add('hide');
    $('dprev').innerHTML = '';
}

/* ================= thumbnails & design picker ================= */
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MM = 96 / 25.4;
const SAMPLE = ['සේභා විජයසිංහ', '6 ශ්‍රේණිය A', 'සිංහල', 'හේනේගම මධ්‍ය මහා විද්‍යාලය'];
const COVER_SAMPLE = ['Mathematics', 'Student name', 'Grade 8', 'School'];
const TH = new Map();
let tstage = null;
function thumbEl(cfg, key, tw, cover = false) {
    tw = tw || 132;
    const [width,height] = templateStickerSize(cfg) || (cover ? [90,127] : [90,45]);
    if (height > width) tw = Math.min(tw, tw <= 84 ? 48 : 112);
    let src = TH.get(key);
    if (!src) {
        if (!tstage) {
            tstage = document.createElement('div');
            tstage.id = 'thumbstage';
            document.body.appendChild(tstage);
        }
        const s = sticker(cfg || null, cover ? COVER_SAMPLE : SAMPLE, width, height, 'Iskoola Pota', 'Iskoola Pota', 16, 11);
        s.style.left = '0';
        s.style.top = '0';
        tstage.appendChild(s);
        fit(tstage);
        tstage.removeChild(s);
        src = s;
        TH.set(key, s);
    }
    const wrap = document.createElement('span');
    wrap.className = cover ? 'thumb cover-thumb' : 'thumb';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.width = tw + 'px';
    wrap.style.height = (tw * height / width) + 'px';
    const c = src.cloneNode(true);
    c.style.transformOrigin = '0 0';
    c.style.transform = `scale(${tw / (width * MM)})`;
    wrap.appendChild(c);
    return wrap;
}
function thumbOf(id, tw) {
    const d = designs.find(x => x.id === id);
    const product = d ? d.product || 'name_sticker' : mode;
    return thumbEl(d?.config, d ? 'd' + d.id : 'plain-'+product, tw, product === 'cover');
}
function pkName(id) { const d = designs.find(x => x.id === id); return d ? dlabel(d) : 'Plain border'; }
function paintPickers(root) {
    (root || document).querySelectorAll('.dpk').forEach(b => {
        const id = +b.dataset.d;
        b.innerHTML = '';
        b.appendChild(thumbOf(id, 84));
        const s = document.createElement('span');
        s.textContent = pkName(id);
        b.appendChild(s);
    });
}
let pkTarget = null;
function closePick() { $('dpop').classList.add('hide'); pkTarget = null; }
function openPick(btn, anchor = btn) {
    const pop = $('dpop');
    if (pkTarget === btn) { closePick(); return; }
    pkTarget = btn;
    const cur = +btn.dataset.d;
    pop.replaceChildren();
    const label = document.createElement('label');
    label.className = 'design-picker-filters';
    label.textContent = mode === 'cover' ? 'Cover category' : 'Sticker category';
    const categories = document.createElement('select');
    refreshCategorySelect(categories, mode);
    categories.value = $('catFilter').value;
    categories.onchange = () => {
        $('catFilter').value = categories.value;
        fillDesigns();
        pkTarget = null;
        openPick(btn, anchor);
        pop.querySelector('select').focus({preventScroll:true});
    };
    label.append(categories);
    pop.append(label);
    let list = curDesigns();
    const cd = designs.find(x => x.id === cur);
    if (cd && !list.includes(cd) && (cd.product || 'name_sticker') === mode)
        list = list.concat(cd);
    [{ id: -1, name: 'Plain border' }, ...list.map(d => ({ id: d.id, name: dlabel(d) }))].forEach(it => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'dpi' + (it.id === cur ? ' on' : '');
        b.appendChild(thumbOf(it.id, 150));
        const s = document.createElement('span');
        s.textContent = it.name;
        b.appendChild(s);
        b.onclick = () => pickDesign(it.id);
        pop.appendChild(b);
    });
    pop.classList.remove('hide');
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + 'px';
    let top = r.bottom + 4;
    if (top + pop.offsetHeight > innerHeight - 8)
        top = Math.max(8, r.top - pop.offsetHeight - 4);
    pop.style.top = top + 'px';
}
function pickDesign(id) {
    const b = pkTarget;
    closePick();
    if (!b)
        return;
    if (b.id === 'dselb') {
        $('dsel').value = String(id);
        applyAll();
    }
    else {
        useTemplateSizeOnSheet(designs.find(item => item.id === id)?.config);
        rows[+b.dataset.i].d = id; delete rows[+b.dataset.i].randomDesigns;
        b.dataset.d = id;
        paintPickers(b.parentNode);
    }
}
document.addEventListener('click', e => { if (pkTarget && !e.target.closest('#dpop') && !e.target.closest('.dpk,[data-template-trigger]'))
    closePick(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape')
    closePick(); });
addEventListener('scroll', e => { if (pkTarget && !$('dpop').contains(e.target))
    closePick(); }, true);
addEventListener('resize', closePick);
/* ================= PDF export (no external libraries) ================= */
const TT = (en, si) => document.body.classList.contains('si') ? si : en;
function toast(msg, keep) {
    let t = $('toast');
    if (!t) {
        t = document.createElement('div');
        t.id = 'toast';
        t.setAttribute('role', 'status');
        t.setAttribute('data-x', '');
        document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toast.h);
    if (!keep)
        toast.h = setTimeout(() => t.classList.remove('on'), 2800);
}
function rrect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    if (r <= 0) {
        ctx.rect(x, y, w, h);
        return;
    }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}
function drawLn(ctx, ln, P, k) {
    const txt = ln.textContent;
    if (!txt)
        return;
    const r = ln.getBoundingClientRect(), cs = getComputedStyle(ln);
    const x = (r.left - P.left) * k, y = (r.top - P.top) * k, w = r.width * k, h = r.height * k;
    const fs = parseFloat(cs.fontSize) * k;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x-30*k, y-30*k, w+60*k, h+60*k);
    ctx.clip();
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${fs}px ${cs.fontFamily}`;
    ctx.fillStyle = cs.color || '#000';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(txt);
    const asc = m.fontBoundingBoxAscent ?? fs * .8, desc = m.fontBoundingBoxDescent ?? fs * .2;
    const ctr = cs.textAlign === 'center', right = cs.textAlign === 'right';
    ctx.textAlign = ctr ? 'center' : right ? 'right' : 'left';
    const tx = ctr ? x+w/2 : right ? x+w : x, baseline = y+(h-(asc+desc))/2+asc;
    nsCanvasFx(ctx,ln._nsFx,k,()=>ctx.fillText(txt,tx,baseline));
    if (cs.textDecorationLine.includes('underline')) { const start = tx-(ctr?m.width/2:right?m.width:0); ctx.strokeStyle=ctx.fillStyle; ctx.lineWidth=Math.max(1,fs/16); ctx.beginPath(); ctx.moveTo(start,baseline+fs*.1); ctx.lineTo(start+m.width,baseline+fs*.1); ctx.stroke(); }
    ctx.restore();
}
function drawBorder(ctx, x, y, w, h, br, bw, style, col) {
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineCap = 'butt';
    const line = (inset, lw, dash) => {
        ctx.lineWidth = lw;
        ctx.setLineDash(dash || []);
        rrect(ctx, x + inset, y + inset, w - 2 * inset, h - 2 * inset, br - inset);
        ctx.stroke();
    };
    if (style === 'double') {
        const t = bw / 3;
        line(t / 2, t);
        line(bw - t / 2, t);
    }
    else if (style === 'dashed')
        line(bw / 2, bw, [bw * 3, bw * 1.5]);
    else if (style === 'dotted') {
        ctx.lineCap = 'round';
        line(bw / 2, bw, [0.01, bw * 2]);
    }
    else
        line(bw / 2, bw);
    ctx.restore();
}
function drawShape(ctx, el, P, k) {
    const svg = el.querySelector('svg'), e = svg.firstElementChild;
    const r = svg.getBoundingClientRect();
    const x = (r.left - P.left) * k, y = (r.top - P.top) * k, w = r.width * k, h = r.height * k;
    const g = n => +e.getAttribute(n) || 0, tag = e.tagName.toLowerCase();
    let p = new Path2D();
    if (tag === 'rect') {
        const rx = g('rx');
        if (rx && p.roundRect)
            p.roundRect(g('x'), g('y'), g('width'), g('height'), [{ x: rx, y: rx }]);
        else
            p.rect(g('x'), g('y'), g('width'), g('height'));
    }
    else if (tag === 'ellipse')
        p.ellipse(g('cx'), g('cy'), g('rx'), g('ry'), 0, 0, Math.PI * 2);
    else if (tag === 'polygon')
        e.getAttribute('points').trim().split(/\s+/).map(s => s.split(',').map(Number)).forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])), p.closePath();
    else if (tag === 'path')
        p = new Path2D(e.getAttribute('d'));
    const q = new Path2D();
    q.addPath(p, new DOMMatrix([w / 100, 0, 0, h / 100, x, y]));
    ctx.fillStyle = svg.getAttribute('fill');
    nsCanvasFx(ctx,svg._nsFx,k,()=>ctx.fill(q));
    ctx.strokeStyle = svg.getAttribute('stroke');
    ctx.lineWidth = 1.5 * k;
    ctx.lineJoin = 'miter';
    ctx.stroke(q);
    el.querySelectorAll('.ln').forEach(l => drawLn(ctx, l, P, k));
}
function drawStk(ctx, el, P, k) {
    if (el.classList.contains('shp')) {
        drawShape(ctx, el, P, k);
        return;
    }
    const c = el._cfg || {}, r = el.getBoundingClientRect();
    const x = (r.left - P.left) * k, y = (r.top - P.top) * k, w = r.width * k, h = r.height * k;
    const bw = (c.bw ?? 0.4) * MM * k, br = (c.br || 0) * MM * k;
    ctx.save();
    rrect(ctx, x, y, w, h, br);
    ctx.clip();
    const cx = x + w / 2, cy = y + h / 2, hf = (w + h) * 0.70710678 / 2 * 0.70710678;
    const gr = ctx.createLinearGradient(cx - hf, cy - hf, cx + hf, cy + hf);
    gr.addColorStop(0, c.b1 || '#fff');
    gr.addColorStop(1, c.b2 || '#fff');
    ctx.fillStyle = gr;
    ctx.fillRect(x, y, w, h);
    const im = el.querySelector(':scope > img');
    if (im && im.naturalWidth) {
        const ir = im.getBoundingClientRect();
        ctx.drawImage(im, (ir.left - P.left) * k, (ir.top - P.top) * k, ir.width * k, ir.height * k);
    }
    const panel=el.querySelector(':scope > .art-panel');
    if(panel){const pr=panel.getBoundingClientRect(),v=c.rect;ctx.fillStyle=v.color; rrect(ctx,(pr.left-P.left)*k,(pr.top-P.top)*k,pr.width*k,pr.height*k,(v.radius||0)*k);ctx.fill();if(v.border>0){ctx.strokeStyle=v.stroke||'#000';ctx.lineWidth=v.border*k;ctx.stroke();}}
    el.querySelectorAll('.ln').forEach(l => drawLn(ctx, l, P, k));
    ctx.restore();
    if (bw > 0)
        drawBorder(ctx, x, y, w, h, br, bw, c.bs || 'solid', c.bc || '#000');
}
async function pageToJpeg(pg, pw, ph, dpi, fontEmbedCSS) {
    if (pg.querySelector('.school-sticker,.illustrated-sticker')) {
        const {width,height} = pg.getBoundingClientRect();
        const canvas = await htmlToImage.toCanvas(pg, {width,height,pixelRatio:dpi/96,backgroundColor:'#fff',fontEmbedCSS});
        const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .92));
        if (!jpeg) throw Error('The sticker page could not be rendered.');
        return {data:new Uint8Array(await jpeg.arrayBuffer()),w:canvas.width,h:canvas.height};
    }
    const cv = document.createElement('canvas');
    cv.width = Math.round(pw / 25.4 * dpi);
    cv.height = Math.round(ph / 25.4 * dpi);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    const P = pg.getBoundingClientRect(), k = cv.width / P.width;
    pg.querySelectorAll(':scope > .stk').forEach(el => drawStk(ctx, el, P, k));
    drawShapeGuides(ctx,pg,pw,ph);
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.92));
    return { data: new Uint8Array(await blob.arrayBuffer()), w: cv.width, h: cv.height };
}
function makePdf(imgs, pw, ph) {
    const enc = new TextEncoder(), parts = [], off = [];
    let len = 0;
    const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const W = (pw * 72 / 25.4).toFixed(4), H = (ph * 72 / 25.4).toFixed(4);
    let nextId = 3;
    const pages = imgs.map(im => ({im,pageId:nextId++,contentId:nextId++,imageId:im.commands===undefined ? nextId++ : null}));
    put('%PDF-1.4\n');
    const obj = (id, body) => { off[id] = len; put(`${id} 0 obj\n${body}\nendobj\n`); };
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${pages.map(({pageId}) => pageId+' 0 R').join(' ')}] /Count ${pages.length} >>`);
    for (const {im,pageId,contentId,imageId} of pages) {
        const resources = imageId ? `/XObject << /Im0 ${imageId} 0 R >>` : '/Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>';
        const cs = im.commands ?? `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
        obj(pageId,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << ${resources} >> /Contents ${contentId} 0 R >>`);
        obj(contentId,`<< /Length ${enc.encode(cs).length} >>\nstream\n${cs}\nendstream`);
        if (!imageId) continue;
        off[imageId] = len;
        put(`${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>\nstream\n`);
        put(im.data);
        put('\nendstream\nendobj\n');
    }
    const total = nextId-1, xr = len;
    let xs = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= total; i++)
        xs += String(off[i]).padStart(10, '0') + ' 00000 n \n';
    put(xs + `trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
}
function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
async function exportPdf(build, name, highResolution = false) {
    const st = document.createElement('div');
    st.id = 'pdfstage';
    document.body.appendChild(st);
    try {
        toast(TT('Preparing PDF…', 'PDF සකස් කරමින්…'), true);
        let r = build(st);
        if (!r || !r.count) {
            toast(TT('Nothing to export', 'ලබාගැනීමට කිසිවක් නැත'));
            return;
        }
        await document.fonts.ready;   /* 2nd pass so text fitting uses the loaded fonts */
        r = build(st);
        if (!r || !r.count) {
            toast(TT('Nothing to export', 'ලබාගැනීමට කිසිවක් නැත'));
            return;
        }
        await Promise.all([...st.querySelectorAll('img')].map(i => i.decode ? i.decode().catch(() => { }) : 0));
        await document.fonts.ready;
        const dpi = highResolution ? 300 : Math.min(250, 5000 / (Math.max(r.pw, r.ph) / 25.4));
        if (highResolution && r.pw*r.ph*(dpi/25.4)**2 > 42000000)
            throw new Error('This paper size is too large for 300 DPI export. Choose standard quality or a smaller paper size.');
        const pages = [...st.children], out = [];
        const fontEmbedCSS = st.querySelector('.school-sticker,.illustrated-sticker')
            ? await nsDesignOutput.exportFontCSS(st,fonts,fontLoadErrors) : undefined;
        for (let i = 0; i < pages.length; i++) {
            toast(TT(`PDF page ${i + 1} / ${pages.length}`, `PDF පිටුව ${i + 1} / ${pages.length}`), true);
            out.push(await pageToJpeg(pages[i], r.pw, r.ph, dpi,fontEmbedCSS));
            await new Promise(res => setTimeout(res));
        }
        download(makePdf(out, r.pw, r.ph), name);
        toast(TT('PDF saved ✓', 'PDF සුරකින ලදී ✓'));
    }
    catch (e) {
        console.error(e);
        toast(TT('PDF failed: ', 'PDF අසාර්ථකයි: ') + e.message);
    }
    finally {
        st.remove();
    }
}
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
function savePdf() {
    const paper = paperSize('paper', 'ori');
    exportPdf(st => buildSheet(st, { paper }), `${mode}-${stamp()}.pdf`,$('sticker-pdf-dpi')?.value==='300');
}
function savePdfShapes() {
    const settings = shapeOutputSettings();
    exportPdf(st => buildShapes(st,{settings}), `shapes-${stamp()}.pdf`);
}
function designPdf(id) {
    const d = designs.find(x => x.id === id);
    if (!d)
        return;
    const prod = d.product || 'name_sticker', cover = prod === 'cover', same = prod === mode;
    const hasText = same && rows.some(r => [r.n,r.c,r.s,r.sc,...(r.extra || []).map(line => line?.text ?? line)].some(x => String(x ?? '').trim()));
    const size = templateStickerSize(d.config);
    const o = {
        paper: paperSize('paper', 'ori'), design: id, sample: !hasText ? (cover ? COVER_SAMPLE : SAMPLE) : null,
        fp: cover || (!size && same && $('fp').checked), size,
        s1: same ? typography('rows','s1') : cover ? 36 : 20, s2: same ? typography('rows','s2') : cover ? 22 : 14,
    };
    exportPdf(st => buildSheet(st, o), `${d.name.replace(/[\\/:*?"<>|]+/g, '_')}-${stamp()}.pdf`,$('sticker-pdf-dpi')?.value==='300');
}

// V2 formatting and productivity controls
const formatState = {name:{bold:true,italic:false,underline:false,color:'#000000',align:''},other:{bold:false,italic:false,underline:false,color:'#000000',align:''},shape:{bold:false,italic:false,underline:false,color:'#000000',align:'center'}};
function paintTextFormat(el,f){Object.assign(el.style,{fontWeight:f.bold?'700':'400',fontStyle:f.italic?'italic':'normal',textDecoration:f.underline?'underline':'none',color:f.color}); if(f.align)el.style.textAlign=f.align;el.style.textShadow=nsShadow(f);el._nsFx=f;}
function applyFormat(el,key,style){paintTextFormat(el,style?.[key] || formatState[key]);}
function refreshFormatting(key){if(key==='shape'){if($('spages').children.length)genShapes();}else{if($('pages').children.length)gen(); if($('dprev').children.length)prevD();}}
Object.entries(formatState).forEach(([key,f])=>{const bar=$('fmt-'+key).querySelector('.fmtbar'); for(const [prop,label] of [['bold','B'],['italic','I'],['underline','U']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.title=prop;b.setAttribute('aria-label',prop);b.setAttribute('aria-pressed',f[prop]);if(prop==='bold')b.style.fontWeight='bold';if(prop==='italic')b.style.fontStyle='italic';if(prop==='underline')b.style.textDecoration='underline';b.onclick=()=>{changeFormat(key,prop,b.getAttribute('aria-pressed')!=='true');};bar.append(b);} const c=document.createElement('input');c.type='color';c.value=f.color;c.title='Text colour';c.setAttribute('aria-label','Text colour');c.onchange=()=>{changeFormat(key,'color',c.value);};bar.append(c);const a=document.createElement('select');a.setAttribute('aria-label','Text alignment');for(const [v,t] of [['','Default'],['left','Left'],['center','Center'],['right','Right']])a.add(new Option(t,v));a.value=f.align;a.onchange=()=>{changeFormat(key,'align',a.value);};bar.append(a);});
function duplicateLast(kind){const a=kind==='rows'?rows:shapeRows;if(!a.length)return; a.push(JSON.parse(JSON.stringify(a[a.length-1])));kind==='rows'?renderRows():renderShapes();toast('Row duplicated');}
async function clearEntries(kind){if(!(await nsConfirm('Clear all entries?')))return;if(kind==='rows'){rows=[];addRow();$('pages').innerHTML='';$('info').textContent='';}else{shapeRows=[];addShape();$('spages').innerHTML='';$('sinfo').textContent='';}toast('Entries cleared');window.dispatchEvent(new Event('ns-edit-completed'));}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;b.classList.remove('action-flash');void b.offsetWidth;b.classList.add('action-flash');});

// V3: row-scoped typography; all-row changes replace only the edited property.
const defaults={rows:{},shapeRows:{}};
const selected={rows:null,shapeRows:null};
const scope={rows:'all',shapeRows:'all'};
const fields={rows:['f1','f2','s1','s2'],shapeRows:['sf','sfs']};
const groups={rows:['name','other'],shapeRows:['shape']};
const entries=k=>k==='rows'?rows:shapeRows;
function syncScope(k){
 if(!entries(k).includes(selected[k])){selected[k]=null;scope[k]='all';}
 $(k+'-scope').value=scope[k];
 $(k+'-scope').closest('.scope-panel').querySelector('button').disabled=scope[k]!=='selected';
 $(k+'-status').textContent=scope[k]==='all'?'Editing all rows':'Editing row '+(entries(k).indexOf(selected[k])+1);
 const st=scope[k]==='selected'?selected[k]?.style||{}:{};
 for (const id of fields[k]) {
    const control = $(id), value = typography(k,id,st[id]);
    if (control.tagName==='SELECT') selectFontValue(control,value);
    else control.value = value;
 }
 groups[k].forEach(key=>{const f=st[key]||formatState[key],bar=$('fmt-'+key).querySelector('.fmtbar');bar.querySelectorAll('button[aria-pressed]').forEach(b=>b.setAttribute('aria-pressed',f[b.title]));bar.querySelector('input').value=f.color;bar.querySelector('select').value=f.align;});
 if(k==='rows')paintLineFontControls();
}
function lineFontChoices(value, defaultLabel) {
    const choices = [['',defaultLabel],...fontChoices()];
    if (value && !choices.some(([name]) => name === value)) {
        choices.push([value, value + ' (unavailable)']);
    }
    return choices;
}
function paintLineFontControls() {
    const root = $('sticker-line-fonts');
    if (!root) return;
    const row = scope.rows === 'selected' ? selected.rows : null;
    const school = schoolLabelSettings(row);
    const fieldLayout = !school && designs.find(design => design.id === (row?.d ?? rows[0]?.d))?.config?.fieldLayout;
    $('sticker-line-format-help').hidden = !school;
    const labels = currentStickerLineNames(row);
    for (const [index,key] of stickerLineKeys.entries()) {
        const control = root.querySelector(`[data-line-font="${key}"]`);
        const line = control.closest('fieldset');
        const label = labels[index];
        line.querySelector('legend').textContent = label;
        control.setAttribute('aria-label', label + ' font');
        const owner = row ? row.style : defaults.rows;
        const value = (school ? owner?.schoolFieldStyles?.[key]?.value?.font : owner?.lineFonts?.[key]) || '';
        const fallback = school ? 'Use inherited font' : row ? 'Use all-rows setting' : 'Use group font';
        control.replaceChildren(...lineFontChoices(value, fallback)
            .map(([name,text]) => new Option(text,name)));
        control.value = value;
        const format = school ? schoolFieldStyle(row?.style, key, 'value') : stickerLineFormat(row?.style, key, fieldLayout?.[key]);
        const size = line.querySelector('input[type=number]');
        const sizeGroup = key === 'n' ? 's1' : 's2';
        size.setAttribute('aria-label', label + ' size (pt)');
        size.value = (school ? owner?.schoolFieldStyles?.[key]?.value?.size : owner?.lineFormats?.[key]?.size) ?? '';
        size.placeholder = format.size ?? fieldLayout?.[key]?.size ?? typography('rows', sizeGroup, row?.style?.[sizeGroup]);
        if (key === 's') {
            const shortcut = $('sticker-subject-size');
            shortcut.parentElement.hidden = mode !== 'name_sticker';
            shortcut.value = size.value;
            shortcut.placeholder = size.placeholder;
        }
        for (const button of line.querySelectorAll('[data-line-style]')) {
            button.setAttribute('aria-label', label + ' ' + button.title.toLowerCase());
            button.setAttribute('aria-pressed', Boolean(format[button.dataset.lineStyle]));
        }
    }
    paintSchoolFieldControls();
}
function paintSchoolFieldControls() {
    const panel = $('school-field-formatting');
    if (!panel) return;
    const row = scope.rows === 'selected' ? selected.rows : null;
    const settings = schoolLabelSettings(row);
    panel.parentElement.hidden = !settings;
    if (!settings) return;
    const field = $('school-format-field');
    const part = $('school-format-part');
    const key = field.value || stickerLineKeys[0];
    field.replaceChildren(...stickerLineKeys.map((id,index) => new Option(settings.labels[index],id)),
        new Option('All left labels','all'));
    field.value = key;
    const bulk = key === 'all';
    if (bulk) part.value = 'caption';
    part.parentElement.hidden = bulk;
    $('school-format-details').hidden = bulk;
    const styles = (bulk ? stickerLineKeys : [key]).map(id => schoolFieldStyle(row?.style,id,part.value));
    const [style] = styles;
    const mixedFont = styles.some(item => item.font !== style.font);
    const mixedSize = styles.some(item => item.size !== style.size);
    const font = $('school-format-font');
    font.replaceChildren(...lineFontChoices(mixedFont ? '' : style.font,'Use inherited font')
        .map(([value,label]) => new Option(label,value)));
    if (mixedFont) {
        const mixed = new Option('Mixed fonts','mixed');
        mixed.disabled = true;
        font.prepend(mixed);
    }
    font.value = mixedFont ? 'mixed' : style.font || '';
    const size = $('school-format-size');
    size.placeholder = mixedSize ? 'Mixed sizes' : 'Inherited';
    size.value = mixedSize ? '' : style.size ?? '';
    $('school-format-color').value = style.color;
    panel.querySelectorAll('[data-school-style]').forEach(button => {
        button.setAttribute('aria-pressed',Boolean(style[button.dataset.schoolStyle]));
    });
}
function changeSchoolFieldStyle(prop, value, key = $('school-format-field').value, part = $('school-format-part').value) {
    const row = scope.rows === 'selected' ? selected.rows : null;
    const owner = row ? (row.style ??= {}) : defaults.rows;
    if (prop === 'size' && value !== '' && (!Number.isFinite(+value) || +value < .5 || +value > 200)) {
        paintLineFontControls();
        return;
    }
    for (const id of key === 'all' ? stickerLineKeys : [key]) {
        const field = (owner.schoolFieldStyles ??= {})[id] ??= {};
        if (prop === 'reset') delete field[part];
        else if (value === '') {
            if (field[part]) delete field[part][prop];
        } else (field[part] ??= {})[prop] = prop === 'size' ? Number(value) : value;
        if (!row) {
            for (const entry of rows) {
                const override = entry.style?.schoolFieldStyles?.[id];
                if (prop === 'reset' && override) delete override[part];
                else if (override?.[part]) delete override[part][prop];
            }
        }
    }
    paintLineFontControls();
    if ($('pages').children.length) gen();
    window.dispatchEvent(new Event('ns-edit-completed'));
}
function updateStickerLineFont(key, value) {
    const row = scope.rows === 'selected' ? selected.rows : null;
    const style = row ? (row.style ??= {}) : defaults.rows;
    if (value) (style.lineFonts ??= {})[key] = value;
    else if (style.lineFonts) delete style.lineFonts[key];
    if (!row) {
        for (const entry of rows) {
            if (entry.style?.lineFonts) delete entry.style.lineFonts[key];
        }
    }
    renderRows();
    refreshFormatting('name');
}
function updateStickerLineStyle(key, prop, value) {
    const row = scope.rows === 'selected' ? selected.rows : null;
    if (schoolLabelSettings(row)) {
        changeSchoolFieldStyle(prop, value, key, 'value');
        return;
    }
    if (prop === 'font') {
        updateStickerLineFont(key, value);
        return;
    }
    if (prop === 'size' && value !== '' && (!Number.isFinite(+value) || +value < .5 || +value > 200)) {
        paintLineFontControls();
        return;
    }
    const owner = row ? (row.style ??= {}) : defaults.rows;
    if (value === '') {
        if (owner.lineFormats?.[key]) delete owner.lineFormats[key][prop];
    } else {
        ((owner.lineFormats ??= {})[key] ??= {})[prop] = prop === 'size' ? Number(value) : value;
    }
    if (!row) {
        for (const entry of rows) {
            if (entry.style?.lineFormats?.[key]) delete entry.style.lineFormats[key][prop];
        }
    }
    paintLineFontControls();
    refreshFormatting('name');
    window.dispatchEvent(new Event('ns-edit-completed'));
}
function selectRow(k,i){selected[k]=entries(k)[i];scope[k]='selected';syncScope(k);k==='rows'?renderRows():renderShapes();}
function changeScope(k,v){if(v==='selected'&&!entries(k).includes(selected[k]))selected[k]=entries(k)[0];scope[k]=v;syncScope(k);k==='rows'?renderRows():renderShapes();}
function updateRowField(k,id){const v=$(id).value;if(!validTypography(id,v)){syncScope(k);return;}if(scope[k]==='selected'&&selected[k]){(selected[k].style??={})[id]=v;}else{defaults[k][id]=v;entries(k).forEach(r=>{if(r.style)delete r.style[id];});}syncScope(k);k==='rows'?renderRows():renderShapes();refreshFormatting(k==='rows'?'name':'shape');}
function changeFormat(key,prop,v){const k=key==='shape'?'shapeRows':'rows';if(scope[k]==='selected'&&selected[k]){const st=selected[k].style??={};(st[key]??={...formatState[key]})[prop]=v;}else{formatState[key][prop]=v;entries(k).forEach(r=>{if(r.style?.[key])r.style[key][prop]=v;});}syncScope(k);refreshFormatting(key);}
function resetRowStyle(k){if(scope[k]!=='selected'||!selected[k])return;delete selected[k].style;syncScope(k);k==='rows'?renderRows():renderShapes();refreshFormatting(k==='rows'?'name':'shape');}
populateFontMenus();
for(const k of Object.keys(fields))for(const id of fields[k])$(id).onchange=()=>updateRowField(k,id);
const originalRenderRows=renderRows,originalRenderShapes=renderShapes;
renderRows=function(){syncScope('rows');originalRenderRows();};
renderShapes=function(){syncScope('shapeRows');originalRenderShapes();};

/* V4: preview-only pagination and zoom. Print and PDF retain original dimensions. */
for (const id of ['pages','spages']) {
 const box=document.getElementById(id), work=box.parentElement, tabs=document.getElementById(id+'-tabs'), bar=work.querySelector('.zoom-bar'), range=bar.querySelector('input');
 let index=0, scale=1, auto=true;
 let pendingViewport;
 const list=()=>Array.from(box.children).filter(p=>p.classList.contains('page'));
 capturePreviewViewport.set(box,()=>{
  // Save before replacing pages, since the browser can clamp scrolling as soon as the old page is removed.
  pendingViewport ??= {index,top:box.scrollTop,left:box.scrollLeft};
 });
 function layout(){
  const pages=list(), page=pages[index];
  if(!page||!box.clientWidth||!box.clientHeight)return;
  const w=parseFloat(page.style.width)*96/25.4,h=parseFloat(page.style.height)*96/25.4;
  if(auto){
   const css=getComputedStyle(box);
   const content=(size,...insets)=>size-insets.reduce((sum,inset)=>sum+(parseFloat(css[inset])||0),0);
   const width=content(box.offsetWidth,'paddingLeft','paddingRight','borderLeftWidth','borderRightWidth');
   const height=content(box.offsetHeight,'paddingTop','paddingBottom','borderTopWidth','borderBottomWidth');
   scale=Math.min(width/w,height/h);
  }
  scale=Math.max(.05,Math.min(2,scale));
  pages.forEach((el,i)=>{
   el.toggleAttribute('data-inactive',i!==index);
   el.style.zoom=i===index?String(scale):'1';
  });
  range.value=Math.round(scale*100);
  bar.querySelector('.zoom-value').textContent=Math.round(scale*100)+'%';
  box.dispatchEvent(new Event('ns-preview-layout'));
 }
 function select(n,viewport){
  const pages=list();
  index=Math.max(0,Math.min(n,pages.length-1));
  if(tabs.children.length!==pages.length){
   tabs.replaceChildren(...pages.map((_,i)=>{
    const button=document.createElement('button');
    button.type='button';
    button.textContent='Page '+(i+1);
    button.setAttribute('role','tab');
    button.onclick=()=>select(i);
    return button;
   }));
  }
  [...tabs.children].forEach((button,i)=>{
   button.setAttribute('aria-selected',String(i===index));
   button.tabIndex=i===index?0:-1;
  });
  bar.querySelector('.page-count').textContent=pages.length?(index+1)+' / '+pages.length:'0 / 0';
  bar.querySelector('[data-z=prev]').disabled=index===0;
  bar.querySelector('[data-z=next]').disabled=index>=pages.length-1;
  layout();
  const samePage=viewport?.index===index && pages.length>0;
  box.scrollTop=samePage?viewport.top:0;
  box.scrollLeft=samePage?viewport.left:0;
 }
 bar.addEventListener('click',e=>{const z=e.target.closest('[data-z]')?.dataset.z;if(!z)return;if(z==='prev'||z==='next'){select(index+(z==='next'?1:-1));return;}auto=z==='fit';if(z==='actual')scale=1;if(z==='in')scale+=.1;if(z==='out')scale-=.1;layout();});
 range.addEventListener('input',()=>{auto=false;scale=Number(range.value)/100;layout();});
 nsDesignOutput.wheel(box,()=>list()[index],factor=>{auto=false;scale*=factor;layout();});
 const save=document.createElement('button');
 save.type='button';
 save.textContent='Save PDF';
 save.onclick=()=>id==='pages'?savePdf():savePdfShapes();
 bar.append(save);
 new MutationObserver(()=>{
  const viewport=pendingViewport;
  pendingViewport=undefined;
  select(index,viewport);
 }).observe(box,{childList:true});
 new ResizeObserver(layout).observe(box);select(0);
}

/* V4.1: vertical editor and shared full-width bulk table. */
for(const k of ['rows','shapeRows']){
 const table=$(k==='rows'?'rows':'srows'), scroll=table.parentElement, panel=scroll.parentElement;
 const editor=document.createElement('div');editor.className='vertical-editor';scroll.before(editor);
 const overlay=document.createElement('div');overlay.className='bulk-overlay';overlay.hidden=true;
 const modal=document.createElement('div');modal.className='bulk-modal';modal.setAttribute('role','dialog');modal.setAttribute('aria-label','Bulk editor');overlay.append(modal);document.body.append(overlay);
 const header=document.createElement('div');header.className='bulk-header';header.textContent='Bulk sticker details editor';modal.append(header);
 const button=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;return b;};
 const close=()=>{closePick();overlay.hidden=true;panel.insertBefore(scroll,editor.nextSibling);scroll.hidden=true;draw();};
 header.append(button('Done',close));modal.append(button('+ Add row',()=>add()));
 const open=()=>{overlay.hidden=false;modal.append(scroll);scroll.hidden=false;};
 let current=null,timer;
 const refresh=()=>{clearTimeout(timer);timer=setTimeout(()=>{if($(k==='rows'?'pages':'spages').children.length)(k==='rows'?gen:genShapes)();},180);};
 const choose=i=>{if(!entries(k)[i])return;current=entries(k)[i];selectRow(k,i);};
 const add=()=>{(k==='rows'?addRow:addShape)();choose(entries(k).length-1);refresh();};
 function draw(){
  const a=entries(k);if(a.includes(selected[k]))current=selected[k];if(!a.includes(current))current=a[0];const i=a.indexOf(current);editor.replaceChildren();
  const nav=document.createElement('div');nav.className='row-nav';const sel=document.createElement('select');sel.setAttribute('aria-label','Select row');a.forEach((r,j)=>{const o=new Option('Row '+String(j+1).padStart(2,'0')+' - '+(r.n||r.text||'Untitled'),j);sel.add(o);});sel.value=String(i);sel.onchange=()=>choose(+sel.value);
  const prev=button('‹',()=>choose(i-1)),next=button('›',()=>choose(i+1));prev.setAttribute('aria-label','Previous row');next.setAttribute('aria-label','Next row');prev.disabled=i<=0;next.disabled=i>=a.length-1;nav.append(prev,sel,next);editor.append(nav);
  editor.dataset.row=String(i);
  const school = k === 'rows' && current && schoolLabelSettings(current);
  const rowOptions = k === 'rows' && $('school-selected-row-options');
  if (rowOptions) {
   const editingSelectedRow = Boolean(school && scope.rows === 'selected');
   $('school-sheet-defaults').hidden = editingSelectedRow;
   rowOptions.hidden = !editingSelectedRow;
   rowOptions.replaceChildren();
   if (school) (editingSelectedRow ? rowOptions : editor).append(schoolLabelRowControls(current));
  }
  const labels = Array.from(table.rows[0]?.cells || [], cell => cell.textContent);
  if (school) labels.splice(1,stickerLineKeys.length,...school.labels);
  if(current){const tr=table.rows[i+1];if(tr){for(let j=1;j<tr.cells.length-1;j++){const source=tr.cells[j].querySelector('input,select,button,textarea');if(!source||(k==='shapeRows'&&source.disabled))continue;const label=document.createElement('label');label.textContent=labels[j]||'Details';const control=source.cloneNode(true);control.removeAttribute('id');control.value=source.value;control.removeAttribute('oninput');control.removeAttribute('onchange');control.removeAttribute('onclick');if(control.tagName==='BUTTON'){control.onclick=()=>openPick(control);}else{const event=control.tagName==='SELECT'?'change':'input';control.addEventListener(event,()=>{source.value=control.value;source.dispatchEvent(new Event(event,{bubbles:true}));refresh();});}label.append(control);
       editor.append(label);
       if (source.dataset.shapeMeasure) {
        const caption = document.createElement('span');
        label.firstChild.replaceWith(caption);
        bindEditingMeasurement(control,source.dataset.shapeMeasure,caption);
       }
       if(k==='shapeRows'&&j===3)editor.append(shapeNumberFields(current,refresh));}}}
  const actions=document.createElement('div');actions.className='vertical-actions';actions.append(button('+ Add row',add),button('Duplicate',()=>{if(!current)return;a.push(JSON.parse(JSON.stringify(current)));choose(a.length-1);refresh();}),button('Delete',async()=>{if(i<0||!(await nsConfirm('Delete this row?')))return;a.splice(i,1);current=a[Math.min(i,a.length-1)];if(current)choose(a.indexOf(current));else (k==='rows'?renderRows:renderShapes)();refresh();window.dispatchEvent(new Event('ns-edit-completed'));}));editor.append(actions,button('Open bulk editor',open));
 }
 const old=k==='rows'?renderRows:renderShapes;const wrapped=function(){old();draw();};if(k==='rows')renderRows=wrapped;else renderShapes=wrapped;
 if(k==='rows'){
 const oldPick=pickDesign;
 pickDesign=function(id){
  const target=pkTarget;
  if(!target)return;
  oldPick(id);
  // Rebuild the canonical table before cloning its design button again.
  // Otherwise the vertical editor clones the previous design from the hidden table.
  renderRows();
  if (mode === 'cover') gen();
  else refresh();
 };
}
 scroll.hidden=true;panel.querySelectorAll('.action-bar button').forEach(b=>{if(/^(addRow|addShape|duplicateLast)/.test(b.getAttribute('onclick')||''))b.hidden=true;});
 table.addEventListener('input',refresh);table.addEventListener('change',refresh);overlay.addEventListener('click',e=>{if(e.target===overlay)close();});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!overlay.hidden)close();});draw();
}

/* V6.9: regenerate existing preview on physical size changes. */
let nsSizeTimer;for(const id of ['sw','sh','fp','paper','ori','mg','gp']){const e=$(id);if(!e)continue;e.addEventListener('input',()=>{clearTimeout(nsSizeTimer);nsSizeTimer=setTimeout(()=>{if($('pages').children.length&&Number($('sw').value)>0&&Number($('sh').value)>0)gen();},220);});}

function nsShadow(f){return [f.shadow?'2px 2px '+(f.blur??4)+'px '+(f.shadowColor||'#555555'):'',f.glow?'0 0 '+(f.blur??4)+'px '+(f.glowColor||'#ffffff'):''].filter(Boolean).join(', ')||'none';}
function nsFilter(f){return [f.shadow?'drop-shadow(2px 2px '+(f.blur??4)+'px '+(f.shadowColor||'#555555')+')':'',f.glow?'drop-shadow(0 0 '+(f.blur??4)+'px '+(f.glowColor||'#ffffff')+')':''].filter(Boolean).join(' ')||'none';}
function nsCanvasFx(ctx,f,k,draw){f=f||{};for(const type of ['shadow','glow'])if(f[type]){ctx.save();ctx.shadowColor=f[type+'Color']||(type==='glow'?'#ffffff':'#555555');ctx.shadowBlur=(f.blur??4)*k;ctx.shadowOffsetX=ctx.shadowOffsetY=type==='shadow'?2*k:0;draw();ctx.restore();}draw();}
for(const key of ['name','other','shape']){const host=$('fmt-'+key),d=document.createElement('details');d.innerHTML='<summary>Shadow & glow effects</summary><label><input type="checkbox" data-fx="shadow"> Drop shadow</label><label>Shadow colour <input type="color" data-fx="shadowColor" value="#555555"></label><label><input type="checkbox" data-fx="glow"> Outer glow</label><label>Glow colour <input type="color" data-fx="glowColor" value="#ffffff"></label><label>Blur <input type="number" data-fx="blur" min="0" max="30" value="4"></label>';d.id='fx-'+key;host.append(d);d.onchange=e=>{const a=e.target;if(a.dataset.fx)changeFormat(key,a.dataset.fx,a.type==='checkbox'?a.checked:a.type==='number'?Math.max(0,Math.min(30,+a.value)):a.value);};}
const nsOldSync=syncScope;syncScope=function(k){nsOldSync(k);for(const key of groups[k]){const f=(scope[k]==='selected'?selected[k]?.style?.[key]:null)||formatState[key];$('fx-'+key).querySelectorAll('[data-fx]').forEach(a=>{const v=f[a.dataset.fx];if(a.type==='checkbox')a.checked=!!v;else a.value=v??(a.dataset.fx==='blur'?4:a.dataset.fx==='glowColor'?'#ffffff':'#555555');});}};
function nsRatio(){return designs.find(d=>d.id===(selected.rows?.d??rows[0]?.d))?.config?.aspect||null;}
for (const id of ['sw','sh']) $(id).addEventListener('input',()=>{
    const ratio = nsRatio(), size = +$(id).value;
    if (!$('ratioLock').checked || !ratio || size<=0) return;
    const linked = $(id==='sw'?'sh':'sw');
    linked.value = (id==='sw' ? size/ratio : size*ratio).toFixed(2);
    linked.dispatchEvent(new Event('ns-measurement-sync'));
});

/* The selected content row supplies the safe area and optional lines. */
function nsLayoutEditor() {
 const layoutHost=$('safe-area-settings');
 const extraHost=$('optional-line-settings');
 if(!layoutHost||!extraHost)return;
 const row=rows[+$('v-des').querySelector('.vertical-editor').dataset.row];
 layoutHost.replaceChildren();
 extraHost.replaceChildren();
 if(!row)return;
 const cfg=designs.find(d=>d.id===row.d)?.config||{};
 const l=row.style?.layout||{};
 const getLayout=()=>((row.style??={}).layout??={});
 const refresh=()=>{if($('pages').children.length)gen();};
 const size=templateStickerSize(cfg);
 if(size) {
  const button=document.createElement('button');
  button.type='button';
  button.textContent='Use template size ('+size.join(' × ')+' mm)';
  button.onclick=()=>{
   setTemplateStickerSize(size);
   refresh();
   window.dispatchEvent(new Event('ns-edit-completed'));
  };
  layoutHost.append(button);
 }
 function field(host,label,type,value,change,opts) {
  const wrap=document.createElement('label');
  const caption=document.createElement('span');
  caption.textContent=label;
  caption.id=host.id+'-field-'+host.children.length;
  const e=document.createElement(type==='select'?'select':'input');
  e.setAttribute('aria-labelledby',caption.id);
  if(type==='select') {
   if (/font/i.test(label)) e.dataset.fontPicker = '';
   for(const [v,t] of opts)e.add(new Option(t,v));
  }
  else e.type=type;
  if(type==='checkbox')e.checked=!!value;else e.value=value;
  e.onchange=()=>{
   if(type==='number'&&(!e.value||!Number.isFinite(+e.value))) {e.value=value;return;}
   change(type==='checkbox'?e.checked:type==='number'?Number(e.value):e.value);
   refresh();
  };
  wrap.append(caption,e);
  host.append(wrap);
  return e;
 }
 field(layoutHost,'Horizontal alignment','select',l.align||'format',v=>getLayout().align=v==='format'?'':v,[['format','Use typography'],['left','Left'],['center','Center'],['right','Right']]);
 field(layoutHost,'Vertical alignment','select',l.vertical||'middle',v=>getLayout().vertical=v,[['top','Top'],['middle','Middle'],['bottom','Bottom']]);
 field(layoutHost,'Line gap (px)','number',l.gap??1,v=>getLayout().gap=Math.max(0,Math.min(30,v)));
 field(layoutHost,'Custom text area','checkbox',l.custom,v=>{getLayout().custom=v;nsLayoutEditor();});
 if(l.custom) {
  const area=l.area??cfg.rect??cfg.textArea??{x:5,y:5,w:90,h:90};
  for(const [k,label] of Object.entries({x:'Left',y:'Top',w:'Width',h:'Height'})) {
   field(layoutHost,label+' (%)','number',area[k],v=>{
    const next={...area,[k]:Math.max(k==='w'||k==='h'?1:0,Math.min(k==='x'||k==='y'?99:100,v))};
    next.w=Math.min(next.w,100-next.x);
    next.h=Math.min(next.h,100-next.y);
    getLayout().area=next;
    nsLayoutEditor();
   });
  }
 }
 const btn=(label,fn)=>{
  const b=document.createElement('button');
  b.type='button';
  b.textContent=label;
  b.onclick=()=>{fn();nsLayoutEditor();refresh();};
  extraHost.append(b);
 };
 (row.extra||[]).forEach((item,i)=>{
  const line = item && typeof item === 'object' ? item : {text:item};
  const edit = (key,value) => {line[key]=value;row.extra[i]=line;};
  const input=field(extraHost,'Extra line '+(i+1),'text',line.text,v=>edit('text',v));
  input.dataset.textLayer='extra:'+i;
  field(extraHost,'Extra line '+(i+1)+' font','select',line.font||'',v=>edit('font',v),lineFontChoices(line.font,'Use other-lines font'));
  field(extraHost,'Font size (pt)','number',line.size||11,v=>edit('size',Math.max(1,Math.min(200,v))));
  field(extraHost,'Text colour','color',line.color||'#000000',v=>edit('color',v));
  if(i>0)btn('Move line '+(i+1)+' up',()=>{[row.extra[i-1],row.extra[i]]=[row.extra[i],row.extra[i-1]];});
  btn('Remove line '+(i+1),()=>row.extra.splice(i,1));
 });
 btn('+ Add optional line',()=>{(row.extra??=[]).push({text:'',size:11,color:'#000000'});});
}
const ns71Rows=renderRows;
renderRows=function(){ns71Rows();nsLayoutEditor();};
