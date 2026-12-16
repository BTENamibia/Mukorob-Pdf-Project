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
  if(window.mukorobNativeSave)return window.mukorobNativeSave(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),filename);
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
  button(body,'Download registration request',async()=>{
    try{
      const data=requestData({type:'mukorob-staff-request-v1',...Object.fromEntries(Object.entries(inputs).map(([k,e])=>[k,e.value.trim()]))});
      if(await download('Mukorob-request.json',data)===false){status.textContent='Save cancelled.';return;}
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
  button(body,'Download diagnostics',async()=>{try{await download('Mukorob-diagnostics.json',report);}catch(e){add(body,'p',e.message);}});
}
function about(body){
  add(body,'h3','About Mukorob PDF');
  add(body,'p','Version '+document.querySelector('meta[name="mukorob-version"]').content+' · Free Testing Mode');
  const address=add(body,'address');
  add(address,'strong','Bradz Trading Enterprises CC');
  add(address,'p','Registration No. CC/2015/05865');
  add(address,'p','Banhof Street, Rehoboth, Namibia');
  const phone=add(address,'p','Tel / WhatsApp ');
  add(phone,'a','+264-81-467-1687').href='tel:+264814671687';
  const chat=add(address,'a','Open WhatsApp');chat.href='https://wa.me/264814671687';
  chat.target='_blank';chat.rel='noopener noreferrer';
  const email=add(address,'p','Email ');
  add(email,'a','info.btenamibia@gmail.com').href='mailto:info.btenamibia@gmail.com';
  add(body,'p','For support, include your app version and a description of the issue. Keep passwords and private documents out of messages.');
}
$('homeAbout')?.addEventListener('click',()=>centre('About'));
function centre(initial){
  if($('mkSupport'))return;
  if($('toolsMenu'))$('toolsMenu').hidden=true;
  const d=add(document.body,'dialog');d.id='mkSupport';d.className='mk-signing-dialog mk-support';
  d.setAttribute('aria-label','Support Centre');
  const head=add(d,'header');add(head,'strong','Mukorob PDF · Support Centre');
  button(head,'Close',()=>d.close());
  const nav=add(d,'nav'),body=add(d,'section');
  nav.setAttribute('aria-label','Support sections');
  const views={Help:help,Install:installation,Downloads:downloads,Registration:registration,About:about};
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

const repository='BTENamibia/Mukorob-Pdf-Project';
const github='https://github.com/'+repository;
function link(parent,label,href){
  const a=add(parent,'a',label);a.href=href;a.target='_blank';a.rel='noopener noreferrer';
}
async function metadata(path){
  const response=await fetch('https://api.github.com/repos/'+repository+'/actions/'+path,{
    credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(12000)
  });
  if(!response.ok)throw Error('GitHub build information is unavailable. Try again later.');
  return response.json();
}
function downloads(body){
  add(body,'h3','Download Centre');
  const version=document.querySelector('meta[name=mukorob-version]').content;
  add(body,'p','This device · v'+version+' · Free Testing Mode');
  add(body,'p','Mobile icon still white? Open this release online, then pin the blue Mukorob icon from your browser. iPhone shortcuts keep their original artwork. Keep your existing installation and its data until you have verified the replacement.');
  const latest=window.MukorobUpdate?.latestVersion;
  const target=latest&&/^\d+\.\d+\.\d+$/.test(latest)?latest:version;
  link(body,'Open the web app','https://btenamibia.github.io/Mukorob-Pdf-Project/');
  add(body,'h4','Windows and Android test builds');
  add(body,'p','For authorised testers only. Sign in to GitHub to download the ZIP. Verify your backup before changing installations. Keep your original browser profile.');
  const status=add(body,'p');status.setAttribute('role','status');
  const packages=add(body,'div');
  const check=button(body,'Check available downloads',async()=>{
    check.disabled=true;packages.replaceChildren();status.textContent='Checking release and QA results…';
    try{
      const [native,qa]=await Promise.all(['native-build','qa'].map(file=>
        metadata('workflows/'+file+'.yml/runs?branch=main&event=push&status=success&per_page=10')));
      const run=native.workflow_runs.find(r=>r.head_branch==='main'&&r.event==='push'&&r.conclusion==='success'&&
        qa.workflow_runs.some(q=>q.head_sha===r.head_sha&&q.conclusion==='success'&&q.event==='push'&&q.head_branch==='main'));
      if(!Number.isSafeInteger(run?.id))throw Error('No main build with matching QA results is available yet.');
      const {artifacts}=await metadata('runs/'+run.id+'/artifacts');
      for(const [key,title,notice] of [
        ['windows','Windows','Unsigned test installer. Extract the ZIP and verify the source before running Setup.'],
        ['android','Android','Debug APK. A different signing key can prevent upgrades. Keep the existing installation and contact your administrator if this happens.']
      ]){
        const item=artifacts.find(a=>a.name==='mukorob-pdf-'+key+'-v'+target+(key==='windows'?'-test':'-debug')&&!a.expired&&Number.isSafeInteger(a.id));
        if(!item)continue;
        const row=add(packages,'div');row.className='mk-package';
        add(row,'strong',title+' · v'+target);add(row,'p',notice);
        link(row,'Download '+title+' ZIP',github+'/actions/runs/'+run.id+'/artifacts/'+item.id);
        add(row,'small',(item.size_in_bytes/1048576).toFixed(1)+' MiB · Expires '+new Date(item.expires_at).toLocaleDateString());
        if(item.digest)add(row,'small',item.digest);
      }
      status.textContent=packages.childElementCount?'Matching build and QA results found.':'No unexpired packages for this version. Check for a web update.';
    }catch(e){status.textContent=e.message||'Unable to check builds.';}
    finally{check.disabled=false;}
  });
  if(location.hostname==='appassets.androidplatform.net')check.click();
  link(body,'Build history',github+'/actions/workflows/native-build.yml');
  add(body,'p','Use Install for browser installation steps or Registration to request an account.');
}
for(const id of ['homeDownloads','toolDownloads'])$(id)?.addEventListener('click',()=>centre('Downloads'));

window.addEventListener('mukorob:updates',()=>centre('Downloads'));
