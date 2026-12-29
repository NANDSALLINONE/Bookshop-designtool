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
        category:'Illustrated School Labels',bg:'sticker-art/'+art+'.webp',aspect:2,defaultSize:[90,45],bw:0,al:'center',
        fieldLayout:{s:box(subject,16,{bold:true}),n:box(student,16),sc:box(school,11),c:box(grade,11,{bold:true})}
    }};
});

function isPortraitSticker(config) {
    return config?.aspect === 60/75 && Boolean(config.fieldLayout?.sc && config.fieldLayout?.n && config.fieldLayout?.s);
}

// Limit the text to the nameplate on both new and previously saved portrait artwork.
function portraitTextLayout(config, centerSchool, stacked, visibleFields) {
    const fields=config.fieldLayout;
    if (!isPortraitSticker(config)) return fields;
    const name=fields.n, school=fields.sc, subject=fields.s;
    if (stacked || config.stackedPortrait) {
        const result={...fields};
        const keys=['n','sc','c'].filter(key=>fields[key]&&visibleFields.has(key));
        const weights={n:1.15,sc:1.15,c:.8};
        const gap=.35;
        let y=name.y-.4;
        const height=subject.y-1.2-y-gap*(keys.length-1);
        if (!keys.length||height<=0) return result;
        const total=keys.reduce((sum,key)=>sum+weights[key],0);
        for (const key of keys) {
            const h=height*weights[key]/total;
            result[key]={...fields[key],x:(100-name.w)/2,y,w:name.w,h};
            y+=h+gap;
        }
        return result;
    }
    const nameHeight=Math.min(name.h,school.y-name.y-.5);
    const schoolHeight=Math.min(school.h,subject.y-school.y-2.3);
    if (nameHeight<=0||schoolHeight<=0) return fields;
    const schoolBox=centerSchool?{x:(100-name.w)/2,w:name.w}:{};
    return {...fields,n:{...name,h:nameHeight},sc:{...school,...schoolBox,h:schoolHeight}};
}

// Portrait artwork keeps the details above an independently sized subject badge.
function portraitStickerConfig(bg, category = 'Portrait School Labels', {shift = 0, compactDetails = false, subjectColor} = {}) {
    return {
        category,bg,aspect:60/75,defaultSize:[60,75],bw:0,al:'center',
        fieldLayout:{
            n:{x:12,y:73+shift,w:76,h:9,size:18},
            c:{x:12,y:82+shift,w:25,h:6,size:9,format:{bold:true}},
            sc:{x:38,y:(compactDetails?80:81)+shift,w:50,h:compactDetails?7:8,size:9},
            s:{x:29,y:89+shift,w:42,h:7,size:14,format:{bold:true,...(subjectColor?{color:subjectColor}:{})}},
        }
    };
}

function generatedPortraitStickerConfig(bg) {
    const config=portraitStickerConfig(bg);
    config.stackedPortrait=true;
    Object.assign(config.fieldLayout.n,{y:71});
    Object.assign(config.fieldLayout.s,{y:89.4,h:6.9});
    return config;
}

function generatedLandscapeStickerConfig(bg) {
    return {
        category:'Landscape School Labels',bg,aspect:2,defaultSize:[90,45],bw:0,al:'center',
        fieldLayout:{
            n:{x:4,y:7,w:45,h:27,size:16,format:{bold:true}},
            c:{x:4,y:36,w:45,h:12,size:10},
            sc:{x:4,y:50,w:45,h:21,size:11},
            s:{x:6,y:75,w:41,h:17,size:15,format:{bold:true}},
        }
    };
}

nsIllustratedStickerTemplates.push(...[
    [-4210, 'Rainbow Unicorn', 'portrait-rainbow-unicorn'],
    [-4211, 'Strawberry Bunny', 'portrait-strawberry-bunny'],
    [-4212, 'Teddy Party', 'portrait-teddy-party', {shift:-2}],
    [-4213, 'Garden Cat', 'portrait-garden-cat', {shift:-2}],
    [-4214, 'Moonlight Reading', 'portrait-moonlight-reading', {shift:-3,compactDetails:true,subjectColor:'#ffffff'}],
    [-4215, 'Dino Explorer', 'portrait-dino-explorer', {shift:-3,compactDetails:true}],
    [-4216, 'Ocean Discovery', 'portrait-ocean-discovery', {shift:-3,compactDetails:true}],
    [-4217, 'Space Adventure', 'portrait-space-adventure', {shift:-3,compactDetails:true,subjectColor:'#ffffff'}],
    [-4218, 'Music Garden', 'portrait-music-garden', {shift:-1,compactDetails:true}],
].map(([id,name,art,options]) => ({
    id,name,product:'name_sticker',builtin:true,is_public:true,
    config:portraitStickerConfig('sticker-art/'+art+'.webp','Portrait School Labels',options)
})));
