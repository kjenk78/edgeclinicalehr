import { test } from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {loadDb,saveRecords,pharmacyPreferenceApi}=await import("../lib/api.mjs");
const {store}=await import("../lib/store.mjs");
const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
const me=(role,id)=>({kind:"staff",role,clinic:"access-clinic",uid:id,recordId:id});
const admin={kind:"admin",role:"Administrator",uid:"owner"};
const p={id:"patient-a",clinic:"access-clinic",name:"Fictional patient",dob:"1980-01-01",phone:"555-0100",allergies:"CLINICAL-ALLERGY",dx:[["Z00.00","CLINICAL-DIAGNOSIS"]],clinicalHistory:{narrative:"CLINICAL-HISTORY"},medications:[{id:"med1",name:"CLINICAL-MED"}],intakes:[{id:"i1",at:"2026-12-01",kind:"pc",answers:{sensitive:"PRIVATE-INTAKE"}}],screenings:[{id:"s1",kind:"phq",answers:["PRIVATE-SCREEN"],review:{note:"PRIVATE-REVIEW"}}],preferredPharmacy:{name:"Fictional Pharmacy"},unexpectedNewClinicalField:"PRIVATE-UNKNOWN"};
const n={id:"signed-a",clinic:p.clinic,patient:p.id,date:"2026-12-01",status:"Signed",cpt:"99213",dx:[["Z00.00","Billing code"]],providerSignature:{name:"Provider",at:"2026-12-01"},signedBody:{date:"2026-12-01",type:"Follow-up",provider:"Provider",cpt:"99213",dx:[["Z00.00","Billing code"]],history:"PRIVATE-SIGNED",p:"PRIVATE-PLAN"},history:"PRIVATE-SIGNED",addenda:[{text:"PRIVATE-ADDENDUM"}]};
const draft={...n,id:"draft-a",status:"Draft",providerSignature:null,signedBody:null,history:"PRIVATE-DRAFT"};
const hidden={...n,id:"hidden-a",masked:{reason:"PRIVATE-HIDDEN"}};
const viewers=[["Front desk","front",[]],["Billing","billing",[]],["Front desk","viewer",["encounters"]],["Front desk","chart",["clinicalchart"]],["Nurse","nurse",[]],["Clinician","doctor",[]]];
test("staff session payload exposes only authorized note and chart content; clinic isolation stays intact",async()=>{
  await store.commit([rec("clinics",{id:p.clinic,name:"Fictional clinic"}),rec("patients",p),rec("patients",{...p,id:"other",clinic:"other-clinic",name:"OTHER-CLINIC"}),rec("notes",n),rec("notes",draft),rec("notes",hidden),rec("orders",{id:"order1",clinic:p.clinic,patient:p.id,result:"PRIVATE-ORDER"}),rec("rxOrders",{id:"rx1",clinic:p.clinic,patient:p.id,name:"PRIVATE-RX"}),rec("nurseNotes",{id:"nn1",clinic:p.clinic,patient:p.id,comments:"PRIVATE-INJECTION"}),...viewers.map(([role,id,viewGrants])=>rec("staff",{id,clinic:p.clinic,role,access:{status:"Active",grants:[],viewGrants}}))]);
  const front=await loadDb(me("Front desk","front")),billing=await loadDb(me("Billing","billing")),viewer=await loadDb(me("Front desk","viewer")),chart=await loadDb(me("Front desk","chart")),nurse=await loadDb(me("Nurse","nurse")),doctor=await loadDb(me("Clinician","doctor"));
  for(const d of [front,billing,viewer,chart,nurse,doctor])assert.doesNotMatch(JSON.stringify(d),/OTHER-CLINIC/);
  for(const d of [front,billing]) { assert.doesNotMatch(JSON.stringify(d),/PRIVATE-|CLINICAL-HISTORY|CLINICAL-MED/);assert.equal(d.patients[0].allergies,"CLINICAL-ALLERGY");assert.equal(d.patients[0].dx[0][1],"CLINICAL-DIAGNOSIS");assert.equal(d.patients[0].clinicalReadRestricted,true);assert.equal(d.notes.find(x=>x.id===n.id).signedBody.cpt,"99213");assert.equal(d.notes.some(x=>x.id===hidden.id),false); }
  assert.deepEqual(viewer.notes.filter(x=>!x.restrictedSummary).map(x=>x.id),[n.id]);assert.equal(viewer.notes.some(x=>x.id===hidden.id),false);assert.match(viewer.notes.find(x=>x.id===n.id).history,/PRIVATE-SIGNED/);assert.doesNotMatch(JSON.stringify(viewer),/PRIVATE-DRAFT|PRIVATE-HIDDEN|PRIVATE-INTAKE/);
  assert.match(JSON.stringify(chart.patients),/PRIVATE-INTAKE/);assert.match(JSON.stringify(chart.orders),/PRIVATE-ORDER/);assert.doesNotMatch(JSON.stringify(chart.notes),/PRIVATE-/);
  assert.match(JSON.stringify(nurse.patients),/CLINICAL-MED/);assert.match(JSON.stringify(nurse.nurseNotes),/PRIVATE-INJECTION/);assert.doesNotMatch(JSON.stringify(nurse.notes),/PRIVATE-/);
  assert.match(JSON.stringify(doctor.notes),/PRIVATE-DRAFT/);
  // Grant removal is enforced on the next server read, not on browser claims.
  await store.commit([rec("staff",{id:"viewer",clinic:p.clinic,role:"Front desk",access:{status:"Active",grants:[],viewGrants:[]}})]);
  assert.doesNotMatch(JSON.stringify((await loadDb(me("Front desk","viewer"))).notes),/PRIVATE-/);
});
test("restricted patient autosave cannot wipe or edit withheld data or return full chart",async()=>{
  const front=me("Front desk","front");
  const partial=(await loadDb(front)).patients[0];partial.phone="555-0199";partial.allergies="FORGED";partial.dx=[];partial.clinicalHistory={narrative:"FORGED"};partial.medications=[];partial.intakes=[];partial.screenings=[];
  const result=await saveRecords(front,{upserts:[{coll:"patients",item:partial}]});
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE-|CLINICAL-HISTORY|CLINICAL-MED/);
  const stored=(await loadDb(admin)).patients.find(x=>x.id===p.id);
  assert.equal(stored.phone,"555-0199");assert.equal(stored.allergies,p.allergies);assert.deepEqual(stored.dx,p.dx);assert.deepEqual(stored.clinicalHistory,p.clinicalHistory);assert.deepEqual(stored.medications,p.medications);assert.deepEqual(stored.intakes,p.intakes);assert.deepEqual(stored.screenings,p.screenings);assert.equal(stored.unexpectedNewClinicalField,p.unexpectedNewClinicalField);
  await assert.rejects(saveRecords(front,{upserts:[{coll:"notes",item:{...n,id:"forged-note"}}]}),/view-only/);
  await saveRecords(front,{upserts:[{coll:"notes",item:{...n,history:"FORGED"}}]});
  assert.equal((await loadDb(admin)).notes.find(x=>x.id===n.id).history,n.history);
  await assert.rejects(saveRecords(front,{deletes:[{coll:"notes",id:draft.id}]}),/view-only/);
});

test("a kiosk can append a fictional response but cannot replace the old response",async()=>{
  const front=me("Front desk","front");
  await store.commit([rec("appointments",{id:"kiosk-appt",clinic:p.clinic,patient:p.id,status:"Checked in"}),rec("appointments",{id:"wrong-appt",clinic:p.clinic,patient:"different",status:"Checked in"})]);
  const partial=(await loadDb(front)).patients[0];
  partial.screenings=[{id:"s1",kind:"phq",answers:["FORGED"]},{id:"new-screen",kind:"phq",patient:p.id,appointment:"kiosk-appt",source:"Patient self-report",answers:[0,0,0],review:{note:"FORGED"}},{id:"wrong-screen",kind:"phq",patient:p.id,appointment:"wrong-appt",source:"Patient self-report",answers:[0]}];
  await saveRecords(front,{upserts:[{coll:"patients",item:partial}]});
  const stored=(await loadDb(admin)).patients.find(x=>x.id===p.id);
  assert.deepEqual(stored.screenings[0],p.screenings[0]);
  assert.equal(stored.screenings[1].id,"new-screen");assert.equal(stored.screenings[1].review,null);
  assert.equal(stored.screenings.length,2);
  assert.doesNotMatch(JSON.stringify(await loadDb(front)),/PRIVATE-SCREEN|FORGED/);
  // Retries cannot duplicate the recorded answer or overwrite it.
  await saveRecords(front,{upserts:[{coll:"patients",item:partial}]});
  assert.equal((await loadDb(admin)).patients.find(x=>x.id===p.id).screenings.length,2);
  await assert.rejects(saveRecords(front,{upserts:[{coll:"orders",item:{id:"forged",clinic:p.clinic,patient:p.id,test:"No"}}]}),/view-only/);
  await assert.rejects(saveRecords(front,{upserts:[{coll:"nurseNotes",item:{id:"forged",clinic:p.clinic,patient:p.id}}]}),/view-only/);
});

test("read-only staff autosaves never overwrite orders, and checkout sees only stock orders",async()=>{
  const front=me("Front desk","front"),stock={id:"stock1",clinic:p.clinic,patient:p.id,fulfillment:"stock",status:"Draft",name:"Fictional tablet",stockQty:30,provider:"Provider",events:[{action:"Created"}],internalNote:"PRIVATE-ORDER-NOTE"};
  await store.commit([rec("rxOrders",stock)]);
  const seen=(await loadDb(front)).rxOrders;assert.deepEqual(seen.map(x=>x.id),["stock1"]);assert.equal(seen[0].stockQty,30);assert.doesNotMatch(JSON.stringify(seen),/PRIVATE/);
  await saveRecords(front,{upserts:[{coll:"rxOrders",item:{...seen[0],overrideDispense:"forged",status:"Signed"}},{coll:"orders",item:{id:"order1",clinic:p.clinic,patient:p.id,result:"FORGED"}}]});
  const db=await loadDb(admin);assert.deepEqual(db.rxOrders.find(x=>x.id==="stock1"),stock);assert.equal(db.orders.find(x=>x.id==="order1").result,"PRIVATE-ORDER");
});
test("a handoff can be added at checkout but not rewritten",async()=>{
  const front=me("Front desk","front"),save=async h=>{const q=(await loadDb(front)).patients[0];q.dispenseHandoffs={...q.dispenseHandoffs,...h};await saveRecords(front,{upserts:[{coll:"patients",item:q}]});return (await loadDb(admin)).patients.find(x=>x.id===p.id).dispenseHandoffs};
  assert.equal((await save({d1:{by:"First"}})).d1.by,"First");const h=await save({d1:{by:"Changed"},d2:{by:"Second"}});assert.equal(h.d1.by,"First");assert.equal(h.d2.by,"Second");
});

test("login and clinic-access audit entries remain stored but are never sent to staff activity logs",async()=>{
 const clinic=p.clinic,rows=[
 {id:"auth-1",clinic,kind:"signin",msg:"Identity metadata"},
 {id:"auth-2",clinic,msg:"Administrator signed in to the clinic from PRIVATE-IP"},
 {id:"auth-3",clinic,msg:"Sign-in blocked for Fictional User from an unapproved location (PRIVATE-IP)"},
 {id:"auth-4",clinic,msg:"Clinic accessed: PRIVATE-CLINIC-LOGIN"},
 {id:"auth-5",clinic,msg:"Two-step sign-in set up by Person"},
 {id:"auth-6",clinic,msg:"Linked sign-in to another clinic"},
 {id:"auth-7",clinic,msg:"Clinic access updated"},
 {id:"operational",clinic,msg:"Provider signed encounter note"},
 {id:"patient-read",clinic,msg:"Signed encounter note viewed"},
 {id:"billing",clinic,msg:"Billing worksheet saved"}];
 await store.commit([rec("staff",{id:"sub",clinic,role:"Subadministrator",access:{status:"Active",reportAccess:{view:["audit"]}}}),...rows.map(r=>rec("audit",r))]);
 const permitted=await loadDb(admin);assert.ok(rows.every(r=>permitted.audit.some(x=>x.id===r.id)));
 for(const staff of [me("Subadministrator","sub"),me("Clinician","doctor")]){
  let db=await loadDb(staff);assert.deepEqual(db.audit.filter(x=>rows.some(r=>r.id===x.id)).map(x=>x.id).sort(),["billing","operational","patient-read"]);
  assert.doesNotMatch(JSON.stringify(db.audit),/PRIVATE-IP|PRIVATE-CLINIC-LOGIN|Sign-in blocked/);
 }
 assert.equal((await store.query("records",[["coll","audit"],["clinic",clinic]])).filter(r=>rows.some(x=>x.id===r.rid)).length,rows.length,"underlying audit records retained");
});
