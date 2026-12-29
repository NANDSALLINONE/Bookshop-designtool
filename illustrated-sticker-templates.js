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

// Portrait artwork keeps the two detail fields side by side above a separate subject badge.
nsIllustratedStickerTemplates.push(...[
    [-4210, 'Rainbow Unicorn', 'portrait-rainbow-unicorn', 0],
    [-4211, 'Strawberry Bunny', 'portrait-strawberry-bunny', 0],
    [-4212, 'Teddy Party', 'portrait-teddy-party', -2],
    [-4213, 'Garden Cat', 'portrait-garden-cat', -2],
].map(([id,name,art,shift]) => ({
    id,name,product:'name_sticker',builtin:true,is_public:true,config:{
        category:'Portrait School Labels',bg:'sticker-art/'+art+'.webp',aspect:60/75,defaultSize:[60,75],bw:0,al:'center',
        fieldLayout:{
            n:{x:12,y:73+shift,w:76,h:9,size:18},
            c:{x:12,y:82+shift,w:25,h:6,size:9,format:{bold:true}},
            sc:{x:38,y:81+shift,w:50,h:8,size:9},
            s:{x:29,y:89+shift,w:42,h:7,size:14,format:{bold:true}},
        }
    }
})));
