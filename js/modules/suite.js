export const A=window.MukorobApp;
export function el(parent,tag,text='',cls=''){
  const e=document.createElement(tag);e.textContent=text;e.className=cls;parent.append(e);return e;
}
export function field(parent,title,value='',kind='text',options){
  const label=el(parent,'label',title,'mk-field');
  const input=el(label,options?'select':kind==='area'?'textarea':'input');
  if(options)for(const opt of options){
    const [k,v]=Array.isArray(opt)?opt:[opt,opt];el(input,'option',v).value=k;
  }else if(kind!=='area')input.type=kind;
  if(kind==='checkbox')input.checked=!!value;else input.value=value??'';
  input.autocomplete='off';return input;
}
export function panel(title,subtitle){
  const actor=A.state.auth.user;
  if(!actor)throw Error('Sign in first.');
  const d=el(document.body,'dialog','','mk-suite');d.setAttribute('role','dialog');d.setAttribute('aria-label',title);
  const header=el(d,'header'),wrap=el(header,'div');
  el(wrap,'small',subtitle);el(wrap,'h2',title);
  const close=el(header,'button','Close');close.onclick=()=>d.close();
  const nav=el(d,'nav'),status=el(d,'p','','mk-feedback'),body=el(d,'section');
  status.setAttribute('role','status');let busy=false;
  function ensure(){
    if(actor!==A.state.auth.user||!d.open)throw Error('Sign in again to continue.');
  }
  async function run(fn){
    if(busy)return;
    try{ensure();busy=true;d.setAttribute('aria-busy','true');status.textContent='Working…';await fn();if(status.textContent==='Working…')status.textContent='';}
    catch(e){status.textContent=e.message||'Unable to continue.';}
    finally{busy=false;d.removeAttribute('aria-busy');}
  }
  function btn(parent,text,fn,cls=''){
    const b=el(parent,'button',text,cls);b.type='button';b.onclick=()=>run(fn);return b;
  }
  function page(name,heading=name){
    ensure();body.replaceChildren();body.scrollTop=0;
    for(const b of nav.children)b.setAttribute('aria-pressed',String(b.textContent===name));
    el(body,'h3',heading);status.textContent='';
  }
  const changed=()=>{if(actor!==A.state.auth.user)d.close();};
  window.addEventListener('mukorob:auth-changed',changed);
  d.onclose=()=>{window.removeEventListener('mukorob:auth-changed',changed);d.remove();};
  d.showModal();return {d,actor,body,btn,page,run,status,nav,ensure};
}
export function download(bytes,name,type){
  if(window.mukorobNativeSave)return window.mukorobNativeSave(new Blob([bytes],{type}),name);
  const url=URL.createObjectURL(new Blob([bytes],{type}));
  const a=document.createElement('a');a.download=name;a.href=url;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
