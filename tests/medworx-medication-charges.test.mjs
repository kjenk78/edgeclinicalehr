import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {medworxMedicationPrices} from "../lib/medworx-medication-prices.mjs";
const html=readFileSync(new URL("../dist/workspace.html",import.meta.url),"utf8");
const start=html.indexOf("function configuredMedicationRate(");
const end=html.indexOf("function saveDispense(d){",start);
assert.ok(start>=0&&end>start);
function setup(){const db={clinics:[{id:"m",name:"MedWoRx Weight Loss"},{id:"o",name:"Other clinic"}],patientCharges:[]};const ctx=vm.createContext({db});vm.runInContext(html.slice(start,end),ctx);const a=html.indexOf("function postMedworxAdministrationCharge("),b=html.indexOf("function saveVaccine(d){",a);ctx.clinicId="m";vm.runInContext(html.slice(a,b),ctx);return {db,post:r=>ctx.postMedworxDispenseCharge(r),admin:(p,v,n)=>ctx.postMedworxAdministrationCharge(p,v,n)}}
const base={id:"d1",clinic:"m",patient:"p",encounter:"e",date:"2026-12-21",at:"2026-12-21T00:00:00Z",by:"Clinician",quantity:1,unit:"Package",dose:"7.5 mg",name:"tirzepatide"};
for(const row of medworxMedicationPrices)test(row.code,()=>{const {db,post,admin}=setup();const injection=row.unit==="injection",tablet=row.unit==="tablets";if(injection)admin({id:"p",clinic:"m"},{id:"v",name:row.medication,status:"Administered onsite",date:base.date,recordedAt:base.at,by:base.by,encounter:"e"});else post({...base,name:row.medication,unit:injection?"Syringe":tablet?"Tablet":"Package",quantity:tablet?row.value:1,dose:row.value+" mg"});assert.equal(db.patientCharges.length,1);assert.equal(db.patientCharges[0].amount,row.amountCents);assert.equal(db.patientCharges[0].claim,"");assert.equal(db.patientCharges[0].selfPay,true)});
test("duplicate, including voided charge",()=>{const {db,post}=setup();post(base);db.patientCharges[0].void={reason:"correction"};post(base);assert.equal(db.patientCharges.length,1)});
for(const patch of [{clinic:"o"},{unit:"Vial"},{quantity:4},{dose:"unknown"},{void:true},{name:"unknown"},{name:"cyanocobalamin",unit:"mL"},{name:"lipotropic",unit:"Syringe",quantity:2}])test("reject "+JSON.stringify(patch),()=>{const {db,post}=setup();post({...base,...patch});assert.equal(db.patientCharges.length,0)});
test("all three dispensing paths call posting",()=>{assert.equal((html.match(/db\.dispenses\.push\((record|rec)\);postMedworxDispenseCharge\(\1\);/g)||[]).length,3)});

for(const name of ["cyanocobalamin","lipotropic"])test(name+" dispensing never bills",()=>{const {db,post}=setup();post({...base,name,unit:"Syringe"});assert.equal(db.patientCharges.length,0)});
test("administration only, clinic isolation and duplicate protection",()=>{const {db,admin}=setup();const p={id:"p",clinic:"m"},v={id:"v",name:"Lipotropic Injection",status:"Administered onsite",date:base.date,encounter:"e"};admin(p,{...v,status:"Historical / outside record"});admin({...p,clinic:"o"},v);assert.equal(db.patientCharges.length,0);admin(p,v);admin(p,v);assert.equal(db.patientCharges.length,1);assert.equal(db.patientCharges[0].amount,1800)});

test("clinic-specific rates preserve historical charge and prevent replay",()=>{const {db,post}=setup();const c=db.clinics[0];c.medicationRates=[{medication:"tirzepatide",unit:"weekly-dose-mg-monthly-supply",value:7.5,amountCents:21900}];post(base);c.medicationRates[0].amountCents=24900;post(base);post({...base,id:"d2"});assert.equal(db.patientCharges.length,2);assert.equal(db.patientCharges[0].amount,21900);assert.equal(db.patientCharges[0].pricingSnapshot.amountCents,21900);assert.equal(db.patientCharges[1].amount,24900);post({...base,id:"d3",clinic:"o"});assert.equal(db.patientCharges.length,2)});
test("B12 and lipotropic bill once per patient per day across the SOAP note and the nurse injection note",()=>{const {db,admin}=setup();const p={id:"p",clinic:"m"};
  admin(p,{id:"vac1",name:"Vitamin B12 (cyanocobalamin) injection",status:"Administered onsite",date:base.date,encounter:"e"});
  admin(p,{id:"nn-1",name:"B12",status:"Administered onsite",date:base.date,encounter:""});
  assert.equal(db.patientCharges.length,1);assert.equal(db.patientCharges[0].amount,1000);
  admin(p,{id:"nn-2",name:"Lipotropic",status:"Administered onsite",date:base.date,encounter:""});assert.equal(db.patientCharges.length,2);
  db.patientCharges[0].void={reason:"error"};admin(p,{id:"nn-3",name:"cyanocobalamin",status:"Administered onsite",date:base.date});assert.equal(db.patientCharges.length,3);
});
test("nurse injection note posts the administration charge",()=>{const i=html.indexOf("function saveNurseNote(");assert.match(html.slice(i,i+3000),/postMedworxAdministrationCharge\(p,\{id:n\.id,name:n\.medication/)});
