// Outbound fax through SignalWire. Sending only: nothing here receives faxes.
// Uses the texting number and project already configured for one clinic. Off unless EDGE_FAX_MODE is set:
//   EDGE_FAX_MODE               pilot (fixed test page to SIGNALWIRE_FAX_TEST_TO only) or live
//   EDGE_FAX_BAA_CONFIRMED      true once the signed SignalWire BAA covers fax (required for live)
//   SIGNALWIRE_FAX_TEST_TO      the clinic's own fax machine, used for the test page
//   SIGNALWIRE_FAX_FROM         optional; defaults to SIGNALWIRE_FROM. The number must support fax.
//   SIGNALWIRE_FAX_API_TOKEN    optional; defaults to SIGNALWIRE_API_TOKEN. The token needs the Fax scope.
import crypto from "node:crypto";
import { HttpError } from "./api.mjs";
import { store } from "./store.mjs";
import { e164, last4, signalwireConfig, verifySignalwireForm } from "./sms.mjs";
import { buildFaxPdf } from "./fax-pdf.mjs";
import { staffReadPolicy } from "./staff-read-access.mjs";
import { scanReadScope } from "./scan.mjs";

const JOBS = "faxJobs", PARTS = "faxParts", CLAIMS = "faxClaims", SITE = "https://edgeclinicalehr.com";
const PART = 600_000, MAX_PDF = 4 * 1024 * 1024, PREPARED_MS = 30 * 60_000, MEDIA_MS = 90 * 60_000;
const FINAL = ["delivered", "failed", "no-answer", "busy", "canceled"], STATUSES = ["queued", "processing", "sending", ...FINAL];
const KINDS = { face: "Face sheet", history: "Allergies, problems and history", meds: "Medication list", vaccines: "Vaccine record", vitals: "Recent measurements", order: "Order / referral", note: "Visit note", scan: "Scanned document" };
export const PURPOSES = ["Treatment / referral", "Transfer of care", "Patient request", "Payment / insurance", "Other authorized disclosure"];
const env = k => String(process.env[k] || "").trim();
const fail = (s, m) => { throw new HttpError(s, m); };
const id = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v);
const line = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/ +/g, " ").trim().slice(0, max);
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const sha = v => crypto.createHash("sha256").update(v).digest("hex");
const usFax = v => { const n = e164(v); return /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(n) && !/^\+1(?:900|976)/.test(n) && !/^\+1\d{3}976/.test(n) ? n : ""; };
export const showFax = n => String(n).replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");

// One SignalWire account sends for every clinic site. The organization administrator turns each site on
// or off (faxSites, written only by faxSite below); a site with no saved choice is off.
const SITES = "faxSites";
export function faxConfig(clinic, on = false) {
  const mode = env("EDGE_FAX_MODE"), sw = signalwireConfig(env("SIGNALWIRE_CLINIC_ID"));
  const base = { mode: ["pilot", "live"].includes(mode) ? mode : "off", clinic, on: on === true, missing: [] };
  if (!sw) return { ...base, mode: "off", missing: ["the SignalWire account"] };
  const from = usFax(env("SIGNALWIRE_FAX_FROM") || sw.from), token = env("SIGNALWIRE_FAX_API_TOKEN") || sw.token, testTo = usFax(env("SIGNALWIRE_FAX_TEST_TO")), baa = env("EDGE_FAX_BAA_CONFIRMED") === "true";
  if (base.mode === "off") base.missing.push("EDGE_FAX_MODE (pilot or live)");
  if (!sw.ready) base.missing.push("SignalWire project, number, token and signing key");
  if (!from) base.missing.push("a fax-capable sending number");
  if (base.mode === "pilot" && !testTo) base.missing.push("SIGNALWIRE_FAX_TEST_TO");
  if (base.mode === "live" && !baa) base.missing.push("EDGE_FAX_BAA_CONFIRMED");
  const ok = sw.ready && !!from && !!token;
  return { ...base, host: sw.host, project: sw.project, token, signingKey: sw.signingKey, from, testTo, ready: ok, available: ok && base.mode === "live" && baa, live: ok && base.mode === "live" && baa && base.on, test: ok && base.mode !== "off" && !!testTo, statusUrl: SITE + "/api/fax/signalwire/status" };
}
const siteOn = async clinic => (await store.get(SITES, clinic))?.enabled === "true";
// Clinics whose charts should show the fax buttons, for the signed-in person's session.
export async function faxClinics(me) {
  if (!["admin", "staff"].includes(me?.kind) || !faxConfig("").available) return [];
  if (me.kind === "staff") return await siteOn(me.clinic) ? [me.clinic] : [];
  return (await store.query(SITES, [["enabled", "true"]])).map(x => x._id);
}
// Only the organization administrator can see or change this switch. Subadministrators can't.
async function faxSite(me, method, clinic, body) {
  if (me.kind !== "admin") fail(403, "Only the organization administrator can turn faxing on or off.");
  if (method === "POST") {
    if (typeof body.enabled !== "boolean") fail(400, "Choose on or off.");
    if (body.enabled && body.confirmed !== true) fail(400, "Confirm that this clinic may fax patient records.");
    if (body.enabled !== await siteOn(clinic)) await store.commit([{ coll: SITES, id: clinic, fields: { clinic, enabled: String(body.enabled), updatedAt: iso(), updatedBy: me.uid } }, auditWrite(clinic, me, "Outbound fax turned " + (body.enabled ? "on" : "off") + " for this clinic")]);
  }
  const saved = await store.get(SITES, clinic), cfg = faxConfig(clinic, saved?.enabled === "true");
  return { clinic, enabled: cfg.on, live: cfg.live, mode: cfg.mode, updatedAt: saved?.updatedAt || "", from: cfg.from ? showFax(cfg.from) : "", test: !!cfg.test, testTo: cfg.testTo ? last4(cfg.testTo) : "", missing: cfg.available ? [] : cfg.mode === "pilot" ? ["switching the server from test mode to live"] : cfg.missing };
}
// The same people who can release records: clinicians, supervising physicians, provider subadministrators, the organization administrator.
const canFax = me => me?.kind === "admin" || me?.kind === "staff" && (["Clinician", "Supervisor"].includes(me.role) || me.role === "Subadministrator" && me.isProvider === true);
// Other staff need the "Fax documents" permission on their stored staff record. It never widens what they can open.
async function faxAccess(me) {
  if (me?.kind === "admin" || canFax(me)) return { ok: true, all: true };
  if (me?.kind !== "staff" || !me.recordId) return { ok: false };
  const row = await store.get("records", "staff__" + me.recordId), s = row?.clinic === me.clinic ? JSON.parse(row.data) : null;
  if (!s || (s.access?.status || "Active") !== "Active" || !(s.access?.grants || []).includes("fax")) return { ok: false };
  return { ok: true, all: false, policy: staffReadPolicy(me, s.access) };
}
const mayOpen = (a, kind) => a.all || kind === "face" || (kind === "note" ? a.policy.encounters : kind === "scan" || a.policy.chart);
const canSetUp = me => me?.kind === "admin" || me?.kind === "staff" && me.role === "Subadministrator";
async function record(coll, rid, clinic) {
  if (!id(rid)) return null; const row = await store.get("records", coll + "__" + rid);
  if (!row || row.coll !== coll || row.clinic !== clinic) return null; const x = JSON.parse(row.data); return x?.id === rid ? x : null;
}
async function scope(me, clinic) {
  if (!id(clinic) || me.kind !== "admin" && me.clinic !== clinic) fail(404, "Clinic not found.");
  const c = await record("clinics", clinic, clinic); if (!c) fail(404, "Clinic not found."); if (c.access?.status === "Suspended") fail(403, "Clinic access is suspended."); return c;
}
const locked = n => !!(n?.providerSignature && n?.signedBody);
function auditWrite(clinic, me, msg) {
  const a = { id: "fax-" + crypto.randomUUID(), clinic, role: me.role || "Staff", time: iso(), msg };
  return { coll: "records", id: "audit__" + a.id, fields: { coll: "audit", rid: a.id, clinic, patient: "", data: JSON.stringify(a), updatedAt: a.time, updatedBy: me.uid || "fax" } };
}
const view = j => ({ id: j._id, patient: j.patient, status: j.status, recipient: j.recipient, organization: j.organization, to: showFax(j.to), purpose: j.purpose, records: JSON.parse(j.records), pages: Number(j.pages), cover: j.cover === "true", at: j.sentAt || j.at, by: j.by, error: j.error || "", updatedAt: j.updatedAt });
const partIds = j => Array.from({ length: Number(j.parts) }, (_, i) => j._id + "-" + i);
const bare = ({ _id, ...f }) => f;
async function pdfOf(j) { const rows = await Promise.all(partIds(j).map(x => store.get(PARTS, x))); return rows.length && rows.every(Boolean) ? Buffer.from(rows.map(r => r.data).join(""), "base64") : null; }
const erase = j => partIds(j).map(x => ({ coll: PARTS, id: x, delete: true }));

// Unsent previews and finished documents don't stay on the server.
async function tidy(clinic) {
  const now = Date.now(), jobs = (await store.query(JOBS, [["clinic", clinic], ["held", "true"]])).filter(j => now > Date.parse(j.expires));
  for (const j of jobs.slice(0, 20)) await store.commit(j.status === "prepared" ? [...erase(j), { coll: JOBS, id: j._id, delete: true }] : [...erase(j), { coll: JOBS, id: j._id, fields: { ...bare(j), held: "false" } }]);
}

function cleanBlocks(list, images) {
  if (!Array.isArray(list) || !list.length || list.length > 4000) fail(400, "The selected record couldn't be prepared.");
  const text = v => { if (typeof v !== "string" || v.length > 20000) fail(400, "A record section is too long to fax."); return v; };
  return list.map(b => {
    if (["h1", "h2", "h3", "p"].includes(b?.t)) return { t: b.t, text: text(b.text) };
    if (b?.t === "li") return { t: "li", text: text(b.text), depth: b.depth === 1 ? 1 : 0 };
    if (b?.t === "kv" && Array.isArray(b.rows) && b.rows.length <= 200) return { t: "kv", rows: b.rows.map(r => [text(r?.[0]), text(r?.[1])]) };
    if (b?.t === "table" && Array.isArray(b.head) && Array.isArray(b.rows) && b.head.length <= 12 && b.rows.length <= 1000 && b.rows.every(r => Array.isArray(r) && r.length <= 12)) return { t: "table", head: b.head.map(text), rows: b.rows.map(r => r.map(text)) };
    if (b?.t === "img" && typeof b.data === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test(b.data) && b.data.length < 700_000 && ++images.n <= 20) return { t: "img", bytes: Buffer.from(b.data, "base64") };
    fail(400, "The selected record couldn't be prepared.");
  });
}
async function prepare(me, clinic, c, body, access) {
  if (!faxConfig(clinic, await siteOn(clinic)).live) fail(409, "Faxing patient records isn't turned on for this clinic yet.");
  const p = await record("patients", body.patient, clinic); if (!p) fail(404, "Patient not found.");
  const to = usFax(body.to), recipient = line(body.recipient, 100), organization = line(body.organization, 120), message = line(body.message, 600);
  if (!recipient) fail(400, "Enter who the fax is for."); if (!to) fail(400, "Enter a 10-digit US fax number.");
  if (to !== usFax(body.confirmTo)) fail(400, "The two fax numbers don't match."); if (!PURPOSES.includes(body.purpose)) fail(400, "Choose the reason for this fax."); if (body.verified !== true) fail(400, "Confirm the patient, recipient and records first.");
  if (!Array.isArray(body.sections) || !body.sections.length || body.sections.length > 60) fail(400, "Choose at least one record to fax.");
  const sections = [], labels = [], images = { n: 0 }, count = {};
  for (const s of body.sections) {
    if (!Object.hasOwn(KINDS, s?.kind)) fail(400, "Choose records from the list."); if (!mayOpen(access, s.kind)) fail(403, "You can only fax records you can open."); count[s.kind] = (count[s.kind] || 0) + 1;
    if (s.kind === "note") { const n = await record("notes", s.id, clinic); if (!n || n.patient !== p.id || !locked(n) || n.masked) fail(409, "Only signed notes for this patient can be faxed."); sections.push({ label: "Visit note", blocks: cleanBlocks(s.blocks, images) }); }
    else if (s.kind === "order") { const o = await record("orders", s.id, clinic); if (!o || o.patient !== p.id || !o.signedAt || ["Draft", "Cancelled"].includes(o.status) || body.sections.some(x => x !== s && x?.kind === "order" && x.id === s.id)) fail(409, "Only signed orders for this patient can be faxed."); sections.push({ label: KINDS.order, blocks: cleanBlocks(s.blocks, images) }); }
    else if (s.kind === "scan") {
      if (!id(s.id)) fail(400, "Choose documents from the list."); const [row, file] = await Promise.all([store.get("scanIndex", s.id), store.get("scanFiles", s.id)]);
      if (!row || !file || row.clinic !== clinic || row.patient !== p.id || row.deletedAt) fail(404, "A selected document is no longer available."); if (!access.all && !(await scanReadScope(me))(row)) fail(403, "You can only fax records you can open.");
      sections.push({ label: line(row.category, 80) || "Document", file: { type: row.type, bytes: Buffer.from(file.data, "base64") } });
    } else { if (count[s.kind] > 1) fail(400, "Choose each record once."); sections.push({ label: KINDS[s.kind], blocks: cleanBlocks(s.blocks, images) }); }
  }
  // The cover lists record types only: no patient name, dates or diagnoses where anyone near the machine can read them.
  for (const k of Object.keys(KINDS)) if (count[k]) labels.push(k === "order" ? "Orders and referrals (" + count[k] + ")" : ["note", "scan"].includes(k) ? KINDS[k] + "s (" + count[k] + ")" : KINDS[k]);
  const by = line(me.name || me.email || me.role, 100), zone = c.scheduling?.timezone || "America/Chicago";
  let date; try { date = new Date().toLocaleString("en-US", { timeZone: zone, dateStyle: "long", timeStyle: "short" }); } catch { date = iso(); }
  const useCover = body.cover !== false; let pdf;
  try { pdf = await buildFaxPdf({ sections, part2: body.part2 === true, header: { clinic: line(c.name, 80), patient: line(p.name, 80) + "  DOB " + line(p.dob, 10) }, cover: useCover ? { clinic: line(c.name, 100), address: line(c.address, 160), phone: line(c.phone, 40), to: recipient, organization, fax: showFax(to), from: [line(me.name, 100), line(c.name, 100)].filter(Boolean).join(", "), date, purpose: body.purpose, records: labels, message } : null }); }
  catch (e) { if (e.code) fail(400, e.message); throw e; }
  if (pdf.bytes.length > MAX_PDF) fail(413, "This fax is too large. Send fewer documents at a time.");
  await tidy(clinic);
  const fid = crypto.randomUUID(), data = pdf.bytes.toString("base64"), parts = Math.ceil(data.length / PART), at = iso();
  await store.commit([...Array.from({ length: parts }, (_, i) => ({ coll: PARTS, id: fid + "-" + i, fields: { clinic, data: data.slice(i * PART, (i + 1) * PART) } })), { coll: JOBS, id: fid, createOnly: true, fields: { clinic, patient: p.id, status: "prepared", held: "true", recipient, organization, to, purpose: body.purpose, records: JSON.stringify(labels), noteIds: JSON.stringify(body.sections.filter(s => s.kind === "note").map(s => s.id)), orderIds: JSON.stringify(body.sections.filter(s => s.kind === "order").map(s => s.id)), scanIds: JSON.stringify(body.sections.filter(s => s.kind === "scan").map(s => s.id)), cover: String(useCover), part2: String(body.part2 === true), pages: String(pdf.pages), parts: String(parts), hash: sha(pdf.bytes), at, by, actor: me.uid, expires: iso(Date.now() + PREPARED_MS), updatedAt: at } }]);
  return { id: fid, pages: pdf.pages, to: showFax(to), recipient, records: labels, cover: useCover, pdf: data };
}

async function transmit(cfg, job, fetchImpl) {
  const token = crypto.randomBytes(32).toString("base64url");
  await store.commit([{ coll: JOBS, id: job._id, fields: { ...bare(job), mediaHash: sha(token), expires: iso(Date.now() + MEDIA_MS) } }]);
  const form = new URLSearchParams({ To: job.to, From: cfg.from, MediaUrl: SITE + "/api/fax/media/" + job._id + "/" + token + ".pdf", Quality: "fine", StatusCallback: cfg.statusUrl, StatusCallbackMethod: "POST", StoreMedia: "false", Ttl: "60" });
  let res; try { res = await fetchImpl("https://" + cfg.host + "/api/laml/2010-04-01/Accounts/" + encodeURIComponent(cfg.project) + "/Faxes", { method: "POST", redirect: "error", signal: AbortSignal.timeout(20000), headers: { Authorization: "Basic " + Buffer.from(cfg.project + ":" + cfg.token).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" }, body: form }); }
  catch { return { status: "unconfirmed", error: "SignalWire didn't answer. The fax may still go through. Check the SignalWire log before sending again." }; }
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !/^[A-Z0-9-]{10,100}$/i.test(j.sid || "")) return res.ok || res.status >= 500 ? { status: "unconfirmed", error: "SignalWire's reply wasn't clear. Check the SignalWire log before sending again." } : { status: "failed", error: res.status === 401 || res.status === 403 ? "SignalWire refused the request. The API token may need the Fax permission." : "SignalWire didn't accept the fax. Check that the sending number supports fax." };
  return { status: STATUSES.includes(j.status) ? j.status : "queued", sid: String(j.sid), error: "" };
}
async function dispatch(me, cfg, job, fetchImpl, msg) {
  // One send per prepared fax, even with a double click or two open windows.
  try { await store.commit([{ coll: CLAIMS, id: job._id, createOnly: true, fields: { clinic: job.clinic, at: iso(), actor: me.uid } }]); } catch (e) { if (await store.get(CLAIMS, job._id)) fail(409, "This fax was already sent."); throw e; }
  const sending = { ...job, status: "sending", sentAt: iso(), updatedAt: iso() };
  await store.commit([{ coll: JOBS, id: job._id, fields: bare(sending) }, auditWrite(job.clinic, me, msg)]);
  const r = await transmit(cfg, sending, fetchImpl), now = await store.get(JOBS, job._id), early = FINAL.includes(now.status), done = early || r.status === "failed";
  // A status update can arrive before SignalWire answers this request; a finished result wins.
  const next = { ...bare(now), sid: r.sid || now.sid || "", updatedAt: iso(), ...(early ? {} : { status: r.status, error: r.error }), ...(done ? { held: "false" } : {}) };
  await store.commit([{ coll: JOBS, id: job._id, fields: next }, ...(done ? erase(now) : [])]);
  return view({ ...next, _id: job._id });
}
async function settle(job, status, error = "") {
  if (!STATUSES.includes(status) || FINAL.includes(job.status) || status === job.status) return job;
  const done = FINAL.includes(status), next = { ...bare(job), status, error, updatedAt: iso(), ...(done ? { held: "false" } : {}) };
  await store.commit([{ coll: JOBS, id: job._id, fields: next }, ...(done ? erase(job) : [])]); return { ...next, _id: job._id };
}
const reason = code => { const c = String(code || "").replace(/[^0-9]/g, "").slice(0, 12); return c ? "SignalWire error " + c : ""; };
async function refresh(cfg, job, fetchImpl) {
  if (!cfg.ready || !job.sid || FINAL.includes(job.status)) return job;
  try { const res = await fetchImpl("https://" + cfg.host + "/api/laml/2010-04-01/Accounts/" + encodeURIComponent(cfg.project) + "/Faxes/" + encodeURIComponent(job.sid), { redirect: "error", signal: AbortSignal.timeout(10000), headers: { Authorization: "Basic " + Buffer.from(cfg.project + ":" + cfg.token).toString("base64") } }); const j = res.ok ? await res.json() : null; return j?.sid === job.sid ? await settle(job, j.status, reason(j.error_code)) : job; } catch { return job; }
}

export async function faxApi(me, method, action, params, body, { fetchImpl = (...a) => globalThis.fetch(...a) } = {}) {
  const access = await faxAccess(me);
  if (!me?.uid || !access.ok && !(["status", "test"].includes(action) && canSetUp(me))) fail(403, "Faxing needs the Fax documents permission. Ask your administrator.");
  const clinic = method === "GET" ? params?.get("clinic") : body?.clinic, c = await scope(me, clinic);
  if (action === "site") return faxSite(me, method, clinic, body);
  const cfg = faxConfig(clinic, await siteOn(clinic));
  if (method === "GET" && action === "status") await tidy(clinic).catch(() => {});
  if (method === "GET" && action === "status") return { mode: cfg.mode, on: cfg.on, live: !!cfg.live, test: !!cfg.test && canSetUp(me), from: cfg.from ? showFax(cfg.from) : "", testTo: cfg.testTo ? last4(cfg.testTo) : "", missing: canSetUp(me) ? cfg.missing : [], purposes: PURPOSES };
  if (method === "GET" && action === "log") {
    const patient = params.get("patient"); if (!await record("patients", patient, clinic)) fail(404, "Patient not found.");
    const jobs = (await store.query(JOBS, [["clinic", clinic], ["patient", patient]])).filter(j => j.status !== "prepared").sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt))).slice(0, 50);
    return { faxes: (await Promise.all(jobs.map((j, i) => i < 5 ? refresh(cfg, j, fetchImpl) : j))).map(view) };
  }
  if (method !== "POST") fail(405, "Method not allowed.");
  if (action === "preview") return prepare(me, clinic, c, body, access);
  if (action === "test") {
    if (!canSetUp(me)) fail(403, "Only administrators can send a test fax."); if (!cfg.test) fail(409, "The test fax isn't set up yet.");
    const pdf = await buildFaxPdf({ sections: [{ label: "Test", blocks: [{ t: "h1", text: "EdgeClinical EHR test fax" }, { t: "p", text: "If you can read this page, outbound faxing works. It has no patient information." }] }], header: { clinic: line(c.name, 80), patient: "Test page" }, cover: { clinic: line(c.name, 100), address: line(c.address, 160), phone: line(c.phone, 40), to: "Test fax machine", fax: showFax(cfg.testTo), from: line(c.name, 100), date: iso().slice(0, 10), purpose: "Connection test", records: ["Test page"], message: "" } });
    const fid = crypto.randomUUID(), at = iso(), data = pdf.bytes.toString("base64"), fields = { clinic, patient: "", status: "prepared", held: "true", recipient: "Test fax machine", organization: "", to: cfg.testTo, purpose: "Connection test", records: "[\"Test page\"]", noteIds: "[]", scanIds: "[]", cover: "true", part2: "false", pages: String(pdf.pages), parts: "1", hash: sha(pdf.bytes), at, by: line(me.name || me.role, 100), actor: me.uid, expires: iso(Date.now() + PREPARED_MS), updatedAt: at };
    await store.commit([{ coll: PARTS, id: fid + "-0", fields: { clinic, data } }, { coll: JOBS, id: fid, createOnly: true, fields }]);
    return dispatch(me, cfg, { ...fields, _id: fid }, fetchImpl, "Sent a test fax to the clinic's test machine");
  }
  const job = id(body?.id) ? await store.get(JOBS, body.id) : null; if (!job || job.clinic !== clinic) fail(404, "Fax not found.");
  if (action === "discard") { if (job.status === "prepared" && job.actor === me.uid) await store.commit([...erase(job), { coll: JOBS, id: job._id, delete: true }]); return { ok: true }; }
  if (action === "send") {
    if (!cfg.live) fail(409, "Faxing patient records isn't turned on for this clinic yet."); if (job.actor !== me.uid) fail(403, "Only the person who prepared this fax can send it.");
    if (job.status !== "prepared") fail(409, "This fax was already sent."); if (Date.now() > Date.parse(job.expires)) fail(410, "This preview expired. Prepare the fax again.");
    for (const n of JSON.parse(job.orderIds || "[]")) { const x = await record("orders", n, clinic); if (!x?.signedAt || ["Draft", "Cancelled"].includes(x.status)) fail(409, "A selected order changed after the preview. Prepare the fax again."); }
    for (const n of JSON.parse(job.noteIds)) { const x = await record("notes", n, clinic); if (!x || !locked(x) || x.masked) fail(409, "A selected note changed after the preview. Prepare the fax again."); }
    const sent = await dispatch(me, cfg, job, fetchImpl, "Faxed patient records (" + JSON.parse(job.records).join(", ") + ") for patient " + job.patient + " to a number ending in " + job.to.slice(-4) + " \u00b7 " + job.purpose);
    if (!access.all && !["failed", "unconfirmed"].includes(sent.status)) for (const n of JSON.parse(job.orderIds || "[]")) { const row = await store.get("records", "orders__" + n); if (!row) continue; const o = JSON.parse(row.data), at = iso(), to = [job.recipient, showFax(job.to)].join(", "); o.faxes = [...(o.faxes || []), { at, to }]; o.events = [...(o.events || []), { at, by: me.role, action: "Fax queued to " + to }]; await store.commit([{ coll: "records", id: "orders__" + n, fields: { ...bare(row), data: JSON.stringify(o), updatedAt: at, updatedBy: me.uid } }]); }
    return sent;
  }
  fail(404, "Unknown fax action.");
}

// SignalWire downloads the document here. The address holds a random one-fax key and stops working when the fax finishes or 90 minutes pass.
export async function faxMedia(fid, token) {
  if (!id(fid) || !/^[A-Za-z0-9_-]{43}$/.test(token || "")) return null; const job = await store.get(JOBS, fid); if (!job?.mediaHash || job.held !== "true" || job.status === "prepared" || FINAL.includes(job.status) || Date.now() > Date.parse(job.expires)) return null;
  const a = Buffer.from(job.mediaHash, "hex"), b = Buffer.from(sha(token), "hex"); if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const pdf = await pdfOf(job); return pdf && sha(pdf) === job.hash ? pdf : null;
}
export async function faxStatusCallback(signature, raw) {
  const cfg = faxConfig(env("SIGNALWIRE_CLINIC_ID")), f = cfg.ready ? verifySignalwireForm({ ready: true, signingKey: cfg.signingKey, url: cfg.statusUrl }, signature, raw) : null, sid = f?.FaxSid || f?.Sid || "";
  if (!f || f.AccountSid && f.AccountSid !== cfg.project || sid && !/^[A-Z0-9-]{10,100}$/i.test(sid)) throw Object.assign(new Error("Invalid fax callback."), { status: 403 });
  const status = f.FaxStatus || f.Status || "";
  let job = sid ? (await store.query(JOBS, [["sid", sid]]))[0] : null;
  // The first callback can beat the reply that carries the SID; match it by the one-fax document address instead.
  if (!job) { const m = /\/api\/fax\/media\/([\w-]+)\/([A-Za-z0-9_-]{43})\.pdf$/.exec(f.OriginalMediaUrl || ""), j = m && await store.get(JOBS, m[1]); if (j?.mediaHash && j.mediaHash === sha(m[2])) job = j; }
  if (job) await settle(sid && !job.sid ? { ...job, sid } : job, status, reason(f.ErrorCode)); return "";
}
