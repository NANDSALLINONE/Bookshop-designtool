'use strict';

window.nsDesignOutput = (() => {
    const uploadedFontFiles = new Map();

    function fontFile(url) {
        if (!uploadedFontFiles.has(url)) {
            const request = fetch(url).then(response => {
                if (!response.ok) throw new Error('Font download failed.');
                return response.blob();
            }).catch(error => {
                uploadedFontFiles.delete(url);
                throw error;
            });
            uploadedFontFiles.set(url,request);
        }
        return uploadedFontFiles.get(url);
    }

    async function loadUploadedFont(font) {
        const file = await fontFile(font.url);
        return new FontFace(font.name,await file.arrayBuffer()).load();
    }

    function fontDataUrl(file) {
        return new Promise((resolve,reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
    }

    async function exportFontCSS(stage, uploadedFonts, failedFonts) {
        const usedFamilies = new Set();
        const walker = document.createTreeWalker(stage,NodeFilter.SHOW_TEXT);
        for (let text=walker.nextNode();text;text=walker.nextNode()) {
            if (!text.data.trim()) continue;
            const family = getComputedStyle(text.parentElement).fontFamily;
            const names = family.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^,"']+/g) || [];
            for (const name of names) usedFamilies.add(name.trim().replace(/^["']|["']$/g,'').replace(/\\(.)/g,'$1').toLowerCase());
        }
        const used = uploadedFonts.filter(font => usedFamilies.has(font.name.toLowerCase()));
        const localCSS = await htmlToImage.getFontEmbedCSS(stage);
        // Fonts registered through FontFace are invisible to html-to-image's stylesheet scan.
        const embedded = await Promise.all(used.map(async font => {
            try {
                if (failedFonts.has(font.name)) throw new Error('Font was unavailable when loaded.');
                const source = await fontDataUrl(await fontFile(font.url));
                return `@font-face { font-family: ${JSON.stringify(font.name)}; src: url("${source}"); }`;
            } catch {
                throw new Error(`The font “${font.name}” could not be loaded for this PDF.`);
            }
        }));
        return [localCSS,...embedded].join('\n');
    }

    function wheel(stage, artwork, change) {
        stage.addEventListener('wheel', event => {
            const page = artwork();
            if (!page || !stage.clientWidth || !event.deltaY ||
                event.target.closest('button,input,select,textarea,dialog')) return;
            event.preventDefault();
            const before = page.getBoundingClientRect();
            const x = (event.clientX - before.left) / before.width;
            const y = (event.clientY - before.top) / before.height;
            const factor = Math.exp(-Math.sign(event.deltaY) * Math.min(.23, Math.max(.07,
                Math.abs(event.deltaY) * (event.deltaMode ? .03 : .0017))));
            change(factor);
            const after = artwork()?.getBoundingClientRect();
            if (!after || !Number.isFinite(x) || !Number.isFinite(y)) return;
            stage.scrollLeft += after.left + x * after.width - event.clientX;
            stage.scrollTop += after.top + y * after.height - event.clientY;
        }, {passive:false});
    }

    async function savePages(pages, widthMm, heightMm, name, prepare) {
        const stage = document.createElement('div');
        stage.className = 'ns-pdf-pages';
        stage.setAttribute('aria-hidden','true');
        stage.append(...pages);
        document.body.append(stage);
        try {
            await document.fonts.ready;
            if (prepare) await prepare(stage);
            await Promise.all([...stage.querySelectorAll('img')].map(image => image.decode()));
            const fonts = await htmlToImage.getFontEmbedCSS(stage);
            const output = [];
            for (const page of pages) {
                const rect=page.getBoundingClientRect();
                const canvas=await htmlToImage.toCanvas(page,{
                    width:Math.round(rect.width),height:Math.round(rect.height),
                    pixelRatio:2,backgroundColor:'#ffffff',fontEmbedCSS:fonts,style:{boxShadow:'none'}
                });
                const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
                if(!jpeg)throw Error('A page could not be prepared for PDF.');
                output.push({w:canvas.width,h:canvas.height,data:new Uint8Array(await jpeg.arrayBuffer())});
            }
            download(makePdf(output,widthMm,heightMm),name);
        } finally {stage.remove();}
    }
    async function printArtwork(blobs, width, height) {
        if(document.body.classList.contains('ns-art-printing'))return;
        const stage=document.createElement('div');
        stage.id='ns-art-print-stage';
        stage.setAttribute('aria-hidden','true');
        const style=document.createElement('style');
        style.textContent='@page {size:'+width+'mm '+height+'mm;margin:0}';
        const urls=blobs.map(blob=>URL.createObjectURL(blob));
        const pages=urls.map(url=>{
            const image=new Image();image.alt='';image.src=url;
            image.style.width=width+'mm';image.style.height=height+'mm';
            return image;
        });
        stage.append(style,...pages);
        const cleanup=()=>{
            stage.remove();urls.forEach(URL.revokeObjectURL);
            document.body.classList.remove('ns-art-printing');
            window.removeEventListener('afterprint',cleanup);
        };
        document.body.append(stage);
        document.body.classList.add('ns-art-printing');
        try {
            await Promise.all(pages.map(image=>image.decode()));
            window.addEventListener('afterprint',cleanup,{once:true});
            if(width>=10&&height>=10&&window.nsPrinting) {
                if(await nsPrinting.printDesign(width,height))cleanup();
            } else window.print();
        } catch(error) {cleanup();throw error;}
    }

    function styleDesignTools() {
        const controls={
            cvprint:'print',cvpdf:'pdf',cvsave:'save',cvopen:'folder',cvfit:'canvas',cvadd:'add',cvremove:'clear',
            'cv-generate':'generate','cv-undo-generate':'undo',
            'edu-print':'print','edu-pdf':'pdf','edu-fit':'canvas','edu-import':'image','edu-import-bulk':'duplicate',
            'edu-ai':'ideas','edu-share':'add','edu-online':'folder','edu-add-all':'add','edu-clear':'clear'
        };
        for(const [id,icon] of Object.entries(controls)) {
            const action=document.getElementById(id);
            if(action?.tagName==='BUTTON')action.dataset.toolIcon=icon;
        }
        for(const action of document.querySelectorAll('#v-des .zoom-bar button,#v-shp .zoom-bar button')) {
            if(action.dataset.z==='fit')action.dataset.toolIcon='canvas';
            else if(action.textContent.trim()==='Save PDF')action.dataset.toolIcon='pdf';
        }
    }
    document.addEventListener('DOMContentLoaded',styleDesignTools);
    window.addEventListener('ns-workspace',styleDesignTools);
    return {wheel,savePages,printArtwork,loadUploadedFont,exportFontCSS};
})();
