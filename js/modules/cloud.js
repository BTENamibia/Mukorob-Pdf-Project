const A=window.MukorobApp;
const bucket='mukorob-cloud';
let activeDialog=null;
function withTimeout(promise,ms=12000){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Cloud request timed out. Check your connection and retry.')),ms);})]).finally(()=>clearTimeout(timer));}
async function cloud(mode='cloud'){
 if(activeDialog?.open)return;
 const c=window.MukorobSupabase?.client;
 let uid,store;
 const d=document.createElement('dialog');d.className='mk-signing-dialog mk-cloud-dialog';
 const add=(tag,text,parent=d)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
 add('h3',mode==='share'?'Mukorob Share':'☁ Mukorob Cloud');add('p',mode==='share'?'Send and receive private PDFs using central Mukorob accounts.':'Private PDF snapshots. Saving does not remove local files. Edits are flattened into the PDF.');
 const status=add('p','Connecting to Mukorob Cloud…');status.setAttribute('role','status');
 const save=add('button','Save current PDF to Cloud'), close=add('button','Close'), list=add('div','');
 list.className='mk-cloud-list';save.className='mk-cloud-save';
 const search=add('input','');search.type='search';search.placeholder='Search this page of documents';search.setAttribute('aria-label','Search cloud documents');d.insertBefore(search,list);search.oninput=()=>{
   const term=search.value.trim().toLowerCase();
   const filter=list.querySelector('.mk-inbox-filter')?.value||'All';
   let shown=0;
   for(const row of list.querySelectorAll('.mk-cloud-row')){
     const show=filter==='All'||row.dataset.folder===filter||(filter==='Unread'&&row.dataset.unread==='true');
     row.hidden=!show||!row.textContent.toLowerCase().includes(term);
     if(!row.hidden)shown++;
   }
   for(const h of list.querySelectorAll('[data-mail-heading]')){
     h.hidden=![...list.querySelectorAll('[data-folder]')].some(r=>!r.hidden&&r.dataset.folder===h.dataset.mailHeading);
   }
   const count=list.querySelector('.mk-inbox-count');
   if(count)count.textContent=shown?shown+(shown===1?' message':' messages')+' on this page':'No matching messages on this page.';
 };
 let busy=false,offset=0;
 save.disabled=true;
 close.onclick=()=>{if(!busy)d.close();};
 d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 const closeOnChange=()=>{if(A.state.auth.user?.authUserId!==uid)d.close();};
 window.addEventListener('mukorob:auth-changed',closeOnChange);
 d.onclose=()=>{window.removeEventListener('mukorob:auth-changed',closeOnChange);d.remove();if(activeDialog===d)activeDialog=null;};
 activeDialog=d;document.body.append(d);d.showModal();
 try{
 if(!c||A.state.auth.user?.authProvider!=='supabase')throw Error('Central account not connected. Sign in with your existing credentials; do not activate again.');
 let timer;const result=await Promise.race([c.auth.getUser(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Cloud connection timed out. Check your internet connection and retry.')),12000);})]).finally(()=>clearTimeout(timer));
 if(!d.open)return;
 if(result.error||!result.data?.user)throw Error('Central session unavailable. Sign out and sign in again.');
 uid=result.data.user.id;if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed. Reopen Cloud.');store=c.storage.from(bucket);status.textContent='Connected. Loading documents…';
 }catch(e){status.textContent=e.message;return;}

 const editable=add('button','Save editable copy to Cloud');d.insertBefore(editable,list);
 const working=add('button','Browse editable Cloud copies');d.insertBefore(working,list);
 const usage=add('p','Storage usage not yet checked.');d.insertBefore(usage,list);
 const usageButton=add('button','Check my storage usage');d.insertBefore(usageButton,list);
 usageButton.onclick=()=>run(async()=>{const result=await withTimeout(c.rpc('mk_cloud_my_usage'));if(result.error)throw result.error;if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');const v=result.data?.[0];if(!v)throw Error('Usage unavailable.');usage.textContent='Your Cloud PDF storage: '+(Number(v.stored_bytes)/1048576).toFixed(2)+' MiB · '+v.object_count+' files. Excludes signing and annotation database storage.';});
 const run=async(fn)=>{if(busy)return;busy=true;save.disabled=true;try{const {data,error}=await withTimeout(c.auth.getUser());if(error||data.user?.id!==uid||A.state.auth.user?.authUserId!==uid||A.state.auth.user?.authProvider!=='supabase')throw Error('Account changed. Reopen Cloud.');await fn();}catch(e){status.textContent=e.message;}finally{busy=false;save.disabled=!A.state.fileBytesForExport;}};
 const compose=(name='',path='')=>{
 if(!A.requirePermission('download'))return;
 const modal=document.createElement('dialog');modal.className='mk-signing-dialog mk-cloud-dialog';Object.assign(modal.style,{width:'min(680px,92vw)',maxWidth:'92vw',overflowX:'hidden'});
 add('h3','New document message',modal);if(path)add('p','Attachment: '+name,modal);
 const upload=add('input','',modal);upload.type='file';upload.multiple=true;upload.accept='.pdf';upload.setAttribute('aria-label','Attach PDFs');
 const recent=add('select','',modal);recent.setAttribute('aria-label','Attach recent PDF');
 add('option','Select a recent original (optional)',recent).value='';
 let local=[];
 if(path){upload.hidden=recent.hidden=true;}
 else{
   add('p','Up to five PDFs, 25 MB combined. Recent files use their original bytes. Save edited or redacted copies separately and attach those files. Uploads are kept in your private Cloud.',modal);
   A.getCurrentUserRecent?.().then(rows=>{
     if(A.state.auth.user?.authUserId!==uid||!modal.open)return;
     local=rows.filter(row=>row.bytes instanceof Blob);
     local.forEach((r,i)=>add('option',r.name,recent).value=String(i));
   }).catch(()=>{recent.disabled=true;});
 }
 const fields={};for(const kind of ['to','cc','bcc']){add('label',kind.toUpperCase()+' — Mukorob User IDs (comma separated)',modal);const input=add('input','',modal);input.type='text';input.placeholder='Enter User ID';input.style.width='100%';fields[kind]=input;}
 add('label','Subject',modal);const subject=add('input','',modal);subject.value=name.slice(0,200);subject.maxLength=200;subject.style.width='100%';
 add('label','Message',modal);const message=add('textarea','',modal);message.rows=5;message.maxLength=4000;message.style.width='100%';
 const info=add('p','Verify recipients before sending.',modal);info.setAttribute('role','status');info.style.whiteSpace='pre-wrap';
 const verify=add('button','Verify recipients',modal),send=add('button','Send',modal),cancel=add('button','Close',modal);send.disabled=true;
 let recipients=[],verified='',sending=false;
 const draftKey='mk-message-draft:'+uid;
 if(!path){
   const draft=add('button','Save text draft on this device',modal);
   const restore=add('button','Load draft',modal);
   const clear=add('button','Discard draft',modal);
   const reflect=()=>{restore.hidden=clear.hidden=!localStorage.getItem(draftKey);};
   draft.onclick=()=>{
     if(A.state.auth.user?.authUserId!==uid||!confirm('Save the recipients and message on this device? Attachments must be selected again.'))return;
     try{localStorage.setItem(draftKey,JSON.stringify({to:fields.to.value,cc:fields.cc.value,bcc:fields.bcc.value,subject:subject.value,message:message.value}));reflect();info.textContent='Text draft saved.';}
     catch{info.textContent='Storage unavailable.';}
   };
   restore.onclick=()=>{
     const saved=JSON.parse(localStorage.getItem(draftKey)||'{}');
     for(const [key,input] of Object.entries({...fields,subject,message}))input.value=saved[key]||'';
     verified='';send.disabled=true;upload.value=recent.value='';info.textContent='Choose your PDFs and verify recipients again.';
   };
   clear.onclick=()=>{localStorage.removeItem(draftKey);reflect();};reflect();
 }
 const signature=()=>JSON.stringify(Object.values(fields).map(f=>f.value));
 for(const f of Object.values(fields))f.oninput=()=>{send.disabled=true;verified='';info.textContent='Verify recipients before sending.';};
 const check=async()=>{const session=await withTimeout(c.auth.getUser());if(session.error||session.data.user?.id!==uid||A.state.auth.user?.authUserId!==uid||!modal.open)throw Error('Account changed.');};
 verify.onclick=async()=>{verify.disabled=true;send.disabled=true;verified='';try{await check();const sig=signature(),rows=[],seen=new Set();for(const [kind,input] of Object.entries(fields)){for(const username of input.value.split(',').map(v=>v.trim().toLowerCase()).filter(Boolean)){if(seen.has(username))throw Error('Duplicate recipient: '+username);seen.add(username);if(seen.size>20)throw Error('Maximum 20 recipients per message.');const result=await withTimeout(c.rpc('mk_share_recipient_identity',{username}));if(result.error)throw result.error;if(result.data?.length!==1)throw Error('Recipient unavailable: '+username);rows.push({...result.data[0],kind});}}if(!rows.some(r=>r.kind==='to'))throw Error('Enter at least one To recipient.');await check();if(sig!==signature())throw Error('Recipients changed. Verify again.');recipients=rows;verified=sig;info.textContent=rows.map(r=>r.kind.toUpperCase()+': '+r.full_name+' ('+r.user_id+')').join('\n');send.disabled=false;}catch(e){info.textContent=e.message;}finally{verify.disabled=false;}};
 send.onclick=async()=>{
   if(sending||!verified||verified!==signature())return;
   sending=true;send.disabled=verify.disabled=cancel.disabled=true;
   let uploads=0;
   try{
     await check();
     const delivery=recipients.slice(),title=subject.value,body=message.value;
     const attachments=path?[{name,path}]:Array.from(upload.files).map(file=>({name:file.name,file}));
     if(!path&&recent.value){
       const entry=local[Number(recent.value)];attachments.push({name:entry.name,file:entry.bytes});
     }
     if(!attachments.length||attachments.length>5||attachments.reduce((n,a)=>n+(a.file?.size||0),0)>26214400)
       throw Error('Choose 1 to 5 PDFs up to 25 MB total.');
     if(!confirm('Share '+attachments.map(a=>a.name).join(', ')+' with '+delivery.map(r=>r.user_id).join(', ')+' for seven days? Recipients may retain copies.'))return;
     for(const a of attachments){
       if(!a.file)continue;
       if(!/\.pdf$/i.test(a.name)||!(await a.file.slice(0,1024).text()).includes('%PDF-'))throw Error('Choose a valid PDF.');
       a.name=a.name.replace(/[^a-zA-Z0-9._ -]/g,'_').replace(/\.pdf$/i,'').slice(0,120)+'.pdf';
     }
     for(const a of attachments){
       if(!a.file)continue;
       await check();a.path=uid+'/'+crypto.randomUUID()+'--'+a.name;
       const saved=await store.upload(a.path,a.file,{contentType:'application/pdf',cacheControl:'0',upsert:false});
       if(saved.error)throw saved.error;uploads++;
     }
     await check();
     const rows=attachments.flatMap(a=>delivery.map(r=>({recipient_id:r.id,recipient_kind:r.kind,source_path:a.path,name:a.name,subject:title||a.name,message:body})));
     const result=await c.from('mk_cloud_shares').insert(rows).select('id');
     if(result.error)throw result.error;
     if(result.data.length!==rows.length)throw Error('Unexpected delivery record count.');
     verified='';info.textContent='Successfully shared '+attachments.length+' PDF(s) with '+delivery.length+' recipient(s).';
     A.toast(info.textContent);status.textContent=info.textContent;await shares();
   }catch(e){info.textContent=e.message+(uploads?' Uploaded copies remain in your private Cloud.':'')+' Check Sent before retrying.';verified='';}
   finally{sending=false;verify.disabled=cancel.disabled=false;send.disabled=!verified||verified!==signature();}
 };
 const accountChanged=()=>{if(A.state.auth.user?.authUserId!==uid)modal.close();};
 window.addEventListener('mukorob:auth-changed',accountChanged);
 modal.addEventListener('close',()=>window.removeEventListener('mukorob:auth-changed',accountChanged));
  cancel.onclick=()=>{if(!sending)modal.close();};modal.addEventListener('cancel',e=>{if(sending)e.preventDefault();});modal.onclose=()=>modal.remove();document.body.append(modal);modal.showModal();
 };
 const shareMenu=add('button','Mukorob Share');d.insertBefore(shareMenu,list);
 let folder='All';
 const shares=async(page=0)=>{
 const request=c.from('mk_cloud_shares').select('*').order('created_at',{ascending:false}).order('id');
 const result=await withTimeout(page?request.range(page*40,page*40+40):request.limit(41));if(result.error)throw result.error;if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 const messages=result.data.slice(0,40);
 const inboxIds=messages.filter(r=>r.recipient_id===uid).map(r=>r.id);
 let readIds;
 try{
   const receipts=inboxIds.length
     ? await withTimeout(c.from('mk_share_reads').select('share_id').eq('recipient_id',uid).in('share_id',inboxIds))
     : {data:[]};
   if(receipts.error)throw receipts.error;
   readIds=new Set(receipts.data.map(r=>r.share_id));
 }catch{readIds=null;}
 if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 list.replaceChildren();
 if(!readIds)add('p','Read status unavailable. Reopen Share to retry.',list).setAttribute('role','status');
 const controls=add('div','',list);controls.className='mk-inbox-tools';
 const select=add('select','',controls);select.className='mk-inbox-filter';select.setAttribute('aria-label','Filter messages');
 for(const label of ['All','Inbox','Unread','Sent']){
   if(label==='Unread'&&!readIds){if(folder===label)folder='All';continue;}
   add('option',label,select).value=label;
 }
 select.value=folder;select.onchange=()=>{folder=select.value;search.oninput();};
 const fresh=add('button','New message',controls);fresh.onclick=()=>compose();
 const reload=add('button','Refresh messages',controls);reload.onclick=()=>run(()=>shares(page));
 const count=add('small','',list);count.className='mk-inbox-count';count.setAttribute('role','status');
 for(const direction of ['Inbox','Sent']){
   const group=messages.filter(r=>direction==='Inbox'?r.recipient_id===uid:r.sender_id===uid);
   add('h3',direction,list).dataset.mailHeading=direction;
   for(const r of group){const row=add('div','',list);row.className='mk-cloud-row';
   row.dataset.folder=direction;
   const valid=!r.revoked&&Date.parse(r.expires_at)>Date.now();
   if(direction==='Inbox'&&valid&&readIds&&!readIds.has(r.id))row.dataset.unread='true';
   add('strong',r.subject||r.name,row);if(r.message)add('p',r.message,row);add('span',r.name+' · '+(r.revoked?'Revoked':valid?'Expires '+new Date(r.expires_at).toLocaleString():'Expired'),row);
 if(direction==='Inbox'&&readIds?.has(r.id))add('span','Read',row);
 else if(direction==='Inbox'&&valid&&readIds){const read=add('button','Mark as read',row);read.onclick=()=>run(async()=>{const result=await c.from('mk_share_reads').insert({share_id:r.id});if(result.error&&result.error.code!=='23505')throw result.error;read.disabled=true;read.textContent='Read';row.dataset.unread='false';search.oninput();await pollShare();});}
 if(direction==='Inbox'&&valid){const b=add('button','Open shared PDF',row);b.onclick=()=>run(async()=>{if(!A.requirePermission('open'))return;const fresh=await withTimeout(c.from('mk_cloud_shares').select('id,recipient_id,source_path,revoked,expires_at').eq('id',r.id).single());if(fresh.error||!fresh.data||fresh.data.recipient_id!==uid||fresh.data.revoked||Date.parse(fresh.data.expires_at)<=Date.now()||fresh.data.source_path!==r.source_path)throw Error('Shared PDF access expired or was revoked. Refresh messages.');const blob=await withTimeout(window.MukorobSupabase.downloadPrivatePdf(r.source_path,uid),60000);if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');await A.openFile(new File([blob],r.name,{type:'application/pdf'}));d.close();});}
 if(direction==='Sent'&&valid){const b=add('button','Revoke',row);b.onclick=()=>run(async()=>{if(!confirm('Revoke future access? Previously downloaded copies cannot be recalled.'))return;const result=await c.from('mk_cloud_shares').update({revoked:true}).eq('id',r.id).select('id').single();if(result.error)throw result.error;await shares(page);});}
 }}
 if(page)add('button','Newer messages',list).onclick=()=>run(()=>shares(page-1));
 if(messages.length<result.data.length)add('button','Older messages',list).onclick=()=>run(()=>shares(page+1));
 const back=add('button','Share a saved Cloud PDF',list);back.onclick=()=>run(refresh);search.oninput();};
 shareMenu.onclick=()=>run(shares);
 const workspace=add('button','Company workspaces');d.insertBefore(workspace,list);
 const companies=async()=>{const result=await withTimeout(c.from('organization_members').select('organization_id,permissions,organizations(name,status)').eq('user_id',uid).eq('active',true));if(result.error)throw result.error;if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');return result.data.filter(m=>m.permissions?.workspace_read===true&&m.organizations?.status==='active');};
 const checkAccount=()=>{
   const user=A.state.auth.user;
   if(!d.open||user?.authUserId!==uid||user.authProvider!=='supabase')throw Error('Account changed. Reopen Cloud.');
 };
 const query=async request=>{
   const {data,error}=await withTimeout(request);
   checkAccount();
   if(error)throw error;
   return data;
 };
 const membership=async(m,folder)=>{
   const current=(await companies()).find(item=>item.organization_id===m.organization_id);
   if(!current||(folder&&!current.permissions.workspace_departments?.includes(folder))){
     list.replaceChildren();
     throw Error('Workspace access changed. Reopen Company workspaces.');
   }
   return current;
 };
 // Support the original company workspace while the new schema is staged.
 let hasReviewSchema;
 async function supportsReviews(){
   if(hasReviewSchema===undefined){
     const result=await withTimeout(c.from('mk_workspace_documents').select('department_id').limit(0));
     checkAccount();
     if(result.error&&!['42703','PGRST204'].includes(result.error.code))throw result.error;
     hasReviewSchema=!result.error;
   }
   return hasReviewSchema;
 }
 const folders=async m=>{
   const ids=m.permissions.workspace_departments;
   if(!Array.isArray(ids)||!ids.length)return [];
   const rows=await query(c.from('mk_workspace_departments').select('id,name').eq('organization_id',m.organization_id).order('name'));
   return rows.filter(item=>ids.includes(item.id));
 };
 const labels={requested:'Awaiting review',returned:'Returned',approved:'Approved'};
 const history=async(m,doc,container,before=null)=>{
   const current=await membership(m,doc.department_id);
   let request=c.from('mk_workspace_reviews').select('revision,actor_label,action,note,created_at').eq('document_id',doc.id);
   if(before)request=request.lt('revision',before);
   const events=await query(request.order('revision',{ascending:false}).limit(11));
   container.replaceChildren();
   if(!before){
     const last=events[0], action=last?.action;
     add('strong',labels[action]||'No review requested',container);
     const mine=doc.owner_id===uid;
     const choices=mine&&current.permissions.workspace_publish===true&&(!last||action==='returned')
       ? [['requested','Request approval']]
       : !mine&&action==='requested'&&current.permissions.workspace_approve===true
         ? [['approved','Approve'],['returned','Return for changes']] : [];
     if(choices.length){
       const input=add('textarea','',container);
       input.maxLength=500;
       input.setAttribute('aria-label','Review note');
       input.placeholder='Note visible to readers of this document';
       const message=add('p','',container);
       message.setAttribute('role','status');
       for(const [value,title] of choices){
         add('button',title,container).onclick=()=>run(async()=>{
           const note=input.value.trim();
           if(value==='returned'&&!note){message.textContent='Give a reason for returning the document.';input.focus();return;}
           if(!confirm(title+' — '+doc.name+'? This action and note will remain in the review history.'))return;
           await membership(m,doc.department_id);
           try{
             await query(c.from('mk_workspace_reviews').insert({
               document_id:doc.id,revision:(last?.revision||0)+1,action:value,note
             }));
           }catch(e){
             message.textContent='Could not confirm this action. Reopen the history before trying again.';
             throw e;
           }
           doc.mk_workspace_reviews=[{action:value}];
           container.closest('.mk-cloud-row').querySelector('.mk-review-state').textContent=labels[value];
           container.replaceChildren();
           add('p','Review recorded. Reopen history to refresh.',container);
           await history(m,doc,container);
         });
       }
     }
     add('h4','Review history',container);
   }
   for(const event of events.slice(0,10)){
     const item=add('div','',container);
     item.className='mk-event';
     add('strong',labels[event.action]+' · '+event.actor_label,item);
     add('small',new Date(event.created_at).toLocaleString(),item);
     if(event.note)add('p',event.note,item);
   }
   if(events.length>10){
     const older=add('div','',container);
     add('button','Earlier reviews',older).onclick=()=>run(()=>history(m,doc,older,events[9].revision));
   }else add('small','Published '+new Date(doc.created_at).toLocaleString(),container);
 };
 async function showCompany(m,filter='all',page=0){
   const options=await folders(m);
   const extended=await supportsReviews();
   const publication='id,name,owner_id,source_path,created_at'+(extended?',department_id,mk_workspace_reviews(action,revision)':'');
   let request=c.from('mk_workspace_documents').select(publication).eq('organization_id',m.organization_id);
   if(filter==='company'&&extended)request=request.is('department_id',null);
   else if(filter!=='all'&&extended)request=request.eq('department_id',filter);
   request=request.order('created_at',{ascending:false}).order('id');
   if(extended)request=request.order('revision',{referencedTable:'mk_workspace_reviews',ascending:false})
     .limit(1,{referencedTable:'mk_workspace_reviews'});
   const rows=await query(page?request.range(page*25,page*25+25):request.limit(26));
   list.replaceChildren();
   add('h3',m.organizations.name+' — Company workspace',list);
   const select=add('select','',list);
   select.setAttribute('aria-label','Department folder');select.hidden=!extended;
   add('option','All accessible folders',select).value='all';
   add('option','Company-wide',select).value='company';
   for(const folder of options)add('option','Department · '+folder.name,select).value=folder.id;
   select.value=filter;
   select.onchange=()=>{const next=select.value;select.value=filter;run(()=>showCompany(m,next));};
   if(!rows.length)add('p','No company documents in this folder.',list);
   for(const doc of rows.slice(0,25)){
     const row=add('div','',list);row.className='mk-cloud-row mk-workspace-doc';
     const heading=add('div','',row);
     add('strong',doc.name,heading);
     add('small',doc.department_id?options.find(f=>f.id===doc.department_id)?.name||'Department':'Company-wide',heading);
     if(extended)add('span',labels[doc.mk_workspace_reviews?.[0]?.action]||'No review requested',heading).className='mk-review-state';
     add('button','Open',row).onclick=()=>run(async()=>{
       if(!A.requirePermission('open'))return;
       await membership(m,doc.department_id);
       const blob=await withTimeout(window.MukorobSupabase.downloadPrivatePdf(doc.source_path,uid),60000);
       checkAccount();
       await A.openFile(new File([blob],doc.name,{type:'application/pdf'}));d.close();
     });
     if(!extended)continue;
     const toggle=add('button','Review & history',row);
     const panel=add('div','',row);panel.className='mk-review-panel';panel.hidden=true;
     toggle.setAttribute('aria-expanded','false');
     toggle.onclick=()=>run(async()=>{
       if(panel.hidden)await history(m,doc,panel);
       else panel.replaceChildren();
       panel.hidden=!panel.hidden;
       toggle.setAttribute('aria-expanded',String(!panel.hidden));
     });
   }
   if(page)add('button','Previous documents',list).onclick=()=>run(()=>showCompany(m,filter,page-1));
   if(rows.length>25)add('button','Next documents',list).onclick=()=>run(()=>showCompany(m,filter,page+1));
   add('button','Company workspaces',list).onclick=()=>run(showCompanies);
   search.oninput();
 }
 async function choosePublication(name,path){
   if(!A.requirePermission('download'))return;
   const memberships=(await companies()).filter(m=>m.permissions.workspace_publish===true);
   if(!memberships.length)throw Error('No authorised publishing workspace.');
   list.replaceChildren();
   add('h3','Publish '+name,list);
   add('p','Choose who may read this snapshot. Readers can retain copies. Other publications and Share links keep their existing access.',list);
   const back=add('button','Back to snapshots',list);back.onclick=()=>run(refresh);
   for(const m of memberships){
     const options=await folders(m);
     add('strong',m.organizations.name,list);
     for(const folder of [{id:null,name:'Company-wide'},...options]){
       const scope=folder.id?'Department · '+folder.name:folder.name;
       add('button',scope,list).onclick=()=>run(async()=>{
         const current=await membership(m,folder.id);
         if(current.permissions.workspace_publish!==true||!A.requirePermission('download'))throw Error('Publishing permission required.');
         if(!confirm('Publish '+name+' to '+m.organizations.name+' — '+scope+'?'))return;
         await query(c.from('mk_workspace_documents').insert({organization_id:m.organization_id,name,source_path:path,...(folder.id?{department_id:folder.id}:{})}));
         status.textContent='Published to '+scope+'.';
         list.replaceChildren();
         await showCompany(current,folder.id||'company');
       });
     }
   }
 }
 const showCompanies=async()=>{const memberships=await companies();list.replaceChildren();add('h3','Company workspaces',list);if(!memberships.length)add('p','No authorised company workspaces. Contact your administrator.',list);for(const m of memberships){const b=add('button',m.organizations.name,list);b.onclick=()=>run(()=>showCompany(m));}const back=add('button','Personal PDF snapshots',list);back.onclick=()=>run(refresh);};
 workspace.onclick=()=>run(showCompanies);
 async function refresh(){
  const {data,error}=await withTimeout(store.list(uid,{limit:50,offset,sortBy:{column:'created_at',order:'desc'}}));if(error)throw error;
  if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed. Reopen Cloud.');
  list.replaceChildren();if(!data.length)add('p','No cloud PDFs on this page.',list);
  for(const f of data){if(!f.id||!f.name.endsWith('.pdf')||/^[0-9a-f-]{36}--editable\.pdf$/.test(f.name))continue;const row=add('div','',list);row.className='mk-cloud-row';const name=f.name.replace(/^[0-9a-f-]{36}--/,'');add('span',name+' ',row);const publish=add('button','Publish to company',row);publish.onclick=()=>run(()=>choosePublication(name,uid+'/'+f.name));const share=add('button','Share',row);share.onclick=()=>compose(name,uid+'/'+f.name);const b=add('button','Open',row);b.onclick=()=>run(async()=>{if(!A.requirePermission('open'))return;const data=await withTimeout(window.MukorobSupabase.downloadPrivatePdf(uid+'/'+f.name,uid),60000);const session=await withTimeout(c.auth.getUser());if(session.error||session.data.user?.id!==uid||A.state.auth.user?.authProvider!=='supabase')throw Error('Account changed.');await A.openFile(new File([data],name,{type:'application/pdf'}));d.close();});}
  search.oninput();
  const prev=add('button','Previous',list),next=add('button','Next',list);prev.disabled=offset===0;next.disabled=data.length<50;prev.onclick=()=>run(async()=>{offset=Math.max(0,offset-50);await refresh();});next.onclick=()=>run(async()=>{offset+=50;await refresh();});
 }
 save.onclick=()=>run(async()=>{if(!A.state.fileBytesForExport)throw Error('Open a PDF first.');if(!A.requirePermission('download'))return;for(const a of A.state.annotations){if(!A.requirePermission(a.type==='signature'?'signature':a.type==='stamp'?'stamp':'annotate'))return;}
 const source=A.state.fileBytesForExport,hash=A.state.fileHash,owner=A.state.auth.user?.id;
 const name=(A.state.fileName||'Document.pdf').replace(/[^a-zA-Z0-9._ -]/g,'_').slice(0,120).replace(/\.pdf$/i,'')+'.pdf';
 if(!confirm('Upload a private PDF snapshot to Mukorob Cloud?'))return;
 const bytes=await A.buildWorkingPdfBytes();if(!bytes)throw Error('PDF export failed.');
 if(bytes.byteLength>52428800)throw Error('Pilot supports PDFs up to 50 MB.');
 const {data,error}=await withTimeout(c.auth.getUser());if(error||data.user?.id!==uid||A.state.auth.user?.authUserId!==uid||A.state.auth.user?.id!==owner||A.state.fileHash!==hash||A.state.fileBytesForExport!==source)throw Error('Document or account changed. Retry saving.');
 const {error:uploadError}=await store.upload(uid+'/'+crypto.randomUUID()+'--'+name,new Blob([bytes],{type:'application/pdf'}),{contentType:'application/pdf',cacheControl:'0',upsert:false});if(uploadError)throw uploadError;
 status.textContent='Saved to Cloud.';offset=0;await refresh();});
 editable.onclick=()=>run(async()=>{
 const source=A.state.fileBytesForExport;if(!source)throw Error('Open a PDF first.');
 if(!A.requirePermission('download')||!A.requirePermission('annotate'))return;
 const annotations=structuredClone(A.state.annotations),rotations=[...A.state.pageRotations.entries()];
 for(const a of annotations)if(!A.requirePermission(a.type==='signature'?'signature':a.type==='stamp'?'stamp':'annotate'))return;
 const name=(A.state.fileName||'Document.pdf').slice(0,200),id=crypto.randomUUID(),source_path=uid+'/'+id+'--editable.pdf';
 if(source.byteLength>52428800||new Blob([JSON.stringify(annotations)]).size>2097152)throw Error('Editable copy exceeds pilot limits.');
 if(!confirm('Save the editable source and annotations privately to Cloud?'))return;
 const {error}=await store.upload(source_path,new Blob([source],{type:'application/pdf'}),{contentType:'application/pdf',cacheControl:'0',upsert:false});if(error)throw error;
 if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed after source upload.');
 const parentMatch=/^library-cloud-([0-9a-f-]{36})$/i.exec(A.state.fileHash||'');
 const result=await c.from('mk_cloud_checkpoints').insert({id,name,source_path,annotations,rotations,...(parentMatch?{parent_id:parentMatch[1]}:{})});
 if(result.error)throw Error('Source uploaded, but editable metadata could not be saved: '+result.error.message);
 status.textContent='Editable copy saved to Cloud.';
 });
 let category='active';
 const browse=async()=>{
 const {data,error}=await withTimeout(c.from('mk_cloud_checkpoints').select('id,name,source_path,folder,favourite,archived,trashed_at,parent_id,created_at').order('created_at',{ascending:false}).limit(100));if(error)throw error;
 if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 list.replaceChildren();if(!data.length)add('p','No editable Cloud copies.',list);
 const categories=add('select','',list);categories.setAttribute('aria-label','Editable Cloud category');for(const [value,label] of [['active','Active'],['favourites','Favourites'],['archive','Archive'],['trash','Recycle bin']]){const o=add('option',label,categories);o.value=value;}categories.value=category;categories.onchange=()=>run(async()=>{category=categories.value;await browse();});
 for(const r of data.filter(r=>category==='trash'?r.trashed_at:!r.trashed_at&&(category==='archive'?r.archived:!r.archived&&(category!=='favourites'||r.favourite)))){const row=add('div','',list);row.className='mk-cloud-row';add('span',r.name+(r.folder?' · '+r.folder:''),row);
 const change=async(patch)=>{const result=await c.from('mk_cloud_checkpoints').update(patch).eq('id',r.id).select('id').single();if(result.error)throw result.error;await browse();};
 if(r.trashed_at){const restore=add('button','Restore',row);restore.onclick=()=>run(()=>change({trashed_at:null}));continue;}
 const fav=add('button',r.favourite?'Unfavourite':'Favourite',row);fav.onclick=()=>run(()=>change({favourite:!r.favourite}));
 const folder=add('button','Move to folder',row);folder.onclick=()=>run(async()=>{const name=prompt('Folder name (blank for Unfiled)',r.folder||'');if(name!==null)await change({folder:name.trim().slice(0,120)||null});});
 const archive=add('button',r.archived?'Unarchive':'Archive',row);archive.onclick=()=>run(()=>change({archived:!r.archived}));
 const trash=add('button','Recycle bin',row);trash.onclick=()=>run(async()=>{if(confirm('Move this editable copy to the recycle bin?'))await change({trashed_at:new Date().toISOString()});});
 const history=add('button','Version history',row);history.onclick=()=>run(async()=>{
 const result=await withTimeout(c.from('mk_cloud_checkpoints').select('id,name,parent_id,created_at').order('created_at',{ascending:false}).limit(500));if(result.error)throw result.error;
 if(!d.open||A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 const ids=new Set([r.id]);let changed=true;while(changed){changed=false;for(const v of result.data){if(ids.has(v.id)&&v.parent_id&&!ids.has(v.parent_id)){ids.add(v.parent_id);changed=true;}if(v.parent_id&&ids.has(v.parent_id)&&!ids.has(v.id)){ids.add(v.id);changed=true;}}}
 const lines=result.data.filter(v=>ids.has(v.id)).map(v=>v.name+' — '+new Date(v.created_at).toLocaleString());
 alert('Related saved versions (latest 500 records):\n'+lines.join('\n'));
 });
 const button=add('button','Continue editing',row);button.onclick=()=>run(async()=>{
 if(!A.requirePermission('open')||!A.requirePermission('annotate'))return;
 const detail=await withTimeout(c.from('mk_cloud_checkpoints').select('annotations,rotations').eq('id',r.id).single());if(detail.error)throw detail.error;
 if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 const {annotations,rotations}=detail.data;
 for(const a of annotations)if(!A.requirePermission(a.type==='signature'?'signature':a.type==='stamp'?'stamp':'annotate'))return;
 const blob=await withTimeout(window.MukorobSupabase.downloadPrivatePdf(r.source_path,uid),60000);
 if(A.state.auth.user?.authUserId!==uid)throw Error('Account changed.');
 await A.openFile(new File([blob],r.name,{type:'application/pdf'}),null,{docId:'cloud-'+r.id,userId:A.currentUserId(),workingAnnotations:annotations,workingRotations:rotations});d.close();
 });}
 const back=add('button','Back to PDF snapshots',list);back.onclick=()=>run(refresh);search.oninput();
 };
 working.onclick=()=>run(browse);
 try{if(mode==='share'){for(const el of [save,editable,working,usage,usageButton,workspace,shareMenu])el.hidden=true;await shares();status.textContent='Connected to Mukorob Share.';}else{await refresh();status.textContent='Connected to Mukorob Cloud.';}}catch(e){status.textContent=e.message;}finally{busy=false;save.disabled=!A.state.fileBytesForExport;}
}
document.querySelector('#toolCloud')?.addEventListener('click',()=>{document.querySelector('#toolsMenu').hidden=true;cloud().catch(e=>A.toast(e.message));});

document.querySelector('#btnCloud')?.addEventListener('click',()=>cloud().catch(e=>A.toast(e.message)));

const cloudButton=document.querySelector('#btnCloud');if(cloudButton&&!document.querySelector('#btnShare')){const b=document.createElement('button');b.id='btnShare';b.className='icon-btn';b.title='Mukorob Share';b.setAttribute('aria-label','Mukorob Share');b.textContent='↗';cloudButton.after(b);b.onclick=()=>cloud('share').catch(e=>A.toast(e.message));}

function unreadBadge(n){
  const home=document.querySelector('#mkQuick [data-mk-open="btnShare"]');
  if(!home)return;
  let badge=home.querySelector('.mk-unread');
  if(!n){badge?.remove();home.setAttribute('aria-label','Share');return;}
  if(!badge){badge=document.createElement('span');badge.className='mk-unread';home.append(badge);}
  badge.textContent=n>100?'100+':String(n);
  home.setAttribute('aria-label','Share · '+badge.textContent+' unread');
}
window.addEventListener('mukorob:auth-changed',()=>{unreadBadge(0);pollShare();});
let sharePollBusy=false,sharePollOwner=null,shareSeen=new Set();
async function pollShare(){
 const b=document.querySelector('#btnShare'),u=A.state.auth.user,c=window.MukorobSupabase?.client;
 if(!b)return;
 const uid=u?.authProvider==='supabase'?u.authUserId:null;
 if(sharePollOwner!==uid){sharePollOwner=uid;shareSeen=new Set();unreadBadge(0);b.textContent='↗';b.title='Mukorob Share';b.setAttribute('aria-label',b.title);}
 if(!uid||!c||sharePollBusy||document.hidden)return;
 sharePollBusy=true;
 try{const result=await withTimeout(c.rpc('mk_share_unread'));if(result.error)throw result.error;if(A.state.auth.user?.authUserId!==uid||sharePollOwner!==uid)return;
 const rows=result.data||[],n=rows.length;
 unreadBadge(n);
 b.textContent=n?'↗ '+(n>100?'100+':n):'↗';b.title='Mukorob Share — '+(n>100?'100+':n)+' unread';b.setAttribute('aria-label',b.title);
 const fresh=rows.filter(r=>!shareSeen.has(r.id));for(const r of rows)shareSeen.add(r.id);
 if(fresh.length)A.toast('Mukorob Share · '+fresh.length+(fresh.length===1?' new message':' new messages')+'. Open Share to review.');
 }catch(e){/* Retain last confirmed unread count on temporary network failure. */}finally{sharePollBusy=false;}
}
setInterval(pollShare,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollShare();});setTimeout(pollShare,3000);
