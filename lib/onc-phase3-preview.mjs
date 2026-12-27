// Extra opt-in, synthetic-only document and EHI preview routes. No real
// patient data, external transmission, or production authorization claim.
import {randomUUID} from "node:crypto";
import {store} from "./store.mjs";
import {phase2Config,isLoopbackRequest,validateActor,bodyOf} from "./smart-local-preview.mjs";
import {readPreviewChart,readScopedClinicalPreview} from "./interoperability-preview.mjs";
import {PilotError} from "./fhir-read-preview.mjs";
import {buildEhiExport} from "./ehi-export-preview.mjs";
import {buildCdaSummary} from "./cda-summary-preview.mjs";

const ROOT="/api/interoperability/phase3";
const single=ROOT+"/ehi/patient", population=ROOT+"/ehi/population", cda=ROOT+"/cda-summary";
const valid=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const clinical=new Set(["Clinician","Supervisor","Subadministrator"]);
const headers={"Cache-Control":"no-store","Pragma":"no-cache","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
export const isPhase3Path=path=>path===ROOT||path.startsWith(ROOT+"/");
const fail=(status,message)=>{throw new PilotError(status,"invalid",message)};
export function createPhase3Service({env=process.env,storage=store,session,now=()=>new Date()}={}){
  const cfg=env.EDGE_INTEROP_PHASE3==="true"?phase2Config(env):null;
  return async(req,path)=>{
    try{
      if(!isLoopbackRequest(req,cfg)||![single,population,cda].includes(path))fail(404,"Not found.");
      if(req.method!=="POST")fail(405,"Use POST.");
      if(req.url!==path)fail(400,"Unexpected request parameters.");
      const me=await session(req);
      if(me?.kind!=="staff"||!valid(me.clinic)||!valid(me.recordId)||typeof me.uid!=="string"||!me.uid||
        (path===cda?!clinical.has(me.role):me.role!=="Subadministrator"))fail(403,"Authorized clinical staff access required.");
      const grant={actor:me.uid,clinic:me.clinic,staffId:me.recordId,role:me.role};
      await validateActor(storage,grant);
      const payload=await bodyOf(req,"json");
      if(!payload||typeof payload!=="object"||Array.isArray(payload)||
         (path===population?Object.keys(payload).length!==0:Object.keys(payload).length!==1||!Object.hasOwn(payload,"patientId")||!valid(payload.patientId)))
        fail(400,"Invalid preview request.");
      let data,contentType,filename,count;
      if(path===cda){
        const chart=await readPreviewChart(me.clinic,payload.patientId,storage);
        const preview=await readScopedClinicalPreview(me.clinic,payload.patientId,storage,true);
        const row=await storage.get("records","clinics__"+me.clinic);
        const clinic=JSON.parse(row?.data||"null");
        data=buildCdaSummary({chart,preview,clinicName:clinic?.name,now:now()});
        contentType="application/xml; charset=utf-8";filename="edgeclinical-cda-synthetic-preview.xml";count=1;
      }else{
        const result=await buildEhiExport({clinic:me.clinic,patient:path===single?payload.patientId:undefined,storage,now});
        data=JSON.stringify(result);contentType="application/json; charset=utf-8";filename="edgeclinical-ehi-synthetic-preview.json";count=result.patientCount;
      }
      await validateActor(storage,grant);
      await storage.commit([{coll:"interoperabilityPreviewAudit",id:randomUUID(),createOnly:true,fields:{
        actor:me.uid,clinic:me.clinic,patient:path===population?"":payload.patientId,
        action:path===cda?"cda-summary-preview":path===single?"ehi-patient-preview":"ehi-population-preview",
        patientCount:count,at:now().toISOString(),outcome:"generated"
      }}]);
      await validateActor(storage,grant);
      return {status:200,body:data,contentType,headers:{...headers,"Content-Disposition":'attachment; filename="'+filename+'"'}};
    }catch(e){
      const status=e instanceof PilotError||[400,401,403,404,422].includes(e?.status)?e.status:500;
      const message=status>=500?"Synthetic preview unavailable.":String(e.message||"Request denied.");
      return {status,body:JSON.stringify({error:message,preview:true}),contentType:"application/json; charset=utf-8",headers};
    }
  };
}
