'use strict';

const nsSuiteDictionary=(()=>{
    const languages=['si','en','ta'];
    const labels=['Sinhala','English','Tamil'];
    function open() {
        const dialog=document.createElement('dialog');
        dialog.className='studio-dialog ns-dictionary';
        dialog.setAttribute('aria-labelledby','ns-dictionary-title');
        dialog.innerHTML=`
            <form>
                <h2 id="ns-dictionary-title">Dictionary & translations</h2>
                <div class="ns-dictionary-search">
                    <label>Word or short phrase <input name="word" maxlength="64" required spellcheck="true"></label>
                    <label>Language <select name="lang">
                        <option value="en">English</option>
                        <option value="si">Sinhala</option>
                        <option value="ta">Tamil</option>
                    </select></label>
                    <button type="submit" class="p">Look up</button>
                </div>
                <p role="status"></p>
                <dl></dl>
                <section aria-label="English definitions" hidden>
                    <h3>English definitions</h3>
                    <ul></ul>
                </section>
                <small>Translations use the picture catalogue and MyMemory. English definitions use Free Dictionary API.</small>
                <button type="button" data-close>Close</button>
            </form>`;
        const form=dialog.querySelector('form');
        const status=dialog.querySelector('[role=status]');
        const terms=dialog.querySelector('dl'),definitions=dialog.querySelector('section');
        const word=form.elements.word, lang=form.elements.lang;
        let pending;
        const append=(parent,tag,text)=>{
            const element=document.createElement(tag);
            element.textContent=text;
            parent.append(element);
            return element;
        };
        lang.onchange=()=>{word.lang=lang.value;};
        dialog.querySelector('[data-close]').onclick=()=>dialog.close();
        dialog.addEventListener('close',()=>{pending?.abort();dialog.remove();},{once:true});
        form.onsubmit=async event=>{
            event.preventDefault();
            const query=word.value.trim();
            if (!query) {word.focus();return;}
            pending?.abort();
            const controller=pending=new AbortController();
            const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]);
            const source=lang.value;
            terms.replaceChildren();
            definitions.hidden=true;
            status.textContent='Looking up the word…';
            const items=[...nsEducationCatalog.pictures,...nsEducationPhotoCatalog];
            const {titles,correction}=await nsEducationOnline.translateTitles(query,source,items,signal);
            if (controller.signal.aborted) return;
            for (const [index,value] of titles.entries()) {
                append(terms,'dt',labels[index]);
                const row=append(terms,'dd',value||'Translation unavailable');
                row.lang=value?languages[index]:'en';
            }
            status.textContent=correction?'Suggested spelling: '+correction:'Translations are suggestions.';
            const english=titles[1];
            if (!english||!/[a-z]/i.test(english)) return;
            const list=definitions.querySelector('ul');
            list.replaceChildren();
            definitions.hidden=false;
            try {
                const response=await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/'+encodeURIComponent(english.toLowerCase()),{signal});
                if (response.status===404) {
                    if (!controller.signal.aborted) append(list,'li','No English dictionary entry was found for this term.');
                    return;
                }
                if (!response.ok) throw new Error('Dictionary unavailable');
                const entries=await response.json();
                if (controller.signal.aborted) return;
                const rows=Array.isArray(entries)?entries.flatMap(entry=>entry.meanings||[]).flatMap(meaning=>
                    (meaning.definitions||[]).slice(0,2).map(entry=>[meaning.partOfSpeech,entry.definition])
                ).filter(([,definition])=>typeof definition==='string').slice(0,6):[];
                for (const [part,definition] of rows) append(list,'li',part?part+' · '+definition:definition);
                if (!rows.length) append(list,'li','No English definitions were returned.');
            } catch {
                if (!controller.signal.aborted) append(list,'li','English definitions are unavailable right now.');
            }
        };
        document.body.append(dialog);
        dialog.showModal();
        word.focus();
    }
    return {open};
})();
