import {test,expect} from './browser-fixtures.mjs';
test('Older eight-store version 3 profiles retain their records and receive library guidance',async({page})=>{
 const base=process.env.MUKOROB_BASE_URL||'http://127.0.0.1:4173';
 await page.goto(new URL('./VERSION.txt',base.endsWith('/')?base:base+'/').href);
 await page.evaluate(()=>new Promise((resolve,reject)=>{
   const request=indexedDB.open('mukorob-pdf',3);
   request.onerror=()=>reject(request.error);
   request.onupgradeneeded=()=>{
     const db=request.result;
     for(const [name,keyPath] of Object.entries({settings:'key',recent:'hash',annotations:'hash',users:'id',recent_scoped:'id',annotations_scoped:'id',drafts:'id',audit:'id'})){
       const store=db.createObjectStore(name,{keyPath,autoIncrement:name==='audit'});
       if(name==='drafts')store.put({id:'legacy-draft',text:'Retained'});
       if(name==='users')store.put({id:'old-owner',role:'superadmin'});
     }
   };
   request.onsuccess=()=>{request.result.close();resolve();};
 }));
 await page.goto(base);
 await page.waitForFunction(()=>window.MukorobApp?.db);
 const result=await page.evaluate(async()=>{
   const {db,state}=window.MukorobApp;
   state.auth.user=await db.get('users','old-owner');
   await openSavedDocuments();
   return [(await db.stores()).length,(await db.get('drafts','legacy-draft')).text];
 });
 expect(result).toEqual([8,'Retained']);
 await expect(page.getByText(/older profile needs a library upgrade/)).toBeVisible();
});
