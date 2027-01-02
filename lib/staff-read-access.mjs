import { isPrivateAccessAudit } from "./audit-visibility.mjs";
// Server-owned clinical read policy. Role comes from the authenticated session,
// grants from the current stored staff record, never the request body.
const select = (row, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(row, k)).map(k => [k, row[k]]));
const list = v => Array.isArray(v) ? v : [];
export const lockedNote = n => !!(n?.providerSignature || n?.signedBody || ["Pending review","Signed","Returned"].includes(n?.status));
const CONTACT = "id clinic name dob sex sexAtBirth gender pronouns pronounOther marital timeZone phone phone2 phone2Type smsConsent smsConsentFrom email addr address pcp ins status inactiveReason statusHistory photo preferredPharmacy preferredPharmacyUpdatedAt demo externalId sourceId sourceSystem sourceIdentifiers portalAccess portalVisibility packetSkip".split(" ");
// The chart banner is shown to every staff role; only clinicians and nurses may change what it shows.
const BANNER = "allergies allergiesSource allergiesAt allergyList dx primaryDx".split(" ");
// Onsite dispensing at checkout: what is on the bottle label and the dispense queue, nothing from the note body.
const STOCK_ORDER = "id clinic patient encounter appointment date createdAt provider status fulfillment name strength dose route frequency indication quantity stockQty stockUnit stockItem stockLot stockLotNumber stockExpiry overrideDispense".split(" ");
const TILE = "drug dose doseCustom nextText decision qty".split(" ");
const CLINICAL = "allergies allergiesSource allergiesAt allergyList dx primaryDx dxPast medications meds vaccines intakes clinicalHistory historyReview vitalsLog screenings patientSummary wlFollowups".split(" ");
const VITALS = ["vitalsLog"];
const NOTE = "id clinic patient appointment date type brief specialty provider providerId status createdAt updatedAt visitLink".split(" ");
const CODES = "date type specialty provider providerId cpt dx cptAdd appointment basis mdm minutes newStatus codesConfirmed".split(" ");
const ADMIN_ROLES = ["Front desk","Billing","Subadministrator"];
export function staffReadPolicy(me, access = {}) {
    access ??= {};
  const role = me.role, clinical = ["Clinician","Supervisor"].includes(role) || role === "Subadministrator" && me.isProvider === true;
  const grants = new Set(list(access.grants)), views = new Set(list(access.viewGrants));
  const has = k => grants.has(k) || views.has(k);
  const reports = new Set(list(access.reportAccess?.view));
  const nurse = role === "Nurse";
  const chart = clinical || nurse || has("clinicalchart");
  const billing = ADMIN_ROLES.includes(role) || has("billing") || has("payments") || reports.has("billing") || reports.has("coding") || reports.has("collections");
  const room = nurse || grants.has("rooming") || views.has("rooming");
  const contactWrite = ["Front desk","Billing","Subadministrator","Nurse"].includes(role) || grants.has("registration") || grants.has("billing") || grants.has("payments");
  const kiosk = ["Front desk","Subadministrator","General supervisor"].includes(role) || grants.has("kiosk");
  const portalWrite = role === "Subadministrator" || grants.has("portalaccess");
  return {role,clinical,nurse,chart,billing,room,contactWrite,kiosk,portalWrite,encounters:has("encounters"),diagnostics:reports.has("diagnostics"),audit:clinical||role==="Subadministrator"||reports.has("audit"),dispense:["Front desk","Billing","Subadministrator","Nurse","General supervisor"].includes(role)||has("payments")||has("inventory"), grants,views};
}
function noteSummary(p,n) {
  if(n.masked) return null;
  const out=select(n,NOTE);
  out.restrictedSummary=true;
  if(p.billing && lockedNote(n)) {
    Object.assign(out,select(n,CODES));
    if(n.signedBody) out.signedBody=select(n.signedBody,CODES);
    if(n.providerSignature) out.providerSignature=select(n.providerSignature,["name","at","legacy"]);
  }
  if(p.dispense && n.wl?.meds) {
    const meds=Object.entries(n.wl.meds).filter(([,m])=>m?.drug&&m.decision).map(([k,m])=>[k,select(m,TILE)]);
    if(meds.length) out.wl={meds:Object.fromEntries(meds)};
  }
  // Keep the status needed by appointment checkout and workload totals without
  // a SOAP body, addenda, signature image, or clinical review text.
  return out;
}
function patientProjection(p,row) {
  if(p.clinical || p.nurse) return row;
  // The text opt-out comes from the patient's STOP reply: shown to all staff, never written from here.
  const out=select(row,[...CONTACT,...BANNER,"smsOptOut"]);
  if(p.dispense && row.dispenseHandoffs) out.dispenseHandoffs=row.dispenseHandoffs;
  if(row.registration) out.registration=select(row.registration,p.billing?["primary","secondary","guarantor","emergency","history"]:["emergency"]);
  if(p.chart) Object.assign(out,select(row,CLINICAL));
  else {
    if(p.room) {Object.assign(out,select(row,VITALS));}
    out.clinicalReadRestricted=true;
    // Check-in only needs completion/date/assignment; it never needs prior answers or free text.
    if(row.intakes) out.intakes=list(row.intakes).map(i=>select(i,["id","kind","at","appointment","source"]));
    if(row.screenings) out.screenings=list(row.screenings).map(i=>select(i,["id","kind","at","date","appointment","source"]));
    if(row.wlFollowups) out.wlFollowups=list(row.wlFollowups).map(i=>select(i,["id","at","appointment","requestId"]));
  }
  if(row.docs) out.docs=list(row.docs).filter(d=>["Identification","Insurance Card","Patient Photo"].includes(d.category)).map(d=>select(d,["id","category","date","expires","expiresSource","name"]));
  return out;
}
export function projectStaffRecord(p,coll,row) {
  switch(coll) {
    case "patients": return patientProjection(p,row);
    case "notes":
      if(p.clinical) return row;
      if(p.encounters) return lockedNote(row) && !row.masked ? row : noteSummary(p,row);
      return noteSummary(p,row);
    case "nurseNotes": return p.clinical || p.nurse || p.encounters ? row : null;
    case "orders":
    case "rxOrders":
      if(p.chart) return row;
      if(coll==="rxOrders" && p.dispense && row.fulfillment==="stock") return select(row,STOCK_ORDER);
      return p.diagnostics ? select(row,["id","clinic","patient","encounter","appointment","date","status","provider","category","test","name","type"]) : null;
    case "portalSummaries":
    case "recordReleases": return p.clinical ? row : null;
    case "noteArchive":
    case "migrationArchives": return null;
    case "audit": return p.audit && !isPrivateAccessAudit(row) ? row : null;
    default: return row;
  }
}
// Browser autosave sends whole patient objects. Treat restricted fields as
// server-owned, even if a stale/malicious client sends a value for them.
export function mergeRestrictedPatient(p, incoming, prior) {
  if(p.clinical || p.nurse) return incoming;
  const out={...(prior||{})};
  const keys=p.contactWrite?CONTACT.filter(k=>!["portalAccess","portalVisibility","packetSkip","preferredPharmacyUpdatedAt","externalId","sourceId","sourceSystem","sourceIdentifiers","demo"].includes(k)):["id","clinic"];
  if(p.portalWrite) keys.push("portalAccess","portalVisibility");
  if(p.kiosk) keys.push("packetSkip");
  if(p.room && p.grants.has("rooming")) keys.push("vitalsLog");
  for(const k of keys) if(Object.hasOwn(incoming,k)) out[k]=incoming[k];
  // A handoff can be added once and never rewritten.
  if(p.dispense && incoming.dispenseHandoffs && typeof incoming.dispenseHandoffs==="object") out.dispenseHandoffs={...incoming.dispenseHandoffs,...(prior?.dispenseHandoffs||{})};
  // Pharmacy edits use the existing dedicated server validator.
  if(p.contactWrite && incoming._preferredPharmacyEdit===true) out._preferredPharmacyEdit=true;
  if(p.contactWrite && prior?.photo && !Object.hasOwn(incoming,"photo")) delete out.photo;
  if(incoming.registration && p.contactWrite) {
    out.registration={...(prior?.registration||{})};
    for(const k of (p.billing?["primary","secondary","guarantor","emergency","history"]:["emergency"])) if(Object.hasOwn(incoming.registration,k)) out.registration[k]=incoming.registration[k];
  }
  if(!prior) { out.portalAccess={status:"No access",history:[]}; out.dx=[];out.allergies="Not documented";out.medications=[];out.docs=[];out.intakes=[];out.clinicalHistory={};out.historyReview=[];out.vitalsLog=[]; }
  return out;
}

// A nurse can prepare a diagnostic order for a clinician: draft only. Signing, results and review stay with clinicians.
const ORDER_DRAFT="id clinic patient encounter kind test tests priority requested destination provider providerId diagnoses indication details testNotes status createdAt updatedAt events".split(" ");
export function nurseOrderDraft(item,prior,me,staff,now) {
  const fail=m=>{throw Object.assign(new Error(m),{status:403})};
  if(prior&&(prior.status!=="Draft"||prior.signedAt||prior.results?.length)) return null;
  if(!["Draft",...(prior?["Cancelled"]:[])].includes(item.status)||item.signedAt||item.signedBy||item.results?.length) fail("Nurses can prepare draft orders. A clinician signs them and records results.");
  if(prior&&item.patient!==prior.patient) fail("An order can't be moved to another patient.");
  const ok=u=>u&&u.clinic===item.clinic&&(["Clinician","Supervisor"].includes(u.role)||u.role==="Subadministrator"&&u.isProvider)&&(u.access?.status||"Active")==="Active";
  if(!ok(staff)||staff.name!==item.provider) fail("Choose an active clinician at this clinic as the ordering provider.");
  // The nurse's signature is stamped here, and any change to the order clears it until the nurse signs again.
  const body=x=>JSON.stringify(ORDER_DRAFT.filter(k=>!["status","updatedAt","createdAt","events"].includes(k)).map(k=>x?.[k]??"")),kept=prior?.nurseSignature&&body(prior)===body(item)?prior.nurseSignature:null;
  const signature=!item.nurseSignature?null:kept||{id:me.recordId||"",name:me.name||"Nurse",at:now};
  if(signature&&!String(item.indication||"").trim()) fail("Enter the clinical indication before signing.");
  return {...select(item,ORDER_DRAFT),...(signature?{nurseSignature:signature}:{}),results:[],enteredBy:prior?.enteredBy||{id:me.recordId||"",name:me.name||"Nurse",role:"Nurse"},createdAt:prior?.createdAt||now};
}
export function canWriteClinicalCollection(p,coll) {
  if(["notes","orders","rxOrders","portalSummaries","recordReleases"].includes(coll)) return p.clinical;
  if(coll==="nurseNotes") return p.clinical||p.nurse;
  if(["noteArchive","migrationArchives"].includes(coll)) return false;
  return true;
}

// Checkout staff may dispense against a prescriber's order before the signature. Their browser holds neither
// the full order nor the medication list, so the server records both from the dispense it is saving.
export function newOverrideDispense(upserts, match) {
  return upserts.find(u=>u?.coll==="dispenses" && u.item?.override===true && !u.item.void && match(u.item))?.item || null;
}
export function markOrderDispensed(order, d, by, at) {
  return {...order,overrideDispense:d.id,events:[...list(order.events),{at,by,action:"Dispensed by staff before prescriber signature ("+(d.dispensedByName||by)+")"}]};
}
export function addDispenseToMedications(patient, d, by, at) {
  const tag="Onsite dispense "+d.id, meds=list(patient.medications);
  if(meds.some(m=>String(m.notes||"").includes(tag))) return;
  const f={dose:d.dose,route:d.route,frequency:d.frequency,indication:d.indication,status:"Active",source:"Onsite dispense",updatedAt:at};
  const med=meds.find(m=>["Active","On hold"].includes(m.status) && String(m.name||"").toLowerCase()===String(d.name||"").toLowerCase());
  if(med) patient.medications=meds.map(m=>m!==med?m:{...m,...f,history:[...list(m.history),Object.fromEntries(Object.keys(f).map(k=>[k,m[k]??""]))],notes:[m.notes,tag+" \u00b7 "+d.quantity+" "+d.unit+" \u00b7 lot "+d.lotNumber+" (before prescriber signature)"].filter(Boolean).join("\n")});
  else patient.medications=[...meds,{id:"od-"+d.id,name:d.name,strength:d.strength,...f,start:d.date,stop:"",stopReason:"",notes:tag+" (before prescriber signature)",recordedBy:by,history:[]}];
}
