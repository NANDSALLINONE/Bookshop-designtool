'use strict';

const nsEducationCatalog = (() => {
    const categories = ['Environment', 'Plants & Animals', 'Health', 'Science', 'Mathematics',
        'Geography', 'ICT', 'Sri Lankan Life'];
    const ink = '#24344e', green = '#acd987', blue = '#a7d8ff', gold = '#ffd470', pink = '#ffc4d2',
        teal = '#a4e6db', lilac = '#d8cbfa', cream = '#fff1d1', white = '#fff';
    const n = (tag, attributes) => {
        const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
        return element;
    };
    const rect = (x,y,width,height,fill=white,rx=5) => n('rect',{x,y,width,height,fill,rx});
    const circle = (cx,cy,r,fill=white) => n('circle',{cx,cy,r,fill});
    const ellipse = (cx,cy,rx,ry,fill=white) => n('ellipse',{cx,cy,rx,ry,fill});
    const path = (d,fill='none') => n('path',{d,fill});
    const mark = (x,y,text,fill=ink) => {
        const item = n('text',{x,y,fill,stroke:'none','font-size':16,'font-family':'system-ui,sans-serif','text-anchor':'middle'});
        item.textContent = text;
        return item;
    };
    const arrow = (x,y,toX,toY) => {
        const angle = Math.atan2(toY-y,toX-x);
        const a = angle+.56, b = angle-.56;
        return path(`M${x} ${y} L${toX} ${toY} l${-9*Math.cos(a)} ${-9*Math.sin(a)} M${toX} ${toY} l${-9*Math.cos(b)} ${-9*Math.sin(b)}`);
    };
    const leaf = (x,y,fill=green) => [path(`M${x} ${y} q-3 -26 32 -31 q2 28 -32 31Z`,fill),path(`M${x-4} ${y+5} l23 -24`)];
    const drop = (x,y,fill=blue) => path(`M${x} ${y} q-21 27 -21 39 a21 21 0 0 0 42 0 q0 -12 -21 -39Z`,fill);
    const cloud = (x,y) => path(`M${x} ${y} h45 a10 10 0 0 0 0 -20 q-4 -22 -26 -16 q-9 1 -12 13 q-24 -3 -22 11 q1 12 15 12Z`,white);
    const screen = (x,y,fill=blue) => [rect(x,y,78,52,ink),rect(x+5,y+5,68,38,fill,2),
        path(`M${x+39} ${y+52} v14 m-18 0 h36`)];
    const fish = (x,y,fill=gold) => [path(`M${x-25} ${y} q28 -35 62 0 q-33 34 -62 0Z M${x-25} ${y} l-17 -17 v34 Z`,fill),
        circle(x+23,y-3,2.3,ink),path(`M${x+14} ${y-13} q-7 13 0 26`)];
    const entries = [
        ['mango',0,[1,2,3],['අඹ','Mango','மாம்பழம்'],()=>[path('M111 48 q-13 -21 14 -29'), ...leaf(116,41),path('M112 43 q43 -10 52 31 q10 39 -29 59 q-38 18 -64 -7 q-23 -27 4 -52 q16 -12 37 -31Z',gold),path('M122 55 q25 1 28 20',white)]],
        ['rain',0,[1,2,3],['වැස්ස','Rain','மழை'],()=>[circle(157,44,22,gold),cloud(68,72),cloud(103,73),...[[77,88],[115,96],[154,88]].map(([x,y])=>{const group=n('g',{transform:`translate(${x} ${y}) scale(.47)`});group.append(drop(0,0));return group;})]],
        ['home',0,[1,2],['නිවස','Home','வீடு'],()=>[rect(64,75,112,62,cream),path('M46 80 L120 31 L194 80 Z',pink),rect(107,92,26,45,teal),rect(76,93,21,19,blue),rect(144,93,21,19,blue),path('M38 137 H202')]],
        ['bicycle',0,[1,2,3],['බයිසිකලය','Bicycle','மிதிவண்டி'],()=>[circle(66,109,26,white),circle(173,109,26,white),path('M66 109 L89 54 L119 109 H66 L153 74 H87 M119 109 L153 74 L174 109 L148 52 H169 M79 54 H101',pink)]],
        ['elephant',1,[1,2,3,4,5],['අලියා','Elephant','யானை'],()=>[path('M65 68 Q43 78 44 104'),rect(68,93,19,43,lilac),rect(98,94,18,42,lilac),rect(141,96,19,40,lilac),ellipse(108,83,53,36,lilac),path('M152 65 q43 -14 44 26 v25 q0 12 13 2 v12 q-28 17 -31 -13 l-4 -12 q-25 -2 -22 -40Z',lilac),ellipse(153,90,18,24,pink),circle(181,83,3,ink)]],
        ['fish',1,[1,2,3,4,5,6],['මාළුවා','Fish','மீன்'],()=>[ellipse(120,82,82,52,blue), ...fish(124,85,gold),circle(174,65,5),circle(182,51,3)]],
        ['bird',1,[1,2,3,4,5],['කුරුල්ලා','Bird','பறவை'],()=>[path('M37 119 H202'),path('M95 95 l-34 -8 22 23 Z',blue),ellipse(118,91,42,25,blue),circle(153,65,21,blue),path('M170 63 l24 8 -24 6 Z',gold),circle(157,60,3,ink),path('M92 89 q28 -16 45 0 q-18 19 -45 0Z',teal),path('M114 113 v7 M131 113 v7')]],
        ['plant',1,[2,3,4,5,6,7],['ශාකයක කොටස්','Parts of a Plant','தாவரத்தின் பகுதிகள்'],()=>[path('M35 114 H205',cream),path('M120 114 q1 -25 -1 -45 m0 45 l-22 19 m22 -19 l15 25 m-15 -25 v25'),...leaf(119,99),path('M118 90 q-26 -1 -31 -22 q28 -3 31 22Z',green),...[[120,47],[103,58],[137,58],[111,76],[129,76]].map(([x,y])=>circle(x,y,10,pink)),circle(120,61,10,gold)]],
        ['sprout',1,[3,4,5,6,7],['බීජ ප්‍රරෝහණය','Seed Germination','விதை முளைத்தல்'],()=>[path('M29 115 H212'),ellipse(52,116,15,10,cream),ellipse(116,116,15,10,cream),path('M117 109 q-1 -31 22 -33 M116 121 l6 13'),ellipse(188,116,14,8,cream),path('M190 120 q-19 2 -23 15 M190 114 q-12 -25 1 -42'),...leaf(188,86),arrow(74,95,97,95),arrow(139,95,162,95)]],
        ['tooth',2,[1,2,3,4,5],['දත','Tooth','பல்'],()=>[path('M72 69 q0 -25 24 -26 q12 0 24 8 q13 -8 25 -8 q23 1 23 26 q-1 16 -10 32 q-3 31 -14 33 q-10 -1 -13 -24 q-3 -12 -11 -12 q-8 0 -11 12 q-4 23 -13 24 q-12 -2 -15 -33 q-9 -16 -9 -32Z',blue),path('M91 63 q7 -9 20 -4'),path('M178 20 v24 m-12 -12 h24')]],
        ['washing',2,[1,2,3,4],['අත් සේදීම','Handwashing','கை கழுவுதல்'],()=>[rect(70,39,90,17,blue),rect(141,51,19,25,blue),path('M98 39 V24 H75 M98 24 h24'),drop(151,85),path('M53 122 H97 l30 -14 q12 -7 19 0 q4 5 -6 10 l-13 7 h37 q14 1 11 9 q-1 6 -13 7 H53 Z',cream)]],
        ['lungs',2,[6,7,8,9,10,11],['පෙනහළු','Lungs','நுரையீரல்'],()=>[path('M120 27 V74 M120 72 l-30 28 M120 72 l30 28',white),path('M106 60 q-16 -18 -36 8 q-19 22 -20 56 q1 19 31 13 q28 -5 25 -33Z',pink),path('M134 60 q16 -18 36 8 q19 22 20 56 q-1 19 -31 13 q-28 -5 -25 -33Z',pink),path('M120 66 l-35 28 m17 -13 l-9 33 m27 -48 l35 28 m-17 -13 l9 33')]],
        ['water-cycle',3,[4,5,6,7,8],['ජල චක්‍රය','Water Cycle','நீர்ச் சுழற்சி'],()=>[circle(164,43,20,gold),cloud(81,61),path('M35 116 l31 -39 l39 46 q42 -19 98 0 v14 H35Z',teal),arrow(160,107,146,72),arrow(103,70,84,104),arrow(91,48,56,66),arrow(74,122,108,129)]],
        ['circuit',3,[7,8,9,10,11],['සරල විදුලි පරිපථය','Simple Electric Circuit','எளிய மின்சுற்று'],()=>[path('M97 122 H52 V62 H99 M141 62 H188 V122 H129 M114 122 H129 M97 122 H104'),path('M104 113 v18 M114 105 v34'),circle(120,62,21,gold),path('M106 48 l28 28 M134 48 l-28 28'),mark(91,145,'−'),mark(128,145,'+')]],
        ['magnet',3,[6,7,8],['චුම්බකය','Magnet','காந்தம்'],()=>[path('M68 92 V70 a52 52 0 0 1 104 0 v22 h-28 V70 a24 24 0 0 0 -48 0 v22 Z',lilac),rect(68,79,28,26,pink,0),rect(144,79,28,26,blue,0),mark(82,98,'N'),mark(158,98,'S'),path('M83 112 q37 36 74 0 M84 116 q37 61 73 0')]],
        ['animal-cell',3,[9,10,11],['සත්ත්ව සෛලය','Animal Cell','விலங்குக் கலம்'],()=>[ellipse(120,83,82,53,pink),ellipse(120,83,73,45,cream),circle(134,71,21,lilac),circle(138,69,7,blue),ellipse(70,79,15,7,teal),ellipse(160,111,15,7,teal),path('M75 104 q12 -10 29 2 m-27 6 q12 -8 24 1'),circle(178,60,4,gold),circle(103,56,3,gold)]],
        ['plant-cell',3,[9,10,11],['ශාක සෛලය','Plant Cell','தாவரக் கலம்'],()=>[rect(44,30,152,105,green,12),rect(53,39,134,87,cream,6),rect(83,49,75,63,blue,16),circle(159,92,18,lilac),circle(162,90,5,pink),...[[70,60],[71,96],[145,117],[175,57]].map(([x,y])=>ellipse(x,y,8,4,teal))]],
        ['reflection',3,[10,11],['ආලෝක පරාවර්තනය','Reflection of Light','ஒளித் தெறிப்பு'],()=>[rect(41,116,158,11,blue,0),n('line',{x1:120,y1:32,x2:120,y2:117,'stroke-dasharray':'5 5'}),arrow(49,52,120,116),arrow(120,116,191,52),path('M96 93 q8 -10 24 -10 q17 0 25 10')]],
        ['food-chain',3,[5,6,7,8,9,10,11],['ආහාර දාමය','Food Chain','உணவுச் சங்கிலி'],()=>[...leaf(22,98),arrow(57,89,81,89),ellipse(101,87,16,9,green),circle(114,81,5,green),path('M96 94 l-9 11 m16 -12 l1 12 m14 -23 l4 -7'),arrow(125,89,149,89),ellipse(176,91,20,13,teal),ellipse(187,78,17,10,teal),circle(193,74,2,ink),path('M161 98 l-7 10 l-9 -1 m41 -9 l11 11 h10')]],
        ['shapes',4,[1,2,3,4,5],['මූලික හැඩතල','Basic Shapes','அடிப்படை வடிவங்கள்'],()=>[circle(57,86,26,pink),rect(92,60,52,52,teal,0),path('M183 59 l33 53 h-66Z',gold)]],
        ['fractions',4,[3,4,5,6,7],['භාග','Fractions','பின்னங்கள்'],()=>[circle(76,73,34,cream),path('M76 39 a34 34 0 0 0 0 68 Z',teal),circle(165,73,34,cream),path('M165 73 L165 39 a34 34 0 0 1 34 34 Z',pink),path('M131 73 H199 M165 39 V107'),mark(76,134,'½'),mark(165,134,'¼')]],
        ['angle',4,[5,6,7,8,9],['සෘජු කෝණය','Right Angle','செங்கோணம்'],()=>[arrow(76,119,76,35),arrow(76,119,190,119),path('M77 97 h22 v21',gold),mark(126,93,'90°')]],
        ['cuboid',4,[5,6,7,8,9,10],['ඝනකාභය','Cuboid','கனச்செவ்வகம்'],()=>[path('M54 62 h102 v68 H54 Z',blue),path('M54 62 l36 -30 h102 l-36 30 Z',teal),path('M156 62 l36 -30 v68 l-36 30 Z',lilac)]],
        ['compass',5,[4,5,6,7,8],['දිශා','Directions','திசைகள்'],()=>[circle(120,83,49,cream),path('M120 42 L130 72 L162 83 L130 93 L120 124 L110 93 L78 83 L110 72Z',blue),path('M120 43 l10 30 -10 10 -10 -10 Z',pink),mark(120,29,'N'),mark(120,150,'S'),mark(56,89,'W'),mark(183,89,'E')]],
        ['river',5,[5,6,7,8,9,10,11],['ගංගාව','River','ஆறு'],()=>[path('M29 88 L77 30 L113 72 L137 49 L202 96',green),path('M68 134 q-17 -21 36 -28 q38 -6 28 -17 q-10 -8 -27 -7 q-19 -4 1 -17 q6 -5 13 -8 q-5 15 9 14 q34 1 40 16 q8 18 -27 33 q-14 9 -2 14Z',blue)]],
        ['landforms',5,[6,7,8,9,10,11],['භූ රූප','Landforms','நிலத்தோற்றங்கள்'],()=>[path('M24 123 L73 44 L98 89 L130 30 L171 95 L190 84 L216 123Z',green),path('M116 61 L130 30 L150 61 L140 56 L132 66 L125 56Z',white),path('M26 123 H216 V138 H26Z',blue)]],
        ['desktop',6,[6,7,8,9,10],['මේස පරිගණකය','Desktop Computer','மேசைக் கணினி'],()=>[...screen(51,31),rect(142,31,37,77,lilac),rect(149,41,23,8,white,2),circle(160,94,3,ink),rect(46,114,91,14,teal,3),ellipse(161,121,12,8,blue)]],
        ['input',6,[6,7,8,9,10],['ආදාන උපාංග','Input Devices','உள்ளீட்டுச் சாதனங்கள்'],()=>[rect(35,63,110,52,blue),...[74,85,96].map(y=>path(`M45 ${y} h90`)),path('M62 74 v22 m18 -22 v22 m18 -22 v22 m18 -22 v22'),rect(166,62,36,53,lilac,16),path('M168 82 h32 m-16 -20 v20 m0 -20 q0 -18 -22 -22')]],
        ['network',6,[9,10,11],['පරිගණක ජාලය','Computer Network','கணினி வலையமைப்பு'],()=>[path('M120 78 v24 M54 86 V70 H186 V86'),rect(98,52,44,22,teal),circle(108,63,2,ink),circle(117,63,2,ink),circle(126,63,2,ink),...[31,97,163].map(x=>[rect(x,88,46,29,blue),path(`M${x+23} 117 v9 m-11 1 h22`)]).flat()]],
        ['oil-lamp',7,[1,2,3,4,5,6],['තෙල් පහන','Oil Lamp','எண்ணெய் விளக்கு'],()=>[path('M66 103 H174 Q154 126 120 128 Q86 126 66 103Z',gold),path('M120 128 v13 m-24 0 h48'),path('M120 99 q-30 -18 -4 -47 q4 -6 7 -18 q29 34 17 52 q-6 12 -20 13Z',pink),path('M121 96 q-9 -9 4 -23 q14 16 -4 23Z',gold)]],
        ['paddy',7,[3,4,5,6,7,8,9,10,11],['වී වගාව','Paddy Cultivation','நெல் சாகுபடி'],()=>[path('M28 130 q65 -16 184 0 M34 143 q89 -11 172 0'),...[[61,107],[106,101],[151,105]].flatMap(([x,y])=>[path(`M${x} 127 q4 -50 21 -79 m-20 57 l-18 -16 m19 11 l12 -8`),ellipse(x+16,y-48,6,11,gold),ellipse(x+26,y-55,6,10,gold),ellipse(x+32,y-69,6,10,gold)])]],
    ];
    const pictures = entries.map(([id,category,grades,titles,draw])=>({id,category:categories[category],grades,titles,draw}));
    function illustrate(picture) {
        const svg = n('svg',{viewBox:'0 0 240 160',role:'img','aria-label':picture.titles[1]});
        const layer = n('g',{stroke:ink,'stroke-width':2.65,'stroke-linejoin':'round','stroke-linecap':'round'});
        layer.append(...picture.draw());
        svg.append(layer);
        return svg;
    }
    return {categories,pictures,illustrate};
})();
