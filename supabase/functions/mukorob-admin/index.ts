import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", {headers:cors});
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") || "";
    const body = await req.json();

    // One-time bootstrap for the pre-Supabase local Super Admin.
    if (body.action === "bootstrap_superadmin") {
      const token = String(body.bootstrapToken || "");
      const userId = String(body.userId || "").trim().toLowerCase();
      const fullName = String(body.fullName || "Super Admin").trim();
      const password = String(body.password || "");
      if (!token || !/^[a-z0-9._-]{3,32}$/.test(userId) || password.length < 8) throw new Error("Invalid Super Admin bootstrap details.");
      const admin = createClient(url, service);
      const {count:profileCount,error:countErr} = await admin.from("profiles").select("id",{count:"exact",head:true});
      if (countErr) throw countErr;
      if ((profileCount || 0) > 0) throw new Error("Central identity is already initialized.");
      const {data:claim,error:claimErr} = await admin.from("central_bootstrap").update({used_at:new Date().toISOString()}).is("used_at",null).select("token_hash").maybeSingle();
      if (claimErr) throw claimErr;
      if (!claim?.token_hash) throw new Error("Central bootstrap token is invalid or already used.");
      const {data:valid,error:validErr} = await admin.rpc("mukorob_verify_bootstrap_token",{provided_token:token,stored_hash:claim.token_hash});
      if (validErr || valid !== true) { await admin.from("central_bootstrap").update({used_at:null}).eq("id",true); throw new Error("Central bootstrap token is invalid."); }
      const email = userId + "@users.mukorob.app";
      const {data:created,error:createErr} = await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{mukorob_user_id:userId,full_name:fullName}});
      if (createErr) { await admin.from("central_bootstrap").update({used_at:null}).eq("id",true); throw createErr; }
      const {error:pErr}=await admin.from("profiles").insert({id:created.user.id,user_id:userId,full_name:fullName,role:"superadmin",active:true});
      if(pErr){await admin.auth.admin.deleteUser(created.user.id);await admin.from("central_bootstrap").update({used_at:null}).eq("id",true);throw pErr;}
      return new Response(JSON.stringify({ok:true,userId}),{headers:{...cors,"Content-Type":"application/json"}});
    }

    if (!authHeader.startsWith("Bearer ")) throw new Error("Missing authorization.");

    const userClient = createClient(url, anon, {global:{headers:{Authorization:authHeader}}});
    const {data:{user:caller},error:callerErr} = await userClient.auth.getUser();
    if (callerErr || !caller) throw new Error("Unauthorized.");

    const admin = createClient(url, service);
    const {data:profile} = await admin.from("profiles").select("role,active").eq("id",caller.id).maybeSingle();
    if (!profile?.active || profile.role !== "superadmin") throw new Error("Super Admin permission required.");

    const accountActions = ["update_user", "reset_user_password", "set_membership"];
    const reply = (data: object) => new Response(JSON.stringify({ok:true,...data}), {headers:{...cors,"Content-Type":"application/json"}});
    const audit = async (action: string, details: object, organization_id: string|null = null) => {
      const {error} = await admin.from("audit_events").insert({action,user_id:caller.id,organization_id,details});
      if(error) console.error("Administrative audit insert failed",error.code);
    };
    if(accountActions.includes(body.action)){
      const targetId=String(body.profileId||"");
      if(!targetId || targetId===caller.id) throw Error("Select a different account.");
      const {data:target,error}=await admin.from("profiles").select("id,user_id,role,active,updated_at").eq("id",targetId).single();
      if(error||!target||target.role==="superadmin")throw Error("Select a staff or company administrator account.");
      if(!body.updatedAt||body.updatedAt!==target.updated_at)throw Error("Account changed. Refresh the directory.");
      const details={target_user_id:target.user_id};
      if(body.action==="reset_user_password"){
        if(typeof body.password!=="string"||body.password.length<12||body.password.length>72)throw Error("Choose a password of 12 to 72 characters.");
        const {error:resetError}=await admin.auth.admin.updateUserById(target.id,{password:body.password});
        if(resetError)throw Error("Password reset failed. Check password requirements.");
        await audit("central-password-reset",details);
        return reply({});
      }
      if(body.action==="update_user"){
        const full_name=String(body.fullName||"").trim();
        if(!full_name||full_name.length>100||typeof body.active!=="boolean"||
          !(["staff","org_admin"].includes(body.role)||(body.role==="admin"&&target.role==="admin")))throw Error("Check name, role and status.");
        const {error:updateError}=await admin.from("profiles").update({
          full_name,role:body.role,active:body.active,updated_at:new Date().toISOString()
        }).eq("id",target.id).eq("role",target.role).eq("updated_at",target.updated_at).select("id").single();
        if(updateError)throw Error("Account changed or unavailable. Refresh the directory.");
        await audit("central-account-updated",{...details,role:body.role,active:body.active});
        return reply({});
      }
      const orgId=String(body.organizationId||"");
      if(!orgId||typeof body.active!=="boolean")throw Error("Select a company and access status.");
      const {data:org,error:orgError}=await admin.from("organizations").select("id,status").eq("id",orgId).single();
      if(orgError||!org||(body.active&&org.status!=="active"))throw Error("Select an active company before granting access.");
      const {data:member,error:memberError}=await admin.from("organization_members")
        .select("id,active").eq("user_id",target.id).eq("organization_id",org.id).maybeSingle();
      if(memberError||(!member&&!body.active)||member?.active===body.active||
        (member?.id||null)!==(body.memberId||null))throw Error("Membership changed. Refresh the directory.");
      const change=member
        ? admin.from("organization_members").update({active:body.active}).eq("id",member.id).eq("active",member.active)
        : admin.from("organization_members").insert({organization_id:org.id,user_id:target.id,active:true,permissions:{}});
      const {error:grantError}=await change.select("id").single();
      if(grantError)throw Error("Unable to change membership. Refresh and check the current assignment.");
      await audit("central-membership-updated",{...details,active:body.active},org.id);
      return reply({});
    }
    if(body.action==="update_company"){
      const name=String(body.name||"").trim(),sector=String(body.sector||"").trim()||"General";
      if(!body.organizationId||!body.previousName||name.length<2||name.length>120||sector.length>100||
        !["active","suspended","expired"].includes(body.status))throw Error("Check the company details.");
      let query=admin.from("organizations").update({name,sector,status:body.status})
        .eq("id",body.organizationId).eq("name",body.previousName).eq("status",body.previousStatus);
      query=body.previousSector==null?query.is("sector",null):query.eq("sector",body.previousSector);
      const {error}=await query.select("id").single();
      if(error)throw Error("Company changed or name already in use. Refresh companies.");
      await audit("central-company-updated",{status:body.status},body.organizationId);
      return reply({});
    }

    if (!["create_user","create_company","delete_company","list_companies"].includes(body.action)) throw new Error("Unsupported action.");

    if (body.action === "list_companies") {
      const {data:companies,error} = await admin.from("organizations").select("id,name,sector,status,trial_start,trial_end,created_at").order("name");
      if (error) throw error;
      return new Response(JSON.stringify({ok:true,companies:companies||[]}),{headers:{...cors,"Content-Type":"application/json"}});
    }

    if (body.action === "create_company") {
      const name=String(body.name||"").trim();
      const sector=String(body.sector||"General").trim() || "General";
      if(name.length<2 || name.length>120) throw new Error("Company name must be between 2 and 120 characters.");
      const {data:existing,error:existingErr}=await admin.from("organizations").select("id").ilike("name",name).limit(1);
      if(existingErr) throw existingErr;
      if(existing?.length) throw new Error("A company with that name already exists.");
      const now=new Date();
      // Free Testing Mode has no automatic company expiry.
      const {data:org,error}=await admin.from("organizations").insert({name,sector,status:"active",trial_start:now.toISOString(),trial_end:null}).select("id,name,sector,status,trial_start,trial_end,created_at").single();
      if(error) throw error;
      const {error:auditErr}=await admin.from("audit_events").insert({organization_id:org.id,user_id:caller.id,action:"company-created",details:{organization:org.name}});
      if(auditErr) console.error("Company audit event could not be recorded",auditErr);
      return new Response(JSON.stringify({ok:true,company:org}),{headers:{...cors,"Content-Type":"application/json"}});
    }

    if (body.action === "delete_company") {
      const organizationId=String(body.organizationId||"");
      if(!organizationId) throw new Error("Company is required.");
      const {data:members,error:mErr}=await admin.from("organization_members").select("id").eq("organization_id",organizationId).eq("active",true).limit(1);
      if(mErr) throw mErr;
      if((members||[]).length) throw new Error("This company still has active users. Reassign or remove its users before deleting it.");
      const {data:org,error:oErr}=await admin.from("organizations").select("id,name").eq("id",organizationId).maybeSingle();
      if(oErr || !org) throw new Error("Company not found.");
      const {error:dErr}=await admin.from("organizations").delete().eq("id",organizationId);
      if(dErr) throw dErr;
      const {error:auditErr}=await admin.from("audit_events").insert({organization_id:null,user_id:caller.id,action:"company-deleted",details:{organization_id:organizationId,organization:org.name}});
      if(auditErr) console.error("Company deletion audit event could not be recorded",auditErr);
      return new Response(JSON.stringify({ok:true,organizationId}),{headers:{...cors,"Content-Type":"application/json"}});
    }
    const userId = String(body.userId || "").trim().toLowerCase();
    const fullName = String(body.fullName || "").trim();
    const password = String(body.password || "");
    const organizationId = String(body.organizationId || "");
    const role = ["staff","org_admin"].includes(String(body.role||"staff")) ? String(body.role||"staff") : "staff";
    const permissions = body.permissions && typeof body.permissions === "object" ? body.permissions : {};
    // Company administrators also receive only the permissions explicitly granted.
    if (!/^[a-z0-9._-]{3,32}$/.test(userId)) throw new Error("Invalid user ID.");
    if (password.length < 8) throw new Error("Temporary password must be at least 8 characters.");
    if (!organizationId) throw new Error("Company is required.");

    const email = userId + "@users.mukorob.app";
    const {data:org,error:orgErr} = await admin.from("organizations").select("id,name,status,trial_end").eq("id",organizationId).maybeSingle();
    if (orgErr || !org) throw new Error("Company not found.");
    if (org.status !== "active") throw new Error("Company is not active.");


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

    const {error:auditErr}=await admin.from("audit_events").insert({
      organization_id:organizationId,user_id:caller.id,action:"central-user-created",
      details:{target_user_id:userId,organization:org.name}
    });
    if(auditErr) console.error("Central user creation audit event could not be recorded",auditErr);

    return new Response(JSON.stringify({ok:true,userId,organizationName:org.name}),{headers:{...cors,"Content-Type":"application/json"}});
  } catch (e) {
    return new Response(JSON.stringify({error:e?.message || "Request failed"}),{status:400,headers:{...cors,"Content-Type":"application/json"}});
  }
});