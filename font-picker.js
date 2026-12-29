(() => {
    'use strict';
    const selector = 'select.fs, #cvfont, #paperFont, #school-format-font, select[data-line-font], select[data-text-font], select[data-all-fonts], select[data-font-picker]';
    const catalog = new Map();
    const controls = new WeakMap();
    let active;
    const examples = {legacy:'wdhqfndajka',unicode:'ආයුබෝවන්',Tamil:'வணக்கம்',english:'Aa Bb Cc 123'};
    const style = document.createElement('style');
    style.textContent = `
        select.ns-font-native{position:absolute!important;width:1px!important;height:1px!important;opacity:0;pointer-events:none}
        .ns-font-toggle{min-width:0;text-align:left;display:inline-flex;align-items:center;gap:6px;justify-content:space-between}
        .ns-font-toggle span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
        .ns-font-menu{position:fixed;inset:auto;margin:0;box-sizing:border-box;max-width:calc(100vw - 16px);padding:8px;border:1px solid var(--bd,#cdd4e2);border-radius:9px;background:var(--card,#fff);color:var(--tx,#17243a);box-shadow:0 10px 35px #0004;overflow:hidden}
        .ns-font-menu input{width:100%;box-sizing:border-box;margin-bottom:6px}
        .ns-font-options{display:grid;max-height:min(310px,50vh);overflow:auto;overscroll-behavior:contain}
        .ns-font-choice{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);align-items:center;gap:8px;min-height:43px;text-align:left;padding:6px 7px;background:none;border:0;border-bottom:1px solid var(--bd,#ddd);border-radius:4px}
        .ns-font-choice:hover,.ns-font-choice:focus-visible,.ns-font-choice[aria-pressed=true]{background:var(--subtle,#edf2f8);color:var(--tx,#17243a)}
        .ns-font-choice span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .ns-font-sample{font-size:19px;line-height:1.4}
        @media print{.ns-font-menu,.ns-font-toggle{display:none!important}}
    `;
    document.head.append(style);
    const make = (tag, className, text) => {
        const node = document.createElement(tag);
        node.className = className;
        if (text) node.textContent = text;
        return node;
    };
    function info(option) {
        const value = option.value;
        const entry = catalog.get(value) || {};
        const kind = entry.kind || (/^(FM|DL)[ -]?[A-Z]/i.test(value) ? 'legacy' :
            /sinhala|iskoola|LocalSi|nirmala/i.test(value) ? 'unicode' : 'english');
        const language = entry.language || (/tamil/i.test(value) ? 'Tamil' : '');
        const name = entry.english && entry.english !== value ? entry.english + ' · ' + value : option.text;
        return {name,family:value==='LocalSi'?'LocalSi':value,sample:examples[language] || examples[kind] || examples.english};
    }
    function update(select, button) {
        const option = select.selectedOptions[0];
        const label = select.getAttribute('aria-label') || document.getElementById(select.getAttribute('aria-labelledby'))?.textContent || 'Choose font';
        button.firstElementChild.textContent = option ? info(option).name : label;
        button.setAttribute('aria-label', label + (option?.value ? ': ' + info(option).name : ''));
        button.disabled = select.disabled || !select.options.length;
        button.hidden = select.hidden;
    }
    function open(select, button) {
        active?.hidePopover();
        const menu = make('div','ns-font-menu');
        menu.popover = 'auto';
        menu.setAttribute('role','dialog');
        menu.setAttribute('aria-label','Font previews');
        const search = make('input','');
        search.type = 'search';
        search.placeholder = 'Search fonts';
        search.setAttribute('aria-label','Search fonts');
        const rows = make('div','ns-font-options');
        menu.append(search,rows);
        (button.closest('dialog') || document.body).append(menu);
        active = menu;
        button.setAttribute('aria-expanded','true');
        const draw = () => {
            const term = search.value.trim().toLocaleLowerCase();
            const items = Array.from(select.options).filter(option => !option.disabled &&
                (info(option).name.toLocaleLowerCase().includes(term) || option.value.toLocaleLowerCase().includes(term)));
            rows.replaceChildren(...items.map(option => {
                const {name,family,sample} = info(option);
                const item = make('button','ns-font-choice');
                item.type = 'button';
                item.setAttribute('aria-pressed',String(option.selected));
                const preview = make('span','ns-font-sample',option.value ? sample : '');
                if (family) preview.style.fontFamily = `${JSON.stringify(family)},LocalSi,"Noto Sans Sinhala",Arial,sans-serif`;
                preview.setAttribute('aria-hidden','true');
                item.append(make('span','',name),preview);
                item.onclick = () => {
                    select.selectedIndex = option.index;
                    menu.hidePopover();
                    select.dispatchEvent(new Event('change',{bubbles:true}));
                    update(select,button);
                };
                return item;
            }));
            if (!items.length) rows.append(make('p','','No matching fonts'));
        };
        search.oninput = draw;
        menu.addEventListener('keydown',event => {
            if (event.key === 'Escape') {
                event.stopPropagation();
                menu.hidePopover();
                button.focus();
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                const options = [...rows.querySelectorAll('button')];
                if (!options.length) return;
                const current = options.indexOf(document.activeElement);
                const next = current < 0 ? 0 : Math.max(0, Math.min(options.length-1,current+(event.key==='ArrowDown'?1:-1)));
                event.preventDefault();
                options[next].focus();
            }
        });
        menu.addEventListener('toggle',event => {
            if (event.newState === 'closed') {
                button.setAttribute('aria-expanded','false');
                if (active === menu) active = null;
                menu.remove();
            }
        });
        draw();
        const bounds = button.getBoundingClientRect();
        const width = Math.min(innerWidth-16,Math.max(295,bounds.width));
        menu.style.width = width+'px';
        menu.style.left = Math.max(8,Math.min(bounds.left,innerWidth-width-8))+'px';
        menu.style.top = Math.min(bounds.bottom+4,Math.max(8,innerHeight-375))+'px';
        menu.showPopover();
        search.focus();
        rows.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
    }
    let scheduled = false;
    function refresh() {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            for (const select of document.querySelectorAll(selector)) {
                let button = controls.get(select);
                if (!button) {
                    button = make('button','ns-font-toggle');
                    button.type = 'button';
                    button.setAttribute('aria-haspopup','dialog');
                    button.setAttribute('aria-expanded','false');
                    button.append(make('span',''),make('span','','▾'));
                    button.lastElementChild.setAttribute('aria-hidden','true');
                    button.onclick = () => open(select,button);
                    button.onpointerdown = () => window.rememberPaperSelection?.();
                    select.tabIndex = -1;
                    select.classList.add('ns-font-native');
                    select.after(button);
                    controls.set(select,button);
                    select.addEventListener('change',() => update(select,button));
                }
                const expected = select.selectedOptions[0] ? info(select.selectedOptions[0]).name : select.getAttribute('aria-label') || 'Choose font';
                if (button.firstElementChild.textContent !== expected || button.disabled !== (select.disabled || !select.options.length) || button.hidden !== select.hidden) update(select,button);
            }
        });
    }
    const observer = new MutationObserver(records => {
        if (records.some(record => {
            const target = record.target;
            return target.nodeType === 1 && (target.closest('select') ||
                [...record.addedNodes].some(node => node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector))));
        })) refresh();
    });
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','hidden','aria-label']});
    window.nsFontPicker = {refresh,setCatalog(entries) {
        for (const entry of entries) catalog.set(entry.name,entry);
        refresh();
    }};
    refresh();
})();
