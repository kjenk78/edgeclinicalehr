// Clinic-scoped reporting and authorization for the existing inventory workflow.
import crypto from "node:crypto";
import {store} from "./store.mjs";
import {HttpError} from "./api.mjs";
const fail=(status,message)=>{throw new HttpError(status,message)};
const admin=me=>me.kind==="admin"||me.kind==="staff"&&me.role==="Subadministrator";
const text=(x)=>typeof x==="string"?x.trim():"";
const who=me=>me.name||me.email||"Organization administrator";
const parse=r=>r?JSON.parse(r.data):null;
const list=async(c,coll)=>(await store.query("records",[["clinic",c],["coll",coll]])).map(parse);
const lookup=async(c,coll,id,upserts=[])=>{
  if(!id)return null;
  const pending=upserts.find(u=>u.coll===coll&&u.item?.id===id&&u.item?.clinic===c)?.item;
  if(pending)return pending;
  const r=await store.get("records",coll+"__"+id);
  return r?.clinic===c?parse(r):null;
};
const actualStaff=async(me)=>me.kind==="staff"?parse(await store.get("records","staff__"+me.recordId)):null;
const clinical=(me,staff)=>me.kind==="admin"||me.kind==="staff"&&(["Clinician","Administrator"].includes(me.role)||staff?.isProvider);
const manage=(me,staff)=>clinical(me,staff)||admin(me)||staff?.access?.grants?.includes("inventory");
const moves=new Set(["Received","Count adjustment","Inventory count","Quarantined","Hold released","Visit dispense"]);
const adjust=new Set(["Count adjustment","Inventory count"]);
const invColl=new Set(["stockMoves","stockCounts","dispenses"]);
export const inventoryProtected=coll=>invColl.has(coll);
export async function guardInventory(me,coll,item,old,isDelete,upserts=[]){
  if(!inventoryProtected(coll))return item;
  // Stock events and posted counts remain append-only, even for administrators.
  if(isDelete)fail(403,"Inventory history cannot be deleted; use documented corrections.");
  if(old&&JSON.stringify(old)===JSON.stringify(item))return item;
  if(old&&(coll==="stockMoves"||coll==="dispenses"||coll==="stockCounts"&&old.status!=="In progress"))fail(403,"Posted inventory history is locked.");
  if(me.kind==="patient"||!me.uid)fail(403,"Staff authorization required.");
  const c=item.clinic;if(me.kind!=="admin"&&me.clinic!==c)fail(403,"Clinic access is restricted.");
  if(old&&old.clinic!==c)fail(403,"Inventory history cannot change clinic.");
  const staff=await actualStaff(me);
  if(coll==="stockCounts"){
    if(!manage(me,staff))fail(403,"Inventory count access required.");
    if(!["In progress","Posted","Cancelled"].includes(item.status))fail(400,"Invalid count status.");
    if(item.status==="Posted"){
      if(!admin(me))fail(403,"Only administrators or subadministrators can post inventory counts.");
      if(!old||!Array.isArray(item.lines)||!item.lines.length)fail(400,"Save count progress before posting.");
      if(item.lines.some(l=>l.postedDelta)&&!text(item.reason))fail(400,"Adjustment comments are required.");
      item.postedBy=who(me);item.postedByUid=me.uid;
    }
    return item;
  }
  if(coll==="stockMoves"){
    if(!moves.has(item.kind)||!Number.isSafeInteger(item.delta)||!text(item.reason)||text(item.reason).length>1000)fail(400,"A valid movement and explanatory comment are required.");
    const lot=await lookup(c,"stockLots",item.lot,upserts);if(!lot)fail(400,"Inventory lot not found.");
    if(adjust.has(item.kind)){
      if(!admin(me))fail(403,"Only administrators or subadministrators can make inventory adjustments.");
      if(!Number.isSafeInteger(item.before)||!Number.isSafeInteger(item.after)||item.before<0||item.after<0||item.after-item.before!==item.delta||!item.delta)fail(400,"Verify starting balance, actual count and adjustment.");
      const previous=(await list(c,"stockMoves")).filter(m=>m.lot===item.lot).reduce((a,m)=>a+Number(m.delta),0);
      if(previous!==item.before)fail(409,"Stock changed since the count. Refresh and recount.");
      if(upserts.filter(u=>u.coll==="stockMoves"&&u.item.lot===item.lot).length!==1)fail(409,"Post one verified adjustment per lot at a time.");
    }else if(item.kind==="Visit dispense"){
      if(!clinical(me,staff)||item.delta>=0)fail(403,"Clinician authorization required for stock dispensing.");
      const d=await lookup(c,"dispenses",item.dispense,upserts);
      if(!d||d.lot!==item.lot||d.quantity!==-item.delta)fail(400,"Supply movement requires its matching dispense record.");
    }else{
      if(!manage(me,staff))fail(403,"Inventory management access required.");
      if(item.kind==="Received"?item.delta<=0:item.delta!==0)fail(400,"Invalid quantity for movement.");
    }
    item.recordedByUid=me.uid;item.recordedBy=who(me);
    return item;
  }
  if(!clinical(me,staff))fail(403,"A clinician must record the authorized supply.");
  if(!Number.isSafeInteger(item.quantity)||item.quantity<=0||!text(item.provider)||!text(item.dispensedById))fail(400,"Prescriber and actual dispensing staff member are required.");
  const l=await lookup(c,"stockLots",item.lot,upserts);
  if(!l||l.item!==item.item)fail(400,"Lot does not match inventory product.");
  const source=item.rxOrder?await lookup(c,"rxOrders",item.rxOrder,upserts):await lookup(c,"notes",item.encounter,upserts);
  if(!source||source.patient!==item.patient||source.provider!==item.provider)fail(400,"Prescriber must match the linked order or encounter.");
  const clinic=parse(await store.get("records","clinics__"+c));
  const providers=(clinic?.scheduling?.providers||[]).filter(p=>p.name===item.provider&&p.active!==false);
  const providerStaff=(await list(c,"staff")).filter(s=>s.name===item.provider&&s.access?.status!=="Suspended"&&(["Clinician","Supervisor"].includes(s.role)||s.isProvider));
  if(providers.length!==1&&providerStaff.length!==1)fail(400,"Prescriber must be identified in the clinic provider roster.");
  if(providerStaff.length>1)fail(400,"Duplicate provider name; resolve the roster before dispensing.");
  let dispensedBy;
  if(item.dispensedById==="org-admin"&&me.kind==="admin")dispensedBy={id:"org-admin",name:who(me),role:"Administrator"};
  else dispensedBy=await lookup(c,"staff",item.dispensedById);
  if(!dispensedBy||dispensedBy.access?.status==="Suspended")fail(400,"Choose an active staff member at this clinic.");
  if(item.dispenseStaffConfirmed!==true)fail(400,"Confirm that the selected staff member was authorized and actually supplied the medication.");
  item.prescriberName=item.provider;item.prescriberStaffId=providerStaff[0]?.id||"";
  item.dispensedByName=dispensedBy.name;item.dispensedByRole=dispensedBy.role;
  item.recordedBy=who(me);item.recordedByUid=me.uid;
  return item;
}
const dateOk=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const localDate=v=>{if(dateOk(v))return v;const d=new Date(v);return Number.isFinite(+d)?new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit"}).format(d):""};
async function scope(me,c,report){
  if(!me.uid||!/^[-\w]{1,120}$/.test(c||"")||me.kind==="patient"||me.kind!=="admin"&&me.clinic!==c)fail(403,"Clinic access restricted.");
  const clinic=parse(await store.get("records","clinics__"+c));if(!clinic||clinic.access?.status==="Suspended")fail(403,"Clinic access restricted.");
  const s=await actualStaff(me);
  if(report?!(admin(me)||s?.access?.grants?.includes("reports")&&manage(me,s)):!(admin(me)||clinical(me,s)||s?.role==="Nurse"||s?.access?.grants?.includes("inventory")))fail(403,"Inventory permission required.");
  return clinic;
}
export async function inventoryApi(me,method,action,query,body){
  const c=method==="POST"?body?.clinic:query.get("clinic");
  const clinic=await scope(me,c,action!=="label");
  if(method==="POST"&&action==="label"){
    const d=await lookup(c,"dispenses",body.dispense);
    if(!d||d.void)fail(404,"Active dispensing record not found.");
    if(!Number.isInteger(body.copies)||body.copies<1||body.copies>10||!["4x2","3x2","sheet"].includes(body.size))fail(400,"Invalid label request.");
    const id=crypto.randomUUID(),event={id,clinic:c,dispense:d.id,actor:me.uid,actorName:who(me),role:me.role,at:new Date().toISOString(),copies:body.copies,size:body.size,action:"Label print requested"};
    await store.commit([{coll:"inventoryLabelAudit",id,fields:{clinic:c,data:JSON.stringify(event)},createOnly:true}]);return {ok:true};
  }
  if(method!=="GET"||action!=="report")fail(404,"Not found.");
  const from=query.get("from"),to=query.get("to");
  if(!dateOk(from)||!dateOk(to)||from>to)fail(400,"Select a valid date range.");
  const inRange=v=>{const d=localDate(v);return d&&d>=from&&d<=to};
  const [items,lots,allMoves,allCounts,allDispenses,patients,labelDocs,catalog]=await Promise.all(["stockItems","stockLots","stockMoves","stockCounts","dispenses","patients"].map(k=>list(c,k)).concat([store.query("inventoryLabelAudit",[["clinic",c]]),store.query("csmdCatalog",[["clinic",c]])]));
  const byItem=new Map(items.map(x=>[x.id,x])),byLot=new Map(lots.map(x=>[x.id,x])),byPatient=new Map(patients.map(x=>[x.id,x.name]));
  const bySchedule=new Map(catalog.map(x=>[x.item,x.schedule]));
  const enrich=l=>{const i=byItem.get(l.item)||{};return {item:l.item,name:i.name||"Unknown product",strength:i.strength||"",unit:i.unit||"",lot:l.number||"",expiry:l.expiry||"",schedule:bySchedule.get(l.item)||"Unverified"}};
  const inventory=lots.map(l=>({...enrich(l),quantity:allMoves.filter(m=>m.lot===l.id).reduce((a,m)=>a+Number(m.delta),0),quarantine:!!l.quarantine}));
  const movements=allMoves.filter(m=>inRange(m.at)).map(m=>({...enrich(byLot.get(m.lot)||{}),kind:m.kind,delta:m.delta,before:m.before??"",after:m.after??"",at:m.at,recordedBy:m.recordedBy||m.by||"",reason:m.reason||""}));
  const counts=allCounts.filter(x=>inRange(x.postedAt||x.startedAt)).flatMap(x=>(x.lines||[]).map(l=>({id:x.id,status:x.status,at:x.postedAt||x.startedAt,person:x.postedBy||x.startedBy,name:l.name,strength:l.strength,lot:l.lotNumber,expected:l.expected,actual:l.counted,variance:l.counted===""||l.counted==null?"":Number(l.counted)-Number(l.expected),postedDelta:l.postedDelta??"",reason:x.reason||"",note:l.note||""})));
  const dispenses=allDispenses.filter(x=>inRange(x.date||x.at)).map(x=>({id:x.id,date:x.date,name:x.name,strength:x.strength,quantity:x.quantity,unit:x.unit,lot:x.lotNumber,expiry:x.expiry,patient:byPatient.get(x.patient)||"Unknown patient",patientId:x.patient,prescriber:x.prescriberName||x.provider||"Not documented",dispensedBy:x.dispensedByName||"Not documented",recordedBy:x.recordedBy||x.by||"",order:x.rxOrder||"",status:x.void?"Void":"Recorded",schedule:bySchedule.get(x.item)||"Unverified"}));
  const labels=labelDocs.map(parse).filter(x=>inRange(x.at)).map(x=>({at:x.at,dispense:x.dispense,actorName:x.actorName,role:x.role,copies:x.copies,size:x.size,action:x.action}));
  return {clinic:clinic.name||c,from,to,generatedAt:new Date().toISOString(),inventory,movements,counts,dispenses,labels};
}
