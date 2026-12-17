/* Mukorob App v0.7.1 — encrypted local-data backup and browser migration. */
(() => {
  const APP = () => window.MukorobApp;
  const DB = () => APP().db;
  const VERSION = '0.7.1';
  const ITERATIONS = 250000;
  const q = (s) => APP()?.$(s) || document.querySelector(s);
  const b64 = (bytes) => { const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); let s=''; for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode(...u.subarray(i,i+0x8000)); return btoa(s); };
  const unb64 = (s) => { const r=atob(s),u=new Uint8Array(r.length); for(let i=0;i<r.length;i++)u[i]=r.charCodeAt(i); return u; };
  async function serialise(v){
    if(v===null||typeof v==='string'||typeof v==='number'||typeof v==='boolean')return v;
    if(v instanceof ArrayBuffer)return{__mkType:'ArrayBuffer',data:b64(v)};
    if(ArrayBuffer.isView(v))return{__mkType:'TypedArray',ctor:v.constructor.name,data:b64(v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength))};
    if(v instanceof Blob)return{__mkType:'Blob',mime:v.type,data:b64(await v.arrayBuffer())};
    if(v instanceof Date)return{__mkType:'Date',data:v.toISOString()};
    if(Array.isArray(v))return Promise.all(v.map(serialise));
    if(typeof v==='object'){const o={};for(const[k,x]of Object.entries(v))o[k]=await serialise(x);return o;}
    return null;
  }
  function deserialise(v){
    if(!v||typeof v!=='object')return v;
    if(v.__mkType==='ArrayBuffer')return unb64(v.data).buffer;
    if(v.__mkType==='Blob')return new Blob([unb64(v.data)],{type:v.mime||'application/octet-stream'});
    if(v.__mkType==='Date')return new Date(v.data);
    if(v.__mkType==='TypedArray'){const u=unb64(v.data);
      const types=[Uint8Array,Uint8ClampedArray,Uint16Array,Uint32Array,Int8Array,Int16Array,Int32Array,Float32Array,Float64Array,DataView];
      const C=types.find(t=>t.name===v.ctor);if(!C)throw Error('Unsupported binary record.');return new C(u.buffer);}
    if(Array.isArray(v))return v.map(deserialise);
    return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,deserialise(x)]));
  }
  async function key(password,salt,iterations=ITERATIONS){const m=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
  async function collect(){const out={};for(const [store,rows] of Object.entries(await DB().snapshot()))out[store]=await Promise.all(rows.map(serialise));return{schema:3,stores:out};}
  async function createBackup(password){
    if(APP()?.state?.auth?.user?.role!=='superadmin')throw new Error('Super Admin authentication required.');
    if(!password||password.length<12)throw new Error('Backup password must be at least 12 characters.');
    const actor=APP().state.auth.user;
    const payload={format:'mukorob-local-backup',version:VERSION,createdAt:new Date().toISOString(),database:await collect()};
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(password,salt),new TextEncoder().encode(JSON.stringify(payload)));
    if(actor!==APP().state.auth.user||actor.role!=='superadmin')throw Error('Sign in again as Super Admin.');
    return JSON.stringify({format:'mukorob-local-backup',version:VERSION,kdf:'PBKDF2-SHA256',iterations:ITERATIONS,cipher:'AES-256-GCM',salt:b64(salt),iv:b64(iv),ciphertext:b64(cipher)});
  }
  async function inspectBackup(text,password,allowFirstRun=false){
    const actor=APP().state.auth.user;
    const users=await DB().getAll('users');
    if(allowFirstRun&&users.length)throw Error('Use the signed-in Super Admin restore option for this installation.');
    // importSnapshot also checks the live user count inside its write transaction.
    const authorized=()=>allowFirstRun
      ? users.length===0 && actor===null && APP()?.state?.auth?.user===null
      : actor===APP().state.auth.user && actor?.role==='superadmin';
    if(!authorized())throw Error('Super Admin authentication required.');
    let env;try{env=JSON.parse(text);}catch(_){throw new Error('Backup file is not valid JSON.');}
    if(env?.format!=='mukorob-local-backup'||!env.salt||!env.iv||!env.ciphertext)throw new Error('Invalid or incomplete Mukorob backup file.');
    const iterations=Number.isSafeInteger(env.iterations)&&env.iterations>0
      ? Math.max(100000,Math.min(2000000,env.iterations)) : ITERATIONS;
    let plain;try{plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(env.iv)},await key(password,unb64(env.salt),iterations),unb64(env.ciphertext));}catch(_){throw new Error('Backup password is incorrect or the backup file is damaged.');}
    let payload;try{payload=JSON.parse(new TextDecoder().decode(plain));}catch(_){throw new Error('Backup payload is unreadable.');}
    if(payload?.format!=='mukorob-local-backup'||!payload.database?.stores)throw new Error('Invalid Mukorob backup payload.');
    const data=payload.database.stores;
    const known=await DB().stores();
    if(!Array.isArray(data.users)||Object.keys(data).some(k=>!known.includes(k)||!Array.isArray(data[k])))
      throw Error('Incompatible backup. No records imported.');
    const decoded=Object.fromEntries(Object.entries(data).map(([k,rows])=>[k,rows.map(deserialise)]));
    if(!authorized())throw Error('Sign in again as Super Admin.');
    return {decoded,authorized,env,existing:users.length};
  }
  async function restore(text,password,allowFirstRun=false){
    const {decoded,authorized,env,existing}=await inspectBackup(text,password,allowFirstRun);
    if(existing&&!confirm('Matching records on this device will be replaced. Continue only if you have a current backup.'))throw Error('Restore cancelled.');
    const counts=await DB().importSnapshot(decoded,allowFirstRun,authorized);
    try{await APP()?.writeAudit?.('local-backup-restored',{version:env.version,stores:counts});}catch(_){ }
    return counts;
  }
  function download(text,name){if(window.mukorobNativeSave)return window.mukorobNativeSave(new Blob([text],{type:'application/json'}),name);const u=URL.createObjectURL(new Blob([text],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),2000);}
  function styles(){if(document.querySelector('#mkMigrationStyles'))return;const s=document.createElement('style');s.id='mkMigrationStyles';s.textContent=`#mkMigrationBtn{display:inline-flex}#mkMigrationPanel{position:fixed;z-index:10050;right:20px;top:72px;width:min(440px,calc(100vw - 40px));background:var(--panel,#101820);border:1px solid rgba(255,255,255,.14);border-radius:16px;box-shadow:0 18px 60px rgba(0,0,0,.45);padding:20px;color:inherit}#mkMigrationPanel h3{margin:0 0 7px}#mkMigrationPanel p{font-size:13px;line-height:1.5;opacity:.82}#mkMigrationPanel label{display:block;font-size:12px;margin:12px 0 6px}#mkMigrationPanel input{width:100%;box-sizing:border-box;padding:10px;border-radius:9px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:inherit}#mkMigrationPanel .mk-row{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}#mkMigrationPanel button{padding:9px 12px;border-radius:9px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:inherit;cursor:pointer}#mkMigrationPanel .mk-primary{background:var(--accent,#E2A321);color:#111;font-weight:700}#mkMigrationStatus{font-size:12px;margin-top:10px;min-height:18px}`;document.head.appendChild(s);}
  async function doRestore(file,password,status,firstRun=false){status.textContent='Restoring encrypted backup…';try{const c=await restore(await file.text(),password,firstRun);status.textContent=`Restore complete: ${Object.values(c).reduce((a,b)=>a+b,0)} records imported. Reloading…`;setTimeout(()=>location.reload(),1200);}catch(e){status.textContent=e.message;}}
  function ensureUI(){
    styles();
    if(!document.querySelector('#mkMigrationBtn')){const b=document.createElement('button');b.id='mkMigrationBtn';b.className='icon-btn';b.title='Backup & migration';b.textContent='⇅';const admin=document.querySelector('#btnAdmin');admin?.parentElement?.insertBefore(b,admin);b.onclick=()=>{if(APP()?.state?.auth?.user?.role==='superadmin'){q('#mkMigrationPanel').hidden=!q('#mkMigrationPanel').hidden;}else APP()?.toast?.('Sign in as Super Admin to use backup and migration.');};}
    if(!document.querySelector('#mkMigrationPanel')){const p=document.createElement('section');p.id='mkMigrationPanel';p.hidden=true;p.innerHTML=`<h3>Backup &amp; Migration</h3><p>Encrypted Mukorob local-data backup for safe browser migration. The active browser session token is never exported.</p><label>Backup password</label><input id="mkBackupPassword" type="password" autocomplete="new-password" placeholder="At least 12 characters"><div class="mk-row"><button class="mk-primary" id="mkCreateBackup">Create encrypted backup</button><button id="mkVerify">Verify backup</button><button id="mkChooseRestore">Restore backup</button><button id="mkMigrationClose">Close</button></div><input id="mkRestoreFile" type="file" accept="application/json,.json" hidden><div id="mkMigrationStatus" aria-live="polite"></div>`;document.body.appendChild(p);
      q('#mkMigrationClose').onclick=()=>{p.hidden=true;q('#mkBackupPassword').value='';};
      q('#mkCreateBackup').onclick=async()=>{const st=q('#mkMigrationStatus');try{const text=await createBackup(q('#mkBackupPassword').value);const saved=await download(text,`Mukorob-App-Backup-${new Date().toISOString().replace(/[:.]/g,'-')}.mkb.json`);st.textContent=saved===false?'Save cancelled.':'Encrypted backup created. Store it securely outside the browser.';}catch(e){st.textContent=e.message;}};
      const verify=document.createElement('input');
      verify.type='file';verify.hidden=true;verify.accept='.json';verify.id='mkVerifyFile';p.append(verify);
      q('#mkVerify').onclick=()=>verify.click();
      verify.onchange=async()=>{
        const file=verify.files[0],status=q('#mkMigrationStatus');
        if(!file)return;
        try{
          status.textContent='Checking backup…';
          const {decoded}=await inspectBackup(await file.text(),q('#mkBackupPassword').value);
          const total=Object.values(decoded).reduce((n,rows)=>n+rows.length,0);
          status.textContent='Decryption verified · '+decoded.users.length+' local users · '+total+' records. No data changed.';
        }catch(e){status.textContent=e.message;}finally{verify.value='';}
      };
      q('#mkChooseRestore').onclick=()=>q('#mkRestoreFile').click();
      q('#mkRestoreFile').onchange=async e=>{const f=e.target.files?.[0],st=q('#mkMigrationStatus');if(!f)return;const pass=q('#mkBackupPassword').value;if(!pass){st.textContent='Enter the backup password first.';e.target.value='';return;}if(!confirm('Restore this trusted Mukorob backup into the current browser? Continue?')){e.target.value='';return;}await doRestore(f,pass,st,false);e.target.value='';};
    }
    // Fresh installations show sign-in. Keep local owner creation hidden.
    const bootstrap=document.querySelector('#loginView');
    if(bootstrap&&!document.querySelector('#mkFirstRunRestore')){const wrap=document.createElement('details');wrap.id='mkFirstRunRestore';
      wrap.hidden=true;
      DB().getAll('users').then(users=>{wrap.hidden=users.length!==0;}).catch(()=>{});
      wrap.innerHTML=`<summary>Restore an encrypted backup</summary><div style="margin-top:18px;padding-top:14px;border-top:1px solid rgba(255,255,255,.12)"><strong>Already have a Mukorob installation?</strong><p class="hint">Only use a backup you trust. Matching records on this device will be replaced.</p><label>Backup password<input id="mkFirstRunPassword" type="password" autocomplete="new-password" placeholder="Your backup password"></label><button class="text-btn" id="mkFirstRunChoose">Restore existing Mukorob backup</button><input id="mkFirstRunFile" type="file" accept="application/json,.json" hidden><p class="error" id="mkFirstRunStatus" hidden></p></div>`;bootstrap.appendChild(wrap);q('#mkFirstRunChoose').onclick=()=>q('#mkFirstRunFile').click();q('#mkFirstRunFile').onchange=async e=>{const f=e.target.files?.[0],st=q('#mkFirstRunStatus');if(!f)return;st.hidden=false;await doRestore(f,q('#mkFirstRunPassword').value,st,true);e.target.value='';};}
  }
  function visibility(){const admin=APP()?.state?.auth?.user?.role==='superadmin',b=document.querySelector('#mkMigrationBtn'),p=document.querySelector('#mkMigrationPanel');if(b)b.style.display=admin?'inline-flex':'none';if(!admin&&p){p.hidden=true;q('#mkBackupPassword').value='';q('#mkMigrationStatus').textContent='';}}
  window.addEventListener('DOMContentLoaded',()=>{const t=setInterval(()=>{if(!window.MukorobApp)return;clearInterval(t);ensureUI();visibility();setInterval(visibility,1000);},25);});
})();
