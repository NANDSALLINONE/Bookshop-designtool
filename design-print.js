'use strict';

let designPrintPending = false;
let cleanupDesignPrint;

async function printDesignPages(kind, button) {
    if (designPrintPending) return;
    cleanupDesignPrint?.();
    designPrintPending = true;
    button.disabled = true;
    const stage = document.createElement('div');
    stage.id = 'ns-design-print';
    stage.setAttribute('aria-hidden','true');
    document.body.append(stage);

    function cleanup() {
        stage.remove();
        document.body.classList.remove('ns-design-printing');
        window.removeEventListener('afterprint',cleanup);
        if (cleanupDesignPrint===cleanup) cleanupDesignPrint = null;
    }
    cleanupDesignPrint = cleanup;
    try {
        const shapes = kind==='shapeRows';
        const result = shapes ? buildShapes(stage) : buildSheet(stage);
        if (!result?.count) {
            nsNotify(result ? 'Add text or choose an artwork-only template before printing.'
                : $(shapes?'sinfo':'info').textContent || 'Check the page settings before printing.');
            cleanup();
            return;
        }
        const {pw,ph} = result;
        const style = document.createElement('style');
        style.textContent = `@page {size:${pw}mm ${ph}mm; margin:0}`;
        stage.append(style);

        // Mount the dedicated pages before waiting for their fonts and artwork.
        let timer;
        try {
            await Promise.race([
                Promise.allSettled([document.fonts.ready,...[...stage.querySelectorAll('img')].map(image=>image.decode())]),
                new Promise(resolve=>{timer=setTimeout(resolve,6000);})
            ]);
        } finally {
            clearTimeout(timer);
        }
        const missingArtwork = [...stage.querySelectorAll('img')].some(image=>!image.naturalWidth);
        if (missingArtwork) {
            nsNotify('Some artwork could not load. Check your connection or replace the missing artwork, then print again.');
            cleanup();
            return;
        }
        fit(stage);
        window.addEventListener('afterprint',cleanup,{once:true});
        document.body.classList.add('ns-design-printing');
        if(await nsPrinting.printDesign(pw,ph)) cleanup();
    } catch(error) {
        cleanup();
        nsNotify(error.message||'The print view could not open. Try Save PDF from the editor.');
    } finally {
        button.disabled = false;
        designPrintPending = false;
    }
}
