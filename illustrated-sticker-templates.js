'use strict';

// Each field is placed independently so resizing Subject leaves the other fields in place.
const nsIllustratedStickerTemplates = [
    [-4200, 'Pink Bows', 'pink-bows', [45,18,45,13], [44,35,45,23], [43,59,45,18], [52,81,32,10]],
    [-4201, 'Lavender Science', 'lavender-science', [40,11,45,15], [44,31,45,26], [45,58,43,18], [51,81,32,10]],
    [-4202, 'Mint Reading', 'mint-reading', [44,10,43,15], [45,32,46,24], [49,57,39,19], [51,81,32,11]],
    [-4203, 'Peach Art', 'peach-art', [42,10,45,15], [43,32,46,24], [44,57,43,19], [51,81,32,11]],
].map(([id,name,art,subject,student,school,grade]) => {
    const box = ([x,y,w,h],size,format) => ({x,y,w,h,size,format});
    return {id,name,product:'name_sticker',builtin:true,is_public:true,config:{
        category:'Illustrated School Labels',bg:'sticker-art/'+art+'.webp',aspect:2,bw:0,al:'center',
        fieldLayout:{s:box(subject,16,{bold:true}),n:box(student,16),sc:box(school,11),c:box(grade,11,{bold:true})}
    }};
});
