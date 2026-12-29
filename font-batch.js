(() => {
    'use strict';
    const byId = id => document.getElementById(id);
    const files = byId('ff');
    const queueList = byId('font-upload-queue');
    const notice = byId('font-upload-status');
    const progress = byId('font-upload-progress');
    const upload = byId('font-upload-submit');
    const types = {legacy:'Sinhala legacy',unicode:'Unicode',english:'English / Latin'};
    const formats = {ttf:'TTF',otf:'OTF',woff:'WOFF',woff2:'WOFF2'};
    const block = (codes,min,max) => codes.filter(code => code >= min && code <= max).length;
    const legacy = /(?:^|[\s_-])(?:FM|DL|FMB|KAP)[- _]*[A-Z0-9]|\b(?:Anuradha|Abhaya|Kaputa|Malithi)\b/i;
    let queue = [], token = 0, running = false, scanning = false;

    function field(tag, text) {
        const node = document.createElement(tag);
        if (text) node.textContent = text;
        return node;
    }
    function refreshButton() {
        upload.disabled = scanning || running || !queue.some(item => item.valid && !item.saved);
    }
    function rows() {
        queueList.replaceChildren(...queue.map(item => {
            const row = field('tr');
            const filename = field('td',item.file.name);
            const name = field('input');
            name.value = item.name;
            name.maxLength = 160;
            name.setAttribute('aria-label','Display name for '+item.file.name);
            name.oninput = () => item.name = name.value;
            const kind = field('select');
            Object.entries(types).forEach(([value,label])=>kind.add(new Option(label,value)));
            kind.value = item.kind;
            kind.onchange = () => {
                item.kind = kind.value;
                item.language = kind.value === 'legacy' ? 'Sinhala' : kind.value === 'english' ? 'English' : item.detectedLanguage;
                language.textContent = item.language || 'Unicode';
            };
            name.disabled = kind.disabled = running || item.saved || !item.valid;
            const language = field('small',item.language || 'Detecting…');
            const nameCell = field('td');
            nameCell.append(name,field('small',item.english || ''));
            const detection = field('td');
            detection.append(kind,language);
            row.append(filename,nameCell,field('td',item.format || '—'),detection,field('td',item.state));
            return row;
        }));
        refreshButton();
    }

    async function identify(item, create) {
        const bytes = new Uint8Array(await item.file.arrayBuffer());
        const signature = new DataView(bytes.buffer).getUint32(0);
        const format = {65536:'TTF',1330926671:'OTF',2001684038:'WOFF',2001684018:'WOFF2',1953658213:'TTF'}[signature];
        if (!format) throw new Error('Unsupported or damaged font');
        const parsed = create(bytes);
        const codes = parsed.characterSet;
        const internal = (parsed.fullName || parsed.familyName || '').trim();
        const Sinhala = block(codes,0x0D85,0x0DC6) >= 8;
        const Tamil = block(codes,0x0B85,0x0BB9) >= 8;
        const latin = block(codes,65,90) >= 18;
        const isLegacy = !Sinhala && !Tamil && legacy.test(item.name+' '+internal);
        item.format = format;
        item.kind = Sinhala || Tamil || !latin && !isLegacy ? 'unicode' : isLegacy ? 'legacy' : 'english';
        item.language = Sinhala ? Tamil ? 'Sinhala + Tamil' : 'Sinhala' : Tamil ? 'Tamil' : isLegacy ? 'Sinhala' : latin ? 'English' : 'Other Unicode';
        item.detectedLanguage = item.language;
        item.english = [internal,item.name,parsed.postscriptName].find(name=>name && /^[\x20-\x7e]+$/.test(name)) || '';
        await new FontFace('NS font validation',bytes).load();
        item.valid = true;
        item.state = 'Ready';
    }

    files.onchange = async () => {
        const run = ++token;
        queue = [...files.files].map(file=>({
            file,name:file.name.replace(/\.[^.]+$/,'').trim(),kind:'english',
            format:formats[file.name.split('.').at(-1).toLowerCase()],state:'Detecting…',valid:false,saved:false
        }));
        const batch = queue;
        scanning = true;
        progress.hidden = true;
        notice.textContent = batch.length ? 'Detecting '+batch.length+' font files…' : '';
        rows();
        try {
            const {create} = await import('./vendor/fontkit-3.1.1.js');
            for (const item of batch) {
                if (run !== token) return;
                try { await identify(item,create); } catch { item.state = 'Could not read this font'; }
            }
        } catch {
            for (const item of batch) item.state = 'Font reader could not load';
        } finally {
            if (run === token) {
                scanning = false;
                notice.textContent = batch.length ? batch.filter(item=>item.valid).length+' ready of '+batch.length+' selected' : '';
                rows();
            }
        }
    };

    upload.onclick = async () => {
        if (running || scanning || me?.role !== 'admin') return;
        const batch = queue.filter(item=>item.valid&&!item.saved);
        if (!batch.length) return;
        const known = new Set(fonts.map(font=>font.name.toLowerCase()));
        const storage = sb.storage.from('fonts');
        running = true;
        files.disabled = true;
        progress.hidden = false;
        progress.max = batch.length;
        progress.value = 0;
        let uploaded = 0;
        let processed = 0;
        rows();
        try {
            for (const item of batch) {
                notice.textContent = 'Uploading '+(processed+1)+' of '+batch.length+' · '+uploaded+' uploaded';
                const name = item.name.trim();
                if (!name || known.has(name.toLowerCase())) {
                    item.state = !name ? 'Enter a name' : 'Name already exists — choose a different name';
                } else {
                    const path = crypto.randomUUID()+'.'+item.format.toLowerCase();
                    let stored = false, inserting = false;
                    try {
                        const result = await storage.upload(path,item.file);
                        if (result.error) throw result.error;
                        stored = true;
                        const url = new URL(storage.getPublicUrl(path).data.publicUrl);
                        url.hash = new URLSearchParams({language:item.language,english:item.english,format:item.format}).toString();
                        inserting = true;
                        const record = await sb.from('fonts').insert({name,kind:item.kind,url:url.href});
                        if (record.error) {
                            if (record.error.code) inserting = false;
                            throw record.error;
                        }
                        item.saved = true;
                        known.add(name.toLowerCase());
                        uploaded++;
                        item.state = 'Uploaded';
                    } catch (error) {
                        if (stored && !inserting) await storage.remove([path]).catch(()=>{});
                        if (inserting) item.valid = false;
                        item.state = (error.message || 'Upload failed')+(inserting ? ' · check the catalog before retrying' : '');
                    }
                }
                progress.value = ++processed;
                rows();
            }
            if (uploaded) await loadAll();
            notice.textContent = uploaded+' uploaded · '+(batch.length-uploaded)+' need attention · '+batch.length+' processed';
        } catch (error) {
            notice.textContent = uploaded+' uploaded. '+(error.message || 'Could not refresh the font catalog.');
        } finally {
            running = false;
            files.disabled = false;
            rows();
        }
    };
})();
