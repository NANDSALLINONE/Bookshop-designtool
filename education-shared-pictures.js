'use strict';

const nsEducationShared = (() => {
    const table = 'educational_shared_pictures';
    const pageSize = 100;

    function commonsCredit(row) {
        const license=row.source_license;
        const source='https://commons.wikimedia.org/?curid='+row.commons_page_id;
        const match=/^CC (BY(?:-SA)?) ([1-4]\.0)$/i.exec(license);
        const licenseUrl=match
            ?'https://creativecommons.org/licenses/'+match[1].toLowerCase()+'/'+match[2]+'/'
            :license.toUpperCase()==='CC0'?'https://creativecommons.org/publicdomain/zero/1.0/':source;
        return {author:row.source_author,license,licenseUrl,source,originalTitle:row.source_title};
    }

    async function list() {
        const records = [];
        for (let offset = 0; ; offset += pageSize) {
            const {data,error} = await sb.from(table)
                .select('id,title_si,title_en,title_ta,category,subject,grades,commons_page_id,source_author,source_license,source_title')
                .order('created_at',{ascending:false}).order('id',{ascending:false})
                .range(offset,offset+pageSize-1);
            if (error) throw error;
            records.push(...data.map(row=>({
                id:row.id, shared:true, titles:[row.title_si,row.title_en,row.title_ta],
                category:row.category, subjects:row.subject?[row.subject]:[], grades:row.grades,
                credit:row.commons_page_id?commonsCredit(row):undefined
            })));
            if (data.length<pageSize) return records;
        }
    }

    function encodeJpeg(image, maxDimension, maxBytes) {
        const canvas=document.createElement('canvas');
        const ratio=Math.min(1,maxDimension/Math.max(image.naturalWidth,image.naturalHeight));
        canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));
        canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
        const context=canvas.getContext('2d',{alpha:false});
        context.fillStyle='#fff';
        context.fillRect(0,0,canvas.width,canvas.height);
        context.drawImage(image,0,0,canvas.width,canvas.height);
        for (const quality of [.88,.74,.6,.44]) {
            const url=canvas.toDataURL('image/jpeg',quality);
            const base64=url.split(',')[1];
            if (base64 && base64.length<=Math.floor(maxBytes/3)*4) return base64;
        }
        throw new Error('This photo could not be compressed to the shared library limit. Try a smaller image.');
    }

    async function publish(item,image) {
        const {error}=await sb.rpc('publish_educational_picture',{
            p_id:item.id, p_title_si:item.titles[0], p_title_en:item.titles[1], p_title_ta:item.titles[2],
            p_category:item.category, p_subject:item.subjects[0]||'', p_grades:item.grades,
            p_photo:encodeJpeg(image,2048,1500000), p_thumbnail:encodeJpeg(image,360,120000)
        });
        if (!error) return;
        // A timed-out response can leave a fully published row. Confirm by its original ID.
        const existing=await sb.from(table).select('id').eq('id',item.id).maybeSingle();
        if (existing.data?.id!==item.id) throw error;
    }

    async function read(id, thumbnail) {
        const {data,error}=await sb.rpc('read_educational_picture',{p_id:id,p_thumbnail:thumbnail});
        if (error || !data) throw error || new Error('Shared picture not available.');
        const bytes=Uint8Array.from(atob(data),character=>character.charCodeAt(0));
        return URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
    }

    return {list,publish,read};
})();
