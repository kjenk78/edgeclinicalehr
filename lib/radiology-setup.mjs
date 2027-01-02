// Server-only clinic planning metadata. No credentials, PHI, transport or
// production activation. Separate collection prevents normal chart/staff reads.
import { createHash, randomUUID } from "node:crypto";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";
import { runRadiologySyntheticExchange } from "./radiology-interface.mjs";

const fail=(status,message)=>{throw new HttpError(status,message)};
const collection="radiologySetup";
const vendors=Object.freeze([
 {id:"premier-intelerad",label:"Premier Radiology / Intelerad",info:"https://www.premierradiology.com/premier-radiology-tennessee-for-referring-providers/"},
 {id:"radnet-deephealth",label:"RadNet / DeepHealth",info:"https://www.radnet.com/collaborations/referring-providers"},
 {id:"other-hl7",label:"Other HL7 radiology provider",info:""}
]);
const stages=Object.freeze(["Not requested","Request submitted","Analyst assigned","Sandbox credentials received","Certification testing","Certification complete (reported)"]);
const required=Object.freeze([
 "Clinic account and vendor authorization; direct interface availability confirmed",
 "Assigned technical analyst and provider/facility identifiers",
 "Vendor-approved order catalog, required fields and HL7 companion guide",
 "Approved secure transport and separate sandbox, certification and production secrets",
 "Report, study reference, scheduling/status and acknowledgment mappings",
 "Patient/order correlation, duplicate/correction reconciliation and critical-result escalation",
 "Provider review, audit, portal-release policy and clinic security review",
 "Successful vendor certification and written production activation approval"
]);
const profileFields=["accountId","vendorId","sendingApplication","sendingFacility","receivingApplication","receivingFacility"];
const setupFields=["vendor","otherName","enabled","stage",...profileFields];
const validId=v=>typeof v==="string"&&/^[A-Za-z0-9_.-]{0,80}$/.test(v);
const safeName=v=>typeof v==="string"&&v.length<=80&&/^[A-Za-z0-9 .,'&()_-]*$/.test(v);
const validClinic=v=>typeof v==="string"&&/^[-\w]{1,120}$/.test(v);
const isAdmin=me=>me?.kind==="admin"&&me.role==="Administrator"&&typeof me.uid==="string"&&me.uid.length>0;

async function getClinic(clinic){
 if(!validClinic(clinic))fail(400,"Choose a clinic.");
 const row=await store.get("records","clinics__"+clinic);
 if(!row||row.coll!=="clinics"||row.clinic!==clinic)fail(404,"Clinic not found.");
 const c=JSON.parse(row.data);
 if(c.id!==clinic||c.access?.status==="Suspended")fail(403,"Clinic unavailable.");
 return c;
}
function view(c,current){
 const row=current?.row,v=vendors.find(x=>x.id===row?.vendor);
 return {clinic:c.id,clinicName:c.name,version:current?.version||"",vendor:v?.id||"",otherName:v?.id==="other-hl7"?row.otherName||"":"",
  enabled:!!v&&row.enabled==="true",stage:stages.includes(row?.stage)?row.stage:stages[0],
  ...Object.fromEntries(profileFields.map(k=>[k,row?.[k]||""])),
  vendors,stages,requirements:required,updatedAt:row?.updatedAt||"",
  secretRef:v?"radiology-"+createHash("sha256").update(c.id+"\n"+v.id).digest("hex").slice(0,24):"",
  liveConnectionAvailable:false};
}
export async function radiologySetupApi(me,method,action,params,body){
 if(!isAdmin(me))fail(403,"Organization administrator access required.");
 if(action==="test"){
  if(method!=="POST")fail(405,"Method not allowed.");
  if(!body||Array.isArray(body)||typeof body!=="object"||Object.keys(body).length!==1||!Object.hasOwn(body,"clinic"))fail(400,"Only a clinic identifier is allowed for the synthetic test.");
  const c=await getClinic(body.clinic),saved=await store.getVersioned(collection,c.id);
  if(!view(c,saved).enabled)fail(409,"Save an enabled provider setup before running the synthetic test.");
  return runRadiologySyntheticExchange();
 }
 if(action!=="setup")fail(404,"Unknown radiology setup action.");
 if(!["GET","POST"].includes(method))fail(405,"Method not allowed.");
 const c=await getClinic(method==="GET"?params?.get("clinic"):body?.clinic);
 const existing=await store.getVersioned(collection,c.id);
 if(method==="GET")return view(c,existing);
 if(!body||Array.isArray(body)||typeof body!=="object"||Object.keys(body).some(k=>!["clinic","expected",...setupFields].includes(k))
 ||typeof body.enabled!=="boolean"||setupFields.filter(k=>k!=="enabled").some(k=>typeof body[k]!=="string")||typeof body.expected!=="string")fail(400,"Only the listed non-secret setup fields are accepted.");
 if(body.expected!==(existing?.version||""))fail(409,"Setup changed; reopen and try again.");
 const next=Object.fromEntries(setupFields.map(k=>[k,k==="enabled"?body[k]:body[k].trim()]));
 if(next.vendor!==""&&!vendors.some(v=>v.id===next.vendor))fail(400,"Choose a supported provider.");
 if(!stages.includes(next.stage)||profileFields.some(k=>!validId(next[k]))||!safeName(next.otherName))fail(400,"Check the onboarding stage and non-secret identifiers.");
 if(next.vendor==="other-hl7"&&!next.otherName)fail(400,"Enter the other radiology provider's name.");
 if(next.vendor!=="other-hl7")next.otherName="";
 if(!next.vendor&&(next.enabled||next.stage!==stages[0]||profileFields.some(k=>next[k])))fail(400,"Select a provider before enabling or entering interface details.");
 // Provider changes are explicit: prevent retaining prior provider identifiers
 // and onboarding state as if they belonged to the new vendor. Save selection
 // first, then enter the new vendor's details.
 const previousVendor=existing?.row?.vendor||"";
 const previousOther=existing?.row?.otherName||"";
 if(previousVendor&&(next.vendor!==previousVendor||(next.vendor==="other-hl7"&&next.otherName!==previousOther))
 &&(next.enabled||next.stage!==stages[0]||profileFields.some(k=>next[k])))fail(400,"Save the new provider disabled with blank identifiers and initial stage first.");
 if(next.sendingApplication&&next.sendingFacility&&next.sendingApplication===next.receivingApplication&&next.sendingFacility===next.receivingFacility)fail(400,"Sending and receiving HL7 identities must differ.");
 const now=new Date().toISOString();
 try{
  await store.commit([
   {coll:collection,id:c.id,fields:{...next,clinic:c.id,updatedAt:now,updatedBy:me.uid},...(existing?{ifVersion:existing.version}:{createOnly:true})},
   {coll:"radiologySetupAudit",id:randomUUID(),createOnly:true,fields:{clinic:c.id,actor:me.uid,action:"setup updated",vendor:next.vendor,enabled:next.enabled,stage:next.stage,at:now}}
  ]);
 }catch(err){
  const latest=await store.getVersioned(collection,c.id);
  if((latest?.version||"")!==(existing?.version||""))fail(409,"Setup changed; reopen and try again.");
  throw err;
 }
 return view(c,await store.getVersioned(collection,c.id));
}
