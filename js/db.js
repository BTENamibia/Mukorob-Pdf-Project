/* Mukorob PDF — local-first IndexedDB layer. */
const MukorobDB = (() => {
  const DB_NAME = 'mukorob-pdf';
  // v0.7.x expands the schema without deleting or replacing existing stores.
  // Existing v0.5/v0.6/v0.7 user data remains in place during upgrade.
  const DB_VERSION = 3;
  let dbPromise = null;

  const STORE_DEFS = {
    settings: { keyPath: 'key' },
    recent: { keyPath: 'hash' },
    annotations: { keyPath: 'hash' },
    users: { keyPath: 'id' },
    recent_scoped: { keyPath: 'id' },
    annotations_scoped: { keyPath: 'id' },
    drafts: { keyPath: 'id' },
    audit: { keyPath: 'id', autoIncrement: true },
    'audit-log': { keyPath: 'auditId' },
    'user-documents': { keyPath: 'docId' },
    'document-shares': { keyPath: 'shareId' }
  };

  function ensureStores(db) {
    for (const [name, options] of Object.entries(STORE_DEFS)) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, options);
    }
  }

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => ensureStores(req.result);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
      req.onblocked = () => console.warn('[MukorobDB] Database upgrade is blocked by another open tab.');
    });
    return dbPromise;
  }

  async function tx(store, mode) {
    const db = await open();
    if (!db.objectStoreNames.contains(store)) throw new Error(`Unknown Mukorob store: ${store}`);
    return db.transaction(store, mode).objectStore(store);
  }

  async function get(store, key) {
    const s = await tx(store, 'readonly');
    return new Promise((resolve, reject) => {
      const r = s.get(key);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error);
    });
  }

  async function getAll(store) {
    const s = await tx(store, 'readonly');
    return new Promise((resolve, reject) => {
      const r = s.getAll();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => reject(r.error);
    });
  }

  async function put(store, value) {
    const s = await tx(store, 'readwrite');
    return new Promise((resolve, reject) => {
      const r = s.put(value);
      s.transaction.oncomplete = () => resolve(true);
      s.transaction.onabort = () => reject(s.transaction.error || new Error('Local write was aborted.'));
      s.transaction.onerror = () => reject(s.transaction.error || r.error);
      r.onerror = () => reject(r.error);
    });
  }

  async function del(store, key) {
    const s = await tx(store, 'readwrite');
    return new Promise((resolve, reject) => {
      const r = s.delete(key);
      s.transaction.oncomplete = () => resolve(true);
      s.transaction.onabort = () => reject(s.transaction.error || new Error('Local write was aborted.'));
      s.transaction.onerror = () => reject(s.transaction.error || r.error);
      r.onerror = () => reject(r.error);
    });
  }

  async function stores() {
    const db = await open();
    return Array.from(db.objectStoreNames);
  }

  // Read a consistent snapshot even when an autosave is pending in another tab.
  async function snapshot() {
    const db=await open();
    const names=Array.from(db.objectStoreNames);
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(names,'readonly');
      const rows=Object.create(null);
      tx.oncomplete=()=>resolve(rows);
      tx.onabort=()=>reject(tx.error||Error('Backup was interrupted.'));
      for(const name of names){
        const req=tx.objectStore(name).getAll();
        req.onsuccess=()=>{rows[name]=req.result;};
      }
    });
  }

  async function importSnapshot(data,firstRun,authorized) {
    const db=await open();
    const names=Object.keys(data);
    if(!names.includes('users')||names.some(name=>!db.objectStoreNames.contains(name)||!Array.isArray(data[name])))
      throw Error('Backup stores are incompatible. No records imported.');
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(names,'readwrite');
      const counts=Object.create(null);
      let reason;
      tx.oncomplete=()=>resolve(counts);
      tx.onabort=()=>reject(reason||Error('Restore failed. No records imported. Check device storage.'));
      const check=tx.objectStore('users').count();
      check.onsuccess=()=>{
        try{
          if(!authorized()||(firstRun&&check.result!==0))throw Error('Account state changed. Reopen migration.');
          for(const name of names){
            const store=tx.objectStore(name);
            for(const item of data[name])store.put(item);
            counts[name]=data[name].length;
          }
        }catch(error){reason=error;tx.abort();}
      };
    });
  }
  return { get, getAll, put, del, stores, snapshot, importSnapshot };
})();
