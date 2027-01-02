// Combining two charts that belong to the same person at one clinic. Every record moves to the chart that is
// kept; nothing clinical is deleted. A full copy of both charts as they were, and the list of what moved, is
// stored first (mergedCharts, mergedChartParts), so an interrupted merge can be finished by running it again
// and a mistaken one can be worked out later. Organization administrators, subadministrators, and staff given
// the "Merge duplicate charts" permission only, always within one clinic.
import crypto from "node:crypto";
import { store } from "./store.mjs";

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const okId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v);
const bare = ({ _id, ...f }) => f;
const rid = (coll, id) => coll + "__" + id;
const list = v => Array.isArray(v) ? v : [];
const blank = v => v === undefined || v === null || v === "" || v === "Not documented" || (Array.isArray(v) ? !v.length : typeof v === "object" && !Object.values(v).some(x => !blank(x)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const MAX_CHART = 850_000;

// Details the person merging can pick from either chart. Everything else fills in blanks only.
export const CHOICES = { name: ["name"], dob: ["dob"], sex: ["sexAtBirth", "sex"], phone: ["phone", "smsConsent", "smsConsentFrom"], phone2: ["phone2", "phone2Type"], email: ["email"], address: ["addr", "address"], pharmacy: ["preferredPharmacy", "preferredPharmacyUpdatedAt"] };
// Other places that point at a patient. History of who looked at what (privacy, security) keeps the old id.
const LINKED = ["screeningSubmissions", "screeningLinks", "signLinks", "registrationLinks", "telehealthVisitLinks", "scanIndex", "faxJobs", "payRequests", "payLinks", "payCheckouts", "enavviPatients", "scribeSessions"];
const LABELS = { appointments: "Appointments", notes: "Encounter notes", nurseNotes: "Nurse notes", commNotes: "Communication notes", chartFlags: "Chart flags", orders: "Orders", rxOrders: "Medication orders", dispenses: "Dispensing records", stockMoves: "Stock movements", claims: "Billing items", patientCharges: "Patient charges", patientPayments: "Patient payments", patientCredits: "Credits", financeDocs: "Invoices and superbills", signRequests: "Form requests", signedForms: "Signed forms", threads: "Portal messages", tasks: "Tasks", officeRequests: "Interoffice requests", recordReleases: "Record releases", portalSummaries: "Portal summaries", portalFinanceReleases: "Portal bills", smsLog: "Text messages", noteArchive: "Archived notes", scanIndex: "Scanned documents", faxJobs: "Faxes", screeningSubmissions: "Questionnaire responses" };

const empty = t => !String(t || "").trim() || String(t).trim() === "Not documented";
function mergeAllergies(out, kept, other) {
  if (empty(other.allergies) || kept.allergies === other.allergies) return;
  if (empty(kept.allergies)) { for (const k of ["allergies", "allergyList", "allergiesSource", "allergiesAt"]) if (other[k] !== undefined) out[k] = other[k]; else delete out[k]; return; }
  const none = x => /NKDA|no known (drug )?allerg/i.test(x), seen = new Set(), parts = [];
  for (const x of (kept.allergies + ";" + other.allergies).split(/[;\n]+/).map(x => x.trim()).filter(Boolean)) if (!seen.has(x.toLowerCase())) { seen.add(x.toLowerCase()); parts.push(x); }
  // A recorded allergy always outranks "none known" from the other chart.
  const real = parts.filter(x => !none(x)); out.allergies = (real.length ? real : parts.slice(0, 1)).join("; "); delete out.allergyList; delete out.allergiesSource;
}
function join(a, b, key = x => x?.id || JSON.stringify(x)) {
  const have = new Map(list(a).map(x => [key(x), x])), out = [...list(a)];
  for (const x of list(b)) { const old = have.get(key(x)); if (!old) out.push(x); else if (!same(old, x) && x?.id && key(x) === x.id) out.push({ ...x, id: crypto.randomUUID() }); }
  return out;
}
export function mergePatients(kept, other, choices = {}) {
  const out = structuredClone(kept), differences = [], differ = (label, a, b) => { if (!blank(a) && !blank(b) && !same(a, b)) differences.push({ field: label, kept: a, other: b }); };
  const chosen = new Set();
  for (const [k, fields] of Object.entries(CHOICES)) for (const f of fields) {
    chosen.add(f); const take = choices[k] === "other" && !blank(other[fields[0]]) || blank(kept[fields[0]]);
    if (take) { if (other[f] === undefined) delete out[f]; else out[f] = other[f]; }
    if (f === fields[0]) differ(k, out[f], take ? kept[f] : other[f]);
  }
  mergeAllergies(out, kept, other); differ("allergies", kept.allergies, other.allergies);
  out.dx = join(kept.dx, other.dx, x => Array.isArray(x) ? String(x[0]) : x?.code || JSON.stringify(x));
  for (const k of new Set([...Object.keys(kept), ...Object.keys(other)])) if (k !== "dx" && !k.startsWith("_") && (Array.isArray(kept[k]) || Array.isArray(other[k]))) out[k] = join(kept[k], other[k]);
  if (list(out.vitalsLog).every(v => v?.date)) out.vitalsLog = list(out.vitalsLog).sort((a, b) => String(a.date + (a.time || "")).localeCompare(String(b.date + (b.time || ""))));
  for (const part of ["clinicalHistory", "registration", "dispenseHandoffs", "enavviPatientIds"]) {
    if (!other[part] || typeof other[part] !== "object") continue; out[part] = { ...(kept[part] || {}) };
    for (const [k, v] of Object.entries(other[part])) {
      if (Array.isArray(v)) { out[part][k] = join(out[part][k], v); continue; }
      if (blank(out[part][k]) || part === "registration" && !out[part][k]?.payer && v?.payer) out[part][k] = v; else differ(part + "." + k, out[part][k], v);
    }
  }
  const skip = new Set([...chosen, "id", "clinic", "dx", "allergies", "allergyList", "allergiesSource", "allergiesAt", "clinicalHistory", "registration", "dispenseHandoffs", "enavviPatientIds", "portalAccess", "portalVisibility", "status", "inactiveReason", "smsOptOut", "photo"]);
  for (const [k, v] of Object.entries(other)) if (!skip.has(k) && !k.startsWith("_") && !Array.isArray(v)) { if (blank(out[k])) out[k] = v; else differ(k, out[k], v); }
  if (!out.photo && other.photo) out.photo = other.photo;
  if (kept.smsOptOut || other.smsOptOut) out.smsOptOut = true;
  if (kept.status === "Inactive" && other.status !== "Inactive") { out.status = other.status || "Active"; out.inactiveReason = ""; }
  return { patient: out, differences };
}
// Attached files count toward a chart's size limit, so files from the duplicate that no longer fit are moved to scanned documents.
const TYPES = new Set(["Consents & signed forms", "Intake & health history", "Identification", "Insurance Card", "Social Security Card", "Test Results", "Referral Document", "Medical Records", "Wound Photo", "Patient Photo", "Miscellaneous"]);
function makeRoom(p, fromOther, actor, now) {
  const writes = [], size = () => Buffer.byteLength(JSON.stringify(p)), movable = list(p.docs).filter(d => fromOther.has(d.id) && /^data:(application\/pdf|image\/(?:png|jpeg));base64,/.test(d.data || "")).sort((a, b) => b.data.length - a.data.length);
  while (size() > MAX_CHART && movable.length) {
    const d = movable.shift(), [, type, data] = /^data:([^;]+);base64,(.+)$/s.exec(d.data), bytes = Buffer.from(data, "base64"), id = crypto.randomUUID(), date = String(d.date || now).slice(0, 10);
    p.docs = p.docs.filter(x => x !== d);
    writes.push({ coll: "scanIndex", id, fields: { clinic: p.clinic, patient: p.id, category: TYPES.has(d.category) ? d.category : "Miscellaneous", name: String(d.name || "Document").slice(0, 200), type, size: String(bytes.length), at: now, date, by: "Merged chart", actor, hash: crypto.createHash("sha256").update(bytes).digest("hex"), source: "File capture" } }, { coll: "scanFiles", id, fields: { data } });
  }
  if (size() > MAX_CHART) fail(413, "These two charts hold too much together to merge. Move some attached files out of one chart, then try again.");
  return writes;
}
async function commitAll(writes) {
  let batch = [], bytes = 0; const flush = async () => { if (batch.length) await store.commit(batch); batch = []; bytes = 0; };
  for (const w of writes) { const n = w.fields ? Buffer.byteLength(JSON.stringify(w.fields)) + 200 : 200; if (batch.length >= 300 || bytes + n > 6_000_000) await flush(); batch.push(w); bytes += n; }
  await flush();
}
export async function mayMerge(me) {
  if (me.kind === "admin") return true; if (me.kind !== "staff") return false; if (me.role === "Subadministrator") return true;
  const r = me.recordId && await store.get("records", rid("staff", me.recordId)); if (!r || r.clinic !== me.clinic) return false;
  const a = JSON.parse(r.data).access; return a?.status !== "Suspended" && list(a?.grants).includes("mergecharts");
}
const read = async id => { const d = await store.get("records", rid("patients", id)); return d ? { row: d, item: JSON.parse(d.data) } : null; };
async function pair(me, body) {
  if (!await mayMerge(me)) fail(403, "Only a subadministrator, or staff given the merge permission, can merge charts.");
  const keep = String(body?.keep || ""), other = String(body?.other || ""); if (!okId(keep) || !okId(other) || keep === other) fail(400, "Choose two different charts.");
  const [k, o] = await Promise.all([read(keep), read(other)]); if (!k || !o) fail(404, "One of these charts is no longer here. Reload the page.");
  if (k.row.clinic !== o.row.clinic || me.kind !== "admin" && k.row.clinic !== me.clinic) fail(403, "Both charts must be at your clinic.");
  if(await store.get("sharedBranchPatientLinks",keep)||await store.get("sharedBranchPatientLinks",other))fail(409,"Unlink the shared branch identities before merging these local charts. Review and re-link the kept chart afterward.");
  return { k, o, clinic: k.row.clinic };
}
const accounts = async id => (await store.query("users", [["recordId", id]])).filter(u => u.kind === "patient");
const invited = async id => (await store.query("invites", [["recordId", id]])).filter(u => u.kind === "patient");
const linkedRows = async (clinic, id) => (await Promise.all(LINKED.map(async coll => (await store.query(coll, [["patient", id]])).filter(r => !r.clinic || r.clinic === clinic).map(r => ({ coll, r }))))).flat();
const chartRows = async (clinic, id) => (await store.query("records", [["patient", id]])).filter(d => d.coll !== "patients" && d.clinic === clinic);

export async function mergePreview(me, body) {
  const { k, o, clinic } = await pair(me, body), counts = {};
  for (const d of await chartRows(clinic, o.item.id)) if (LABELS[d.coll]) counts[LABELS[d.coll]] = (counts[LABELS[d.coll]] || 0) + 1;
  for (const { coll, r } of await linkedRows(clinic, o.item.id)) if (LABELS[coll] && !r.deletedAt) counts[LABELS[coll]] = (counts[LABELS[coll]] || 0) + 1;
  for (const [label, key] of [["Attached documents", "docs"], ["Medications", "medications"], ["Diagnoses", "dx"], ["Vital sign entries", "vitalsLog"], ["Intake questionnaires", "intakes"], ["Screening results", "screenings"]]) if (list(o.item[key]).length) counts[label] = (counts[label] || 0) + o.item[key].length;
  const [ka, oa] = await Promise.all([accounts(k.item.id), accounts(o.item.id)]);
  return { counts, portal: oa.length ? ka.length ? "both" : "move" : "none", unfinished: !!await store.get("mergedCharts", o.item.id) };
}
async function moveRows(clinic, from, to) {
  const rows = await chartRows(clinic, from); if (!rows.length) return [];
  const mine = (await chartRows(clinic, to)).filter(d => ["signRequests", "signedForms"].includes(d.coll)).map(d => JSON.parse(d.data)), has = new Set(mine.filter(x => x.formId && (x.status === "Pending" || x.signedAt)).map(x => x.formId)), writes = [], dropped = [];
  for (const d of rows) {
    const item = JSON.parse(d.data);
    // The same blank form waiting in both charts is asked for once.
    if (d.coll === "signRequests" && item.status === "Pending" && item.formId && has.has(item.formId)) { dropped.push(item.title || item.formId); writes.push({ coll: "records", id: d._id, delete: true }); continue; }
    writes.push({ coll: "records", id: d._id, fields: { ...bare(d), patient: to, data: JSON.stringify({ ...item, patient: to, mergedFrom: item.mergedFrom || from }) } });
  }
  await commitAll(writes); return dropped;
}
const moveLinked = async (clinic, from, to) => commitAll((await linkedRows(clinic, from)).map(({ coll, r }) => ({ coll, id: r._id, fields: { ...bare(r), patient: to } })).map(w => w.coll !== "screeningSubmissions" ? w : { ...w, fields: { ...w.fields, data: JSON.stringify({ ...JSON.parse(w.fields.data), patient: to }) } }));

export async function mergeCharts(me, body) {
  const { k, o, clinic } = await pair(me, body); if (body?.confirmed !== true) fail(400, "Confirm that both charts belong to the same person.");
  const c = await store.get("records", rid("clinics", clinic)); if (!c || JSON.parse(c.data).access?.status === "Suspended") fail(403, "This clinic is suspended.");
  const from = o.item.id, to = k.item.id, now = new Date().toISOString(), actor = me.uid || "", by = me.name || (me.kind === "admin" ? "Organization administrator" : me.role || "Staff");
  const choices = Object.fromEntries(Object.entries(body.choices || {}).filter(([x, v]) => CHOICES[x] && v === "other"));
  mergePatients(k.item, o.item, choices); // a chart that can't be combined stops here, before anything moves
  const ids = new Set(list(o.item.docs).map(d => d.id)); makeRoom(mergePatients(k.item, o.item, choices).patient, ids, actor, now);
  const started = await store.get("mergedCharts", from);
  if (started && started.into !== to) fail(409, "This chart is already being merged into another chart.");
  if (!started) {
    const moved = [...(await chartRows(clinic, from)).map(d => d._id), ...(await linkedRows(clinic, from)).map(x => x.coll + "/" + x.r._id)];
    try { await store.commit([{ coll: "mergedChartParts", id: from + "-kept", fields: { clinic, data: k.row.data } }, { coll: "mergedChartParts", id: from + "-other", fields: { clinic, data: o.row.data } }, { coll: "mergedChartParts", id: from + "-moved", fields: { clinic, data: JSON.stringify(moved).slice(0, 900_000) } }]);
      await store.commit([{ coll: "mergedCharts", id: from, createOnly: true, fields: { clinic, into: to, status: "started", at: now, by, actor } }]); }
    catch { fail(409, "These charts are being merged right now. Reload the page in a minute."); }
  }
  const dropped = await moveRows(clinic, from, to); await moveLinked(clinic, from, to);
  // Portal sign-in: a login on the duplicate moves only when the kept chart has none.
  const [ka, oa, oi] = await Promise.all([accounts(to), accounts(from), invited(from)]), portalMoved = !ka.length && oa.length > 0, access = [];
  oa.forEach((u, i) => access.push(portalMoved && !i ? { coll: "users", id: u._id, fields: { ...bare(u), recordId: to } } : { coll: "users", id: u._id, delete: true }));
  const ki = await invited(to); for (const x of oi) {
    // The database keeps an invitation's email percent-encoded and encodes it again on writing, so use the plain email.
    const id = decodeURIComponent(x._id); access.push(!ka.length && !ki.length ? { coll: "invites", id, fields: { ...bare(x), recordId: to } } : { coll: "invites", id, delete: true });
    if (id !== x._id) access.push({ coll: "invites", id: x._id, delete: true });
  }
  // Read both again so an edit saved while records were moving is included.
  const [k2, o2] = await Promise.all([read(to), read(from)]); if (!k2 || !o2) fail(409, "A chart changed during the merge. Reload the page and try again.");
  const { patient, differences } = mergePatients(k2.item, o2.item, choices);
  if (portalMoved || !ka.length && !ki.length && oi.length) { if (o2.item.portalAccess) patient.portalAccess = o2.item.portalAccess; if (o2.item.portalVisibility) patient.portalVisibility = o2.item.portalVisibility; }
  const room = makeRoom(patient, new Set(list(o2.item.docs).map(d => d.id)), actor, now); let entry = { id: from, name: o2.item.name || "", dob: o2.item.dob || "", at: now, by, differences };
  if (Buffer.byteLength(JSON.stringify(entry)) > 30_000) entry = { ...entry, differences: [], differencesTooLong: true };
  patient.mergedCharts = [...list(patient.mergedCharts).filter(x => x.id !== from), entry];
  const record = (coll, x, p) => ({ coll: "records", id: rid(coll, x.id), fields: { coll, rid: x.id, clinic, patient: p, data: JSON.stringify(x), updatedAt: now, updatedBy: actor } });
  const flag = { id: "merge-" + from, clinic, patient: to, text: "Two charts were merged. A clinician should review allergies, medications, diagnoses and history.", by, byRole: me.role || "Administrator", byId: me.recordId || actor, at: now };
  const audit = { id: "merge-" + from, clinic, time: now, role: me.role || "Administrator", actor, msg: "Merged duplicate chart " + from.toUpperCase() + " into " + to.toUpperCase() + " \u00b7 by " + by };
  const { data: _, ...keptRow } = bare(k2.row);
  if (room.length) await commitAll(room);
  await store.commit([{ coll: "records", id: rid("patients", to), fields: { ...keptRow, data: JSON.stringify(patient), updatedAt: now, updatedBy: actor } }, { coll: "records", id: rid("patients", from), delete: true }, { coll: "packetReminders", id: from, delete: true },
    ...access, record("chartFlags", flag, to), record("audit", audit, ""), { coll: "mergedCharts", id: from, fields: { clinic, into: to, status: "done", at: now, by, actor } }]);
  // Anything saved to the old chart while this ran.
  await moveRows(clinic, from, to); await moveLinked(clinic, from, to);
  return { merged: true, patient: to, removed: from, formsDropped: dropped.length };
}
// A browser that was open during a merge still has the old chart. Its later saves go to the kept chart, and an
// out-of-date copy of either chart is refused so it can't undo the merge.
export async function followMerges(upserts) {
  const wanted = [...new Set(upserts.map(u => u?.coll === "patients" ? u.item?.id : u?.item?.patient).filter(okId))], into = new Map();
  for (let i = 0; i < wanted.length; i += 50) for (const r of await Promise.all(wanted.slice(i, i + 50).map(id => store.get("mergedCharts", id)))) if (r?.status === "done") into.set(r._id, r.into);
  for (const u of upserts) {
    if (u?.coll === "patients") { if (into.has(u.item?.id)) fail(409, "This chart was merged into another chart."); continue; }
    let seen = 0; while (into.has(u?.item?.patient) && seen++ < 5) { const from = u.item.patient, to = into.get(from); u.item = { ...u.item, patient: to, mergedFrom: u.item.mergedFrom || from }; if (!into.has(to)) { const n = await store.get("mergedCharts", to); if (n?.status === "done") into.set(to, n.into); } }
  }
}
export function keepMerge(item, prior, me) {
  const had = list(prior?.mergedCharts), has = new Set(list(item.mergedCharts).map(x => x?.id));
  if (had.some(x => !has.has(x.id))) fail(409, "This chart was merged with another chart.");
  if (me.kind !== "admin") { if (had.length) item.mergedCharts = had; else delete item.mergedCharts; }
}
