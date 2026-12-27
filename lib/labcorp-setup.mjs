// Separate, nonsecret, per-clinic setup. Only authenticated org admins can read
// or change it. No credentials, network transmission, or clinical data.
import { createHash,randomUUID } from "node:crypto";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";
const fail=(status,message)=>{throw new HttpError(status,message)};
const fields=["accountNumber","vendorId","sendingApplication","sendingFacility","receivingApplication","receivingFacility","stage"];
const stages=["Not requested","Request submitted","Analyst assigned","Sandbox credentials received","Certification testing"];
export const labcorpRequirements=Object.freeze(["Existing clinic account confirmed","Labcorp Sales/vendor relations request and division approval","Assigned vendor client ID and technical contact","Partner service subscriptions and certified facility/application IDs","Separate sandbox, certification and production credentials in Secret Manager","Current test catalog, specimen, diagnosis and ordering/billing rules","Synthetic HL7 ORM/ACK and order-result tests, including corrected/critical findings","Practice/vendor signoff and HIPAA/security review"]);
const requiredId=v=>typeof v==="string"&&/^[\w.-]{0,80}$/.test(v);
export async function labcorpSetupApi(me,method,params,body){
 if(me?.kind!=="admin"||me.role!=="Administrator"||!me.uid)fail(403,"Organization administrator access required.");
 if(!["GET","POST"].includes(method))fail(405,"Method not allowed.");
 const clinic=method==="GET"?params?.get("clinic"):body?.clinic;
 if(typeof clinic!=="string"||!/^[-\w]{1,120}$/.test(clinic))fail(400,"Choose a clinic.");
 const row=await store.get("records","clinics__"+clinic);
 if(!row||row.coll!=="clinics"||row.clinic!==clinic)fail(404,"Clinic not found.");
 const c=JSON.parse(row.data);
 if(c.id!==clinic||c.access?.status==="Suspended")fail(403,"Clinic unavailable.");
 const existing=await store.get("labcorpSetup",clinic);
 const view=x=>({clinic,clinicName:c.name,accountNumber:x?.accountNumber||"",vendorId:x?.vendorId||"",sendingApplication:x?.sendingApplication||"",sendingFacility:x?.sendingFacility||"",receivingApplication:x?.receivingApplication||"",receivingFacility:x?.receivingFacility||"",stage:stages.includes(x?.stage)?x.stage:stages[0],stages,requirements:labcorpRequirements,secretRef:"labcorp-"+createHash("sha256").update(clinic).digest("hex").slice(0,24),updatedAt:x?.updatedAt||"",liveConnectionAvailable:false});
 if(method==="GET")return view(existing);
 if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["clinic","expected",...fields].includes(k))||fields.some(k=>typeof body[k]!=="string"))fail(400,"Only non-secret Labcorp setup fields are accepted.");
 if(body.expected!==(existing?.updatedAt||""))fail(409,"Setup changed; reopen and try again.");
 const next=Object.fromEntries(fields.map(k=>[k,body[k].trim()]));
 if(next.accountNumber&&!/^[A-Za-z0-9]{8}$/.test(next.accountNumber))fail(400,"Enter the eight-character Labcorp account number or leave blank.");
 if(!stages.includes(next.stage)||fields.filter(k=>!["accountNumber","stage"].includes(k)).some(k=>!requiredId(next[k])))fail(400,"Check the non-secret vendor identifiers and onboarding stage.");
 const now=new Date().toISOString(),saved={...next,clinic,updatedAt:now,updatedBy:me.uid};
 await store.commit([{coll:"labcorpSetup",id:clinic,fields:saved},{coll:"labcorpSetupAudit",id:randomUUID(),createOnly:true,fields:{clinic,actor:me.uid,action:"setup updated",stage:next.stage,at:now}}]);
 return view(saved);
}
