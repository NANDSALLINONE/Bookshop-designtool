'use strict';

window.nsAccountBackup = (() => {
    const {element,action,missing}=window.nsPosTools;
    const format='ns-business-suite-account-backup';
    const limit=64*1024*1024;
    const schedules=[1,24,168];
    const defaults={enabled:false,hours:24,lastSuccess:0,lastError:''};
    const sections={
        personal_projects:'Saved projects',designs:'Design templates',business_logos:'Business logo',
        pos_settings:'POS settings',pos_items:'Products and services',pos_sales:'Sales history',pos_cash_drawer_entries:'Cash drawer entries',
        pos_movements:'Stock movements',pos_suppliers:'Suppliers',pos_grns:'Goods Received Notes'
    };
    const storageKey=account=>'ns.backup.settings.'+account;
    let running=null;
    let ticker;
    let nextRetry=0;

    function readSettings(account) {
        try {
            const saved=JSON.parse(localStorage.getItem(storageKey(account)))||{};
            return {enabled:saved.enabled===true,hours:schedules.includes(saved.hours)?saved.hours:24,
                lastSuccess:Number.isFinite(saved.lastSuccess)?saved.lastSuccess:0,
                lastError:typeof saved.lastError==='string'?saved.lastError:''};
        } catch {
            return {...defaults};
        }
    }
    function saveSettings(account,settings) {
        localStorage.setItem(storageKey(account),JSON.stringify(settings));
        window.dispatchEvent(new Event('ns-backup-settings-changed'));
    }

    async function exportAccount(account,posMode) {
        const sources=[
            ['personal_projects','owner','id'], ['designs','owner','id'],
            ['business_logos','user_id','user_id']
        ];
        if(posMode!=='none') sources.push(
            ['pos_settings','owner','owner'], ['pos_items','owner','id'], ['pos_sales','owner','id'],
            ['pos_cash_drawer_entries','owner','id',true]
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
        return {format,version:1,exportedAt:new Date().toISOString(),account,posMode,tables,unavailable};
    }

    async function createBackup(account,posMode) {
        if(running)throw Error('A backup is already running.');
        running=(async()=>{
            const data=await exportAccount(account,posMode);
            const json=JSON.stringify(data,null,2);
            if(window.nsDesktop) {
                const path=await window.nsDesktop.writeBackup(json);
                return {message:'Backup saved to '+path,unavailable:data.unavailable};
            }
            download(new Blob([json],{type:'application/json'}),'NS-Backup-'+stamp()+'.json');
            return {message:'Backup downloaded.',unavailable:data.unavailable};
        })();
        try {return await running;}
        finally {running=null;}
    }
    async function autoBackup(account,posMode) {
        if(me?.id!==account||running||Date.now()<nextRetry)return;
        const settings=readSettings(account);
        if(!settings.enabled||Date.now()-settings.lastSuccess<settings.hours*3600000)return;
        try {
            const result=await createBackup(account,posMode);
            saveSettings(account,{...readSettings(account),lastSuccess:Date.now(),
                lastError:result.unavailable.length?'Backup saved. Some optional account tables were unavailable.':''});
        } catch(error) {
            nextRetry=Date.now()+5*60*1000;
            try {saveSettings(account,{...readSettings(account),lastError:error.message});}
            catch { /* Local settings failure does not interrupt the workspace. */ }
        }
    }
    function start(account,posMode) {
        if(!window.nsDesktop||ticker)return;
        const tick=()=>{
            if(navigator.locks) {
                navigator.locks.request('ns-account-backup-'+account,{ifAvailable:true},
                    lock=>lock&&autoBackup(account,posMode)).catch(()=>{});
            } else {
                autoBackup(account,posMode);
            }
        };
        ticker=setInterval(tick,60000);
        window.addEventListener('focus',tick);
        window.addEventListener('ns-backup-schedule-now',tick);
        tick();
    }

    async function readArchive(file,account) {
        if(!file||file.size>limit)throw Error('Select a backup JSON file no larger than 64 MB.');
        let backup;
        try {backup=JSON.parse(await file.text());}
        catch {throw Error('This file is not a valid backup JSON file.');}
        if(backup?.format!==format||backup.version!==1||!backup.tables||Array.isArray(backup.tables)||
            typeof backup.tables!=='object')throw Error('This is not a supported Business Suite backup.');
        if(backup.account!==account)throw Error('This backup belongs to another account.');
        for(const [name,rows] of Object.entries(backup.tables)) {
            if(!Object.hasOwn(sections,name)||!Array.isArray(rows))throw Error('Unsupported backup section: '+name);
            const owner=name==='business_logos'?'user_id':'owner';
            if(rows.some(row=>!row||row[owner]!==account))throw Error('The file contains a record from another account.');
        }
        return backup;
    }

    async function open(posMode) {
        const account=me?.id;
        if(!account)return;
        const desktop=window.nsDesktop;
        const dialog=element('dialog',undefined,'pos-dialog ns-pos-dialog ns-backup-dialog');
        const status=element('p');status.setAttribute('role','status');
        const folder=element('p',desktop?'Reading backup folder…':'Your browser will download the backup file.');
        const buttons=element('div',undefined,'pos-action-group');
        const auto=element('fieldset',undefined,'pos-dialog-fields');
        const enable=element('input');enable.type='checkbox';
        const frequency=window.nsPosTools.select([['Every hour','1'],['Daily','24'],['Weekly','168']]);
        frequency.setAttribute('aria-label','Frequency');
        const timing=element('small');
        const file=element('input');file.type='file';file.accept='.json,application/json';
        const preview=element('div');
        preview.setAttribute('role','status');
        dialog.setAttribute('aria-label','Local backup');
        let busy=false;
        let archive=null;
        let readTicket=0;
        const close=action('Close',()=>dialog.close());
        const change=desktop?action('Choose backup folder',async()=>{
            try {
                const chosen=await desktop.chooseBackupFolder();
                if(chosen)folder.textContent=chosen;
            } catch(error) {status.textContent=error.message;}
        }):null;

        function showTiming() {
            const settings=readSettings(account);
            timing.textContent=(settings.lastSuccess?'Last automatic backup: '+new Date(settings.lastSuccess).toLocaleString()+'. ':'No automatic backup has completed. ')+
                (settings.lastError?'Last result: '+settings.lastError:'');
        }
        const applySchedule=action('Save backup settings',()=>{
            saveSettings(account,{...readSettings(account),enabled:enable.checked,hours:Number(frequency.value)});
            nextRetry=0;
            status.textContent=enable.checked
                ? 'Automatic backup enabled while the launcher is open and signed in.'
                : 'Automatic backup disabled.';
            window.dispatchEvent(new Event('ns-backup-schedule-now'));
        });
        if(desktop) {
            const settings=readSettings(account);
            enable.checked=settings.enabled;
            frequency.value=String(settings.hours);
            auto.append(element('legend','Automatic backup'),window.nsPosTools.field('Enable automatic backup',enable),
                window.nsPosTools.field('Frequency',frequency),applySchedule,timing);
            showTiming();
        } else {
            auto.append(element('legend','Automatic backup'),element('p','Available in the Windows launcher while you are signed in.'));
        }

        function lock(on) {
            busy=on;
            for(const control of [close,save,change,file,enable,frequency,applySchedule]) {
                if(control)control.disabled=on;
            }
            restore.disabled=on||!archive;
        }
        const save=action('Create backup',async()=>{
            if(busy)return;
            lock(true);
            status.textContent='Reading your account records…';
            try {
                const result=await createBackup(account,posMode);
                status.textContent=result.message+(result.unavailable.length?' Some optional account tables were unavailable.':'');
            } catch(error) {status.textContent='Backup failed: '+error.message;}
            finally {lock(false);}
        },'p');
        const restore=action('Restore missing records',async()=>{
            if(busy||!archive)return;
            lock(true);
            try {
                if(!(await nsConfirm('Restore missing records from this backup into your current account? Existing records and stock quantities are kept.')))return;
                status.textContent='Restoring missing records…';
                const {data,error}=await sb.rpc('ns_restore_account_backup',{p_backup:archive});
                if(missing(error))throw Error('Backup restore needs the V8.1.2 database update.');
                if(error)throw Error(error.message);
                if(!data||typeof data!=='object'||Array.isArray(data))throw Error('The server did not return a restore result.');
                const added=Object.entries(archive.tables).map(([name,rows])=>{
                    const count=Number(data[name]||0);
                    return [sections[name],count,Math.max(0,rows.length-count)];
                });
                preview.replaceChildren(window.nsPosTools.table(['Section','Added','Skipped'],added));
                const total=added.reduce((count,row)=>count+row[1],0);
                status.textContent=total+' record(s) restored. Skipped rows were already present, lacked a linked record, or were outside the account’s restore permissions.';
                if(total)window.dispatchEvent(new Event('ns-account-backup-restored'));
            } catch(error) {status.textContent='Restore failed: '+error.message;}
            finally {lock(false);}
        },'p');
        restore.disabled=true;
        file.onchange=async()=>{
            const ticket=++readTicket;
            archive=null;
            restore.disabled=true;
            preview.replaceChildren();
            status.textContent='';
            if(!file.files[0])return;
            try {
                const saved=await readArchive(file.files[0],account);
                if(ticket!==readTicket||!dialog.isConnected)return;
                archive=saved;
                const date=new Date(saved.exportedAt);
                preview.append(element('p',Number.isNaN(+date)?'Backup contents':'Backup from '+date.toLocaleString()),
                    window.nsPosTools.table(['Section','Records in file'],Object.entries(saved.tables).map(([key,rows])=>[sections[key],rows.length])));
                restore.disabled=false;
            } catch(error) {
                if(ticket===readTicket)status.textContent=error.message;
            }
        };

        if(change)buttons.append(change);
        buttons.append(save,close);
        const restoreSection=element('fieldset',undefined,'pos-dialog-fields');
        restoreSection.append(element('legend','Restore backup'),
            element('p','Choose a JSON backup for this account. Restore adds missing records and keeps current data. Sales and GRNs are restored as history without replaying stock movements.'),
            window.nsPosTools.field('Backup file',file),preview,restore);
        dialog.append(element('h2','Backup settings'),
            element('p','Back up your saved projects and business records to a private local folder.'),
            element('strong','Backup folder'),folder,buttons,auto,restoreSection,status);
        dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
        window.addEventListener('ns-backup-settings-changed',showTiming);
        dialog.addEventListener('close',()=>{
            window.removeEventListener('ns-backup-settings-changed',showTiming);
            dialog.remove();
        },{once:true});
        document.body.append(dialog);
        dialog.showModal();
        if(desktop) {
            try {folder.textContent=await desktop.backupFolder();}
            catch(error) {folder.textContent=error.message;}
        }
    }
    return {open,start};
})();
