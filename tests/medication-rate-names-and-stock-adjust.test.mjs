import { telnyxWorkspace } from "../lib/telnyx-workspace.mjs";
import { radiologyWorkspace } from "../lib/radiology-workspace.mjs";
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {aestheticConsentWorkspace} from "../lib/aesthetic-consent-workspace.mjs";
import {procedureWorkspace} from "../lib/procedure-workspace.mjs";
// Fictional data only.
const html=readFileSync(new URL("../dist/workspace.html",import.meta.url),"utf8");
const slice=(a,b)=>{const s=html.indexOf(a),e=html.indexOf(b,s);assert.ok(s>=0&&e>s,a);return html.slice(s,e)};
function setup(saved=true){
  const db={clinics:[{id:"m",name:"MedWoRx Weight Loss"}],patientCharges:[]},notices=[];
  const ctx=vm.createContext({db,clinicId:"m"});
  vm.runInContext(slice("function configuredMedicationRate(","function saveDispense(d){")+slice("function postMedworxAdministrationCharge(","function saveVaccine("),ctx);
  ctx.noChargeNotice=e=>notices.push(e.name);
  if(saved)db.clinics[0].medicationRates=JSON.parse(JSON.stringify(ctx.initialMedicationRates(db.clinics[0])));
  return {db,notices,rates:db.clinics[0].medicationRates,post:r=>ctx.postMedworxDispenseCharge({id:"d",clinic:"m",patient:"p",date:"2026-12-22",quantity:1,unit:"Packet",...r}),admin:name=>ctx.postMedworxAdministrationCharge({id:"p",clinic:"m"},{id:"v",name,status:"Administered onsite",date:"2026-12-22"},null)};
}
for(const saved of [false,true])for(const [r,amount] of [[{name:"Semaglutide injection",dose:"0.25 mg"},9900],[{name:"Tirzepatide/B12 compounded",dose:"5 mg",unit:"Kit"},20900],[{name:"Phentermine HCl",dose:"37.5 mg",unit:"Tablet",quantity:30},4900]])
  test(r.name+" bills with "+(saved?"saved":"default")+" prices",()=>{const x=setup(saved);x.post(r);assert.equal(x.db.patientCharges[0]?.amount,amount);assert.equal(x.notices.length,0)});
for(const [name,amount] of [["Vitamin B12",1000],["Lipo-B injection",1800]])
  test(name+" bills with saved prices",()=>{const x=setup();x.admin(name);assert.equal(x.db.patientCharges[0]?.amount,amount)});
test("an edited generic price applies to name variations",()=>{const x=setup();x.rates.find(r=>r.medication==="semaglutide"&&r.value===0.25).amountCents=12345;x.post({name:"Semaglutide injection",dose:"0.25 mg"});assert.equal(x.db.patientCharges[0].amount,12345)});
test("an exact product rate wins, including when inactive",()=>{const x=setup();x.rates.push({medication:"Semaglutide injection",unit:"weekly-dose-mg-monthly-supply",value:0.25,amountCents:5000,active:true});x.post({name:"Semaglutide injection",dose:"0.25 mg"});assert.equal(x.db.patientCharges[0].amount,5000);x.rates.at(-1).active=false;x.post({id:"d2",name:"Semaglutide injection",dose:"0.25 mg"});assert.equal(x.db.patientCharges.length,1);assert.equal(x.notices.length,1)});
test("staff are told when nothing matches",()=>{const x=setup();x.post({name:"Semaglutide",dose:"9 mg"});assert.equal(x.db.patientCharges.length,0);assert.deepEqual(x.notices,["Semaglutide"])});
function adjust(d,balance=40){
  const moves=[],toasts=[];
  const ctx=vm.createContext({stockAdjusters:()=>true,stockLot:()=>({id:"l",item:"i"}),lotBalance:()=>balance,toast:m=>{toasts.push(m)},addMove:(l,kind,delta)=>{const m={kind,delta};moves.push(m);return m},topName:()=>"A",audit(){},close(){},render(){},stockDetail(){}});
  vm.runInContext(slice("function saveStockAdjust(","\n"),ctx);
  ctx.saveStockAdjust({id:"l",confirmed:"on",reason:"Test",...d});return {move:moves[0],toasts};
}
test("add and remove change stock by the entered quantity",()=>{assert.equal(adjust({adjustMode:"Add stock",quantity:"5"}).move.after,45);assert.equal(adjust({adjustMode:"Remove stock",quantity:"5"}).move.after,35);assert.equal(adjust({adjustMode:"Correct physical count",quantity:"38"}).move.delta,-2)});
for(const d of [{adjustMode:"Add stock",quantity:""},{adjustMode:"Remove stock",quantity:""},{adjustMode:"Add stock",quantity:"0"},{adjustMode:"Remove stock",quantity:"41"},{adjustMode:"Add stock",quantity:"1.5"},{adjustMode:"Correct physical count",quantity:""}])
  test("rejects "+JSON.stringify(d),()=>{const r=adjust(d);assert.equal(r.move,undefined);assert.equal(r.toasts.length,1)});
test("every served-workspace patch still finds its target",()=>{
  const src=readFileSync(new URL("../server.mjs",import.meta.url),"utf8"),dist=n=>readFileSync(new URL("../dist/"+n,import.meta.url));
  const out=new Function("file","Buffer","procedureWorkspace","aestheticConsentWorkspace","telnyxWorkspace","radiologyWorkspace",src.slice(src.indexOf("const workspaceSource"),src.indexOf("const home = asset"))+";return realWorkspace")(dist,Buffer,procedureWorkspace,aestheticConsentWorkspace,telnyxWorkspace,radiologyWorkspace).toString();
  assert.ok(out.includes("https://edgeclinicalehr.com/api/sms/telnyx/webhook"));
  for(const m of ['table-wrap recent-dispense-table"','"Add / remove / adjust"','["inventoryAdjust","Adjust inventory"','if(k==="inventoryAdjust")p.add("inventory")','role==="Nurse"||hasGrant("inventoryAdjust")','(hasGrant("inventoryAdjust")||','return edgeClaimsDashboard(bs)','"adjustMode",['])assert.equal(out.split(m).length-1,1,m);
  const main=out.slice(out.indexOf('id="edge-main">')+15);new vm.Script(main.slice(0,main.indexOf("</script>")));
});
