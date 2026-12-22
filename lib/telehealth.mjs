// Self-hosted LiveKit video visits. Off by default; turned on per clinic by allowlist
// (EDGE_TELEHEALTH_TEST_CLINICS) and per patient (EDGE_TELEHEALTH_TEST_PATIENTS, or "*"
// for every patient of an allowed clinic). Patients join from the portal or from a direct
// appointment-bound visit link (date of birth checked). No group sessions or recording.
import crypto from "node:crypto";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";

const deny=(status,message)=>{throw new HttpError(status,message)};
const ID=/^[A-Za-z0-9_-]{1,120}$/;
const active=new Set(["Scheduled","Checked in","In room"]);
const provider=s=>s&&(["Clinician","Supervisor"].includes(s.role)||(s.role==="Subadministrator"&&s.isProvider===true));
const hash=x=>crypto.createHash("sha256").update(x).digest("hex");
const uuid=()=>crypto.randomUUID();
const list=s=>new Set(String(s||"").split(",").map(x=>x.trim()).filter(x=>ID.test(x)||x==="*"));
// "*" in the patient allowlist means every patient of an allowed clinic.
export const patientAllowed=(config,id)=>Boolean(config&&(config.patients.has("*")||config.patients.has(id)));
const read=async (coll,id)=>{
  const d=await store.get("records",coll+"__"+id);
  if(!d||d.coll!==coll)return null;
  try{const x=JSON.parse(d.data);return x.id===id?x:null}catch{return null}
};
const stateFields=r=>Object.fromEntries(Object.entries(r).filter(([k])=>k!=="_id"));
const ROOM_COLLECTION="telehealthPilotRooms";
const SETTINGS_COLLECTION="telehealthClinicSettings";
const normalized=x=>String(x||"").trim().toLowerCase();
const modes=new Set(["configured","disabled","live"]);
const staffAt=async clinic=>(await store.query("records",[["coll","staff"],["clinic",clinic]])).flatMap(r=>{try{return [JSON.parse(r.data)]}catch{return []}}).filter(s=>s.clinic===clinic);
const activeProvider=s=>provider(s)&&s.access?.status!=="Suspended"&&ID.test(s.id||"");
const activeRoster=(clinic,name)=>(clinic.scheduling?.providers||[]).filter(p=>normalized(p.name)===normalized(name));
function adminAssignment(clinic,staff,saved){
  if(!saved?.adminUid||!saved.adminEmail||!saved.adminProvider)return null;
  const name=saved.adminProvider, roster=activeRoster(clinic,name);
  if(roster.length!==1||!roster[0].active||roster[0].name!==name)return null;
  const matches=staff.filter(s=>normalized(s.name)===normalized(name));
  // The owner cannot take over a different employee's provider identity, even
  // if that employee is suspended or has a similarly spelled name.
  if(matches.length){
    if(matches.length!==1||!activeProvider(matches[0])||matches[0].name!==name||normalized(matches[0].email)!==saved.adminEmail)return null;
    return matches[0];
  }
  return {id:"admin-"+hash(saved.adminUid).slice(0,32),name,role:"Administrator"};
}
function effectiveMode(config,clinic,saved){
  if(!clinic||clinic.access?.status==="Suspended"||!config?.clinics.has(clinic.id))return "unavailable";
  if(saved?.mode==="disabled")return "disabled";
  return (saved?.mode==="live"&&saved.productionApproved==="true")||config.patients.has("*")?"live":"pilot";
}
export async function clinicVideoAvailability(config,clinicId,patientId=null){
  if(!config?.clinics.has(clinicId))return false;
  const [clinic,saved]=await Promise.all([read("clinics",clinicId),store.get(SETTINGS_COLLECTION,clinicId)]);
  const mode=effectiveMode(config,clinic,saved);
  return mode==="live"||(mode==="pilot"&&(!patientId||patientAllowed(config,patientId)));
}
export async function adminVideoClinics(me,config){
  if(me?.kind!=="admin"||me.role!=="Administrator"||!config)return [];
  const results=await Promise.all([...config.clinics].map(async id=>{
    const [clinic,saved,staff]=await Promise.all([read("clinics",id),store.get(SETTINGS_COLLECTION,id),staffAt(id)]);
    const mode=effectiveMode(config,clinic,saved);
    if(!["live","pilot"].includes(mode)||saved?.adminUid!==me.uid||saved.adminEmail!==normalized(me.email))return null;
    const own=adminAssignment(clinic,staff,saved);
    return own?{clinic:id,provider:own.name,mode}:null;
  }));
  return results.filter(Boolean);
}
export async function telehealthSettingsApi(me,method,params,body,options={}){
  if(!me?.uid||me.kind!=="admin"||me.role!=="Administrator")deny(403,"Organization administrator access required.");
  if(!["GET","POST"].includes(method))deny(405,"Method not allowed.");
  if(method==="POST"&&(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["clinic","mode","adminProvider","confirmLive","confirmProvider"].includes(k))))deny(400,"Invalid telehealth settings.");
  const id=method==="POST"?body.clinic:params?.get("clinic");
  if(!ID.test(id||""))deny(400,"Clinic identifier required.");
  const clinic=await read("clinics",id);
  if(!clinic)deny(404,"Clinic not found.");
  if(clinic.access?.status==="Suspended")deny(403,"Clinic access unavailable.");
  const config=pilotConfig(options.env||process.env,options.sdkAvailable===true);
  const [old,staff]=await Promise.all([store.get(SETTINGS_COLLECTION,id),staffAt(id)]);
  const available=Boolean(config?.clinics.has(id));
  const candidates=(clinic.scheduling?.providers||[]).filter(p=>typeof p.name==="string"&&p.name.length<=120&&adminAssignment(clinic,staff,{adminUid:me.uid,adminEmail:normalized(me.email),adminProvider:p.name})).map(p=>p.name);
  const summarize=saved=>({clinic:id,available,mode:saved?.mode||"configured",effectiveMode:effectiveMode(config,clinic,saved),adminProvider:saved?.adminUid===me.uid&&saved?.adminEmail===normalized(me.email)?saved.adminProvider||"":"",candidates,updatedAt:saved?.updatedAt||""});
  if(method==="GET")return summarize(old);
  if(!modes.has(body.mode)||typeof body.adminProvider!=="string"||body.adminProvider.length>120)deny(400,"Choose a valid telehealth mode and provider.");
  if(body.mode==="live"&&(!available||body.confirmLive!==true))deny(400,"Live video requires a configured clinic and explicit production approval.");
  if(body.adminProvider&&(!available||!candidates.includes(body.adminProvider)||body.confirmProvider!==true))deny(400,"Confirm your own active provider identity. A different staff member cannot be assigned.");
  const saved={clinic:id,mode:body.mode,adminUid:body.adminProvider?me.uid:"",adminEmail:body.adminProvider?normalized(me.email):"",adminProvider:body.adminProvider,updatedAt:new Date().toISOString(),updatedBy:me.uid,productionApproved:body.mode==="live"?"true":"false"};
  await store.commit([{coll:SETTINGS_COLLECTION,id,fields:saved}]);
  // Configuration and identity changes stop new admissions immediately. Close
  // existing rooms as well; report failures rather than promising revocation.
  let roomClosureFailures=0;
  if(old?.mode!==saved.mode||old?.adminProvider!==saved.adminProvider||old?.adminUid!==saved.adminUid){
    for(const r of await store.query(ROOM_COLLECTION,[["clinic",id]])){
      if(!["open","opening"].includes(r.state))continue;
      await writeRoom(r._id,{...r,state:"closed",endedAt:String(Date.now()),closedBy:me.uid});
      try{if(config)await roomService(config,"DeleteRoom",{room:r.room},options.fetch);else roomClosureFailures++}catch{roomClosureFailures++}
    }
  }
  return {...summarize(saved),roomClosureFailures,adminVideoClinics:await adminVideoClinics(me,config)};
}

// Explicit isolated test clinic and test patient allowlists. No user supplied URL,
// credentials, identity, room name, or privilege is accepted.
export function pilotConfig(env=process.env,sdkAvailable=false){
  if(env.EDGE_TELEHEALTH_PILOT!=="true"||!sdkAvailable)return null;
  const clinics=new Set([...list(env.EDGE_TELEHEALTH_TEST_CLINICS)].filter(x=>x!=="*")),patients=list(env.EDGE_TELEHEALTH_TEST_PATIENTS);
  const key=String(env.EDGE_LIVEKIT_KEY||""),secret=String(env.EDGE_LIVEKIT_SECRET||"");
  let url;
  try{url=new URL(env.EDGE_LIVEKIT_URL)}catch{return null}
  if(url.protocol!=="wss:"||url.username||url.password||url.pathname!=="/"||url.search||url.hash||!clinics.size||!patients.size||!key||secret.length<32)return null;
  return {url:url.origin,key,secret,clinics,patients};
}
const enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
export function signLiveKitToken(config,identity,grant,now=Date.now(),ttl=60){
  const sec=Math.floor(now/1000);
  const payload={iss:config.key,sub:identity,nbf:sec-5,exp:sec+ttl,video:grant};
  const bare=enc({alg:"HS256",typ:"JWT"})+"."+enc(payload);
  return bare+"."+crypto.createHmac("sha256",config.secret).update(bare).digest("base64url");
}
async function roomService(config,method,body,request=fetch){
  // Internal API token never returned to clients. Do not follow redirects.
  const t=signLiveKitToken(config,"edge-pilot-service",{roomCreate:true});
  try{
    const resp=await request(config.url.replace(/^wss:/,"https:")+"/twirp/livekit.RoomService/"+method,{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
      headers:{Authorization:"Bearer "+t,"Content-Type":"application/json"},body:JSON.stringify(body)
    });
    if(!resp.ok)deny(503,"Video service unavailable. Contact your administrator.");
    return await resp.json();
  }catch{deny(503,"Video service unavailable. Contact your administrator.")}
}
function withinWindow(a,c,now){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(a.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(a.time))return false;
  let parts;
  try{parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:c.scheduling?.timezone||"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));}catch{return false}
  // Same-local-day pilot; no overnight appointments. 15 minutes before start,
  // scheduled duration plus 30 minutes afterwards. Fail closed on bad dates.
  if(a.date!==parts.year+"-"+parts.month+"-"+parts.day)return false;
  const min=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  const d=Number(a.duration)||30;
  const local=Number(parts.hour)*60+Number(parts.minute),start=min(a.time);
  return Number.isInteger(d)&&d>=5&&d<=240&&local>=start-15&&local<=start+d+30;
}
async function access(me,body,config,now){
  const admin=me?.kind==="admin"&&me.role==="Administrator";
  if(!me?.uid||(!admin&&(!["staff","patient"].includes(me.kind)||!ID.test(me.clinic||"")||!ID.test(me.recordId||""))))deny(403,"An individual clinic account is required.");
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["appointment","confirm"].includes(k))||!ID.test(body.appointment||""))deny(400,"Appointment identifier required.");
  const a=await read("appointments",body.appointment);
  const id=admin?a?.clinic:me.clinic;
  if(!ID.test(id||"")||!config.clinics.has(id))deny(403,"Video visits are not enabled at this clinic.");
  const [clinic,saved]=await Promise.all([read("clinics",id),store.get(SETTINGS_COLLECTION,id)]);
  if(!clinic||clinic.access?.status==="Suspended")deny(403,"Clinic access unavailable.");
  const mode=effectiveMode(config,clinic,saved);
  if(!["live","pilot"].includes(mode))deny(403,"Video visits are disabled at this clinic.");
  if(!a||a.clinic!==id||!ID.test(a.patient||"")||!active.has(a.status)||a.mode!=="Telehealth")deny(404,"Eligible video appointment not found.");
  if(mode==="pilot"&&!patientAllowed(config,a.patient))deny(403,"Video access is restricted to configured test patients. Contact the clinic administrator.");
  const pat=await read("patients",a.patient);
  if(!pat||pat.clinic!==id)deny(404,"Eligible appointment not found.");
  // Portal users need an enabled portal; a direct visit link (date of birth checked
  // by the caller) is bound to this one appointment and needs no portal account.
  // Staff can start a visit for a patient with no portal account (they join by visit link).
  if(me.kind==="patient"&&!me.viaVisitLink){
    if(pat.portalAccess?.status!=="Enabled")deny(403,"An enabled patient portal account is required.");
    const override=pat.portalVisibility?.overrides?.appointments;
    if(override==="hide"||(override!=="allow"&&clinic.portalVisibility?.defaults?.appointments===false))deny(403,"Appointment access is disabled.");
  }
  if(me.kind==="patient"&&me.recordId!==pat.id)deny(404,"Eligible pilot appointment not found.");
  // Legacy scheduler stores a provider name. Require exactly one active
  // provider record with that name; ambiguity denies access.
  const roster=await staffAt(id);
  const matches=roster.filter(s=>s.name===a.provider&&activeProvider(s));
  const self=adminAssignment(clinic,roster,saved);
  const staff=matches.length===1?matches[0]:matches.length===0&&self?.name===a.provider?self:null;
  if(!staff)deny(403,"Assign the appointment to one uniquely identifiable active clinician.");
  if(admin&&(!self||self.id!==staff.id||self.name!==a.provider||saved.adminUid!==me.uid||saved.adminEmail!==normalized(me.email)))deny(403,"In Telehealth setup, link your own scheduled provider identity to this administrator account.");
  if(me.kind==="staff"&&(me.recordId!==staff.id||me.role!==staff.role))deny(403,"Only the scheduled clinician can open this visit.");
  if(!withinWindow(a,clinic,now))deny(403,"Video access opens 15 minutes before the scheduled visit, on the clinic's local date.");
  return {a,pat,staff,roomId:hash(JSON.stringify([clinic.id,a.id,pat.id,staff.id,a.date,a.time,a.duration,clinic.scheduling?.timezone||"America/Chicago"]))};
}
const writeRoom=(id,r,createOnly=false)=>store.commit([{coll:ROOM_COLLECTION,id,fields:stateFields(r),...(createOnly?{createOnly:true}:{})}]);
const sameRoom=(r,ctx)=>r&&r.appointment===ctx.a.id&&r.clinic===ctx.a.clinic&&r.patient===ctx.pat.id&&r.provider===ctx.staff.id;
const validRoom=(r,ctx,now)=>sameRoom(r,ctx)&&r.state==="open"&&Number(r.expiresAt)>now;

export async function telehealthApi(me,method,action,body,options={}){
  if(method!=="POST"||!["status","start","join","check","end"].includes(action))deny(404,"Not found.");
  if(!me?.uid)deny(401,"Sign in required.");
  const config=pilotConfig(options.env||process.env,options.sdkAvailable===true);
  if(!config)deny(503,"Live video pilot is not configured. Contact your clinic.");
  const now=options.now??Date.now();
  const ctx=await access(me,body,config,now);
  const clinician=me.kind==="staff"||me.kind==="admin";
  if((action==="start"||action==="end")&&!clinician)deny(403,"Only the scheduled clinician can open or end the room.");
  if(["start","join"].includes(action)&&body.confirm!==true)deny(400,"Confirm you are in a private place and agree to the video visit before joining.");
  let r=await store.get(ROOM_COLLECTION,ctx.roomId);
  if(action==="status")return {status:validRoom(r,ctx,now)?"ready":r?"closed":"waiting",pilot:true};
  if(action==="end"){
    if(!sameRoom(r,ctx))deny(404,"Video room not found.");
    if(r.state==="opening")deny(409,"Room opening is still in progress. Please retry.");
    // Close first to stop new grants even if LiveKit is temporarily unavailable.
    const ended={...r,state:"closed",endedAt:r.endedAt||String(now),closedBy:me.uid};
    await writeRoom(ctx.roomId,ended);
    await roomService(config,"DeleteRoom",{room:r.room},options.fetch);
    return {status:"closed"};
  }
  if(action==="check"){
    if(!validRoom(r,ctx,now))deny(403,"The video room is closed or expired.");
    return {status:"ready"};
  }
  if(action==="start"&&!r){
    r={room:"edge-"+uuid(),providerIdentity:"clinician-"+uuid(),patientIdentity:"patient-"+uuid(),appointment:ctx.a.id,clinic:ctx.a.clinic,patient:ctx.pat.id,provider:ctx.staff.id,openedBy:me.uid,openedAt:String(now),expiresAt:String(now+2*60*60*1000),state:"opening"};
    // Atomic create-only reservation across EHR replicas; never create two rooms.
    try{await writeRoom(ctx.roomId,r,true)}catch{deny(409,"A room is already being opened. Try again shortly.")}
    try{
      await roomService(config,"CreateRoom",{name:r.room,empty_timeout:120,departure_timeout:30,max_participants:2},options.fetch);
      const latest=await store.get(ROOM_COLLECTION,ctx.roomId);
      try{await access(me,body,config,now);if(latest?.state!=="opening")deny(403,"Video access changed during room creation.")}
      catch(e){await roomService(config,"DeleteRoom",{room:r.room},options.fetch).catch(()=>{});throw e}
      r.state="open";await writeRoom(ctx.roomId,r);
    }catch(e){
      await writeRoom(ctx.roomId,{...r,state:"failed"}).catch(()=>{});
      throw e;
    }
  }
  if(!validRoom(r,ctx,now))deny(409,r?"Video room is unavailable or has ended. Contact the clinic.":"Waiting for your clinician to start the video room.");
  if(action==="join"&&me.kind!=="patient")deny(403,"Use the clinician start action.");
  // Recheck rights after network calls and before issuing a new credential.
  const latestCtx=await access(me,body,config,now);
  const latestRoom=await store.get(ROOM_COLLECTION,ctx.roomId);
  if(latestCtx.roomId!==ctx.roomId||!validRoom(latestRoom,ctx,now))deny(403,"Video access changed. Reopen the appointment.");
  const identity=clinician?r.providerIdentity:r.patientIdentity;
  const token=signLiveKitToken(config,identity,{room:r.room,roomJoin:true,canPublish:true,canSubscribe:true,canPublishData:false,canPublishSources:["camera","microphone"]},now);
  // Tokens are in-memory responses only. No real names, DOB, clinical data,
  // patient IDs or encounter metadata are sent to the media service.
  return {status:"ready",pilot:true,url:config.url,token,expiresIn:60,role:clinician?"clinician":"patient"};
}
