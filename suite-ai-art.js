'use strict';

const nsSuiteArt=(()=>{
    const presets={
        education:{heading:'Generate an educational illustration',placeholder:'A water buffalo standing beside a Sri Lankan paddy field',action:'Add to My Pictures'},
        name_sticker:{heading:'Generate name sticker artwork',placeholder:'Pastel butterflies and small flowers on a cream background',action:'Save and use template'},
        cover:{heading:'Generate cover page artwork',placeholder:'A science notebook cover with planets and stars in deep blue and gold',action:'Save and use template'}
    };

    async function invoke(body) {
        const {data,error}=await sb.functions.invoke('suite-image-generate',{body});
        if (error) {
            const details=error.context?.json?await error.context.json().catch(()=>null):null;
            throw new Error(details?.error||'The AI image service is unavailable. Try again later.');
        }
        return data;
    }

    function open(kind,apply) {
        const preset=presets[kind];
        const dialog=document.createElement('dialog');
        dialog.className='studio-dialog suite-ai-art';
        dialog.innerHTML=`
            <form>
                <h2 id="suite-ai-art-title"></h2>
                <label>Describe the artwork <textarea name="prompt" rows="3" maxlength="600" required></textarea></label>
                <label data-ai-provider hidden>Image provider
                    <select name="provider">
                        <option value="free">Free · Cloudflare Workers AI</option>
                        <option value="paid">Paid · OpenAI</option>
                    </select>
                </label>
                <button class="p" type="submit">Generate image</button>
                <p role="status" aria-live="polite"></p>
                <div data-ai-result hidden>
                    <img alt="Generated artwork preview">
                    <label>Artwork name <input name="artName" maxlength="64"></label>
                </div>
                <div class="suite-ai-art-actions">
                    <button type="button" data-close>Close</button>
                    <button type="button" data-apply class="p" hidden></button>
                </div>
            </form>`;
        dialog.setAttribute('aria-labelledby','suite-ai-art-title');
        const find=selector=>dialog.querySelector(selector);
        const form=find('form'),preview=find('img'),status=find('[role=status]');
        const generate=find('[type=submit]'),use=find('[data-apply]'),close=find('[data-close]');
        const prompt=form.elements.prompt,name=form.elements.artName,provider=form.elements.provider;
        let availability;
        find('h2').textContent=preset.heading;
        prompt.placeholder=preset.placeholder;
        use.textContent=preset.action;
        let result, objectUrl, busy=false;
        function updateAvailability() {
            const enabled=Boolean(availability?.[provider.value]);
            generate.disabled=busy||!enabled;
            return enabled;
        }
        function setBusy(value) {
            busy=value;
            provider.disabled=value;
            updateAvailability();
            use.disabled=value;
            close.disabled=value;
        }
        generate.disabled=true;
        status.textContent='Checking image generation availability…';
        dialog.addEventListener('cancel',event=>{if (busy) event.preventDefault();});
        dialog.addEventListener('close',()=>{
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            dialog.remove();
        },{once:true});
        close.onclick=()=>dialog.close();
        form.onsubmit=async event=>{
            event.preventDefault();
            if (busy||generate.disabled||!prompt.value.trim()) return;
            setBusy(true);
            status.textContent='Generating your image…';
            const description=prompt.value.trim();
            try {
                const data=await invoke({kind,prompt:description,provider:provider.value});
                if (typeof data?.image!=='string'||!['image/jpeg','image/png'].includes(data.mime)) throw new Error('No usable image was returned.');
                const blob=new Blob([Uint8Array.from(atob(data.image),char=>char.charCodeAt(0))],{type:data.mime});
                const url=URL.createObjectURL(blob);
                const image=new Image();
                image.src=url;
                try {await image.decode();} catch(error) {URL.revokeObjectURL(url);throw error;}
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                objectUrl=url;
                result={blob,width:image.naturalWidth,height:image.naturalHeight,dataUrl:'data:'+blob.type+';base64,'+data.image};
                preview.src=url;
                name.value=description.slice(0,64);
                find('[data-ai-result]').hidden=false;
                use.hidden=false;
                status.textContent=kind==='education'?'Review the AI illustration before adding it to a worksheet.':'Review the artwork before saving. Your sticker or cover text stays editable.';
            } catch(error) {
                status.textContent=error.message||'The image could not be generated.';
            } finally {setBusy(false);}
        };
        use.onclick=async()=>{
            if (busy||!result) return;
            const label=name.value.trim();
            if (!label) {status.textContent='Enter an artwork name.';name.focus();return;}
            setBusy(true);
            try {
                await apply({...result,name:label});
                dialog.close();
            } catch(error) {
                status.textContent=error.message||'Could not save the artwork. Try again.';
            } finally {setBusy(false);}
        };
        document.body.append(dialog);
        dialog.showModal();
        function describeProvider() {
            const enabled=updateAvailability();
            status.textContent=enabled
                ?provider.value==='free'?'Free generation uses the shop’s daily allowance.':'Paid generation uses the shop’s OpenAI API balance.'
                :'Free generation needs a Cloudflare Workers AI Free account configured by your administrator.';
        }
        provider.onchange=describeProvider;
        invoke({kind,action:'status'}).then(data=>{
            if (!dialog.open) return;
            availability=data;
            find('[data-ai-provider]').hidden=!data?.paid;
            describeProvider();
        }).catch(error=>{if (dialog.open) status.textContent=error.message;});
    }

    async function saveTemplate(kind,art) {
        const account=me?.id;
        if (!account) throw new Error('Sign in again to save the artwork.');
        const cover=kind==='cover';
        const config={
            category:'AI Artwork',bg:art.dataUrl,aspect:art.width/art.height,bw:0,
            al:cover?'center':'left',b1:'#ffffff',b2:'#ffffff'
        };
        const {data,error}=await sb.from('designs').insert({
            name:art.name,product:kind,config,is_public:false,owner:account
        }).select('id').single();
        if (error||!data?.id) throw new Error('Could not save the private template. Try again.');
        await loadAll();
        useLibraryDesign(data.id);
        nsNotify('AI artwork saved to your personal templates.');
    }

    return {open,saveTemplate};
})();
