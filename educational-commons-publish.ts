const cors = {
    'Access-Control-Allow-Origin':'*',
    'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods':'POST, OPTIONS'
};
const agent='NSEducation/1.0 (https://nandsallinone.github.io/Bookshop-designtool/)';
const clean=(value:string)=>value.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:cors});
class RequestError extends Error {
    constructor(message:string,readonly status:number){super(message);}
}

function text(value:unknown,max:number,required=true) {
    if (typeof value!=='string' || (required && !value.trim()) || value.trim().length>max) {
        throw new RequestError('Check the titles, category and subject length.',400);
    }
    return value.trim();
}

async function commonsInfo(id:number,width:number) {
    const url=new URL('https://commons.wikimedia.org/w/api.php');
    url.search=new URLSearchParams({
        action:'query',format:'json',formatversion:'2',pageids:String(id),prop:'imageinfo',
        iiprop:'url|mime|extmetadata|size',iilimit:'1',iiurlwidth:String(width),
        iiextmetadatafilter:'LicenseShortName|Artist|Restrictions'
    }).toString();
    const response=await fetch(url,{headers:{'User-Agent':agent},signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw new RequestError('Wikimedia Commons did not respond. Try again shortly.',502);
    const body=await response.json();
    const page=body.query?.pages?.[0], info=page?.imageinfo?.[0];
    if (body.error) throw new RequestError('Wikimedia Commons did not respond. Try again shortly.',502);
    if (page?.pageid!==id || page.ns!==6 || !info || info.mime!=='image/jpeg') {
        throw new RequestError('This file is no longer available as a JPEG on Wikimedia Commons.',400);
    }
    return {page,info};
}

function mediaUrl(value:string) {
    const url=new URL(value);
    if (url.protocol!=='https:' || url.port || url.username || url.password ||
        !['upload.wikimedia.org','thumb.wikimedia.org'].includes(url.hostname) ||
        !url.pathname.startsWith('/wikipedia/commons/')) {
        throw new RequestError('The image does not have a supported Commons download URL.',400);
    }
    return url;
}

async function jpeg(value:string,max:number) {
    let url=mediaUrl(value);
    for (let redirects=0;redirects<3;redirects++) {
        const response=await fetch(url,{redirect:'manual',headers:{'User-Agent':agent},signal:AbortSignal.timeout(16000)});
        if (response.status>=300&&response.status<400) {
            const next=response.headers.get('Location');
            if (!next) break;
            url=mediaUrl(new URL(next,url).href);
            continue;
        }
        if (!response.ok || !response.body || !response.headers.get('Content-Type')?.startsWith('image/jpeg')) break;
        const reader=response.body.getReader();
        const chunks:Uint8Array[]=[];
        let length=0;
        while (true) {
            const {done,value:bytes}=await reader.read();
            if (done) break;
            length+=bytes.length;
            if (length>max) {
                await reader.cancel();
                throw new RequestError('This Commons image exceeds the shared library size limit. Choose a different photo.',400);
            }
            chunks.push(bytes);
        }
        if (length<4 || chunks[0]?.[0]!==255 || chunks[0]?.[1]!==216 || chunks[0]?.[2]!==255) break;
        const hex=Array.from({length:256},(_,i)=>i.toString(16).padStart(2,'0'));
        return '\\x'+chunks.map(chunk=>Array.from(chunk,value=>hex[value]).join('')).join('');
    }
    throw new RequestError('The Commons image could not be downloaded as a JPEG. Try a different photo.',502);
}

Deno.serve(async request=>{
    if (request.method==='OPTIONS') return new Response(null,{headers:cors});
    if (request.method!=='POST') return json({error:'Use POST.'},405);
    try {
        const auth=request.headers.get('Authorization');
        if (!auth?.startsWith('Bearer ')) throw new RequestError('Sign in to publish a picture.',401);
        const base=Deno.env.get('SUPABASE_URL'), anon=Deno.env.get('SUPABASE_ANON_KEY'), service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
        if (!base || !anon || !service) throw new Error('Unavailable project configuration');
        const sessionHeaders={Authorization:auth,apikey:anon};
        const authUser=await fetch(base+'/auth/v1/user',{headers:sessionHeaders,signal:AbortSignal.timeout(8000)});
        if (!authUser.ok) throw new RequestError('Sign in to publish a picture.',401);
        const {id:owner}=await authUser.json();
        if (!/^[\da-f-]{36}$/i.test(owner)) throw new RequestError('Sign in to publish a picture.',401);
        const profile=await fetch(base+'/rest/v1/profiles?select=active&id=eq.'+owner,{headers:sessionHeaders,signal:AbortSignal.timeout(8000)});
        if (!profile.ok || (await profile.json())?.[0]?.active!==true) throw new RequestError('An active account is required.',403);
        const body=await request.json().catch(()=>null);
        const pageId=body?.pageId;
        if (!Number.isSafeInteger(pageId) || pageId<1 || !Array.isArray(body.titles) || body.titles.length!==3) {
            throw new RequestError('Select a Commons result and confirm all three titles.',400);
        }
        const [title_si,title_en,title_ta]=body.titles.map((title:unknown)=>text(title,64));
        const category=text(body.category,55);
        const grade=body.grade;
        if (!Number.isInteger(grade)||grade<0||grade>11) throw new RequestError('Choose a grade or All grades.',400);
        const grades=grade?[grade]:Array.from({length:11},(_,i)=>i+1);
        const serviceHeaders={Authorization:'Bearer '+service,apikey:service,'Content-Type':'application/json'};
        const records=base+'/rest/v1/educational_shared_pictures';
        const duplicate=async()=>{
            const current=await fetch(records+'?select=id&commons_page_id=eq.'+pageId,{headers:serviceHeaders,signal:AbortSignal.timeout(8000)});
            if (!current.ok) throw new Error('Could not check the shared library');
            return (await current.json())?.[0]?.id;
        };
        const existing=await duplicate();
        if (existing) return json({id:existing,existing:true});
        const full=await commonsInfo(pageId,960);
        const meta=full.info.extmetadata||{};
        const source_license=clean(meta.LicenseShortName?.value||'');
        const source_author=clean(meta.Artist?.value||'').slice(0,500);
        if (!/^(?:CC BY(?:-SA)? [1-4]\.0|CC0|Public domain)$/i.test(source_license) || !source_author || meta.Restrictions?.value?.trim()) {
            throw new RequestError('This picture is missing a supported licence or clear attribution.',400);
        }
        const source_title=full.page.title.replace(/^File:/,'').slice(0,500);
        const small=await commonsInfo(pageId,330);
        const [photo,thumbnail]=await Promise.all([
            jpeg(full.info.thumburl||full.info.url,1500000),
            jpeg(small.info.thumburl||small.info.url,120000)
        ]);
        const id=crypto.randomUUID();
        const insert=await fetch(records,{
            method:'POST',headers:serviceHeaders,signal:AbortSignal.timeout(12000),
            body:JSON.stringify({id,created_by:owner,title_si,title_en,title_ta,category,grades,photo,thumbnail,
                commons_page_id:pageId,source_title,source_author,source_license})
        });
        if (!insert.ok) {
            if (insert.status===409) {
                const winner=await duplicate();
                if (winner) return json({id:winner,existing:true});
            }
            throw new Error('The database did not accept the shared picture');
        }
        return json({id,existing:false},201);
    } catch(error) {
        if (error instanceof RequestError) return json({error:error.message},error.status);
        return json({error:'Could not publish the photo. Try again shortly.'},502);
    }
});
