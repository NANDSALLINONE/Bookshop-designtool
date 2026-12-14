'use strict';

window.nsAccountBackup = (() => {
    const {element,action,missing}=window.nsPosTools;

    async function exportAccount(account,posMode) {
        const sources=[
            ['personal_projects','owner','id'], ['designs','owner','id'],
            ['business_logos','user_id','user_id']
        ];
        if(posMode!=='none') sources.push(
            ['pos_settings','owner','owner'], ['pos_items','owner','id'], ['pos_sales','owner','id']
        );
        if(posMode==='stock') sources.push(
            ['pos_movements','owner','id'], ['pos_suppliers','owner','id',true],
            ['pos_grns','owner','id',true]
        );
        const tables={};
        const unavailable=[];
        for(const [name,owner,key,optional] of sources) {
            const rows=[];
            for(let offset=0;;offset+=500) {
                const response=await sb.from(name).select('*').eq(owner,account).order(key)
                    .range(offset,offset+499);
                if(optional&&missing(response.error)){unavailable.push(name);break;}
                if(response.error)throw Error(name+': '+response.error.message);
                rows.push(...response.data);
                if(response.data.length<500)break;
            }
            if(!unavailable.includes(name)) tables[name]=rows;
        }
        if(me?.id!==account)throw Error('The active account changed during the export.');
        return {format:'ns-business-suite-account-backup',version:1,
            exportedAt:new Date().toISOString(),account,posMode,tables,unavailable};
    }

    async function open(posMode) {
        const account=me?.id;
        if(!account)return;
        const desktop=window.nsDesktop;
        const dialog=element('dialog',undefined,'pos-dialog ns-pos-dialog ns-backup-dialog');
        const status=element('p');status.setAttribute('role','status');
        const folder=element('p',desktop?'Reading backup folder…':'Your browser will download the backup file.');
        dialog.setAttribute('aria-label','Local backup');
        let busy=false;
        const close=action('Close',()=>dialog.close());
        const save=action('Create backup',async()=>{
            if(busy)return;
            busy=true;
            save.disabled=close.disabled=true;
            if(change)change.disabled=true;
            status.textContent='Reading your account records…';
            try {
                const data=await exportAccount(account,posMode);
                const json=JSON.stringify(data,null,2);
                if(desktop)status.textContent='Backup saved to '+await desktop.writeBackup(json);
                else {
                    download(new Blob([json],{type:'application/json'}),'NS-Backup-'+stamp()+'.json');
                    status.textContent='Backup downloaded.';
                }
                if(data.unavailable.length)status.textContent+=' Supplier and GRN tables are unavailable in this account.';
            } catch(error) {
                status.textContent='Backup failed: '+error.message;
            } finally {
                busy=save.disabled=close.disabled=false;
                if(change)change.disabled=false;
            }
        },'p');
        const buttons=element('div',undefined,'pos-action-group');
        const change=desktop?action('Choose backup folder',async()=>{
            try {
                const chosen=await desktop.chooseBackupFolder();
                if(chosen)folder.textContent=chosen;
            } catch(error) {
                status.textContent=error.message;
            }
        }):null;
        if(change)buttons.append(change);
        buttons.append(save,close);
        dialog.append(element('h2','Local backup'),
            element('p','Export this account’s saved projects and available business records to a JSON file. The export contains private business data.'),
            element('strong','Backup folder'),folder,buttons,status);
        dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        document.body.append(dialog);
        dialog.showModal();
        if(desktop) {
            try {folder.textContent=await desktop.backupFolder();}
            catch(error) {folder.textContent=error.message;}
        }
    }
    return {open};
})();
