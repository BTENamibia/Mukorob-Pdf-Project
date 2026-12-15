// Seven-day local PDF unlock. No session token, password, staff role or private workspace data is cached here.
const A=window.MukorobApp;
const label=id=>'mk-unlock-v1:'+A.normalizeId(id);
const week=7*86400000,enc=new TextEncoder();
const random=n=>crypto.getRandomValues(new Uint8Array(n));
const b64=a=>btoa(String.fromCharCode(...new Uint8Array(a)));
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function derive(password,salt){
  const raw=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',iterations:600000,salt,hash:'SHA-256'},raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export function forget(id){localStorage.removeItem(label(id));}
export function trusted(id){return !!localStorage.getItem(label(id));}
export async function remember(user,password,requested){
  if(!user||user.authProvider!=='supabase'||!password||(!requested&&!trusted(user.id)))return;
  forget(user.id);
  const can=p=>user.role==='superadmin'||user.permissions?.[p]===true;
  if(!can('open'))return;
  const salt=random(16),iv=random(12),key=await derive(password,salt);
  const snapshot={id:user.id,fullName:user.fullName,issued:Date.now(),
    permissions:Object.fromEntries(A.documentPermissions.map(([p])=>[p,can(p)]))};
  const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(label(user.id))},key,enc.encode(JSON.stringify(snapshot)));
  localStorage.setItem(label(user.id),JSON.stringify([b64(salt),b64(iv),b64(bytes)]));
}
let failures=0,locked=0;
export async function unlock(id,password){
  if(Date.now()<locked)throw Error('Wait 30 seconds before trying again.');
  const stored=localStorage.getItem(label(id));
  if(!stored)throw Error('Offline access is not set up here. Connect once, select “Enable offline access” and sign in.');
  let u;
  try{
    const [salt,iv,data]=JSON.parse(stored).map(decode);
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:enc.encode(label(id))},await derive(password,salt),data);
    u=JSON.parse(new TextDecoder().decode(plain));
  }catch{
    if(++failures>=5){locked=Date.now()+30000;failures=0;}
    throw Error('Could not unlock. Check your password or reconnect and sign in.');
  }
  if(u.id!==A.normalizeId(id)||!u.permissions.open||!(Date.now()>=u.issued&&Date.now()<u.issued+week)){
    forget(id);throw Error('Offline access expired. Enable it again when you sign in online.');
  }
  if(A.state.auth.user)throw Error('Account changed. Reopen the app.');
  failures=0;
  const user={id:u.id,fullName:u.fullName,role:'staff',authProvider:'offline',permissions:u.permissions};
  A.state.auth.user=user;A.state.auth.session=null;
  A.$('#authModal').hidden=true;
  A.updateZoomControls();window.dispatchEvent(new CustomEvent('mukorob:auth-changed',{detail:{user}}));
  const expire=()=>{if(A.state.auth.user===user)A.$('#btnLogout').click();};
  setTimeout(expire,u.issued+week-Date.now());
  await A.writeAudit('offline-unlock',{userId:u.id});
}

