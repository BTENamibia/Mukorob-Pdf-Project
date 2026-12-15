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
 organization_members:[],audit_events:[]
};
const resets=[];
let handler,caller;
const client={
 auth:{getUser:async()=>({data:{user:caller?{id:caller}:null}}),admin:{updateUserById:async id=>{resets.push(id);return {};}}},
 from(name){
  const filters=[];
  let fields,added;
  return {
   select(){return this},eq(k,v){filters.push(r=>r[k]===v);return this},is(k,v){return this.eq(k,v)},
   ilike(k,v){return this.eq(k,v)},limit(){return this},
   update(values){fields=values;return this},insert(values){added=values;return this},
   result(){
    let rows=tables[name].filter(r=>filters.every(f=>f(r)));
    if(added){rows=[{id:'created',...added}];tables[name].push(rows[0]);}
    if(fields)for(const row of rows)Object.assign(row,fields);
    return rows;
   },
   single(){const data=this.result();return data.length===1?{data:data[0]}:{error:Error('Missing')}},
   maybeSingle(){return {data:this.result()[0]||null}},
   then(resolve){resolve({data:this.result()})}
  };
 }
};
vm.runInNewContext(stripTypeScriptTypes(source),{createClient:()=>client,console,Response,Deno:{env:{get:()=>''},serve:fn=>handler=fn}});
const call=async(id,body)=>{
 caller=id;
 const res=await handler(new Request('https://test.invalid/',{method:'POST',headers:{Authorization:'Bearer demo'},body:JSON.stringify(body)}));
 return (await res.json()).ok===true;
};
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
console.log('Central administration passed with synthetic users, memberships, company status, password reset, role guards and audit checks.');
