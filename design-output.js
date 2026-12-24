'use strict';

window.nsDesignOutput = (() => {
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
    return {wheel,savePages};
})();
