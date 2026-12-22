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
  if(!me?.uid||!["staff","patient"].includes(me.kind)||!ID.test(me.clinic||"")||!ID.test(me.recordId||""))deny(403,"An individual clinic account is required.");
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["appointment","confirm"].includes(k))||!ID.test(body.appointment||""))deny(400,"Appointment identifier required.");
  if(!config.clinics.has(me.clinic))deny(403,"Video pilot is not enabled at this clinic.");
  const [clinic,a]=await Promise.all([read("clinics",me.clinic),read("appointments",body.appointment)]);
  if(!clinic||clinic.access?.status==="Suspended")deny(403,"Clinic access unavailable.");
  if(!a||a.clinic!==me.clinic||!ID.test(a.patient||"")||!patientAllowed(config,a.patient)||!active.has(a.status)||a.mode!=="Telehealth")deny(404,"Eligible pilot appointment not found.");
  const pat=await read("patients",a.patient);
  if(!pat||pat.clinic!==me.clinic)deny(404,"Eligible appointment not found.");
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
  const matches=(await store.query("records",[["coll","staff"],["clinic",me.clinic]])).flatMap(r=>{try{return [JSON.parse(r.data)]}catch{return []}}).filter(s=>s.clinic===me.clinic&&s.name===a.provider&&provider(s)&&s.access?.status!=="Suspended"&&ID.test(s.id||""));
  if(matches.length!==1)deny(403,"Assign the appointment to one uniquely identifiable active clinician.");
  const staff=matches[0];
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
  if((action==="start"||action==="end")&&me.kind!=="staff")deny(403,"Only the scheduled clinician can open or end the room.");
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
      r.state="open";await writeRoom(ctx.roomId,r);
    }catch(e){
      await writeRoom(ctx.roomId,{...r,state:"failed"}).catch(()=>{});
      throw e;
    }
  }
  if(!validRoom(r,ctx,now))deny(409,r?"Video room is unavailable or has ended. Contact the clinic.":"Waiting for your clinician to start the video room.");
  if(action==="join"&&me.kind!=="patient")deny(403,"Use the clinician start action.");
  const identity=me.kind==="staff"?r.providerIdentity:r.patientIdentity;
  const token=signLiveKitToken(config,identity,{room:r.room,roomJoin:true,canPublish:true,canSubscribe:true,canPublishData:false,canPublishSources:["camera","microphone"]},now);
  // Tokens are in-memory responses only. No real names, DOB, clinical data,
  // patient IDs or encounter metadata are sent to the media service.
  return {status:"ready",pilot:true,url:config.url,token,expiresIn:60,role:me.kind==="staff"?"clinician":"patient"};
}
