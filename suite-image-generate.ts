const cors={
    'Access-Control-Allow-Origin':'*',
    'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods':'POST, OPTIONS'
};
const presets={
    education:{size:'1536x1024',brief:'A single, clear educational illustration for a Sri Lankan school worksheet. Put the main subject prominently on a simple background. Keep it suitable for children, and do not include labels, letters or numbers.'},
    name_sticker:{size:'1536x768',brief:'A wide 2:1 printable school name-sticker background. Keep the left two-thirds pale, quiet and uncluttered for editable dark text. Place the main illustration toward the right edge. Do not include any text, letters, logos or watermarks.'},
    cover:{size:'1088x1536',brief:'A portrait A4-style printable school notebook front-cover background. Add attractive artwork around the edges, leaving a light and uncluttered writable panel across the middle. Do not include any text, letters, logos or watermarks.'}
} as const;
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{...cors,'Cache-Control':'no-store'}});
const timeout=(ms=8000)=>({signal:AbortSignal.timeout(ms)});
const env=(key:string)=>Deno.env.get(key)?.trim();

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
        const preset=presets[kind as keyof typeof presets];
        const products=member.products?.length?member.products:['name_sticker'];
        if (kind!=='education'&&member.role!=='admin'&&!products.includes(kind)) return json({error:'This workspace is unavailable to your account.'},403);
        if (member.role!=='admin') {
            const access=await fetch(base+'/rest/v1/suite_access?select=design&user_id=eq.'+id,{headers,...timeout()});
            if (!access.ok||(await access.json())[0]?.design===false) return json({error:'Design Studio access is required.'},403);
        }
        const key=env('SUITE_IMAGE_OPENAI_API_KEY');
        if (data.action==='status') return json({enabled:Boolean(key)});
        if (!key) return json({error:'AI image generation needs a provider key configured by your administrator.'},503);
        const prompt=typeof data.prompt==='string'?data.prompt.trim():'';
        if (!prompt||prompt.length>600) return json({error:'Enter an image description of up to 600 characters.'},400);

        const reserve=await fetch(base+'/rest/v1/rpc/reserve_suite_image',{
            method:'POST',headers:{Authorization:'Bearer '+service,apikey:service,'Content-Type':'application/json'},
            body:JSON.stringify({account_id:id}),...timeout()
        });
        if (!reserve.ok) return json({error:'The generation limit could not be checked. Try later.'},503);
        if (await reserve.json()!==true) return json({error:'The daily image generation limit has been reached. Try again tomorrow.'},429);

        const upstream=await fetch('https://api.openai.com/v1/images/generations',{
            method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
            body:JSON.stringify({
                model:'gpt-image-2.6-flare',prompt:preset.brief+' Illustration request: '+prompt,
                size:preset.size,n:1,quality:'medium',output_format:'jpeg',output_compression:82
            }),...timeout(115000)
        });
        if (upstream.status===400) return json({error:'The image could not be generated. Try a different description.'},422);
        if (!upstream.ok) return json({error:'The image provider is unavailable. Try again later.'},502);
        const image=(await upstream.json())?.data?.[0]?.b64_json;
        if (typeof image!=='string'||image.length>6000000||!image.startsWith('/9j/')) {
            return json({error:'The provider did not return a usable image.'},502);
        }
        return json({image});
    } catch {
        return json({error:'Image generation did not finish. Try again later.'},502);
    }
});
