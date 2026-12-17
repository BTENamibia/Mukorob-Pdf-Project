// Execute the deployed handler with a disposable directory. No real accounts or API calls.
import {stripTypeScriptTypes} from 'node:module';
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync('supabase/functions/mukorob-admin/index.ts','utf8').replace(/^import .*$/gm,'');
const tables={
 profiles:[{id:'owner',role:'superadmin',active:true,updated_at:'v1'},
  {id:'locked',role:'superadmin',active:false,updated_at:'v1'},
  {id:'employee',role:'staff',user_id:'user01',active:true,updated_at:'v1'}],
 organizations:[{id:'company',name:'Test',sector:null,status:'active'}],
 organization_members:[],mk_workspace_documents:[],audit_events:[]
};
const resets=[];
let handler,caller,failingTable;
const logs=[];
const client={
 auth:{getUser:async()=>({data:{user:caller?{id:caller}:null}}),admin:{createUser:async()=>({data:{user:{id:'added-user'}}}),updateUserById:async id=>{resets.push(id);return {};}}},
 from(name){
  const filters=[];
  let fields,added,deleting;
  return {
   select(){return this},eq(k,v){filters.push(r=>r[k]===v);return this},is(k,v){return this.eq(k,v)},
   ilike(k,v){return this.eq(k,v)},limit(){return this},
   delete(){deleting=true;return this},
   update(values){fields=values;return this},insert(values){added=values;return this},
   result(){
    let rows=tables[name].filter(r=>filters.every(f=>f(r)));
    if(added){rows=[{id:'created',...added}];tables[name].push(rows[0]);}
    if(fields)for(const row of rows)Object.assign(row,fields);
    if(deleting)tables[name]=tables[name].filter(r=>!rows.includes(r));
    return rows;
   },
   single(){const data=this.result();return data.length===1?{data:data[0]}:{error:{code:'PGRST116'}}},
   maybeSingle(){return {data:this.result()[0]||null}},
   then(resolve){
    if(name===failingTable)return resolve({error:{code:'XX001',message:'Internal DB details'}});
    const data=this.result();resolve({data,count:data.length});
   }
  };
 }
};
vm.runInNewContext(stripTypeScriptTypes(source),{createClient:()=>client,console:{error:(...args)=>logs.push(args)},Response,Deno:{env:{get:()=>''},serve:fn=>handler=fn}});
const send=async(id,body,origin='https://btenamibia.github.io',method='POST')=>{
 caller=id;
 const headers={Origin:origin};
 if(id)headers.Authorization='Bearer demo';
 return handler(new Request('https://test.invalid/',{method,headers,body:method==='POST'?JSON.stringify(body):undefined}));
};
const call=async(id,body)=>(await (await send(id,body)).json()).ok===true;
const profile={profileId:'employee',updatedAt:'v1'};
const reset={...profile,action:'reset_user_password',password:'synthetic-only-demo'};
const company={action:'update_company',organizationId:'company',name:'Edited',sector:'Test',status:'suspended',previousSector:null,previousStatus:'active',previousName:'Test'};
const user={...profile,action:'update_user',role:'org_admin',active:false,fullName:'Changed'};
const access={...profile,action:'set_membership',organizationId:'company',active:true};
for(const command of [user,company,reset,access]){
 for(const id of [null,'employee','locked'])assert.equal(await call(id,command),false);
}
assert.equal(tables.audit_events.length,0);
for(const profileId of ['owner','locked'])assert.equal(await call('owner',{...reset,profileId}),false);
assert.equal(await call('owner',{...user,role:'superadmin'}),false);
assert.equal(await call('owner',{...reset,updatedAt:'stale'}),false);
assert.equal(await call('owner',reset),true);
assert.deepEqual(resets,['employee']);
assert.equal(await call('owner',access),true);
assert.equal(Object.keys(tables.organization_members[0].permissions).length,0);
assert.equal(await call('owner',{...access,active:false,memberId:'created'}),true);
assert.equal(tables.organization_members[0].active,false);
assert.equal(await call('owner',company),true);
assert.equal(await call('owner',company),false);
assert.equal(await call('owner',{...access,memberId:'created'}),false);
assert.equal(await call('owner',user),true);
assert.equal(tables.profiles[2].active,false);
assert.equal(await call('owner',reset),false);
assert.equal(await call('owner',{action:'create_company',name:'New office'}),true);
assert.equal(tables.organizations.at(-1).trial_end,null);
assert.equal(tables.profiles[0].role,'superadmin');
assert.equal(tables.audit_events.length,6);
assert(!JSON.stringify(tables.audit_events).includes(reset.password));
for(const origin of ['https://btenamibia.github.io','http://127.0.0.1:8787','http://localhost:4173','https://appassets.androidplatform.net']){
 const preflight=await send(null,null,origin,'OPTIONS');
 assert.equal(preflight.status,204);
 assert.equal(preflight.headers.get('Vary'),'Origin');
 assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);
}
for(const origin of ['https://btenamibia.github.io.example.org','null','http://localhost:8000']){
 for(const method of ['OPTIONS','POST']){
  const denied=await send('owner',{action:'create_company',name:'Unauthorized'},origin,method);
  assert.equal(denied.status,403);
  assert(!denied.headers.has('Access-Control-Allow-Origin'));
  assert.equal(denied.headers.get('Vary'),'Origin');
 }
}
assert.equal((await send(null,company)).status,401);
assert.equal((await send('locked',company)).status,403);
assert.equal((await send('owner',reset)).status,409);
const create={action:'create_user',userId:'newuser',fullName:'Example',organizationId:'created',role:'staff',password:'fixture-user-123'};
const bootstrap={...create,action:'bootstrap_superadmin',bootstrapToken:'fixture'};
const currentReset={...reset,updatedAt:tables.profiles[2].updated_at};
for(const body of [create,bootstrap,currentReset]){
 for(const password of ['12345678','X'.repeat(73),123456789012]){
  assert.equal((await send('owner',{...body,password})).status,400);
 }
}
assert.equal((await send(null,bootstrap)).status,409);
const department='40000000-0000-4000-8000-000000000000';
for(const permissions of [null,[],false,{superadmin:true},{open:'true'},{edit:{}},{workspace_departments:true},
 {workspace_departments:['not-a-uuid']},{workspace_departments:[department,23]},JSON.parse('{"__proto__":true}')]){
 assert.equal((await send('owner',{...create,permissions})).status,400);
}
assert.equal(tables.profiles.length,3);
assert.equal(await call('owner',{...create,permissions:{open:true,recentDelete:false,workspace_read:true,workspace_departments:[department]}}),true);
const remove={action:'delete_company',organizationId:'company'};
for(const organizationId of ['company','created']){
 const denied=await send('owner',{...remove,organizationId});
 assert.equal(denied.status,409);
 assert.match((await denied.json()).error,/Suspend/);
}
tables.organizations.push({id:'empty',name:'Old'});
const empty={...remove,organizationId:'empty'};
tables.mk_workspace_documents.push({id:'old-doc',organization_id:'empty'});
assert.equal((await send('owner',empty)).status,409);
assert.equal(tables.organizations.length,3);
tables.mk_workspace_documents.length=0;
failingTable='mk_workspace_documents';
const failed=await send('owner',empty);
assert.equal(failed.status,500);
assert.doesNotMatch(await failed.text(),/XX001|Internal DB details/);
assert.equal(tables.organizations.length,3);
failingTable='audit_events';
const removed=await send('owner',empty);
assert.equal(removed.status,200);
assert.deepEqual(await removed.json(),{ok:true,organizationId:'empty',auditWarning:true});
assert.equal(tables.organizations.length,2);
assert.equal((await (await send('owner',currentReset)).json()).auditWarning,true);
assert(logs.some(([msg,code])=>msg.includes('audit')&&code==='XX001'));
assert(!JSON.stringify(logs).includes('Internal DB details'));
console.log('Central admin passed permissions, origin, password, audit, membership, history, status and error checks.');
