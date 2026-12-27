// Tennessee CSMD readiness pilot. All exports are synthetic test fixtures.
// No production report or transport is implemented. No secrets or PHI in exports.
import crypto from "node:crypto";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";
import { csmdSiteSummary } from "./csmd-site.mjs";

const SCHEDULES = ["II","III","IV","V","Noncontrolled"];
const id = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v);
const dateOk = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
const fail = (status,message) => {throw new HttpError(status,message)};
const scope = async (me,c) => {
  if (!me.uid || !(me.kind === "admin" || (me.kind === "staff" && me.role === "Subadministrator" && me.clinic === c))) fail(403,"CSMD reporting is restricted to authorized clinic administrators.");
  if (!id(c)) fail(400,"Invalid clinic.");
  const clinic = await store.get("records","clinics__"+c);
  if (!clinic) fail(404,"Clinic not found.");
  if (JSON.parse(clinic.data).access?.status === "Suspended") fail(403,"Clinic access is suspended.");
  if (JSON.parse(clinic.data).csmd?.enabled === false) fail(403,"CSMD tools are turned off for this clinic.");
};
const records = async (c,coll) => (await store.query("records",[["clinic",c],["coll",coll]])).map(r=>JSON.parse(r.data)).filter(x=>x.clinic===c);
const getRecord = async (c,coll,rid) => {
  if(!id(rid))fail(400,"Invalid record identifier.");
  const doc=await store.get("records",coll+"__"+rid);
  if(!doc || doc.clinic!==c || JSON.parse(doc.data).clinic!==c)fail(404,"Record not found in this clinic.");
  return JSON.parse(doc.data);
};
const key = (c,r) => crypto.createHash("sha256").update(JSON.stringify([c,r])).digest("hex");
const digest = r => crypto.createHash("sha256").update(JSON.stringify(r)).digest("hex");
// Deleting an item from the catalog does not change the product that was classified.
const product = ({removed,...s}) => s;
const compare = (a,b) => a.localeCompare(b);
const audit = (c,me,action,target) => ({coll:"csmdAudit",id:crypto.randomUUID(),createOnly:true,fields:{clinic:c,actor:me.uid,action,target,at:new Date().toISOString()}});
// Compounded products often have no NDC; for them the NDC is optional (validated only when entered).
const catalogValid = x => x && SCHEDULES.includes(x.schedule) && (x.schedule==="Noncontrolled" || /^\d{11}$/.test(x.ndc||"") || x.compounded===true && !x.ndc);
const state = async (c,date) => {
  // Reconcile the durable server copy, not unsaved browser notes.
  const [stock,dispenses,catalog,reviews] = await Promise.all([records(c,"stockItems"),records(c,"dispenses"),store.query("csmdCatalog",[["clinic",c]]),store.query("csmdReview",[["clinic",c]])]);
  const classifications = new Map(catalog.map(x=>[x.item,x]));
  const reviewed = new Map(reviews.map(x=>[x.dispense,x]));
  const items = stock.map(s=>{const x=classifications.get(s.id);const valid=catalogValid(x)&&x.stockHash===digest(product(s));return {id:s.id,name:s.name,strength:s.strength,schedule:valid?x.schedule:"Unclassified",ndc:valid?x.ndc:"",classificationAt:valid?x.at:""};});
  const byItem = new Map(items.map(x=>[x.id,x]));
  const events = dispenses.filter(d=>d.date===date || !dateOk(d.date)).map(d=>{
    const cata=byItem.get(d.item);
    const r=reviewed.get(d.id);
    // Any source edit or classification change invalidates a previous attestation.
    const same = r && r.sourceHash===digest(d) && r.catalogHash===digest(cata||null);
    const review = same ? r.disposition : "";
    let status;
    if (d.void) status="Void / correction review";
    else if(!dateOk(d.date)) status="Invalid dispense date";
    else if(!cata || cata.schedule==="Unclassified")status="Classification needed";
    else if(cata.schedule==="Noncontrolled")status="Documented noncontrolled";
    else if(review==="confirmed")status="Confirmed supply · reporting fields needed";
    else if(review==="excluded")status="Exclusion documented · verify with CSMD";
    else status="Actual supply needs review";
    return {id:d.id,date:d.date||"",item:d.item,name:d.name,strength:d.strength,quantity:d.quantity,unit:d.unit,schedule:cata?.schedule||"Unclassified",status,review,reason:same?r.reason:"",canReview:!d.void&&dateOk(d.date)&&cata&&SCHEDULES.slice(0,4).includes(cata.schedule)};
  }).sort((a,b)=>compare(String(a.date),String(b.date))||compare(String(a.id),String(b.id)));
  return {clinic:c,date,mode:"test-only",liveTransmission:false,siteSetup:await csmdSiteSummary(c),items,events,reviewCount:events.filter(x=>x.status!=="Documented noncontrolled").length,
    notice:"Readiness only. Does not certify a complete reporting period or replace required state reports. No patient records are exported."};
};

// Fictional placeholders deliberately cannot represent a registered dispenser or prescription.
// Candidate formatting follows TN manual v2.2. State must approve its required test identifiers,
// required field set, delimiter handling, and zero-report convention before any transmission.
export function buildTestFile(kind, now=new Date()) {
  if(!["dispense","zero"].includes(kind))fail(400,"Select a synthetic test type.");
  const d=now.toISOString().slice(0,10).replace(/-/g,""),t=now.toISOString().slice(11,19).replace(/:/g,"");
  const control="TEST-"+crypto.randomUUID().replace(/-/g,"").slice(0,20);
  const seg=(...fields)=>fields.join("*")+"~";
  const header=seg("TH","4.2A",control,"01","",d,t,"T","","");
  const info=seg("IS","FICTIONAL","EdgeClinical TEST ONLY",kind==="zero"?"Synthetic zero example "+d:"Synthetic dispensing example");
  const pha=seg("PHA","","","TESTDEA00","FICTIONAL TEST CLINIC","100 Example Street","","Example","TN","00000","0000000000","Test Contact","","","");
  let detail;
  if(kind==="dispense"){
    const pat=seg("PAT","","","","","","","Example","Synthetic","","","","100 Example Street","","Example","TN","00000","0000000000","19800101","U","01","","","","");
    const dsp=seg("DSP","00","TEST-RX-001",d,"0",d,"0","01","00000000000","1","1","01","01","00","","","01",d,"","","","","1","","","");
    const pre=seg("PRE","","TESTDEA01","","","Example","Provider","","0000000000","","");
    detail=[pat,dsp,pre];
  }else{
    // Manual p.47/p.48 zero-report marker conventions require state confirmation.
    detail=[seg("PAT","","","","","","","","Report","Zero","","","","","","","","","","","",""),seg("DSP","","","","",d,"","","","","","","","","","","",""),seg("PRE","","",""),seg("CDI","","",""),seg("AIR","")];
  }
  const core=[pha,...detail];const pharmacyTrailer=seg("TP",String(core.length+1));
  const all=[header,info,...core,pharmacyTrailer];
  const trailer=seg("TT",control,String(all.length+1));
  return { filename:"SYNTHETIC-TEST-ONLY-"+kind+"-"+d+".dat",content:[...all,trailer].join("\n")+"\n",testOnly:true,warning:"Fictional identifiers; candidate file for format review only — not state-approved or ready for upload."};
}
export async function csmdApi(me,method,action,query,body) {
  const c=method==="POST"?body?.clinic:query.get("clinic");
  await scope(me,c);
  if(method==="GET"&&action==="status"){
    const date=query.get("date");
    if(!dateOk(date))fail(400,"Select a valid reporting date.");
    return state(c,date);
  }
  if(method==="GET"&&action==="test")return buildTestFile(query.get("kind"));
  if(method==="POST"&&action==="catalog"){
    const s=await getRecord(c,"stockItems",body.item);
    const schedule=body.schedule,ndc=String(body.ndc||"").trim();
    const compounded=s.compounded===true,ndcOptional=schedule==="Noncontrolled"||compounded;
    if(!SCHEDULES.includes(schedule)|| (!ndcOptional&&!/^\d{11}$/.test(ndc))||body.confirmed!==true)fail(400,"Verify the schedule and exact 11-digit NDC (required for controlled products that are not compounded).");
    if(ndcOptional&&ndc&&!/^\d{11}$/.test(ndc))fail(400,"Enter a valid 11-digit NDC or leave it blank.");
    const row={clinic:c,item:s.id,schedule,ndc,compounded,stockHash:digest(product(s)),actor:me.uid,at:new Date().toISOString()};
    await store.commit([{coll:"csmdCatalog",id:key(c,s.id),fields:row},audit(c,me,"Catalog classification verified",s.id)]);
    return {ok:true};
  }
  if(method==="POST"&&action==="review"){
    const d=await getRecord(c,"dispenses",body.dispense),s=await getRecord(c,"stockItems",d.item);
    const cat=await store.get("csmdCatalog",key(c,s.id));
    if(d.void||!dateOk(d.date)||!catalogValid(cat)||!SCHEDULES.slice(0,4).includes(cat.schedule)||cat.stockHash!==digest(product(s)))fail(409,"Classify the item and recheck the active supply before review.");
    if(!["confirmed","excluded"].includes(body.disposition)||body.confirmed!==true)fail(400,"Confirm actual disposition.");
    const reason=String(body.reason||"").trim();
    // Reason codes, not free-text patient data. Exclusion is never automatically accepted.
    const reasons=["Administered in clinic — verify exemption","Other potential exemption — state review required"];
    if(body.disposition==="excluded"&&!reasons.includes(reason))fail(400,"Choose the potential exclusion reason.");
    const catalogHash=digest({id:s.id,name:s.name,strength:s.strength,schedule:cat.schedule,ndc:cat.ndc,classificationAt:cat.at});
    const row={clinic:c,dispense:d.id,disposition:body.disposition,reason:body.disposition==="excluded"?reason:"",sourceHash:digest(d),catalogHash,actor:me.uid,at:new Date().toISOString()};
    await store.commit([{coll:"csmdReview",id:key(c,d.id),fields:row},audit(c,me,"Supply disposition reviewed",d.id)]);
    return {ok:true};
  }
  fail(404,"Not found.");
}
