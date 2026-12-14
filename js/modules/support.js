// Local hand-offs only. No background reports, document access or account creation.
const $=id=>document.getElementById(id);
let installPrompt;
window.addEventListener('beforeinstallprompt',e=>{installPrompt=e;});
window.addEventListener('appinstalled',()=>{installPrompt=null;});
function add(parent,tag,text=''){
  const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
}
function button(parent,title,action){
  const el=add(parent,'button',title);el.type='button';el.onclick=action;return el;
}
function download(filename,data){
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function requestData({name,company,userId,type}){
  const valid=s=>typeof s==='string'&&s.trim()&&s.length<=80&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s);
  if(type!=='mukorob-staff-request-v1'||!valid(name)||!valid(company)||typeof userId!=='string'||!/^[a-z0-9][a-z0-9._-]{1,47}$/i.test(userId))
    throw Error('Provide a name, company and user ID of 2–48 characters. Start with a letter or number and use letters, numbers, dots, underscores or hyphens.');
  return {type,name:name.trim(),company:company.trim(),userId:userId.toLowerCase()};
}
function registration(body){
  add(body,'h3','Request a staff account');
  add(body,'p','Already registered? Sign in with your existing ID. For a new account, give this file privately to your company administrator. Only an administrator can grant access.');
  const inputs={};
  for(const [key,title] of [['name','Full name'],['company','Company'],['userId','Preferred user ID']]){
    const input=add(add(body,'label',title),'input');input.maxLength=key==='userId'?48:80;
    input.type='text';input.autocomplete='off';inputs[key]=input;
  }
  const status=add(body,'p');status.setAttribute('role','status');
  button(body,'Download registration request',()=>{
    try{
      const data=requestData({type:'mukorob-staff-request-v1',...Object.fromEntries(Object.entries(inputs).map(([k,e])=>[k,e.value.trim()]))});
      download('Mukorob-request.json',data);
      status.textContent='Download requested. No account has been created or request sent.';
    }catch(e){status.textContent=e.message;}
  });
}
function installation(body){
  add(body,'h3','Install Mukorob PDF');
  if(matchMedia('(display-mode: standalone)').matches||navigator.standalone){
    add(body,'p','You’re already using the installed web app.');
  }else{
    const prompt=installPrompt;
    if(prompt){
      const install=button(body,'Install on this device',async()=>{
        install.disabled=true;installPrompt=null;
        try{await prompt.prompt();await prompt.userChoice;}
        catch{add(body,'p','Use the browser instructions below.');}
      });
    }
    for(const [platform,steps] of [
      ['Windows or Android','In Chrome or Edge, open the browser menu and choose Install app or Add to Home screen when available.'],
      ['iPhone or iPad','Open this page in Safari, tap Share, then Add to Home Screen.']
    ]){add(body,'h4',platform);add(body,'p',steps);}
  }
  add(body,'h4','Changing devices or browsers');
  add(body,'p','Keep the original browser profile. Ask your administrator to verify an encrypted backup before switching. Signing in does not transfer local drafts.');
}
function help(body){
  add(body,'h3','How can we help?');
  const topics=[
    ['Sign-in and migration','Check the account ID with your administrator. On the original device a Central Super Admin can use Migrate local users. Verify sign-in separately on the new device.'],
    ['Find a shared PDF','Open Mukorob Share and check Inbox. For expired or revoked access, contact the sender. Mark as read updates the inbox without opening the PDF.'],
    ['Departments and approval','Open Cloud, then Company workspaces. Select a company and folder. Use Review & history to request or decide a review. Only another authorised reviewer can approve a snapshot.'],
    ['Can’t save a PDF?','Check download permission and free device space. Keep the document open, allow downloads in your browser and retry Save As. Never clear browser data to fix a download.']
  ];
  const filter=add(body,'input');filter.type='search';filter.placeholder='Search help';filter.setAttribute('aria-label','Search help');
  const rows=topics.map(([title,text])=>{const row=add(body,'details');add(row,'summary',title);add(row,'p',text);return row;});
  const empty=add(body,'p','No matches. Try “share” or “save”.');empty.hidden=true;
  filter.oninput=()=>{
    for(const row of rows)row.hidden=!row.textContent.toLowerCase().includes(filter.value.toLowerCase().trim());
    empty.hidden=rows.some(row=>!row.hidden);
  };
  add(body,'h4','Support report');
  const report={app:'Mukorob PDF',version:window.MukorobTestHooks?.version||'unknown',
    online:navigator.onLine,offlineWorker:!!navigator.serviceWorker?.controller,
    installed:matchMedia('(display-mode: standalone)').matches||!!navigator.standalone};
  add(body,'p','Only app version, connection, offline worker and installation state are included. Nothing is sent automatically.');
  button(body,'Download diagnostics',()=>download('Mukorob-diagnostics.json',report));
}
function centre(initial){
  if($('mkSupport'))return;
  if($('toolsMenu'))$('toolsMenu').hidden=true;
  const d=add(document.body,'dialog');d.id='mkSupport';d.className='mk-signing-dialog mk-support';
  d.setAttribute('aria-label','Support Centre');
  const head=add(d,'header');add(head,'strong','Mukorob PDF · Support Centre');
  button(head,'Close',()=>d.close());
  const nav=add(d,'nav'),body=add(d,'section');
  nav.setAttribute('aria-label','Support sections');
  const views={Help:help,Install:installation,Registration:registration};
  function show(key){
    for(const item of nav.children)item.setAttribute('aria-pressed',String(item.textContent===key));
    for(const view of body.children)view.hidden=view.dataset.view!==key;
    if(!body.querySelector('[data-view="'+key+'"]')){
      const pane=add(body,'div');pane.dataset.view=key;views[key](pane);
    }
  }
  for(const key of Object.keys(views))button(nav,key,()=>show(key));
  show(initial);d.onclose=()=>d.remove();d.showModal();
}
$('toolSupport')?.addEventListener('click',()=>centre('Help'));
$('loginSupport')?.addEventListener('click',()=>centre('Registration'));

const admin=$('userManagementSection');
if(admin){
  const loader=add(admin,'input');loader.type='file';loader.accept='.json,application/json';loader.hidden=true;
  const open=button(admin,'Review registration request',()=>loader.click());
  open.className='text-btn';
  admin.querySelector('.user-form-grid')?.before(open);
  const active=()=>{
    const user=window.MukorobApp.state.auth.user;
    return user?.authProvider==='supabase'&&user.role==='superadmin'&&user.authUserId;
  };
  loader.onchange=async()=>{
    const file=loader.files[0],actor=active();loader.value='';
    if(!file)return;
    try{
      if(!actor)throw Error('Sign in as Central Super Admin.');
      if(file.size>4096)throw Error('Choose a small Mukorob registration request.');
      const data=requestData(JSON.parse(await file.text()));
      if(active()!==actor||$('newUserName').disabled||$('newUserName').value||$('newUserFullName').value||$('newUserPassword').value)
        throw Error('Open an empty registration form before importing a request.');
      if(!confirm(['Verify this request independently before registering.',data.name,data.userId,data.company,'Fill the staff ID and name? Select company and permissions manually.'].join('\n')))return;
      $('newUserRole').value='staff';
      if($('newUserCompany'))$('newUserCompany').value='';
      document.querySelectorAll('#permissionChecks input').forEach(item=>item.checked=false);
      $('newUserName').value=data.userId;$('newUserFullName').value=data.name;
      $('newUserName').focus();
    }catch(e){window.MukorobApp.toast(e instanceof SyntaxError?'Invalid request file.':e.message);}
  };
}
