import {certificateForm} from './protection.js';
import {A,panel,el,field} from './suite.js';
const entry=A.$('#homeSign');
const refresh=()=>entry.hidden=A.state.auth.user?.authProvider!=='supabase'||!navigator.onLine;
window.addEventListener('mukorob:auth-changed',refresh);
window.addEventListener('online',refresh);window.addEventListener('offline',refresh);refresh();
const row=p=>el(p,'div','','mk-row'),hint=(p,t)=>el(p,'p',t,'muted');
const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
export async function completed(bytes,env){
  if(await digest(bytes)!==env.digest||!env.people?.length||!env.people.every(p=>p.signed))throw Error('Verify the file and collect all signatures first.');
  const doc=await PDFLib.PDFDocument.load(bytes),font=await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const bold=await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
  const italic=await doc.embedFont(PDFLib.StandardFonts.HelveticaOblique);
  const ink=PDFLib.rgb(.04,.17,.32);
  let p,y;
  function line(s,size=11,f=font){
    const fit=Math.min(size,size*508/Math.max(1,f.widthOfTextAtSize(s,size)));
    if(fit<7)throw Error('A name is too long to fit the signing record.');
    p.drawText(s,{x:42,y,font:f,size:fit,color:ink});y-=size+8;
  }
  env.people.forEach((s,i)=>{
    if(i%7===0){
      p=doc.addPage([595,842]);y=787;
      line('Mukorob Group Sign',22,bold);line('Electronic acknowledgement record · '+env.mark,13,bold);
      line('Request '+env.id,10);line('Original PDF SHA-256   '+env.digest,10);
      line('Each participant confirmed review and consent using a signed-in account.',10);
      line('These typed acknowledgements are separate from any PDF certificate signature.',10);y-=15;
    }
    line(s.name+'   /   '+s.user,11,bold);
    line([s.signature,s.initials].filter(Boolean).join('    ·    '),14,italic);
    line(new Date(s.signed).toISOString(),10);y-=14;
  });
  return doc.save();
}
entry.onclick=async()=>{
  if(!A.requirePermission('open'))return;
  const ui=panel('Group Sign','Mukorob Share');
  const {d,actor,body,btn,nav,page,ensure,run,status}=ui;
  const c=window.MukorobSupabase.client,uid=actor.authUserId;
  if(!c||actor.authProvider!=='supabase'){d.close();return;}
  const store=c.storage.from('mukorob-cloud');
  const disconnected=()=>d.close();
  window.addEventListener('offline',disconnected);d.addEventListener('close',()=>window.removeEventListener('offline',disconnected));
  async function verify(){
    ensure();const {data}=await c.auth.getUser();ensure();
    if(data?.user?.id!==uid)throw Error('Reconnect your central account.');
  }
  async function rpc(op,payload={}){
    await verify();const {data,error}=await c.rpc('mk_group_sign',{op,payload});ensure();
    if(error)throw Error(error.message);return data;
  }
  async function read(path){
    await verify();const {data,error}=await store.download(path);ensure();
    if(error)throw Error('Snapshot unavailable. Check access and expiry.');return data.arrayBuffer();
  }
  async function list(offset=0){
    const rows=await rpc('list',{offset});page('Requests','Signing requests');
    hint(body,'Individual and group requests use the same original Cloud PDF. Keep it until you have saved the completed copy.');
    btn(body,'Refresh',()=>list(offset));
    if(!rows.length)hint(body,'No requests here. Save a PDF to Cloud and choose New request.');
    for(const r of rows){
      const b=el(body,'article');el(b,'strong',r.name);
      hint(b,(r.owner?'Sent':'Received')+' · '+r.done+' of '+r.total+' signed · '+r.mark+' · Deadline '+new Date(r.deadline).toLocaleString());
      const progress=el(b,'progress');progress.max=r.total;progress.value=r.done;
      btn(row(b),'Review request',()=>review(r.id));
    }
    if(offset)btn(body,'Previous',()=>list(offset-50));if(rows.length===50)btn(body,'Next',()=>list(offset+50));
  }
  async function review(id){
    const env=await rpc('read',{id});
    page('Requests',env.name);
    hint(body,'Original SHA-256 · '+env.digest);
    hint(body,env.mark+' · Deadline '+new Date(env.deadline).toLocaleString());
    for(const person of env.people){
      const card=el(body,'article');el(card,'strong',person.name+' · '+person.user);
      hint(card,person.signed?'Confirmed · '+new Date(person.signed).toLocaleString():person.revoked?'Withdrawn':'Awaiting confirmation');
    }
    async function load(){
      const data=await read(env.path);
      if(await digest(data)!==env.digest)throw Error('The PDF changed. Ask for a new request.');
      return data;
    }
    if(env.owner){
      hint(body,'Withdraw future access in Share → Sent. Completed copies include an acknowledgement page for each group of signers.');
      if(env.people.length&&env.people.every(p=>p.signed))btn(body,'Save completed PDF',async()=>{
        if(!A.requirePermission('download'))return;
        const bytes=await completed(await load(),env);ensure();await A.saveBytesAs(bytes,env.name.replace(/\.pdf$/i,'')+' signed.pdf');
      },'primary');
      if(env.people.length&&env.people.every(p=>p.signed)&&A.hasPermission('signature')&&A.hasPermission('download')){
        hint(body,'The owner may certify the complete record. This does not turn participants’ typed approvals into certificate signatures.');
        certificateForm(ui,async()=>completed(await load(),env),env.name.replace(/\.pdf$/i,'')+' certified record.pdf');
      }
      return;
    }
    const me=env.people[0];if(me.signed)return;
    if(!A.hasPermission('signature'))throw Error('E-signature permission required.');
    btn(body,'Review original PDF',async()=>{
      const data=await load(),doc=await pdfjsLib.getDocument({data}).promise;ensure();
      const canvas=el(body,'canvas');canvas.style.cssText='width:100%;max-width:760px;display:block;margin:12px auto';
      const controls=row(body);let current=1;const seen=new Set();
      const label=el(controls,'strong');
      const prev=btn(controls,'Previous page',()=>draw(current-1)),next=btn(controls,'Next page',()=>draw(current+1));
      const sign=el(body,'article');sign.hidden=true;
      el(sign,'strong','Electronic acknowledgement');
      hint(sign,'Your entry and time will appear in the sender’s final PDF. This records consent using your Mukorob account.');
      const sig=env.mark==='Initials'?null:field(sign,'Type your registered name exactly');
      const initials=env.mark==='Signature'?null:field(sign,'Initials');
      const agree=field(sign,'I reviewed this PDF and consent to sign it electronically.',false,'checkbox');
      btn(sign,'Confirm signature',async()=>{
        if(!agree.checked||seen.size!==doc.numPages)throw Error('Review each page and confirm consent.');
        if(!confirm('Sign this exact PDF as '+me.name+'? This records your consent permanently.'))return;
        await load();
        await rpc('sign',{id,digest:env.digest,signature:sig?.value,initials:initials?.value,consent:true});
        await review(id);
      },'primary');
      if(A.hasPermission('download')){
        const option=btn(sign,'Use my digital certificate',async()=>{
          option.remove();
          hint(sign,'Create your own signed copy of the original. Return the copy via Share if requested. The group tracks typed consent separately.');
          certificateForm({...ui,body:sign},async()=>{
            if(seen.size!==doc.numPages)throw Error('Review each page first.');
            await rpc('read',{id});return new Uint8Array(await load());
          },env.name.replace(/\.pdf$/i,'')+' signed by me.pdf');
        });
      }
      async function draw(n){
        ensure();const p=await doc.getPage(n),raw=p.getViewport({scale:1});
        const viewport=p.getViewport({scale:Math.min(2,2000/Math.max(raw.width,raw.height))});
        canvas.width=viewport.width;canvas.height=viewport.height;
        await p.render({canvasContext:canvas.getContext('2d'),viewport}).promise;ensure();
        current=n;seen.add(n);label.textContent=n+' / '+doc.numPages;
        prev.disabled=n===1;next.disabled=n===doc.numPages;sign.hidden=seen.size!==doc.numPages;
      }
      d.addEventListener('close',()=>doc.destroy(),{once:true});await draw(1);
      body.querySelector('button').disabled=true;canvas.scrollIntoView({block:'nearest'});
    },'primary');
  }
  async function create(offset=0){
    const groups=await rpc('groups');
    const {data,error}=await store.list(uid,{limit:50,offset,sortBy:{column:'created_at',order:'desc'}});
    if(error)throw Error('Unable to list personal Cloud snapshots.');
    page('New request','Request signatures or initials');
    const files=data.filter(f=>f.id&&f.name.endsWith('.pdf')&&!f.name.endsWith('--editable.pdf'));
    hint(body,'Choose an existing snapshot from your personal Cloud. Everyone receives one private Share message. Each person signs separately.');
    const file=field(body,'Cloud PDF','','',[['','Select a document'],...files.map(f=>[f.name,f.name.replace(/^[0-9a-f-]{36}--/,'')+' · '+new Date(f.created_at).toLocaleDateString()])]);
    if(offset)btn(body,'Newer files',()=>create(offset-50));
    if(data.length===50)btn(body,'Older files',()=>create(offset+50));
    const group=field(body,'Saved recipient group','','',[['','Enter users'],...groups.map(g=>g.name)]);
    const ids=field(body,'Signatory user IDs, separated by commas');
    group.onchange=()=>{ids.value=groups.find(g=>g.name===group.value)?.members.join(', ')||'';};
    const mark=field(body,'Request','Both','',['Signature','Initials','Both']),days=field(body,'Deadline in days','7','',['1','2','3','4','5','6','7']);
    const people=()=>ids.value.toLowerCase().split(',').map(v=>v.trim()).filter(Boolean);
    const groupName=field(body,'Save these recipients as a private group (optional)');
    btn(body,'Save group',async()=>{
      if(!groupName.value.trim()||!people().length)throw Error('Supply a group name and user IDs.');
      if(!confirm('Save or replace the private group '+groupName.value+'?'))return;
      await rpc('group',{name:groupName.value,people:people()});status.textContent='Group saved. Reopen New request to reload groups.';
    });
    btn(body,'Verify and request',async()=>{
      const selected=people(),name=file.value,path=uid+'/'+name;
      if(!name||!selected.length||selected.length>20)throw Error('Select a PDF and 1 to 20 people.');
      const digestValue=await digest(await read(path)),names=[];
      for(const username of selected){
        const {data,error}=await c.rpc('mk_share_recipient_identity',{username});
        if(error||data?.length!==1)throw Error('Unable to verify '+username);
        names.push(data[0].full_name+' ('+data[0].user_id+')');
      }
      ensure();const display=name.replace(/^[0-9a-f-]{36}--/,'');
      if(!confirm('Send '+display+' for '+mark.value+' within '+days.value+' days? The completed copy will identify signers.\n'+names.join('\n')))return;
      const r=await rpc('create',{name:display,path,digest:digestValue,people:selected,days:Number(days.value),mark:mark.value});
      await review(r.id);
    },'primary');
  }
  btn(nav,'Requests',()=>list());if(A.hasPermission('download'))btn(nav,'New request',()=>create());await run(()=>list());
};
