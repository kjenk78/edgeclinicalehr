import { HttpError } from "./api.mjs";
import { store } from "./store.mjs";
import { billingDefaults } from "./billing-automation-policy.mjs";
const fail=(status,message)=>{throw new HttpError(status,message)};
export async function insuranceSettingsApi(me,method,params,body){
 if(!me?.uid||me.kind!=="admin"||me.role!=="Administrator")fail(403,"Organization administrator access required.");
 if(!["GET","POST"].includes(method))fail(405,"Method not allowed.");
 if(method==="POST"&&(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["clinic","vendor"].includes(k))))fail(400,"Only clinic and preferred clearinghouse may be configured.");
 const clinic=method==="GET"?params.get("clinic"):body.clinic;
 if(typeof clinic!=="string"||!/^[-\w]{1,120}$/.test(clinic))fail(400,"Invalid clinic.");
 const row=await store.get("records","clinics__"+clinic);
 if(!row||row.coll!=="clinics"||row.clinic!==clinic)fail(404,"Clinic not found.");
 const record=JSON.parse(row.data);
 if(record.id!==clinic)fail(404,"Clinic not found.");
 if(record.access?.status==="Suspended")fail(403,"Clinic suspended.");
 const coll="insuranceBillingSettings";
 if(method==="POST"){
 if(![null,"availity","inovalon","claimmd"].includes(body.vendor))fail(400,"Invalid clearinghouse.");
 await store.commit([{coll,id:clinic,fields:{clinic,vendor:body.vendor||"",updatedAt:new Date().toISOString(),updatedBy:me.uid}}]);
 }
 const saved=await store.get(coll,clinic);
 return {...billingDefaults,clinic,vendor:["availity","inovalon","claimmd"].includes(saved?.vendor)?saved.vendor:null,activationAvailable:false,reason:"Clearinghouse certification and ledger integration required"};
}
