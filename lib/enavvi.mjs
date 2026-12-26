// eNavvi embedded e-prescribing.
// - Single sign-on with the sign-in code exchange (PKCE): the iframe announces a code challenge,
//   this server mints a one-time code for the SIGNED-IN prescriber, and the page hands it to the iframe.
//   The API secret never leaves this server and no eNavvi session is ever held here.
// - Patients are upserted to the prescriber's eNavvi list server-side, from the chart record,
//   and the returned patientId is linked back to the chart so prescription updates can find it.
// - Prescription-update notifications (webhooks) are verified twice (Standard Webhooks HMAC, then
//   eNavvi's RS256 JWS), deduplicated, and, where details lookups are switched on, the prescription
//   flows into the patient's medication list (automatically or for clinician review, per clinic).
import crypto from "node:crypto";
import { store } from "./store.mjs";
import { signerFor } from "./sign-pin.mjs";

import { HttpError } from "./api.mjs";
import { loadMedicationEngine } from "./medication-intelligence.mjs";
import { representativeNdc, prefillItem } from "./rx-ndc.mjs";
const fail = (s, m) => { throw new HttpError(s, m); };
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const docId = (coll, id) => coll + "__" + id;

export function enavviConfig(env = process.env) {
  const host = String(env.ENAVVI_HOST || "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const base = String(env.ENAVVI_BASE_URL || (host ? "https://" + host : "")).replace(/\/+$/, "");
  return {
    host, base, origin: base,
    embedKey: String(env.ENAVVI_EMBED_KEY || "").trim(),
    apiSecret: String(env.ENAVVI_API_SECRET || "").trim(),
    lookupKey: String(env.ENAVVI_LOOKUP_KEY || "").trim(),
    lookupSecret: String(env.ENAVVI_LOOKUP_SECRET || "").trim(),
    webhookSecret: String(env.ENAVVI_WEBHOOK_SECRET || "").trim(),
    environment: /^prod/i.test(env.ENAVVI_ENV || "") ? "production" : "uat",
    details: env.ENAVVI_DETAILS === "1",
    // eNavvi shows its page only inside the site address registered with them.
    embedOrigin: String(env.ENAVVI_EMBED_ORIGIN || "https://edgeclinicalehr.com").replace(/\/+$/, "")
  };
}
const embedReady = c => !!(c.base && c.embedKey && c.apiSecret);
const lookupReady = c => !!(c.base && c.lookupKey && c.lookupSecret);

async function enavviPost(c, path, body, { lookup = false, timeout = 10000 } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (lookup) { headers["X-Lookup-Key"] = c.lookupKey; headers["X-Lookup-Secret"] = c.lookupSecret; }
  else { headers["X-Embed-Key"] = c.embedKey; headers["X-Embed-Secret"] = c.apiSecret; }
  const r = await fetch(c.base + path, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  let j = null; try { j = await r.json(); } catch { }
  return { status: r.status, ok: r.ok, body: j || {} };
}

async function getRec(coll, id) { const d = await store.get("records", docId(coll, id)); return d ? { row: d, item: JSON.parse(d.data) } : null; }
async function putRec(coll, row, item, by) {
  await store.commit([{ coll: "records", id: docId(coll, item.id), fields: { coll, rid: item.id, clinic: row.clinic, ...(coll === "patients" ? { patient: item.id } : {}), data: JSON.stringify(item), updatedAt: new Date().toISOString(), updatedBy: by } }]);
}

// The prescriber this login is, in this clinic, with the e-prescribing add-on.
async function prescriber(me, clinic) {
  const s = await signerFor(me, clinic);
  if (!s) fail(403, "Only clinicians who prescribe can use e-prescribing.");
  if (!s.erx) fail(403, "Your account needs the e-prescribing add-on. An administrator can turn it on under Staff access.");
  const email = String(s.enavviEmail || s.email || me.email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(409, "Add your email address to your staff record before using e-prescribing.");
  return { staff: s, email };
}
async function credentialFor(clinic, staff) {
  const key = String(staff.name || "").trim().toLowerCase();
  const rows = await store.query("records", [["clinic", clinic], ["coll", "providerCredentials"]]);
  return rows.map(r => { try { return JSON.parse(r.data); } catch { return null; } }).find(r => r && (r.rosterKey === key || String(r.provider || "").toLowerCase() === key)) || {};
}

// A suffix stays with the last name ("Smith Jr"), so it is never sent as the last name by itself.
function splitName(n) { const parts = String(n || "").trim().split(/\s+/); if (parts.length > 2 && /^(jr|sr|ii|iii|iv)\.?$/i.test(parts.at(-1))) { const suffix = parts.pop(); parts.push(parts.pop().replace(/,$/, "") + " " + suffix); } return { first: parts[0] || "", last: parts.length > 1 ? parts[parts.length - 1] : "", middle: parts.slice(1, -1).join(" ") }; }
// Older charts hold the address only as one line: "1 Main St, Apt 2, Nashville, TN 37000".
function addressFromText(text) {
  const m = /^(.+?),\s*(?:([^,]+),\s*)?([^,]+),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/.exec(String(text || "").trim());
  return m ? { line1: m[1], line2: m[2] || "", city: m[3], state: m[4], zip: m[5] } : {};
}
// The patient as eNavvi needs it, from the chart record (never from the browser).
export function patientPayload(p) {
  const nm = splitName(p.name), a = p.addr?.line1 ? p.addr : addressFromText(p.address), email = String(p.email || "").trim().toLowerCase();
  const apt = String(a.line2 || "").trim().slice(0, 40) || null, line1 = String(a.line1 || "").trim().slice(0, apt ? 40 : 80);
  const g = /^f/i.test(p.sex || "") ? "F" : /^m/i.test(p.sex || "") ? "M" : undefined;
  const out = { email, firstName: nm.first, lastName: nm.last, dateOfBirth: String(p.dob || "").slice(0, 10) };
  if (nm.middle) out.middleName = nm.middle;
  if (g) out.gender = g;
  const ph = String(p.phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (ph.length === 10) out.phoneNumber = ph;
  if (line1) Object.assign(out, { address: line1, apt, city: String(a.city || "").slice(0, 35), stateShortName: String(a.state || "").slice(0, 2).toUpperCase(), zipCode: String(a.zip || "").slice(0, 10) });
  return out;
}
function missingPatient(pp) {
  const miss = [];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(pp.email)) miss.push("email address");
  if (!pp.firstName || !pp.lastName) miss.push("first and last name");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pp.dateOfBirth)) miss.push("date of birth");
  return miss;
}

// Details eNavvi doesn't require but the clinic wants on every hand-off; shown to the prescriber when absent.
export function notSent(pp) {
  return [[pp.phoneNumber, "phone number"], [pp.address && pp.city && pp.stateShortName && pp.zipCode, "complete address"], [pp.gender, "sex"]].filter(x => !x[0]).map(x => x[1]);
}

// Draft orders for this patient, read from the chart. Each goes only with an exact, currently listed NDC.
async function orderItems(clinic, pid, ids, fetchImpl) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(String))];
  if (list.length > 20 || !list.every(x => ID.test(x))) fail(400, "Choose up to 20 draft prescriptions.");
  return Promise.all(list.map(async id => {
    const o = await getRec("rxOrders", id), r = o?.item;
    if (!r || o.row.clinic !== clinic || r.patient !== pid || r.status !== "Draft" || r.fulfillment === "stock") fail(409, "A prescription changed. Reopen the list and try again.");
    const code = await representativeNdc(loadMedicationEngine(), { name: r.name, strength: r.strength }, fetchImpl);
    return { orderId: id, ...(code.status === "found" ? { item: prefillItem(r, code), packageNdc: code.packageNdc, schedule: code.schedule } : { reason: code.reason || code.status }) };
  }));
}

export async function enavviApi(me, method, action, body, env = process.env, { fetchImpl = fetch } = {}) {
  const c = enavviConfig(env);
  if (!me?.uid || !["admin", "staff"].includes(me.kind)) fail(403, "Sign in required.");
  if (action === "config" && method === "GET")
    return { enabled: embedReady(c), origin: c.origin, embedKey: embedReady(c) ? c.embedKey : "", environment: c.environment, embedOrigin: c.embedOrigin, updates: lookupReady(c) && !!c.webhookSecret, details: c.details };
  if (method !== "POST" || !body || typeof body !== "object") fail(405, "Method not allowed.");
  if (!embedReady(c)) fail(503, "eNavvi e-prescribing is not connected yet.");
  const clinic = String(body.clinic || "");
  if (!ID.test(clinic)) fail(400, "Invalid clinic.");
  const { staff, email } = await prescriber(me, clinic);

  if (action === "status") {
    const r = await enavviPost(c, "/api/embed/prescriber/status", staff.enavviUserId ? { firebaseUserId: staff.enavviUserId } : { email });
    if (!r.ok) fail(502, "eNavvi didn't answer. Try again in a moment.");
    const b = r.body;
    if (b.onRoster && b.firebaseUserId && b.firebaseUserId !== staff.enavviUserId) {
      const rec = await getRec("staff", staff.id); if (rec) { rec.item.enavviUserId = b.firebaseUserId; await putRec("staff", rec.row, rec.item, "enavvi-status"); }
    }
    return { onRoster: !!b.onRoster, canPrescribe: !!b.canPrescribe, missingRequirements: Array.isArray(b.missingRequirements) ? b.missingRequirements : [] };
  }
  if (action === "sign-in-code") {
    const ch = String(body.codeChallenge || "");
    if (!/^[A-Za-z0-9_-]{43}$/.test(ch)) fail(400, "Invalid sign-in challenge.");
    // Identity comes from this server's session; only the challenge comes from the browser.
    const r = await enavviPost(c, "/api/embed/auth/token", { email, codeChallenge: ch, codeChallengeMethod: "S256" });
    if (!r.ok || !r.body.code) fail(r.status === 401 ? 403 : 502, r.status === 401 ? "eNavvi doesn't have you connected to EdgeClinical yet. Complete eNavvi registration first." : "eNavvi sign-in failed. Reload the prescribing panel to try again.");
    return { code: r.body.code };
  }
  if (action === "registration") {
    const cr = await credentialFor(clinic, staff);
    const npi = String(cr.npi || staff.npi || "").replace(/\D/g, "");
    if (!/^\d{10}$/.test(npi)) fail(409, "Add your 10-digit NPI under Credentials before registering with eNavvi.");
    const payload = { email, npi };
    const ph = String(staff.phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); if (ph.length === 10) payload.phone = "+1" + ph;
    return { payload };
  }
  if (action === "patient") {
    const pid = String(body.patient || "");
    if (!ID.test(pid)) fail(400, "Invalid patient.");
    const rec = await getRec("patients", pid);
    if (!rec || rec.row.clinic !== clinic) fail(404, "Patient not found.");
    const pp = patientPayload(rec.item), miss = missingPatient(pp), orders = await orderItems(clinic, pid, body.orders, fetchImpl);
    if (miss.length) fail(409, "eNavvi needs the patient's " + miss.join(", ") + ". Add it to the chart's demographics, then try again.");
    let userId = staff.enavviUserId;
    if (!userId) {
      const st = await enavviPost(c, "/api/embed/prescriber/status", { email });
      userId = st.body?.firebaseUserId; if (!st.body?.onRoster || !userId) fail(409, "Finish connecting your eNavvi account first.");
    }
    const cr = await credentialFor(clinic, staff), npi = String(cr.npi || staff.npi || "").replace(/\D/g, "");
    const links = rec.item.enavviPatientIds || {}, known = links[userId];
    let patientId = "";
    if (/^\d{10}$/.test(npi)) {
      const r = await enavviPost(c, "/api/embed/patient/upsert", { prescriberNpi: npi, prescriberUserId: userId, patients: [{ ...(known ? { patientId: known } : {}), ...pp }] });
      const res = r.body?.results?.[0];
      if (res?.success && res.patientId) patientId = res.patientId;
    }
    if (patientId && patientId !== known) {
      rec.item.enavviPatientIds = { ...links, [userId]: patientId };
      await putRec("patients", rec.row, rec.item, "enavvi-link");
      await store.commit([{ coll: "enavviPatients", id: patientId, fields: { clinic, patient: pid, prescriberUserId: userId, linkedAt: new Date().toISOString() } }]);
    }
    return { patient: pp, linked: !!patientId, notSent: notSent(pp), orders };
  }
  fail(404, "Not found.");
}

// ---------------- Prescription updates (webhooks) ----------------
const b64u = s => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");
export function webhookSignatureOk(secret, id, ts, raw, header) {
  if (!secret || !/^whsec_/.test(secret)) return false;
  const key = Buffer.from(secret.slice(6), "base64");
  const exp = "v1," + crypto.createHmac("sha256", key).update(id + "." + ts + ".").update(raw).digest("base64");
  return String(header || "").split(" ").some(v => v.length === exp.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(exp)));
}
let jwks = { at: 0, keys: [], tried: 0 };
async function keyFor(c, kid, fetchImpl = fetch) {
  const fresh = Date.now() - jwks.at < 3600e3;
  let k = fresh && jwks.keys.find(x => x.kid === kid);
  if (!k && Date.now() - jwks.tried > 60e3) {
    jwks.tried = Date.now();
    const r = await fetchImpl(c.base + "/api/embed/webhook-keys", { signal: AbortSignal.timeout(8000) });
    if (r.ok) { const j = await r.json(); jwks = { at: Date.now(), keys: Array.isArray(j.keys) ? j.keys : [], tried: jwks.tried }; }
    k = jwks.keys.find(x => x.kid === kid);
  }
  return k || null;
}
export function _resetJwks() { jwks = { at: 0, keys: [], tried: 0 }; }
export async function verifyJws(c, token, fetchImpl) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  let h, claims; try { h = JSON.parse(b64u(parts[0])); claims = JSON.parse(b64u(parts[1])); } catch { return null; }
  if (h.alg !== "RS256" || h.typ !== "enavvi-webhook+jwt" || !h.kid || h.jwk || h.jku || h.x5u || h.x5c) return null;
  const jwk = await keyFor(c, h.kid, fetchImpl);
  if (!jwk || jwk.kty !== "RSA") return null;
  const ok = crypto.verify("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), crypto.createPublicKey({ key: { kty: "RSA", n: jwk.n, e: jwk.e }, format: "jwk" }), b64u(parts[2]));
  if (!ok) return null;
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== c.host || claims.aud !== c.embedKey || !(claims.exp > now - 60) || claims.iat > now + 60) return null;
  return claims;
}

// Verify, deduplicate and queue; returns the HTTP status to answer.
export async function receiveWebhook(headers, raw, env = process.env, { fetchImpl = fetch, process: run = processEvent } = {}) {
  const c = enavviConfig(env);
  if (!c.webhookSecret || !c.embedKey || !c.host) return { status: 503, why: "not configured" };
  if (!Buffer.isBuffer(raw) || raw.length > 16384) return { status: 401, why: "size" };
  const id = headers["webhook-id"], ts = headers["webhook-timestamp"], sig = headers["webhook-signature"];
  if (!id || !ts || !sig) return { status: 401, why: "headers" };
  if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return { status: 401, why: "timestamp" };
  if (!webhookSignatureOk(c.webhookSecret, id, ts, raw, sig)) return { status: 401, why: "hmac" };
  let body; try { body = JSON.parse(raw.toString("utf8")); } catch { return { status: 401, why: "json" }; }
  const claims = await verifyJws(c, body.signedPayload, fetchImpl);
  if (!claims) return { status: 401, why: "jws" };
  if (claims.jti !== id || body.id !== id) return { status: 401, why: "jti" };
  if (await store.get("enavviEvents", id)) return { status: 200, why: "duplicate" };
  await store.commit([{ coll: "enavviEvents", id, fields: { type: String(claims.type || ""), at: new Date().toISOString(), expires: new Date(Date.now() + 26 * 3600e3).toISOString() } }]);
  Promise.resolve().then(() => run(claims, env, fetchImpl)).catch(e => console.error("enavvi event", id, e?.message));
  return { status: 200, why: "ok" };
}

const STATUS_LABEL = { queued: "Sending to pharmacy", sent: "Sent to pharmacy", received: "Received by pharmacy", refused: "Refused by pharmacy", failed: "Not delivered", cancel_requested: "Cancellation requested", cancelled: "Cancelled" };
export async function processEvent(claims, env = process.env, fetchImpl = fetch) {
  const d = claims.data || {}, type = claims.type;
  if (type === "prescription.test" || !d.prescriptionId || !d.patientId) return { skipped: "no chart link" };
  const link = await store.get("enavviPatients", String(d.patientId));
  if (!link) return { skipped: "unknown patient" };
  const rec = await getRec("patients", link.patient);
  if (!rec || rec.row.clinic !== link.clinic) return { skipped: "patient gone" };
  const clinic = await getRec("clinics", link.clinic);
  const mode = clinic?.item?.integrations?.erx?.medList || "review";
  const p = rec.item, c = enavviConfig(env);
  p.erxRx = Array.isArray(p.erxRx) ? p.erxRx : [];
  let rx = p.erxRx.find(x => x.prescriptionId === d.prescriptionId);
  const isNew = !rx;
  if (!rx) { rx = { prescriptionId: d.prescriptionId, parentPrescriptionId: d.parentPrescriptionId || null, sentAt: d.sentAtUtc || "", sequence: 0, state: mode === "off" ? "not tracked" : "pending", events: [] }; p.erxRx.push(rx); }
  if (type === "prescription.status_changed") {
    if (Number(d.sequence) <= Number(rx.sequence || 0)) return { skipped: "older status" };
    Object.assign(rx, { status: d.status, statusLabel: STATUS_LABEL[d.status] || d.status, reasonCode: d.reasonCode || null, sequence: Number(d.sequence), statusAt: d.occurredAtUtc });
  } else if (/^prescription\.(renewal_requested|change_requested)$/.test(type)) {
    rx.events.push({ at: d.occurredAtUtc, what: type === "prescription.renewal_requested" ? "Pharmacy requested a refill" : "Pharmacy requested a change (" + (d.changeType || "other").replace(/_/g, " ") + ")", requestId: d.requestId });
  } else if (type === "prescription.request_answered") {
    rx.events.push({ at: d.occurredAtUtc, what: "Prescriber answered the pharmacy request: " + String(d.answer || "").replace(/_/g, " "), requestId: d.requestId });
  }
  // The prescription itself, when details lookups are switched on (24 hours after sending).
  if (!rx.med && c.details && lookupReady(c) && d.prescriptionKey && d.prescriberUserId) {
    try {
      const r = await enavviPost(c, "/api/embed/prescriptions/details", { prescriptionKey: d.prescriptionKey, prescriberUserId: d.prescriberUserId }, { lookup: true });
      const pr = r.ok && r.body?.prescription;
      if (pr) rx.med = { name: pr.medication?.name || "", ndc: pr.medication?.ndc || "", strength: pr.medication?.strength || "", doseForm: pr.medication?.doseForm || "", route: pr.medication?.route || "", schedule: pr.medication?.controlledSchedule || null, quantity: pr.quantity, quantityText: pr.quantityText, daysSupply: pr.daysSupply, refills: pr.refills, directions: pr.directions || "", diagnosisCodes: pr.diagnosisCodes || [], pharmacy: pr.pharmacy?.name || "", prescriber: pr.prescriber?.name || "" };
    } catch (e) { console.error("enavvi details", e?.message); }
  }
  // The prescriber already answered "add to the medication list?" when opening eNavvi.
  if (rx.med && rx.state === "pending") applyChartChoice(p, rx);
  if (rx.med && mode === "auto" && rx.state === "pending") addToMedList(p, rx, "eNavvi (automatic)");
  if (rx.medicationId) syncMedStatus(p, rx);
  await putRec("patients", rec.row, p, "enavvi-update");
  const aid = crypto.randomUUID(), at = new Date().toISOString(), entry = { id: aid, clinic: link.clinic, time: at, role: "eNavvi", msg: "eNavvi prescription update for " + (p.name || "patient") + ": " + (rx.med?.name || "prescription") + " · " + (rx.statusLabel || String(type).replace("prescription.", "").replace(/_/g, " ")) };
  await store.commit([{ coll: "records", id: docId("audit", aid), createOnly: true, fields: { coll: "audit", rid: aid, clinic: link.clinic, patient: "", data: JSON.stringify(entry), updatedAt: at, updatedBy: "enavvi" } }]).catch(() => { });
  return { updated: true, isNew };
}

const firstWord = s => (/[a-z]{3,}/i.exec(String(s || "")) || [""])[0].toLowerCase();
const strengths = s => [...String(s || "").toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*(mg|mcg|g|%|unt|units?)\b/g)].map(m => Number(m[1]) + m[2]).join("/");
// Link only on one clear match: same drug and strength, asked within the two days before it was sent.
export function applyChartChoice(p, rx) {
  const sent = Date.parse(rx.sentAt || "") || Date.now(), drug = firstWord(rx.med.name), dose = strengths(rx.med.name) || strengths(rx.med.strength);
  if (!drug || !dose) return false;
  const open = (Array.isArray(p.erxChoices) ? p.erxChoices : []).filter(c => !c.prescriptionId && firstWord(c.name) === drug && (strengths(c.name) || strengths(c.strength)) === dose && Date.parse(c.at) <= sent + 3600e3 && sent - Date.parse(c.at) < 48 * 3600e3);
  if (open.length !== 1) return false;
  const c = open[0], med = c.add && (p.medications || []).find(m => m.id === c.medicationId);
  if (c.add && !med) return false;
  c.prescriptionId = rx.prescriptionId;
  if (!c.add) { rx.state = "not tracked"; rx.note = "Prescriber chose not to add it to the medication list"; return true; }
  Object.assign(med, { source: "Prescribed via eNavvi", erxPrescriptionId: rx.prescriptionId, erxStatus: rx.statusLabel || "", updatedAt: new Date().toISOString() });
  Object.assign(rx, { state: "added", medicationId: med.id, addedAt: med.updatedAt, addedBy: "Prescriber (when opening eNavvi)" });
  return true;
}

export function addToMedList(p, rx, by) {
  const m = rx.med || {}, now = new Date().toISOString(), id = crypto.randomBytes(5).toString("hex");
  p.medications = Array.isArray(p.medications) ? p.medications : [];
  p.medications.push({ id, name: m.name, strength: m.strength || "", dose: "", route: m.route || "", frequency: m.directions || "", indication: (m.diagnosisCodes || []).join(", "), status: /refused|failed|cancelled/.test(rx.status || "") ? "Not active" : "Active", source: "Prescribed via eNavvi", start: String(rx.sentAt || now).slice(0, 10), stop: "", stopReason: "", notes: ["Qty " + (m.quantityText || m.quantity || ""), "Refills " + (m.refills ?? ""), m.daysSupply ? m.daysSupply + "-day supply" : "", m.pharmacy ? "Pharmacy: " + m.pharmacy : "", m.prescriber ? "Prescriber: " + m.prescriber : ""].filter(Boolean).join(" · "), recordedBy: by, updatedAt: now, history: [], erxPrescriptionId: rx.prescriptionId, erxStatus: rx.statusLabel || "" });
  rx.state = "added"; rx.medicationId = id; rx.addedAt = now; rx.addedBy = by;
}
function syncMedStatus(p, rx) {
  const med = (p.medications || []).find(m => m.id === rx.medicationId);
  if (!med) return;
  med.erxStatus = rx.statusLabel || med.erxStatus;
  if (rx.status === "cancelled" && med.status === "Active") { med.status = "Discontinued"; med.stopReason = "Prescription cancelled in eNavvi"; med.stop = new Date().toISOString().slice(0, 10); }
}
