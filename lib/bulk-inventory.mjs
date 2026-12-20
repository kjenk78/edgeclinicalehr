// Isolated, server-side fictional inventory ledger for workflow validation.
// Not a clinical inventory, prescription, or DEA-compliant system of record.
import crypto from "node:crypto";
import {store} from "./store.mjs";
import {HttpError} from "./api.mjs";
const fail=(status,message)=>{throw new HttpError(status,message)};
const string=(v,max=120)=>typeof v==="string"&&v.trim()&&v.trim().length<=max&&!/[\x00-\x1f]/.test(v)?v.trim():fail(400,"Complete all required fields.");
const count=(v,max=1000000)=>Number.isSafeInteger(v)&&v>0&&v<=max?v:fail(400,"Enter a positive whole number within the allowed range.");
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:fail(400,"Enter a valid date.");
const nowDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const uuid=()=>crypto.randomUUID();
const digest=s=>crypto.createHash("sha256").update(s).digest("hex");
export const referenceSchedule=name=>{
  const n=String(name??"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  const hits=[
    ["II",/\b(?:adderall|amphetamine|dextroamphetamine|lisdexamfetamine|methylphenidate|dexmethylphenidate|oxycodone|hydrocodone|morphine|hydromorphone|fentanyl|methadone)\b/],
    ["III",/\b(?:testosterone|buprenorphine|ketamine)\b/],
    ["IV",/\b(?:phentermine|adipex p|lomaira|alprazolam|clonazepam|lorazepam|diazepam|temazepam|zolpidem|tramadol|modafinil|armodafinil)\b/],
    ["V",/\b(?:pregabalin|lacosamide)\b/]
  ].filter(([,pattern])=>pattern.test(n));
  return hits.length===1?hits[0][0]:null;
};
const allowed=async(me,c)=>{
  if(!me.uid||!(me.kind==="admin"||(me.kind==="staff"&&me.role==="Subadministrator"&&me.clinic===c)))fail(403,"Restricted to authorized clinic administrators.");
  if(typeof c!=="string"||!/^[-\w]{1,120}$/.test(c))fail(400,"Invalid clinic.");
  const clinic=await store.get("records","clinics__"+c);
  if(!clinic)fail(404,"Clinic not found.");
  if(JSON.parse(clinic.data).access?.status==="Suspended")fail(403,"Clinic access suspended.");
};
const enabled=()=>process.env.EDGE_BULK_PILOT==="1";
export function reconstruct(events){
  const lots=new Map(),packs=new Map();
  for(const e of events){
    if(e.type==="receive") lots.set(e.lot,{...e,loose:e.units,initial:e.units});
    if(e.type==="pack"){
      const l=lots.get(e.lot);
      for(const p of e.packages){packs.set(p.id,{...p,lot:e.lot,expiry:e.expiry,state:"Prepared",preparedAt:e.at});l.loose-=p.units}
    }
    if(e.type==="adjust"){const l=lots.get(e.lot);l.loose+=e.delta;for(const id of e.removedPackages){const p=packs.get(id);p.state="Adjusted out";p.adjustmentAt=e.at;}}
    if(e.type==="test-dispense")for(const id of e.packages){const p=packs.get(id);p.state="Simulated supply";p.case=e.case;p.suppliedAt=e.at;}
  }
  return {lots:[...lots.values()].map(l=>{
    const ps=[...packs.values()].filter(p=>p.lot===l.lot),available=ps.filter(p=>p.state==="Prepared");
    return {...l,packages:ps,prepared:available.reduce((a,p)=>a+p.units,0),onHand:l.loose+available.reduce((a,p)=>a+p.units,0),supplied:ps.filter(p=>p.state==="Simulated supply").reduce((a,p)=>a+p.units,0)};
  })};
}
const read=async(c)=>{
  const rows=(await store.query("bulkPilotEvents",[["clinic",c]])).map(r=>JSON.parse(r.data)).sort((a,b)=>a.seq-b.seq);
  // Sequence integrity is checked to avoid reporting apparent balances if a row vanished.
  let prev="";
  for(let i=0;i<rows.length;i++){const {hash,...e}=rows[i];if(e.seq!==i+1||e.previous!==prev||digest(JSON.stringify(e))!==hash)fail(503,"Ledger integrity check failed. Do not use totals.");prev=hash;}
  return rows;
};
const state=events=>({mode:"fictional-pilot",enabled:enabled(),...reconstruct(events),events});
// Search only the public product identifier. No clinic or patient data is transmitted.
export async function lookupNdc(ndc, fetchImpl=fetch){
  if(typeof ndc!=="string"||!/^\d{4,5}-\d{3,4}-\d{1,2}$/.test(ndc))fail(400,"Enter the original hyphenated package NDC from the product label.");
  const u=new URL("https://api.fda.gov/drug/ndc.json");
  u.searchParams.set("search",'packaging.package_ndc:"'+ndc+'"');
  u.searchParams.set("limit","20");
  let r;
  try{r=await fetchImpl(u,{signal:AbortSignal.timeout(8000),headers:{"Accept":"application/json"}})}catch{fail(503,"FDA lookup unavailable; verify manually.")}
  if(r.status===404)return {status:"No match — verify manually",matches:[]};
  if(!r.ok)fail(503,"FDA lookup unavailable; verify manually.");
  let j;try{j=await r.json()}catch{fail(503,"FDA response unreadable; verify manually.")}
  const matches=(Array.isArray(j.results)?j.results:[]).filter(x=>x.packaging?.some(p=>p.package_ndc===ndc)).map(x=>({ndc,product:String(x.generic_name||x.brand_name||"Unknown").slice(0,160),brand:String(x.brand_name||"").slice(0,160),labeler:String(x.labeler_name||"").slice(0,160),schedule:["CI","CII","CIII","CIV","CV"].includes(x.dea_schedule)?x.dea_schedule:"Unknown"}));
  return {status:matches.length===1?"Reference result — verify exact product and state schedule":"No unique match — verify manually",matches,updated:j.meta?.last_updated||""};
}
export async function bulkApi(me,method,action,query,body){
  const c=method==="POST"?body?.clinic:query.get("clinic");
  await allowed(me,c);
  if(method==="GET"&&action==="lookup")return lookupNdc(query.get("ndc"));
  if(method==="GET"&&action==="status")return enabled()?state(await read(c)):{mode:"fictional-pilot",enabled:false,lots:[],events:[]};
  if(!enabled())fail(403,"Fictional bulk pilot disabled on this server.");
  const events=await read(c);
  if(method==="GET"&&action==="export")return {...state(events),warning:"FICTIONAL WORKFLOW TEST — NOT AN OFFICIAL INVENTORY"};
  if(method!=="POST")fail(404,"Not found.");
  if(body.confirmed!==true)fail(400,"Confirm this is a fictional test transaction, not real stock.");
  const req=string(body.request,80);if(!/^[\w-]+$/.test(req))fail(400,"Invalid request identifier.");
  const retry=events.find(x=>x.request===req);
  if(retry)return {ok:true,alreadyRecorded:true,event:retry};
  if(events.length>=3000)fail(409,"Pilot ledger limit reached.");
  const snapshot=reconstruct(events);
  const base={seq:events.length+1,previous:events.at(-1)?.hash||"",request:req,at:new Date().toISOString(),actor:me.uid,actorName:String(me.name||me.role||"Administrator").slice(0,120),type:action};
  let e;
  if(action==="receive"){
    const name=string(body.name),strength=string(body.strength,80),supplier=string(body.supplier),invoice=string(body.invoice),manufacturer=string(body.manufacturer),lotNumber=string(body.lotNumber),ndc=string(body.ndc,20),expiry=date(body.expiry),received=date(body.received);
    if(!/^\d{4,5}-\d{3,4}-\d{1,2}$|^\d{11}$/.test(ndc))fail(400,"Enter the labeled NDC format (hyphenated or 11 digits).");
    const suggested=referenceSchedule(name),schedule=body.schedule;
    if(!["II","III","IV","V","Noncontrolled","Unclassified"].includes(schedule)||suggested&&schedule!==suggested)fail(400,"Resolve the reference schedule before receipt; known controlled substances cannot be marked noncontrolled in the pilot.");
    if(expiry<received||received>nowDate())fail(400,"Verify receipt and expiration dates.");
    if(events.some(x=>x.type==="receive"&&x.supplier===supplier&&x.invoice===invoice&&x.lotNumber===lotNumber&&x.ndc===ndc))fail(409,"This shipment line is already recorded.");
    const containers=count(body.containers,1000),unitsPerContainer=count(body.unitsPerContainer),units=containers*unitsPerContainer;
    if(units>1000000||body.physicalCount!==units)fail(400,"Exact physical count must equal received units; resolve discrepancies before posting.");
    e={...base,lot:uuid(),name,strength,supplier,invoice,manufacturer,lotNumber,ndc,schedule,expiry,received,containers,unitsPerContainer,units,physicalCount:units};
  }else{
    const l=snapshot.lots.find(x=>x.lot===body.lot);if(!l)fail(404,"Shipment not found.");
    if(action==="pack"){
      if(l.schedule==="Unclassified"||l.expiry<nowDate())fail(409,"Resolve classification or expired stock before packaging.");
      if(!Array.isArray(body.lines)||!body.lines.length||body.lines.length>10)fail(400,"Enter one or more package sizes.");
      const expiry=date(body.expiry);
      if(expiry>l.expiry||expiry<nowDate())fail(400,"Package expiration cannot exceed source expiration or be expired.");
      const packages=[];for(const line of body.lines){const vials=count(line.vials,200),units=count(line.units,10000);if(packages.length+vials>200)fail(400,"At most 200 test vials per batch.");for(let i=0;i<vials;i++)packages.push({id:uuid(),units})}
      const units=packages.reduce((a,p)=>a+p.units,0);
      if(units>l.loose||body.physicalCount!==units)fail(409,"Verify exact count and available loose stock.");
      e={...base,lot:l.lot,batch:uuid(),units,expiry,packages};
    }else if(action==="test-dispense"){
      const ids=body.packages;
      if(!Array.isArray(ids)||!ids.length||ids.length>200||new Set(ids).size!==ids.length)fail(400,"Select distinct prepared packages.");
      const ps=ids.map(id=>l.packages.find(p=>p.id===id&&p.state==="Prepared"&&p.expiry>=nowDate()));
      if(ps.some(p=>!p))fail(409,"Package unavailable, expired or already supplied.");
      if(!["TEST-PRESCRIBER-A","TEST-PRESCRIBER-B"].includes(body.prescriber)||!["TEST-STAFF-A","TEST-STAFF-B"].includes(body.dispenser))fail(400,"Select fictional prescriber and dispensing staff.");
      e={...base,lot:l.lot,packages:ids,units:ps.reduce((a,p)=>a+p.units,0),case:"TEST-"+uuid().slice(0,8),prescriber:body.prescriber,dispenser:body.dispenser};
    }else if(action==="adjust"){
      const reason=string(body.reason,500),after=body.after,ids=body.removedPackages||[];
      if(!Number.isSafeInteger(after)||after<0||after>1000000||body.before!==l.loose||!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.length>200)fail(409,"Refresh and verify current loose count and selected vial IDs.");
      const removed=ids.map(id=>l.packages.find(p=>p.id===id&&p.state==="Prepared"));
      if(removed.some(x=>!x)||after===l.loose&&!ids.length)fail(400,"Select available vials or a changed physical count.");
      e={...base,lot:l.lot,before:l.loose,after,delta:after-l.loose,removedPackages:ids,removedUnits:removed.reduce((a,p)=>a+p.units,0),reason};
    }else if(action==="count"){
      const loose=body.loose,prepared=body.prepared;
      if(!Number.isSafeInteger(loose)||loose<0||loose>1000000||!Number.isSafeInteger(prepared)||prepared<0||prepared>1000000||!["Opening","Closing","Spot check"].includes(body.period))fail(400,"Enter exact physical counts and count timing.");
      e={...base,lot:l.lot,period:body.period,expectedLoose:l.loose,expectedPrepared:l.prepared,actualLoose:loose,actualPrepared:prepared,varianceLoose:loose-l.loose,variancePrepared:prepared-l.prepared};
      // Discrepancies are retained; no silent balancing adjustment.
    }else fail(404,"Not found.");
  }
  e.hash=digest(JSON.stringify(e));
  // Every clinic event has one unique sequence key. A stale concurrent reader cannot
  // post an additional event at that sequence; refresh and re-evaluate the balance.
  try{await store.commit([{coll:"bulkPilotEvents",id:digest(c+"|"+e.seq),fields:{clinic:c,seq:String(e.seq),data:JSON.stringify(e)},createOnly:true}]);}
  catch{const fresh=await read(c),same=fresh.find(x=>x.request===req);if(same)return {ok:true,alreadyRecorded:true,event:same};fail(409,"Ledger changed while saving. Refresh and verify counts before retrying.");}
  return {ok:true,event:e};
}
