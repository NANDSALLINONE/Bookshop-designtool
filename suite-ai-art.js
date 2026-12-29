'use strict';

const nsSuiteArt=(()=>{
    const presets={
        education:{heading:'Generate an educational illustration',placeholder:'A water buffalo standing beside a Sri Lankan paddy field',action:'Add to My Pictures'},
        name_sticker:{heading:'Generate name sticker artwork',placeholder:'Pastel butterflies and small flowers on a cream background',action:'Save and use template'},
        cover:{heading:'Generate cover page artwork',placeholder:'A science notebook cover with planets and stars in deep blue and gold',action:'Save and use template'}
    };

    function badgeArtwork(image, crop = {x:0,y:0,w:image.naturalWidth,h:image.naturalHeight}, orientation = 'portrait') {
        const landscape=orientation==='landscape';
        const canvas=document.createElement('canvas');
        canvas.width=landscape?1200:960;
        canvas.height=landscape?600:1200;
        const ctx=canvas.getContext('2d');
        function plate(x,y,width,height,radius,fill,border) {
            ctx.beginPath();
            ctx.roundRect(x,y,width,height,radius);
            if(fill){ctx.fillStyle=fill;ctx.fill();}
            if(border){ctx.strokeStyle=border;ctx.lineWidth=8;ctx.stroke();}
        }
        ctx.fillStyle='#fff';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        if (landscape) plate(12,12,1176,576,45,'#f3e6fa','#7f5399');
        const frame=landscape?{x:621,y:28,width:551,height:544}:{x:32,y:28,width:896,height:784};
        const scale=Math.min(crop.w/frame.width,crop.h/frame.height);
        const width=frame.width*scale,height=frame.height*scale;
        ctx.save();
        plate(frame.x,frame.y,frame.width,frame.height,70);
        ctx.clip();
        ctx.drawImage(image,crop.x+(crop.w-width)/2,crop.y+(crop.h-height)/2,width,height,
            frame.x,frame.y,frame.width,frame.height);
        ctx.restore();
        plate(frame.x,frame.y,frame.width,frame.height,70,null,'#7f5399');
        if (landscape) {
            plate(32,26,578,421,33,'#fffaff',null);
            plate(56,447,522,113,38,'#cfaae9','#7f5399');
        } else {
            plate(88,766,784,324,45,'#f3e6fa','#7f5399');
            plate(248,1057,464,101,44,'#cfaae9','#7f5399');
        }
        return {dataUrl:canvas.toDataURL('image/jpeg',.94),width:canvas.width,height:canvas.height};
    }

    async function invoke(body) {
        const {data,error}=await sb.functions.invoke('suite-image-generate',{body});
        if (error) {
            const details=error.context?.json?await error.context.json().catch(()=>null):null;
            throw new Error(details?.error||'The AI image service is unavailable. Try again later.');
        }
        return data;
    }

    async function previewImage(data) {
        if (typeof data?.image!=='string'||!['image/jpeg','image/png'].includes(data.mime)) throw new Error('No usable image was returned.');
        const blob=new Blob([Uint8Array.from(atob(data.image),char=>char.charCodeAt(0))],{type:data.mime});
        const url=URL.createObjectURL(blob);
        const image=new Image();
        image.src=url;
        try {await image.decode();} catch(error) {URL.revokeObjectURL(url);throw error;}
        return {blob,url,image};
    }

    async function generatePortrait(prompt,provider) {
        const data=await invoke({kind:'name_sticker',layout:'portrait_badge',prompt,provider});
        const {url,image}=await previewImage(data);
        try {return badgeArtwork(image);}
        finally {URL.revokeObjectURL(url);}
    }

    async function generateSubjectSheet(subjects,prompt,orientation) {
        const data=await invoke({kind:'name_sticker',layout:orientation==='landscape'?'landscape_grid':'portrait_grid',subjects,prompt,provider:'free'});
        const side=Math.ceil(Math.sqrt(subjects.length));
        if(data?.gridSide!==side) throw new Error('The artwork service did not return the requested grid.');
        const {url,image}=await previewImage(data);
        try {
            const w=image.naturalWidth/side,h=image.naturalHeight/side;
            if(Math.min(w,h)<256||Math.abs(w/h-1)>.08) throw new Error('The returned artwork grid has an unexpected size.');
            const inset=side===1?0:.025;
            return subjects.map((_,index)=>badgeArtwork(image,{
                x:(index%side+inset)*w,y:(Math.floor(index/side)+inset)*h,w:w*(1-2*inset),h:h*(1-2*inset)
            },orientation));
        } finally {URL.revokeObjectURL(url);}
    }

    function open(kind,apply,actionLabel) {
        const preset=presets[kind];
        const dialog=document.createElement('dialog');
        dialog.className='studio-dialog suite-ai-art';
        dialog.innerHTML=`
            <form>
                <h2 id="suite-ai-art-title"></h2>
                <label data-ai-layout hidden>Sticker layout
                    <select name="layout">
                        <option value="">Landscape sticker</option>
                        <option value="portrait_badge">Portrait with subject badge</option>
                    </select>
                </label>
                <label>Describe the artwork <textarea name="prompt" rows="3" maxlength="600" required></textarea></label>
                <label data-ai-provider hidden>Image provider
                    <select name="provider">
                        <option value="free">Free · Cloudflare Workers AI</option>
                        <option value="paid">Paid · OpenAI</option>
                    </select>
                </label>
                <button class="p" type="submit">Generate image</button>
                <p data-ai-quota hidden></p>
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
        const prompt=form.elements.prompt,name=form.elements.artName,provider=form.elements.provider,layout=form.elements.layout;
        find('[data-ai-layout]').hidden=kind!=='name_sticker';
        if(kind==='name_sticker'&&nsRatio()>0&&nsRatio()<1)layout.value='portrait_badge';
        let availability;
        const quotaDisplay=find('[data-ai-quota]');
        find('h2').textContent=preset.heading;
        prompt.placeholder=preset.placeholder;
        use.textContent=actionLabel||preset.action;
        let result, objectUrl, busy=false;
        function updateAvailability() {
            const quota=availability?.quota;
            const enabled=Boolean(availability?.[provider.value])&&quota?.accountRemaining!==0&&quota?.sharedRemaining!==0;
            generate.disabled=busy||!enabled;
            return enabled;
        }
        function setBusy(value) {
            busy=value;
            provider.disabled=value;
            layout.disabled=value;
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
        layout.onchange=()=>{
            result=null;
            if(objectUrl)URL.revokeObjectURL(objectUrl);
            objectUrl=null;
            preview.removeAttribute('src');
            find('[data-ai-result]').hidden=true;
            use.hidden=true;
            status.textContent=layout.value?'The nameplate and subject badge will stay editable.':'';
        };
        form.onsubmit=async event=>{
            event.preventDefault();
            if (busy||generate.disabled||!prompt.value.trim()) return;
            setBusy(true);
            status.textContent='Generating your image…';
            const description=prompt.value.trim();
            try {
                const portrait=kind==='name_sticker'&&layout.value==='portrait_badge';
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                objectUrl=null;
                result=null;
                find('[data-ai-result]').hidden=true;
                use.hidden=true;
                if(portrait){
                    result={...await generatePortrait(description,provider.value),layout:'portrait_badge'};
                    preview.src=result.dataUrl;
                }else{
                    const data=await invoke({kind,prompt:description,provider:provider.value});
                    const {blob,url,image}=await previewImage(data);
                    objectUrl=url;
                    result={blob,width:image.naturalWidth,height:image.naturalHeight,dataUrl:'data:'+blob.type+';base64,'+data.image};
                    preview.src=url;
                }
                name.value=description.slice(0,64);
                find('[data-ai-result]').hidden=false;
                use.hidden=false;
                status.textContent=kind==='education'?'Review the AI illustration before adding it to a worksheet.':'Review the artwork before saving. Your sticker or cover text stays editable.';
            } catch(error) {
                status.textContent=error.message||'The image could not be generated.';
            } finally {
                await refreshQuota().catch(()=>{});
                if (dialog.open) setBusy(false);
            }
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
        function showQuota() {
            const quota=availability?.quota;
            quotaDisplay.hidden=!quota;
            if (quota) quotaDisplay.textContent=`${quota.accountRemaining} of ${quota.accountLimit} attempts left for your account. ${quota.sharedRemaining} shared attempts left. Resets at 5:30 a.m. Sri Lanka time.`;
        }
        async function refreshQuota() {
            const data=await invoke({kind,action:'status'});
            if (!dialog.open) return;
            availability=data;
            find('[data-ai-provider]').hidden=!data?.paid;
            showQuota();
        }
        function describeProvider() {
            updateAvailability();
            status.textContent=availability?.[provider.value]
                ?provider.value==='free'?'Free generation uses the shop’s daily allowance.':'Paid generation uses the shop’s OpenAI API balance.'
                :'Free generation needs a Cloudflare Workers AI Free account configured by your administrator.';
        }
        provider.onchange=describeProvider;
        refreshQuota().then(()=>{
            if (dialog.open) describeProvider();
        }).catch(error=>{if (dialog.open) status.textContent=error.message;});
    }

    async function saveTemplate(kind,art) {
        const account=me?.id;
        if (!account) throw new Error('Sign in again to save the artwork.');
        const cover=kind==='cover';
        const config=kind==='name_sticker'&&art.layout==='portrait_badge'?generatedPortraitStickerConfig(art.dataUrl):{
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

    function openDownload() {
        open('education',art=>{
            const filename=art.name.replace(/[^\p{L}\p{M}\p{N} _-]/gu,'-').trim()||'AI illustration';
            download(art.blob,filename+(art.blob.type==='image/png'?'.png':'.jpg'));
        },'Download image');
    }

    return {open,openDownload,saveTemplate,generateSubjectSheet};
})();
