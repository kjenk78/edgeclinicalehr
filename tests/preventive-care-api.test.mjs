import test from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs"),{saveRecords,loadDb}=await import("../lib/api.mjs");
const owner={kind:"admin",uid:"preventive-owner"},cfg={enabled:true,categories:{adult:true,lab:true,vaccine:true},encounterReminder:true};
const get=async(coll,id)=>JSON.parse((await store.get("records",coll+"__"+id)).data);
test("API settings and chart review persist only in the selected authorized clinic; stale saves retain history",async()=>{
 const c=(await loadDb(owner)).clinics[0],clinic=c.id,other="preventive-b",p={id:"preventive-p",clinic,name:"Synthetic Patient",dob:"1968-06-14",dx:[],medications:[]};
 await saveRecords(owner,{upserts:[{coll:"clinics",item:{...c,id:other,name:"Synthetic Clinic B"}},{coll:"patients",item:p}]});
 const sub={kind:"staff",uid:"sub",role:"Subadministrator",clinic},clinician={kind:"staff",uid:"clin",role:"Clinician",clinic},outsider={kind:"staff",uid:"out",role:"Subadministrator",clinic:other},nurse={kind:"staff",uid:"nurse",role:"Nurse",clinic};
 await assert.rejects(saveRecords(clinician,{upserts:[{coll:"clinics",item:{...c,preventiveCare:cfg,_preventiveCareSettingsEdit:true}}]}),e=>e.status===403);
 await assert.rejects(saveRecords(outsider,{upserts:[{coll:"clinics",item:{...c,preventiveCare:cfg,_preventiveCareSettingsEdit:true}}]}),e=>e.status===403);
 const updated=await saveRecords(sub,{upserts:[{coll:"clinics",item:{...c,preventiveCare:cfg,_preventiveCareSettingsEdit:true}}]});
 assert.equal(updated.preventiveRecords[0].item.preventiveCare.enabled,true);assert.equal((await get("clinics",clinic))._preventiveCareSettingsEdit,undefined);assert.equal((await get("clinics",other)).preventiveCare,undefined);
 const stale=await get("clinics",clinic);delete stale.preventiveCare;await saveRecords(owner,{upserts:[{coll:"clinics",item:stale}]});assert.equal((await get("clinics",clinic)).preventiveCare.enabled,true);
 const day=new Date().toISOString().slice(0,10),review={eligibility:"Eligible",history:"No prior completion verified",reviewedOn:day},prior=await get("patients",p.id),body={...prior,preventiveCareHistory:{crc:review},_preventiveCareReview:"crc"};
 await assert.rejects(saveRecords(nurse,{upserts:[{coll:"patients",item:structuredClone(body)}]}),e=>e.status===403);
 const saved=await saveRecords(clinician,{upserts:[{coll:"patients",item:body}]});
 assert.equal(saved.preventiveRecords[0].item.preventiveCareHistory.crc.eligibility,"Eligible");assert.equal((await get("patients",p.id))._preventiveCareReview,undefined);
 // Whole-record chart autosaves from stale or restricted sessions must preserve confirmed history.
 await saveRecords(owner,{upserts:[{coll:"patients",item:{...prior,phone:"555-0101"}}]});assert.equal((await get("patients",p.id)).preventiveCareHistory.crc.eligibility,"Eligible");
});
