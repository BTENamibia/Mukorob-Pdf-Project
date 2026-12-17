import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const origins = new Set([
  "https://btenamibia.github.io", "http://127.0.0.1:8787",
  "http://localhost:4173", "https://appassets.androidplatform.net"
]);
const flags = new Set([
  "open","print","download","edit","annotate","signature","stamp","organize","recentDelete",
  "workspace_read","workspace_publish","workspace_approve"
]);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

class RequestError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status=status; }
}
function checkPassword(value: unknown) {
  if(typeof value!=="string" || value.length<12 || value.length>72)
    throw new RequestError(400,"Choose a password of 12 to 72 characters.");
  return value;
}
function checkPermissions(value: unknown = {}) {
  // Request JSON has only plain objects, arrays, scalars and null.
  if(!value || typeof value!=="object" || Array.isArray(value) ||
    !Object.entries(value).every(([key,v])=>key==="workspace_departments"
      ? Array.isArray(v) && v.every(id=>typeof id==="string" && uuid.test(id))
      : flags.has(key) && typeof v==="boolean"))
    throw new RequestError(400,"Check the permission names and values.");
  return value;
}

Deno.serve(async (req) => {
  const origin=req.headers.get("Origin");
  const cors: Record<string,string> = {
    "Vary":"Origin",
    "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods":"POST, OPTIONS"
  };
  const json=(data:object,status=200)=>new Response(JSON.stringify(data),{
    status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}
  });
  if(origin!==null){
    if(!origins.has(origin))return json({error:"Origin not allowed."},403);
    cors["Access-Control-Allow-Origin"]=origin;
  }
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(req.method!=="POST")return json({error:"Use POST."},405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") || "";
    const body = await req.json().catch(()=>null);
    if(!body || typeof body!=="object" || Array.isArray(body) || typeof body.action!=="string")
      throw new RequestError(400,"Invalid request.");
    const admin=createClient(url,service);
    let auditWarning=false;
    const reply=(data:object)=>json({ok:true,...data,...(auditWarning?{auditWarning:true}:{})});
    const audit=async (user_id:string,action:string,details:object,organization_id:string|null=null):Promise<boolean>=>{
      try {
        const {error}=await admin.from("audit_events").insert({action,user_id,organization_id,details});
        if(!error)return true;
        console.error("Administrative audit insert failed",error.code||"unknown");
      } catch {
        console.error("Administrative audit insert failed","transport_error");
      }
      return false;
    };

    // One-time bootstrap for the pre-Supabase local Super Admin.
    if (body.action === "bootstrap_superadmin") {
      const token = String(body.bootstrapToken || "");
      const userId = String(body.userId || "").trim().toLowerCase();
      const fullName = String(body.fullName || "Super Admin").trim();
      const password = checkPassword(body.password);
      if (!token || !/^[a-z0-9._-]{3,32}$/.test(userId)) throw new RequestError(400,"Invalid Super Admin bootstrap details.");
      const {count:profileCount,error:countErr} = await admin.from("profiles").select("id",{count:"exact",head:true});
      if (countErr) throw countErr;
      if ((profileCount || 0) > 0) throw new RequestError(409,"Central identity is already initialized.");
      const {data:claim,error:claimErr} = await admin.from("central_bootstrap").update({used_at:new Date().toISOString()}).is("used_at",null).select("token_hash").maybeSingle();
      if (claimErr) throw claimErr;
      if (!claim?.token_hash) throw new RequestError(403,"Central bootstrap token is invalid or already used.");
      const {data:valid,error:validErr} = await admin.rpc("mukorob_verify_bootstrap_token",{provided_token:token,stored_hash:claim.token_hash});
      if (validErr || valid !== true) {
        await admin.from("central_bootstrap").update({used_at:null}).eq("id",true);
        if(validErr) throw validErr;
        throw new RequestError(403,"Central bootstrap token is invalid.");
      }
      const email = userId + "@users.mukorob.app";
      const {data:created,error:createErr} = await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{mukorob_user_id:userId,full_name:fullName}});
      if (createErr) { await admin.from("central_bootstrap").update({used_at:null}).eq("id",true); throw createErr; }
      const {error:pErr}=await admin.from("profiles").insert({id:created.user.id,user_id:userId,full_name:fullName,role:"superadmin",active:true});
      if(pErr){await admin.auth.admin.deleteUser(created.user.id);await admin.from("central_bootstrap").update({used_at:null}).eq("id",true);throw pErr;}
      auditWarning=!(await audit(created.user.id,"central-superadmin-activated",{}));
      return reply({userId});
    }

    if (!authHeader.startsWith("Bearer ")) throw new RequestError(401,"Missing authorization.");

    const userClient = createClient(url, anon, {global:{headers:{Authorization:authHeader}}});
    const {data:{user:caller},error:callerErr} = await userClient.auth.getUser();
    if (callerErr || !caller) throw new RequestError(401,"Unauthorized.");

    const {data:profile,error:profileError} = await admin.from("profiles").select("role,active").eq("id",caller.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.active || profile.role !== "superadmin") throw new RequestError(403,"Super Admin permission required.");

    const accountActions = ["update_user", "reset_user_password", "set_membership"];
    if(accountActions.includes(body.action)){
      const targetId=String(body.profileId||"");
      if(!targetId || targetId===caller.id) throw new RequestError(400,"Select a different account.");
      const {data:target,error}=await admin.from("profiles").select("id,user_id,role,active,updated_at").eq("id",targetId).single();
      if(error)throw error;
      if(!target||target.role==="superadmin")throw new RequestError(400,"Select a staff or company administrator account.");
      if(!body.updatedAt||body.updatedAt!==target.updated_at)throw new RequestError(409,"Account changed. Refresh the directory.");
      const details={target_user_id:target.user_id};
      if(body.action==="reset_user_password"){
        checkPassword(body.password);
        const {error:resetError}=await admin.auth.admin.updateUserById(target.id,{password:body.password});
        if(resetError)throw resetError;
        auditWarning=!(await audit(caller.id,"central-password-reset",details));
        return reply({});
      }
      if(body.action==="update_user"){
        const full_name=String(body.fullName||"").trim();
        if(!full_name||full_name.length>100||typeof body.active!=="boolean"||
          !(["staff","org_admin"].includes(body.role)||(body.role==="admin"&&target.role==="admin")))throw new RequestError(400,"Check name, role and status.");
        const {error:updateError}=await admin.from("profiles").update({
          full_name,role:body.role,active:body.active,updated_at:new Date().toISOString()
        }).eq("id",target.id).eq("role",target.role).eq("updated_at",target.updated_at).select("id").single();
        if(updateError)throw updateError;
        auditWarning=!(await audit(caller.id,"central-account-updated",{...details,role:body.role,active:body.active}));
        return reply({});
      }
      const orgId=String(body.organizationId||"");
      if(!orgId||typeof body.active!=="boolean")throw new RequestError(400,"Select a company and access status.");
      const {data:org,error:orgError}=await admin.from("organizations").select("id,status").eq("id",orgId).single();
      if(orgError)throw orgError;
      if(!org||(body.active&&org.status!=="active"))throw new RequestError(400,"Select an active company before granting access.");
      const {data:member,error:memberError}=await admin.from("organization_members")
        .select("id,active").eq("user_id",target.id).eq("organization_id",org.id).maybeSingle();
      if(memberError)throw memberError;
      if((!member&&!body.active)||member?.active===body.active||
        (member?.id||null)!==(body.memberId||null))throw new RequestError(409,"Membership changed. Refresh the directory.");
      const change=member
        ? admin.from("organization_members").update({active:body.active}).eq("id",member.id).eq("active",member.active)
        : admin.from("organization_members").insert({organization_id:org.id,user_id:target.id,active:true,permissions:{}});
      const {error:grantError}=await change.select("id").single();
      if(grantError)throw grantError;
      auditWarning=!(await audit(caller.id,"central-membership-updated",{...details,active:body.active},org.id));
      return reply({});
    }
    if(body.action==="update_company"){
      const name=String(body.name||"").trim(),sector=String(body.sector||"").trim()||"General";
      if(!body.organizationId||!body.previousName||name.length<2||name.length>120||sector.length>100||
        !["active","suspended","expired"].includes(body.status))throw new RequestError(400,"Check the company details.");
      let query=admin.from("organizations").update({name,sector,status:body.status})
        .eq("id",body.organizationId).eq("name",body.previousName).eq("status",body.previousStatus);
      query=body.previousSector==null?query.is("sector",null):query.eq("sector",body.previousSector);
      const {error}=await query.select("id").single();
      if(error)throw error;
      auditWarning=!(await audit(caller.id,"central-company-updated",{status:body.status},body.organizationId));
      return reply({});
    }

    if (!["create_user","create_company","delete_company","list_companies"].includes(body.action)) throw new RequestError(400,"Unsupported action.");

    if (body.action === "list_companies") {
      const {data:companies,error} = await admin.from("organizations").select("id,name,sector,status,trial_start,trial_end,created_at").order("name");
      if (error) throw error;
      return reply({companies:companies||[]});
    }

    if (body.action === "create_company") {
      const name=String(body.name||"").trim();
      const sector=String(body.sector||"General").trim() || "General";
      if(name.length<2 || name.length>120) throw new RequestError(400,"Company name must be between 2 and 120 characters.");
      const {data:existing,error:existingErr}=await admin.from("organizations").select("id").ilike("name",name).limit(1);
      if(existingErr) throw existingErr;
      if(existing?.length) throw new RequestError(409,"A company with that name already exists.");
      const now=new Date();
      // Free Testing Mode has no automatic company expiry.
      const {data:org,error}=await admin.from("organizations").insert({name,sector,status:"active",trial_start:now.toISOString(),trial_end:null}).select("id,name,sector,status,trial_start,trial_end,created_at").single();
      if(error) throw error;
      auditWarning=!(await audit(caller.id,"company-created",{organization:org.name},org.id));
      return reply({company:org});
    }

    if (body.action === "delete_company") {
      const organizationId=String(body.organizationId||"");
      if(!organizationId) throw new RequestError(400,"Company is required.");
      for(const table of ["organization_members","mk_workspace_documents"]){
        const {data,error}=await admin.from(table).select("id").eq("organization_id",organizationId).limit(1);
        if(error)throw error;
        if(!Array.isArray(data))throw new Error();
        if(data.length)throw new RequestError(409,"This company has membership or document history. Suspend the company instead.");
      }
      const {data:org,error}=await admin.from("organizations").delete().eq("id",organizationId).select("id,name").maybeSingle();
      if(error)throw error;
      if(!org)throw new RequestError(409,"Company unavailable. Refresh companies.");
      auditWarning=!(await audit(caller.id,"company-deleted",{organization_id:organizationId,organization:org.name}));
      return reply({organizationId});
    }
    const userId = String(body.userId || "").trim().toLowerCase();
    const fullName = String(body.fullName || "").trim();
    const password = checkPassword(body.password);
    const organizationId = String(body.organizationId || "");
    const role = ["staff","org_admin"].includes(String(body.role||"staff")) ? String(body.role||"staff") : "staff";
    const permissions = checkPermissions(body.permissions);
    // Company administrators also receive only the permissions explicitly granted.
    if (!/^[a-z0-9._-]{3,32}$/.test(userId)) throw new RequestError(400,"Invalid user ID.");
    if (!organizationId) throw new RequestError(400,"Company is required.");

    const email = userId + "@users.mukorob.app";
    const {data:org,error:orgErr} = await admin.from("organizations").select("id,name,status,trial_end").eq("id",organizationId).maybeSingle();
    if (orgErr) throw orgErr;
    if (!org) throw new RequestError(409,"Company not found.");
    if (org.status !== "active") throw new RequestError(409,"Company is not active.");


    const {data:created,error:createErr} = await admin.auth.admin.createUser({
      email,password,email_confirm:true,user_metadata:{mukorob_user_id:userId,full_name:fullName}
    });
    if (createErr) throw createErr;

    const {error:pErr} = await admin.from("profiles").insert({
      id:created.user.id,user_id:userId,full_name:fullName,role:role,active:true
    });
    if (pErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      throw pErr;
    }

    const {error:mErr} = await admin.from("organization_members").insert({
      organization_id:organizationId,user_id:created.user.id,permissions,active:true
    });
    if (mErr) {
      await admin.from("profiles").delete().eq("id",created.user.id);
      await admin.auth.admin.deleteUser(created.user.id);
      throw mErr;
    }

    auditWarning=!(await audit(caller.id,"central-user-created",{target_user_id:userId,organization:org.name},organizationId));
    return reply({userId,organizationName:org.name});
  } catch (e) {
    if(e instanceof RequestError)return json({error:e.message},e.status);
    const code=e && typeof e==="object" && "code" in e ? String(e.code) : "";
    if(["23503","23505","email_exists","user_already_exists","PGRST116"].includes(code))
      return json({error:"Record in use or changed. Refresh the directory."},409);
    if(["22P02","23514","weak_password","validation_failed"].includes(code))
      return json({error:"Check the submitted account or company details."},400);
    console.error("Administrative request failed",code||"unknown");
    return json({error:"Administration request failed. Try again later."},500);
  }
});
