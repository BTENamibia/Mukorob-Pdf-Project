import {remember,forget,trusted,unlock} from './offline.js';
import {fetchPrivateCloudPdf} from './cloud-download.mjs';
/* Mukorob PDF — central Supabase identity bridge.
   IndexedDB remains the offline cache; Supabase Auth is the cross-device identity. */
(() => {
  const A = window.MukorobApp;
  if (!A) return;

  const SUPABASE_URL = 'https://bitxwbayqnwyblkwqspy.supabase.co';
  const SUPABASE_KEY = 'sb_publishable__qvhAyJ8t33Cwv9XbWh7ZQ_MD1yoPLf';
  let client = null;
  async function initSupabase() {
    if (window.supabase?.createClient) { client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY); return client; }
    const mod = await import('https://esm.sh/@supabase/supabase-js@2');
    client = mod.createClient(SUPABASE_URL, SUPABASE_KEY);
    return client;
  }
  const CENTRAL_EMAIL_DOMAIN = 'users.mukorob.app';

  const centralEmail = (id) => String(id || '').trim().toLowerCase() + '@' + CENTRAL_EMAIL_DOMAIN;

  async function profileFor(userId) {
    const { data: profile, error } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (error) throw error;
    const { data: memberships, error: mErr } = await client
      .from('organization_members')
      .select('organization_id,permissions,active,organizations:organization_id(id,name,sector,status,trial_start,trial_end)')
      .eq('user_id', userId).eq('active', true);
    if (mErr) throw mErr;
    return { profile, memberships: memberships || [] };
  }

  function applyCentralIdentity(authUser, profile, memberships, wait=false) {
    if (!profile || !profile.active) throw new Error('Mukorob account is not active.');
    // Free Testing Mode respects explicit company status without a time limit.
    const membership=memberships.find(m=>m.organizations?.status==='active')||null;
    const permissions = membership?.permissions || {};
    const local = {
      id: profile.user_id,
      fullName: profile.full_name,
      role: profile.role,
      permissions,
      disabled: !profile.active,
      authProvider: 'supabase',
      authUserId: authUser.id,
      organizationId: membership?.organization_id || null,
      organizationName: membership?.organizations?.name || '',
      organizationSector: membership?.organizations?.sector || ''
    };
    if(wait)return local;
    return showAccount(local);
  }
  function showAccount(local){
    A.state.auth.user = local;
    localStorage.setItem('mk-central-linked:'+A.normalizeId(local.id),'1');
    if(local.role==='superadmin')localStorage.setItem('mukorob-central-superadmin-bootstrap-v2','activated');
    localStorage.removeItem('mukorob-pdf-session-v1');
    A.state.auth.session = local.authUserId;
    localStorage.setItem('mukorob-central-user', JSON.stringify({id: local.id, organizationId: local.organizationId}));
    document.querySelector('#authModal').hidden = true;
    A.updateZoomControls();
    window.dispatchEvent(new CustomEvent('mukorob:auth-changed', {detail:{user:local}}));
    return local;
  }


  async function centralLogin(id, password) {
    const normalized = A.normalizeId(id);

    if(!normalized||!password)throw Error('Enter your user ID and password.');
    if(!navigator.onLine||!client){
      if(trusted(normalized))return unlock(normalized,password);
      if(localStorage.getItem('mk-central-linked:'+normalized)||!await A.getUser(normalized))return unlock(normalized,password);
    }
    // v0.7.4 safety fix:
    // Do NOT call auth.signUp() as an automatic fallback from the login screen.
    // That path can trigger Supabase email/rate limits and, with hosted email
    // confirmation enabled, it cannot create a usable internal session anyway.
    // Existing Bradz/Mukorob local accounts must remain usable while the central
    // identity migration is being completed.
    let { data, error } = !navigator.onLine||!client?{error:Error("Offline")} : await client.auth.signInWithPassword({
      email: centralEmail(normalized),
      password
    });

    // The pre-Supabase local Super Admin needs a one-time bridge into
    // Supabase Auth before server-side administration can be used. The
    // activation token is never stored in the application bundle.
    if (error) {
      const localForBootstrap = await A.getUser(normalized);
      const bootstrapAttemptKey = 'mukorob-central-superadmin-bootstrap-v2';
      if (client&&navigator.onLine&&localForBootstrap?.role === 'superadmin' && !localForBootstrap.disabled && await A.hashPassword(password,localForBootstrap.passwordSalt)===localForBootstrap.passwordHash && !localStorage.getItem(bootstrapAttemptKey)) {
        const bootstrapToken = window.prompt('Mukorob Central Admin activation code (one time):');
        if (bootstrapToken) {
          try {
            const res = await fetch(SUPABASE_URL + '/functions/v1/mukorob-admin', {
              method:'POST',
              headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY},
              body:JSON.stringify({action:'bootstrap_superadmin',bootstrapToken,userId:normalized,fullName:localForBootstrap.fullName||'Super Admin',password})
            });
            const payload=await res.json().catch(()=>({}));
            if (!res.ok) throw new Error(payload.error || 'Central Super Admin activation failed.');
            localStorage.setItem(bootstrapAttemptKey, 'activated');
            const signedIn = await client.auth.signInWithPassword({email:centralEmail(normalized),password});
            data = signedIn.data;
            error = signedIn.error;
            if (error) throw error;
          } catch (bootstrapError) {
            console.warn('[Mukorob central Super Admin bootstrap]', bootstrapError);
            throw bootstrapError;
          }
        }
      }
    }

    if (!error && data?.user) {
      const bundle = await profileFor(data.user.id);
      if (!bundle.profile?.active)forget(normalized);
      if (!bundle.profile) throw new Error('Central account has not been provisioned by Mukorob Administration.');
      const account=applyCentralIdentity(data.user, bundle.profile, bundle.memberships,true);
      const before=A.state.auth.user;
      try{await remember(account,password,A.$('#trustOffline').checked);}
      catch{A.toast('Device storage unavailable. Offline access was not saved.');}
      if(A.state.auth.user!==before)throw Error("Session changed. Please sign in again.");
      showAccount(account);
      await A.writeAudit('central-login', {userId: normalized});
      return true;
    }

    // Safe local-first fallback for accounts that have not yet been provisioned
    // in Supabase Auth. This deliberately avoids signUp(), so a login attempt
    // cannot consume the Auth email rate limit.
    if(error?.code==='invalid_credentials')forget(normalized);
    if(error?.name==='AuthRetryableFetchError'&&trusted(normalized))return unlock(normalized,password);
    const local = await A.getUser(normalized);
    if(localStorage.getItem('mk-central-linked:'+normalized))throw Error('This account is centrally registered. Sign in with your central credentials; local password fallback is disabled on this device.');
    if(local?.role==='superadmin' && localStorage.getItem('mukorob-central-superadmin-bootstrap-v2')) throw new Error('Central sign-in failed. Check your connection and credentials, then retry. No activation code is required.');
    if (local && !local.disabled) {
      const localHash = await A.hashPassword(password, local.passwordSalt);
      if (localHash === local.passwordHash) {
        A.state.auth.user = {...local, authProvider:'local'};
        A.state.auth.session = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random();
        localStorage.setItem('mukorob-pdf-session-v1', JSON.stringify({
          id: local.id,
          token: A.state.auth.session,
          createdAt: Date.now()
        }));
        local.lastLoginAt = Date.now();
        await A.db.put('users', local);
        await A.writeAudit('login-local-fallback', {
          userId: normalized,
          centralAuthStatus: error?.message || 'central-account-not-provisioned'
        });
        A.updateZoomControls();
        window.dispatchEvent(new CustomEvent('mukorob:auth-changed', {detail:{user:A.state.auth.user}}));
        A.toast('Local-only account: activate central sign-in on your original device to use the same account everywhere.');
        return true;
      }
    }

    // Preserve the real central error only after the local credential check has
    // failed. No account creation or email is attempted here.
    throw error || new Error('Invalid user ID or password.');
  }

  async function centralLogout() {
    await window.MukorobAutosave?.flush();
    if(A.state.pdfDoc)await A.closeDocument();
    localStorage.removeItem('mukorob-pdf-session-v1');
    await client.auth.signOut();
    localStorage.removeItem('mukorob-central-user');
    A.state.auth.user = null;
    A.state.auth.session = null;
    A.updateZoomControls();
    window.dispatchEvent(new CustomEvent('mukorob:auth-changed', {detail:{user:null}}));
  }

  async function restoreCentral() {
    const {data} = await client.auth.getSession();
    if (!data.session?.user) return false;
    try {
      const bundle = await profileFor(data.session.user.id);
      if(A.state.auth.user?.authProvider==='offline'||A.$('#btnLogin').disabled)return false;
      if(!bundle.profile?.active||(!bundle.memberships.some(m=>m.organizations?.status==='active'&&m.permissions?.open)&&bundle.profile?.role!=='superadmin')){
        if(bundle.profile?.user_id)forget(bundle.profile.user_id);
      }
      applyCentralIdentity(data.session.user, bundle.profile, bundle.memberships);
      await A.renderRecentList();
      await A.consumePendingLaunchFiles();
      return true;
    } catch (e) {
      console.warn('[Mukorob central auth]', e);
      return false;
    }
  }

  async function centralRequest(body) {
    if (!client) throw new Error('Mukorob Central Administration is still loading. Please try again.');
    const actor=A.state.auth.user;
    if(actor?.authProvider!=='supabase'||!actor.authUserId||actor.role!=='superadmin')throw Error('Central Super Admin required.');
    let {data:sessionData} = await client.auth.getSession();
    // Recover an expired/missing access token before reporting a false admin-session error.
    if (!sessionData.session) {
      const refreshed = await client.auth.refreshSession();
      sessionData = refreshed.data;
      if (refreshed.error) throw new Error('Your Super Admin central session could not be restored. Sign out and sign in again.');
    }
    if (!sessionData?.session) throw new Error('Central Super Admin is not initialized on this device. Sign in again to complete the one-time central setup.');
    if(sessionData.session.user?.id!==actor.authUserId||actor!==A.state.auth.user)throw Error('Account changed. Reopen Admin settings.');
    const res = await fetch(SUPABASE_URL + '/functions/v1/mukorob-admin', {
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+sessionData.session.access_token,'apikey':SUPABASE_KEY},
      body:JSON.stringify(body)
    });
    const payload=await res.json().catch(()=>({}));
    if(actor!==A.state.auth.user)throw Error('Account changed. Sign in again to check the result.');
    if(!res.ok||!payload.ok) throw new Error(payload.error || 'Mukorob central administration request failed.');
    return payload;
  }

  const make=(parent,tag,text='')=>{
    const el=document.createElement(tag);
    el.textContent=text;parent.append(el);return el;
  };
  function action(parent,label,run){
    const button=make(parent,'button',label);
    button.type='button';button.className='text-btn';
    button.onclick=()=>Promise.resolve().then(run).catch(err=>A.toast(err.message));
    return button;
  }
  function editor(title){
    const actor=A.state.auth.user;
    if(actor?.role!=='superadmin'||actor.authProvider!=='supabase')throw Error('Reconnect as Central Super Admin.');
    const d=make(document.body,'dialog');
    d.className='mk-signing-dialog mk-workspace-admin';
    d.setAttribute('aria-label',title);
    make(d,'h3',title);
    const form=make(d,'form');
    const field=(caption,value,type='text',options=null)=>{
      const label=make(form,'label',caption);label.className='mk-input';
      const input=make(label,options?'select':'input');
      if(options)for(const [id,name] of options)make(input,'option',name).value=id;
      else{input.type=type;input.maxLength=100;input.autocomplete=type==='password'?'new-password':'off';}
      input.value=value??'';return input;
    };
    const changed=()=>{if(A.state.auth.user!==actor)d.close();};
    window.addEventListener('mukorob:auth-changed',changed);
    d.onclose=()=>{window.removeEventListener('mukorob:auth-changed',changed);form.reset();d.remove();};
    const submit=(label,request)=>{
      const status=make(form,'p');status.setAttribute('role','status');
      const save=make(form,'button',label);save.className='mk-commit';
      const cancel=action(form,'Cancel',()=>d.close());
      form.onsubmit=async e=>{
        e.preventDefault();
        if(save.disabled||actor!==A.state.auth.user)return;
        try{
          const body=request();
          if(!body)return;
          save.disabled=cancel.disabled=true;status.textContent='Saving…';
          await centralRequest(body);
          if(actor!==A.state.auth.user)return;
          d.close();A.toast('Saved. Account and PDF permission changes apply on the next sign-in.');
          await Promise.all([refreshCompanies(),refreshCentralUsers()]);
        }catch(error){status.textContent=error.message||'Refresh the directory and try again.';}
        finally{save.disabled=cancel.disabled=false;}
      };
      d.showModal();
    };
    return {form,field,submit};
  }
  function editProfile(u){
    const {form,field,submit}=editor('Manage user · '+u.user_id);
    const name=field('Full name',u.full_name);name.required=true;
    const roles=[['staff','Staff'],['org_admin','Company Administrator']];
    if(u.role==='admin')roles.push(['admin','Administrator']);
    const role=field('Account role',u.role,'',roles);
    const status=field('Account status',String(u.active),'',[['true','Active'],['false','Disabled']]);
    make(form,'p','Disabling blocks future app sign-ins. Files and existing company assignments are preserved. Each company has separate PDF permissions.');
    submit('Save user',()=>{
      if(!name.value.trim())throw Error('Enter a name.');
      if((role.value!==u.role||status.value!==String(u.active))&&!confirm('Change role or sign-in status for '+u.user_id+'?'))return;
      return {action:'update_user',profileId:u.id,updatedAt:u.updated_at,fullName:name.value.trim(),active:status.value==='true',role:role.value};
    });
  }
  function resetCentralPassword(u){
    const {form,field,submit}=editor('Reset password · '+u.user_id);
    const first=field('New password','','password'),repeat=field('Repeat password','','password');
    for(const item of [first,repeat]){item.minLength=12;item.maxLength=72;item.required=true;}
    make(form,'p','Use 12 to 72 characters. Give the new password privately to the verified account holder.');
    submit('Reset password',()=>{
      if(first.value!==repeat.value)throw Error('Passwords do not match.');
      if(!confirm('Replace the password for '+u.user_id+'?'))return;
      return {action:'reset_user_password',profileId:u.id,updatedAt:u.updated_at,password:first.value};
    });
  }
  function editCompany(org){
    const {field,form,submit}=editor('Manage company');
    const name=field('Company name',org.name);name.required=true;name.maxLength=120;name.minLength=2;
    const sector=field('Sector',org.sector||'General');
    const states=[['active','Active'],['suspended','Suspended']];
    if(org.status==='expired')states.push(['expired','Expired']);
    const status=field('Company status',org.status,'',states);
    make(form,'p','Changing company status affects the whole workspace. Records and user assignments stay in place.');
    submit('Save company',()=>{
      if(org.status!==status.value&&!confirm('Change the status of '+org.name+' to '+status.selectedOptions[0].text+'?'))return;
      return {action:'update_company',organizationId:org.id,previousName:org.name,previousSector:org.sector,
        previousStatus:org.status,name:name.value.trim(),sector:sector.value.trim(),status:status.value};
    });
  }
  async function membershipsFor(u,entries){
    const actor=A.state.auth.user;
    const companies=await availableCompanies();
    if(actor!==A.state.auth.user||document.querySelector('#adminModal').hidden)return;
    if(!companies.length)throw Error('Register a company first.');
    const {form,field,submit}=editor('Company access · '+u.user_id);
    const company=field('Company',companies[0].id,'',companies.map(c=>[c.id,c.name]));
    const state=make(form,'p');
    const membership=()=>entries.find(m=>m.organization_id===company.value);
    company.onchange=()=>{
      const m=membership();
      state.textContent=m?.active?'Active. Remove access to this company and retain its records.':
        m?'Inactive. Restore access with the previous permissions.':'New membership. Assign PDF and workspace permissions after adding this user.';
      const b=form.querySelector('.mk-commit');
      b.textContent=m?.active?'Remove access':m?'Restore access':'Add to company';
      b.disabled=!m?.active&&companies.find(c=>c.id===company.value)?.status!=='active';
    };
    submit('Update membership',()=>{
      const m=membership(),label=form.querySelector('.mk-commit').textContent;
      if(!confirm(label+' for '+u.user_id+' at '+company.selectedOptions[0].text+'?'))return;
      return {action:'set_membership',organizationId:company.value,profileId:u.id,updatedAt:u.updated_at,memberId:m?.id||null,active:!m?.active};
    });
    company.onchange();
  }
  async function availableCompanies(){
    const actor=A.state.auth.user;
    if(!client||actor?.authProvider!=='supabase'||actor.role!=='superadmin')throw Error('Central Super Admin required.');
    const {data,error}=await client.auth.getUser();
    if(error||data.user?.id!==actor.authUserId||actor!==A.state.auth.user)throw Error('Reconnect your central account.');
    const companies=[];
    for(let start=0;actor===A.state.auth.user;start+=100){
      const page=await client.from('organizations').select('id,name,sector,status').order('name').order('id').range(start,start+99);
      if(page.error||!page.data)throw Error('Could not retrieve companies. Select Refresh companies to retry.');
      companies.push(...page.data);
      if(page.data.length<100)break;
    }
    return companies;
  }
  let companyRequest=0;
  async function refreshCompanies(){
    const actor=A.state.auth.user;
    if(!client||actor?.role!=='superadmin'||actor.authProvider!=='supabase')return [];
    const request=++companyRequest;
    const valid=()=>actor===A.state.auth.user&&actor.role==='superadmin'&&request===companyRequest;
    const box=A.$('#companyList'),select=A.$('#newUserCompany'),filter=A.$('#filterCompanies'),status=A.$('#companyListStatus');
    const selected=select?.value;
    box.replaceChildren();status.textContent='Loading companies…';filter.oninput=null;
    if(select){select.replaceChildren();make(select,'option','Select company / workplace').value='';}
    try{
      const companies=await availableCompanies();
      if(!valid())return [];
      for(const org of companies){
        if(select&&org.status==='active')make(select,'option',org.name).value=org.id;
        const row=make(box,'div');row.className='user-row';
        const info=make(row,'div');
        make(info,'strong',org.name);make(info,'span',(org.sector||'General')+' · '+org.status);
        const actions=make(row,'div');actions.className='user-actions';
        action(actions,'Manage company',()=>editCompany(org));
      }
      if(selected&&companies.some(c=>c.id===selected&&c.status==='active'))select.value=selected;
      filter.oninput=()=>{
        if(!valid())return;
        let shown=0;
        for(const row of box.children){
          row.hidden=!row.firstElementChild.textContent.toLowerCase().includes(filter.value.trim().toLowerCase());
          if(!row.hidden)shown++;
        }
        status.textContent=shown+' of '+companies.length+' companies';
      };
      filter.oninput();
      return companies;
    }catch(error){
      if(valid()){
        status.textContent=error.message;
        if(select)select.options[0].textContent='Companies unavailable · retry in Companies';
      }
      return [];
    }
  }

  async function createCompany() {
    const name=document.querySelector('#newCompanyName')?.value.trim();
    const sector=document.querySelector('#newCompanySector')?.value.trim() || 'General';
    if(!name) return A.toast('Enter a company / workplace name.');
    try{
      A.toast('Registering company…');
      await centralRequest({action:'create_company',name,sector});
      document.querySelector('#newCompanyName').value='';
      document.querySelector('#newCompanySector').value='';
      await refreshCompanies();
      A.toast('Company registered.');
    }catch(e){
      console.error('[Mukorob company registration]',e);
      const msg=e?.message || 'Could not register company.';
      A.toast(msg);
    }
  }


  async function workspacePermissions(u,m){
    const actor=A.state.auth.user?.authUserId;
    const check=async()=>{
      const auth=await client.auth.getUser();
      const current=A.state.auth.user;
      if(!actor||auth.error||auth.data.user?.id!==actor||current?.authUserId!==actor||current?.role!=='superadmin')
        throw Error('Reconnect as Central Super Admin.');
    };
    await check();
    const org=m.organization_id;
    const d=document.createElement('dialog');
    d.className='mk-signing-dialog mk-workspace-admin';
    const add=(tag,value,parent=d)=>{
      const el=document.createElement(tag);
      el.textContent=value;parent.append(el);return el;
    };
    add('h3','Workspace permissions');
    add('p',u.user_id+' · '+(m.organizations?.name||org));
    const box=(label,checked,parent=d)=>{
      const line=add('label','',parent);
      const input=add('input','',line);input.type='checkbox';input.checked=checked;
      line.append(document.createTextNode(label));return input;
    };
    const fields={};
    if(A.documentPermissions?.length){
      add('h4','PDF permissions');
      for(const [key,label] of A.documentPermissions)fields[key]=box(label,m.permissions?.[key]===true);
    }
    add('h4','Company workspace');
    for(const [key,label] of [['workspace_read','Read company documents'],['workspace_publish','Publish PDF snapshots'],['workspace_approve','Review other publishers’ documents']]){
      fields[key]=box(label,m.permissions?.[key]===true);
    }
    add('h4','Department folders');
    add('p','Select folders this member can access. Company-wide documents remain visible to all workspace readers.');
    const options=add('div','');
    const selected=new Map();
    const include=folder=>{
      const checked=m.permissions?.workspace_departments?.includes(folder.id)===true;
      selected.set(folder.id,box(folder.name,checked,options));
    };
    const name=add('input','');name.type='text';name.maxLength=70;
    name.placeholder='New department name';name.setAttribute('aria-label',name.placeholder);
    const create=add('button','Create folder');
    const status=add('p','Loading folders…');status.setAttribute('role','status');
    const save=add('button','Save permissions'),cancel=add('button','Close');
    let busy=false;
    const task=async fn=>{
      if(busy)return;
      busy=true;
      const controls=[...d.querySelectorAll('input,button:not(:last-child)')];
      controls.forEach(el=>el.disabled=true);
      try{await check();if(d.open)await fn();}
      catch(e){status.textContent=e.message||'Workspace update failed.';}
      finally{busy=false;controls.forEach(el=>el.disabled=false);}
    };
    const stop=()=>{if(A.state.auth.user?.authUserId!==actor||A.state.auth.user?.role!=='superadmin')d.close();};
    window.addEventListener('mukorob:auth-changed',stop);
    cancel.onclick=()=>d.close();d.onclose=()=>{window.removeEventListener('mukorob:auth-changed',stop);d.remove();};
    document.body.append(d);d.showModal();
    let loaded=false,legacy=false;
    create.onclick=()=>task(async()=>{
      if(!loaded)throw Error('Reopen permissions to load folders first.');
      if(!name.value.trim())throw Error('Enter a department name.');
      const result=await client.from('mk_workspace_departments').insert({organization_id:org,name:name.value.trim()}).select('id,name').single();
      if(result.error)throw Error(result.error.code==='23505'?'This department already exists.':result.error.message);
      include(result.data);name.value='';
      status.textContent='Folder created. Select it and save to grant access.';
    });
    save.onclick=()=>task(async()=>{
      if(!loaded)throw Error('Reopen permissions to load folders first.');
      const ids=[...selected].filter(([,input])=>input.checked).map(([id])=>id);
      const changes=Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.checked]));
      if(!changes.workspace_read&&(changes.workspace_publish||changes.workspace_approve||ids.length))
        throw Error('Publishing, reviews and department access require read permission.');
      const permissions=legacy
        ? {...m.permissions,...Object.fromEntries(Object.entries(changes).filter(([k])=>k!=='workspace_approve'))}
        : {...m.permissions,...changes,workspace_departments:ids};
      const result=await client.from('organization_members').update({permissions})
        .eq('user_id',u.id).eq('organization_id',org).eq('active',true)
        .eq('permissions',JSON.stringify(m.permissions)).select('id').single();
      if(result.error)throw Error('Could not save. Refresh the user list and verify permissions before retrying.');
      d.close();A.toast('Workspace permissions saved.');await refreshCentralUsers();
    });
    await task(async()=>{
      const result=await client.from('mk_workspace_departments').select('id,name').eq('organization_id',org).order('name');
      if(!d.open||A.state.auth.user?.authUserId!==actor)return;
      if(['42P01','PGRST205'].includes(result.error?.code)&&!m.permissions?.workspace_departments?.length){
        loaded=legacy=true;
        fields.workspace_approve.parentElement.hidden=true;
        name.hidden=create.hidden=true;
        status.textContent='Departments and reviews are not enabled on this server.';
        return;
      }
      if(result.error)throw result.error;
      result.data.forEach(include);
      if((m.permissions?.workspace_departments||[]).some(id=>!selected.has(id)))
        throw Error('The folder list is incomplete. Changes are disabled.');
      loaded=true;status.textContent=result.data.length?'':'No departments yet.';
    });
  }

  async function refreshCentralUsers() {
    if(A.state.auth.user?.authProvider==='supabase')await A.renderUserList();
  }

  // Profiles and memberships both reference auth.users, not one another.
  // Keep both reads under the signed-in user's existing row-level policies.
  async function loadDirectory(current){
    const actor=A.state.auth.user;
    if(!client||actor?.role!=='superadmin'||actor.authProvider!=='supabase'||!actor.authUserId)
      throw Error('Central Super Admin required.');
    const {data:auth,error}=await client.auth.getUser();
    if(error||auth?.user?.id!==actor.authUserId||!current())throw Error('Account changed.');
    const rows=document.createDocumentFragment();
    let warning='';
    const size=100;
    for(let start=0;current();start+=size){
      const page=await client.from('profiles').select('id,user_id,full_name,role,active,updated_at')
        .order('user_id').order('id').range(start,start+size-1);
      if(!current())break;
      if(page.error||!page.data)throw Error('Directory unavailable.');
      if(!page.data.length)break;
      const memberships=new Map();let membershipError=false;
      try{
        const ids=page.data.map(u=>u.id);
        for(let offset=0;current();offset+=size){
          const group=await client.from('organization_members')
            .select('id,user_id,active,organization_id,permissions,organizations:organization_id(name,status)')
            .in('user_id',ids).order('user_id').order('organization_id')
            .range(offset,offset+size-1);
          if(group.error||!group.data)throw Error('Company information unavailable.');
          for(const m of group.data){
            if(!memberships.has(m.user_id))memberships.set(m.user_id,[]);
            memberships.get(m.user_id).push(m);
          }
          if(group.data.length<size)break;
        }
      }catch{
        memberships.clear();membershipError=true;
        warning=' · Some company details are unavailable. Select Refresh to retry.';
      }
      if(!current())break;
      for(const u of page.data){
        const all=memberships.get(u.id)||[];
        const entries=all.filter(m=>m.active!==false);
        const orgs=entries.map(m=>m.organizations?.name).filter(Boolean).join(', ');
        const role=u.role==='superadmin'?'Super Admin':u.role==='org_admin'?'Company Administrator':u.role==='admin'?'Administrator':'Staff';
        const row=document.createElement('div');row.className='user-row';
        const detail=document.createElement('div');
        const name=document.createElement('strong');name.textContent=u.full_name||u.user_id;
        const id=document.createElement('span');id.textContent='User ID · '+u.user_id;
        const info=document.createElement('span');
        info.textContent=[role,u.active?'Active':'Disabled',orgs||(
          membershipError||entries.length?'Company unavailable':'No active company')].join(' · ');
        detail.append(name,id,info);row.append(detail);
        const actions=make(row,'div');actions.className='user-actions';
        if(u.role!=='superadmin'&&u.id!==actor.authUserId){
          action(actions,'Manage user',()=>editProfile(u));
          action(actions,'Reset password',()=>resetCentralPassword(u));
          if(!membershipError)action(actions,'Company access',()=>membershipsFor(u,all));
        }
        for(const m of entries){
          action(actions,'Workspace permissions — '+(m.organizations?.name||'Company'),()=>workspacePermissions(u,m));
        }
        rows.append(row);
      }
      if(page.data.length<size)break;
    }
    return {rows,warning};
  }

  async function provisionUser() {
    const id = A.normalizeId(document.querySelector('#newUserName')?.value);
    const fullName = document.querySelector('#newUserFullName')?.value.trim();
    const password = document.querySelector('#newUserPassword')?.value;
    const role = document.querySelector('#newUserRole')?.value || 'staff';
    const organizationId = document.querySelector('#newUserCompany')?.value;
    const perms = {};
    document.querySelectorAll('#permissionChecks input').forEach(c=>perms[c.dataset.permission]=c.checked);
    if (!id || !fullName || !password || !organizationId) return A.toast('User ID, staff name, temporary password and company are required.');
    try {
      A.toast('Registering central Mukorob user…');
      const body=await centralRequest({action:'create_user',userId:id,fullName,password,role,organizationId,permissions:perms});
      await A.writeAudit('central-user-created',{targetUserId:id,organizationId});
      document.querySelector('#newUserName').value=''; document.querySelector('#newUserFullName').value=''; document.querySelector('#newUserPassword').value=''; document.querySelector('#newUserCompany').value=''; document.querySelector('#newUserRole').value='staff';
      A.toast('Central user '+id+' registered for '+body.organizationName+'.');
      if(typeof window.MukorobRefreshUsers==='function') window.MukorobRefreshUsers();
    } catch(e){ console.error(e); A.toast(e.message||'Could not register central user.'); }
  }

  async function activateOwner(){
    const u=A.state.auth.user;
    if(!u||u.role!=='superadmin')throw Error('Sign in as your existing local Super Admin first.');
    if(u.authProvider==='supabase')return A.toast('Central Super Admin is already connected.');
    if(localStorage.getItem('mukorob-central-superadmin-bootstrap-v2'))throw Error('Already activated. Sign out and sign in with your existing credentials.');
    const local=await A.getUser(A.normalizeId(u.id));
    if(!local||local.disabled||local.role!=='superadmin')throw Error('Original local owner account not found.');
    const d=document.createElement('dialog');d.className='mk-signing-dialog';
    d.innerHTML='<h3>Activate Central Super Admin</h3><p>Enter your existing password and private one-time activation code.</p><label>Existing password <input type="password" autocomplete="current-password"></label><label>Activation code <input type="password" autocomplete="off"></label><p role="status"></p><button type="button">Activate</button><button type="button">Cancel</button>';
    const [pw,code]=d.querySelectorAll('input'),[go,cancel]=d.querySelectorAll('button'),status=d.querySelector('[role=status]');
    cancel.onclick=()=>d.close();d.onclose=()=>{pw.value='';code.value='';d.remove();};
    go.onclick=async()=>{go.disabled=true;try{
      if(A.state.auth.user?.id!==u.id)throw Error('Account changed. Reopen activation.');
      if(await A.hashPassword(pw.value,local.passwordSalt)!==local.passwordHash)throw Error('Existing password is incorrect.');
      if(pw.value.length<8||!code.value.trim())throw Error('An activation code and password of at least 8 characters are required.');
      const res=await fetch(SUPABASE_URL+'/functions/v1/mukorob-admin',{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY},body:JSON.stringify({action:'bootstrap_superadmin',bootstrapToken:code.value.trim(),userId:A.normalizeId(u.id),fullName:local.fullName||'Super Admin',password:pw.value})});
      const result=await res.json();if(!res.ok||!result.ok)throw Error(result.error||'Activation failed.');
      await centralLogin(u.id,pw.value);if(A.state.auth.user?.authProvider!=='supabase')throw Error('Account created but central sign-in failed. Sign in again.');
      localStorage.setItem('mukorob-central-superadmin-bootstrap-v2','activated');d.close();A.toast('Central Super Admin activated.');
    }catch(e){status.textContent=e.message;}finally{go.disabled=false;}};
    document.body.append(d);d.showModal();
  }
  async function openMigrationCentre(){
    const actor=A.state.auth.user?.authUserId;
    if(!actor||A.state.auth.user?.role!=='superadmin')throw Error('Sign in as Central Super Admin first.');
    const verify=async()=>{const {data,error}=await client.auth.getUser();if(error||data.user?.id!==actor||A.state.auth.user?.authUserId!==actor||A.state.auth.user?.role!=='superadmin')throw Error('Central Super Admin session changed.');};
    await verify();
    const local=await A.db.getAll('users');
    const {data:profiles,error}=await client.from('profiles').select('user_id,active');if(error)throw error;
    const orgs=(await centralRequest({action:'list_companies'})).companies||[];
    await verify();
    const d=document.createElement('dialog');d.className='mk-signing-dialog mk-cloud-dialog';Object.assign(d.style,{width:'min(760px, 92vw)',maxWidth:'92vw',overflowX:'hidden',boxSizing:'border-box'});
    const add=(tag,value,parent=d)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e;};
    add('h3','Local User Migration Centre');add('p','Accounts on this device only. Local files and credentials are not uploaded or deleted. Confirm each company and permissions before registering.');
    const close=add('button','Close');close.onclick=()=>d.close();d.onclose=()=>d.remove();
    const known=new Set(profiles.map(p=>A.normalizeId(p.user_id)));
    const summary=add('p','');
    const updateSummary=()=>{
      const matched=local.filter(u=>known.has(A.normalizeId(u.id))).length;
      const eligible=local.filter(u=>!known.has(A.normalizeId(u.id))&&!u.disabled&&u.role!=='superadmin').length;
      summary.textContent=eligible+' eligible · '+matched+' existing central IDs · '+(local.length-eligible-matched)+' excluded. Verify sign-in separately.';
    };
    updateSummary();
    const filter=add('input','');filter.type='search';filter.placeholder='Find a local user';filter.setAttribute('aria-label',filter.placeholder);
    filter.oninput=()=>{
      for(const row of d.querySelectorAll('.mk-cloud-row'))
        row.hidden=!row.querySelector('strong').textContent.toLowerCase().includes(filter.value.trim().toLowerCase());
    };
    for(const u of local){
      const row=add('div','');row.className='mk-cloud-row';Object.assign(row.style,{display:'flex',flexDirection:'column',alignItems:'stretch',gap:'10px',minWidth:'0',padding:'14px',marginBottom:'12px',overflowWrap:'anywhere'});
      add('strong',(u.fullName||u.id)+' — '+u.id,row);
      if(known.has(A.normalizeId(u.id))){add('p','Central ID exists — verify ownership by signing in. No duplicate created.',row);continue;}
      if(u.disabled||u.role==='superadmin'){add('p','Disabled or Super Admin account — excluded from staff migration.',row);continue;}
      add('label','Company / workplace',row);const company=add('select','',row);company.style.width='100%';company.setAttribute('aria-label','Company for '+u.id);add('option','Select company',company).value='';
      for(const o of orgs.filter(o=>o.status==='active'))add('option',o.name,company).value=o.id;
      add('label','Central role',row);const role=add('select','',row);role.style.width='100%';role.setAttribute('aria-label','Central role');add('option','Staff',role).value='staff';add('option','Company Administrator',role).value='org_admin';role.value='staff';
      add('p','Review permissions (select only those authorised for this account)',row);const permissionGrid=add('div','',row);Object.assign(permissionGrid.style,{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(190px,100%),1fr))',gap:'8px'});const permissions={};for(const [key,value] of Object.entries(u.permissions||{})){if(typeof value!=='boolean'||key.startsWith('workspace_'))continue;const label=add('label','',permissionGrid),check=add('input','',label);Object.assign(label.style,{display:'flex',alignItems:'center',gap:'8px',minWidth:'0'});check.type='checkbox';check.style.width='auto';check.style.flexShrink='0';check.checked=false;label.append(document.createTextNode(key+(value?' (previously enabled)':'')));permissions[key]=check;}
      add('label','Central password (minimum 12 characters)',row);const password=add('input','',row);password.style.width='100%';password.style.boxSizing='border-box';password.type='password';password.autocomplete='new-password';password.placeholder='User-chosen central password';password.setAttribute('aria-label','New central password for '+u.id);
      const go=add('button','Register centrally',row),status=add('p','Local only',row);status.setAttribute('role','status');
      go.onclick=async()=>{go.disabled=true;try{
        await verify();if(!d.open)throw Error('Migration closed.');
        if(!company.value||password.value.length<12)throw Error('Choose a company and a password of at least 12 characters.');
        const selected=Object.keys(permissions).filter(key=>permissions[key].checked);
        const review=[u.id,company.selectedOptions[0].textContent,role.selectedOptions[0].textContent, 'Permissions: '+(selected.join(', ')||'None')];
        if(!confirm('Register this central account?\n'+review.join('\n')+'\nLocal records will remain unchanged.'))return;
        const perms=Object.fromEntries(Object.entries(permissions).map(([k,v])=>[k,v.checked]));
        await centralRequest({action:'create_user',userId:A.normalizeId(u.id),fullName:u.fullName||u.id,password:password.value,role:role.value,organizationId:company.value,permissions:perms});
        password.value='';known.add(A.normalizeId(u.id));
        status.textContent='Central account created. User must verify sign-in on their device.';
        for(const field of [company,role,password,...Object.values(permissions)])field.disabled=true;
        go.textContent='Registered';updateSummary();
        try{localStorage.setItem('mk-central-linked:'+A.normalizeId(u.id),'1');}
        catch{status.textContent+=' Local link could not be saved.';}
        try{await refreshCentralUsers();}
        catch{status.textContent+=' Reopen the user list to refresh it.';}
      }catch(e){status.textContent=e.message||'Registration failed.';}finally{password.value='';go.disabled=known.has(A.normalizeId(u.id));}};
    }
    if(!local.length)add('p','No local users found on this device.');
    document.body.append(d);d.showModal();
  }

  function interceptUI() {
    const activation=document.querySelector('#toolActivateCentral');
    if(activation&&!activation.dataset.wired){activation.dataset.wired='1';activation.onclick=()=>{document.querySelector('#toolsMenu').hidden=true;activateOwner().catch(e=>A.toast(e.message));};}

    const form = document.querySelector('#userManagementSection .user-form-grid');
    if(form && !document.querySelector('#newUserCompany')){
      const select=document.createElement('select'); select.id='newUserCompany'; select.title='Company / workplace';
      form.appendChild(select);
    }
    if(form&&!document.querySelector('#btnMigrateLocalUsers')){const b=document.createElement('button');b.type='button';b.id='btnMigrateLocalUsers';b.textContent='Migrate local users';b.onclick=()=>openMigrationCentre().catch(e=>A.toast(e.message));form.append(b);}
    const create = document.querySelector('#btnCreateUser');
    if (create && !create.dataset.centralAuth) {
      create.dataset.centralAuth='1';
      create.addEventListener('click', e => {
        if (A.state.auth.user?.authProvider!=='supabase'||A.state.auth.user.role !== 'superadmin')return;
        if (A.state.adminEditingUserId) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        provisionUser();
      }, true);
    }
    const createCompanyBtn=document.querySelector('#btnCreateCompany');
    if(createCompanyBtn && !createCompanyBtn.dataset.centralAuth){ createCompanyBtn.dataset.centralAuth='1'; createCompanyBtn.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();createCompany();},true); }
    const refreshCompaniesBtn=document.querySelector('#btnRefreshCompanies');
    if(refreshCompaniesBtn && !refreshCompaniesBtn.dataset.centralAuth){ refreshCompaniesBtn.dataset.centralAuth='1'; refreshCompaniesBtn.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();refreshCompanies();},true); }
    const logout = document.querySelector('#btnLogout');
    if (logout && !logout.dataset.centralAuth) {
      logout.dataset.centralAuth='1';
      logout.addEventListener('click', e => {
        if (A.state.auth.user?.authProvider !== 'supabase') return;
        e.stopImmediatePropagation(); e.preventDefault();
        centralLogout().catch(err=>{console.warn('[Mukorob central logout]',err); A.state.auth.user=null; A.state.auth.session=null; A.updateZoomControls(); window.dispatchEvent(new CustomEvent('mukorob:auth-changed',{detail:{user:null}}));});
      }, true);
    }
  }

  document.addEventListener('click', async e => {
    if (['btnLogin','btnUnlock'].includes(e.target?.id)) {
      e.stopImmediatePropagation();
      e.preventDefault();
      const id=document.querySelector('#loginUser')?.value;
      const password=document.querySelector('#loginPassword')?.value;
      try {
        document.querySelector('#loginError').hidden=true;
        if(A.$('#btnLogin').disabled)return;
        A.$('#btnLogin').disabled=A.$('#btnUnlock').disabled=true;
        try{
          if(e.target.id==='btnUnlock')await unlock(id,password);
          else await centralLogin(id,password);
        }finally{A.$('#btnLogin').disabled=A.$('#btnUnlock').disabled=false;}
        A.$('#trustOffline').checked=false;
        document.querySelector('#loginPassword').value='';
        A.updateZoomControls();
        await A.renderRecentList();
        await A.consumePendingLaunchFiles?.();
        A.toast(A.state.auth.user.authProvider==='offline'?'Offline · local documents only. Sign in online for central services.':'Welcome, '+(A.state.auth.user.fullName||A.state.auth.user.id)+'.');
      } catch(err) {
        const msg=err?.message || 'Central sign-in failed.';
        const box=document.querySelector('#loginError');
        if(trusted(id)&&(!navigator.onLine||!client||/fetch|network|connection/i.test(msg)))A.$('#btnUnlock').hidden=false;
        box.textContent=msg; box.hidden=false;
      }
    }
  }, true);

  window.MukorobRefreshUsers = refreshCentralUsers;
  window.MukorobRefreshCompanies = refreshCompanies;
  // Account settings never grant privileges locally; reconnect verifies the existing central identity.
  function openAccountSettings(){
    if(document.querySelector('#mkAccountSettings'))return;
    const d=document.createElement('dialog');d.id='mkAccountSettings';d.className='mk-signing-dialog mk-cloud-dialog';
    const add=(tag,value)=>{const e=document.createElement(tag);e.textContent=value;d.append(e);return e;};
    add('h3','Account & Central Administration');
    const u=A.state.auth.user;
    add('p',u?((u.fullName||u.id)+' — '+(u.role==='superadmin'?(u.authProvider==='supabase'?'Central Super Admin':'Local Super Admin'):u.role)):'Not signed in');
    const status=add('p','Connection not yet verified.');status.setAttribute('role','status');
    if(u&&trusted(u.id)){
      const remove=add('button','Remove offline access on this device');
      remove.onclick=()=>{forget(u.id);remove.remove();status.textContent='Offline unlock removed. Sign out to close this session.';};
    }else if(u?.authProvider==='supabase')add('p','To enable offline access, sign out and select Enable offline access when signing back in on a private device.');
    if(u?.authProvider==='offline'){
      add('p','Offline access is limited to documents on this device. Save your work, reconnect, then sign out and sign back in for central services.');
      add('button','Close').onclick=()=>d.close();d.onclose=()=>d.remove();document.body.append(d);d.showModal();return;
    }
    const check=add('button','Check central connection'), reconnect=add('button','Reconnect central account'), close=add('button','Close');
    const run=async(restore)=>{check.disabled=reconnect.disabled=true;status.textContent='Checking central account…';let timer;
      try{
        if(!client)throw Error('Central service is not available. Check your connection.');
        const result=await Promise.race([client.auth.getUser(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Connection timed out. Please retry.')),12000);})]);
        if(result.error||!result.data?.user)throw Error('No active central session. Save your work, sign out and sign in with existing credentials.');
        const bundle=await profileFor(result.data.user.id);
        if(!bundle.profile?.active)throw Error('Central profile is not active.');
        const current=A.state.auth.user;
        if(!current||A.normalizeId(current.id)!==A.normalizeId(bundle.profile.user_id))throw Error('Account mismatch. Sign out and sign in to the intended account.');
        if(restore){applyCentralIdentity(result.data.user,bundle.profile,bundle.memberships);await A.renderRecentList();}
        status.textContent=A.state.auth.user?.authProvider==='supabase'?'Central account verified and connected.':'Central identity verified. Select Reconnect central account.';
      }catch(e){status.textContent=e.message;}finally{clearTimeout(timer);check.disabled=reconnect.disabled=false;}
    };
    check.onclick=()=>run(false);reconnect.onclick=()=>run(true);close.onclick=()=>d.close();d.onclose=()=>d.remove();document.body.append(d);d.showModal();
  }
  document.querySelector('#btnAccountSettings')?.addEventListener('click',openAccountSettings);
  async function downloadPrivatePdf(path,expectedUser){
    if(!client||A.state.auth.user?.authProvider!=='supabase'||A.state.auth.user?.authUserId!==expectedUser)throw Error('Central account changed. Reconnect and retry.');
    const blob=await fetchPrivateCloudPdf({baseUrl:SUPABASE_URL,apiKey:SUPABASE_KEY,auth:client.auth,expectedUser,path});
    if(A.state.auth.user?.authProvider!=='supabase'||A.state.auth.user?.authUserId!==expectedUser)throw Error('Account changed.');
    return blob;
  }
  window.MukorobSupabase = {get client(){return client;}, downloadPrivatePdf, centralLogin, centralLogout, restoreCentral, provisionUser, refreshCentralUsers, loadDirectory};

  function connectivity(){
    A.$('#btnUnlock').hidden=navigator.onLine&&!!client;
    A.$('#trustLine').hidden=!navigator.onLine;
  }
  window.addEventListener('offline',connectivity);
  window.addEventListener('online',()=>{connectivity();if(!client&&!A.state.auth.user)boot();});
  const boot = async () => {
    connectivity();
    if(!navigator.onLine)return;
    try { await initSupabase();connectivity(); } catch (e) { console.error('[Mukorob Supabase] client load failed', e); return; }
    interceptUI();
    await restoreCentral();
    interceptUI();
    if (!A.state.auth.user) {
      const modal=document.querySelector('#authModal');
      if (modal) modal.hidden=false;
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, {once:true});
  else boot();
})();