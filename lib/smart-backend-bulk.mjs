// SMART Backend Services + FHIR R4 Bulk Data asynchronous export, engineering
// environment only. No Firestore, real credentials or live patient data.
import { createHash, createPublicKey, randomBytes, randomUUID, verify, constants } from "node:crypto";
import { store } from "./store.mjs";
import { interoperabilityPreviewEnabled, readScopedClinicalPreview, previewPatientLogicalId } from "./interoperability-preview.mjs";
import { capabilityStatement, operationOutcome, serverResources, fhirReadSearch, BACKEND_RESOURCE_TYPES as RESOURCE_TYPES, PilotError } from "./fhir-read-preview.mjs";
import { isLoopbackRequest, bodyOf } from "./smart-local-preview.mjs";

const ROOT="/api/interoperability/backend";
export const BACKEND_FHIR=ROOT+"/fhir";
const GROUP="authorized-clinic";
const TOKEN_TTL=300000, JOB_TTL=600000, MAX_PATIENTS=20, MAX_BYTES=8*1024*1024, MAX_JOBS=8, MAX_TOKENS=128, MAX_ASSERTIONS=1024;
const ID=/^[A-Za-z0-9_-]{1,120}$/;
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const hash=x=>createHash("sha256").update(x).digest("base64url");
const random=()=>randomBytes(32).toString("base64url");
const fail=(status,code,message)=>{throw new PilotError(status,code,message);};
const bad=msg=>fail(400,"invalid_request",msg);
const deny=msg=>fail(403,"forbidden",msg);
const notFound=()=>fail(404,"not-found","Not found.");
const authFail=()=>fail(401,"invalid_token","Invalid or expired access token.");
const JWT_TYPE="urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
const scopeTypes=[...RESOURCE_TYPES,"Group"];
export function isBackendPath(path){return path===ROOT||path.startsWith(ROOT+"/");}
export function backendConfig(env=process.env){
  if(!interoperabilityPreviewEnabled(env)||env.EDGE_INTEROP_BACKEND!=="true")return null;
  try{
    const origin=new URL(env.EDGE_INTEROP_BACKEND_ORIGIN||"");
    if(origin.protocol!=="http:"||origin.hostname!=="127.0.0.1"||String(origin.port)!==String(env.PORT||8080)||origin.pathname!=="/"||origin.username||origin.password||origin.search||origin.hash)return null;
    const clientId=env.EDGE_INTEROP_BACKEND_CLIENT_ID,clinic=env.EDGE_INTEROP_BACKEND_CLINIC;
    if(!ID.test(clientId||"")||!ID.test(clinic||""))return null;
    const patients=JSON.parse(env.EDGE_INTEROP_BACKEND_PATIENT_IDS||"[]");
    if(!Array.isArray(patients)||!patients.length||patients.length>MAX_PATIENTS||patients.some(x=>typeof x!=="string"||!ID.test(x))||new Set(patients).size!==patients.length)return null;
    const jwk=JSON.parse(env.EDGE_INTEROP_BACKEND_PUBLIC_JWK||"{}");
    if(jwk.kty!=="RSA"||!ID.test(jwk.kid||"")||jwk.d||jwk.p||jwk.q||jwk.dp||jwk.dq||jwk.qi||jwk.oth||typeof jwk.n!=="string"||typeof jwk.e!=="string"||(jwk.alg&&jwk.alg!=="RS384")||(jwk.use&&jwk.use!=="sig"))return null;
    const key=createPublicKey({key:jwk,format:"jwk"});
    if(key.asymmetricKeyType!=="rsa"||key.asymmetricKeyDetails.modulusLength<2048)return null;
    return {origin:origin.origin,host:origin.host,base:origin.origin+BACKEND_FHIR,tokenUrl:origin.origin+ROOT+"/token",clientId,clinic,patients:Object.freeze([...patients]),kid:jwk.kid,key};
  }catch{return null;}
}
export function parseBackendScopes(scope){
  if(typeof scope!=="string"||scope.length>1024||!scope||scope.trim()!==scope)bad("Invalid scope.");
  const words=scope.split(" ");
  if(words.length>30||new Set(words).size!==words.length)bad("Invalid scope.");
  const permissions=new Map();
  for(const word of words){
    const m=/^system\/([A-Za-z]+|\*)\.(r|s|rs)$/.exec(word);
    if(!m||(m[1]!=="*"&&!scopeTypes.includes(m[1])))fail(400,"invalid_scope","Only supported system read/search scopes are accepted.");
    for(const type of m[1]==="*"?scopeTypes:[m[1]]){if(!permissions.has(type))permissions.set(type,new Set());for(const op of m[2])permissions.get(type).add(op);}
  }
  return {scope:words.join(" "),permissions};
}
function allowed(grant,type,op){return grant.permissions.get(type)?.has(op);}
function jwtParts(assertion,cfg,now){
  const invalid=()=>fail(401,"invalid_client","Invalid client assertion.");
  if(typeof assertion!=="string"||assertion.length>8000||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(assertion))invalid();
  try{
    const [h,p,s]=assertion.split(".");
    const head=JSON.parse(Buffer.from(h,"base64url")),claims=JSON.parse(Buffer.from(p,"base64url"));
    if(head.alg!=="RS384"||head.kid!==cfg.kid||!["JWT",undefined].includes(head.typ)||head.jku||head.jwk||head.x5u||head.crit)invalid();
    if(!verify("sha384",Buffer.from(h+"."+p),{key:cfg.key,padding:constants.RSA_PKCS1_PADDING},Buffer.from(s,"base64url")))invalid();
    const ts=Math.floor(now/1000);
    if(claims.iss!==cfg.clientId||claims.sub!==cfg.clientId||claims.aud!==cfg.tokenUrl||
       !Number.isInteger(claims.exp)||claims.exp<=ts||claims.exp>ts+300||
       (claims.iat!==undefined&&(!Number.isInteger(claims.iat)||claims.iat>ts+5||claims.iat<ts-300))||
       (claims.nbf!==undefined&&(!Number.isInteger(claims.nbf)||claims.nbf>ts))||
       typeof claims.jti!=="string"||!ID.test(claims.jti))invalid();
    return {key:hash(cfg.clientId+"|"+claims.jti),expires:claims.exp*1000};
  }catch(e){if(e instanceof PilotError)throw e;invalid();}
}
async function liveClinic(storage,cfg){
  const row=await storage.get("records","clinics__"+cfg.clinic);
  let c;try{c=JSON.parse(row?.data||"null");}catch{}
  if(!row||row.coll!=="clinics"||row.clinic!==cfg.clinic||row._id!=="clinics__"+cfg.clinic||c?.id!==cfg.clinic||c?.access?.status!=="Active")deny("The configured clinic is not active.");
}
const responseHeaders={"Cache-Control":"no-store","Pragma":"no-cache","Referrer-Policy":"no-referrer"};
const JSON_TYPE="application/json; charset=utf-8",FHIR_TYPE="application/fhir+json; charset=utf-8",NDJSON_TYPE="application/fhir+ndjson";
const json=(data,status=200,headers={},type=FHIR_TYPE)=>({status,body:JSON.stringify(data),contentType:type,headers:{...responseHeaders,...headers}});
const blank=(status,headers={})=>({status,body:"",contentType:JSON_TYPE,headers:{...responseHeaders,...headers}});
const errorData=(status,message)=>operationOutcome(status,message);
const groupFor=cfg=>({resourceType:"Group",id:GROUP,type:"person",actual:true,name:"Configured fictional patient group",quantity:cfg.patients.length,
  member:cfg.patients.map(p=>({entity:{reference:"Patient/"+previewPatientLogicalId(cfg.clinic,p)}}))});
function capabilities(cfg){
  const cap=capabilityStatement(cfg.base,RESOURCE_TYPES);cap.name="EdgeClinicalBackendEngineering";cap.title="EdgeClinical SMART Backend / Bulk Data pilot";
  cap.description="Loopback fictional-data R4 API and partial Bulk Data STU2 protocol; not US Core validated or certified.";
  cap.rest[0].security={cors:false,service:[{coding:[{system:"http://terminology.hl7.org/CodeSystem/restful-security-service",code:"SMART-on-FHIR"}]}]};
  cap.rest[0].resource.push({type:"Group",interaction:[{code:"read"}],operation:[{name:"export",definition:"http://hl7.org/fhir/uv/bulkdata/OperationDefinition/group-export"}]});
  return cap;
}
export function createBackendService({env=process.env,storage=store,now=()=>Date.now(),defer=fn=>setImmediate(fn)}={}){
  const cfg=backendConfig(env),assertions=new Map(),tokens=new Map(),jobs=new Map(),secret=randomBytes(32);
  const prune=()=>{const t=now();for(const [k,v]of assertions)if(v<=t)assertions.delete(k);for(const [k,v]of tokens)if(v.expires<=t)tokens.delete(k);for(const [k,v]of jobs)if(v.expires<=t){v.cancelled=true;jobs.delete(k);}};
  async function audit(action,resourceType="",job=""){
    await storage.commit([{coll:"interoperabilityPreviewAudit",id:randomUUID(),createOnly:true,fields:{actor:"backend:"+cfg.clientId,clinic:cfg.clinic,action,resourceType,job,at:new Date(now()).toISOString(),outcome:"authorized"}}]);
  }
  async function requireGrant(req){
    const m=/^Bearer ([A-Za-z0-9_-]{43})$/i.exec(String(req.headers.authorization||""));
    if(!m||!TOKEN.test(m[1]))authFail();
    prune();const k=hash(m[1]),g=tokens.get(k);
    if(!g||g.expires<=now())authFail();
    await liveClinic(storage,cfg);
    if(tokens.get(k)!==g||g.expires<=now())authFail();
    return {grant:g,key:k};
  }
  async function recheck({grant,key}){await liveClinic(storage,cfg);if(tokens.get(key)!==grant||grant.expires<=now())authFail();}
  async function issue(req){
    if(req.method!=="POST")fail(405,"invalid_request","Use POST.");
    const b=await bodyOf(req,"form");
    const required=["grant_type","client_assertion_type","client_assertion","scope"];
    if(required.some(k=>!Object.hasOwn(b,k))||Object.keys(b).some(k=>!required.includes(k)))bad("Invalid token request.");
    if(b.grant_type!=="client_credentials")fail(400,"unsupported_grant_type","Only client_credentials is supported.");
    if(b.client_assertion_type!==JWT_TYPE)bad("Unsupported assertion type.");
    const {key,expires}=jwtParts(b.client_assertion,cfg,now()),scopes=parseBackendScopes(b.scope);
    prune();if(assertions.has(key))fail(401,"invalid_client","Invalid client assertion.");
    if(assertions.size>=MAX_ASSERTIONS||tokens.size>=MAX_TOKENS)fail(429,"temporarily_unavailable","Local token capacity reached.");
    // Consume the signed JWT ID synchronously before the first await.
    assertions.set(key,expires);
    await liveClinic(storage,cfg);await audit("smart-backend-token");
    prune();if(tokens.size>=MAX_TOKENS)fail(429,"temporarily_unavailable","Local token capacity reached.");
    const token=random();tokens.set(hash(token),{...scopes,expires:now()+TOKEN_TTL});
    return json({access_token:token,token_type:"Bearer",expires_in:TOKEN_TTL/1000,scope:scopes.scope},200,{},JSON_TYPE);
  }
  async function allEntries(types){
    const result=[];let bytes=0;
    // Exact explicit group membership, not a wildcard clinic or organization.
    for(const pid of cfg.patients){
      const p=await readScopedClinicalPreview(cfg.clinic,pid,storage,true,true);
      for(const entry of serverResources(p,cfg.base)){
        if(!types.includes(entry.resource.resourceType))continue;
        bytes+=Buffer.byteLength(JSON.stringify(entry.resource))+1;
        if(bytes>MAX_BYTES)fail(413,"too-costly","Fictional population exceeds export limit.");
        result.push(entry);
      }
    }
    return result;
  }
  function jobFor(id,grant){
    prune();const j=jobs.get(id);if(!j||j.cancelled)notFound();
    if(!allowed(grant,"Group","r")||j.types.some(type=>!allowed(grant,type,"r")))deny("The current token cannot access this export.");
    return j;
  }
  async function kickoff(req,url,context){
    const {grant}=context;
    if(req.method!=="GET")fail(405,"not-supported","Use GET.");
    if(!allowed(grant,"Group","r"))deny("Group read scope is required.");
    if(!String(req.headers.prefer||"").split(",").map(x=>x.trim()).includes("respond-async"))bad("Prefer: respond-async is required.");
    const keys=[...url.searchParams.keys()];
    if(new Set(keys).size!==keys.length||keys.some(x=>!["_type","_outputFormat"].includes(x)))bad("Unsupported export parameter; _since and _typeFilter are not implemented.");
    const fmt=url.searchParams.get("_outputFormat");
    if(fmt&&!["application/fhir+ndjson","application/ndjson","ndjson"].includes(fmt))bad("Unsupported output format.");
    const typeArg=url.searchParams.get("_type");
    const types=typeArg!==null?typeArg.split(","):RESOURCE_TYPES.filter(t=>allowed(grant,t,"r"));
    if(!types.length||new Set(types).size!==types.length||types.some(t=>!RESOURCE_TYPES.includes(t)))bad("Unsupported export resource type.");
    if(types.some(t=>!allowed(grant,t,"r")))deny("The token lacks a requested resource scope.");
    prune();if(jobs.size>=MAX_JOBS)fail(429,"too-costly","Local export capacity reached.");
    const id=random(),j={id,types,expires:now()+JOB_TTL,state:"pending",request:cfg.base+"/Group/"+GROUP+"/$export"+url.search,cancelled:false};
    await audit("bulk-export-request","Group",id);await recheck(context);
    prune();if(jobs.size>=MAX_JOBS)fail(429,"too-costly","Local export capacity reached.");
    jobs.set(id,j);
    defer(async()=>{
      try{
        if(j.cancelled)return;
        await liveClinic(storage,cfg);
        const transactionTime=new Date(now()).toISOString();
        const entries=await allEntries(types);
        const files=new Map();
        for(const {resource} of entries){const lines=files.get(resource.resourceType)||[];lines.push(JSON.stringify(resource));files.set(resource.resourceType,lines);}
        if(j.cancelled||jobs.get(id)!==j||j.expires<=now())return;
        j.files=new Map([...files].map(([t,lines])=>[t,{body:lines.join("\n")+"\n",count:lines.length}]));
        j.transactionTime=transactionTime;
        j.state="complete";
      }catch{if(!j.cancelled)j.state="failed";}
    });
    return blank(202,{"Content-Location":cfg.origin+ROOT+"/jobs/"+id,"Retry-After":"1"});
  }
  async function jobRoute(req,path,url,context){
    if(url.searchParams.size)bad("Unexpected job parameters.");
    const m=/^\/jobs\/([A-Za-z0-9_-]{43})(?:\/([A-Za-z]+)\.ndjson)?$/.exec(path.slice(ROOT.length));
    if(!m)notFound();
    const j=jobFor(m[1],context.grant),type=m[2];
    if(req.method==="DELETE"&&!type){j.cancelled=true;jobs.delete(j.id);await audit("bulk-export-cancel","Group",j.id);return blank(202);}
    if(req.method!=="GET")fail(405,"not-supported","Use GET or DELETE.");
    if(j.state==="pending"){if(type)notFound();return blank(202,{"Retry-After":"1","X-Progress":"Processing fictional records"});}
    if(j.state==="failed")fail(500,"processing","Export could not be generated; no partial files returned.");
    if(type){
      const file=j.files.get(type);if(!file)notFound();
      await audit("bulk-file-download",type,j.id);await recheck(context);if(j.cancelled||jobs.get(j.id)!==j||j.expires<=now())notFound();
      return {status:200,body:file.body,contentType:NDJSON_TYPE,headers:{...responseHeaders,"Content-Disposition":'attachment; filename="'+type+'.ndjson"'}};
    }
    await audit("bulk-manifest","Group",j.id);await recheck(context);if(j.cancelled||jobs.get(j.id)!==j||j.expires<=now())notFound();
    return json({transactionTime:j.transactionTime,request:j.request,requiresAccessToken:true,
      output:[...j.files].map(([type,file])=>({type,url:cfg.origin+ROOT+"/jobs/"+j.id+"/"+type+".ndjson",count:file.count})),error:[]},200,{"Expires":new Date(j.expires).toUTCString()},JSON_TYPE);
  }
  return async(req,path)=>{
    const tokenPath=path===ROOT+"/token";
    try{
      if(!isLoopbackRequest(req,cfg))notFound();
      if(req.url.length>4096)fail(413,"too-costly","Request too large.");
      const url=new URL(req.url,cfg.origin);if(url.pathname!==path||url.origin!==cfg.origin)bad("Invalid request path.");
      if(tokenPath){if(url.searchParams.size)bad("Unexpected token parameters.");return await issue(req);}
      if(path===BACKEND_FHIR+"/.well-known/smart-configuration"){
        if(req.method!=="GET"||url.searchParams.size)bad("Unexpected discovery request.");
        return json({token_endpoint:cfg.tokenUrl,grant_types_supported:["client_credentials"],token_endpoint_auth_methods_supported:["private_key_jwt"],token_endpoint_auth_signing_alg_values_supported:["RS384"],scopes_supported:scopeTypes.map(t=>"system/"+t+".rs"),capabilities:["client-confidential-asymmetric","permission-system"]},200,{},JSON_TYPE);
      }
      if(path===BACKEND_FHIR+"/metadata"){
        if(req.method!=="GET"||url.searchParams.size)bad("Unexpected metadata request.");
        return json(capabilities(cfg));
      }
      const context=await requireGrant(req),{grant,key}=context;
      if(path===BACKEND_FHIR+"/Group/"+GROUP+"/$export")return await kickoff(req,url,context);
      if(path.startsWith(ROOT+"/jobs/"))return await jobRoute(req,path,url,context);
      if(req.method!=="GET")fail(405,"not-supported","The FHIR service is read-only.");
      if(path===BACKEND_FHIR+"/Group/"+GROUP){
        if(url.searchParams.size)bad("Unexpected Group query.");
        if(!allowed(grant,"Group","r"))deny("Group read scope is required.");
        await audit("fhir-group-read","Group");await recheck(context);return json(groupFor(cfg));
      }
      const m=/^\/([A-Za-z]+)(?:\/([A-Za-z0-9.\-]{1,64}))?$/.exec(path.slice(BACKEND_FHIR.length));
      if(!path.startsWith(BACKEND_FHIR+"/")||!m||!RESOURCE_TYPES.includes(m[1]))notFound();
      const type=m[1],id=m[2];
      if(!allowed(grant,type,id?"r":"s"))deny("Resource permission is required.");
      const entries=await allEntries([type]);
      const data=fhirReadSearch({type,id,params:url.searchParams,entries,grant,tokenHash:key,now:now(),base:cfg.base,cursorSecret:secret,types:RESOURCE_TYPES});
      await audit(id?"backend-fhir-read":"backend-fhir-search",type);await recheck(context);return json(data);
    }catch(e){
      const status=e instanceof PilotError||[400,401,403,404,422].includes(e?.status)?e.status:500;
      const msg=status>=500?"Local interoperability service unavailable.":e.message;
      return json(tokenPath?{error:e instanceof PilotError?e.code:"server_error",error_description:msg}:errorData(status,msg),status,status===401?{"WWW-Authenticate":'Bearer error="invalid_token"'}:{},tokenPath?JSON_TYPE:FHIR_TYPE);
    }
  };
}
