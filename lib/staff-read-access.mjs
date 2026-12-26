// Server-owned clinical read policy. Role comes from the authenticated session,
// grants from the current stored staff record, never the request body.
const select = (row, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(row, k)).map(k => [k, row[k]]));
const list = v => Array.isArray(v) ? v : [];
export const lockedNote = n => !!(n?.providerSignature || n?.signedBody || ["Pending review","Signed","Returned"].includes(n?.status));
const CONTACT = "id clinic name dob sex sexAtBirth gender pronouns pronounOther marital timeZone phone phone2 phone2Type smsConsent email addr address pcp ins status inactiveReason statusHistory photo preferredPharmacy preferredPharmacyUpdatedAt demo externalId sourceId sourceSystem sourceIdentifiers portalAccess portalVisibility packetSkip".split(" ");
const CLINICAL = "allergies allergiesSource allergiesAt allergyList dx primaryDx medications meds vaccines intakes clinicalHistory historyReview vitalsLog screenings patientSummary wlFollowups".split(" ");
const VITALS = "vitalsLog allergies allergiesSource allergiesAt allergyList".split(" ");
const NOTE = "id clinic patient appointment date type specialty provider providerId status createdAt updatedAt".split(" ");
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
  return {role,clinical,nurse,chart,billing,room,contactWrite,kiosk,portalWrite,encounters:has("encounters"),diagnostics:reports.has("diagnostics"),audit:clinical||reports.has("audit"), grants,views};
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
  // Keep the status needed by appointment checkout and workload totals without
  // a SOAP body, addenda, signature image, or clinical review text.
  return out;
}
function patientProjection(p,row) {
  if(p.clinical || p.nurse) return row;
  const out=select(row,CONTACT);
  if(row.registration) out.registration=select(row.registration,p.billing?["primary","secondary","guarantor","emergency","history"]:["emergency"]);
  if(p.chart) Object.assign(out,select(row,CLINICAL));
  else {
    if(p.room) {Object.assign(out,select(row,VITALS));out.diagnosisReadRestricted=true;}
    else out.clinicalReadRestricted=true;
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
      if(p.encounters) return lockedNote(row) && !row.masked ? row : null;
      return noteSummary(p,row);
    case "nurseNotes": return p.clinical || p.nurse || p.encounters ? row : null;
    case "orders":
    case "rxOrders":
      if(p.chart) return row;
      return p.diagnostics ? select(row,["id","clinic","patient","encounter","appointment","date","status","provider","category","test","name","type"]) : null;
    case "portalSummaries":
    case "recordReleases": return p.clinical ? row : null;
    case "noteArchive":
    case "migrationArchives": return null;
    case "audit": return p.audit ? row : null;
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
  // Pharmacy edits use the existing dedicated server validator.
  if(p.contactWrite && incoming._preferredPharmacyEdit===true) out._preferredPharmacyEdit=true;
  if(p.contactWrite && prior?.photo && !Object.hasOwn(incoming,"photo")) delete out.photo;
  if(incoming.registration && p.contactWrite) {
    out.registration={...(prior?.registration||{})};
    for(const k of (p.billing?["primary","secondary","guarantor","emergency","history"]:["emergency"])) if(Object.hasOwn(incoming.registration,k)) out.registration[k]=incoming.registration[k];
  }
  if(!prior) { out.portalAccess={status:"No access",history:[]}; out.dx=[];out.allergies="Not documented";out.medications=[]; }
  return out;
}

export function canWriteClinicalCollection(p,coll) {
  if(["notes","orders","rxOrders","portalSummaries","recordReleases"].includes(coll)) return p.clinical;
  if(coll==="nurseNotes") return p.clinical||p.nurse;
  if(["noteArchive","migrationArchives"].includes(coll)) return false;
  return true;
}
