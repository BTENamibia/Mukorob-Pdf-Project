const A=window.MukorobApp;
const client=()=>window.MukorobSupabase?.client;
const check=async q=>{const r=await q;if(r.error)throw Error(r.error.message);return r;};
async function session(){const c=client();if(!c)throw Error('Central authentication is not ready.');const {data,error}=await c.auth.getUser();if(error||!data.user)throw Error('Sign in with a central account first.');return {c,id:data.user.id};}
async function activity(){try{const {c,id}=await session();const r=await c.from('mk_activity').insert({user_id:id});if(r.error&&r.error.code!=='23505')console.warn('Activity unavailable',r.error.code);}catch{}}
window.addEventListener('mukorob:auth-changed',activity);setInterval(()=>{if(!document.hidden)activity();},300000);
function el(tag,text,parent){const e=document.createElement(tag);if(text)e.textContent=text;if(parent)parent.append(e);return e;}
function button(parent,text,fn){const b=el('button',text,parent);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){A.toast(e.message);}finally{b.disabled=false;}};return b;}
async function openSupport(){
 const {c,id}=await session();const profile=(await check(c.from('profiles').select('role,active').eq('id',id).single())).data;
 const admin=profile.active&&profile.role==='superadmin';
 const d=el('dialog');d.className='mk-signing-dialog';d.style.width='min(850px,94vw)';d.style.maxHeight='85vh';d.style.overflow='auto';document.body.append(d);d.onclose=()=>d.remove();d.showModal();
 el('h2',admin?'Back office & support':'Mukorob support',d);button(d,'Close',()=>d.close());
 const content=el('section','',d);
 async function refresh(){
 content.replaceChildren();
 if(admin){
 const counts=await Promise.all([check(c.from('profiles').select('id',{count:'exact',head:true})),check(c.from('mk_activity').select('user_id',{count:'exact',head:true}).eq('day',new Date().toISOString().slice(0,10))),check(c.from('mk_tickets').select('id',{count:'exact',head:true}).eq('status','open'))]);
 el('p','Registered profiles: '+counts[0].count+' | Active accounts today (UTC): '+counts[1].count+' | New/open tickets: '+counts[2].count,content);
 const staff=(await check(c.from('mk_support_staff').select('user_id,active'))).data;
 el('h3','Team performance',content);
 for(const member of staff){const r=await check(c.from('mk_tickets').select('id',{count:'exact',head:true}).eq('assigned_to',member.user_id).eq('status','resolved'));el('p',member.user_id+' — resolved: '+r.count+(member.active?'':' (inactive)'),content);}
 const input=el('input','',content);input.placeholder='Central staff account UUID';button(content,'Grant support role',async()=>{await check(c.from('mk_support_staff').insert({user_id:input.value.trim()}));await refresh();});
 }
 el('h3','Create support ticket',content);const subject=el('input','',content);subject.placeholder='Subject';subject.maxLength=160;const body=el('textarea','',content);body.placeholder='Describe the issue (do not include confidential documents)';body.maxLength=4000;
 button(content,'Submit ticket',async()=>{await check(c.from('mk_tickets').insert({subject:subject.value.trim(),body:body.value.trim()}));await refresh();});
 el('h3',admin?'Notifications / ticket inbox':'My tickets / assigned tickets',content);
 const tickets=(await check(c.from('mk_tickets').select('*').order('created_at',{ascending:false}).limit(100))).data;
 for(const t of tickets){const box=el('details','',content);el('summary',t.status+' — '+t.subject,box);el('p',t.body,box);el('p',new Date(t.created_at).toLocaleString(),box);
 button(box,'Load conversation',async()=>{const msgs=(await check(c.from('mk_ticket_messages').select('body,created_at,author_id').eq('ticket_id',t.id).order('created_at').limit(100))).data;const thread=el('div','',box);for(const m of msgs)el('p',(m.author_id===id?'You':'Participant')+': '+m.body,thread);});
 const reply=el('textarea','',box);reply.placeholder='Reply';reply.maxLength=4000;button(box,'Send reply',async()=>{await check(c.from('mk_ticket_messages').insert({ticket_id:t.id,body:reply.value.trim()}));await refresh();});
 if(admin||t.assigned_to===id){for(const status of ['in_progress','resolved','open'])button(box,status,async()=>{await check(c.from('mk_tickets').update({status}).eq('id',t.id));await refresh();});}
 if(admin){const assignee=el('input','',box);assignee.placeholder='Staff UUID';button(box,'Assign',async()=>{await check(c.from('mk_tickets').update({assigned_to:assignee.value.trim()}).eq('id',t.id));await refresh();});}
 }
 }
 button(d,'Refresh inbox',refresh);try{await refresh();}catch(e){el('p',e.message,content);}
}
document.querySelector('#toolSupport')?.addEventListener('click',()=>{document.querySelector('#toolsMenu').hidden=true;openSupport().catch(e=>A.toast(e.message));});
