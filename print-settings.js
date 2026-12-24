'use strict';

window.nsPrinting=(()=>{
    const defaults={invoice:'',design:'',checkout:'dialog'};
    const storageKey=()=> 'ns-printers-v1:'+me.id;
    const native=()=>window.nsDesktop?.printers&&window.nsDesktop?.printDocument&&window.nsDesktop?.printDesign
        ?window.nsDesktop:null;

    function preferences() {
        try {return {...defaults,...JSON.parse(localStorage.getItem(storageKey())||'{}')};}
        catch {return {...defaults};}
    }

    async function printDesign(width,height) {
        const printer=preferences().design;
        if(!native()||!printer) {
            window.print();
            return;
        }
        await native().printDesign(printer,{width,height});
        return true;
    }

    async function printDesignDocument(html,paper) {
        const printer=preferences().design;
        if(!native()||!printer) return false;
        await native().printDocument(html,{printer,paper});
        return true;
    }

    function render(host) {
        const {element,action,field,select}=nsPosTools;
        const settings=preferences();
        const desktop=native();
        const mode=select([['Open print dialog','dialog'],['Preview receipt first','preview'],
            ...(desktop?[['Print directly to the bill printer','direct']]:[])]);
        mode.value=settings.checkout==='direct'&&!desktop?'dialog':settings.checkout;
        const bill=select([['Windows default','']]);
        const design=select([['Ask in the print dialog','']]);
        const status=element('p');
        status.setAttribute('role','status');
        const save=action('Save print preferences',()=>{
            localStorage.setItem(storageKey(),JSON.stringify({checkout:mode.value,
                invoice:desktop?bill.value:settings.invoice,design:desktop?design.value:settings.design}));
            status.textContent='Print preferences saved on this device.';
        });
        host.append(element('p','These preferences are saved on this device.'),field('After completing a sale',mode));
        if(desktop) {
            host.append(field('Bill printer',bill),field('Design printer',design));
            save.disabled=true;
            desktop.printers().then(printers=>{
                for(const [control,selected] of [[bill,settings.invoice],[design,settings.design]]) {
                    for(const printer of printers) {
                        const option=element('option',printer.displayName||printer.name);
                        option.value=printer.name;control.append(option);
                    }
                    if(selected&&!printers.some(printer=>printer.name===selected)) {
                        const unavailable=element('option',selected+' (unavailable)');
                        unavailable.value=selected;control.append(unavailable);
                    }
                    control.value=selected;
                }
                status.textContent='';
                save.disabled=false;
            }).catch(error=>{status.textContent=error.message;});
        } else {
            host.append(element('p','Install the Windows printing update to choose separate printers and print bills directly.'));
        }
        host.append(save,status);
    }

    function open() {
        const dialog=nsPosTools.element('dialog',undefined,'pos-dialog ns-pos-dialog');
        dialog.setAttribute('aria-label','Printer settings');
        dialog.append(nsPosTools.element('h2','Printer settings'));
        render(dialog);
        dialog.append(nsPosTools.action('Close',()=>dialog.close()));
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        document.body.append(dialog);
        dialog.showModal();
    }

    return {native,preferences,open,printDesign,printDesignDocument};
})();
