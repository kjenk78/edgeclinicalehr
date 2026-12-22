import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
// Fictional data only.
const html=readFileSync(new URL("../dist/workspace.html",import.meta.url),"utf8");
const slice=(a,b)=>{const s=html.indexOf(a),e=html.indexOf(b,s);assert.ok(s>=0&&e>s);return html.slice(s,e)};
function setup(name="MedWoRx Prescription Weight Loss"){const db={clinics:[{id:"m",name},{id:"o",name:"Other clinic"}],patientCharges:[]};const ctx=vm.createContext({db,clinicId:"m"});vm.runInContext(slice("function postMedworxDispenseCharge(record){","function saveDispense(d){")+slice("function postMedworxAdministrationCharge(","function saveVaccine("),ctx);return {db,post:r=>ctx.postMedworxDispenseCharge(r),admin:(p,v)=>ctx.postMedworxAdministrationCharge(p,v,null)}}
const base={id:"d1",clinic:"m",patient:"p",date:"2026-12-21",at:"2026-12-21T00:00:00Z",by:"Clinician",quantity:1,unit:"Package",dose:"7.5 mg",name:"tirzepatide"};
test("full MedWoRx clinic name charges the patient who received it",()=>{const {db,post}=setup();post(base);assert.equal(db.patientCharges.length,1);assert.equal(db.patientCharges[0].amount,21900);assert.equal(db.patientCharges[0].patient,"p")});
for(const [patch,amount] of [[{dose:"7.5mg weekly"},21900],[{dose:"7.5 mg subcutaneously once weekly"},21900],[{unit:"Packet"},21900],[{name:"Tirzepatide (compounded)"},21900],[{name:"Semaglutide",dose:"0.25 mg"},9900],[{name:"Phentermine",unit:"Tablets",quantity:30,dose:"37.5 mg"},4900],[{name:"phentermine HCl",unit:"Capsule",quantity:45,dose:"37.5mg"},6500]])
 test("tolerant match "+JSON.stringify(patch),()=>{const {db,post}=setup();post({...base,...patch});assert.equal(db.patientCharges[0]?.amount,amount)});
for(const patch of [{dose:"7.4 mg"},{unit:"Vial"},{quantity:2},{name:"Test tablets"},{clinic:"o"}])
 test("still skipped "+JSON.stringify(patch),()=>{const {db,post}=setup();post({...base,...patch});assert.equal(db.patientCharges.length,0)});
test("other clinics never charge",()=>{const {db,post}=setup("Other practice");post(base);assert.equal(db.patientCharges.length,0)});
for(const [name,amount] of [["Cyanocobalamin 1000 mcg/mL",1000],["Vitamin B12 injection",1000],["Lipotropic injection",1800],["Lipo-B12 blend",1800],["Test saline",0]])
 test("injection "+name,()=>{const {db,admin}=setup();admin({id:"p",clinic:"m"},{id:"v",name,status:"Administered onsite",date:"2026-12-21"});assert.equal(db.patientCharges[0]?.amount||0,amount)});
