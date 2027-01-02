// Permanent removal of test patients and test clinic sites, for the organization administrator only.
// Everything tied to the patient or clinic goes, dispense records included. What stays: who opened which chart, state
// reporting history, text opt-outs, signed company agreements and a short log of each removal (no clinical content).
import crypto from "node:crypto";
import { store } from "./store.mjs";
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const okId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v), parse = r => { try { return JSON.parse(r.data); } catch { return {}; } };
const same = (a, b) => String(a || "").trim().replace(/\s+/g, " ").toLowerCase() === String(b || "").trim().replace(/\s+/g, " ").toLowerCase() && !!String(a || "").trim();
const LOG = "removalLog";
// Stores with a "patient" field.
const BY_PATIENT = ["screeningSubmissions", "payRequests", "payCheckouts", "payLinks", "payPosted", "signLinks", "smsSendClaims", "smsResumes", "smsInboundEvents", "smsDeliveryEvents", "telehealthVisitLinks", "telehealthReminderAttempts", "telehealthPilotRooms", "scribeSessions", "enavviPatients", "packetReminders", "sharedBranchPatientLinks", "sharedBranchPatientSites", "sharedBranchPresence", "sharedBranchEncounterLocks", "registrationLinks", "deletedAppointments", "clinicAutomationRuns", "clinicAutomationWaitlist"];
// Stores with a "clinic" field. Kept on purpose, so not listed: privacyAudit, csmdSubmissions, csmdReceipts, csmdReceiptRefs, csmdAudit, csmdQueryAudit, billing history, agreements, security events.
export const BY_CLINIC = [...BY_PATIENT, "timeShifts", "timeOpen", "timePhotos", "timeClockPins", "timeClockLinks", "scanIndex", "screeningLinks", "faxJobs", "faxParts", "faxClaims", "payOverrides", "payReminded", "payHooks", "smsReplyReviews", "mergedCharts", "mergedChartParts", "migrationSourceParts", "bulkPilotEvents", "csmdCatalog", "csmdReview", "csmdReportFixes", "csmdSiteCertificates", "csmdSiteCertificateParts", "clearinghouseRoutes", "clearinghouseOnboarding", "clearinghouseLocalHolds", "clearinghouseLocalAudit", "claimmdOnboarding", "inventoryCostEvents", "inventoryLabelAudit", "labcorpSetupAudit", "radiologySetupAudit", "signGrants", "signPins", "signPinAudit", "staffNetworks", "clinicAccess", "membershipPlans", "membershipEnrollments", "invites", "users", "scribeSites", "faxSites", "credentialRequests"];
// Settings saved under the clinic's own id.
const CLINIC_DOCS = ["mfaPolicy", "clinicIdentifiers", "branchDetails", "branchLinks", "billingPlans", "billingPlanRequests", "paySettings", "payKeys", "membershipSettings", "clinicAutomationSettings", "csmdConnections", "csmdReportingPolicies", "csmdSiteSetup", "labcorpSetup", "radiologySetup", "scanSettings", "insuranceBillingSettings", "telehealthClinicSettings", "clinicNetworks", "scribeSites", "faxSites", "claimmdOnboarding", "timeClockSettings"];
const del = (coll, id) => ({ coll, id, delete: true }), rec = (coll, id) => store.get("records", coll + "__" + id);
class Bag { list = []; seen = new Set(); add(coll, id) { const k = coll + "/" + id; if (id && !this.seen.has(k)) { this.seen.add(k); this.list.push(del(coll, id)); } } }
async function withParts(bag, coll, row) {
  bag.add(coll, row._id);
  if (coll === "scanIndex") bag.add("scanFiles", row._id);
  if (coll === "faxJobs") { bag.add("faxClaims", row._id); for (let i = 0; i < 200 && await store.get("faxParts", row._id + "-" + i); i++) bag.add("faxParts", row._id + "-" + i); }
  if (coll === "screeningLinks") for (const a of await store.query("screeningLinkAttempts", [["link", row._id]])) bag.add("screeningLinkAttempts", a._id);
}
async function login(bag, u) { bag.add("users", u._id); bag.add("mfaFactors", u._id); bag.add("mfaPending", u._id); }

// Everything that belongs to one patient. The patient's own record comes last, so a stopped removal can be run again.
export async function patientParts(p) {
  const bag = new Bag(), linked = (await store.query("records", [["patient", p.id]])).filter(d => d._id !== "patients__" + p.id), dispenses = linked.filter(d => d.coll === "dispenses");
  for (const d of linked) bag.add("records", d._id);
  const given = new Set(dispenses.map(d => d.rid)), moves = given.size ? (await store.query("records", [["coll", "stockMoves"], ["clinic", p.clinic]])).filter(d => given.has(parse(d).dispense)) : [];
  for (const d of moves) bag.add("records", d._id);
  for (const id of given) bag.add("csmdReportFixes", p.clinic + "_" + id);
  if (given.size) for (const r of await store.query("csmdReview", [["clinic", p.clinic]])) if (given.has(r.dispense)) bag.add("csmdReview", r._id);
  const records = bag.list.length + 1;
  for (const coll of [...BY_PATIENT, "scanIndex", "faxJobs", "screeningLinks"]) for (const r of await store.query(coll, [["patient", p.id]])) await withParts(bag, coll, r);
  bag.add("packetReminders", p.id);
  for (const a of linked.filter(d => d.coll === "appointments")) { bag.add("payOverrides", a.rid); bag.add("payReminded", a.rid); for(const r of await store.query("clinicAutomationRuns",[["clinic",p.clinic],["appointment",a.rid]]))bag.add("clinicAutomationRuns",r._id); }
  for (const e of await store.query("membershipEnrollments", [["clinic", p.clinic]])) if (parse(e).patient === p.id) bag.add("membershipEnrollments", e._id);
  for (const m of await store.query("mergedCharts", [["into", p.id]])) for (const [c, x] of [["mergedCharts", m._id], ["mergedChartParts", m._id + "-kept"], ["mergedChartParts", m._id + "-moved"]]) bag.add(c, x);
  for (const u of await store.query("users", [["recordId", p.id]])) if (u.kind === "patient") await login(bag, u);
  for (const i of await store.query("invites", [["recordId", p.id]])) if (i.kind === "patient") bag.add("invites", i._id);
  bag.add("records", "patients__" + p.id);
  return { writes: bag.list, records, dispenses: dispenses.length };
}
const actor = me => "Organization administrator" + (me.email ? " (" + me.email + ")" : "");
const logEntry = (me, kind, id, name, clinicName, records, reason) => ({ coll: LOG, id: crypto.randomUUID(), fields: { kind, target: id, name, clinicName, records: String(records), reason, at: new Date().toISOString(), by: actor(me) } });
const reasonOf = b => { const r = String(b?.reason || "").trim(); if (r.length < 5) fail(400, "Enter the reason for deleting this."); return r.slice(0, 300); };
const adminOnly = me => { if (me.kind !== "admin") fail(403, "Only the organization administrator can delete patients or clinics."); };

export async function removePatient(me, body) {
  adminOnly(me); const id = body?.patientId; if (!okId(id)) fail(400, "Choose a patient.");
  const row = await rec("patients", id); if (!row) fail(404, "Patient not found.");
  const p = { ...parse(row), id, clinic: row.clinic }; if (!same(body.confirmName, p.name)) fail(400, "Type the patient's full name exactly to confirm.");
  const reason = reasonOf(body), parts = await patientParts(p);
  if (parts.dispenses && body.testPatient !== true) fail(409, "This chart has onsite dispensing records, which must be kept for inventory and controlled-substance reporting. Mark the patient Inactive instead, or confirm this is a test patient.");
  const now = new Date().toISOString(), aid = "patient-delete-" + crypto.randomUUID().slice(0, 12), test = body.testPatient === true;
  const audit = { id: aid, clinic: p.clinic, time: now, role: "Administrator", msg: "Deleted " + (test ? "test " : "") + "patient chart " + id.toUpperCase() + " (" + (parts.records - 1) + " linked records" + (parts.dispenses ? ", " + parts.dispenses + " dispensing" : "") + "). Reason: " + reason };
  await store.commit([logEntry(me, test ? "Test patient" : "Patient", id, test ? p.name || "" : "", parse(await rec("clinics", p.clinic) || {}).name || "", parts.records, reason), { coll: "records", id: "audit__" + aid, fields: { coll: "audit", rid: aid, clinic: p.clinic, patient: "", data: JSON.stringify(audit), updatedAt: now, updatedBy: me.uid } }]);
  await store.commit(parts.writes);
  return { deleted: true, records: parts.records };
}

async function clinicOf(id) { if (!okId(id)) fail(400, "Choose a clinic."); const row = await rec("clinics", id); if (!row) fail(404, "Clinic not found."); return { ...parse(row), id }; }
// Reasons a site can't be removed yet, each with what to do about it.
async function holds(c) {
  const out = [], [clinics, links, pay, csmd, staff] = await Promise.all([store.query("records", [["coll", "clinics"]]), store.query("branchLinks"), store.get("payKeys", c.id), store.get("csmdConnections", c.id), store.query("records", [["coll", "staff"]])]);
  if (c.access?.status !== "Suspended") out.push("Suspend this clinic first (Manage site → Clinic access). That signs everyone out before anything is deleted.");
  if (clinics.length < 2) out.push("This is the only clinic. Add the clinic you are keeping first.");
  if (pay?.key) out.push("Disconnect this clinic's Stripe account first, under Patient payments.");
  if (csmd?.enabled === "true") out.push("Disconnect State CSMD reporting for this clinic first.");
  const mine = links.find(l => l._id === c.id), group = mine && await store.get("branchGroups", mine.group);
  if (group?.primary === c.id && links.some(l => l.group === mine.group && l._id !== c.id)) out.push("This is the primary branch of a group. Choose another primary branch first, under Branches.");
  const away = staff.map(parse).filter(s => s.linkedLogin?.clinic === c.id && s.clinic !== c.id && s.access?.status !== "Suspended");
  if (away.length) out.push("These people sign in through this clinic but also work at another one: " + [...new Set(away.map(s => s.name))].slice(0, 10).join(", ") + ". Remove their add-on access first, then add them directly at the clinic they keep.");
  return out;
}
async function clinicParts(c) {
  const bag = new Bag(), records = (await store.query("records", [["clinic", c.id]])).filter(d => d._id !== "clinics__" + c.id), count = coll => records.filter(d => d.coll === coll).length;
  for (const d of records) bag.add("records", d._id);
  for (const coll of new Set(BY_CLINIC)) for (const r of await store.query(coll, [["clinic", c.id]])) if (coll === "users") await login(bag, r); else await withParts(bag, coll, r);
  for (const coll of CLINIC_DOCS) bag.add(coll, c.id);
  const mine = await store.get("branchLinks", c.id); if (mine && !(await store.query("branchLinks", [["group", mine.group]])).some(l => l._id !== c.id)) bag.add("branchGroups", mine.group);
  bag.add("records", "clinics__" + c.id);
  return { writes: bag.list, counts: { patients: count("patients"), staff: count("staff"), appointments: count("appointments"), notes: count("notes"), dispenses: count("dispenses"), records: records.length + 1 } };
}
export async function removeClinic(me, body) {
  adminOnly(me); const c = await clinicOf(body?.clinic), why = await holds(c); if (why.length) fail(409, why[0]);
  if (!same(body.confirmName, c.name)) fail(400, "Type the clinic's name exactly to confirm."); if (body.testClinic !== true) fail(400, "Confirm that this clinic holds only test information.");
  const reason = reasonOf(body), parts = await clinicParts(c), homes = (await store.query("users")).filter(u => u.defaultClinic === c.id && !parts.writes.some(w => w.coll === "users" && w.id === u._id));
  await store.commit([logEntry(me, "Clinic site", c.id, c.name || "", c.name || "", parts.counts.records, reason), ...homes.map(({ _id, defaultClinic, ...f }) => ({ coll: "users", id: _id, fields: f }))]);
  await store.commit(parts.writes);
  return { deleted: true, ...parts.counts };
}
export async function removalApi(me, method, action, params, body) {
  adminOnly(me);
  if (method === "GET" && action === "clinic") { const c = await clinicOf(params.get("clinic")), log = (await store.query("csmdSubmissions", [["clinic", c.id]])).some(l => l.mode === "live" && l.status === "Sent"); return { id: c.id, name: c.name || "", holds: await holds(c), counts: (await clinicParts(c)).counts, reported: log }; }
  if (method === "GET" && action === "patients") {
    const c = await clinicOf(params.get("clinic")), rows = await store.query("records", [["clinic", c.id]]), n = new Map(), d = new Map();
    for (const r of rows) if (r.patient && r.coll !== "patients") { n.set(r.patient, (n.get(r.patient) || 0) + 1); if (r.coll === "dispenses") d.set(r.patient, (d.get(r.patient) || 0) + 1); }
    return { id: c.id, name: c.name || "", patients: rows.filter(r => r.coll === "patients").map(parse).map(p => ({ id: p.id, name: p.name || "", dob: p.dob || "", status: p.status || "Active", records: n.get(p.id) || 0, dispenses: d.get(p.id) || 0 })).sort((a, b) => a.name.localeCompare(b.name)) };
  }
  if (method === "GET" && action === "log") return { log: (await store.query(LOG)).map(({ _id, ...x }) => x).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50) };
  if (method === "POST" && action === "clinic") return removeClinic(me, body);
  if (method === "POST" && action === "patient") return removePatient(me, body);
  fail(404, "Not found.");
}
