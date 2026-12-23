'use strict';

const nsSuiteSubscriptions = (() => {
    const reminderDays = 7;
    const day = 86400000;
    const plans = {studio:'Studio',counter:'Counter',business:'Business'};
    const dateFormat = new Intl.DateTimeFormat('en-LK',{
        dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Colombo'
    });

    function node(tag,text) {
        const element=document.createElement(tag);
        if (text !== undefined) element.textContent=text;
        return element;
    }

    function button(text,action,type='button') {
        const element=node('button',text);
        element.type=type;
        if (action) element.onclick=action;
        return element;
    }

    function label(text,input) {
        const element=node('label',text);
        element.className='studio-field';
        element.append(input);
        return element;
    }

    function dialog(title) {
        const element=node('dialog');
        element.className='studio-dialog ns-subscription-dialog';
        const heading=node('h2',title);
        heading.id='ns-subscription-dialog-title';
        element.setAttribute('aria-labelledby',heading.id);
        element.append(heading);
        element.addEventListener('close',()=>element.remove(),{once:true});
        document.body.append(element);
        return element;
    }

    function canWork(profile) {
        return Boolean(profile?.active && !profile.access_hold &&
            (profile.role === 'admin' || !profile.access_until || Date.parse(profile.access_until) > Date.now()));
    }

    function openSignup() {
        const modal=dialog('Create your account');
        const form=node('form');
        const email=node('input');
        email.type='email';
        email.autocomplete='email';
        email.value=document.getElementById('em').value.trim();
        email.required=true;
        const password=node('input');
        password.type='password';
        password.autocomplete='new-password';
        password.minLength=8;
        password.maxLength=72;
        password.required=true;
        const feedback=node('p');
        feedback.setAttribute('role','status');
        const submit=button('Create account',null,'submit');
        form.append(label('Email address',email),label('Password (8 characters or more)',password),
            feedback,submit,button('Back to sign in',()=>modal.close()));
        modal.append(node('p','After signing up, verify your email. You can then choose a plan or request access from your administrator.'),form);
        form.onsubmit=async event=>{
            event.preventDefault();
            submit.disabled=true;
            feedback.textContent='Creating your account…';
            try {
                const emailAddress=email.value.trim();
                const {data,error}=await sb.auth.signUp({email:emailAddress,password:password.value,
                    options:{emailRedirectTo:new URL('./',location.href).href}});
                if (error) throw error;
                document.getElementById('em').value=emailAddress;
                password.value='';
                if (data?.session) {
                    modal.close();
                    await restoreSuiteSession();
                    return;
                }
                feedback.textContent='Check your inbox for the confirmation link. Then return to the app to sign in.';
            } catch(error) {
                feedback.textContent=error.message || 'Could not create the account. Try again.';
                submit.disabled=false;
            }
        };
        modal.showModal();
    }

    function attachHome(home,actions,user,profile) {
        if (profile.role === 'admin') return;
        const panel=node('section');
        panel.className='ns-subscription-panel';
        const heading=node('h2','Subscription');
        const summary=node('p');
        summary.setAttribute('role','status');
        const controls=node('div');
        const refresh=button('Refresh access',()=>location.reload());
        const cancel=button('Cancel subscription',async()=>{
            if (!window.confirm('Cancel your subscription? You can keep working until '+dateFormat.format(Date.parse(profile.access_until))+'.')) return;
            cancel.disabled=true;
            try {
                const {error}=await sb.rpc('suite_cancel_renewal');
                if (error) throw error;
                profile.subscription_cancelled_at=new Date().toISOString();
                render();
            } catch(error) {
                nsNotify(error.message || 'Could not cancel the subscription.');
            } finally { cancel.disabled=false; }
        });
        const renew=button('Choose or renew a plan',()=>{
            actions.querySelector('[data-suite-payment-trigger]').click();
        });
        controls.append(renew,cancel,refresh);
        panel.append(heading,summary,controls);
        home.querySelector('.suite-cards').before(panel);
        const notice=node('span');
        notice.className='ns-subscription-notice';
        notice.setAttribute('role','status');
        document.getElementById('nav').before(notice);
        const originallyAllowed=canWork(profile);
        let locked=false;
        let recheckInProgress=false;
        let accessChanged=false;
        function render() {
            const remaining=Date.parse(profile.access_until)-Date.now();
            const active=canWork(profile);
            const expired=Boolean(profile.access_until && remaining<=0);
            const cancelled=Boolean(profile.subscription_cancelled_at);
            const plan=plans[profile.subscription_plan];
            const end=profile.access_until ? dateFormat.format(Date.parse(profile.access_until)) : '';
            const near=active && end && remaining<=reminderDays*day;
            cancel.hidden=!active || !plan || cancelled || !end;
            renew.hidden=Boolean(profile.access_hold);
            refresh.hidden=active && !accessChanged;
            if (profile.access_hold) summary.textContent='Your access is suspended. Contact your administrator.';
            else if (expired) summary.textContent='Access expired on '+end+'. Choose a plan to reactivate the software.';
            else if (!active) summary.textContent='Your account is ready. Choose a plan or ask your administrator to grant access.';
            else if (end) summary.textContent=(plan||'Workspace access')+
                (cancelled?' · Cancelled. You can keep working until ':' · Access valid until ')+end+'.';
            else summary.textContent='Your administrator has enabled access without an expiry date.';
            notice.hidden=!near;
            if (near) {
                const days=Math.max(1,Math.ceil(remaining/day));
                notice.textContent='Access ends in '+days+' '+(days===1?'day':'days')+' · '+end;
            }
            if (originallyAllowed && !active && !locked) {
                locked=true;
                // Keep the editor's draft in memory while moving to the renewal screen.
                for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
                window.tab('home');
                home.querySelector('.suite-cards').hidden=true;
                home.querySelectorAll('.ns-home-actions > button:not([data-suite-payment-trigger])')
                    .forEach(control=>{control.hidden=true;});
                document.querySelectorAll('#nav [data-module]:not([data-module="home"])')
                    .forEach(control=>{control.hidden=true;});
            }
        }
        render();
        async function recheck() {
            if (recheckInProgress || document.hidden || locked) return;
            recheckInProgress=true;
            try {
                const {data,error}=await sb.from('profiles')
                    .select('active,access_hold,access_until,subscription_plan,subscription_cancelled_at')
                    .eq('id',user.id).maybeSingle();
                if (error || !data) return;
                // The available tools are loaded at startup. Reload after an administrator changes the plan.
                if ((!originallyAllowed && canWork(data)) ||
                    (canWork(data) && data.subscription_plan!==profile.subscription_plan)) {
                    accessChanged=true;
                    refresh.hidden=false;
                    refresh.textContent='Refresh to apply new access';
                    return;
                }
                Object.assign(profile,data);
                render();
            } catch {
                // Stay on the last known state during a temporary network failure.
            } finally { recheckInProgress=false; }
        }
        setInterval(render,15000);
        setInterval(recheck,60000);
        document.addEventListener('visibilitychange',()=>{
            if (!document.hidden) {
                render();
                recheck();
            }
        });
    }

    function openGrant(id,email) {
        const modal=dialog('Grant time-limited access');
        const form=node('form');
        const days=node('input');
        Object.assign(days,{type:'number',min:'1',max:'3660',value:'30',required:true});
        const plan=node('select');
        for (const [value,text] of [['','Keep current workspace permissions'],...Object.entries(plans)]) {
            const option=node('option',text);
            option.value=value;
            plan.append(option);
        }
        const feedback=node('p');
        feedback.setAttribute('role','status');
        const submit=button('Grant access',null,'submit');
        modal.append(node('p',email),node('p','Adds days to the current end date, or starts today if no term remains.'),form);
        form.append(label('Access period (days)',days),label('Plan',plan),feedback,
            submit,button('Close',()=>modal.close()));
        form.onsubmit=async event=>{
            event.preventDefault();
            if (submit.disabled) return;
            submit.disabled=true;
            feedback.textContent='Saving access…';
            try {
                const {data,error}=await sb.rpc('suite_grant_access',{target:id,days:Number(days.value),plan:plan.value||null});
                if (error) throw error;
                modal.close();
                document.getElementById('umsg').textContent='Access granted until '+dateFormat.format(Date.parse(data))+'.';
                await loadUsers();
            } catch(error) {
                if (modal.open) feedback.textContent=error.message||'Could not grant access.';
                else nsNotify(error.message||'Could not refresh the user list.');
                submit.disabled=false;
            }
        };
        modal.showModal();
    }

    document.addEventListener('DOMContentLoaded',()=>{
        document.getElementById('suite-signup').onclick=openSignup;
    });

    return {canWork,attachHome,openGrant};
})();
