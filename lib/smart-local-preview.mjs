// Local synthetic-only authorization exercise. NOT an OAuth authorization
// server, not advertised as SMART discovery, not usable with real patient data.
// A production service must use independently reviewed standards-compliant IdP.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { store } from "./store.mjs";
import { interoperabilityPreviewEnabled, previewPatientLogicalId, readPreviewChart, readScopedClinicalPreview } from "./interoperability-preview.mjs";
import { capabilityStatement, operationOutcome, serverResources, fhirReadSearch, RESOURCE_TYPES, PilotError } from "./fhir-read-preview.mjs";

const ROOT="/api/interoperability";
export const FHIR_ROOT=ROOT+"/fhir";
export const AUTH_ROOT=ROOT+"/smart-preview";
const ROLES=new Set(["Clinician","Supervisor","Subadministrator"]);
const ID=/^[A-Za-z0-9_-]{1,120}$/;
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const VERIFIER=/^[A-Za-z0-9._~-]{43,128}$/;
const ID_STRING=x=>typeof x==="string"&&ID.test(x);
const TOKEN_STRING=x=>typeof x==="string"&&TOKEN.test(x);
const CODE_TTL=60_000, TOKEN_TTL=300_000, LIMIT=256;
const hash=x=>createHash("sha256").update(x).digest("base64url");
const random=()=>randomBytes(32).toString("base64url");
const fail=(status,code,message)=>{throw new PilotError(status,code,message)};
const bad=message=>fail(400,"invalid_request",message);
const eq=(a,b)=> typeof a==="string"&&typeof b==="string"&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const exact=(body,required,optional=[])=>{
  if(!body || typeof body!=="object" || Array.isArray(body) ||
    required.some(k=>!Object.hasOwn(body,k)) ||
    Object.keys(body).some(k=>!required.includes(k)&&!optional.includes(k))) bad("Invalid request parameters.");
};
function loopbackURL(raw, originOnly=false) {
  try {
    if(typeof raw!=="string" || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}(?:\/[^?#]*)?$/.test(raw)) return null;
    const u=new URL(raw);
    if(u.hostname!=="127.0.0.1" || !u.port || u.username || u.password || u.search || u.hash || (originOnly&&u.pathname!=="/")) return null;
    return u;
  } catch{return null;}
}
// Triple gate from phase 1, additional phase 2 opt-in, explicit loopback
// service/client configuration. No wildcard clients, proxying, or shared prod origin.
export function phase2Config(env=process.env) {
  if(!interoperabilityPreviewEnabled(env)||env.EDGE_INTEROP_FHIR!=="true")return null;
  const origin=loopbackURL(env.EDGE_INTEROP_TEST_ORIGIN,true), redirect=loopbackURL(env.EDGE_INTEROP_TEST_REDIRECT_URI);
  if(!origin||!redirect||!ID_STRING(env.EDGE_INTEROP_TEST_CLIENT_ID)||String(origin.port)!==String(env.PORT||"8080"))return null;
  return Object.freeze({origin:origin.origin, host:origin.host, base:origin.origin+FHIR_ROOT, clientId:env.EDGE_INTEROP_TEST_CLIENT_ID, redirectUri:redirect.href});
}
export function isPhase2Path(path){
  return [FHIR_ROOT,AUTH_ROOT].some(root=>path===root||path.startsWith(root+"/"));
}
export function isLoopbackRequest(req,cfg){
  return cfg && ["127.0.0.1","::ffff:127.0.0.1"].includes(req.socket?.remoteAddress) &&
    req.headers.host===cfg.host &&
    !["forwarded","x-forwarded-for","x-forwarded-host","x-forwarded-proto"].some(k=>Object.hasOwn(req.headers,k)) &&
    (!req.headers.origin || req.headers.origin===cfg.origin);
}
// SMART v2 patient-specific read/search scopes. Explicitly reject write,
// user/system, OIDC, refresh and granular search scopes not implemented here.
export function parsePatientScopes(scope){
  if(typeof scope!=="string"||scope.length>512||!scope||scope.trim()!==scope||!/^[A-Za-z0-9.*\/ -]+$/.test(scope)) bad("Invalid scope request.");
  const words=scope.split(" ");
  if(words.length>20||words.some(w=>!w)||new Set(words).size!==words.length) bad("Invalid scope request.");
  const permissions=new Map();
  for(const word of words){
    if(word==="launch/patient") continue;
    const m=/^patient\/([A-Za-z]+|\*)\.(r|s|rs)$/.exec(word);
    if(!m || (m[1]!=="*"&&!RESOURCE_TYPES.includes(m[1]))) fail(400,"invalid_scope","Only supported patient-specific read and search scopes are available.");
    for(const type of m[1]==="*" ? RESOURCE_TYPES:[m[1]]){
      if(!permissions.has(type)) permissions.set(type,new Set());
      for(const op of m[2])permissions.get(type).add(op);
    }
  }
  if(!permissions.size)fail(400,"invalid_scope","At least one supported clinical data permission is required.");
  return {scope:words.join(" "),permissions};
}
export async function bodyOf(req,format){
  const expected=format==="form"?"application/x-www-form-urlencoded":"application/json";
  if(String(req.headers["content-type"]||"").split(";")[0].trim().toLowerCase()!==expected)bad("Unsupported content type.");
  let size=0;const chunks=[];
  for await(const c of req){size+=c.length;if(size>8192)fail(413,"invalid_request","Request too large.");chunks.push(c);}
  const raw=Buffer.concat(chunks).toString("utf8");
  if(format==="json"){try{return JSON.parse(raw);}catch{bad("Invalid JSON.");}}
  const params=new URLSearchParams(raw), body=Object.create(null);
  for(const [k,v] of params){if(Object.hasOwn(body,k))bad("Repeated form parameter.");body[k]=v;}
  return body;
}
function bearer(req){
  const m=/^Bearer ([A-Za-z0-9_-]{43})$/i.exec(String(req.headers.authorization||""));
  if(!m)fail(401,"invalid_token","A valid synthetic access token is required.");
  return m[1];
}
async function audit(storage,grant,action,type="",outcome="granted"){
  await storage.commit([{coll:"interoperabilityPreviewAudit",id:randomUUID(),createOnly:true,fields:{
    actor:grant.actor,clinic:grant.clinic,patient:grant.patient,client:grant.clientId,action,
    resourceType:type,outcome,at:new Date().toISOString()
  }}]);
}
function record(row,coll,clinic,id){
  if(!row||row.coll!==coll||row.clinic!==clinic||row._id!==coll+"__"+id)return null;
  try{const v=JSON.parse(row.data);return v&&v.id===id&&(coll==="clinics"||v.clinic===clinic)?v:null;}catch{return null;}
}
// Re-check current home-clinic staff assignment on every access and token
// exchange. Multi-clinic linked-membership authorization deferred deliberately.
export async function validateActor(storage,grant){
  const [profile,staffRow,clinicRow]=await Promise.all([
    storage.get("users",grant.actor),storage.get("records","staff__"+grant.staffId),storage.get("records","clinics__"+grant.clinic)
  ]);
  const staff=record(staffRow,"staff",grant.clinic,grant.staffId),clinic=record(clinicRow,"clinics",grant.clinic,grant.clinic);
  if(!profile || profile.kind!=="staff" || profile.status!=="Active" || profile.clinic!==grant.clinic || profile.recordId!==grant.staffId ||
    !staff || !clinic || staff.role!==grant.role || !ROLES.has(staff.role) ||
    staff.access?.status!=="Active" || clinic.access?.status!=="Active") fail(403,"access_denied","The clinical grant is no longer authorized.");
}

export function createPhase2Service({env=process.env,storage=store,now=()=>Date.now(),session}={}){
  const cfg=phase2Config(env),codes=new Map(),tokens=new Map(),secret=randomBytes(32);
  const prune=()=>{const t=now();for(const map of [codes,tokens])for(const [key,value] of map)if(value.expires<=t)map.delete(key);};
  const capacity=map=>{prune();if(map.size>=LIMIT)fail(429,"temporarily_unavailable","Synthetic grant limit reached.");};
  async function authorize(req){
    if(req.method!=="POST")fail(405,"invalid_request","Use POST.");
    const me=await session(req);
    if(me?.kind!=="staff"||!ROLES.has(me.role)||!ID_STRING(me.clinic)||!ID_STRING(me.recordId)||typeof me.uid!=="string"||!me.uid)fail(403,"access_denied","Clinical staff access is required.");
    const b=await bodyOf(req,"json");
    exact(b,["response_type","client_id","redirect_uri","aud","scope","state","code_challenge","code_challenge_method","patientId","consent"]);
    if(b.response_type!=="code"||b.client_id!==cfg.clientId||b.redirect_uri!==cfg.redirectUri||b.aud!==cfg.base||b.code_challenge_method!=="S256"||
       !TOKEN_STRING(b.code_challenge)||typeof b.state!=="string"||!/^[A-Za-z0-9._~-]{16,128}$/.test(b.state)||!ID_STRING(b.patientId)||b.consent!==true)bad("Invalid client, audience, patient selection, consent or PKCE.");
    const scopes=parsePatientScopes(b.scope);
    const grant={actor:me.uid,role:me.role,staffId:me.recordId,clinic:me.clinic,patient:b.patientId,
      patientLogicalId:previewPatientLogicalId(me.clinic,b.patientId),clientId:cfg.clientId,
      redirectUri:cfg.redirectUri,aud:cfg.base,challenge:b.code_challenge,...scopes,expires:now()+CODE_TTL};
    await validateActor(storage,grant);
    await readPreviewChart(grant.clinic,grant.patient,storage);
    await audit(storage,grant,"synthetic-code-authorized");
    capacity(codes);
    const code=random();codes.set(hash(code),grant);
    // Intentionally a test harness JSON response, not a browser redirect or
    // substitute for an actual SMART consent/authorization page.
    return {code,state:b.state,expires_in:Math.floor(CODE_TTL/1000),preview:true};
  }
  async function exchange(req){
    if(req.method!=="POST")fail(405,"invalid_request","Use POST.");
    const b=await bodyOf(req,"form");
    exact(b,["grant_type","client_id","redirect_uri","code","code_verifier"]);
    if(b.grant_type!=="authorization_code")fail(400,"unsupported_grant_type","Only the synthetic authorization-code grant is supported.");
    if(b.client_id!==cfg.clientId||b.redirect_uri!==cfg.redirectUri||!TOKEN_STRING(b.code)||typeof b.code_verifier!=="string"||!VERIFIER.test(b.code_verifier))bad("Invalid code exchange request.");
    prune();const key=hash(b.code),grant=codes.get(key);
    if(!grant||grant.expires<=now()||!eq(grant.challenge,hash(b.code_verifier))||grant.clientId!==b.client_id||grant.redirectUri!==b.redirect_uri||grant.aud!==cfg.base)fail(400,"invalid_grant","Invalid or expired authorization grant.");
    // Consume synchronously before any asynchronous checks, preventing replay.
    codes.delete(key);
    await validateActor(storage,grant);
    await readPreviewChart(grant.clinic,grant.patient,storage);
    await audit(storage,grant,"synthetic-token-issued");
    capacity(tokens);
    const token=random(),next={...grant,expires:now()+TOKEN_TTL};
    delete next.challenge;
    tokens.set(hash(token),next);
    return {access_token:token,token_type:"Bearer",expires_in:Math.floor(TOKEN_TTL/1000),scope:grant.scope,patient:grant.patientLogicalId,preview:true};
  }
  async function revoke(req){
    if(req.method!=="POST")fail(405,"invalid_request","Use POST.");
    const b=await bodyOf(req,"form");
    exact(b,["token","client_id"]);
    if(b.client_id!==cfg.clientId||!TOKEN_STRING(b.token))bad("Invalid revocation request.");
    const key=hash(b.token),grant=tokens.get(key);
    if(grant){tokens.delete(key);await audit(storage,grant,"synthetic-token-revoked","","revoked");}
    return {revoked:true,preview:true};
  }
  async function resources(req,path,url){
    if(req.method!=="GET")fail(405,"not-supported","The FHIR preview is read-only.");
    if(path===FHIR_ROOT+"/metadata"){
      if(url.searchParams.size)bad("Unexpected metadata parameters.");
      return capabilityStatement(cfg.base);
    }
    const m=/^\/([A-Za-z]+)(?:\/([A-Za-z0-9.\-]{1,64}))?$/.exec(path.slice(FHIR_ROOT.length));
    if(!m||!RESOURCE_TYPES.includes(m[1]))fail(404,"not-found","Resource not available.");
    const [type,id]=m.slice(1);
    const tokenHash=hash(bearer(req));
    prune();const grant=tokens.get(tokenHash);
    if(!grant||grant.expires<=now()||grant.aud!==cfg.base)fail(401,"invalid_token","Invalid or expired synthetic access token.");
    // Authorize resource interaction before loading the chart at all.
    if(!grant.permissions.get(type)?.has(id?"r":"s"))fail(403,"forbidden","The grant does not permit this operation.");
    try{await validateActor(storage,grant);}catch(e){if(e.status===403)tokens.delete(tokenHash);throw e;}
    const preview=await readScopedClinicalPreview(grant.clinic,grant.patient,storage,true);
    const data=fhirReadSearch({type,id,params:url.searchParams,entries:serverResources(preview,cfg.base),grant,tokenHash,now:now(),base:cfg.base,cursorSecret:secret});
    await audit(storage,grant,id?"fhir-read":"fhir-search",type,"returned");
    // Revocation/expiry or role change during async processing must not return data.
    await validateActor(storage,grant);
    if(tokens.get(tokenHash)!==grant||grant.expires<=now())fail(401,"invalid_token","Invalid or expired synthetic access token.");
    return data;
  }

  return async (req,path)=>{
    const fhir=path===FHIR_ROOT||path.startsWith(FHIR_ROOT+"/");
    const contentType=fhir?"application/fhir+json; charset=utf-8":"application/json; charset=utf-8";
    try{
      if(!isLoopbackRequest(req,cfg))fail(404,"not-found","Not found.");
      if(req.url.length>4096)fail(413,"invalid_request","Request too large.");
      const url=new URL(req.url,cfg.origin);
      if(url.pathname!==path||url.origin!==cfg.origin)bad("Invalid request path.");
      if(!fhir&&url.searchParams.size)bad("Unexpected query parameters.");
      let data;
      if(fhir)data=await resources(req,path,url);
      else if(path===AUTH_ROOT+"/authorize")data=await authorize(req);
      else if(path===AUTH_ROOT+"/token")data=await exchange(req);
      else if(path===AUTH_ROOT+"/revoke")data=await revoke(req);
      else fail(404,"not-found","Not found.");
      return {status:200,contentType,data,headers:{"Cache-Control":"no-store","Pragma":"no-cache","Referrer-Policy":"no-referrer"}};
    }catch(e){
      const status=e instanceof PilotError||[400,401,403,404,422].includes(e?.status)?e.status:500;
      const message=status>=500?"Synthetic service unavailable.":String(e.message||"Request denied.");
      const code=e instanceof PilotError?e.code:status===401?"invalid_token":status===403?"access_denied":status===500?"server_error":"invalid_request";
      return {status,contentType,data:fhir?operationOutcome(status,message):{error:code,error_description:message},
        headers:{"Cache-Control":"no-store","Pragma":"no-cache","Referrer-Policy":"no-referrer",...(fhir&&status===401?{"WWW-Authenticate":'Bearer error="invalid_token"'}:{})}};
    }
  };
}
