import { clinicAutomationConfig, runClinicAutomations, stampAutomationStatus } from "./clinic-automations.mjs";
import { preservePreventiveSettings, preservePreventiveHistory, guardPreventiveNote } from "./preventive-care.mjs";
import { consentId, consentKey, validateTemplate, normalizeConsentContext, consentBody, mayPrepareConsent } from "./aesthetic-consents.mjs";
import { guardAesthetic, guardIV } from "./procedure-records.mjs";
import { guardSharedEncounterWrite } from "./shared-branch-charts.mjs";
import { removePatient } from "./record-removal.mjs";
import { mayManageCredentials, limitCredential, limitStaff, guardCredentialSave } from "./credential-access.mjs";
// API for real accounts: sessions, scoped records, invitations.
// Authorization is decided here, on the server, from the signed-in user's
// profile in the database, never from anything the browser claims.
import { CHART_RECORDS, stampChartRecord } from "./chart-communications.mjs";
import { followMerges, keepMerge } from "./chart-merge.mjs";
import { stampVisitTimes } from "./visit-times.mjs";
import { normalizeSavedPharmacy, normalizeFavorites, pharmacyKey, pharmacyLabel, PharmacyDirectoryError } from "./pharmacy-directory.mjs";
import { createRequire } from "node:module";
import { memberships } from "./clinic-access.mjs";
import { visibleVitals, noteVitalLinks, keepErrorMarks } from "./hidden-vitals.mjs";
import { portalAllowed as patientPortalAllowed, projectPatientPortal, projectPortalPatient } from "./patient-portal-policy.mjs";
import { keepVisitLink } from "./visit-link.mjs";
import { appointmentDeleted } from "./appointment-delete.mjs";
import { staffReadPolicy, projectStaffRecord, mergeRestrictedPatient, canWriteClinicalCollection, nurseOrderDraft, newOverrideDispense, markOrderDispensed, addDispenseToMedications } from "./staff-read-access.mjs";
import crypto from "node:crypto";
import {createQuestionnaireCatalog} from "./screening-questionnaires.mjs";
import AEI from "../dist/aesthetics-intake.cjs";
import { sendMail, mailConfigured } from "./mailer.mjs";
import { readFileSync } from "node:fs";
import { verifyIdToken, checkWorkforceMfa, ensureAccount, sendActivationEmail, sendResetEmail, freshSetupCode } from "./identity.mjs";
import { store } from "./store.mjs";
import { assertSignPin, linkedClinician } from "./sign-pin.mjs";
import { dispatchVisitReminders } from "./telehealth-reminders.mjs";
import {guardInventory,inventoryProtected} from "./inventory-audit.mjs";
import { smsConfigured, smsAnyConfigured, smsSender, sendSms, e164, last4, messagingConfig, smsContactId, smsSuppressed, signalwireStatusFor } from "./sms.mjs";
import { COMPANY_BRAND, companyTexts } from "./telnyx.mjs";
import { resetTextUser, resetTextPhone, resetTextSend, resetTextVerify } from "./mfa.mjs";
import { reminderLine } from "./patient-payments.mjs";
import { licenseChanges, recordLicenseEvents, usageReport, saveBillingSettings } from "./billing.mjs";

const template = JSON.parse(readFileSync(new URL("./real-template.json", import.meta.url), "utf8"));
const COLLECTIONS = new Set(template.collections);
const PN = createRequire(import.meta.url)("../dist/psych-note.js");
const OWNER_EMAIL = String(process.env.OWNER_EMAIL || "").trim().toLowerCase();
const MAX_ITEM_BYTES = 900_000;
const ORG_WIDE = "__all__"; // clinic value for records shared by all clinics (only the organization administrator can write these)
// Collections a patient may add to or change, always limited to their own records.
// Written only by the server (e-signature); never by the app directly.
const SERVER_ONLY = new Set(["signedForms", "smsLog"]);
const PATIENT_WRITABLE = new Set(["patients", "appointments", "threads"]);
// Roles that may invite people.
const INVITER_ROLES = new Set(["Subadministrator"]);

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const docId = (coll, id) => coll + "__" + id;
const normEmail = e => String(e || "").trim().toLowerCase();
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;
const itemId = item => typeof item.id === "string" && item.id ? item.id : crypto.createHash("sha1").update(JSON.stringify(item)).digest("hex").slice(0, 24);
const scopeOf = (coll, item) => ({
  clinic: String(coll === "clinics" ? item.id : item.clinic || ""),
  patient: String(coll === "patients" ? item.id : item.patient || "")
});

// The store's commit saves document ids percent-encoded ("name%40example.com")
// while get() looks up the plain id, so an invitation is checked under both.
async function findInvite(email) {
  return (await store.get("invites", email)) || (await store.get("invites", encodeURIComponent(email)));
}

async function readRecord(coll, id) {
  const d = await store.get("records", docId(coll, id));
  if (!d) return null;
  const item = JSON.parse(d.data);
  if (coll === "patients") mergeStandaloneScreenings(item, await store.query("screeningSubmissions", [["patient", item.id], ["clinic", d.clinic]]));
  return { ...d, item };
}

// Linked submissions are immutable server-side rows; chart review metadata
// is retained separately in the existing patient screening workflow.
function mergeStandaloneScreenings(p, rows, previous=p) {
  if (!rows.length) return;
  const current=Array.isArray(p.screenings)?p.screenings:[];
  const prior=Array.isArray(previous.screenings)?previous.screenings:[];
  for (const row of rows) {
    if(row.patient!==p.id||row.clinic!==p.clinic)continue;
    const r=JSON.parse(row.data);
    const i=current.findIndex(x=>x.id===r.id);
    const review=prior.find(x=>x.id===r.id)?.review||current[i]?.review||null;
    const merged={...r,review};
    if(i<0)current.push(merged);else current[i]=merged;
  }
  p.screenings=current;
}

// Aesthetics intake answers are immutable, patient-reported evidence. The
// clinician's separately attributed review is the only permitted update.
function normalizeAestheticIntakeRows(next,previous,me,canReview,now,standalone=[]){
  const old=Array.isArray(previous.screenings)?previous.screenings:[],cur=Array.isArray(next.screenings)?next.screenings:[];
  if(![...old,...cur].some(r=>r.kind===AEI.KIND))return;
  for(const r of old.filter(r=>r.kind===AEI.KIND)){
    const i=cur.findIndex(x=>x.id===r.id),incoming=i>=0?cur[i]:null;
    const review=r.review||((canReview&&AEI.validReview(incoming))?{by:me.name||me.role||"Clinician",at:now,note:String(incoming.review.note||"").trim().slice(0,2000)}:null);
    const retained={...r,review};
    if(i>=0)cur[i]=retained;else cur.push(retained);
  }
  for(let i=0;i<cur.length;i++){
    const r=cur[i];if(r.kind!==AEI.KIND||old.some(x=>x.id===r.id))continue;
    const outcome=AEI.score(r.aestheticResponses);
    if(!outcome||r.patient!==next.id||typeof r.id!=="string"||!r.id||r.id.length>120)throw new HttpError(400,"Invalid aesthetics questionnaire.");
    // Private links and portal responses are already validated by their own
    // server-side submission handlers. A staff-assisted or kiosk answer is
    // canonicalized here rather than accepting browser-computed clinical prompts.
    const source=standalone.some(x=>x.id===r.id)?"Patient questionnaire link":r.source==="Patient self-report"?"Patient self-report":"Patient-reported (staff-assisted)";
    cur[i]={...outcome,id:r.id,kind:AEI.KIND,patient:next.id,appointment:String(r.appointment||"").slice(0,120),encounter:String(r.encounter||"").slice(0,120),at:r.at||now,date:r.date||now.slice(0,10),source,review:source==="Patient questionnaire link"&&canReview&&AEI.validReview(r)?{by:me.name||me.role||"Clinician",at:now,note:String(r.review.note||"").trim().slice(0,2000)}:null};
  }
  next.screenings=cur;
}
// Resolve the caller's profile from their ID token.
export async function session(req, networkAllows = async () => true) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new HttpError(401, "Sign in required.");
  let who;
  try { who = await verifyIdToken(token); } catch(e) { if(e.status===503)throw new HttpError(503,"Identity service is temporarily unavailable. Try again.");throw new HttpError(401, "Your session has expired. Please sign in again."); }
  let profile = await store.get("users", who.uid);
  if (!profile) {
    if (OWNER_EMAIL && who.email === OWNER_EMAIL) {
      profile = { email: who.email, kind: "admin", role: "Administrator", clinic: "", recordId: "", status: "Active" };
    } else {
      const invite = await findInvite(who.email);
      if (!invite) throw new HttpError(403, "This account hasn't been given access yet. Contact your practice administrator.");
      profile = { email: who.email, kind: invite.kind, role: invite.role, clinic: invite.clinic, recordId: invite.recordId, status: "Active" };
    }
    await store.commit([{ coll: "users", id: who.uid, fields: { ...profile, createdAt: new Date().toISOString() } }]);
  }
  if (profile.email && String(profile.email).trim().toLowerCase()!==who.email) throw new HttpError(403,"Your sign-in address no longer matches the assigned account. Contact your practice administrator.");
  if (!["admin","staff","patient"].includes(profile.kind)) throw new HttpError(403,"This account is not authorized.");
  try { checkWorkforceMfa(profile.kind,who); } catch(e) { throw new HttpError(e.status||403,e.message); }
  if (profile.status === "Suspended") throw Object.assign(new HttpError(403, "This account is suspended."), { suspended: who.email });
  const me = { uid: who.uid, email: who.email, kind: profile.kind, role: profile.role, clinic: profile.clinic || "", recordId: profile.recordId || "", authTime: who.authTime || 0 };
  // The administrator's login preference is separate from the clinic currently selected in the browser.
  me.highContrast = profile.highContrast === "on";
  if (me.kind === "admin") me.defaultClinic = profile.defaultClinic || "";
  if (me.kind === "staff") {
    // Multi-clinic staff: the home assignment plus clinics the organization administrator linked
    // to this login. The browser names the clinic it is working in; anything else is refused.
    const extra = (await memberships(who.email)).filter(m => m.clinic !== me.clinic);
    me.clinics = [{ clinic: me.clinic, recordId: me.recordId }, ...extra];
    const asked = String(req.headers["x-edge-clinic"] || "");
    me.defaultClinic = me.clinics.some(x => x.clinic === profile.defaultClinic) ? profile.defaultClinic : me.clinic;
    const want = asked || me.defaultClinic;
    if (want && want !== me.clinic) {
      const m = extra.find(x => x.clinic === want);
      if (!m && asked) throw new HttpError(403, "You don't have access to that clinic. Choose another clinic.");
      let ok = !!m;
      if (m && !asked) { // a saved default only applies while that clinic and staff record are active
        const [r, c] = await Promise.all([readRecord("staff", m.recordId), readRecord("clinics", m.clinic)]);
        ok = !!(r && c && r.item.access?.status !== "Suspended" && c.item.access?.status !== "Suspended");
      }
      if (ok) { me.clinic = m.clinic; me.recordId = m.recordId; }
    }
    // A clinic suspension must not prevent a person with an active independent
    // assignment at another site from signing in there. Explicit requests for
    // a suspended clinic still fail; do not bypass an individual suspension.
    if (!asked && extra.length) {
      const [current, staff] = await Promise.all([readRecord("clinics", me.clinic), readRecord("staff", me.recordId)]);
      if (current?.item.access?.status === "Suspended" && staff && staff.item.access?.status !== "Suspended") {
        for (const m of me.clinics.filter(x => x.clinic !== me.clinic)) {
          const [c, r] = await Promise.all([readRecord("clinics", m.clinic), readRecord("staff", m.recordId)]);
          if (c && r && r.item.clinic === m.clinic && c.item.access?.status !== "Suspended" && r.item.access?.status !== "Suspended") {
            me.clinic = m.clinic; me.recordId = m.recordId; me.defaultClinic = m.clinic; break;
          }
        }
      }
    }
  }
  // The same for a home clinic limited to other locations: open an assigned clinic that allows this one.
  if (me.kind === "staff" && me.clinics.length > 1 && !req.headers["x-edge-clinic"] && !await networkAllows(me.clinic, me.recordId)) {
    for (const m of me.clinics.filter(x => x.clinic !== me.clinic)) {
      const [c, r] = await Promise.all([readRecord("clinics", m.clinic), readRecord("staff", m.recordId)]);
      if (c && r && r.item.clinic === m.clinic && c.item.access?.status !== "Suspended" && r.item.access?.status !== "Suspended" && await networkAllows(m.clinic, m.recordId)) { me.clinic = m.clinic; me.recordId = m.recordId; me.defaultClinic = m.clinic; break; }
    }
  }
  if (me.kind !== "admin") {
    const rec = await readRecord(me.kind === "staff" ? "staff" : "patients", me.recordId);
    const clinic = await readRecord("clinics", me.clinic);
    if (!rec || !clinic || rec.clinic!==me.clinic || rec.item.clinic!==me.clinic || clinic.item.id!==me.clinic) throw new HttpError(403, "This account's clinic assignment is missing. Contact your practice administrator.");
    if (clinic.item.access?.status === "Suspended") throw new HttpError(403, "This clinic's access is suspended.");
    if (me.kind === "staff" && rec.item.access?.status === "Suspended") throw Object.assign(new HttpError(403, "This staff account is suspended."), { suspended: who.email });
    if (me.kind === "patient" && rec.item.portalAccess?.status !== "Enabled") throw new HttpError(403, "Patient portal access isn't enabled. Contact your clinic.");
    if (me.kind === "staff") { me.role = rec.item.role; if (rec.item.role === "Subadministrator" && rec.item.isProvider) me.isProvider = true; }
    me.name = rec.item.name || "";
  }
  return me;
}

async function ensureFirstClinic() {
  const existing = await store.query("records", [["coll", "clinics"]]);
  if (existing.length) return;
  const clinic = JSON.parse(JSON.stringify(template.clinic).replace(/CLINIC_ID/g, "c" + crypto.randomBytes(4).toString("hex")));
  clinic.booking = { slug: String(clinic.name || "clinic").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + "-" + crypto.randomBytes(2).toString("hex"), enabled: true, createdAt: new Date().toISOString() };
  await writeItems([{ coll: "clinics", item: clinic }], [], "system");
}

// A patient sees only questionnaire definitions needed for their own bookings or
// historical screening records. Never send the clinic's SOAP template catalog.
function patientScreenTemplateDocs(me, own, clinic, candidates) {
  const keys = new Set();
  const types = clinic ? JSON.parse(clinic.data).scheduling?.types || [] : [];
  const add = list => { if (Array.isArray(list)) for (const k of list) if (typeof k === "string") keys.add(k); };
  for (const doc of own) {
    if (doc.clinic !== me.clinic || doc.patient !== me.recordId) continue;
    const item = JSON.parse(doc.data);
    if (doc.coll === "appointments") {
      const type = types.find(t => t.id === item.typeId || t.name === item.type);
      add(Array.isArray(item.screeners) ? item.screeners : type?.screeners);
    }
    if (doc.coll === "patients") add((item.screenings || []).map(r => r.kind));
  }
  // Online-bookable visit types are visible to patients who may schedule them;
  // include their questionnaire definitions before the first booking is saved.
  for (const type of types) if (type.active && type.online) add(type.screeners);
  return candidates.filter(doc => {
    if (doc.clinic !== me.clinic || doc.coll !== "templates") return false;
    const t = JSON.parse(doc.data);
    return t.kind === "screen" && t.clinic === me.clinic &&
      (keys.has("x_" + t.id) || !t.retired && typeof t.standard === "string" && !!t.standard && keys.has(t.standard));
  }).map(doc => {
    const t = JSON.parse(doc.data);
    const {id, clinic, kind, name, label, prompt, items, options, itemOptions, bands, standard, retired} = t;
    return {...doc, data: JSON.stringify({id, clinic, kind, name, label, prompt, items, options, itemOptions, bands, standard, retired})};
  });
}

// Use stored grants on every request, including refreshes. Session has already
// established the staff role/clinic. Never trust access levels from browser data.
const credentialRights = async (me, access) => me.kind === "admin" || mayManageCredentials(me, me.role === "Subadministrator" ? (await readRecord("clinics", me.clinic))?.item : null, access);
// License, DEA and registration numbers go only to people allowed to manage them; staff see their own.
function credentialView(me, policy, coll, item) {
  if (!item || policy.credentials) return item;
  return coll === "providerCredentials" ? limitCredential(item) : coll === "staff" && item.id !== me.recordId ? limitStaff(item) : item;
}
async function readPolicy(me) {
  if (me.kind !== "staff") return null;
  const staff = me.recordId ? await readRecord("staff", me.recordId) : null;
  const policy = staffReadPolicy(me, staff?.clinic === me.clinic ? staff.item.access : {});
  policy.credentials = await credentialRights(me, staff?.clinic === me.clinic ? staff.item.access : null);
  return policy;
}
async function shownVitals(p) {
  const [notes, archive] = await Promise.all(["notes", "noteArchive"].map(async coll => (await store.query("records", [["coll", coll], ["clinic", p.clinic], ["patient", p.id]])).map(d => JSON.parse(d.data))));
  return visibleVitals(p, notes, archive);
}
async function safeStaffResponse(me, coll, item) {
  if(me.kind==="patient"){
    if(coll!=="patients"||item.id!==me.recordId||item.clinic!==me.clinic)throw new HttpError(403,"Patient record access is not allowed.");
    return projectPortalPatient({...item,vitalsLog:await shownVitals(item)},(await readRecord("clinics",me.clinic))?.item);
  }
  const policy = await readPolicy(me);
  return policy ? credentialView(me, policy, coll, projectStaffRecord(policy, coll, item)) : item;
}
// Everything this person may see, shaped like the workspace's db object.
export async function loadDb(me) {
  if (me.kind === "admin") await ensureFirstClinic();
  let docs;
  if (me.kind === "admin") docs = await store.query("records");
  else if (me.kind === "staff") {
    docs = await store.query("records", [["clinic", me.clinic]]);
    // Organization-wide blank forms (clinic "__all__") are visible to every clinic's staff.
    docs = docs.concat(await store.query("records", [["clinic", ORG_WIDE], ["coll", "formTemplates"]]));
  }
  else {
    const own = await store.query("records", [["clinic", me.clinic], ["patient", me.recordId]]);
    const staff = (await store.query("records", [["clinic", me.clinic], ["coll", "staff"]]))
      .map(d => ({ ...d, data: JSON.stringify((({ id, name, role, clinic }) => ({ id, name, role, clinic }))(JSON.parse(d.data))) }));
    const clinic = await store.get("records", docId("clinics", me.clinic));
    const questionnaires = patientScreenTemplateDocs(me, own, clinic, await store.query("records", [["clinic", me.clinic], ["coll", "templates"]]));
    docs = [...own, ...staff, ...(clinic ? [clinic] : []), ...questionnaires];
  }
  const db = Object.fromEntries([...COLLECTIONS].map(c => [c, []]));
  const seen = new Set();
  for (const d of docs) {
    if (!COLLECTIONS.has(d.coll) || seen.has(d._id)) continue;
    if (d.coll === "migrationArchives" && me.kind !== "admin") continue;
    seen.add(d._id);
    db[d.coll].push(JSON.parse(d.data));
  }
  // Private-link results remain durable even if a stale chart is saved. Merge
  // them into the same chart/encounter workflow rather than creating another UI.
  const screenRows = await store.query("screeningSubmissions", me.kind === "admin" ? [] : me.kind === "staff" ? [["clinic", me.clinic]] : [["clinic", me.clinic], ["patient", me.recordId]]);
  const byPatient = new Map();
  for (const row of screenRows) { const key = row.clinic + "|" + row.patient; (byPatient.get(key) || byPatient.set(key, []).get(key)).push(row); }
  for (const p of db.patients) mergeStandaloneScreenings(p, byPatient.get(p.clinic+"|"+p.id)||[]);
  // Deleted chart entries are kept for administrators only.
  if (!canRemoveRecords(me)) for (const p of db.patients) delete p.removedRecords;
  if(me.kind==="patient"){
    const clinic=db.clinics.find(c=>c.id===me.clinic),p=db.patients.find(p=>p.id===me.recordId);
    if(!clinic||!p)return projectPatientPortal(db,me,{});
    const full=await bookableSched(clinic),scheduling=publicSched(full);
    // Retain only assigned questionnaire identifiers, without internal configuration.
    scheduling.types=scheduling.types.map(t=>({...t,screeners:(full.types||[]).find(x=>x.id===t.id)?.screeners||[]}));
    // Public scheduling occupancy is anonymized (no other patient IDs, reason,
    // type, or visit state). Actual availability is rechecked on booking.
    const busy=patientPortalAllowed(p,clinic,"booking")?(await busyFor(clinic.id)).map(a=>({...a,status:"Scheduled"})):[];
    for(const x of db.patients)x.vitalsLog=visibleVitals(x,db.notes,db.noteArchive);
    return projectPatientPortal(db,me,scheduling,busy);
  }
  const settings = await store.get("org", "settings");
  db.settings = settings ? JSON.parse(settings.data) : template.settings;
  const policy = await readPolicy(me);
  // Staff don't get the deleted notes, only which ones are gone, so work tied to them leaves the inbox.
  db.deletedNotes = Object.fromEntries(db.noteArchive.map(a => [a.note?.id, 1]).filter(([id]) => id));
  if (policy) db.noteVitals = noteVitalLinks(db.notes, db.noteArchive);
  if (policy) for (const coll of COLLECTIONS) db[coll] = db[coll].map(item => credentialView(me,policy,coll,projectStaffRecord(policy,coll,item))).filter(Boolean);
  return db;
}

// Only administrators delete medications. Anyone else's save, including one from a chart opened before
// a deletion, neither drops a medication nor brings a deleted one back.
const canRemoveRecords = me => me.kind === "admin";
export function protectMedications(item, prior, me) {
  if (!prior) { if (!canRemoveRecords(me)) delete item.removedRecords; return; }
  const list = x => Array.isArray(x) ? x : [], known = new Set(list(item.medications).map(m => m?.id));
  if (!canRemoveRecords(me)) {
    if (prior.removedRecords) item.removedRecords = prior.removedRecords; else delete item.removedRecords;
    const gone = new Set(list(prior.removedRecords).filter(x => x.kind === "medication").map(x => x.item?.id));
    const missing = list(prior.medications).filter(m => m?.id && !known.has(m.id));
    if (missing.length || gone.size) item.medications = [...list(item.medications).filter(m => !gone.has(m?.id)), ...missing];
    return;
  }
  // An administrator's removal must leave the deleted entry in the record.
  const kept = new Set(list(item.removedRecords).filter(x => x.kind === "medication").map(x => x.item?.id));
  const before = list(prior.removedRecords), have = new Set(list(item.removedRecords).map(x => x.id));
  const lost = before.filter(x => !have.has(x.id) && !(x.kind === "medication" && known.has(x.item?.id)) && x.kind === "medication");
  const unlogged = list(prior.medications).filter(m => m?.id && !known.has(m.id) && !kept.has(m.id));
  if (unlogged.length) item.medications = [...list(item.medications), ...unlogged];
  if (lost.length) item.removedRecords = [...lost, ...list(item.removedRecords)];
}

// Diagnoses: clinicians, subadministrators who are also providers, and the organization administrator.
// Allergies: the same people plus supervising physicians and nurses. Other saves carry the whole chart,
// so their diagnosis and allergy values are ignored rather than rejected.
const canEditDiagnoses = me => me.kind === "admin" || me.kind === "staff" && (me.role === "Clinician" || me.role === "Subadministrator" && me.isProvider === true);
const canEditAllergies = me => canEditDiagnoses(me) || me.kind === "staff" && ["Supervisor", "Nurse"].includes(me.role);
const restore = (item, prior, keys) => { for (const k of keys) { if (prior && Object.hasOwn(prior, k)) item[k] = prior[k]; else delete item[k]; } };
export function protectClinicalFields(item, prior, me, coll) {
  if (coll === "notes") { if (!canEditDiagnoses(me)) { restore(item, prior, ["dx"]); if (!prior) item.dx = []; } return; }
  if (!canEditDiagnoses(me)) { restore(item, prior, ["dx", "primaryDx", "dxPast"]); if (!prior) item.dx = []; }
  if (canEditAllergies(me)) return;
  // A new patient-reported intake may fill an allergy record that no clinician or nurse has written.
  const list = x => Array.isArray(x) ? x : [], known = new Set(list(prior?.intakes).map(i => i?.id));
  const open = !prior?.allergies || prior.allergies === "Not documented" || prior.allergiesSource === "Patient reported";
  if (open && item.allergiesSource === "Patient reported" && list(item.intakes).some(i => i?.id && !known.has(i.id) && i.allergies && i.allergies === item.allergies)) { restore(item, prior, ["allergyList"]); return; }
  restore(item, prior, ["allergies", "allergiesSource", "allergiesAt", "allergyList"]);
  if (!prior) item.allergies = "Not documented";
}

// Pharmacy preferences are separate from e-prescribing network routing.
const pharmacyStaffRoles=new Set(["Administrator","Subadministrator","Clinician","Supervisor","Nurse","Front desk"]);
const canEditPharmacyRecord=me=>me.kind==="admin"||me.kind==="staff"&&pharmacyStaffRoles.has(me.role);
function validatePharmacy(fn){try{return fn()}catch(e){if(e instanceof PharmacyDirectoryError)throw new HttpError(e.status,e.message);throw e}}
function preservePharmacyFields(item,prior,me,coll,now){
  if(coll==="patients"){
    const explicit=item._preferredPharmacyEdit===true;delete item._preferredPharmacyEdit;
    if(explicit){
      if(!canEditPharmacyRecord(me))throw new HttpError(403,"Use the authorized preferred-pharmacy editor.");
      item.preferredPharmacy=validatePharmacy(()=>normalizeSavedPharmacy(item.preferredPharmacy??null));
      item.preferredPharmacyUpdatedAt=now;
    }else if(prior){
      // Unrelated/stale chart saves must not remove or replace a saved preference.
      for(const k of ["preferredPharmacy","preferredPharmacyUpdatedAt"]){if(Object.hasOwn(prior,k))item[k]=prior[k];else delete item[k]}
    }else{
      delete item.preferredPharmacy;delete item.preferredPharmacyUpdatedAt;
    }
  }
  if(coll==="clinics"){
    // Only the dedicated, administrator-scoped favorites API writes this list.
    if(prior&&Object.hasOwn(prior,"pharmacyFavorites"))item.pharmacyFavorites=prior.pharmacyFavorites;
    else delete item.pharmacyFavorites;
    // The color theme is chosen through its own endpoint (clinic-theme.mjs), so a stale clinic save can't undo it.
    restore(item,prior,["colorTheme"]);
  }
  if(coll==="rxOrders"&&Object.hasOwn(item,"pharmacyDirectory")){
    const p=validatePharmacy(()=>normalizeSavedPharmacy(item.pharmacyDirectory??null));
    // Never retain catalog identity when the recorded pharmacy text changes.
    item.pharmacyDirectory=p&&pharmacyLabel(p)===String(item.pharmacy||"").trim()?p:null;
  }
}
export async function pharmacyPreferenceApi(me,action,body){
  if(action==="preferred"){
    const pid=String(body?.patient||"");
    if(!pid||me.kind==="patient"&&pid!==me.recordId||me.kind!=="patient"&&!canEditPharmacyRecord(me))throw new HttpError(403,"Patient pharmacy access is not allowed.");
    const stored=await readRecord("patients",pid);
    if(!stored||me.kind!=="admin"&&stored.clinic!==me.clinic)throw new HttpError(404,"Patient not found.");
    if(me.kind==="patient"){
      const c=await readRecord("clinics",stored.clinic);
      if(!patientPortalAllowed(stored.item,c?.item,"pharmacy"))throw new HttpError(403,"Preferred pharmacy updates are not enabled.");
    }
    const patient=stored.item;
    patient.preferredPharmacy=validatePharmacy(()=>normalizeSavedPharmacy(body?.pharmacy??null));
    patient.preferredPharmacyUpdatedAt=new Date().toISOString();
    await store.commit([recordWrite("patients",patient,patient.id,me.uid)]);
    return {patient:await safeStaffResponse(me,"patients",patient)};
  }
  if(action==="favorite"){
    const clinic=String(body?.clinic||"");
    if(!clinic||!(me.kind==="admin"||me.kind==="staff"&&me.role==="Subadministrator"&&clinic===me.clinic))throw new HttpError(403,"Clinic administrator access required.");
    const stored=await readRecord("clinics",clinic);if(!stored)throw new HttpError(404,"Clinic not found.");
    if(!["add","remove"].includes(body?.operation))throw new HttpError(400,"Choose add or remove.");
    const p=validatePharmacy(()=>normalizeSavedPharmacy(body?.pharmacy));if(!p||p.source!=="NPPES")throw new HttpError(400,"Select a directory pharmacy.");
    let list=validatePharmacy(()=>normalizeFavorites(stored.item.pharmacyFavorites||[]));
    list=list.filter(x=>pharmacyKey(x)!==pharmacyKey(p));
    if(body.operation==="add")list.push(p);
    stored.item.pharmacyFavorites=validatePharmacy(()=>normalizeFavorites(list));
    const write=recordWrite("clinics",stored.item,"",me.uid);write.fields.clinic=clinic;await store.commit([write]);
    return {clinic:stored.item};
  }
  throw new HttpError(404,"Unknown pharmacy action.");
}

// Roles only the organization administrator can hand out.
const PROTECTED_ROLES = ["Administrator", "Subadministrator", "Patient"];

function normalizedClinicAccess(c) {
  return { status: c?.access?.status === "Suspended" ? "Suspended" : "Active", history: Array.isArray(c?.access?.history) ? c.access.history : [] };
}
function assertAllowed(me, coll, scope, existing, isDelete, item = null) {
  if (coll === "migrationArchives" && me.kind !== "admin") throw new HttpError(403,"Only the organization administrator can manage migration archives.");
  if (coll === "clinics" && !isDelete) {
    const priorRates=existing?JSON.parse(existing.data).medicationRates:undefined;
    if(JSON.stringify(priorRates)!==JSON.stringify(item.medicationRates)){
      if(me.kind!=="admin"&&!(me.kind==="staff"&&me.role==="Subadministrator"&&scope.clinic===me.clinic))throw new HttpError(403,"Medication pricing requires clinic administrator access.");
      const rates=item.medicationRates;
      if(!Array.isArray(rates)||rates.length>500||rates.some(r=>!r||typeof r.medication!=="string"||!r.medication.trim()||r.medication.length>200||!["weekly-dose-mg-monthly-supply","tablets","stock-quantity","injection"].includes(r.unit)||!Number.isFinite(r.value)||r.value<=0||!Number.isSafeInteger(r.amountCents)||r.amountCents<0||r.amountCents>100000000||r.unit==="injection"&&r.value!==1||r.unit==="stock-quantity"&&!r.stockUnit||r.effectiveDate&&!/^\d{4}-\d{2}-\d{2}$/.test(r.effectiveDate)))throw new HttpError(400,"Invalid medication pricing schedule.");
    }
    if (!existing && me.kind !== "admin") throw new HttpError(403, "Only the organization administrator can create a clinic.");
    if (existing && JSON.stringify(normalizedClinicAccess(JSON.parse(existing.data))) !== JSON.stringify(normalizedClinicAccess(item))) {
      throw new HttpError(me.kind === "admin" ? 409 : 403, "Clinic access is managed in the Administrator Console. Refresh the clinic before saving other settings.");
    }
    // CSMD controls outbound reporting and must only change via the audited server endpoint.
    // A stale clinic settings save must not silently re-enable transmission.
    if (existing && JSON.stringify(JSON.parse(existing.data).csmd ?? null) !== JSON.stringify(item.csmd ?? null)) {
      throw new HttpError(me.kind === "admin" ? 409 : 403, "CSMD reporting is managed in the Administrator Console. Refresh the clinic before saving other settings.");
    }
  }
  if (me.kind === "admin") return;
  if (me.kind === "staff") {
    if (scope.clinic !== me.clinic) throw new HttpError(403, "Changes are limited to your clinic.");
    if (existing && existing.clinic !== me.clinic) throw new HttpError(403, "Changes are limited to your clinic.");
    if (coll === "appointments" && isDelete) throw new HttpError(403, "Use Delete appointment in the Edit appointment window.");
    if (coll === "rxOrders" && isDelete && !canRemoveRecords(me)) throw new HttpError(403, "Only an administrator can delete a prescription record.");
    if (coll === "clinics" && isDelete) throw new HttpError(403, "Only the organization administrator can remove a clinic.");
    if (coll === "staff") assertStaffChange(me, existing ? JSON.parse(existing.data) : null, item, isDelete);
    if (coll === "noteArchive" && (isDelete || existing)) throw new HttpError(403, "Only the organization administrator can change deleted-note records.");
    if (coll === "notes" && existing) { assertNoteChange(JSON.parse(existing.data), item, isDelete); if (!isDelete) assertCosigner(me, JSON.parse(existing.data), item); }
    return;
  }
  // patient
  if (isDelete) throw new HttpError(403, "Patients can't delete records.");
  if (coll === "audit") { if (scope.clinic !== me.clinic || existing) throw new HttpError(403, "Not allowed."); return; }
  // Booking or messaging from the portal can add a reminder or task for the office.
  // Patients may create these for themselves but never edit existing ones.

  if (!PATIENT_WRITABLE.has(coll) || scope.clinic !== me.clinic || scope.patient !== me.recordId) throw new HttpError(403, "Patients can only change their own records.");
  if (existing && (existing.clinic !== me.clinic || existing.patient !== me.recordId)) throw new HttpError(403, "Patients can only change their own records.");
}

// Staff records decide who can sign in and with what role. A clinic's
// subadministrator may add staff (including providers) and change their roles
// in that clinic; nobody else can, and nobody can change their own role.
function assertStaffChange(me, prev, next, isDelete) {
  const sub = me.role === "Subadministrator";
  const deny = () => { throw new HttpError(403, "Only an administrator can add staff or change staff roles."); };
  // Deleting a staff account is for the organization administrator only.
  if (isDelete) throw new HttpError(403, "Only the organization administrator can delete staff accounts.");
  const gives = x => (x?.access?.grants || []).includes("credentials");
  if (gives(prev) !== gives(next)) throw new HttpError(403, "Only the organization administrator can give or remove provider credential access.");
  if (!prev) { if (!sub || PROTECTED_ROLES.includes(next?.role)) deny(); return; }
  const changed = prev.role !== next.role || prev.clinic !== next.clinic || prev.email !== next.email
    || (prev.access?.status || "") !== (next.access?.status || "") || !!prev.access?.consoleGranted !== !!next.access?.consoleGranted
    || !!prev.erx !== !!next.erx
    || !!prev.isProvider !== !!next.isProvider
    || JSON.stringify([...(prev.access?.grants || [])].sort()) !== JSON.stringify([...(next.access?.grants || [])].sort())
    || JSON.stringify([...(prev.access?.viewGrants || [])].sort()) !== JSON.stringify([...(next.access?.viewGrants || [])].sort());
  if (!changed) return;
  if (!sub || prev.id === me.recordId || [prev.role, next.role].some(r => PROTECTED_ROLES.includes(r))) deny();
}

// A signed note can only be unlocked or deleted by the organization administrator.
function noteLocked(n) { return !!(n && (n.providerSignature || n.signedBody || ["Pending review", "Signed", "Returned"].includes(n.status))); }
// Only a supervising physician (role "Supervisor") may add a co-signature; a general supervisor may not.
function assertCosigner(me, prev, next) {
  const n = (x) => (x?.supervisorSignatures || []).length;
  if (next && prev?.status === "Pending review" && n(next) > n(prev) && me.role !== "Supervisor") throw new HttpError(403, "Only a supervising physician can co-sign notes.");
}
function assertNoteChange(prev, next, isDelete) {
  if (prev?.masked && (isDelete || !next?.masked)) throw new HttpError(403, "Only the administrator can unmask or delete a masked note.");
  if (!noteLocked(prev)) return;
  if (isDelete) throw new HttpError(403, "Only the administrator can delete a signed note.");
  if (!noteLocked(next)) throw new HttpError(403, "Only the administrator can unlock a signed note.");
}

// View-only access never allows a save. The screens hide the controls; these rules hold even if a
// browser sends a change anyway. Each entry lists who may still save that record type: roles that
// already work with it, or a full grant. "keep" fields stay as stored when someone else's work
// (checking out a visit, for example) legitimately saves the rest of the record.
const PAY_ROLES = ["Subadministrator", "Front desk", "Billing"], CLINICAL = ["Clinician", "Supervisor", "Subadministrator"];
const VIEW_ONLY_RULES = {
  notes: { view: "encounters", roles: CLINICAL, grants: [], keep: "all" },
  nurseNotes: { view: "encounters", roles: [...CLINICAL, "Nurse"], grants: [] },
  orders: { view: "clinicalchart", roles: [...CLINICAL, "Nurse"], grants: [] },
  patientPayments: { view: "payments", roles: PAY_ROLES, grants: ["payments"] },
  patientCredits: { view: "payments", roles: PAY_ROLES, grants: ["payments"] },
  appointments: { view: "schedule", roles: ["Subadministrator", "Clinician", "Supervisor", "General supervisor", "Nurse", "Front desk"], grants: ["schedule"], keep: ["patient", "date", "time", "provider", "type", "typeId", "duration", "mode"] },
  templates: { view: "templates", roles: ["Subadministrator"], grants: ["templates"] },
};
export function guardViewOnly(access, me, coll, item, prior) {
  const rule = VIEW_ONLY_RULES[coll];
  if (!rule || me.kind !== "staff" || !(access?.viewGrants || []).includes(rule.view) || rule.roles.includes(me.role) || rule.grants.some(g => (access.grants || []).includes(g))) return item;
  if (item && prior && rule.keep === "all") return prior;
  if (item && prior && rule.keep) { restore(item, prior, rule.keep); return item; }
  if (item && prior && JSON.stringify(item) === JSON.stringify(prior)) return item;
  throw new HttpError(403, "You have view-only access to this area, so the change wasn't saved.");
}

async function appendStaffIntake(policy,me,out,submitted,prior) {
  if (!prior) return;
  const arr=v=>Array.isArray(v)?v:[];
  const appointment=async id=>{
    if(!id)return false;
    const a=await readRecord("appointments",id);
    return !!(a && a.clinic===me.clinic && a.item.patient===out.id && !["Cancelled","No show","Completed"].includes(a.item.status));
  };
  const knownIntakes=new Set(arr(prior.intakes).map(i=>i.id));
  for(const i of arr(submitted.intakes)) {
    if(!i?.id || knownIntakes.has(i.id))continue;
    const kiosk=policy.kiosk && i.source==="Check-in kiosk" && await appointment(i.appointment);
    const staff=policy.role==="Subadministrator" && i.source==="Completed in clinic";
    if(!(kiosk||staff)||!Object.hasOwn(INTAKE_MODS,i.kind||""))continue;
    // Existing intake module preserves clinician-verified fields and marks patient
    // history unreviewed. Do not copy a browser's replacement clinical history.
    const M=INTAKE_MODS[i.kind||""], answers=i.kind==="pc"?i.pc:i.kind==="psych"?i.pi:i.hh;
    if(!answers || typeof answers!=="object") throw new HttpError(400,"Invalid patient history response.");
    try {
      const next=M.toIntake(answers,{id:i.id,at:new Date().toISOString(),source:kiosk?"Check-in kiosk":"Completed in clinic",completedBy:staff?me.name||me.role:""});
      if(kiosk)next.appointment=i.appointment;
      M.applyToPatient(out,next,()=>crypto.randomBytes(5).toString("hex"));
    } catch { throw new HttpError(400,"Invalid patient history response."); }
    knownIntakes.add(i.id);
  }
  const knownScreens=new Set(arr(prior.screenings).map(i=>i.id));
  for(const r of arr(submitted.screenings)) {
    if(!r?.id || knownScreens.has(r.id) || !policy.kiosk || r.source!=="Patient self-report" || r.patient!==out.id || !(await appointment(r.appointment))) continue;
    if(r.kind===AEI.KIND){
      const a=await readRecord("appointments",r.appointment),c=await readRecord("clinics",me.clinic);
      const templates=(await store.query("records",[["coll","templates"],["clinic",me.clinic]])).map(x=>JSON.parse(x.data));
      if(!a||!c||!pendingPatientQuestionnaires(a.item,out,c.item,templates).includes(AEI.KIND)||!AEI.score(r.aestheticResponses))throw new HttpError(400,"Invalid or unassigned aesthetics questionnaire.");
    }
    out.screenings=[...arr(out.screenings),{...r,review:null}];knownScreens.add(r.id);
  }
}

// Patient autosave is a proposal, not a clinical or financial write API.
const portalId=id=>typeof id==="string"&&/^[A-Za-z0-9_-]{1,120}$/.test(id);
const portalArray=x=>Array.isArray(x)?x:[];
const portalText=(v,max)=>typeof v==="string"?v.trim().slice(0,max):"";
async function portalMutationContext(me){
  const [p,c]=await Promise.all([readRecord("patients",me.recordId),readRecord("clinics",me.clinic)]);
  if(!p||p.clinic!==me.clinic||p.item.clinic!==me.clinic||!c||c.item.access?.status==="Suspended"||p.item.portalAccess?.status!=="Enabled")throw new HttpError(403,"Patient portal access is unavailable.");
  return {p,c:c.item,allow:key=>patientPortalAllowed(p.item,c.item,key)};
}
async function sanitizePortalMutation(me,ctx,coll,item,prior,now,upserts){
  const p=ctx.p.item,c=ctx.c,allow=ctx.allow;
  if(coll==="audit"){
    // Client may request a workflow event, but cannot impersonate staff or
    // manufacture an authoritative audit entry from arbitrary text.
    return {id:item.id||itemId(item),clinic:me.clinic,patient:me.recordId,time:now,role:"Patient",actor:me.uid,msg:"Patient portal workflow event (client reported)"};
  }
  if(!portalId(item.id))throw new HttpError(400,"Invalid record identifier.");
  if(coll==="patients"){
    if(!prior||prior.id!==me.recordId)throw new HttpError(403,"Patients cannot create or replace chart records.");
    const out=structuredClone(prior),oldIntakes=new Set(portalArray(prior.intakes).map(i=>i.id));
    const intakeKind=await intakeKindFor(ctx.p);
    for(const i of portalArray(item.intakes).filter(i=>!oldIntakes.has(i?.id))){
      if(!allow("intake")||!portalId(i.id)||i.source!=="Patient portal"||(i.kind||"")!==intakeKind||!i.portalResponse||i.portalResponse.int_attest!=="on")throw new HttpError(403,"Submit intake through the enabled patient questionnaire.");
      const M=INTAKE_MODS[intakeKind],r=M.collect(i.portalResponse);
      if(r.error)throw new HttpError(400,"Complete the required health-history responses.");
      const fresh=M.toIntake(r.answers,{id:i.id,at:now,source:"Patient portal"});
      M.applyToPatient(out,fresh,()=>crypto.randomBytes(5).toString("hex"));oldIntakes.add(i.id);
    }
    const oldScreens=new Set(portalArray(prior.screenings).map(r=>r.id));
    const added=portalArray(item.screenings).filter(r=>!oldScreens.has(r?.id));
    if(added.length){
      if(!allow("appointments"))throw new HttpError(403,"Patient questionnaires are not enabled.");
      const templates=(await store.query("records",[["coll","templates"],["clinic",me.clinic]])).map(r=>JSON.parse(r.data));
      const catalog=createQuestionnaireCatalog(templates,me.clinic),today=BC.clinicNow(c.scheduling?.timezone).date;
      for(const r of added){
        const a=portalId(r?.appointment)?await readRecord("appointments",r.appointment):null,kind=catalog.canonical(r?.kind);
        if(!portalId(r?.id)||r.source!=="Patient self-report"||!a||a.clinic!==me.clinic||a.patient!==me.recordId||a.item.patient!==me.recordId||a.item.date<today||!["Scheduled","Checked in","In room"].includes(a.item.status)||!kind||!pendingPatientQuestionnaires(a.item,{...out,screenings:[...portalArray(ctx.p.item.screenings),...portalArray(out.screenings)]},c,templates).includes(kind))throw new HttpError(403,"This questionnaire is not assigned or is no longer outstanding.");
        const score=catalog.score(kind,r.portalResponse);
        if(!score)throw new HttpError(400,"Complete the required questionnaire responses.");
        out.screenings=[...portalArray(out.screenings),{...score,id:r.id,kind,version:score.version||(kind==="cssrs"?"Recent Self-Report":"Standard 2-week"),patient:me.recordId,appointment:a.item.id,encounter:"",source:"Patient self-report",at:now,date:today,review:null}];oldScreens.add(r.id);
      }
    }
    // Everything else, including chart content, medication orders, release
    // flags, portal access, billing and previous answers, remains immutable.
    return out;
  }
  if(coll==="appointments"){
    if(prior||!allow("booking"))throw new HttpError(403,"Only new online appointments can be booked from the portal.");
    const s=await bookableSched(c),type=BC.onlineTypes(s).find(x=>x.id===item.typeId),mode=item.mode;
    if(!type||!BC.typeModes(s,type).includes(mode)||!BC.validDate(item.date)||!/^\d{2}:\d{2}$/.test(item.time||""))throw new HttpError(400,"Choose a valid online appointment type and time.");
    const busy=await busyFor(me.clinic),pending=upserts.filter(x=>x.coll==="appointments"&&x.item!==item&&x.item?.clinic===me.clinic&&x.item?.patient===me.recordId).map(x=>x.item);
    if(pending.length)throw new HttpError(400,"Book one appointment at a time.");
    const slot=BC.slots(s,busy,item.date,type.id,s.anyProviderOnly?"":item.provider,undefined,mode).find(x=>x.time===item.time);
    const own=(await store.query("records",[["coll","appointments"],["clinic",me.clinic],["patient",me.recordId]])).map(x=>JSON.parse(x.data));
    const start=BC.minOf(item.time),end=start+Number(type.duration);
    if(!slot||own.some(a=>a.date===item.date&&!["Cancelled","No show"].includes(a.status)&&start<BC.minOf(a.time)+(Number(a.duration)||30)&&BC.minOf(a.time)<end))throw new HttpError(409,"That time is unavailable. Refresh the schedule and choose another time.");
    const provider=!s.anyProviderOnly&&slot.providers.includes(item.provider)?item.provider:slot.providers[0];
    return {id:item.id,clinic:me.clinic,patient:me.recordId,date:item.date,time:item.time,type:type.name,typeId:type.id,provider,duration:Number(type.duration),mode,status:"Scheduled",reason:"Online booking",source:"Online booking",screeners:portalArray(type.screeners),bookedAt:now};
  }
  if(coll==="threads"){
    const categories={"Clinical team":["Non-urgent clinical question","Medication refill","Test result question"],"Front desk":["Scheduling question","Administrative request"],Billing:["Billing / insurance question"]};
    const t=prior||item,isRefill=t.category==="Medication refill";
    if(!allow(isRefill?"refills":"messaging")||!categories[t.team]?.includes(t.category)||prior?.status==="Closed")throw new HttpError(403,"This messaging feature is not available.");
    const known=new Set(portalArray(prior?.messages).map(m=>m.id)),messages=portalArray(item.messages).filter(m=>!known.has(m?.id));
    if(messages.length!==1||!portalId(messages[0]?.id)||messages[0].side!=="Patient"||!portalText(messages[0].body,4000))throw new HttpError(400,"Submit one valid patient message.");
    const msg={id:messages[0].id,at:now,side:"Patient",by:p.name,body:portalText(messages[0].body,4000)};
    if(prior)return {...prior,messages:[...portalArray(prior.messages),msg],updatedAt:now,status:"Awaiting staff"};
    const med=isRefill?portalArray(p.medications).find(m=>m.id===item.medicationId&&m.status==="Active"):null;
    if(isRefill&&(!med||!portalText(item.pharmacy,200)))throw new HttpError(400,"Choose an active medication and preferred pharmacy.");
    if(isRefill){const rows=await store.query("records",[["coll","threads"],["clinic",me.clinic],["patient",me.recordId]]);if(rows.some(r=>{const t=JSON.parse(r.data);return t.medicationId===med.id&&t.status!=="Closed";}))throw new HttpError(409,"An open refill request already exists for this medication.");}
    const subject=isRefill?"Refill request: "+med.name:portalText(item.subject,100);
    if(!subject)throw new HttpError(400,"Enter a subject.");
    return {id:item.id,clinic:me.clinic,patient:me.recordId,team:t.team,category:t.category,subject,status:"Awaiting staff",createdAt:now,updatedAt:now,medicationId:med?.id||"",pharmacy:isRefill?portalText(item.pharmacy,200):"",rxId:"",messages:[msg],events:[]};
  }
  throw new HttpError(403,"This record cannot be changed by a patient account.");
}
async function writeItems(upserts, deletes, actor, me = { kind: "admin" }) {
  const writes = [], licenseEvents = []; let sharedGuards=0;
  const now = new Date().toISOString();
  const by = me.kind === "admin" ? "Organization administrator" + (me.email ? " (" + me.email + ")" : "") : (me.role || "Staff") + (me.email ? " (" + me.email + ")" : "");
  let access = null;
  if (me.kind === "staff") { const row = me.recordId && await readRecord("staff",me.recordId); access = row?.clinic === me.clinic ? row.item.access : null; }
  const policy = me.kind === "staff" ? staffReadPolicy(me,access) : null;
  const patientContext=me.kind==="patient"?await portalMutationContext(me):null;
  const credentials = me.kind === "staff" ? await credentialRights(me, access) : me.kind === "admin";
  try { await followMerges(upserts); } catch (e) { throw e.status ? new HttpError(e.status, e.message) : e; }
  for (const u of upserts) {
    if (!COLLECTIONS.has(u.coll) || !u.item || typeof u.item !== "object" || Array.isArray(u.item)) throw new HttpError(400, "Unknown record type.");
    if (SERVER_ONLY.has(u.coll)) throw new HttpError(403, "Signed forms can't be changed.");
    const id = itemId(u.item);
    if (id.length > 120) throw new HttpError(400, "Record id is too long.");
    const scope = scopeOf(u.coll, u.item);
    const existing = me.kind === "admin" && !["formTemplates","signRequests"].includes(u.coll) && u.coll !== "staff" && u.coll !== "clinics" && u.coll !== "patients" && u.coll !== "appointments" && u.coll !== "patientCharges" && u.coll !== "templates" && u.coll !== "nurseNotes" && !inventoryProtected(u.coll) ? null : await store.get("records", docId(u.coll, id));
    if (u.coll === "appointments" && !existing && await appointmentDeleted(id)) continue; // a screen that still showed it
    // A billing or encounter-view summary never grants authority to write SOAP notes.
    // Scope validation precedes the no-op (a stale read-only client may autosave a summary).
    if (policy && u.coll === "notes" && !policy.clinical) {
      if (scope.clinic !== me.clinic || existing && existing.clinic !== me.clinic) throw new HttpError(403,"Changes are limited to your clinic.");
      if (!existing) throw new HttpError(403,"Encounter notes are view-only for this account.");
      continue;
    }
    assertAllowed(me, u.coll, scope, existing, false, u.item);
    // Aesthetics consents are explicit clinic-owned, versioned templates and
    // patient-specific requests. Never trust a browser's prepared body or actor.
    let consentWriteVersion, consentCreate=false;
    if(u.coll==="formTemplates"&&(consentId(id)||u.item.aestheticConsent||existing&&JSON.parse(existing.data).aestheticConsent)){
      const prior=existing?JSON.parse(existing.data):null;
      try{
        validateTemplate(u.item,prior,me.kind==="admin"||me.kind==="staff"&&(me.role==="Subadministrator"||(access?.grants||[]).includes("forms")));
        if(!await readRecord("clinics",scope.clinic))throw new HttpError(404,"Clinic not found.");
      }catch(e){throw new HttpError(e.status||500,e.message);}
    }
    if(u.coll==="signRequests"&&(consentId(u.item.formId)||u.item.aestheticConsent||existing&&(JSON.parse(existing.data).aestheticConsent||consentId(JSON.parse(existing.data).formId)))){
      if(existing){
        const versioned=await store.getVersioned("records",docId(u.coll,id)),prior=JSON.parse(versioned.row.data);
        if(JSON.stringify(prior)===JSON.stringify(u.item))continue;
        if(prior.status==="Signed"||prior.status==="Cancelled"){
          // A stale open tab may still carry a pending snapshot; never undo a signature/cancellation.
          u.item=prior;continue;
        }
        if(me.kind==="patient"||u.item.status!=="Cancelled"||prior.status!=="Pending"||prior.clinic!==scope.clinic||prior.patient!==scope.patient)
          throw new HttpError(403,"A prepared aesthetics consent cannot be edited. Cancel and prepare a new request.");
        u.item={...prior,status:"Cancelled",cancelledAt:now,cancelledBy:me.name||by};consentWriteVersion=versioned.version;
      }else{
        if(!mayPrepareConsent(me))throw new HttpError(403,"A clinician must prepare an aesthetics consent after discussion.");
        const [f,pat,clinic]=await Promise.all([readRecord("formTemplates",String(u.item.formId||"")),readRecord("patients",scope.patient),readRecord("clinics",scope.clinic)]);
        if(!f||!consentKey(f.item)||!consentId(f.item.id)||f.clinic!==scope.clinic||!pat||pat.clinic!==scope.clinic||!clinic||clinic.item.access?.status==="Suspended")throw new HttpError(404,"Consent template or patient not found in this clinic.");
        if(f.item.status!=="Active"||f.item.packet!==false||Array.isArray(clinic.item.signForms)&&!clinic.item.signForms.includes(f.item.id))throw new HttpError(403,"This consent is not enabled for signing at this clinic.");
        const key=consentKey(f.item);
        if(key!==u.item.aestheticConsent||u.item.status!=="Pending"||u.item.version!==f.item.version)throw new HttpError(409,"Refresh the current consent template before preparing it.");
        if((await store.query("records",[["coll","signRequests"],["clinic",scope.clinic],["patient",scope.patient]])).some(row=>{const r=JSON.parse(row.data);return r.status==="Pending"&&r.formId===f.item.id}))throw new HttpError(409,"This consent is already waiting for a signature.");
        if(key==="marketing"&&upserts.filter(x=>x.coll==="signRequests"&&x.item?.patient===scope.patient).length!==1)throw new HttpError(400,"Request optional marketing authorization separately.");
        let ctx;try{ctx=normalizeConsentContext(key,u.item.aestheticContext);}catch(e){throw new HttpError(e.status||500,e.message);}
        // Stamp the authenticated preparer; no clinical clearance is inferred.
        const preparer=me.name||by;
        u.item={id,clinic:scope.clinic,patient:scope.patient,formId:f.item.id,title:f.item.title,category:f.item.category,version:f.item.version,kind:"text",body:consentBody(f.item,ctx,preparer),status:"Pending",requestedAt:now,requestedBy:preparer,aestheticConsent:key,aestheticContext:ctx,preparedById:me.recordId||me.uid};
        consentCreate=true;
      }
    }
    if(u.coll==="templates"){
      const prior=existing?JSON.parse(existing.data):null;
      if(me.kind!=="admin"&&!(me.kind==="staff"&&(me.role==="Subadministrator"||(access?.grants||[]).includes("templates")))){
        if(existing&&existing.data===JSON.stringify(u.item))continue;
        throw new HttpError(403,"Template changes require full template access.");
      }
      if(prior&&(prior.clinic!==scope.clinic||prior.kind!==u.item.kind))throw new HttpError(403,"Templates cannot be moved between clinics or converted to another kind.");
      if(u.item.kind==="structured-note"){
        const t=u.item,config=PN.normalizeClinicConfig(t.masterKey,t.config);
        if(!scope.clinic||scope.clinic===ORG_WIDE||!await store.get("records",docId("clinics",scope.clinic)))throw new HttpError(400,"Choose an existing clinic for the template copy.");
        if(!config||typeof t.name!=="string"||!t.name.trim()||t.name.trim().length>80||Object.values(PN.TEMPLATES).some(b=>b.name.toLowerCase()===t.name.trim().toLowerCase())||typeof t.updatedAt!=="string"||!Number.isFinite(Date.parse(t.updatedAt))||prior&&prior.masterKey!==t.masterKey)throw new HttpError(400,"Invalid clinic template copy.");
        const {id,clinic,kind,masterKey,name,updatedAt,retired}=t;
        u.item={id,clinic,kind,masterKey,name:name.trim(),config,updatedAt,updatedBy:typeof t.updatedBy==="string"?t.updatedBy.slice(0,160):by,...(typeof retired==="string"&&retired?{retired}:{})};
      }
    }
    if(u.coll==="clinics"&&existing&&JSON.stringify(JSON.parse(existing.data).builtinTplOff||[])!==JSON.stringify(u.item.builtinTplOff||[])&&me.kind!=="admin"&&!(me.kind==="staff"&&(me.role==="Subadministrator"||(access?.grants||[]).includes("templates"))))throw new HttpError(403,"Template availability requires full template access.");

    // Membership dues are posted only through the membership API. A normal ledger
    // user may void an unpaid entry, but cannot forge, reprice, delete or relink it.
    if(u.coll==="patientCharges"&&(id.startsWith("member-dues-")||u.item.kind==="Membership dues"||u.item.source==="Membership management"||existing&&JSON.parse(existing.data).source==="Membership management")){
      const prior=existing&&JSON.parse(existing.data);
      const pay=me.kind==="admin"||me.kind==="staff"&&(["Subadministrator","Front desk","Billing"].includes(me.role)||(access?.grants||[]).includes("payments"));
      if(!prior||prior.source!=="Membership management"||!pay)throw new HttpError(403,"Membership dues are managed through Memberships.");
      if(JSON.stringify(prior)===JSON.stringify(u.item))continue;
      const v=u.item.void;
      if(prior.void||!v||typeof v.reason!=="string"||!v.reason.trim()||JSON.stringify({...u.item,void:prior.void})!==JSON.stringify(prior))throw new HttpError(403,"Membership dues cannot be altered; void the unpaid charge or apply a credit.");
      const tx=await Promise.all(["patientPayments","patientCredits"].map(coll=>store.query("records",[["coll",coll],["clinic",existing.clinic],["patient",existing.patient]])));
      if(tx.some(rows=>rows.map(r=>JSON.parse(r.data)).filter(x=>x.charge===id).reduce((n,x)=>n+Number(x.amount||0),0)!==0))throw new HttpError(409,"The membership charge has payments or credits.");
      u.item={...prior,void:{at:now,by:me.role||"Administrator",reason:v.reason.trim().slice(0,300)}};
    }

    if (u.coll === "providerCredentials") {
      const row = existing || (u.item.limited ? await store.get("records", docId(u.coll, id)) : null);
      u.item = guardCredentialSave(me, credentials, u.item, row ? JSON.parse(row.data) : null, now);
      if (!u.item) continue;
    }
    // A person's name ties them to their own credentials, so only a subadministrator changes it, and never their own.
    if (u.coll === "staff" && me.kind === "staff" && existing && (me.role !== "Subadministrator" || id === me.recordId)) u.item.name = JSON.parse(existing.data).name;
    if (u.coll === "staff" && me.kind === "staff" && !credentials) { const kept = existing && JSON.parse(existing.data).creds; if (kept) u.item.creds = kept; else delete u.item.creds; }
    if (u.coll === "clinics" && me.kind === "staff" && existing) { const kept = JSON.parse(existing.data).credentialAccess; if (kept) u.item.credentialAccess = kept; else delete u.item.credentialAccess; }
    if (CHART_RECORDS.has(u.coll)) {
      const kept = existing || await store.get("records", docId(u.coll, id));
      if (!kept && !upserts.some(x => x?.coll === "patients" && x.item?.id === scope.patient && x.item.clinic === scope.clinic)) { const p = await store.get("records", docId("patients", scope.patient)); if (!p || p.clinic !== scope.clinic) throw new HttpError(404, "Patient not found."); }
      try { u.item = stampChartRecord(u.coll, u.item, kept ? JSON.parse(kept.data) : null, { ...me, canClearFlags: policy?.grants.has("clearflags") === true }, now); } catch (e) { throw e.status ? new HttpError(e.status, e.message) : e; }
    }
    if(patientContext){
      u.item=await sanitizePortalMutation(me,patientContext,u.coll,u.item,existing?JSON.parse(existing.data):null,now,upserts);
      if(!u.item)continue;
    }
    // Only portal management permissions may modify portal release settings.
    if(policy&&!policy.portalWrite&&existing&&["patients","clinics"].includes(u.coll)){
      restore(u.item,JSON.parse(existing.data),u.coll==="patients"?["portalAccess","portalVisibility"]:["portalVisibility"]);
    }
    if (policy?.nurse && u.coll === "orders") {
      const who = (await readRecord("staff", String(u.item.providerId || "")))?.item, prior = existing ? JSON.parse(existing.data) : null;
      try { u.item = nurseOrderDraft(u.item, prior, me, who, now); } catch (e) { throw new HttpError(e.status || 500, e.message); }
      if (!u.item) continue;
    } else if (policy && !canWriteClinicalCollection(policy,u.coll)) {
      if (!existing) throw new HttpError(403,"Clinical records are view-only for this account.");
      // This account holds a shortened copy, so its version is never saved over the stored record.
      const order = JSON.parse(existing.data), d = u.coll === "rxOrders" && policy.dispense && !order.overrideDispense && order.fulfillment === "stock" && order.status === "Draft"
        && newOverrideDispense(upserts, x => x.orderId === id && x.patient === order.patient);
      if (!d || await store.get("records", docId("dispenses", d.id))) continue;
      u.item = markOrderDispensed(order, d, me.role, now);
    }
    if (policy && u.coll === "audit" && existing) {
      if(JSON.stringify(u.item)===existing.data)continue;
      throw new HttpError(403,"Audit history cannot be changed.");
    }
    if (policy && u.coll === "patients" && !policy.clinical && !policy.nurse) {
      const submitted=u.item, prior=existing?JSON.parse(existing.data):null;
      u.item=mergeRestrictedPatient(policy,submitted,prior);
      // Front desk kiosk and authorized staff can collect a NEW patient response,
      // but cannot replace previously stored questionnaires or clinical data.
      await appendStaffIntake(policy,me,u.item,submitted,prior);
      const d = prior && policy.dispense && newOverrideDispense(upserts, x => x.patient === id);
      if (d && !(await store.get("records", docId("dispenses", d.id)))) addDispenseToMedications(u.item, d, me.name || me.role, now);
    }
    if (access) u.item = guardViewOnly(access, me, u.coll, u.item, existing ? JSON.parse(existing.data) : null);
    preservePharmacyFields(u.item,existing?JSON.parse(existing.data):null,me,u.coll,now);
    if (u.coll === "patients") try { keepMerge(u.item, existing ? JSON.parse(existing.data) : null, me); } catch (e) { throw new HttpError(e.status || 500, e.message); }
    if (u.coll === "patients" && existing) keepErrorMarks(u.item, JSON.parse(existing.data));
    if (u.coll === "patients") protectMedications(u.item, existing ? JSON.parse(existing.data) : null, me);
    if (u.coll === "patients" || u.coll === "notes") protectClinicalFields(u.item, existing ? JSON.parse(existing.data) : null, me, u.coll);
    try {
      if(u.coll==="clinics")preservePreventiveSettings(u.item,existing?JSON.parse(existing.data):null,me);
      if(u.coll==="patients")preservePreventiveHistory(u.item,existing?JSON.parse(existing.data):null,me,u.item._preventiveCareReview!=null?(await readRecord("clinics",scope.clinic))?.item:null,now);
    }catch(e){throw new HttpError(e.status||500,e.message);}

    if(inventoryProtected(u.coll)) {
      if(existing && JSON.stringify(u.item)===existing.data) continue;
      await guardInventory(me,u.coll,u.item,existing?JSON.parse(existing.data):null,false,upserts);
    }
    if(u.coll==="patients"&&!existing)normalizeAestheticIntakeRows(u.item,{screenings:[]},me,false,now);
    if (u.coll === "patients" && existing) {
      const rows = await store.query("screeningSubmissions", [["clinic", existing.clinic], ["patient", id]]);
      const previous = JSON.parse(existing.data);
      // Only an authorized clinician can acknowledge a private-link response;
      // never let a stale chart remove the response or an existing review.
      const canReview = me.kind === "admin" || me.kind === "staff" && ["Clinician","Supervisor","Subadministrator"].includes(me.role);
      for (const row of rows) {
        const r = JSON.parse(row.data), old = (previous.screenings || []).find(x=>x.id===r.id), proposed=(u.item.screenings || []).find(x=>x.id===r.id);
        if (!canReview || old?.review) {
          if (proposed) proposed.review=old?.review||null;
        } else if (proposed?.review && (!proposed.review.at || (r.flag||r.aestheticReviewRequired) && !String(proposed.review.note||"").trim())) proposed.review=null; // A comment is required only for a suicide-related response.
      }
      mergeStandaloneScreenings(u.item, rows, previous);
      normalizeAestheticIntakeRows(u.item,previous,me,canReview,now,rows.map(row=>JSON.parse(row.data)));
      // The same for intake answers about suicide or self-harm, judged by the answers already on file.
      for (const old of previous.intakes || []) {
        const i = (u.item.intakes || []).find(x => x.id === old.id);
        if (i?.review && !String(i.review.text || "").trim() && old.safety?.flag && (old.safety.items || []).some(x => /suicid|self-harm|harming yourself/i.test(x))) i.review = old.review || null;
      }
    }
    if (u.coll === "notes") {
      // AI scribe text must be reviewed by the provider before the note can be signed.
      if (u.item.scribe && !u.item.scribeReviewed && noteLocked(u.item) && !noteLocked(existing ? JSON.parse(existing.data) : null)) throw new HttpError(400, "Confirm that you reviewed the AI scribe text before signing.");
      const grant = u.item.signPin; delete u.item.signPin;
      const prevNote = existing ? JSON.parse(existing.data) : (me.kind === "admin" ? (r => r ? JSON.parse(r.data) : null)(await store.get("records", docId("notes", id))) : null);
      if (prevNote) keepVisitLink(u.item, prevNote);
      if(Object.hasOwn(u.item,"preventiveCareActions")||Object.hasOwn(prevNote||{},"preventiveCareActions")){
        try{guardPreventiveNote(u.item,prevNote,me,(await readRecord("clinics",scope.clinic))?.item,now);}catch(e){throw new HttpError(e.status||500,e.message);}
      }

      try { await guardAesthetic(u.item,prevNote,readRecord); } catch(e) { throw new HttpError(e.status||500,e.message); }
      if(u.item.aesthetics&&noteLocked(u.item)&&!noteLocked(prevNote)){
        const n=u.item,pat=await readRecord("patients",n.patient),staged=writes.findLast(w=>w.coll==="records"&&w.id===docId("patients",n.patient));
        const source=staged?JSON.parse(staged.fields.data):pat?.item;
        if(source&&source.clinic===n.clinic){
          // A newly arrived private-link response cannot be omitted by an older chart write.
          const confirmed=new Map((pat?.item?.screenings||[]).map(r=>[r.id,r]));
          for(const r of source.screenings||[])confirmed.set(r.id,r);
          const attached=new Set(n.screeningAttachedIds||[]),linked=[...confirmed.values()].filter(r=>r.kind===AEI.KIND&&(r.encounter===n.id||n.appointment&&r.appointment===n.appointment||attached.has(r.id)));
          const snap=(n.signedBody?.screeningSnapshot||[]).filter(r=>r.kind===AEI.KIND);
          const mismatch=linked.length!==snap.length||linked.some(r=>{
            const entry=snap.find(x=>x.id===r.id);
            return !AEI.validReview(r)||!entry||!AEI.validReview(entry)||JSON.stringify(entry.aestheticResponses)!==JSON.stringify(r.aestheticResponses)||JSON.stringify(entry.answers)!==JSON.stringify(r.answers)||entry.resultDetails!==r.resultDetails||entry.source!==r.source||String(entry.review.note||"").trim()!==String(r.review.note||"").trim();
          });
          if(mismatch)throw new HttpError(400,"Review the submitted aesthetics questionnaire, save the review, and refresh the encounter before signing.");
        }
      }
      const snap=u.item.psy?.clinicTemplate;
      if(snap&&JSON.stringify(snap)!==JSON.stringify(prevNote?.psy?.clinicTemplate)){
        const cfg=PN.normalizeClinicConfig(snap.masterKey,snap),r=typeof snap.id==="string"&&await readRecord("templates",snap.id);
        if(!cfg||snap.masterKey!==u.item.psy.tpl||!r||r.clinic!==scope.clinic||r.item.kind!=="structured-note"||r.item.masterKey!==snap.masterKey||typeof snap.name!=="string"||!snap.name.trim()||snap.name.length>80||typeof snap.version!=="string"||!Number.isFinite(Date.parse(snap.version)))throw new HttpError(403,"Clinic template does not belong to this clinic.");
      }

      try { await assertSignPin(me, prevNote, u.item, id, grant); } catch (e) { throw e instanceof HttpError ? e : new HttpError(e.status || 500, e.message); }
      const sharedLease=await guardSharedEncounterWrite(me,u.item,prevNote);if(sharedLease){writes.push(sharedLease);sharedGuards++;}
    }
    if (u.coll === "nurseNotes") { try { await guardIV(u.item,existing?JSON.parse(existing.data):null,me,readRecord,now,me.kind==="admin"&&(u.item.ivTherapy||existing&&JSON.parse(existing.data).ivTherapy)?await linkedClinician(me,scope.clinic):null); } catch(e) { throw new HttpError(e.status||500,e.message); } }
    // A backup restored by the administrator keeps the times it holds.
    if (u.coll === "appointments") { const prior=existing?JSON.parse(existing.data):null; stampAutomationStatus(u.item,prior,now); if(existing||me.kind!=="admin"||!u.item.visitTimes)stampVisitTimes(u.item,prior,now); }
    const data = JSON.stringify(u.item);
    if (Buffer.byteLength(data) > MAX_ITEM_BYTES) throw new HttpError(413, "A record is too large to save. Large attached files need to be smaller than about 600 KB.");
    if (u.coll === "staff") licenseEvents.push(...licenseChanges(existing ? JSON.parse(existing.data) : null, u.item, id, by, now));
    writes.push({ coll: "records", id: docId(u.coll, id), ...((inventoryProtected(u.coll)||u.coll==="nurseNotes"&&u.item.ivTherapy||consentCreate)&&!existing?{createOnly:true}:{}), ...(consentWriteVersion!==undefined?{ifVersion:consentWriteVersion}:{}), fields: { coll: u.coll, rid: id, clinic: scope.clinic, patient: scope.patient, data, updatedAt: now, updatedBy: actor } });
  }
  for (const d of deletes) {
    if (!COLLECTIONS.has(d.coll) || typeof d.id !== "string") throw new HttpError(400, "Unknown record type.");
    if (SERVER_ONLY.has(d.coll)) throw new HttpError(403, "Signed forms can't be deleted.");
    if (CHART_RECORDS.has(d.coll)) throw new HttpError(403, "Communication notes and chart flags stay with the chart.");
    const existing = await store.get("records", docId(d.coll, d.id));
    if (!existing) continue;
    if(["formTemplates","signRequests"].includes(d.coll)&&(JSON.parse(existing.data).aestheticConsent||consentId(JSON.parse(existing.data).formId)||consentId(d.id)))throw new HttpError(403,"Archive the template or cancel the unsigned request instead of deleting an aesthetics consent.");
    if(d.coll==="nurseNotes"&&JSON.parse(existing.data).ivTherapy)throw new HttpError(403,"Signed IV administration records cannot be deleted individually.");
    if(d.coll==="patientCharges"&&JSON.parse(existing.data).source==="Membership management")throw new HttpError(403,"Membership charge history cannot be deleted.");
    if(policy && !canWriteClinicalCollection(policy,d.coll)) throw new HttpError(403,"Clinical records are view-only for this account.");
    if(policy && d.coll==="audit")throw new HttpError(403,"Audit history cannot be deleted.");
    assertAllowed(me, d.coll, { clinic: existing.clinic, patient: existing.patient }, existing, true);
    if (d.coll === "providerCredentials" && me.kind !== "admin") throw new HttpError(403, "Provider credentials can't be deleted by this account.");
    if(d.coll==="templates"){
      if(JSON.parse(existing.data).kind==="structured-note")throw new HttpError(403,"Retire clinic template copies instead of deleting them.");
      if(me.kind!=="admin"&&!(me.kind==="staff"&&(me.role==="Subadministrator"||(access?.grants||[]).includes("templates"))))throw new HttpError(403,"Template changes require full template access.");
    }
    if (access) guardViewOnly(access, me, d.coll, null, JSON.parse(existing.data));
    if(inventoryProtected(d.coll)) await guardInventory(me,d.coll,null,JSON.parse(existing.data),true);
    if (d.coll === "staff") {
      for (const a of await store.query("clinicAccess", [["recordId", d.id]])) if (a.status === "Active") writes.push({ coll: "clinicAccess", id: a._id, fields: { ...Object.fromEntries(Object.entries(a).filter(([k]) => k !== "_id")), status: "Revoked", revokedAt: now, revokedBy: by } });
      licenseEvents.push(...licenseChanges(JSON.parse(existing.data), null, d.id, by, now));
      // Remove the sign-in profile too, so the deleted person sees a clear "no account" message.
      for (const u of await store.query("users", [["recordId", d.id]])) if (u.kind === "staff") writes.push({ coll: "users", id: u._id, delete: true });
    }
    writes.push({ coll: "records", id: docId(d.coll, d.id), delete: true });
  }
  if(sharedGuards&&writes.length>400)throw new HttpError(413,"Save linked encounter changes in smaller batches.");
  if (writes.length) {try{await store.commit(writes)}catch(e){if(sharedGuards)throw new HttpError(409,"The linked encounter editing session changed. Reopen it before saving.");throw e}}
  if (licenseEvents.length) await recordLicenseEvents(licenseEvents, async cid => {
    const pending = upserts.find(u => u.coll === "clinics" && String(u.item?.id) === cid)?.item?.name;
    if (pending) return pending;
    const c = await store.get("records", docId("clinics", cid)); try { return JSON.parse(c.data).name; } catch { return "clinic " + cid; }
  });
  return writes.length;
}

// Only the organization administrator may change clinic-wide access. Use the
// freshly stored record rather than replacing it with a client-supplied copy.
export async function setClinicStatus(me, body) {
  if (me.kind !== "admin") throw new HttpError(403, "Only the organization administrator can suspend or restore a clinic.");
  const id = String(body?.clinic || ""), status = body?.status, expected = body?.expected;
  const category = String(body?.category || "").trim(), reason = String(body?.reason || "").trim();
  const categories = ["Compliance concern","Non-payment","Security incident","Contract / administration","Other authorized reason"];
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id) || !["Active","Suspended"].includes(status) || !["Active","Suspended"].includes(expected) || status === expected || !categories.includes(category) || !reason || reason.length > 1000 || body?.confirmed !== true) throw new HttpError(400, "Choose a clinic, enter a reason (up to 1000 characters), and confirm the access change.");
  const stored = await readRecord("clinics", id);
  if (!stored || stored.item.id !== id || stored.clinic !== id) throw new HttpError(404, "Clinic not found.");
  const clinic = stored.item, access = normalizedClinicAccess(clinic);
  if (access.status !== expected) throw new HttpError(409, "Clinic status has changed. Refresh the Administrator Console before trying again.");
  const at = new Date().toISOString(), kind = status === "Suspended" ? "Clinic suspended" : "Clinic restored";
  const by = "Organization administrator" + (me.email ? " (" + me.email + ")" : "");
  const event = { at, by, kind, reason: category + " — " + reason };
  clinic.access = { ...(clinic.access || {}), status, history: [event, ...access.history] };
  const audit = { id: "clinic-access-" + crypto.randomUUID(), clinic: id, time: at, role: "Administrator", msg: kind + " · " + id + " · " + event.reason };
  const record = (coll,item) => ({coll:"records",id:docId(coll,item.id),fields:{coll,rid:item.id,clinic:id,patient:"",data:JSON.stringify(item),updatedAt:at,updatedBy:me.uid}});
  const update = record("clinics",clinic);
  if (Buffer.byteLength(update.fields.data) > MAX_ITEM_BYTES) throw new HttpError(413,"Clinic record is too large to save.");
  await store.commit([update,record("audit",audit)]);
  return {clinic,audit};
}

// Organization administrator only: permanently delete a whole patient chart (duplicate, test or mistaken
// registrations). A chart with dispensing records is refused unless the administrator confirms it is a test patient.
export async function deletePatient(me, body) {
  try { return await removePatient(me, body); } catch (e) { throw e.status ? new HttpError(e.status, e.message) : e; }
}

// The signed-in administrator or staff member's own default clinic for sign-in.
// A person's own display choice. It is saved on their login, so it follows them to any computer and never changes the clinic's theme.
export async function setHighContrast(me, body) {
  if (!["admin", "staff"].includes(me?.kind)) throw new HttpError(403, "Staff sign-in is required.");
  if (typeof body?.on !== "boolean") throw new HttpError(400, "Choose on or off.");
  const u = await store.get("users", me.uid);
  if (!u) throw new HttpError(404, "Your login wasn't found.");
  const { _id, highContrast, ...fields } = u;
  if ((highContrast === "on") !== body.on) await store.commit([{ coll: "users", id: me.uid, fields: body.on ? { ...fields, highContrast: "on" } : fields }]);
  return { highContrast: body.on };
}

export async function setDefaultClinic(me, body) {
  if (!["admin", "staff"].includes(me.kind)) throw new HttpError(403, "Only practice staff can set a default clinic.");
  const clinic = String(body?.clinic || "");
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(clinic)) throw new HttpError(400, "Choose an active clinic.");
  const membership = me.kind === "staff" ? me.clinics?.find(x => x.clinic === clinic) : null;
  if (me.kind === "staff" && !membership) throw new HttpError(403, "You don't have access to that clinic.");
  const c = await readRecord("clinics", clinic);
  if (!c || c.clinic !== clinic || c.item.id !== clinic || c.item.access?.status === "Suspended") throw new HttpError(400, "Choose an active clinic.");
  if (membership) {
    const staff = await readRecord("staff", membership.recordId);
    if (!staff || staff.clinic !== clinic || staff.item.clinic !== clinic || staff.item.access?.status === "Suspended") throw new HttpError(403, "You don't have active access to that clinic.");
  }
  const u = await store.get("users", me.uid);
  if (!u) throw new HttpError(404, "Account not found.");
  await store.commit([{ coll: "users", id: me.uid, fields: { ...Object.fromEntries(Object.entries(u).filter(([k]) => k !== "_id")), defaultClinic: clinic } }]);
  return { defaultClinic: clinic };
}

export async function saveRecords(me, body, reminderOptions={}) {
  if(body?.settings&&me.kind!=="admin")throw new HttpError(403,"Only the organization administrator can change organization settings.");
  const upserts = Array.isArray(body?.upserts) ? body.upserts : [];
  const deletes = Array.isArray(body?.deletes) ? body.deletes : [];
  if(upserts.some(u=>inventoryProtected(u.coll))&&upserts.length+deletes.length>400)throw new HttpError(413,"Save inventory transactions in smaller batches.");
  if (upserts.length + deletes.length > 2000) throw new HttpError(413, "Too many changes at once.");
  // Compare with the saved appointment, not a browser-supplied "new" flag.
  // A refresh or an unrelated note edit must not resend the join link.
  const bookingIds=[];
  if(typeof reminderOptions.videoAvailable==="function"&&String((reminderOptions.env||process.env).EDGE_TELEHEALTH_REMINDER_CLINICS||"").trim()){
    for(const u of upserts){
      if(u.coll!=="appointments"||u.item?.mode!=="Telehealth"||u.item?.status!=="Scheduled")continue;
      const id=itemId(u.item),old=await readRecord("appointments",id),prev=old?.item;
      if(!prev||["clinic","patient","date","time","mode","status"].some(k=>prev[k]!==u.item[k]))bookingIds.push(id);
    }
  }
  const sentTimes=new Map(upserts.filter(u=>u.coll==="appointments"&&u.item).map(u=>[u.item,JSON.stringify(u.item.visitTimes||null)]));
  const preventiveUpdates=upserts.filter(u=>u.coll==="clinics"&&u.item?._preventiveCareSettingsEdit===true||u.coll==="patients"&&typeof u.item?._preventiveCareReview==="string").map(u=>({coll:u.coll,id:itemId(u.item)}));
  const count = await writeItems(upserts, deletes, me.uid, me);
  const preventiveRecords=[];
  for(const u of preventiveUpdates){const stored=await readRecord(u.coll,u.id);if(stored)preventiveRecords.push({coll:u.coll,item:await safeStaffResponse(me,u.coll,stored.item)});}

  if (body?.settings && typeof body.settings === "object") {
    if (me.kind !== "admin") throw new HttpError(403, "Only the organization administrator can change organization settings.");
    await store.commit([{ coll: "org", id: "settings", fields: { data: JSON.stringify(body.settings), updatedAt: new Date().toISOString() } }]);
  }
  // Return server-stamped stock records so the browser must not present a
  // client-supplied name/time as an authenticated clinician signature.
  const inventoryRecords=[];
  for(const u of upserts.filter(u=>u.coll==="dispenses"||u.coll==="rxOrders"&&u.item?.fulfillment==="stock"&&u.item?.dispenseId)){
    const stored=await readRecord(u.coll,itemId(u.item));
    if(stored)inventoryRecords.push({coll:u.coll,item:stored.item});
  }
  const procedureRecords=me.kind==="patient"?[]:upserts.filter(u=>u.coll==="nurseNotes"&&u.item.ivTherapy||u.coll==="signRequests"&&u.item.aestheticConsent).map(u=>({coll:u.coll,item:u.item}));
  const screeningRecords=[],pharmacyRecords=[];
  for(const u of upserts.filter(u=>u.coll==="patients")){
    const stored=await readRecord("patients",itemId(u.item));
    if(stored && (me.kind==="patient"||(stored.item.screenings||[]).some(r=>r.source==="Patient questionnaire link"||r.kind===AEI.KIND)))screeningRecords.push({coll:"patients",item:await safeStaffResponse(me,"patients",stored.item)});
    if(stored&&Object.hasOwn(stored.item,"preferredPharmacy"))pharmacyRecords.push({coll:"patients",item:await safeStaffResponse(me,"patients",stored.item)});
  }
  for(const u of upserts.filter(u=>u.coll==="clinics")){const stored=await readRecord("clinics",itemId(u.item));if(stored&&Object.hasOwn(stored.item,"pharmacyFavorites"))pharmacyRecords.push({coll:"clinics",item:stored.item});}
  if(bookingIds.length)await sendSameDayBookingReminders(bookingIds,reminderOptions);
  const portalAppointments=me.kind==="patient"?await Promise.all(upserts.filter(u=>u.coll==="appointments").map(async u=>({coll:"appointments",item:(await readRecord("appointments",itemId(u.item)))?.item}))):[];
  // Times stamped by the server, so the open browser has them too.
  const visitRecords=me.kind==="patient"?[]:upserts.filter(u=>sentTimes.has(u.item)&&sentTimes.get(u.item)!==JSON.stringify(u.item.visitTimes||null)).map(u=>({coll:"appointments",item:u.item}));
  return { saved: count, inventoryRecords, screeningRecords, pharmacyRecords, visitRecords, procedureRecords, preventiveRecords, ...(me.kind==="patient"?{portalAppointments}:{}) };
}

// Send (or resend) an activation email for a staff member or patient record.
export async function invite(me, body) {
  const kind = body?.kind === "patient" ? "patient" : body?.kind === "staff" ? "staff" : "";
  const email = normEmail(body?.email);
  if (!kind || !emailOk(email) || typeof body?.recordId !== "string") throw new HttpError(400, "A valid email is required.");
  const rec = await readRecord(kind === "staff" ? "staff" : "patients", body.recordId);
  if (!rec) throw new HttpError(404, "Save the record first, then send the invitation.");
  const canInvite = me.kind === "admin" || (me.kind === "staff" && INVITER_ROLES.has(me.role) && rec.clinic === me.clinic);
  if (!canInvite) throw new HttpError(403, "Only administrators can send account invitations.");
  if (kind === "staff" && ["Administrator", "Patient"].includes(rec.item.role)) throw new HttpError(400, "This role can't be invited as staff.");
  if (OWNER_EMAIL && email === OWNER_EMAIL) throw new HttpError(400, "This email belongs to the organization administrator.");
  const role = kind === "staff" ? rec.item.role : "Patient";
  await store.commit([{ coll: "invites", id: email, fields: { kind, role, clinic: rec.clinic, recordId: body.recordId, invitedBy: me.uid, at: new Date().toISOString() } }]);
  // If this person already signed in before, point their profile at the new assignment.
  for (const u of await store.query("users", [["email", email]])) {
    await store.commit([{ coll: "users", id: u._id, fields: { ...Object.fromEntries(Object.entries(u).filter(([k]) => k !== "_id")), kind, role, clinic: rec.clinic, recordId: body.recordId } }]);
  }
  await ensureAccount(email);
  // Account setup links stay valid for 12 hours (Identity Platform's own codes last
  // about an hour), so the email carries our own token; opening it trades the token
  // for a fresh setup code. Only a hash of the token is stored.
  const setupToken = crypto.randomBytes(32).toString("base64url");
  await store.commit([{ coll: "setupLinks", id: sha256(setupToken), fields: { email, kind, exp: String(Date.now() + SETUP_LINK_MS), at: new Date().toISOString() } }]);
  await sendActivationEmail(email, kind, { setupToken, clinic: kind === "patient" ? await clinicName(rec.clinic) : "" });
  return { sent: true, email };
}

const SETUP_LINK_MS = 12 * 60 * 60 * 1000;
const sha256 = s => crypto.createHash("sha256").update(String(s)).digest("hex");
const setupTries = new Map();
// Opening a setup link: if the token is known, unexpired and the person hasn't signed in
// yet, return a fresh one-time code for the password page. Same answer for every failure.
export async function exchangeSetupLink(body, ip = "") {
  const now = Date.now(), t = setupTries.get(ip) || [];
  const recent = t.filter(x => now - x < 600_000);
  if (recent.length >= 20) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  recent.push(now); setupTries.set(ip, recent);
  if (setupTries.size > 5000) for (const [k, v] of setupTries) if (!v.some(x => now - x < 600_000)) setupTries.delete(k);
  const token = String(body?.token || "");
  const gone = new HttpError(410, "This setup link has expired or was already used.");
  if (token.length < 20 || token.length > 200) throw gone;
  const link = await store.get("setupLinks", sha256(token));
  if (!link || Number(link.exp) < now) throw gone;
  if ((await store.query("users", [["email", link.email]])).length) throw gone;
  return { oobCode: await freshSetupCode(link.email), email: link.email };
}

// Owner activation: only ever emails OWNER_EMAIL, at most every 10 minutes.
let lastOwnerEmail = 0;
export async function activateOwner() {
  if (!OWNER_EMAIL) throw new HttpError(404, "Not configured.");
  if (Date.now() - lastOwnerEmail < 600_000) return { sent: true };
  lastOwnerEmail = Date.now();
  await ensureAccount(OWNER_EMAIL);
  await sendActivationEmail(OWNER_EMAIL);
  return { sent: true };
}

// Forgot password. Always answers the same way so it never reveals whether an
// email has an account. At most one email per address every 2 minutes.
const resetTimes = new Map();
// Patients see the clinic's short message name when it has one; otherwise its full name.
async function clinicName(id) { const c = id ? (await readRecord("clinics", id))?.item : null; return c?.messageName || c?.name || ""; }
export async function passwordReset(body) {
  const email = String(body?.email || "").trim().toLowerCase();
  const kind = ["staff", "patient", "admin"].includes(body?.mode) ? body.mode : "staff";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) throw new HttpError(400, "Enter a valid email address.");
  const now = Date.now();
  if (now - (resetTimes.get(email) || 0) < 120_000) return { ok: true };
  resetTimes.set(email, now);
  if (resetTimes.size > 5000) for (const [k, t] of resetTimes) if (now - t > 120_000) resetTimes.delete(k);
  const known = email === OWNER_EMAIL || (await store.query("users", [["email", email]])).length || await findInvite(email);
  if (!known) return { ok: true };
  // A patient's reset email names their clinic. Staff may work at several clinics, so theirs stays general.
  const profile = kind === "patient" ? (await store.query("users", [["email", email]])).find(u => u.kind === "patient") : null;
  try {
    // Someone who agreed to texted reset codes gets a link that opens the new password page only after the code.
    let resetToken = "";
    const uid = kind === "patient" ? "" : await resetTextUser(email);
    if (uid) { resetToken = crypto.randomBytes(32).toString("base64url"); await store.commit([{ coll: "resetLinks", id: sha256(resetToken), fields: { email, uid, exp: String(now + RESET_LINK_MS), at: new Date(now).toISOString() } }]); }
    await sendResetEmail(email, kind, { clinic: profile?.clinic ? await clinicName(profile.clinic) : "", resetToken });
  }
  catch (e) { if (!/EMAIL_NOT_FOUND|USER_NOT_FOUND/.test(e.code || e.message)) console.error("reset email failed", e.message); }
  return { ok: true };
}

// The emailed reset link of someone who uses texted codes: show where a code can go, text it, then trade a
// correct code for a fresh one-time password link. Every dead link gets the same answer.
const RESET_LINK_MS = 60 * 60 * 1000;
export async function resetLink(body, ip) {
  publicLimit(ip || "unknown");
  const token = String(body?.token || ""), gone = new HttpError(410, "This reset link has expired or was already used.");
  if (token.length < 20 || token.length > 200) throw gone;
  const id = sha256(token), link = await store.get("resetLinks", id);
  if (!link || Number(link.exp) < Date.now()) throw gone;
  if (body?.action === "send") return resetTextSend(link.uid);
  if (body?.action !== "verify") return { phone: await resetTextPhone(link.uid) };
  await resetTextVerify(link.uid, body?.code);
  await store.commit([{ coll: "resetLinks", id, delete: true }]);
  return { oobCode: await freshSetupCode(link.email) };
}

// Usage & billing (organization administrator only).
export async function billingUsage(me, month) {
  if (me.kind !== "admin") throw new HttpError(403, "Only the organization administrator can view billing.");
  return usageReport(month);
}
export async function billingSettingsSave(me, body) {
  if (me.kind !== "admin") throw new HttpError(403, "Only the organization administrator can change billing.");
  try { return await saveBillingSettings(body); } catch (e) { throw new HttpError(e.status || 500, e.message); }
}

// ---- Electronic signatures ----
const SIGNER_TYPES = ["Patient", "Parent or legal guardian", "Legal representative"];
const SITE = process.env.SITE_URL || "https://edgeclinical-ehr-preview-300556537572.us-central1.run.app";
const cleanText = (v, n) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

// Sign a pending form request. Called by the patient in the portal, or by
// clinic staff when the patient signs in person on a clinic device. The server
// stamps the time, IP address and a SHA-256 fingerprint, and files the signed
// copy as a record that can't be changed or deleted afterwards.
export async function signForm(me, body, meta = {}) {
  const req = await readRecord("signRequests", String(body?.requestId || ""));
  if (!req) throw new HttpError(404, "This form request was not found.");
  const r = req.item;
  if (me.kind === "patient" ? !(me.recordId === r.patient && me.clinic === req.clinic) : me.kind === "staff" ? me.clinic !== req.clinic : false)
    throw new HttpError(403, "You can't sign this form.");
  const via = me.kind === "patient" ? "Patient portal"
    : (body?.via === "kiosk" ? "Clinic check-in kiosk" : "In person on a clinic device") + " (staff account " + (me.email || me.role || "staff") + ")";
  return finishSigning(req, body, via, me.uid, meta);
}

// Fill-in fields inside a text form: [[check:key|label]], [[text:key|label]], [[tel:key|label]]; "*" after the type makes it required.
const FILL_RE = /\[\[(check|text|tel)(\*?):([a-z0-9_]{1,40})\|([^\]\n]{1,600})\]\]/g;
export function formFillFields(text) { return [...String(text || "").matchAll(FILL_RE)].map(m => ({ type: m[1], required: m[2] === "*", key: m[3], label: m[4] })); }
function readFillResponses(r, body) {
  const fields = r.kind === "text" ? formFillFields(r.body) : [];
  if (!fields.length) return null;
  const given = body?.responses && typeof body.responses === "object" && !Array.isArray(body.responses) ? body.responses : {}, out = {};
  for (const f of fields) {
    if (f.type === "check") out[f.key] = given[f.key] === true;
    else out[f.key] = cleanText(given[f.key], 200);
    if (f.required && !out[f.key]) throw new HttpError(400, "Complete: " + f.label.slice(0, 80));
  }
  if (out.sms_opt_in === true && "sms_mobile" in out && !e164(out.sms_mobile)) throw new HttpError(400, "Enter a valid mobile number to receive text messages, or leave the text-message box unchecked.");
  return out;
}
// Shared by portal, in-office/kiosk and secure-link signing.
async function finishSigning(req, body, signedVia, actor, meta) {
  let consentVersion;
  if(req.item.aestheticConsent||consentId(req.item.formId)){
    const v=await store.getVersioned("records",docId("signRequests",req.item.id));
    if(!v||v.row.data!==req.data)throw new HttpError(409,"The signing request changed. Reopen the form.");
    consentVersion=v.version;
    if(!req.item.aestheticConsent||!req.item.aestheticContext?.confirmed||!req.item.preparedById)throw new HttpError(400,"A clinician must prepare this consent before it can be signed.");
  }
  const r = req.item;
  if (r.status !== "Pending") throw new HttpError(409, r.status === "Signed" ? "This form has already been signed." : "This form request is no longer active.");
  const signerName = cleanText(body?.signerName, 120), signerType = SIGNER_TYPES.includes(body?.signerType) ? body.signerType : "";
  const relationship = cleanText(body?.relationship, 80), signature = String(body?.signature || "");
  if (body?.agree !== true) throw new HttpError(400, "Agree to sign electronically to continue.");
  if (!signerName || signerName.length < 2) throw new HttpError(400, "Type your full name.");
  if (!signerType) throw new HttpError(400, "Choose who is signing.");
  if (signerType !== "Patient" && !relationship) throw new HttpError(400, "Enter your relationship to the patient.");
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(signature) || signature.length > 250000 || signature.length < 200) throw new HttpError(400, "Draw your signature.");
  const pat = await readRecord("patients", r.patient);
  if (!pat) throw new HttpError(404, "Patient record not found.");
  const responses = readFillResponses(r, body);
  const signedAt = new Date().toISOString();
  const content = { title: r.title, version: r.version || "", body: r.kind === "text" ? r.body : undefined, file: r.kind === "file" ? r.file?.data : undefined,
    patient: r.patient, patientName: pat.item.name, signerName, signerType, relationship, signature, signedAt, ...(responses ? { responses } : {}) };
  const hash = crypto.createHash("sha256").update(JSON.stringify(content)).digest("hex");
  const signed = { id: "sf-" + crypto.randomUUID().slice(0, 13), clinic: req.clinic, patient: r.patient, requestId: r.id, formId: r.formId || "",
    title: r.title, category: r.category || "", version: r.version || "", kind: r.kind, body: r.kind === "text" ? r.body : undefined, file: r.kind === "file" ? r.file : undefined,
    patientName: pat.item.name || "", patientDob: pat.item.dob || "", signerName, signerType, relationship, signature, signedAt, signedVia,
    ip: cleanText(meta.ip, 64), userAgent: cleanText(meta.userAgent, 300), hash, ...(responses ? { responses } : {}) };
  const done = { ...r, status: "Signed", signedAt, signedFormId: signed.id, hash };
  const sData = JSON.stringify(signed), rData = JSON.stringify(done);
  if (Buffer.byteLength(sData) > MAX_ITEM_BYTES) throw new HttpError(413, "This form is too large to sign electronically.");
  const rec = (coll, item, data) => ({ coll: "records", id: docId(coll, item.id), fields: { coll, rid: item.id, clinic: req.clinic, patient: r.patient, data, updatedAt: signedAt, updatedBy: actor } });
  const writes = [{...rec("signedForms", signed, sData),...(consentVersion!==undefined?{createOnly:true}:{})}, {...rec("signRequests", done, rData),...(consentVersion!==undefined?{ifVersion:consentVersion}:{})}];
  // Text-message permission given on the signed form is recorded on the patient (never removed here).
  const mobile = responses?.sms_opt_in === true ? e164(responses.sms_mobile) : "";
  if (mobile) {
    const p = pat.item, onFile = e164(p.phone);
    if (!onFile || onFile === mobile) {
      const upd = { ...p, phone: p.phone || responses.sms_mobile, smsConsent: "Yes", smsOptOut: false, smsConsentAt: signedAt, smsConsentSource: "Signed form: " + r.title + (r.version ? " v" + r.version : ""), ...(/\[\[check:sms_opt_in\|[^\]]*from EdgeClinical EHR/.test(r.body || "") ? { smsConsentFrom: COMPANY_BRAND } : {}) };
      writes.push(rec("patients", upd, JSON.stringify(upd)));
    } else {
      const upd = { ...p, smsConsentPending: { mobile: responses.sms_mobile, at: signedAt, source: "Signed form: " + r.title } };
      writes.push(rec("patients", upd, JSON.stringify(upd)));
    }
  }
  try{await store.commit(writes);}catch(e){if(consentVersion!==undefined)throw new HttpError(409,"The consent request changed or was already signed. Reopen the form.");throw e;}
  return { request: done, signed };
}

// ---- Secure signing links (no login) ----
// A random token is emailed or texted to the patient. Only its SHA-256 is stored.
// The patient must enter their date of birth before any form is shown; five
// wrong attempts lock the link. Links expire after 7 days.
const LINK_DAYS = 7, LINK_MAX_TRIES = 5;
const tokenId = t => crypto.createHash("sha256").update(String(t)).digest("hex");
const pendingFor = async (patient, clinic) => (await store.query("records", [["coll", "signRequests"], ["patient", patient]]))
  .map(d => { try { return { ...d, item: JSON.parse(d.data) }; } catch { return null; } })
  .filter(d => d && d.clinic === clinic && d.item.status === "Pending");
const publicHits = new Map();
function publicLimit(ip, consume = true) {
  const now = Date.now(), t = (publicHits.get(ip) || []).filter(x => now - x < 3600_000);
  if (t.length >= 60) throw new HttpError(429, "Too many attempts. Try again later.");
  if(!consume)return;
  t.push(now); publicHits.set(ip, t);
  if (publicHits.size > 5000) for (const [k, v] of publicHits) if (!v.some(x => now - x < 3600_000)) publicHits.delete(k);
}

export async function createSignLink(me, body) {
  if (me.kind === "patient") throw new HttpError(403, "Not allowed.");
  const pat = await readRecord("patients", String(body?.patient || ""));
  if (!pat || (me.kind === "staff" && pat.clinic !== me.clinic)) throw new HttpError(404, "Patient not found.");
  const signClinic = await readRecord("clinics", pat.clinic);
  if (!signClinic || signClinic.item.access?.status === "Suspended") throw new HttpError(403, "This clinic is suspended.");
  if (!(await pendingFor(pat.item.id, pat.clinic)).length && !(body?.followup && await followupDue(pat, true))) throw new HttpError(400, "There are no forms waiting for this patient\u2019s signature.");
  if (!pat.item.dob) throw new HttpError(400, "Add the patient\u2019s date of birth first. It\u2019s used to verify them before signing.");
  const token = crypto.randomBytes(24).toString("base64url");
  const now = new Date(), expiresAt = new Date(now.getTime() + LINK_DAYS * 864e5).toISOString();
  await store.commit([{ coll: "signLinks", id: tokenId(token), fields: { patient: pat.item.id, clinic: pat.clinic, createdBy: me.email || me.uid, createdAt: now.toISOString(), expiresAt, attempts: "0" } }]);
  const url = SITE + "/sign/" + token;
  let emailed = false;
  if (body?.email) {
    const email = normEmail(pat.item.email);
    if (!emailOk(email)) throw new HttpError(400, "This patient has no email address on file. Copy the link and text it instead.");
    const clinic = await readRecord("clinics", pat.clinic), cname = clinic?.item?.messageName || clinic?.item?.name || "Your clinic";
    const escH = x => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    await sendMail({ to: email, fromName: cname, subject: "Forms to review and sign — " + cname,
      text: cname + " has sent you forms to review and sign. No account or password is needed.\n\nOpen this secure link and enter your date of birth to begin:\n" + url + "\n\nThe link expires in " + LINK_DAYS + " days. If you weren\u2019t expecting this, contact your clinic.",
      html: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1d2b28"><p>' + escH(cname) + ' has sent you forms to review and sign. No account or password is needed.</p><p><a href="' + url + '" style="background:#14604f;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;display:inline-block">Review and sign</a></p><p style="font-size:13px;color:#5b6f6a">You\u2019ll be asked for your date of birth to confirm it\u2019s you. The link expires in ' + LINK_DAYS + ' days. If you weren\u2019t expecting this, contact your clinic.</p></div>' });
    emailed = true;
  }
  let texted = false, textError = "";
  if (body?.sms) {
    try { await textPatient(pat, "link", (clinicName => clinicName + ": " + (body?.followup ? "Please complete your follow-up questionnaire before your visit." : "You have forms to review and sign.") + " Open this secure link and enter your date of birth: " + url + " Reply STOP to opt out."), {}); texted = true; }
    catch (e) { textError = e.message; }
  }
  return { url, emailed, texted, textError, expiresAt };
}

async function checkLink(token, dob, ip) {
  publicLimit(ip || "unknown");
  if (typeof token !== "string" || token.length < 20 || token.length > 100) throw new HttpError(404, "This signing link isn\u2019t valid.");
  const id = tokenId(token), link = await store.get("signLinks", id);
  if (!link || link.expiresAt < new Date().toISOString()) throw new HttpError(404, "This signing link has expired or isn\u2019t valid. Contact your clinic for a new one.");
  if (Number(link.attempts || 0) >= LINK_MAX_TRIES) throw new HttpError(423, "This link is locked after too many attempts. Contact your clinic for a new one.");
  const pat = await readRecord("patients", link.patient);
  if (!pat || pat.clinic !== link.clinic) throw new HttpError(404, "This signing link isn\u2019t valid.");
  const clinic = await readRecord("clinics", link.clinic);
  if (!clinic || clinic.item.access?.status === "Suspended") throw new HttpError(403, "This clinic is unavailable. Contact your clinic for assistance.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dob || "")) || dob !== pat.item.dob) {
    const fields = Object.fromEntries(Object.entries(link).filter(([k]) => k !== "_id"));
    await store.commit([{ coll: "signLinks", id, fields: { ...fields, attempts: String(Number(link.attempts || 0) + 1) } }]);
    const left = LINK_MAX_TRIES - Number(link.attempts || 0) - 1;
    throw new HttpError(403, left > 0 ? "That date of birth doesn\u2019t match our records. " + left + " attempt" + (left === 1 ? "" : "s") + " left." : "This link is now locked. Contact your clinic for a new one.");
  }
  return { link, pat };
}

// ---- Photo ID for telehealth patients ----
const todayUtc = () => new Date().toISOString().slice(0, 10);
const idDocs = p => (p.docs || []).filter(d => d.category === "Identification");
const hasIdDoc = p => idDocs(p).length > 0;
// A current ID: any Identification document without an expiration date on record, or one that hasn't expired.
const hasValidId = p => idDocs(p).some(d => !d.expires || d.expires >= todayUtc());
const latestIdExpiry = p => idDocs(p).map(d => d.expires).filter(Boolean).sort().at(-1) || "";
async function upcomingAppts(pid, clinic) {
  const today = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  return (await store.query("records", [["coll", "appointments"], ["patient", pid]])).map(d => JSON.parse(d.data))
    .filter(a => a.clinic === clinic && a.date >= today && !["Cancelled", "No show"].includes(a.status));
}
// Someone whose chart came from an online link and who hasn't been seen yet.
async function newFromLink(p, clinic) {
  if (!/^Online (registration|booking) link$/.test(p.registeredVia || "")) return false;
  const today = todayUtc();
  return !(await store.query("records", [["coll", "appointments"], ["patient", p.id]])).map(d => JSON.parse(d.data)).some(a => a.clinic === clinic && (["Checked in", "In room", "Completed"].includes(a.status) || a.date < today && !["Cancelled", "No show"].includes(a.status)));
}
// Ask for an ID photo when a telehealth patient has none, or when every ID on file has expired. Each clinic can turn this
// off, or ask every new patient (startPolicy's photoId).
async function photoIdNeed(p, clinic) {
  if (hasValidId(p)) return null;
  const rule = startPolicy((await readRecord("clinics", clinic))?.item).photoId;
  if (rule === "off") return null;
  const appts = await upcomingAppts(p.id, clinic);
  if (hasIdDoc(p)) return appts.length ? { reason: "expired", expired: latestIdExpiry(p) } : null;
  if (appts.some(a => a.mode === "Telehealth")) return { reason: "telehealth" };
  return ["ask", "required"].includes(rule) && await newFromLink(p, clinic) ? { reason: "new" } : null;
}
// Saves a patient-taken ID photo to Documents › Identification. The image is checked here, never trusted from the browser.
function photoIdDoc(image, via, expires, at) {
  if (!BC.validDate(expires)) throw new HttpError(400, "Enter the expiration date shown on your ID.");
  if (expires < todayUtc()) throw new HttpError(400, "This ID has expired. Please use a current, unexpired photo ID.");
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(image || ""));
  if (!m || m[2].length > 600000) throw new HttpError(400, "That photo couldn\u2019t be used. Take it again and keep it under about 400 KB.");
  const bytes = Buffer.from(m[2], "base64"), jpeg = bytes[0] === 0xff && bytes[1] === 0xd8, png = bytes.subarray(0, 4).toString("hex") === "89504e47";
  if (!(m[1] === "jpeg" ? jpeg : png)) throw new HttpError(400, "That file isn\u2019t a photo.");
  return { id: crypto.randomUUID(), name: "Photo ID (patient upload " + at.slice(0, 10) + ")." + (m[1] === "png" ? "png" : "jpg"), size: bytes.length, date: at.slice(0, 10), category: "Identification", data: image, uploadedBy: "patient", uploadedVia: via, uploadedAt: at, expires, expiresSource: "Patient confirmed" };
}
async function savePhotoId(link, image, via, expires) {
  const at = new Date().toISOString(), doc = photoIdDoc(image, via, expires, at);
  const fresh = await readRecord("patients", link.patient);
  if (!fresh || fresh.clinic !== link.clinic) throw new HttpError(404, "Patient not found.");
  const p = fresh.item;
  p.docs = Array.isArray(p.docs) ? p.docs : [];
  const mine = p.docs.filter(d => d.uploadedBy === "patient" && d.category === "Identification");
  if (mine.length >= 3) throw new HttpError(429, "We already have your ID photos. Contact the clinic if one needs replacing.");
  if (mine.some(d => Date.now() - Date.parse(d.uploadedAt || 0) < 20_000)) throw new HttpError(429, "Your ID photo was just received.");
  p.docs.push(doc);
  await store.commit([{ coll: "records", id: docId("patients", p.id), fields: { coll: "patients", rid: p.id, clinic: fresh.clinic, patient: p.id, data: JSON.stringify(p), updatedAt: at, updatedBy: "patient-photo-id" } }]);
  return { saved: true };
}
// Telehealth: insured patients can photograph their insurance card from the visit link.
export function insuredPatient(p) {
  const pr = p?.registration?.primary || {};
  if (pr.coverage === "Self pay" || p?.ins === "Self pay") return false;
  if (pr.coverage === "Insurance" || String(pr.payer || "").trim()) return true;
  return !!String(p?.ins || "").trim() && !["Not documented", "None"].includes(p.ins);
}
export function insuranceCardInfo(p) {
  if (!insuredPatient(p)) return null;
  const cards = (p.docs || []).filter(d => d.category === "Insurance Card");
  return { ask: true, onFile: cards.length > 0 };
}
// Patient-entered weight, blood pressure and pulse before a telehealth visit.
function visitVitalsToday(p, appointment) { return (Array.isArray(p.vitalsLog) ? p.vitalsLog : []).filter(v => v.appointment === appointment && v.enteredVia === "Telehealth visit link"); }
export function visitVitalsInfo(p, appointment) { const mine = visitVitalsToday(p, appointment); const last = mine[mine.length - 1]; return { ask: true, received: last ? { date: last.date, time: last.time, values: last.values } : null }; }
export async function vitalsViaVisit(link, appointment, body) {
  const num = (k, lo, hi, label) => { const raw = body?.[k]; if (raw == null || String(raw).trim() === "") return null; const x = Number(raw); if (!Number.isFinite(x) || x < lo || x > hi) throw new HttpError(400, "Check your " + label + ". It should be between " + lo + " and " + hi + "."); return Math.round(x * 10) / 10; };
  const values = {}, w = num("weight", 50, 900, "weight (pounds)"), sbp = num("sbp", 60, 260, "top blood pressure number"), dbp = num("dbp", 30, 160, "bottom blood pressure number"), pulse = num("pulse", 30, 220, "pulse");
  if ((sbp == null) !== (dbp == null)) throw new HttpError(400, "Enter both blood pressure numbers, or leave both blank.");
  if (sbp != null && dbp >= sbp) throw new HttpError(400, "The top blood pressure number should be higher than the bottom number.");
  if (w != null) values.weight = w; if (sbp != null) { values.sbp = Math.round(sbp); values.dbp = Math.round(dbp); } if (pulse != null) values.pulse = Math.round(pulse);
  if (!Object.keys(values).length) throw new HttpError(400, "Enter at least one reading, or choose \u201cI don\u2019t have these\u201d.");
  const when = ["now", "today", "yesterday", "older"].includes(body?.when) ? body.when : "today";
  const [fresh, clinic] = await Promise.all([readRecord("patients", link.patient), readRecord("clinics", link.clinic)]);
  if (!fresh || fresh.clinic !== link.clinic) throw new HttpError(404, "Patient not found.");
  const p = fresh.item, at = new Date(), now = BC.clinicNow(clinicTz(clinic?.item || {}), at);
  if (visitVitalsToday(p, appointment).filter(v => Date.now() - Date.parse(v.recordedAt || 0) < 864e5).length >= 5) throw new HttpError(429, "We already received your readings for this visit.");
  const prevH = [...await shownVitals(p)].reverse().find(v => Number(v?.values?.height) > 0)?.values?.height;
  if (values.weight && prevH) values.bmi = Math.round(703 * values.weight / (prevH * prevH) * 10) / 10;
  const hh = String(Math.floor(now.minutes / 60)).padStart(2, "0"), mm = String(now.minutes % 60).padStart(2, "0");
  const ctx = { now: "measured just before the visit", today: "measured earlier today", yesterday: "measured yesterday", older: "measured more than a day ago" }[when];
  p.vitalsLog = Array.isArray(p.vitalsLog) ? p.vitalsLog : [];
  p.vitalsLog.push({ id: crypto.randomUUID().replace(/-/g, "").slice(0, 12), date: now.date, time: hh + ":" + mm, values, source: "Patient reported", context: "Entered by the patient before the telehealth visit (" + ctx + ")", appointment, encounter: "", recordedAt: at.toISOString(), recordedBy: "Patient (telehealth visit link)", enteredVia: "Telehealth visit link", measuredWhen: when });
  await store.commit([{ coll: "records", id: docId("patients", p.id), fields: { coll: "patients", rid: p.id, clinic: fresh.clinic, patient: p.id, data: JSON.stringify(p), updatedAt: at.toISOString(), updatedBy: "patient-visit-vitals" } }]);
  return { saved: true, values };
}
export async function insuranceCardViaVisit(link, image) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(image || ""));
  if (!m || m[1].length > 820000) throw new HttpError(400, "That photo couldn\u2019t be used. Please take it again.");
  const bytes = Buffer.from(m[1], "base64");
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) throw new HttpError(400, "That file isn\u2019t a photo.");
  const fresh = await readRecord("patients", link.patient);
  if (!fresh || fresh.clinic !== link.clinic) throw new HttpError(404, "Patient not found.");
  const p = fresh.item, at = new Date().toISOString();
  if (!insuredPatient(p)) throw new HttpError(400, "Your clinic has you listed as self pay. Contact the clinic if you have insurance.");
  p.docs = Array.isArray(p.docs) ? p.docs : [];
  const mine = p.docs.filter(d => d.uploadedBy === "patient" && d.category === "Insurance Card");
  if (mine.filter(d => Date.now() - Date.parse(d.uploadedAt || 0) < 864e5).length >= 3) throw new HttpError(429, "We already received your insurance card today. Contact the clinic if it needs replacing.");
  if (mine.some(d => Date.now() - Date.parse(d.uploadedAt || 0) < 20_000)) throw new HttpError(429, "Your insurance card was just received.");
  p.docs.push({ id: crypto.randomUUID(), name: "Insurance card front and back (patient upload " + at.slice(0, 10) + ").jpg", size: bytes.length, date: at.slice(0, 10), category: "Insurance Card", data: image, uploadedBy: "patient", uploadedVia: "Telehealth visit link", uploadedAt: at });
  await store.commit([{ coll: "records", id: docId("patients", p.id), fields: { coll: "patients", rid: p.id, clinic: fresh.clinic, patient: p.id, data: JSON.stringify(p), updatedAt: at, updatedBy: "patient-insurance-card" } }]);
  return { saved: true };
}
export async function photoIdViaLink(body, ip) {
  const { link } = await checkLink(body?.token, body?.dob, ip);
  return savePhotoId(link, body?.image, link.createdBy === "booking:photo-id" ? "Online booking link" : "Secure forms link", String(body?.expires || ""));
}

export async function openSignLink(body, ip) {
  const { link, pat } = await checkLink(body?.token, body?.dob, ip);
  const clinic = await readRecord("clinics", link.clinic);
  const forms = (await pendingFor(pat.item.id, link.clinic)).map(d => d.item).sort((a, b) => String(a.requestedAt).localeCompare(String(b.requestedAt)))
    .map(r => ({ id: r.id, title: r.title, category: r.category, version: r.version, kind: r.kind, body: r.kind === "text" ? r.body : undefined, file: r.kind === "file" ? r.file : undefined, aesthetic: !!r.aestheticConsent, optional: ["photo","marketing"].includes(r.aestheticConsent) }));
  return { clinic: { name: clinic?.item?.name || "Your clinic", address: clinic?.item?.address || "", colors: clinic?.item?.colorTheme || "" }, patient: { firstName: String(pat.item.name || "").split(/\s+/)[0], name: pat.item.name || "", dob: pat.item.dob }, forms, expiresAt: link.expiresAt, ...(await (async () => { const kind = await intakeKindFor(pat); return { needsHistory: historyDue(pat.item, kind), historyForm: kind || "weight", historyTitle: INTAKE_MODS[kind].title }; })()), needsFollowup: await followupDue(pat), photoId: await photoIdNeed(pat.item, link.clinic) };
}

export async function signViaLink(body, meta) {
  const { link, pat } = await checkLink(body?.token, body?.dob, meta.ip);
  const req = await readRecord("signRequests", String(body?.requestId || ""));
  if (!req || req.item.patient !== pat.item.id || req.clinic !== link.clinic) throw new HttpError(404, "This form isn\u2019t part of your signing link.");
  if(body?.declineOptional===true){
    if(!["photo","marketing"].includes(req.item.aestheticConsent)||req.item.status!=="Pending")throw new HttpError(400,"This form cannot be declined here.");
    const v=await store.getVersioned("records",docId("signRequests",req.item.id));
    if(!v||v.row.data!==req.data)throw new HttpError(409,"The request changed. Reopen the link.");
    const at=new Date().toISOString(),item={...req.item,status:"Cancelled",cancelledAt:at,cancelledBy:"Patient (secure signing link)",declinedOptional:true};
    try{await store.commit([{coll:"records",id:docId("signRequests",item.id),ifVersion:v.version,fields:{coll:"signRequests",rid:item.id,clinic:req.clinic,patient:item.patient,data:JSON.stringify(item),updatedAt:at,updatedBy:"signing-link"}}]);}catch{throw new HttpError(409,"The request changed. Reopen the link.");}
    return {declined:true};
  }
  const res = await finishSigning(req, body, "Secure signing link (identity checked by date of birth)", "signing-link", meta);
  return { signed: { id: res.signed.id, title: res.signed.title, signedAt: res.signed.signedAt } };
}

// Health history questionnaire and psychiatric intake (shared with the browser).
const HH = createRequire(import.meta.url)("../dist/health-history.js");
const PI = createRequire(import.meta.url)("../dist/psych-intake.js");
const PCI = createRequire(import.meta.url)("../dist/pc-intake.js");
const INTAKE_MODS = { psych: PI, pc: PCI, "": HH };
// Which intake a patient gets: psychiatric, primary care, or the general health history.
async function intakeKindFor(pat) {
  if (await isPsychPatient(pat)) return "psych";
  const clinic = await readRecord("clinics", pat.clinic);
  return clinic?.item?.specialty === "Primary care" ? "pc" : "";
}
// Psychiatric patients: clinic type Psychiatry, or an upcoming psychiatric visit type.
async function isPsychPatient(pat) {
  const clinic = await readRecord("clinics", pat.clinic);
  if (clinic?.item?.specialty === "Psychiatry") return true;
  const today = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  return (await store.query("records", [["coll", "appointments"], ["patient", pat.item.id]])).map(d => JSON.parse(d.data))
    .some(a => a.clinic === pat.clinic && a.date >= today && !["Cancelled", "No show"].includes(a.status) && /psych/i.test(a.type || ""));
}
// A primary care patient who already completed the general health history this year is not asked again.
const historyDue = (p, kind) => { kind = kind === true ? "psych" : kind || ""; const ok = x => (x.kind || "") === kind || (kind === "pc" && !x.kind); const i = (p.intakes || []).filter(ok).at(-1); return !i || Date.now() - Date.parse(i.at) > 365 * 864e5; };
export async function intakeViaLink(body, ip) {
  const { link, pat } = await checkLink(body?.token, body?.dob, ip);
  const values = body?.values && typeof body.values === "object" ? body.values : {};
  if (!values.int_attest) throw new HttpError(400, "Check the box to confirm your answers.");
  const fresh = await readRecord("patients", link.patient);
  const M = INTAKE_MODS[await intakeKindFor(fresh)];
  const r = M.collect(values);
  if (r.error) throw new HttpError(400, r.error);
  const p = fresh.item, at = new Date().toISOString();
  if ((p.intakes || []).some(i => i.source === "Secure signing link" && Date.now() - Date.parse(i.at) < 60_000)) throw new HttpError(429, "Your health history was just received.");
  const item = M.toIntake(r.answers, { id: crypto.randomUUID(), at, source: "Secure signing link" });
  M.applyToPatient(p, item, () => crypto.randomBytes(5).toString("hex"));
  await store.commit([{ coll: "records", id: docId("patients", p.id), fields: { coll: "patients", rid: p.id, clinic: fresh.clinic, patient: p.id, data: JSON.stringify(p), updatedAt: at, updatedBy: "patient-signing-link" } }]);
  return { saved: true, safety: item.safety?.flag ? { current: !!item.safety.current } : null };
}

// ---- Weight-management follow-up questionnaire (shared with the browser) ----
const WLQ = createRequire(import.meta.url)("../dist/wl-followup.js");
// Saves the answers on the patient record and creates the signature request for
// the signed copy (answers + consent statement). The signed text is built here,
// never taken from the browser.
export async function wlFollowup(me, body) {
  const pid = me.kind === "patient" ? me.recordId : String(body?.patient || "");
  const pat = await readRecord("patients", pid);
  if (!pat || (me.kind !== "admin" && pat.clinic !== me.clinic)) throw new HttpError(404, "Patient not found.");
  const via = me.kind === "patient" ? "Patient portal" : body?.via === "kiosk" ? "Check-in kiosk" : "Completed with staff";
  const result=await saveFollowup(pat, body, via, me.uid || "patient");
  result.patient=await safeStaffResponse(me,"patients",result.patient);return result;
}
async function saveFollowup(pat, body, via, actor) {
  const pid = pat.item.id;
  const r = WLQ.collect(body?.values && typeof body.values === "object" ? body.values : {});
  if (r.error) throw new HttpError(400, r.error);
  const p = pat.item, at = new Date().toISOString();
  if ((p.wlFollowups || []).some(f => Date.now() - Date.parse(f.at) < 60_000)) throw new HttpError(429, "Your questionnaire was just received.");
  const clinic = await readRecord("clinics", pat.clinic);
  const f = { id: "wlq-" + crypto.randomBytes(5).toString("hex"), at, appointment: cleanText(body?.appointment, 60), answers: r.answers, source: via };
  const fmt = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || "")); return m ? m[2] + "/" + m[3] + "/" + m[1] : ""; };
  const req = { id: "sr-" + crypto.randomBytes(6).toString("hex"), clinic: pat.clinic, patient: pid, formId: "wl-followup", title: WLQ.TITLE, category: "Questionnaire", version: "", kind: "text",
    body: WLQ.toText(r.answers, { name: p.name || "", dob: fmt(p.dob), date: fmt(at), clinic: clinic?.item?.name || "" }), status: "Pending", requestedAt: at, requestedBy: "Follow-up questionnaire", followupId: f.id };
  f.requestId = req.id;
  p.wlFollowups = [...(p.wlFollowups || []), f].slice(-24);
  await store.commit([
    { coll: "records", id: docId("patients", p.id), fields: { coll: "patients", rid: p.id, clinic: pat.clinic, patient: p.id, data: JSON.stringify(p), updatedAt: at, updatedBy: actor } },
    { coll: "records", id: docId("signRequests", req.id), fields: { coll: "signRequests", rid: req.id, clinic: pat.clinic, patient: pid, data: JSON.stringify(req), updatedAt: at, updatedBy: actor } }]);
  return { followup: f, request: req, patient: p };
}

// Follow-up questionnaire through the no-login signing link.
export async function followupViaLink(body, ip) {
  const { link, pat } = await checkLink(body?.token, body?.dob, ip);
  const fresh = await readRecord("patients", link.patient);
  const res = await saveFollowup(fresh, body, "Secure link (identity checked by date of birth)", "patient-signing-link");
  const r = res.request;
  return { request: { id: r.id, title: r.title, category: r.category, version: r.version, kind: r.kind, body: r.body } };
}
const WL_MED = /semaglutide|wegovy|ozempic|tirzepatide|zepbound|mounjaro|phentermine|adipex|lomaira/i;
const isInitial = a => /initial|new patient|intake/i.test(a?.type || "");
// A weight-management follow-up in the next 14 days (or any, with staff) and no questionnaire yet.
async function followupDue(pat, staffAsked = false) {
  const p = pat.item, clinic = await readRecord("clinics", pat.clinic);
  const onMed = (p.medications || []).some(m => !["Stopped", "Discontinued", "Completed", "Entered in error"].includes(m.status) && WL_MED.test(m.name || ""));
  const weightClinic = clinic?.item?.specialty === "Weight management";
  if (!weightClinic && !onMed) return false;
  const today = new Date().toISOString().slice(0, 10), until = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const appts = (await store.query("records", [["coll", "appointments"], ["patient", p.id]])).map(d => JSON.parse(d.data))
    .filter(a => a.date >= today && a.date <= until && !isInitial(a) && !["Cancelled", "No show", "Completed"].includes(a.status));
  if (!appts.length && !staffAsked) return false;
  const recent = (p.wlFollowups || []).some(f => Date.now() - Date.parse(f.at) < 4 * 864e5);
  return !recent;
}

// ---- Public booking links (no login): /book/<slug> ----
const BC = createRequire(import.meta.url)("../dist/booking-core.js");
async function clinicBySlug(slug) {
  slug = String(slug || "").toLowerCase();
  if (!/^[a-z0-9-]{4,80}$/.test(slug)) return null;
  const rows = await store.query("records", [["coll", "clinics"]]);
  for (const d of rows) { const c = JSON.parse(d.data); if (c.booking?.slug === slug && c.booking.enabled !== false && c.access?.status !== "Suspended") return c; }
  return null;
}
// Staff sign-in link for one clinic: only reveals the clinic's name.
export async function publicLoginInfo(body, ip) {
  publicLimit(ip || "unknown");
  const slug = String(body?.slug || "").toLowerCase();
  if (!/^[a-z0-9-]{4,80}$/.test(slug)) throw new HttpError(404, "This sign-in link isn\u2019t active.");
  for (const d of await store.query("records", [["coll", "clinics"]])) { const c = JSON.parse(d.data); if ((c.login?.slug === slug && c.login.enabled !== false || c.booking?.slug === slug) && c.access?.status !== "Suspended") return { name: c.name || "Clinic", slug, colors: c.colorTheme || "" }; }
  throw new HttpError(404, "This sign-in link isn\u2019t active.");
}
// Only physicians and clinicians can be booked: roster names that belong to a nurse, front desk,
// billing or general-supervisor account are left out. Names with no account stay (added as providers).
const BOOKABLE_ROLES = new Set(["Clinician", "Supervisor"]);
async function bookableSched(c) {
  const s = c.scheduling || {};
  const staff = (await store.query("records", [["coll", "staff"], ["clinic", c.id]])).map(d => JSON.parse(d.data));
  const key = n => String(n || "").trim().toLowerCase();
  const ok = p => { const u = staff.find(x => key(x.name) === key(p.name)); return !u || BOOKABLE_ROLES.has(u.role) || !!u.isProvider; };
  return { ...s, providers: (s.providers || []).filter(ok) };
}
function publicSched(s) {
  s = s || {};
  return { online: !!s.online, timezone: s.timezone || "America/Chicago", horizon: Number(s.horizon) || 60, lead: Number(s.lead) || 0, step: Number(s.step) || 15,
    hours: s.hours || [], anyProviderOnly: !!s.anyProviderOnly, telehealth: { enabled: !!s.telehealth?.enabled, hours: s.telehealth?.enabled ? (s.telehealth.hours || []) : [] }, blocks: (s.blocks || []).map(b => ({ date: b.date, start: b.start, end: b.end, provider: b.provider || "", repeat: b.repeat || "", endDate: b.endDate || "", until: b.until || "", days: Array.isArray(b.days) ? b.days : [], every: b.every || 1 })),
    providers: (s.providers || []).filter(p => p.active).map(p => ({ name: p.name, active: true, days: p.days || [] })),
    types: BC.onlineTypes(s).map(t => ({ id: t.id, name: t.name, duration: Number(t.duration) || 30, modes: BC.typeModes(s, t), active: true, online: true })) };
}
async function busyFor(clinicId) {
  const today = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  return (await store.query("records", [["coll", "appointments"], ["clinic", clinicId]])).map(d => JSON.parse(d.data))
    .filter(a => a.date >= today && !["Cancelled", "No show"].includes(a.status)).map(a => ({ date: a.date, time: a.time, duration: Number(a.duration) || 30, provider: a.provider || "", status: a.status }));
}
// What the clinic's link offers new and existing patients. Clinics that haven't chosen keep what their links did before.
const START_NEW = ["register", "registerOnly", "book", "off"], START_EXISTING = ["book", "portal", "off"], START_ID = ["off", "telehealth", "ask", "required"];
export function startPolicy(c) {
  const b = c?.booking || {}, pick = (v, list, otherwise) => list.includes(v) ? v : otherwise;
  return { newPatients: pick(b.newPatients, START_NEW, b.register === true ? "register" : "book"), existingPatients: pick(b.existingPatients, START_EXISTING, "book"), photoId: pick(b.photoId, START_ID, "telehealth"), newMessage: cleanText(b.newMessage, 300), existingMessage: cleanText(b.existingMessage, 300) };
}
export async function publicBookInfo(body, ip) {
  publicLimit(ip || "unknown");
  const c = await clinicBySlug(body?.slug);
  if (!c) throw new HttpError(404, "This booking link isn\u2019t active. Contact the clinic to schedule.");
  return { clinic: { name: c.name || "Clinic", address: c.address || "", phone: c.phone || "", colors: c.colorTheme || "" }, register: ["register", "registerOnly"].includes(startPolicy(c).newPatients), start: startPolicy(c), scheduling: publicSched(await bookableSched(c)), busy: await busyFor(c.id) };
}
// ---- New patient self-registration (no login): /register/<slug>, then booking on the same page ----
// Registration never reads back or changes an existing chart. A match on name and date of birth is
// recorded only in a staff task, and the page's answer is the same either way.
const REG_SEX = ["Female", "Male"], REG_GENDER = ["Woman", "Man", "Transgender woman", "Transgender man", "Nonbinary", "Another identity", "Prefer not to say"];
const REG_PRONOUNS = ["She/her", "He/him", "They/them", "She/they", "He/they", "Use my name only"];
const REG_MARITAL = ["Single", "Married", "Domestic partner", "Divorced", "Separated", "Widowed", "Prefer not to say"], REG_PHONE2 = ["Home", "Work", "Mobile", "Other"];
const REG_STATES = new Set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR GU VI AS MP".split(" "));
const REG_HOURS = 2, regHits = new Map(), regClinicHits = new Map();
const nameKey = x => String(x || "").trim().toLowerCase().replace(/\s+/g, " ");
const recordWrite = (coll, item, patient, by) => ({ coll: "records", id: docId(coll, item.id), fields: { coll, rid: item.id, clinic: item.clinic, patient, data: JSON.stringify(item), updatedAt: new Date().toISOString(), updatedBy: by } });
function ageOn(dob, day) { const [y, m, d] = dob.split("-").map(Number), [Y, M, D] = day.split("-").map(Number); return Y - y - (M < m || (M === m && D < d) ? 1 : 0); }
export async function publicRegister(body, ip) {
  ip = ip || "unknown"; publicLimit(ip);
  const now = Date.now(), recent = (map, k, ms) => (map.get(k) || []).filter(x => now - x < ms);
  const mine = recent(regHits, ip, 3600_000);
  if (mine.length >= 5) throw new HttpError(429, "Too many registrations from this connection. Call the clinic to register.");
  if (body?.website) throw new HttpError(400, "Registration couldn\u2019t be completed.");
  const c = await clinicBySlug(body?.slug);
  if (!c || !["register", "registerOnly"].includes(startPolicy(c).newPatients)) throw new HttpError(404, "This registration link isn\u2019t active. Contact the clinic to register.");
  const clinicHits = recent(regClinicHits, c.id, 864e5);
  if (clinicHits.length >= 100) throw new HttpError(429, "Online registration is busy. Call the clinic to register.");
  const need = m => { throw new HttpError(400, m); };
  const first = cleanText(body?.first, 60), last = cleanText(body?.last, 60), name = (first + " " + last).replace(/\s+/g, " ").trim(), dob = String(body?.dob || "");
  const today = BC.clinicNow(clinicTz(c)).date;
  if (!first || !last) need("Enter your first and last name.");
  if (!BC.validDate(dob) || dob > today || dob < "1900-01-01") need("Enter a valid date of birth.");
  if (!REG_SEX.includes(body?.sexAtBirth)) need("Choose the sex assigned at birth.");
  const phone = cleanText(body?.phone, 30), email = normEmail(body?.email);
  if (!e164(phone)) need("Enter a valid mobile phone number.");
  if (!emailOk(email)) need("Enter a valid email address.");
  const addr = { line1: cleanText(body?.addr1, 160), line2: cleanText(body?.addr2, 80), city: cleanText(body?.city, 80), state: REG_STATES.has(body?.state) ? body.state : "", zip: cleanText(body?.zip, 10) };
  if (!addr.line1 || !addr.city || !addr.state || !/^\d{5}(-\d{4})?$/.test(addr.zip)) need("Enter your full mailing address with a 5-digit ZIP code.");
  const minor = ageOn(dob, today) < 18, guardian = cleanText(body?.guardian, 120), relationship = cleanText(body?.relationship, 60);
  if (minor && (!/\S\s+\S/.test(guardian) || !relationship)) need("A parent or legal guardian must register a patient under 18. Enter their full name and relationship.");
  const pcp = body?.pcpStatus === "Yes" ? { status: "Yes", name: cleanText(body?.pcpName, 120), practice: cleanText(body?.pcpPractice, 120), phone: cleanText(body?.pcpPhone, 40), fax: "" } : body?.pcpStatus === "None" ? { status: "None" } : { status: "" };
  if (pcp.status === "Yes" && !pcp.name) need("Enter the primary care physician\u2019s name, or choose another answer.");
  // Emergency contact is demographic information, not authorization to disclose medical records.
  for (const k of ["emergencyName", "emergencyRelationship", "emergencyPhone"]) if (body?.[k] != null && typeof body[k] !== "string") need("Enter valid emergency contact details.");
  const emergency = { name: cleanText(body?.emergencyName, 120), relationship: cleanText(body?.emergencyRelationship, 60), phone: cleanText(body?.emergencyPhone, 40) };
  const hasEmergency = Object.values(emergency).some(Boolean);
  if (hasEmergency && (!emergency.name || !emergency.relationship || !e164(emergency.phone))) need("Enter the emergency contact’s name, relationship and valid phone number, or leave the emergency contact fields blank.");
  const preferredPharmacy=cleanText(body?.preferredPharmacy,200);
  const phone2 = cleanText(body?.phone2, 40), selfPay = body?.payment === "Self pay", insured = body?.payment === "Insurance";
  if (body?.attest !== true) need("Confirm that the information is correct.");
  const address = [[addr.line1, addr.line2].filter(Boolean).join(", "), addr.city + ", " + addr.state + " " + addr.zip].join(", ");
  const at = new Date().toISOString(), registeredBy = guardian ? { name: guardian, relationship } : { name, relationship: "Self" };
  const fields = { name, dob, sex: body.sexAtBirth, sexAtBirth: body.sexAtBirth, gender: REG_GENDER.includes(body?.gender) ? body.gender : "", pronouns: REG_PRONOUNS.includes(body?.pronouns) ? body.pronouns : "", phone, email, addr, address, smsConsent: body?.smsConsent === true ? "Yes" : "", ...(body?.smsConsent === true && body?.smsConsentFrom === COMPANY_BRAND ? { smsConsentFrom: COMPANY_BRAND, smsConsentAt: at, smsConsentSource: "Online registration" } : {}),
    marital: REG_MARITAL.includes(body?.marital) ? body.marital : "", phone2, phone2Type: REG_PHONE2.includes(body?.phone2Type) ? body.phone2Type : "Home", pcp };
  const match = (await store.query("records", [["coll", "patients"], ["clinic", c.id]])).map(d => JSON.parse(d.data)).find(x => nameKey(x.name) === nameKey(name) && x.dob === dob);
  let p = match;
  if (!p) {
    p = { id: crypto.randomBytes(4).toString("hex"), clinic: c.id, ...fields, ins: selfPay ? "Self pay" : "Not documented", allergies: "Not documented", dx: [], docs: [], medications: [], notes: [], intakes: [], clinicalHistory: {}, historyReview: [], vitalsLog: [],
      ...(hasEmergency ? { registration: { emergency, primary: { payer: selfPay ? "" : "Not documented", status: "Not verified" }, secondary: { status: "Not verified" }, guarantor: { type: "Not documented" }, history: [{ section: "emergency", at, by: "Online registration" }] } } : {}),
      ...(preferredPharmacy?{preferredPharmacy:normalizeSavedPharmacy(preferredPharmacy),preferredPharmacyUpdatedAt:at}:{}), portalAccess: { status: "No access", updatedAt: null, updatedBy: "Online registration", history: [] }, registeredVia: "Online registration link", registeredAt: at, registeredBy };
    if (ZONES.includes(body?.tz) && body.tz !== clinicTz(c)) p.timeZone = body.tz;
  }
  const lines = [["Name", name], ["Date of birth", dob], ["Sex at birth", fields.sex], ["Gender identity", fields.gender], ["Pronouns", fields.pronouns], ["Mobile phone", phone], ["OK to text", fields.smsConsent || "No"], ["Email", email], ["Second phone", phone2 && phone2 + " (" + fields.phone2Type + ")"], ["Address", address], ["Marital status", fields.marital], ["Emergency contact", hasEmergency ? [emergency.name, emergency.relationship, emergency.phone].join(" · ") : ""], ["Primary care physician", pcp.status === "Yes" ? [pcp.name, pcp.practice, pcp.phone].filter(Boolean).join(", ") : pcp.status === "None" ? "None" : ""], ["Preferred pharmacy", preferredPharmacy], ["Payment", selfPay ? "Self pay" : insured ? "Has insurance \u2014 collect the insurance details" : ""], ["Completed by", registeredBy.name + " (" + registeredBy.relationship + ")"]].filter(x => x[1]).map(x => x[0] + ": " + x[1]).join("\n");
  const task = { id: "reg-" + crypto.randomBytes(6).toString("hex"), clinic: c.id, title: match ? "Online registration matches an existing patient" : "New patient registered online", category: "Scheduling", patient: p.id, team: "Front desk", assignee: "", due: today, priority: match ? "High" : "Routine",
    details: (match ? "The name and date of birth match this chart. The chart was NOT changed. Confirm the person\u2019s identity, then update any details that are different.\n\n" : "Confirm these details and the patient\u2019s identity at or before the first visit.\n\n") + "Submitted online:\n" + lines + "\n\nAppointment: none booked yet.",
    status: "Open", createdAt: at, updatedAt: at, createdBy: "Online registration", events: [{ at, by: "Online registration", text: "Submitted from the registration link" }] };
  const token = crypto.randomBytes(24).toString("base64url");
  await store.commit([...(match ? [] : [recordWrite("patients", p, p.id, "online-registration")]), recordWrite("tasks", task, p.id, "online-registration"),
    { coll: "registrationLinks", id: tokenId(token), createOnly: true, fields: { clinic: c.id, patient: p.id, task: task.id, matched: match ? "yes" : "no", status: "open", createdAt: at, expiresAt: new Date(now + REG_HOURS * 3600e3).toISOString() } }]);
  regHits.set(ip, [...mine, now]); regClinicHits.set(c.id, [...clinicHits, now]);
  return { registered: true, token };
}
// The token only lets this browser book one visit for the person who just registered.
async function registrationFor(token, clinicId) {
  if (!token) return null;
  const r = typeof token === "string" && token.length < 100 ? await store.get("registrationLinks", tokenId(token)) : null;
  if (!r || r.clinic !== clinicId || r.usedAt || r.expiresAt < new Date().toISOString()) throw new HttpError(410, "Your registration was saved, but this page has expired. Call the clinic to book your visit.");
  const d = await readRecord("patients", r.patient);
  if (!d || d.clinic !== clinicId) throw new HttpError(410, "Call the clinic to book your visit.");
  return { link: r, patient: d.item };
}
const bookHits = new Map();
export async function publicBook(body, ip, reminderOptions={}) {
  publicLimit(ip || "unknown");
  const now = Date.now(), t = (bookHits.get(ip) || []).filter(x => now - x < 3600_000);
  if (t.length >= 5) throw new HttpError(429, "Too many bookings from this connection. Call the clinic to schedule.");
  if (body?.website) throw new HttpError(400, "Booking couldn\u2019t be completed.");
  const c = await clinicBySlug(body?.slug);
  if (!c) throw new HttpError(404, "This booking link isn\u2019t active. Contact the clinic to schedule.");
  const reg = await registrationFor(body?.registration, c.id), rule = startPolicy(c), callUs = "Please call " + (c.name || "the clinic") + (c.phone ? " at " + c.phone : "") + " to schedule.";
  // The page asks "new or existing?" and the clinic decides what each may do, so both are checked here too.
  const who = ["new", "existing"].includes(body?.who) ? body.who : rule.existingPatients === "book" ? "existing" : "new";
  if (reg ? rule.newPatients !== "register" : who === "new" ? rule.newPatients !== "book" : rule.existingPatients !== "book") throw new HttpError(403, callUs);
  const name = reg ? reg.patient.name : cleanText(body?.name, 120), dob = reg ? reg.patient.dob : String(body?.dob || ""), phone = reg ? "" : cleanText(body?.phone, 30), email = reg ? "" : normEmail(body?.email);
  if (reg) { /* identity comes from the saved registration */ }
  else if (name.length < 3 || !/\s/.test(name)) throw new HttpError(400, "Enter your first and last name.");
  if (!BC.validDate(dob) || dob > new Date().toISOString().slice(0, 10) || dob < "1900-01-01") throw new HttpError(400, "Enter a valid date of birth.");
  if (!reg && !e164(phone) && !emailOk(email)) throw new HttpError(400, "Enter a mobile phone number or an email address so the clinic can reach you.");
  if (email && !emailOk(email)) throw new HttpError(400, "Check the email address.");
  const s = await bookableSched(c), type = BC.onlineTypes(s).find(x => x.id === body?.typeId);
  if (!type) throw new HttpError(400, "Choose an appointment type.");
  const allowedModes = BC.typeModes(s, type), mode = allowedModes.includes(body?.mode) ? body.mode : (allowedModes.includes("In person") ? "In person" : allowedModes[0]);
  const busy = await busyFor(c.id), open = BC.slots(s, busy, String(body?.date || ""), type.id, s.anyProviderOnly ? "" : String(body?.provider || ""), undefined, mode);
  const slot = open.find(x => x.time === body?.time);
  if (!slot) throw new HttpError(409, "That time was just taken. Please choose another time.");
  const provider = !s.anyProviderOnly && body?.provider && slot.providers.includes(body.provider) ? body.provider : slot.providers[0];
  // Reuse the patient record only on an exact name + date of birth match in this clinic.
  const pats = (await store.query("records", [["coll", "patients"], ["clinic", c.id]])).map(d => JSON.parse(d.data));
  const key = x => String(x || "").trim().toLowerCase().replace(/\s+/g, " ");
  let p = reg ? reg.patient : pats.find(x => key(x.name) === key(name) && x.dob === dob), isNew = reg ? reg.link.matched !== "yes" : !p;
  // Where new patients can't simply book, "existing" has to be true: a chart must match, and one that only came from an
  // online registration doesn't count until the clinic has scheduled that person. Misses use up the hourly limit.
  if (!reg && rule.newPatients !== "book") {
    const waiting = p && rule.newPatients !== "register" && p.registeredVia === "Online registration link" && !(await store.query("records", [["coll", "appointments"], ["clinic", c.id]])).some(d => { const a = JSON.parse(d.data); return a.patient === p.id && a.status !== "Cancelled"; });
    if (!p || waiting) { t.push(now); bookHits.set(ip, t); throw new HttpError(422, "We couldn\u2019t book this visit online with those details. Check that the name and date of birth match what the clinic has on file. " + (rule.newPatients === "register" ? "If you\u2019re new to the clinic, register as a new patient. Otherwise, p" + callUs.slice(1) : callUs)); }
  }
  const at = new Date().toISOString(), writes = [];
  // A clinic can require a new patient's photo ID before the visit is booked. Nothing is saved until it arrives.
  let idDoc = null;
  if (rule.photoId === "required" && !(p && hasValidId(p)) && (isNew || reg?.link.matched !== "yes" && await newFromLink(p, c.id))) {
    if (!body?.photo) throw new HttpError(428, "Add a photo of your ID to finish booking.");
    idDoc = photoIdDoc(body.photo.image, reg ? "Online registration link" : "Online booking link", String(body.photo.expires || ""), at);
  }
  if (!p) {
    p = { id: crypto.randomBytes(4).toString("hex"), clinic: c.id, name, dob, sex: "Not documented", email: email || "", phone: phone || "", address: "", ins: "Not documented", allergies: "Not documented",
      dx: [], docs: [], medications: [], notes: [], intakes: [], clinicalHistory: {}, historyReview: [], vitalsLog: [], smsConsent: body?.smsConsent === true && e164(phone) ? "Yes" : "", ...(body?.smsConsent === true && e164(phone) && body?.smsConsentFrom === COMPANY_BRAND ? { smsConsentFrom: COMPANY_BRAND, smsConsentAt: at, smsConsentSource: "Online booking" } : {}),
      portalAccess: { status: "No access", updatedAt: null, updatedBy: "Online booking link", history: [] }, registeredVia: "Online booking link", registeredAt: at };
    // The patient's browser time zone, used only for reminder wording.
    if (ZONES.includes(body?.tz) && body.tz !== clinicTz(c)) p.timeZone = body.tz;
  } else if (!reg) {
    if (!p.phone && phone) p.phone = phone;
    if (!p.email && email) p.email = email;
    if (body?.smsConsent === true && e164(phone) && !p.smsConsent) p.smsConsent = "Yes";
    if (body?.smsConsent === true && body?.smsConsentFrom === COMPANY_BRAND && p.smsConsent === "Yes" && e164(phone) && e164(phone) === e164(p.phone)) Object.assign(p, { smsConsentFrom: COMPANY_BRAND, smsConsentAt: at, smsConsentSource: "Online booking" });
  }
  if (idDoc) p.docs = [...(Array.isArray(p.docs) ? p.docs : []), idDoc];
  const appt = { id: crypto.randomUUID(), clinic: c.id, patient: p.id, date: body.date, time: slot.time, type: type.name, typeId: type.id, provider, duration: Number(type.duration) || 30, mode,
    status: "Scheduled", reason: cleanText(body?.reason, 300) || "Online booking", source: reg ? "Online registration link" : "Online booking link", bookedAt: at, newPatient: isNew };
  if (reg) {
    if (idDoc) writes.push(recordWrite("patients", p, p.id, "patient-photo-id"));
    writes.push({ coll: "registrationLinks", id: reg.link._id, fields: { ...Object.fromEntries(Object.entries(reg.link).filter(([k]) => k !== "_id")), usedAt: at, status: "booked" } });
    const t = await readRecord("tasks", reg.link.task), when = "Appointment: " + type.name + " on " + body.date + " at " + slot.time + " with " + provider + " (" + mode + ").";
    if (t && !["Completed", "Cancelled"].includes(t.item.status)) { t.item.details = String(t.item.details || "").replace("Appointment: none booked yet.", when); t.item.updatedAt = at; t.item.events = [...(t.item.events || []), { at, by: "Online registration", text: "Booked " + type.name + " for " + body.date }]; writes.push(recordWrite("tasks", t.item, p.id, "online-registration")); }
  } else writes.push({ coll: "records", id: docId("patients", p.id), fields: { coll: "patients", rid: p.id, clinic: c.id, patient: p.id, data: JSON.stringify(p), updatedAt: at, updatedBy: "online-booking" } });
  writes.push({ coll: "records", id: docId("appointments", appt.id), fields: { coll: "appointments", rid: appt.id, clinic: c.id, patient: p.id, data: JSON.stringify(appt), updatedAt: at, updatedBy: "online-booking" } });
  await store.commit(writes);
  t.push(now); bookHits.set(ip, t);
  if(appt.mode==="Telehealth")await sendSameDayBookingReminders([appt.id],reminderOptions);
  let formsSent = false, formsToken = "";
  try {
    const pat = { clinic: c.id, item: p };
    const res = await ensurePacket(pat);
    if (res.pending || res.needsHistory) {
      // A chart created by this booking can open its forms right away; the forms page still asks for the date of birth.
      if (isNew) {
        const now = crypto.randomBytes(24).toString("base64url");
        await store.commit([{ coll: "signLinks", id: tokenId(now), fields: { patient: p.id, clinic: c.id, createdBy: "booking:now", createdAt: at, expiresAt: new Date(Date.now() + 864e5).toISOString(), attempts: "0" } }]);
        formsToken = now;
      }
      formsSent = await emailPacketLink(pat, "booking").catch(() => false);
      if (canText(p)) {
        const token = crypto.randomBytes(24).toString("base64url");
        await store.commit([{ coll: "signLinks", id: tokenId(token), fields: { patient: p.id, clinic: c.id, createdBy: "booking:sms", createdAt: at, expiresAt: new Date(Date.now() + LINK_DAYS * 864e5).toISOString(), attempts: "0" } }]);
        await textPatient(pat, "booking", cname => cname + ": your appointment is booked for " + niceDate(appt.date, appt.time, clinicTz(c), patientTz(p, c)) + ". Please complete your forms before the visit: " + SITE + "/sign/" + token + " Reply STOP to opt out.", { appointment: appt.id }).then(() => { formsSent = true; }).catch(() => {});
      }
    }
  } catch (e) { console.error("booking follow-up", e.message); }
  // Telehealth with no ID on file: a short-lived link lets this page upload a photo of the patient's ID.
  let photoToken = "";
  const matched = reg?.link.matched === "yes", idNeed = matched ? null : await photoIdNeed(p, c.id);
  if (idNeed) {
    photoToken = crypto.randomBytes(24).toString("base64url");
    await store.commit([{ coll: "signLinks", id: tokenId(photoToken), fields: { patient: p.id, clinic: c.id, createdBy: "booking:photo-id", createdAt: at, expiresAt: new Date(Date.now() + 2 * 3600e3).toISOString(), attempts: "0" } }]);
  }
  return { booked: true, confirmation: appt.id.slice(0, 8).toUpperCase(), date: appt.date, time: appt.time, end: slot.end, provider, type: type.name, mode, clinic: c.name || "", formsSent: reg && !isNew ? false : formsSent, formsToken, photoToken, photoId: idNeed };
}

// ---- Text messages (clinic-scoped provider) ----
// Texts go only to patients marked OK to text, with a valid mobile number, who
// haven't opted out. Every attempt is logged (server-only "smsLog" records).
const SMS_TZ = process.env.CLINIC_TZ || "America/Chicago";
// A text from the EdgeClinical EHR number needs permission that names EdgeClinical EHR, not only the clinic.
const senderAgreed = p => !companyTexts(p?.clinic) || p.smsConsentFrom === COMPANY_BRAND;
const SENDER_WHY = "patient hasn't agreed to texts from EdgeClinical EHR";
const canText = p => p?.smsConsent === "Yes" && !p.smsOptOut && !!e164(p.phone) && senderAgreed(p);
async function logSms(clinic, patient, kind, to, result, extra = {}) {
  const at = new Date().toISOString(), item = { id: "sms-" + crypto.randomBytes(6).toString("hex"), clinic, patient: patient || "", kind, to: last4(to), at, status: result.ok ? (result.status || "queued") : "failed", error: result.error || "", sid: result.sid || "", ...extra };
  await store.commit([{ coll: "records", id: docId("smsLog", item.id), fields: { coll: "smsLog", rid: item.id, clinic, patient: patient || "", data: JSON.stringify(item), updatedAt: at, updatedBy: "sms" } }]);
  return item;
}
async function textPatient(pat, kind, makeBody, extra) {
  const fresh = await readRecord("patients",pat.item.id);
  if (!fresh || fresh.clinic!==pat.clinic || e164(fresh.item.phone)!==e164(pat.item.phone)) throw new HttpError(409,"Patient contact changed. Refresh the chart.");
  const p = fresh.item;
  if (!smsConfigured(pat.clinic)) throw new HttpError(400, "Text messaging isn't connected for this clinic.");
  if (p.smsConsent !== "Yes") throw new HttpError(400, "This patient isn't marked OK to text. Update their details first.");
  if (p.smsOptOut) throw new HttpError(400, "This patient has opted out of text messages (replied STOP).");
  if (!e164(p.phone)) throw new HttpError(400, "This patient has no valid mobile number on file.");
  if (!senderAgreed({ ...p, clinic: pat.clinic })) throw new HttpError(400, "This patient hasn't agreed to texts from EdgeClinical EHR. Ask them, then update their details.");
  const clinic = await readRecord("clinics", pat.clinic);
  if (!clinic || clinic.item.access?.status === "Suspended") throw new HttpError(403, "This clinic is suspended.");
  const sw = messagingConfig(pat.clinic);
  const own = clinic.item.messageName || clinic.item.name || "Your clinic", company = companyTexts(pat.clinic);
  const cname = company ? COMPANY_BRAND + " for " + own : sw?.live ? sw.brand : own;
  try {
    const content=makeBody(cname);
    const r = await sendSms(p.phone, sw?.live&&!content.startsWith(cname+":")?cname+": "+content:content, {clinic:pat.clinic});
    await logSms(pat.clinic, p.id, kind, r.to, { ok: true, status: r.status, sid: r.sid }, {...extra, provider:r.provider||"Twilio"});
    return r;
  } catch (e) {
    await logSms(pat.clinic, p.id, kind, e164(p.phone), { ok: false, error: e.message }, extra);
    if (e.code === "21610") { // the number replied STOP
      const fresh = await readRecord("patients", p.id);
      if (fresh) { fresh.item.smsOptOut = true; await store.commit([{ coll: "records", id: docId("patients", p.id), fields: { coll: "patients", rid: p.id, clinic: fresh.clinic, patient: p.id, data: JSON.stringify(fresh.item), updatedAt: new Date().toISOString(), updatedBy: "sms" } }]); }
    }
    throw new HttpError(502, "The text wasn\u2019t sent: " + e.message);
  }
}
export async function smsStatus(me, requestedClinic) {
  if (me.kind !== "admin" && me.kind !== "staff") throw new HttpError(403, "Not allowed.");
  if (me.kind === "staff" && requestedClinic && requestedClinic !== me.clinic) throw new HttpError(403, "Not allowed.");
  const clinicId = me.kind === "staff" ? me.clinic : String(requestedClinic || me.defaultClinic || "");
  const clinic = clinicId ? await readRecord("clinics",clinicId) : null;
  if (!clinic || clinic.item.access?.status === "Suspended") throw new HttpError(404,"Active clinic not found.");
  return { configured: smsConfigured(clinicId), ...smsSender(clinicId), timeZone: SMS_TZ, clinic: clinicId };
}
const testTimes = new Map();
export async function smsTest(me, body) {
  if (!(me.kind === "admin" || (me.kind === "staff" && me.role === "Subadministrator"))) throw new HttpError(403, "Only administrators can send a test text.");
  const to = e164(body?.to);
  if (!to) throw new HttpError(400, "Enter a valid mobile number.");
  const now = Date.now(), t = (testTimes.get(me.uid) || []).filter(x => now - x < 3600_000);
  if (t.length >= 5) throw new HttpError(429, "Too many test texts. Try again later.");
  t.push(now); testTimes.set(me.uid, t);
  const clinicId = me.kind === "staff" ? me.clinic : String(body?.clinic || "");
  const clinic = clinicId ? await readRecord("clinics", clinicId) : null;
  if (!clinic || clinic.item.access?.status === "Suspended") throw new HttpError(404,"Active clinic not found.");
  try {
    const r = await sendSms(to, (clinic?.item?.messageName || clinic?.item?.name || "EdgeClinical EHR") + ": test message from your EHR. Reply STOP to opt out.", {clinic:clinicId,test:true});
    await logSms(clinicId || "__org__", "", "test", r.to, { ok: true, status: r.status, sid: r.sid },{provider:r.provider||"Twilio"});
    return { sent: true, status: r.status, provider:r.provider||"Twilio" };
  } catch (e) { await logSms(clinicId || "__org__", "", "test", to, { ok: false, error: e.message }); throw new HttpError(502, "The test text wasn\u2019t sent: " + e.message); }
}
// The inbox and consent review are server-side, not part of the workspace DB
// snapshot or the patient portal. Initial access is admin/subadmin only.
async function smsAdminClinic(me,requestedClinic) {
  if (!(me.kind==="admin"||me.kind==="staff"&&me.role==="Subadministrator")) throw new HttpError(403,"Clinic administrator access required.");
  if(me.kind==="staff"&&requestedClinic&&requestedClinic!==me.clinic)throw new HttpError(403,"Not allowed.");
  const id=me.kind==="staff"?me.clinic:String(requestedClinic||"");
  const c=id&&await readRecord("clinics",id);
  if(!c||c.item.access?.status==="Suspended")throw new HttpError(404,"Active clinic not found.");
  return c;
}
export async function smsInbox(me,requestedClinic) {
  const c=await smsAdminClinic(me,requestedClinic),id=c.item.id,sw=messagingConfig(id);
  const people=(await store.query("records",[["coll","patients"],["clinic",id]])).map(x=>JSON.parse(x.data));
  const byContact=new Map();
  for(const p of people)if(e164(p.phone)) {
    const key=smsContactId(id,p.phone);
    if(!byContact.has(key))byContact.set(key,[]);
    byContact.get(key).push({id:p.id,name:p.name||p.first+" "+p.last,consent:canText(p)});
  }
  const rows=await store.query("smsInboundEvents",[["clinic",id]]);
  const reviews=new Map((await store.query("smsReplyReviews",[["clinic",id]])).map(r=>[r._id,r]));
  const resumes=new Set((await store.query("smsResumes",[["clinic",id]])).map(r=>r._id));
  // Open replies first; processed replies remain available in the recent view.
  const replies=rows.sort((a,b)=>Number(!!reviews.get(a._id))-Number(!!reviews.get(b._id))||String(b.at).localeCompare(String(a.at))).slice(0,50).map(r=>({
    id:r._id,at:r.at,masked:r.masked,kind:r.kind,hold:r.hold==="true"&&!resumes.has(r._id),
    reviewed:!!reviews.get(r._id),body:sw?.retainReplies?r.body||"":"",hasMedia:r.hasMedia==="true",
    candidates:byContact.get(r.contact)||[],testPhone:!!(sw?.testTo&&smsContactId(id,sw.testTo)===r.contact)
  }));
  const logs=(await store.query("records",[["coll","smsLog"],["clinic",id]])).map(x=>JSON.parse(x.data)).filter(x=>["SignalWire","Telnyx"].includes(x.provider)&&x.sid).sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,30);
  const delivery=await Promise.all(logs.map(async x=>{
    const d=await signalwireStatusFor(id,x.sid);
    return {id:x.id,kind:x.kind,to:x.to,at:x.at,status:d?.status||x.status,error:d?.error||""};
  }));
  return {replies,delivery,unreviewed:rows.filter(r=>!reviews.has(r._id)).length,live:!!(sw?.live&&sw.approved&&sw.liveReady)};
}
export async function smsReview(me,body) {
  const c=await smsAdminClinic(me,body?.clinic),id=c.item.id;
  const event=typeof body?.event==="string"&&/^[a-f0-9]{64}$/.test(body.event)&&await store.get("smsInboundEvents",body.event);
  if(!event||event.clinic!==id)throw new HttpError(404,"Reply not found.");
  const now=new Date().toISOString(),actor=me.uid;
  if(body.action==="acknowledge") {
    if(!await store.get("smsReplyReviews",event._id)) {
      try{await store.commit([{coll:"smsReplyReviews",id:event._id,fields:{clinic:id,actor,at:now},createOnly:true}]);}
      catch(e){if(!await store.get("smsReplyReviews",event._id))throw e;}
    }
    return {reviewed:true};
  }
  if(body.action!=="resume"||body.confirmed!==true||body.carrierConfirmed!==true)throw new HttpError(400,"Verify renewed consent outside SMS and carrier opt-in before resuming.");
  const sw=messagingConfig(id);
  if(!sw?.ready)throw new HttpError(400,"Messaging is not configured.");
  // Only a verified, unique current chart phone (or designated staff test phone)
  // can be resumed. No phone-number similarity, auto-linking or client-supplied phone.
  const candidates=(await store.query("records",[["coll","patients"],["clinic",id]])).map(x=>JSON.parse(x.data)).filter(p=>e164(p.phone)&&smsContactId(id,p.phone)===event.contact);
  const isTest=body.patient==="staff-test"&&sw.testTo&&smsContactId(id,sw.testTo)===event.contact&&candidates.length===0;
  if(!isTest&&(candidates.length!==1||candidates[0].id!==body.patient||!canText(candidates[0])))throw new HttpError(409,"Verify the unique patient's current phone and chart consent before resuming.");
  const evidence=String(body.evidence||"").trim();
  if(evidence.length<10||evidence.length>250)throw new HttpError(400,"Document how renewed consent and carrier opt-in were verified (10–250 characters). Do not enter medical details.");
  const writes=[
    {coll:"smsResumes",id:event._id,fields:{clinic:id,actor,at:now,patient:body.patient,evidence},createOnly:true},
    {coll:"smsReplyReviews",id:event._id,fields:{clinic:id,actor,at:now}}
  ];
  // Resolve only this specific reviewed event. Other or newer replies remain
  // suppressed; concurrent callbacks cannot be overwritten by a review.
  if(!await store.get("smsResumes",event._id)){
    try{await store.commit(writes);}
    catch(e){if(!await store.get("smsResumes",event._id))throw e;}
  }
  return {reviewed:true,resolved:true};
}
export async function smsAdministrativeText(me,body) {
  const c=await smsAdminClinic(me,body?.clinic),id=c.item.id,sw=messagingConfig(id);
  if(!sw?.live||!sw.approved||!smsConfigured(id))throw new HttpError(400,"Live messaging is not enabled.");
  const p=await readRecord("patients",String(body?.patient||""));
  if(!p||p.clinic!==id)throw new HttpError(404,"Patient not found.");
  if(body.confirmed!==true||!canText(p.item))throw new HttpError(400,"Verify recipient and documented consent first.");
  if(await smsSuppressed(id,p.item.phone))throw new HttpError(409,"Texting paused for this number; review replies and consent.");
  const templates={
    "contact":name=>name+": Please call "+sw.helpPhone+" when convenient. Reply STOP to opt out.",
    "forms":name=>name+": Please complete the forms sent by our office. Contact "+sw.helpPhone+" for assistance. Reply STOP to opt out.",
    "consent-confirmation":name=>name+": You opted in to appointment and form reminders. Message frequency varies; message and data rates may apply. For help call "+sw.helpPhone+". Reply STOP to opt out."
  };
  if(!Object.hasOwn(templates,body.template))throw new HttpError(400,"Choose an administrative message template.");
  // A repeat click / HTTP retry cannot send the same request twice. An unclear
  // send remains claimed; staff check the provider log before trying again.
  const request=String(body.request||"");
  if(!/^[a-zA-Z0-9-]{16,80}$/.test(request))throw new HttpError(400,"Invalid send request.");
  const key=crypto.createHash("sha256").update(id+"|"+request).digest("hex");
  try{await store.commit([{coll:"smsSendClaims",id:key,fields:{clinic:id,patient:p.item.id,kind:body.template,at:new Date().toISOString(),actor:me.uid},createOnly:true}]);}
  catch(e){if(await store.get("smsSendClaims",key))throw new HttpError(409,"This send request was already attempted; verify the carrier log before retrying.");throw e;}
  const r=await textPatient(p,"staff:"+body.template,templates[body.template],{actor:me.uid});
  return {accepted:true,status:r.status};
}

// Staff: text the patient a no-login link to the follow-up questionnaire (and any waiting forms).
export async function smsFollowupLink(me, body) {
  if (me.kind === "patient") throw new HttpError(403, "Not allowed.");
  return createSignLink(me, { patient: body?.patient, sms: true, followup: true });
}
function zonedToUtc(date, time, tz) {
  const [y, m, d] = String(date).split("-").map(Number), [H, M] = String(time || "00:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, H || 0, M || 0);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess)).map(p => [p.type, p.value]));
  return guess - (Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute) - guess);
}
const localHour = tz => Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", hour: "2-digit" }).format(new Date()));
const niceDate = (date, time, tz, showTz) => new Intl.DateTimeFormat("en-US", { timeZone: showTz || tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...(showTz ? { timeZoneName: "short" } : {}) }).format(new Date(zonedToUtc(date, time, tz)));
const ZONES = ["America/Chicago", "America/New_York", "America/Denver", "America/Los_Angeles", "America/Phoenix", "America/Anchorage", "Pacific/Honolulu"];
const clinicTz = c => ZONES.includes(c?.scheduling?.timezone) ? c.scheduling.timezone : SMS_TZ;
const patientTz = (p, c) => ZONES.includes(p?.timeZone) ? p.timeZone : clinicTz(c);
// Staff resend of the telehealth join instructions: a link to the patient portal sign-in,
// where the patient joins the video visit. By email and/or text (texts only to patients OK to text).
// Clinic-configured telehealth prep reminder (e.g. have a recent BP, heart rate and weight ready).
export const TELEHEALTH_PREP_ITEMS = { bp: "a recent blood pressure", hr: "your heart rate (pulse)", weight: "your current weight", glucose: "a recent blood sugar reading", temp: "your temperature", spo2: "your oxygen level (if you have a pulse oximeter)", meds: "your current medications or pill bottles", ids: "your photo ID and insurance card" };
export const TELEHEALTH_PREP_DEFAULT = { on: true, items: ["weight", "bp", "hr"], custom: "" };
export function telehealthPrepLine(c) {
  const p = c?.telehealthPrep || TELEHEALTH_PREP_DEFAULT; if (!p.on) return "";
  const items = (Array.isArray(p.items) ? p.items : []).map(k => TELEHEALTH_PREP_ITEMS[k]).filter(Boolean);
  const custom = String(p.custom || "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
  const list = items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
  const asked = (Array.isArray(p.items) ? p.items : []).some(k => ["weight", "bp", "hr"].includes(k));
  return [items.length ? "Before your video visit, please have ready: " + list + "." : "", asked ? "You\u2019ll be asked to enter your weight, blood pressure and pulse when you open your visit link." : "", custom].filter(Boolean).join(" ");
}
export async function telehealthLink(me, body, {mailAvailable=mailConfigured,emailSender=sendMail}={}) {
  if (me.kind !== "staff" && me.kind !== "admin") throw new HttpError(403, "Not allowed.");
  const appt = await readRecord("appointments", String(body?.appointment || ""));
  if (!appt || (me.kind !== "admin" && appt.clinic !== me.clinic)) throw new HttpError(404, "Appointment not found.");
  const a = appt.item;
  if (a.mode !== "Telehealth") throw new HttpError(400, "This appointment isn't a telehealth visit.");
  if (["Cancelled", "No show", "Completed"].includes(a.status)) throw new HttpError(400, "This appointment is " + String(a.status).toLowerCase() + ".");
  const pat = await readRecord("patients", a.patient);
  if (!pat || pat.clinic !== appt.clinic) throw new HttpError(404, "Patient not found.");
  const clinic = await readRecord("clinics", pat.clinic);
  if (!clinic || clinic.item.access?.status === "Suspended") throw new HttpError(403, "This clinic is suspended.");
  const cname = clinic.item.messageName || clinic.item.name || "Your clinic";
  const tz = patientTz(pat.item, clinic.item), when = niceDate(a.date, a.time, clinicTz(clinic.item), tz);
  const via = ["email", "text", "both"].includes(body?.via) ? body.via : "both";
  const prep = telehealthPrepLine(clinic.item);
  // Direct join link for this one appointment: no portal sign-in. The token is in the URL
  // fragment (never sent to the server in page loads); only its hash is stored. The patient
  // confirms date of birth, and video opens only in the visit's time window.
  const { token, url, fields: linkFields } = await issueVisitLink(a, me);
  const out = { emailed: false, texted: false, problems: [] };
  // Amount due before the visit, for clinics that add it to their reminders.
  const [payMail, payText] = await Promise.all([via !== "text" ? reminderLine(a.id, "email") : null, via !== "email" ? reminderLine(a.id, "text") : null]);
  if (via !== "text") {
    const email = normEmail(pat.item.email);
    if (!emailOk(email)) out.problems.push("no valid email address on file");
    else if (!mailAvailable) out.problems.push("email isn't set up");
    else {
      const escH = x => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
      await emailSender({ to: email, fromName: cname, subject: "Your video visit \u2014 " + cname,
        text: "Your video visit with " + cname + " is " + when + "." + (prep ? "\n\n" + prep : "") + (payMail ? "\n\n" + payMail.text : "") + "\n\nAt visit time, open this link to join (you'll confirm your date of birth; no portal sign-in needed):\n" + url + "\n\nUse a phone or computer with a camera, in a private place. Please don't share this link. If it doesn't work, call the clinic.",
        html: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1d2b28"><p>Your video visit with ' + escH(cname) + ' is <strong>' + escH(when) + '</strong>.</p>'+(prep ? '<p><strong>' + escH(prep) + '</strong></p>' : "")+(payMail ? '<p>Amount due before your visit: <strong>' + escH(payMail.amount) + '</strong>. <a href="' + escH(payMail.url) + '">Pay securely</a></p>' : "")+'<p>At visit time, open the link below to join. You\u2019ll confirm your date of birth; no portal sign-in is needed.</p><p><a href="' + escH(url) + '" style="display:inline-block;background:#0f5f8c;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Join video visit</a></p><p style="color:#555">Use a phone or computer with a camera, in a private place. Please don\u2019t share this link. If it doesn\u2019t work, call the clinic.</p></div>' });
      out.emailed = true;
    }
  }
  if (via !== "email") {
    if (!canText(pat.item)) out.problems.push(pat.item.smsOptOut ? "patient opted out of texts" : pat.item.smsConsent !== "Yes" ? "patient isn't marked OK to text" : !e164(pat.item.phone) ? "no valid mobile number" : SENDER_WHY);
    else {
      try { await textPatient(pat, "telehealth-link", c => fitText(c + ": Your video visit is " + when + ".", prep, " At visit time, tap to join (confirm your date of birth): " + url + (payText ? " " + payText.text : "") + " Reply STOP to opt out."), { appointment: a.id }); out.texted = true; }
      catch (e) { out.problems.push(e.message || "text failed"); }
    }
  }
  const at = new Date().toISOString(), aid = "th-link-" + crypto.randomBytes(6).toString("hex");
  const entry = { id: aid, clinic: appt.clinic, time: at, role: me.role || "Staff", msg: "Telehealth join link sent to " + (pat.item.name || "patient") + " for " + a.date + " " + (a.time || "") + " (" + [out.emailed && "email", out.texted && "text"].filter(Boolean).join(" + ") + (out.problems.length ? "; not sent: " + out.problems.join(", ") : "") + ")" };
  await store.commit([{ coll: "records", id: docId("audit", aid), fields: { coll: "audit", rid: aid, clinic: appt.clinic, patient: "", data: JSON.stringify(entry), updatedAt: at, updatedBy: me.uid || "staff" } }]);
  // A link that reached no one is withdrawn straight away.
  if (!out.emailed && !out.texted) await store.commit([{ coll: "telehealthVisitLinks", id: tokenId(token), fields: { ...linkFields, revoked: "unsent" } }]);
  if (!out.emailed && !out.texted) throw new HttpError(400, "Nothing was sent: " + out.problems.join("; ") + ".");
  return out;
}
export { readRecord, normEmail, emailOk, canText, textPatient, publicLimit, niceDate, clinicTz, patientTz, SITE };
// Patient side of a direct video visit link: checks the link and date of birth (5 tries),
// and returns the appointment it is bound to. The video grant itself comes from telehealthApi.
const VISIT_LINK_DAYS = 14;
// Texts are cut at 640 characters. Visit prep gives way first, so links always arrive whole.
const fitText = (start, prep, end) => start + (prep && (start + " " + prep + end).length <= 600 ? " " + prep : "") + end;
export async function issueVisitLink(a, me) {
  const token = crypto.randomBytes(24).toString("base64url"), url = SITE + "/visit#" + token;
  const fields = { appointment: a.id, clinic: a.clinic, patient: a.patient, createdAt: new Date().toISOString(), createdBy: me?.uid || "staff", expiresAt: new Date(Date.now() + VISIT_LINK_DAYS * 864e5).toISOString(), attempts: "0" };
  await store.commit([{ coll: "telehealthVisitLinks", id: tokenId(token), fields }]);
  return { token, url, fields };
}
// Authorized video status/check polling runs every ten seconds. Do not charge
// successful media checks against the public form/DOB attempt limit.
const visitPollHits=new Map();
function visitPollLimit(key){
  const now=Date.now(),recent=(visitPollHits.get(key)||[]).filter(t=>now-t<3600_000);
  if(recent.length>=720)throw new HttpError(429,"Too many video checks. Try again later.");
  recent.push(now);visitPollHits.set(key,recent);
  if(visitPollHits.size>5000){for(const [k,v] of visitPollHits)if(!v.some(t=>now-t<3600_000))visitPollHits.delete(k);if(visitPollHits.size>5000)visitPollHits.delete(visitPollHits.keys().next().value)}
}
export async function checkVisitLink(body, ip, action="open") {
  const polling=["status","check"].includes(action);
  if(!polling)publicLimit(ip || "unknown");
  const errorKey="video-poll-error:"+String(ip||"unknown");
  if(polling)publicLimit(errorKey,false);
  const failed=()=>{if(polling)publicLimit(errorKey)};
  const token = body?.link;
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{24,100}$/.test(token)) {failed();throw new HttpError(404, "This video visit link isn\u2019t valid.");}
  const id = tokenId(token), link = await store.get("telehealthVisitLinks", id);
  if (!link || link.revoked || link.expiresAt < new Date().toISOString()) {failed();throw new HttpError(404, "This video visit link has expired or isn\u2019t valid. Contact your clinic for a new one.");}
  if (Number(link.attempts || 0) >= LINK_MAX_TRIES) {failed();throw new HttpError(423, "This link is locked after too many attempts. Contact your clinic for a new one.");}
  const [pat, appt, clinic] = await Promise.all([readRecord("patients", link.patient), readRecord("appointments", link.appointment), readRecord("clinics", link.clinic)]);
  if (!pat || pat.clinic !== link.clinic || !appt || appt.clinic !== link.clinic || appt.item.patient !== link.patient) {failed();throw new HttpError(404, "This video visit link isn\u2019t valid.");}
  if (!clinic || clinic.item.access?.status === "Suspended") {failed();throw new HttpError(403, "This clinic is unavailable. Contact your clinic for assistance.");}
  const dob = String(body?.dob || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || dob !== pat.item.dob) {
    failed();
    const fields = Object.fromEntries(Object.entries(link).filter(([k]) => k !== "_id"));
    await store.commit([{ coll: "telehealthVisitLinks", id, fields: { ...fields, attempts: String(Number(link.attempts || 0) + 1) } }]);
    const left = LINK_MAX_TRIES - Number(link.attempts || 0) - 1;
    throw new HttpError(403, left > 0 ? "That date of birth doesn\u2019t match our records. " + left + " attempt" + (left === 1 ? "" : "s") + " left." : "This link is now locked. Contact your clinic for a new one.");
  }
  if(polling)visitPollLimit(id);
  const tz = patientTz(pat.item, clinic.item);
  return {
    me: { uid: "visit-link-" + id.slice(0, 16), kind: "patient", clinic: link.clinic, recordId: link.patient, role: "Patient", viaVisitLink: true },
    appointment: appt.item.id,
    link: { patient: link.patient, clinic: link.clinic },
    insuranceCard: insuranceCardInfo(pat.item),
    vitals: visitVitalsInfo(pat.item, appt.item.id),
    info: { clinic: clinic.item.messageName || clinic.item.name || "Your clinic", colors: clinic.item.colorTheme || "", firstName: String(pat.item.name || "").split(/\s+/)[0], when: niceDate(appt.item.date, appt.item.time, clinicTz(clinic.item), tz), status: appt.item.status }
  };
}

// Scheduler-only automatic join reminders. Enable explicitly, per clinic, after
// verifying production mail/SMS credentials and patient messaging policy.
export async function runTelehealthReminders({now=Date.now(),videoAvailable,env=process.env,mailAvailable=mailConfigured,emailSender=sendMail,appointmentIds=null,sameDayBooking=false}={}) {
  const clinics=new Set(String(env.EDGE_TELEHEALTH_REMINDER_CLINICS||"").split(",").map(x=>x.trim()).filter(Boolean));
  const channels=new Set(String(env.EDGE_TELEHEALTH_REMINDER_CHANNELS||"").split(",").map(x=>x.trim()));
  if(!clinics.size||!channels.size||typeof videoAvailable!=="function")return {skipped:"not enabled"};
  const from=new Date(now-864e5).toISOString().slice(0,10),through=new Date(now+2*864e5).toISOString().slice(0,10);
  const rows=Array.isArray(appointmentIds)?(await Promise.all([...new Set(appointmentIds)].map(id=>store.get("records",docId("appointments",id))))).filter(Boolean):await store.query("records",[["coll","appointments"]]);
  const appointments=rows.map(r=>JSON.parse(r.data)).filter(a=>clinics.has(a.clinic)&&a.mode==="Telehealth"&&a.patient&&a.date>=from&&a.date<=through);
  const lookup=async id=>{
    const appt=await readRecord("appointments",id),a=appt?.item;
    if(!a||!clinics.has(a.clinic)||a.mode!=="Telehealth")return null;
    const [pat,clinic]=await Promise.all([readRecord("patients",a.patient),readRecord("clinics",a.clinic)]);
    if(!pat||pat.clinic!==a.clinic||!clinic||clinic.item.access?.status==="Suspended")return null;
    return {a,pat,clinic,clinicZone:clinicTz(clinic.item),patientZone:patientTz(pat.item,clinic.item)};
  };
  return dispatchVisitReminders({store,appointments,lookup,now,sameDayBooking,
    allowed:async ({a,pat},via)=>channels.has(via)&&(via==="email"?mailAvailable&&emailOk(normEmail(pat.item.email)):smsConfigured(a.clinic)&&canText(pat.item))&&await videoAvailable(a.clinic,a.patient),
    deliver:async ({a},via)=>telehealthLink({kind:"admin",uid:"telehealth-reminder",role:"Automated reminder"},{appointment:a.id,via},{mailAvailable,emailSender})
  });
}

// The booking is already committed. Transport failures must not make the UI
// report a failed booking (and cause a duplicate appointment on retry).
async function sendSameDayBookingReminders(appointmentIds,options) {
  try{await runTelehealthReminders({...options,appointmentIds,sameDayBooking:true})}
  catch{console.error("same-day telehealth reminder dispatch failed; review logs and use manual resend if needed")}
}

// Appointment reminder texts. Runs on the hourly staff sign-in sweep and from the
// scheduler. Sends between 8 AM and 8 PM clinic time, once per appointment.
let lastSmsSweep = 0;
export async function runSmsReminders(force) {
  if (!smsAnyConfigured()) return { skipped: "not configured" };
  if (!force && Date.now() - lastSmsSweep < 3600_000) return { skipped: true };
  lastSmsSweep = Date.now();
  const clinics = Object.fromEntries((await store.query("records", [["coll", "clinics"]])).map(d => { const c = JSON.parse(d.data); return [c.id, c]; }));
  const today = new Date().toISOString().slice(0, 10), until = new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 10);
  const appts = (await store.query("records", [["coll", "appointments"]])).map(d => JSON.parse(d.data))
    .filter(a => a.patient && a.date >= today && a.date <= until && !["Cancelled", "No show", "Completed", "Checked in", "In room"].includes(a.status));
  const sentFor = new Set((await store.query("records", [["coll", "smsLog"]])).map(d => JSON.parse(d.data)).filter(x => x.kind === "reminder" && x.status !== "failed").map(x => x.appointment));
  let sent = 0, failed = 0;
  for (const a of appts) {
    const c = clinics[a.clinic], cfg = c?.sms || {};
    if (!c || !smsConfigured(a.clinic) || c.access?.status === "Suspended" || !cfg.reminders || sentFor.has(a.id)) continue;
    const ctz = clinicTz(c), start = zonedToUtc(a.date, a.time, ctz), hrs = Number(cfg.hoursBefore) || 24, now = Date.now();
    if (now < start - hrs * 3600_000 || now > start - 2 * 3600_000) continue;
    const pat = await readRecord("patients", a.patient);
    if (!pat || pat.clinic !== a.clinic || !canText(pat.item)) continue;
    const ptz = patientTz(pat.item, c), lh = localHour(ptz);
    if (lh < 8 || lh >= 20) continue; // quiet hours in the patient's own time zone
    if(await smsSuppressed(a.clinic,pat.item.phone))continue;
    if(messagingConfig(a.clinic)?.live) {
      const claim=crypto.createHash("sha256").update(a.clinic+"|reminder|"+a.id).digest("hex");
      try { await store.commit([{coll:"smsSendClaims",id:claim,fields:{clinic:a.clinic,patient:a.patient,appointment:a.id,kind:"reminder",at:new Date().toISOString()},createOnly:true}]); }
      catch(e) { if(await store.get("smsSendClaims",claim))continue; throw e; }
    }
    try {
      let formsLine = "";
      if (cfg.formLinks !== false && ((await pendingFor(pat.item.id, pat.clinic)).length || historyDue(pat.item, await intakeKindFor(pat)) && isInitial(a) || await followupDue(pat))) {
        const token = crypto.randomBytes(24).toString("base64url"), expiresAt = new Date(now + LINK_DAYS * 864e5).toISOString();
        await store.commit([{ coll: "signLinks", id: tokenId(token), fields: { patient: pat.item.id, clinic: pat.clinic, createdBy: "sms:reminder", createdAt: new Date().toISOString(), expiresAt, attempts: "0" } }]);
        formsLine = " Please complete your forms before the visit: " + SITE + "/sign/" + token;
      }
      const when = niceDate(a.date, a.time, ctz, ptz), phone = c?.phone ? " Call " + c.phone + " to reschedule." : "", pay = await reminderLine(a.id, "text");
      await textPatient(pat, "reminder", cname => fitText(cname + ": reminder of your appointment on " + when + (a.mode === "Telehealth" ? " (video visit)" : "") + ".", a.mode === "Telehealth" ? telehealthPrepLine(c) : "", phone + formsLine + (pay ? " " + pay.text : "") + " Reply STOP to opt out."), { appointment: a.id });
      sent++;
    } catch (e) { failed++; console.error("sms reminder failed; review secured messaging log"); }
  }
  return { sent, failed };
}

// ---- New-patient packet: consent forms + health history ----
const isPacketForm = f => f.packet === true || (f.packet === undefined && f.category === "Consent" && /consent to treat/i.test(f.title || ""));
const REMIND_EVERY_MS = 24 * 3600_000, REMIND_MAX = 5, REMIND_DAYS_AHEAD = 21;
async function ensurePacket(pat) {
  const clinic = pat.clinic, pid = pat.item.id;
  const active = await readRecord("clinics", clinic);
  if (!active || active.item.access?.status === "Suspended") throw new HttpError(403, "This clinic is suspended.");
  let forms = [...await store.query("records", [["coll", "formTemplates"], ["clinic", clinic]]), ...await store.query("records", [["coll", "formTemplates"], ["clinic", "__all__"]])]
    .map(d => JSON.parse(d.data)).filter(f => f.status !== "Archived" && f.status !== "Retired" && isPacketForm(f));
  // Psychiatric and primary care patients sign their own consent (when the clinic has it) in place of the general consent to treat.
  const kind = await intakeKindFor(pat), hasOwnConsent = !!kind && forms.some(f => f.packetFor === kind);
  forms = forms.filter(f => f.packetFor ? f.packetFor === kind : !(hasOwnConsent && f.packet !== true));
  // A clinic's own consent in the packet takes the place of the organization-wide general consent to treat.
  if (forms.some(f => f.clinic === clinic && f.packet === true && f.category === "Consent")) forms = forms.filter(f => !(f.clinic === "__all__" && f.packet === undefined && f.category === "Consent"));
  const reqs = (await store.query("records", [["coll", "signRequests"], ["patient", pid]])).map(d => JSON.parse(d.data));
  const signed = (await store.query("records", [["coll", "signedForms"], ["patient", pid]])).map(d => JSON.parse(d.data));
  const now = new Date().toISOString(), writes = [], created = [];
  for (const f of forms) {
    if (signed.some(x => x.formId === f.id) || reqs.some(x => x.formId === f.id && x.status === "Pending")) continue;
    const r = { id: "sr-" + crypto.randomBytes(6).toString("hex"), clinic, patient: pid, formId: f.id, title: f.title, category: f.category, version: f.version || "", kind: f.kind, body: f.kind === "text" ? f.body : undefined, file: f.kind === "file" ? f.file : undefined, status: "Pending", requestedAt: now, requestedBy: "New-patient packet", packet: true };
    created.push(r);
    writes.push({ coll: "records", id: docId("signRequests", r.id), fields: { coll: "signRequests", rid: r.id, clinic, patient: pid, data: JSON.stringify(r), updatedAt: now, updatedBy: "packet" } });
  }
  if (writes.length) await store.commit(writes);
  const pending = reqs.filter(x => x.status === "Pending").length + created.length;
  return { created, pending, needsHistory: historyDue(pat.item, kind), historyTitle: INTAKE_MODS[kind].title };
}
async function emailPacketLink(pat, reason) {
  const clinic = await readRecord("clinics", pat.clinic);
  if (!clinic || clinic.item.access?.status === "Suspended") return false;
  const email = normEmail(pat.item.email);
  if (!emailOk(email)) return false;
  const token = crypto.randomBytes(24).toString("base64url");
  const now = new Date(), expiresAt = new Date(now.getTime() + LINK_DAYS * 864e5).toISOString();
  await store.commit([{ coll: "signLinks", id: tokenId(token), fields: { patient: pat.item.id, clinic: pat.clinic, createdBy: "packet:" + reason, createdAt: now.toISOString(), expiresAt, attempts: "0" } }]);
  const url = SITE + "/sign/" + token, cname = clinic.item.messageName || clinic.item.name || "Your clinic";
  const escH = x => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const lead = reason === "reminder" ? "Reminder: please complete your new-patient forms before your visit with " + cname + "." : reason === "registration" ? "Thank you for registering with " + cname + ". You haven\u2019t booked a visit yet. Please complete your new-patient forms, and " + (clinic.item.booking?.enabled !== false && clinic.item.booking?.slug && startPolicy(clinic.item).newPatients === "register" && startPolicy(clinic.item).existingPatients === "book" ? "book online or " : "") + "call us" + (clinic.item.phone ? " at " + clinic.item.phone : "") + " to schedule." : "Thank you for scheduling with " + cname + ". Please complete your new-patient forms before your visit.";
  await sendMail({ to: email, fromName: cname, subject: (reason === "reminder" ? "Reminder: " : "") + "Complete your new-patient forms \u2014 " + cname,
    text: lead + " It takes about 10 minutes: sign the consent form, then answer the health history questions. No account or password is needed.\n\nOpen this secure link and enter your date of birth to begin:\n" + url + "\n\nThe link expires in " + LINK_DAYS + " days. If you have questions, contact your clinic.",
    html: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1d2b28"><p>' + escH(lead) + '</p><p>It takes about 10 minutes: sign the consent form, then answer the health history questions. No account or password is needed.</p><p><a href="' + url + '" style="background:#14604f;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;display:inline-block">Complete my forms</a></p><p style="font-size:13px;color:#5b6f6a">You\u2019ll be asked for your date of birth to confirm it\u2019s you. The link expires in ' + LINK_DAYS + ' days. If you have questions, contact your clinic.</p></div>' });
  const rid = pat.item.id, prev = await store.get("packetReminders", rid);
  await store.commit([{ coll: "packetReminders", id: rid, fields: { patient: rid, clinic: pat.clinic, lastSent: now.toISOString(), count: String(Number(prev?.count || 0) + 1), lastReason: reason } }]);
  return true;
}
// Called right after a patient books online (or by staff): creates the packet and emails a link.
export async function startPacket(me, body) {
  const pid = me.kind === "patient" ? me.recordId : String(body?.patient || "");
  const pat = await readRecord("patients", pid);
  if (!pat || (me.kind !== "admin" && pat.clinic !== me.clinic)) throw new HttpError(404, "Patient not found.");
  const res = await ensurePacket(pat);
  let emailed = false;
  if ((res.pending || res.needsHistory) && body?.email !== false) {
    const prev = await store.get("packetReminders", pid);
    if (!prev || Date.now() - Date.parse(prev.lastSent) > 3600_000) emailed = await emailPacketLink(pat, "booking").catch(() => false);
  }
  return { requests: res.created, pending: res.pending, needsHistory: res.needsHistory, historyTitle: res.historyTitle, emailed };
}
// People who registered online but left without booking get their forms once, after the booking window closes.
async function sendRegistrationForms() {
  const at = new Date().toISOString(); let sent = 0;
  for (const r of await store.query("registrationLinks", [["status", "open"]])) {
    if (r.expiresAt > at) continue;
    const close = status => store.commit([{ coll: "registrationLinks", id: r._id, fields: { ...Object.fromEntries(Object.entries(r).filter(([k]) => k !== "_id")), status } }]);
    try {
      const pat = await readRecord("patients", r.patient);
      // A match to an existing chart is left to staff. Old or already scheduled registrations are closed without a message.
      if (r.matched === "yes" || !pat || pat.clinic !== r.clinic || Date.now() - Date.parse(r.createdAt) > 7 * 864e5 || (await upcomingAppts(r.patient, r.clinic)).length) { await close("closed"); continue; }
      await close("followed-up");
      const res = await ensurePacket(pat);
      if (!res.pending && !res.needsHistory) continue;
      if (await emailPacketLink(pat, "registration").catch(e => { console.error("registration forms", e.message); return false; })) {
        sent++;
        const t = await readRecord("tasks", r.task);
        if (t && !["Completed", "Cancelled"].includes(t.item.status)) { t.item.updatedAt = at; t.item.events = [...(t.item.events || []), { at, by: "Online registration", text: "No visit booked. New-patient forms emailed." }]; await store.commit([recordWrite("tasks", t.item, r.patient, "online-registration")]); }
      }
    } catch (e) { console.error("registration follow-up", e.message); }
  }
  return sent;
}
// Daily sweep: remind patients with an upcoming visit whose packet is not complete.
let lastSweep = 0;
export async function runPacketReminders(force) {
  if (!force && Date.now() - lastSweep < 3600_000) return { skipped: true };
  lastSweep = Date.now();
  await sendRegistrationForms().catch(e => console.error("registration forms", e.message));
  const today = new Date().toISOString().slice(0, 10), until = new Date(Date.now() + REMIND_DAYS_AHEAD * 864e5).toISOString().slice(0, 10);
  const appts = (await store.query("records", [["coll", "appointments"]])).map(d => JSON.parse(d.data))
    .filter(a => a.patient && a.date >= today && a.date <= until && !["Cancelled", "No show", "Completed", "Checked in", "In room"].includes(a.status));
  let sent = 0;
  for (const pid of [...new Set(appts.map(a => a.patient))]) {
    try {
      const prev = await store.get("packetReminders", pid);
      if (prev && (Date.now() - Date.parse(prev.lastSent) < REMIND_EVERY_MS || Number(prev.count || 0) >= REMIND_MAX + 1)) continue;
      const pat = await readRecord("patients", pid);
      if (!pat) continue;
      const clinic = await readRecord("clinics", pat.clinic);
      if (!clinic || clinic.item.access?.status === "Suspended") continue;
      const ac=await clinicAutomationConfig(pat.clinic);
      if(process.env.EDGE_CLINIC_AUTOMATIONS_DELIVERY==="true"&&ac.enabled&&ac.rules.intake.enabled)continue; // optional replacement window, no parallel sends
      const res = await ensurePacket(pat);
      if (!res.pending && !res.needsHistory) continue;
      if (await emailPacketLink(pat, "reminder")) sent++;
    } catch (e) { console.error("packet reminder failed", pid, e.message); }
  }
  return { sent };
}

// Email the patient that forms are waiting in the portal (staff action).
const notifyTimes = new Map();
export async function notifySignRequests(me, body) {
  if (me.kind === "patient") throw new HttpError(403, "Not allowed.");
  const pat = await readRecord("patients", String(body?.patient || ""));
  if (!pat || (me.kind === "staff" && pat.clinic !== me.clinic)) throw new HttpError(404, "Patient not found.");
  const email = normEmail(pat.item.email);
  if (!emailOk(email)) throw new HttpError(400, "This patient has no email address on file.");
  if (pat.item.portalAccess?.status !== "Enabled") throw new HttpError(400, "Turn on patient portal access first so the patient can sign online.");
  const now = Date.now(), t = (notifyTimes.get(pat.item.id) || []).filter(x => now - x < 3600_000);
  if (t.length >= 5) throw new HttpError(429, "Too many emails to this patient. Try again later.");
  t.push(now); notifyTimes.set(pat.item.id, t);
  const clinic = await readRecord("clinics", pat.clinic);
  const cname = clinic?.item?.messageName || clinic?.item?.name || "Your clinic", link = SITE + "/patient-sign-in";
  const escH = x => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  await sendMail({ to: email, fromName: cname, subject: "Forms to review and sign — " + cname,
    text: cname + " has sent you forms to review and sign.\n\nSign in to your patient portal to review and sign them:\n" + link + "\n\nIf you have questions, contact your clinic.",
    html: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1d2b28"><p>' + escH(cname) + ' has sent you forms to review and sign.</p><p><a href="' + link + '" style="background:#14604f;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;display:inline-block">Review and sign</a></p><p style="font-size:13px;color:#5b6f6a">Or open ' + escH(link) + ' and sign in to your patient portal. If you have questions, contact your clinic.</p></div>' });
  return { sent: true };
}

async function issueQuestionnaireLink(p,a,clinic,tools,me) {
  const token=crypto.randomBytes(24).toString("base64url");
  await store.commit([{coll:"screeningLinks",id:tokenId(token),createOnly:true,fields:{
    clinic,patient:p.id,appointment:a.id,tools:JSON.stringify(tools),
    createdBy:me.uid||me.recordId||"staff",createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+LINK_DAYS*864e5).toISOString()
  }}]);
  return SITE.replace(/\/$/,"")+"/questionnaires#"+token;
}
async function questionnaireLinkContext(body,ip) {
  publicLimit(ip||"unknown");
  const token=body?.token;
  const invalid=()=>new HttpError(404,"This questionnaire link is no longer available. Contact your clinic for a new link.");
  if(typeof token!=="string"||!/^[A-Za-z0-9_-]{32}$/.test(token))throw invalid();
  const id=tokenId(token),link=await store.get("screeningLinks",id);
  if(!link||!(Date.parse(link.expiresAt)>Date.now()))throw invalid();
  const failures=await store.query("screeningLinkAttempts",[["link",id]]);
  if(failures.length>=LINK_MAX_TRIES)throw new HttpError(423,"This link is locked. Contact your clinic for a new link.");
  const [pat,ap,clinic]=await Promise.all([readRecord("patients",link.patient),readRecord("appointments",link.appointment),readRecord("clinics",link.clinic)]);
  if(!pat||!ap||!clinic||pat.clinic!==link.clinic||ap.clinic!==link.clinic||ap.item.patient!==pat.item.id||clinic.item.access?.status==="Suspended")throw invalid();
  const a=ap.item, p=pat.item;
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:clinicTz(clinic.item),year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(x=>[x.type,x.value]));
  const today=parts.year+"-"+parts.month+"-"+parts.day;
  if(!["Scheduled","Checked in","In room"].includes(a.status)||a.date<today)throw invalid();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(body?.dob||""))||body.dob!==p.dob){
    // Fixed create-only slots count attempts across Cloud Run instances.
    for(let n=failures.length;n<LINK_MAX_TRIES;n++){
      try{await store.commit([{coll:"screeningLinkAttempts",id:id+"-"+n,createOnly:true,fields:{link:id,at:new Date().toISOString()}}]);break;}
      catch(e){if(!await store.get("screeningLinkAttempts",id+"-"+n))throw e;}
    }
    throw new HttpError(403,"Date of birth does not match. Check your entry or contact the clinic.");
  }
  const templates=(await store.query("records",[["clinic",link.clinic],["coll","templates"]])).map(d=>JSON.parse(d.data));
  const catalog=createQuestionnaireCatalog(templates,link.clinic);
  const allowed=new Set(JSON.parse(link.tools));
  const pending=pendingPatientQuestionnaires(a,p,clinic.item,templates).filter(k=>allowed.has(k)&&catalog.keys.includes(k));
  return {link,pat,a,today,catalog,pending,colors:clinic.item.colorTheme||""};
}
export async function openQuestionnaireLink(body,ip){
  const {catalog,pending,colors}=await questionnaireLinkContext(body,ip);
  return {colors,questionnaires:pending.map(k=>catalog.get(k))};
}
export async function submitQuestionnaireLink(body,ip){
  const {link,pat,a,today,catalog,pending}=await questionnaireLinkContext(body,ip);
  const kind=body?.kind,form=typeof kind==="string"&&pending.includes(kind)?catalog.get(kind):null;
  if(!form)throw new HttpError(409,"This questionnaire is no longer outstanding. Reopen the link.");
  if(body.version!==form.version)throw new HttpError(409,"The questionnaire changed. Reopen the link for the current version.");
  const outcome=catalog.score(kind,body.answers);
  if(!outcome)throw new HttpError(400,"Complete the required responses before submitting.");
  const id=tokenId(JSON.stringify([link.clinic,link.patient,a.id,kind]));
  const at=new Date().toISOString(),r={...outcome,id,kind,version:outcome.version||(kind==="cssrs"?"Recent Self-Report":"Standard 2-week"),patient:pat.item.id,appointment:a.id,encounter:"",source:"Patient questionnaire link",at,date:today,review:null};
  try{await store.commit([{coll:"screeningSubmissions",id,createOnly:true,fields:{clinic:link.clinic,patient:link.patient,appointment:a.id,data:JSON.stringify(r),createdAt:at}}]);}
  catch(e){if(await store.get("screeningSubmissions",id))throw new HttpError(409,"This questionnaire has already been received. Reopen the link.");throw e;}
  return {saved:true,needsFollowup:!!r.flag,remaining:pending.filter(k=>k!==kind).map(k=>catalog.get(k))};
}

 // Explicit staff-triggered notification: only a private appointment-specific
 // questionnaire link is sent. No patient portal permissions are changed.
function pendingPatientQuestionnaires(a, p, clinic, templates) {
  const standardKeys = new Set(["phq", "phq2", "gad", "cssrs", "pcl5", "auditc", "dast10", "asrs", "mdq", "aestheticsIntake"]);
  const alias = new Map(); const active = new Set(standardKeys);
  for (const t of templates) {
    if (t.kind !== "screen" || t.clinic !== clinic.id) continue;
    const key = "x_" + t.id;
    if (standardKeys.has(t.standard)) alias.set(key, t.standard);
    else if (!t.retired && Array.isArray(t.items) && t.items.length && Array.isArray(t.options) && t.options.length) active.add(key);
  }
  const type = (clinic.scheduling?.types || []).find(t => t.id === a.typeId || t.name === a.type);
  const list = Array.isArray(a.screeners) ? a.screeners : type?.screeners || [];
  const norm = k => alias.get(k) || k;
  const done = new Set((p.screenings || []).filter(r => r.appointment === a.id).map(r => norm(r.kind)));
  return [...new Set(list.map(norm))].filter(k => active.has(k) && !done.has(k));
}
export async function notifyScreeningAssignment(me, body) {
  if (me.kind !== "admin" && me.kind !== "staff") throw new HttpError(403, "Not allowed.");
  if (me.kind === "staff" && !["Subadministrator", "Clinician", "Supervisor", "General supervisor", "Nurse", "Front desk"].includes(me.role)) {
    const staff = await readRecord("staff", me.recordId);
    if (staff?.clinic !== me.clinic || !staff.item.access?.grants?.includes("schedule")) throw new HttpError(403, "Scheduling access is required.");
  }
  const channel = body?.channel === undefined ? "email" : body.channel;
  if (!["email", "sms"].includes(channel)) throw new HttpError(400, "Choose email or SMS.");
  const ap = await readRecord("appointments", String(body?.appointment || ""));
  if (!ap || me.kind === "staff" && ap.clinic !== me.clinic) throw new HttpError(404, "Appointment not found.");
  const a = ap.item;
  if (body?.patient !== undefined && a.patient !== body.patient) throw new HttpError(409, "The appointment patient changed. Reopen the appointment before sending.");
  const [pat, clinic] = await Promise.all([readRecord("patients", a.patient), readRecord("clinics", ap.clinic)]);
  if (!pat || !clinic || pat.clinic !== ap.clinic || clinic.item.access?.status === "Suspended") throw new HttpError(404, "Appointment not found.");
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {timeZone:clinicTz(clinic.item),year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(p=>[p.type,p.value]));
  const today = parts.year+"-"+parts.month+"-"+parts.day;
  if (!["Scheduled", "Checked in", "In room"].includes(a.status) || a.date < today) throw new HttpError(400, "This visit is not eligible for patient questionnaires.");
  const p = pat.item, email = normEmail(p.email);
  if (channel === "email" && !emailOk(email)) throw new HttpError(400, "This patient has no email address on file.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.dob||""))) throw new HttpError(400, "Add the patient’s date of birth before sending a private questionnaire link.");
  const templates = (await store.query("records", [["clinic", ap.clinic], ["coll", "templates"]])).map(d => JSON.parse(d.data));
  const outstanding = pendingPatientQuestionnaires(a, p, clinic.item, templates);
  if (!outstanding.length) throw new HttpError(400, "No assigned questionnaires are outstanding.");
  if (body?.tools !== undefined && (!Array.isArray(body.tools) || body.tools.some(k => typeof k !== "string") || JSON.stringify([...new Set(body.tools)].sort()) !== JSON.stringify([...outstanding].sort()))) throw new HttpError(409, "Questionnaire assignments changed or have not been saved yet. Reopen the appointment before sending.");
  if (channel === "email" && !mailConfigured) throw new HttpError(503, "Email delivery is not configured for the EHR.");
  if (channel === "sms") {
    if (!smsConfigured(ap.clinic)) throw new HttpError(503, "Text messaging isn't connected yet.");
    if (p.smsConsent !== "Yes") throw new HttpError(400, "This patient isn't marked OK to text.");
    if (p.smsOptOut) throw new HttpError(400, "This patient has opted out of text messages.");
    if (!e164(p.phone)) throw new HttpError(400, "This patient has no valid mobile number on file.");
  }
  const now = Date.now(), recent = (notifyTimes.get(p.id) || []).filter(x => now - x < 3600_000);
  if (recent.length >= 5) throw new HttpError(429, "Too many questionnaire notifications to this patient. Try again later.");
  recent.push(now); notifyTimes.set(p.id, recent);
  const link = await issueQuestionnaireLink(p,a,ap.clinic,outstanding,me);
  if (channel === "sms") {
    const result = await textPatient(pat, "questionnaire", () => "Please complete your pre-visit questionnaires using this private link: " + link + " Reply STOP to opt out.", { appointment: a.id });
    return {sent: true, channel, status: result.status || "queued"};
  }
  const safeLink = link.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const cname = clinic.item.messageName || clinic.item.name || "Your clinic", safeName = cname.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  await sendMail({to: email, fromName: cname, subject: "Please complete your pre-visit questionnaires — " + cname.replace(/[\r\n]+/g, " "),
    text: cname + " has assigned questionnaires for your upcoming visit. Open the private link and verify your date of birth. No patient portal account is needed.\n\n" + link + "\n\nIf you have questions, contact your clinic.",
    html: '<p>'+safeName+' has assigned questionnaires for your upcoming visit.</p><p><a href="'+safeLink+'">Complete questionnaires</a>. Verify your date of birth to continue. No patient portal account is needed.</p><p>If you have questions, contact your clinic.</p>'});
  return {sent:true, channel};
}

export { HttpError };

// Reuse approved clinic transport policies; generic rescheduling/outreach messages
// contain no health details. Delivery is gated separately from configuring rules.
export function clinicAutomationDeps({deliverEnabled=process.env.EDGE_CLINIC_AUTOMATIONS_DELIVERY==="true"}={}){
 const uniqueContact=async(c,p,via)=>{
   const k=via==="email"?normEmail(p.email):e164(p.phone);
   if(!k)return false;
   const matches=(await store.query("records",[["coll","patients"],["clinic",c.id]])).map(d=>JSON.parse(d.data)).filter(x=>(via==="email"?normEmail(x.email):e164(x.phone))===k&&!x.mergedInto);
   return matches.length===1&&matches[0].id===p.id;
 };
 const slotAvailable=async(c,a,now)=>{
  const s=await bookableSched(c),type=BC.onlineTypes(s).find(x=>x.id===a.typeId);
  return !!(type&&BC.slots(s,await busyFor(c.id),a.date,type.id,a.provider||"",now,a.mode).some(x=>x.time===a.time));
 };
 const intakeDue=async(c,p,a)=>{
  const pat=await readRecord("patients",p.id);if(!pat||pat.clinic!==c.id||pat.item.packetSkip)return false;
  const prev=await store.get("packetReminders",p.id);
  if(prev&&(Date.now()-Date.parse(prev.lastSent)<24*3600e3||Number(prev.count||0)>=REMIND_MAX+1))return false;
  return (await pendingFor(p.id,c.id)).length>0||isInitial(a)&&historyDue(pat.item,await intakeKindFor(pat));
 };
 const deliver=async(kind,c,p,a,channel)=>{
   if(!deliverEnabled)return {sent:false};
   const pat=await readRecord("patients",p.id);if(!pat||pat.clinic!==c.id)return {sent:false};
   if(hourForAutomation(patientTz(p,c))<8||hourForAutomation(patientTz(p,c))>=20)return {sent:false};
   if(kind==="intake"){if(!await intakeDue(c,p,a))return {sent:false,complete:true};const packet=await ensurePacket(pat);if(!packet.pending&&!packet.needsHistory)return {sent:false,complete:true};}
   const channels=channel==="both"?["email","text"]:[channel],result=[];
   const booking=c.booking?.enabled!==false&&c.booking?.slug&&c.scheduling?.online&&startPolicy(c).existingPatients==="book"?SITE+"/book/"+encodeURIComponent(c.booking.slug):p.portalAccess?.status==="Enabled"?SITE+"/patient-sign-in":"";
   const msg=kind==="noshow"?"Please contact us to arrange a new appointment.":kind==="waitlist"?"An earlier appointment may be available. Contact us to check availability.":"Please contact us to discuss your next routine visit.";
   const follow=booking?" Visit "+booking+" or contact the clinic.":c.phone?" Call "+c.phone+".":" Contact the clinic.";
   for(const via of channels){
    if(via==="email"&&(!mailConfigured||!emailOk(normEmail(p.email))||p.emailOptOut===true||!await uniqueContact(c,p,via))||via==="text"&&(!smsConfigured(c.id)||!canText(p)||await smsSuppressed(c.id,p.phone)||!await uniqueContact(c,p,via))){result.push(false);continue}
    try{
     if(kind==="intake"){
      if(via==="email"){result.push(await emailPacketLink(pat,"reminder"));continue}
      const token=crypto.randomBytes(24).toString("base64url"),at=new Date(),expiresAt=new Date(at.getTime()+LINK_DAYS*864e5).toISOString();
      await store.commit([{coll:"signLinks",id:tokenId(token),fields:{patient:p.id,clinic:c.id,createdBy:"automation:intake",createdAt:at.toISOString(),expiresAt,attempts:"0"}}]);
      await textPatient(pat,"packet-automation",brand=>brand+": Please complete your forms before the visit: "+SITE+"/sign/"+token+" Reply STOP to opt out.",{appointment:a.id});
      // Prevent repeated reminders across legacy and clinic-controlled paths.
      if(!result.includes(true)){const prev=await store.get("packetReminders",p.id);await store.commit([{coll:"packetReminders",id:p.id,fields:{patient:p.id,clinic:c.id,lastSent:at.toISOString(),count:String(Number(prev?.count||0)+1),lastReason:"automation"}}])}
     }else if(via==="text")await textPatient(pat,"clinic-automation:"+kind,brand=>brand+": "+msg+follow+" Reply STOP to opt out.",{appointment:a?.id||""});
     else await sendMail({to:normEmail(p.email),fromName:c.messageName||c.name||"Your clinic",subject:"Appointment follow-up",text:msg+follow,html:"<p>"+(msg+follow).replace(/[&<>]/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[x]))+"</p>"});
     result.push(true);
    }catch{result.push(false)}
   }
   return {sent:result.includes(true),partial:result.includes(false)};
 };
 return {slotAvailable,intakeDue,deliver};
}
const hourForAutomation=tz=>localHour(tz);
let lastClinicAutomationSweep=0;
export async function sweepClinicAutomations(force=false){if(!force&&Date.now()-lastClinicAutomationSweep<3600e3)return {skipped:true};lastClinicAutomationSweep=Date.now();return runClinicAutomations(clinicAutomationDeps())}
