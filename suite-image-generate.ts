const cors={
    'Access-Control-Allow-Origin':'*',
    'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods':'POST, OPTIONS'
};
const presets={
    education:{freeSize:[1024,672],size:'1536x1024',brief:'A single, clear educational illustration for a Sri Lankan school worksheet. Put the main subject prominently on a simple background. Keep it suitable for children, and do not include labels, letters or numbers.'},
    name_sticker:{freeSize:[1024,512],size:'1536x768',brief:'A wide 2:1 printable school name-sticker background. Keep the left two-thirds pale, quiet and uncluttered for editable dark text. Place the main illustration toward the right edge. Do not include any text, letters, logos or watermarks.'},
    cover:{freeSize:[768,1088],size:'1088x1536',brief:'A portrait A4-style printable school notebook front-cover background. Add attractive artwork around the edges, leaving a light and uncluttered writable panel across the middle. Do not include any text, letters, logos or watermarks.'}
} as const;
const portraitSticker={
    freeSize:[896,832],size:'1024x1024',
    brief:'One original child-friendly chibi storybook character scene for a die-cut school sticker. Create a single clustered vignette with the character, subject-themed props, and a few decorative flowers, stars, or foliage tucked around the edges. The silhouette should follow the character and decorations, with a broad base that can meet a nameplate. Isolate it on a flat pure white background with a clear margin on every side. No square or rectangular frame, no full-bleed backdrop, no card, no shadows outside the silhouette. Do not add text, letters, digits, logos, watermarks, labels, badges, or nameplates.'
} as const;
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{...cors,'Cache-Control':'no-store'}});
const timeout=(ms=8000)=>({signal:AbortSignal.timeout(ms)});
const env=(key:string)=>Deno.env.get(key)?.trim();

function stickerReference(value:unknown) {
    if (typeof value!=='string'||value.length>1400000||!value.startsWith('iVBORw0KGgo')) return null;
    try {
        const bytes=Uint8Array.from(atob(value),char=>char.charCodeAt(0));
        if (bytes.length<33) return null;
        const header=new DataView(bytes.buffer);
        const width=header.getUint32(16),height=header.getUint32(20);
        if (header.getUint32(4)!==0x0d0a1a0a||header.getUint32(8)!==13||header.getUint32(12)!==0x49484452||
            width<1||height<1||width>=512||height>=512) return null;
        return new Blob([bytes],{type:'image/png'});
    } catch {return null;}
}

Deno.serve(async request=>{
    if (request.method==='OPTIONS') return new Response(null,{headers:cors});
    if (request.method!=='POST') return json({error:'Use POST.'},405);
    const authorization=request.headers.get('Authorization');
    if (!authorization?.startsWith('Bearer ')) return json({error:'Sign in to generate an image.'},401);
    const base=env('SUPABASE_URL'), anon=env('SUPABASE_ANON_KEY'), service=env('SUPABASE_SERVICE_ROLE_KEY');
    if (!base || !anon || !service) return json({error:'Image service is unavailable.'},503);
    const headers={Authorization:authorization,apikey:anon};
    try {
        const account=await fetch(base+'/auth/v1/user',{headers,...timeout()});
        if (!account.ok) return json({error:'Sign in again to generate images.'},401);
        const {id}=await account.json();
        if (typeof id!=='string'||!(/^[0-9a-f-]{36}$/i).test(id)) return json({error:'Sign in again to generate images.'},401);
        const profile=await fetch(base+'/rest/v1/profiles?select=active,role,products&id=eq.'+id,{headers,...timeout()});
        const member=profile.ok?(await profile.json())[0]:null;
        if (!member?.active) return json({error:'An active account is required.'},403);
        const data=await request.json().catch(()=>null);
        const kind=data?.kind;
        if (typeof kind!=='string'||!Object.hasOwn(presets,kind)) return json({error:'Choose an image workspace.'},400);
        const layout=data.layout;
        const landscapeGrid=layout==='landscape_grid';
        const grid=layout==='portrait_grid'||landscapeGrid;
        if (layout!=null&&(kind!=='name_sticker'||(!grid&&layout!=='portrait_badge')))
            return json({error:'Choose a supported sticker layout.'},400);
        const preset=layout==='portrait_badge'?portraitSticker:presets[kind as keyof typeof presets];
        const products=member.products?.length?member.products:['name_sticker'];
        if (kind!=='education'&&member.role!=='admin'&&!products.includes(kind)) return json({error:'This workspace is unavailable to your account.'},403);
        if (kind!=='education'&&member.role!=='admin') {
            const access=await fetch(base+'/rest/v1/suite_access?select=design&user_id=eq.'+id,{headers,...timeout()});
            if (!access.ok||(await access.json())[0]?.design===false) return json({error:'Design Studio access is required.'},403);
        }
        const cfAccount=env('SUITE_IMAGE_CLOUDFLARE_ACCOUNT_ID');
        const cfToken=env('SUITE_IMAGE_CLOUDFLARE_API_TOKEN');
        const free=Boolean(cfAccount&&/^[a-f0-9]{32}$/i.test(cfAccount)&&cfToken);
        const key=env('SUITE_IMAGE_ENABLE_PAID')==='true'?env('SUITE_IMAGE_OPENAI_API_KEY'):undefined;
        const quotaRequest=(rpc:string)=>fetch(base+'/rest/v1/rpc/'+rpc,{
            method:'POST',headers:{Authorization:'Bearer '+service,apikey:service,'Content-Type':'application/json'},
            body:JSON.stringify({account_id:id}),...timeout()
        });
        const readQuota=async()=>{
            const response=await quotaRequest('suite_image_quota');
            if (!response.ok) return null;
            const data=await response.json();
            return data&&Number.isInteger(data.accountRemaining)&&Number.isInteger(data.sharedRemaining)?data:null;
        };
        if (data.action==='status') return json({enabled:free,free,paid:Boolean(key),quota:await readQuota()});
        const provider=data.provider??'free';
        if (provider!=='free'&&provider!=='paid') return json({error:'Choose a supported image provider.'},400);
        if (grid&&provider!=='free') return json({error:'Subject sheets use the free image provider.'},400);
        if (provider==='free'&&!free) return json({error:'Free generation needs a Cloudflare Workers AI Free account configured by your administrator.'},503);
        if (provider==='paid'&&!key) return json({error:'Paid generation is disabled.'},503);
        const reference=!grid||data.referenceImage==null?null:stickerReference(data.referenceImage);
        if (data.referenceImage!=null&&(!grid||!reference))
            return json({error:'Choose a valid reference image for the subject sticker sheet.'},400);
        const prompt=typeof data.prompt==='string'?data.prompt.trim():'';
        const subjects: string[] = grid && Array.isArray(data.subjects)
            ? data.subjects.map((subject: unknown)=>typeof subject==='string'?subject.trim():'') : [];
        let brief: string;
        let gridSide=1;
        if (grid) {
            if (!subjects.length||subjects.length>9||subjects.some(subject=>!subject||subject.length>80)||prompt.length>240)
                return json({error:'Enter one to nine subjects of up to 80 characters and an optional style of up to 240 characters.'},400);
            gridSide=Math.ceil(Math.sqrt(subjects.length));
            const positions=['top','middle','bottom'];
            const columns=['left','center','right'];
            const panels=Array.from({length:gridSide**2},(_,index)=>{
                const row=Math.floor(index/gridSide),column=index%gridSide;
                const position=gridSide===1?'Full image':positions[gridSide===2?row*2:row]+' '+columns[gridSide===2?column*2:column];
                return position+': '+(subjects[index]?JSON.stringify(subjects[index]):'simple school supplies');
            });
            if (landscapeGrid) {
                brief=`One square contact sheet containing exactly ${gridSide} columns and ${gridSide} rows of independent, full-bleed square storybook illustrations. Each cell is the same size. Tile edge to edge with no shared backgrounds or objects crossing seams. Each square illustration will be placed in the artwork panel on the right of a wide landscape school label. No printed text, logos, watermarks or nameplates.`;
            } else {
                brief=gridSide===1 ? portraitSticker.brief
                    : `One contact sheet with exactly ${gridSide} columns and ${gridSide} rows of original chibi sticker scenes. Each equal cell contains one isolated cohesive group of a friendly character and subject-themed props with a curved, organic silhouette, like an individual die-cut sticker. Put each group on pure white and leave a clear white margin around every group. No square or rectangular frames, no full-bleed backgrounds, no divider lines and no objects crossing cells. Child-friendly storybook style. No text, letters, numbers, logos, watermarks, badges or nameplates.`;
            }
            if (reference) {
                brief+=' Reference image (image 0): keep the same main character in every subject scene. Match the face, hair, outfit, palette, illustration style and the contour treatment. Vary the pose and add distinct props relevant to each subject. If the reference shows lettering, a nameplate or a badge, leave it out. Follow the contact-sheet layout above.';
            }
            brief+=' Art style: '+(prompt||(reference?'match the reference illustration':'colorful storybook'))+'. Scenes in reading order, using the subject names only as visual themes: '+panels.join('; ')+'.';
        } else {
            if (!prompt||prompt.length>600) return json({error:'Enter an image description of up to 600 characters.'},400);
            brief=preset.brief+' Illustration request: '+prompt;
        }

        const reserve=await quotaRequest('reserve_suite_image');
        if (!reserve.ok) return json({error:'The generation limit could not be checked. Try later.'},503);
        if (await reserve.json()!==true) {
            const quota=await readQuota();
            const error=quota?.accountRemaining===0
                ?'You have used your daily image allowance. It resets at 5:30 a.m. in Sri Lanka.'
                :'The shared daily image allowance is used up. It resets at 5:30 a.m. in Sri Lanka.';
            return json({error,quota},429);
        }

        let response:Response;
        if (provider==='free') {
            const [width,height]=grid ? (gridSide===1?[896,896]:[1536,1536]) : preset.freeSize;
            const form=new FormData();
            form.set('prompt',brief);
            form.set('width',String(width));
            form.set('height',String(height));
            if (reference) form.set('input_image_0',reference,'reference.png');
            response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+cfAccount+'/ai/run/@cf/black-forest-labs/flux-2-klein-4b',{
                method:'POST',headers:{Authorization:'Bearer '+cfToken},body:form,...timeout(95000)
            });
        } else {
            response=await fetch('https://api.openai.com/v1/images/generations',{
                method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
                body:JSON.stringify({
                    model:'gpt-image-2.6-flare',prompt:brief,size:preset.size,
                    n:1,quality:'medium',output_format:'jpeg',output_compression:82
                }),...timeout(115000)
            });
        }
        const result=await response.json().catch(()=>null);
        if (provider==='free'&&response.status===429) {
            const exhausted=Array.isArray(result?.errors)&&result.errors.some((error:{code:number})=>error?.code===3036);
            return json({error:exhausted?'The Cloudflare free allowance is used up for today. Try again after the daily reset.':'The free image service is busy. Try again later.'},429);
        }
        if (response.status===400) return json({error:'The image could not be generated. Try a different description.'},422);
        if (!response.ok) return json({error:'The image provider is unavailable. Try again later.'},502);
        const image=provider==='free'?result?.result?.image:result?.data?.[0]?.b64_json;
        const mime=typeof image==='string'&&image.startsWith('/9j/')?'image/jpeg'
            :typeof image==='string'&&image.startsWith('iVBORw0KGgo')?'image/png':null;
        if (!mime||image.length>6000000) return json({error:'The provider did not return a usable image.'},502);
        return json({image,mime,...(grid?{gridSide}:{})});
    } catch {
        return json({error:'Image generation did not finish. Try again later.'},502);
    }
});
