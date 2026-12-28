// Clinic-scoped reporting and authorization for the existing inventory workflow.
import { linkedClinician, assertOrderPin } from "./sign-pin.mjs";
import crypto from "node:crypto";
import {store} from "./store.mjs";
import {HttpError} from "./api.mjs";
import {searchProducts,shipmentNdc,validPackageNdc} from "./ndc-lookup.mjs";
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
const moves=new Set(["Received","Count adjustment","Inventory count","Quarantined","Hold released","Visit dispense","Administered onsite","Dispense reversal","Vial preparation"]);
const adjust=new Set(["Count adjustment","Inventory count"]);
const receiptSchedule=new Set(["II","III","IV","V","Noncontrolled"]),countTiming=new Set(["Opening of business","Close of business","Spot check"]);
const invColl=new Set(["stockMoves","stockCounts","dispenses","rxOrders","stockItems"]);
export const inventoryProtected=coll=>invColl.has(coll);
export async function guardInventory(me,coll,item,old,isDelete,upserts=[]){
  if(!inventoryProtected(coll))return item;
  if(coll==="stockItems"){
    if(isDelete){if(old?.ndc||old?.compounded)fail(403,"Retain catalog identity for audit.");return item}
    // Deleting and restoring go through the administrator's own action below, never an ordinary save.
    if(JSON.stringify(item.removed)!==JSON.stringify(old?.removed)){if(old?.removed)item.removed=old.removed;else delete item.removed}
    if(item.ndc&&!validPackageNdc(item.ndc))fail(400,"Use the exact hyphenated package NDC.");
    if(old?.ndc&&(old.ndc!==item.ndc||old.name!==item.name||old.strength!==item.strength||old.unit!==item.unit))fail(403,"Create a new catalog item rather than changing a received NDC identity.");
    if(item.bulk&&!["Tablet","Capsule"].includes(item.unit))fail(400,"Bulk supply must be counted in tablets or capsules.");
    if((item.ndc||item.compounded||!!item.bulk!==!!old?.bulk)&&!manage(me,await actualStaff(me)))fail(403,"Inventory management access required.");
    return item;
  }
  if(coll==="rxOrders"){
    const linked=r=>r?.fulfillment==="stock"&&(r.dispenseId||r.status==="Signed • dispensed onsite");
    if(!linked(old)&&!linked(item))return item;
    if(old&&linked(old)){if(!isDelete&&JSON.stringify(old)===JSON.stringify(item))return item;fail(403,"Posted stock prescription is locked.")}
    if(isDelete)fail(403,"Posted stock prescription is locked.");
    const d=upserts.find(u=>u.coll==="dispenses"&&u.item?.id===item.dispenseId)?.item;
    if(!d||d.rxOrder!==item.id)fail(400,"Signed stock prescription requires its linked dispense in the same save.");
    await verifyStockRx(me,item,d,upserts);
    const product=await lookup(d.clinic,"stockItems",d.item);item.stockNdc=product?.ndc||"";item.compounded=product?.compounded===true;
    const acting=await linkedClinician(me,d.clinic);item.signedBy=acting?.name||me.name||d.provider;item.signedAt=new Date().toISOString();
    item.stockAttestation={type:"Clinician chart attestation — not EPCS",uid:me.uid,staffId:acting?.id||me.recordId,name:item.signedBy,at:item.signedAt,...(acting?{via:"Administrator login"}:{})};
    return item;
  }
  // Stock events and posted counts remain append-only, even for administrators.
  if(isDelete)fail(403,"Inventory history cannot be deleted; use documented corrections.");
  if(old&&JSON.stringify(old)===JSON.stringify(item))return item;
  if(coll==="dispenses"&&old&&!old.void&&item?.void&&typeof item.void==="object"){
    if(me.kind==="patient"||!me.uid||me.kind!=="admin"&&me.clinic!==old.clinic)fail(403,"Clinic access is restricted.");
    const staff=await actualStaff(me);
    if(!(clinical(me,staff)||admin(me)))fail(403,"A clinician or administrator must void a dispense.");
    if(item.id!==old.id||item.clinic!==old.clinic||item.patient!==old.patient||item.lot!==old.lot||item.quantity!==old.quantity)fail(403,"Posted inventory history is locked.");
    const reason=text(item.void.reason);if(!reason||reason.length>1000)fail(400,"A reason is required to void a dispense.");
    const marker={at:new Date().toISOString(),by:who(me),byUid:me.uid,reason,returned:item.void.returned===true};
    for(const k of Object.keys(item))delete item[k];
    Object.assign(item,old,{void:marker});
    return item;
  }
  if(old&&(coll==="stockMoves"||coll==="dispenses"||coll==="stockCounts"&&old.status!=="In progress"))fail(403,"Posted inventory history is locked.");
  if(me.kind==="patient"||!me.uid)fail(403,"Staff authorization required.");
  const c=item.clinic;if(me.kind!=="admin"&&me.clinic!==c)fail(403,"Clinic access is restricted.");
  if(old&&old.clinic!==c)fail(403,"Inventory history cannot change clinic.");
  const staff=await actualStaff(me);
  if(coll==="stockCounts"){
    if(!manage(me,staff))fail(403,"Inventory count access required.");
    if(!["In progress","Posted","Cancelled"].includes(item.status))fail(400,"Invalid count status.");
    if(item.timing!==undefined&&!countTiming.has(item.timing))fail(400,"Choose when the count was taken.");
    if(old&&old.timing!==item.timing)fail(403,"The timing of a started count cannot be changed.");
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
    if(item.kind==="Received"&&(await lookup(c,"stockItems",lot.item))?.removed)fail(409,"This item was deleted from the stock catalog. An administrator can restore it before stock is received.");
    if(adjust.has(item.kind)){
      if(!admin(me)&&!(item.kind==="Count adjustment"&&staff?.access?.status!=="Suspended"&&staff?.access?.grants?.includes("inventoryAdjust")))fail(403,"Inventory adjustment permission required.");
      if(!Number.isSafeInteger(item.before)||!Number.isSafeInteger(item.after)||item.before<0||item.after<0||item.after-item.before!==item.delta||!item.delta)fail(400,"Verify starting balance, actual count and adjustment.");
      const previous=(await list(c,"stockMoves")).filter(m=>m.lot===item.lot).reduce((a,m)=>a+Number(m.delta),0);
      if(previous!==item.before)fail(409,"Stock changed since the count. Refresh and recount.");
      if(upserts.filter(u=>u.coll==="stockMoves"&&u.item.lot===item.lot).length!==1)fail(409,"Post one verified adjustment per lot at a time.");
    }else if(item.kind==="Vial preparation"){
      if(!manage(me,staff))fail(403,"Inventory management access required.");
      await verifyVialPreparation(c,item,upserts);
    }else if(item.kind==="Visit dispense"){
      await assertDispensable(c,lot,-item.delta,upserts);
      const od=upserts.find(u=>u.coll==="dispenses"&&u.item?.id===item.dispense&&u.item?.clinic===c&&u.item?.override===true);
      if(item.delta>=0||!(clinical(me,staff)||od&&overrideAllowed(me,staff)))fail(403,"Clinician authorization required for stock dispensing.");
      const d=upserts.find(u=>u.coll==="dispenses"&&u.item?.id===item.dispense&&u.item?.clinic===c)?.item;
      if(await lookup(c,"dispenses",item.dispense))fail(409,"Dispense already recorded; cannot deduct again.");
      if(!d||d.lot!==item.lot||d.quantity!==-item.delta)fail(400,"Supply movement requires its matching dispense record.");
    }else if(item.kind==="Administered onsite"){
      if(!(clinical(me,staff)||staff?.role==="Nurse"))fail(403,"Clinician authorization required to administer from stock.");
      if(item.delta>=0)fail(400,"Invalid quantity for movement.");
      if(lot.quarantine||lot.expiry<localDate(new Date()))fail(400,"This lot is expired or on hold.");
      await assertDispensable(c,lot,-item.delta,upserts);
      const pt=upserts.find(u=>u.coll==="patients"&&u.item?.clinic===c&&u.item?.id===item.patient)?.item;
      const v=(pt?.vaccines||[]).find(x=>x.id===item.vaccine);
      if(!v||v.status!=="Administered onsite"||v.stockLot!==item.lot||v.quantity!==-item.delta)fail(400,"Stock use requires its matching injection record.");
      const prior=await list(c,"stockMoves");
      if(prior.some(m=>m.vaccine&&m.vaccine===item.vaccine))fail(409,"This injection already deducted stock.");
      if(prior.filter(m=>m.lot===item.lot).reduce((a,m)=>a+Number(m.delta),0)<-item.delta)fail(409,"Insufficient inventory; refresh the lot balance.");
    }else if(item.kind==="Dispense reversal"){
      if(!(clinical(me,staff)||admin(me)))fail(403,"A clinician or administrator must void a dispense.");
      const stored=await lookup(c,"dispenses",item.dispense);
      const pending=upserts.find(u=>u.coll==="dispenses"&&u.item?.id===item.dispense&&u.item?.clinic===c)?.item;
      if(!stored||stored.void||!pending?.void||pending.void.returned!==true||stored.lot!==item.lot||item.delta!==stored.quantity)fail(400,"A stock return requires its voided dispense in the same save.");
      if((await list(c,"stockMoves")).some(m=>m.kind==="Dispense reversal"&&m.dispense===item.dispense))fail(409,"This dispense was already returned to stock.");
    }else{
      if(!manage(me,staff))fail(403,"Inventory management access required.");
      if(item.kind==="Received"&&lot.prep)fail(400,"Receive stock into the original lot, not prepared vials.");
      // Optional here so a page opened before this change can still save; the current form requires all three.
      for(const k of ["schedule","supplier","invoice"])if(item[k]!==undefined&&(item.kind!=="Received"||(k==="schedule"?!receiptSchedule.has(item[k]):!text(item[k])||item[k].length>200)))fail(400,"Verify the received "+k+".");
      if(item.kind==="Received"?item.delta<=0:item.delta!==0)fail(400,"Invalid quantity for movement.");
    }
    item.recordedByUid=me.uid;item.recordedBy=who(me);
    return item;
  }
  if(item.override===true)return verifyOverrideDispense(me,staff,item,upserts,c);
  if(!clinical(me,staff))fail(403,"A clinician must record the authorized supply.");
  const rx=upserts.find(u=>u.coll==="rxOrders"&&u.item?.id===item.rxOrder)?.item;
  if(!rx)fail(400,"A stock dispense must include its linked clinician-attested prescription.");
  await verifyStockRx(me,rx,item,upserts);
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
  const product=await lookup(c,"stockItems",item.item);item.ndc=product?.ndc||"";item.compounded=product?.compounded===true;
  item.dispensedByName=dispensedBy.name;item.dispensedByRole=dispensedBy.role;
  item.recordedBy=who(me);item.recordedByUid=me.uid;
  return item;
}
// Bulk bottles are never supplied to patients; vials are supplied whole and are held with their source lot.
async function assertDispensable(c,lot,quantity,upserts){
  const product=await lookup(c,"stockItems",lot.item,upserts);
  if(!lot.prep){if(product?.bulk)fail(400,"Bulk supply can't be dispensed. Prepare vials first.");return}
  if(!Number.isSafeInteger(lot.prep.size)||lot.prep.size<1||quantity%lot.prep.size)fail(400,"Dispense whole vials of "+lot.prep.size+".");
  if((await lookup(c,"stockLots",lot.prep.source,upserts))?.quarantine)fail(400,"The bulk lot these vials came from is on hold.");
}
// Preparing (or undoing) vials is one matched pair of movements between a bulk lot and its vial lot.
async function verifyVialPreparation(c,item,upserts){
  const pair=upserts.filter(u=>u.coll==="stockMoves"&&u.item?.clinic===c&&u.item?.prep===item.prep).map(u=>u.item);
  if(!text(item.prep)||pair.length!==2||pair.some(m=>m.kind!=="Vial preparation"||!Number.isSafeInteger(m.delta)||!m.delta)||pair[0].delta+pair[1].delta!==0)fail(400,"Vial preparation must move the same quantity out of bulk and into vials.");
  const lots=await Promise.all(pair.map(m=>lookup(c,"stockLots",m.lot,upserts)));
  const vial=lots.find(l=>l?.prep),bulk=lots.find(l=>l&&!l.prep);
  if(!vial||!bulk||vial.prep.source!==bulk.id||vial.item!==bulk.item||vial.number!==bulk.number||!dateOk(vial.expiry)||vial.expiry>bulk.expiry)fail(400,"Prepared vials must match their bulk lot.");
  const size=vial.prep.size;if(!Number.isSafeInteger(size)||size<1||size>1000||item.delta%size)fail(400,"Vials must hold a whole, equal count.");
  const filling=pair.find(m=>m.lot===vial.id).delta>0;
  if(filling){
    const product=await lookup(c,"stockItems",bulk.item,upserts);
    if(!product?.bulk)fail(400,"Move this item to bulk supply before preparing vials.");
    if(bulk.quarantine||bulk.expiry<localDate(new Date()))fail(400,"This bulk lot is expired or on hold.");
  }
  const stored=await list(c,"stockMoves");
  if(stored.some(m=>m.prep===item.prep))fail(409,"This vial preparation was already recorded.");
  if(item.delta<0){
    const known=new Set(stored.map(m=>m.id)),pending=upserts.filter(u=>u.coll==="stockMoves"&&u.item?.lot===item.lot&&!known.has(u.item.id)).reduce((a,u)=>a+Number(u.item.delta),0);
    if(stored.filter(m=>m.lot===item.lot).reduce((a,m)=>a+Number(m.delta),0)+pending<0)fail(409,"Insufficient inventory; refresh the lot balance.");
  }
}
// Staff override: dispensing staff supply against a clinician's order or visit decision before the
// prescriber signs. The record says so, carries the reason and who did it, and stays pending the
// prescriber's attestation (their signature on the visit note).
function overrideAllowed(me,staff){return admin(me)||clinical(me,staff)||!!staff&&staff.access?.status!=="Suspended"&&(["Front desk","Nurse","General supervisor","Subadministrator"].includes(staff.role)||(staff.access?.grants||[]).some(g=>["inventory","payments"].includes(g)))}
async function verifyOverrideDispense(me,staff,item,upserts,c){
  if(!overrideAllowed(me,staff))fail(403,"Dispensing staff permission required.");
  if(text(item.overrideReason).length<5)fail(400,"Enter the reason for dispensing before the prescriber signs.");
  if(!Number.isSafeInteger(item.quantity)||item.quantity<=0||!text(item.provider)||!text(item.dispensedById)||!dateOk(item.date))fail(400,"Prescriber, quantity, date and dispensing staff are required.");
  for(const k of ["name","strength","dose","route","frequency","indication"])if(!text(item[k]))fail(400,"Verify dispense "+k+".");
  const [lot,product]=await Promise.all([lookup(c,"stockLots",item.lot,upserts),lookup(c,"stockItems",item.item)]);
  if(!lot||!product||lot.item!==item.item||lot.number!==item.lotNumber||lot.expiry!==item.expiry||lot.quarantine||lot.expiry<localDate(new Date())||product.name!==item.name||product.strength!==item.strength||product.unit!==item.unit)fail(400,"Verify active product, lot and expiration.");
  // The prescriber must already have entered the order or decision.
  if(item.orderId){const o=await lookup(c,"rxOrders",item.orderId);if(!o||o.fulfillment!=="stock"||o.status!=="Draft"||o.overrideDispense||o.patient!==item.patient||o.provider!==item.provider||o.stockItem!==item.item)fail(400,"The prescriber's onsite order for this product was not found.")}
  else{const n=await lookup(c,"notes",item.encounter,upserts);if(!n||n.patient!==item.patient)fail(400,"The visit with the prescriber's decision was not found. Save the visit draft first.");if(text(n.provider)&&n.provider!==item.provider)fail(400,"Choose the visit's clinician ("+n.provider+") as the prescriber.")}
  const providerStaff=(await list(c,"staff")).filter(s=>s.name===item.provider&&s.access?.status!=="Suspended"&&(["Clinician","Supervisor"].includes(s.role)||s.isProvider));
  const clinic=parse(await store.get("records","clinics__"+c));
  if(providerStaff.length>1)fail(400,"Duplicate provider name; resolve the roster before dispensing.");
  if(providerStaff.length!==1&&(clinic?.scheduling?.providers||[]).filter(p=>p.name===item.provider&&p.active!==false).length!==1)fail(400,"Prescriber must be identified in the clinic provider roster.");
  const moves=upserts.filter(u=>u.coll==="stockMoves"&&u.item?.dispense===item.id);
  if(moves.length!==1||moves[0].item.lot!==item.lot||moves[0].item.kind!=="Visit dispense"||moves[0].item.delta!==-item.quantity)fail(400,"A stock dispense requires one matching inventory deduction.");
  const balance=(await list(c,"stockMoves")).filter(m=>m.lot===item.lot).reduce((a,m)=>a+Number(m.delta),0);
  if(balance<item.quantity)fail(409,"Insufficient inventory; refresh the lot balance.");
  if(upserts.filter(u=>u.coll==="dispenses"&&u.item?.lot===item.lot).length!==1)fail(400,"Post one dispense per lot in each save.");
  let dispensedBy;
  if(item.dispensedById==="org-admin"&&me.kind==="admin")dispensedBy={id:"org-admin",name:who(me),role:"Administrator"};
  else dispensedBy=await lookup(c,"staff",item.dispensedById);
  if(!dispensedBy||dispensedBy.access?.status==="Suspended")fail(400,"Choose an active staff member at this clinic.");
  if(item.dispenseStaffConfirmed!==true)fail(400,"Confirm that the selected staff member actually supplied the medication.");
  item.prescriberName=item.provider;item.prescriberStaffId=providerStaff[0]?.id||"";item.ndc=product.ndc||"";item.compounded=product.compounded===true;
  item.dispensedByName=dispensedBy.name;item.dispensedByRole=dispensedBy.role;item.recordedBy=who(me);item.recordedByUid=me.uid;
  item.attestation={status:"Pending prescriber attestation",overrideBy:who(me),overrideByUid:me.uid,at:new Date().toISOString(),reason:text(item.overrideReason)};
  return item;
}
// A staff member cannot attest to a different provider's prescription. This is a local
// chart attestation, not an EPCS credential or authorization for controlled-substance issuance.
async function verifyStockRx(me,r,d,upserts){
  // The organization administrator may sign only as the clinician record linked to their own login.
  const linked=await linkedClinician(me,d.clinic),staff=linked||await actualStaff(me);
  if(me.kind!=="staff"&&!linked||!me.uid||!staff||staff.clinic!==d.clinic||staff.access?.status==="Suspended"||!["Clinician","Supervisor"].includes(staff.role)&&!staff.isProvider||staff.name!==d.provider||r.provider!==staff.name)fail(403,"The named prescriber must sign using their own active clinician account.");
  if(r.signIntent!==true||d.signIntent!==true)fail(400,"Explicit clinician attestation required.");
  if(linked){try{await assertOrderPin(me,linked,r.id)}catch(e){fail(e.status||500,e.message)}}
  if(r.fulfillment!=="stock"||r.status!=="Signed • dispensed onsite"||r.id!==d.rxOrder||r.dispenseId!==d.id||r.clinic!==d.clinic||r.patient!==d.patient||r.encounter!==d.encounter||r.stockItem!==d.item||r.stockLot!==d.lot||r.stockQty!==d.quantity||r.stockUnit!==d.unit||r.stockLotNumber!==d.lotNumber||r.stockExpiry!==d.expiry||r.refills!==0||r.quantity!==d.quantity+" "+d.unit||r.chartMedication!==d.medication)fail(400,"Prescription and dispense details do not agree.");
  for(const k of ["name","strength","dose","route","frequency","indication","date"])if(!text(d[k])||r[k]!==d[k])fail(400,"Verify prescription and dispense "+k+".");
  const [lot,product,prior]=await Promise.all([lookup(d.clinic,"stockLots",d.lot),lookup(d.clinic,"stockItems",d.item),lookup(d.clinic,"rxOrders",r.id)]);
  if(prior&&prior.status!=="Draft")fail(409,"Stock prescription was already posted.");
  if(!lot||!product||lot.item!==d.item||lot.number!==d.lotNumber||lot.expiry!==d.expiry||lot.quarantine||lot.expiry<localDate(new Date())||product.name!==d.name||product.strength!==d.strength||product.unit!==d.unit)fail(400,"Verify active product, lot and expiration.");
  const moves=upserts.filter(u=>u.coll==="stockMoves"&&u.item?.dispense===d.id);
  if(moves.length!==1||moves[0].item.lot!==d.lot||moves[0].item.kind!=="Visit dispense"||moves[0].item.delta!==-d.quantity)fail(400,"A stock dispense requires one matching inventory deduction.");
  const balance=(await list(d.clinic,"stockMoves")).filter(m=>m.lot===d.lot).reduce((a,m)=>a+Number(m.delta),0);
  if(!Number.isSafeInteger(d.quantity)||d.quantity<=0||balance<d.quantity)fail(409,"Insufficient inventory; refresh the lot balance.");
  if(upserts.filter(u=>u.coll==="dispenses"&&u.item?.lot===d.lot).length!==1)fail(400,"Post one dispense per lot in each save.");
  const pt=upserts.find(u=>u.coll==="patients"&&u.item?.clinic===d.clinic&&u.item?.id===d.patient)?.item;
  if(!pt?.medications?.some(m=>m.id===d.medication&&m.stockSupplies?.some(s=>s.dispenseId===d.id&&s.rxOrder===r.id)))fail(400,"Prescription and dispense must also be linked in the patient medication record.");
  if(d.encounter){const n=await lookup(d.clinic,"notes",d.encounter,upserts);if(!n||n.patient!==d.patient||n.provider!==d.provider)fail(400,"Encounter and prescriber must match.")}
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
// Organization administrator only. An item that never had a lot is erased. One with lot, dispensing or count
// history leaves the catalog but its record stays, because inventory and controlled-substance reports need it.
async function catalogItemAction(me,c,action,body){
  if(me.kind!=="admin")fail(403,"Only the organization administrator can delete or restore stock catalog items.");
  if(typeof body?.item!=="string"||!/^[-\w]{1,120}$/.test(body.item))fail(400,"Choose a stock item.");
  const item=await lookup(c,"stockItems",body.item);if(!item)fail(404,"Stock item not found.");
  const at=new Date().toISOString(),reason=text(body.reason).slice(0,300),label=[item.name,item.strength].filter(Boolean).join(" ")+" ("+item.id+")";
  const row=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:c,patient:"",data:JSON.stringify(x),updatedAt:at,updatedBy:me.uid}});
  const audit=msg=>({id:"stock-item-"+crypto.randomUUID(),clinic:c,time:at,role:"Administrator",msg});
  if(action==="restore-item"){
    if(!item.removed)fail(409,"This item is already in the catalog.");
    const back={...item};delete back.removed;
    const entry=audit("Stock item restored to the catalog: "+label);
    await store.commit([row("stockItems",back),row("audit",entry)]);return {item:back,audit:entry};
  }
  if(item.removed)fail(409,"This item was already deleted.");
  if(reason.length<3||body.confirmed!==true)fail(400,"Enter a reason and confirm.");
  const [lots,moves,dispenses]=await Promise.all(["stockLots","stockMoves","dispenses"].map(k=>list(c,k)));
  const own=lots.filter(l=>l.item===item.id),ids=new Set(own.map(l=>l.id));
  const held=own.filter(l=>moves.filter(m=>m.lot===l.id).reduce((a,m)=>a+Number(m.delta),0)!==0);
  if(held.length)fail(409,"This item still has stock on hand (lot "+held.slice(0,3).map(l=>l.number).join(", ")+"). Adjust it to zero first, then delete the item.");
  const history=own.length||moves.some(m=>ids.has(m.lot))||dispenses.some(d=>d.item===item.id);
  if(!history){
    const entry=audit("Stock item deleted: "+label+". Reason: "+reason);
    await store.commit([{coll:"records",id:"stockItems__"+item.id,delete:true},row("audit",entry)]);return {erased:true,audit:entry};
  }
  const gone={...item,removed:{at,by:who(me),byUid:me.uid,reason}},entry=audit("Stock item deleted from the catalog, history kept: "+label+". Reason: "+reason);
  await store.commit([row("stockItems",gone),row("audit",entry)]);return {item:gone,audit:entry};
}
export async function inventoryApi(me,method,action,query,body){
  const c=method==="POST"?body?.clinic:query.get("clinic");
  const clinic=await scope(me,c,!["label","ndc","products"].includes(action));
  if(method==="POST"&&["delete-item","restore-item"].includes(action))return catalogItemAction(me,c,action,body);
  if(method==="GET"&&action==="products"){
    if(!manage(me,await actualStaff(me)))fail(403,"Inventory management access required.");
    return searchProducts(query.get("q"));
  }
  if(method==="GET"&&action==="ndc"){
    if(!manage(me,await actualStaff(me)))fail(403,"Inventory management access required.");
    if(query.get("compounded")==="true")fail(400,"Enter compounded products manually.");
    return shipmentNdc(query.get("ndc"));
  }
  if(method==="POST"&&action==="label"){
    const d=await lookup(c,"dispenses",body.dispense);
    if(!d||d.void)fail(404,"Active dispensing record not found.");
    if(!Number.isInteger(body.copies)||body.copies<1||body.copies>10||!["225x125","4x2","3x2","sheet"].includes(body.size))fail(400,"Invalid label request.");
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
  // CSMD classification first, then the schedule recorded when this lot (or the bottle its vials came from) was received.
  const received=new Map();for(const m of allMoves.filter(m=>m.kind==="Received"&&receiptSchedule.has(m.schedule)).sort((a,b)=>String(a.at).localeCompare(String(b.at))))received.set(m.lot,m.schedule);
  const scheduleOf=(item,lotId)=>{const lot=byLot.get(lotId),r=received.get(lotId)||received.get(lot?.prep?.source),v=bySchedule.get(item);return v&&r&&v!==r?v+" (received as "+r+", check)":v||r||"Unverified"};
  const enrich=l=>{const i=byItem.get(l.item)||{};return {item:l.item,name:i.name||"Unknown product",strength:i.strength||"",unit:i.unit||"",ndc:i.ndc||"",productType:i.compounded?"Compounded":i.ndc?"NDC catalog":"Manual / unspecified",lot:l.number||"",form:l.prep?l.prep.size+"-count vials":i.bulk?"Bulk":"Ready stock",expiry:l.expiry||"",schedule:scheduleOf(l.item,l.id)}};
  const inventory=lots.map(l=>({...enrich(l),quantity:allMoves.filter(m=>m.lot===l.id).reduce((a,m)=>a+Number(m.delta),0),quarantine:!!l.quarantine||!!l.prep&&!!byLot.get(l.prep.source)?.quarantine}));
  const movements=allMoves.filter(m=>inRange(m.at)).map(m=>({...enrich(byLot.get(m.lot)||{}),kind:m.kind,delta:m.delta,before:m.before??"",after:m.after??"",at:m.at,recordedBy:m.recordedBy||m.by||"",reason:m.reason||"",supplier:m.supplier||"",invoice:m.invoice||""}));
  const counts=allCounts.filter(x=>inRange(x.postedAt||x.startedAt)).flatMap(x=>(x.lines||[]).map(l=>({id:x.id,status:x.status,timing:x.timing||"Not recorded",at:x.postedAt||x.startedAt,person:x.postedBy||x.startedBy,name:l.name,strength:l.strength,lot:l.lotNumber,expected:l.expected,actual:l.counted,variance:l.counted===""||l.counted==null?"":Number(l.counted)-Number(l.expected),postedDelta:l.postedDelta??"",reason:x.reason||"",note:l.note||""})));
  const dispenses=allDispenses.filter(x=>inRange(x.date||x.at)).map(x=>({id:x.id,date:x.date,name:x.name,strength:x.strength,quantity:x.quantity,unit:x.unit,lot:x.lotNumber,expiry:x.expiry,patient:byPatient.get(x.patient)||"Unknown patient",patientId:x.patient,prescriber:x.prescriberName||x.provider||"Not documented",dispensedBy:x.dispensedByName||"Not documented",recordedBy:x.recordedBy||x.by||"",order:x.rxOrder||"",ndc:x.ndc||"",productType:x.compounded?"Compounded":x.ndc?"NDC catalog":"Manual / historical",status:x.void?"Void":"Recorded",schedule:scheduleOf(x.item,x.lot)}));
  const labels=labelDocs.map(parse).filter(x=>inRange(x.at)).map(x=>({at:x.at,dispense:x.dispense,actorName:x.actorName,role:x.role,copies:x.copies,size:x.size,action:x.action}));
  return {clinic:clinic.name||c,from,to,generatedAt:new Date().toISOString(),inventory,movements,counts,dispenses,labels};
}
