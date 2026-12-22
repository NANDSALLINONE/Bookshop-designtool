'use strict';

const nsEducationShared = (() => {
    const table = 'educational_shared_pictures';
    const pageSize = 100;
    const columns='id,title_si,title_en,title_ta,category,subject,grades';
    const asPicture=row=>({
        id:row.id, shared:true, titles:[row.title_si,row.title_en,row.title_ta],
        category:row.category, subjects:row.subject?[row.subject]:[], grades:row.grades
    });

    async function list() {
        const records = [];
        for (let offset = 0; ; offset += pageSize) {
            const {data,error} = await sb.from(table)
                .select(columns)
                .order('created_at',{ascending:false}).order('id',{ascending:false})
                .range(offset,offset+pageSize-1);
            if (error) throw error;
            records.push(...data.map(asPicture));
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
        if (!error) return {...item,shared:true};
        // A timed-out response can leave a published row. Use the stored metadata if a retry finds it.
        const existing=await sb.from(table).select(columns).eq('id',item.id).maybeSingle();
        if (existing.data?.id!==item.id) throw error;
        return asPicture(existing.data);
    }

    async function read(id, thumbnail) {
        const {data,error}=await sb.rpc('read_educational_picture',{p_id:id,p_thumbnail:thumbnail});
        if (error || !data) throw error || new Error('Shared picture not available.');
        const bytes=Uint8Array.from(atob(data),character=>character.charCodeAt(0));
        return URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
    }

    async function editTitles(id,titles) {
        const [title_si,title_en,title_ta]=titles;
        const {data,error}=await sb.from(table).update({title_si,title_en,title_ta}).eq('id',id).select('id').maybeSingle();
        if (error || !data) throw error || new Error('The shared picture is no longer editable.');
    }

    async function remove(id) {
        const {data,error}=await sb.from(table).delete().eq('id',id).select('id').maybeSingle();
        if (error || !data) throw error || new Error('The shared picture could not be deleted.');
    }

    return {list,publish,read,editTitles,remove};
})();
