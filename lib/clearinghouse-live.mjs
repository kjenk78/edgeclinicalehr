// Live insurance eligibility through a clinic's own clearinghouse account. The organization administrator types each
// clinic's own key into the EHR; it is checked with the clearinghouse, stored encrypted and never shown again.
// Nothing is sent until that clinic's connection is turned on, and only when staff press Check eligibility.
// Claims are not sent from here. Inovalon shares its connection instructions with approved partners only, so it can't
// be connected until those arrive; do not guess an address or format for it.
import crypto from "node:crypto";
import { HttpError, readRecord } from "./api.mjs";
import { store } from "./store.mjs";
import { seal, unseal, sealReady } from "./stripe.mjs";
import { BENEFIT_INFO, RELATIONSHIPS } from "./eligibility.mjs";

const fail = (s, m) => { throw new HttpError(s, m); }, iso = () => new Date().toISOString();
const KEYS = "clearinghouseKeys", CHECKS = "eligibilityChecks", PREF = "insuranceBillingSettings", MAX = 4 * 1024 * 1024;
const okId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v), obj = v => !!v && typeof v === "object" && !Array.isArray(v);
const list = v => Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v];
const text = (v, n = 120) => ["string", "number"].includes(typeof v) ? String(v).replace(/[\u0000-\u001f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "";
export const VENDORS = Object.freeze({
  availity: { name: "Availity", ready: true, fields: [["clientId", "API key (client ID)"], ["secret", "API secret (client secret)"]] },
  claimmd: { name: "Claim.MD", ready: true, fields: [["secret", "AccountKey"]] },
  inovalon: { name: "Inovalon", ready: false, fields: [] }
});
const bind = (clinic, vendor, field) => "clearinghouse|" + vendor + "|" + field + "|" + clinic;
const rowId = (clinic, vendor) => clinic + "__" + vendor;
const audit = (clinic, me, msg, patient = "") => { const a = { id: "chk-" + crypto.randomUUID(), clinic, role: me.role || "Administrator", time: iso(), msg }; return { coll: "records", id: "audit__" + a.id, createOnly: true, fields: { coll: "audit", rid: a.id, clinic, patient, data: JSON.stringify(a), updatedAt: a.time, updatedBy: me.uid } }; };
const bare = ({ _id, ...f }) => f;

// ---- Talking to the clearinghouse ----
// Fixed addresses only, no redirects, bounded answers, and no vendor text or keys in errors or logs.
class VendorError extends Error { constructor(code, message) { super(message); this.code = code; } }
const stop = (code, message) => { throw new VendorError(code, message); };
async function call(name, url, options, fetchImpl) {
  let r; try { r = await fetchImpl(url, { ...options, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20000) }); } catch { stop("network", name + " couldn\u2019t be reached. Try again in a minute."); }
  if (r.status === 429) { await r.body?.cancel().catch(() => {}); stop("busy", name + " is limiting requests right now. Try again in a minute."); }
  let raw = "", bytes = 0; const reader = r.body?.getReader(), dec = new TextDecoder();
  if (reader) for (;;) { const { value, done } = await reader.read(); if (done) break; bytes += value.byteLength; if (bytes > MAX) { await reader.cancel().catch(() => {}); stop("size", name + " sent an answer that was too large to read."); } raw += dec.decode(value, { stream: true }); }
  let data = null; try { data = JSON.parse(raw + dec.decode()); } catch {}
  return { status: r.status, ok: r.ok, data };
}
const form = o => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ""));

// Availity: a five-minute token, then a coverage request that is polled until the payer answers.
const AV = "https://api.availity.com/v1", AV_SCOPE = "healthcare-hipaa-transactions healthcare-hipaa-transactions-standard", tokens = new Map();
async function availityToken(k, fetchImpl) {
  const id = crypto.createHash("sha256").update(k.clientId + "\n" + k.secret).digest("hex"), had = tokens.get(id); if (had && had.until > Date.now()) return had.token;
  const r = await call("Availity", AV + "/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: form({ grant_type: "client_credentials", client_id: k.clientId, client_secret: k.secret, scope: AV_SCOPE }) }, fetchImpl);
  if (r.status >= 500) stop("network", "Availity is having a problem right now. Try again later.");
  if (!r.ok) stop("key", /scope/i.test(text(r.data?.error)) ? "Availity recognized this key, but it isn\u2019t approved for live HIPAA transactions yet. Check Approved access in Availity\u2019s developer portal." : "Availity didn\u2019t accept this key and secret. Check both, and make sure the app\u2019s access is approved.");
  const token = r.data?.access_token; if (typeof token !== "string" || !/^[\x21-\x7e]{1,8192}$/.test(token)) stop("answer", "Availity\u2019s sign-in answer couldn\u2019t be read.");
  const granted = text(r.data.scope, 2000); if (/-demo\b/.test(granted) || granted && !granted.split(" ").includes("healthcare-hipaa-transactions")) stop("key", "This Availity key isn\u2019t approved for live HIPAA transactions. A demo key won\u2019t work here.");
  if (tokens.size > 500) tokens.clear(); const ttl = Math.min(Number(r.data.expires_in) || 0, 300); if (ttl > 60) tokens.set(id, { token, until: Date.now() + (ttl - 45) * 1000 }); return token;
}
const PENDING = ["0", "R1"], AV_ERR = { 3: "The insurance company\u2019s answer couldn\u2019t be read. Try again later.", 7: "The insurance company couldn\u2019t be reached. Try again later.", 13: "The insurance company couldn\u2019t be reached. Try again later.", 14: "The insurance company couldn\u2019t be reached. Try again later.", 15: "The insurance company\u2019s system is down for maintenance. Try again later.", 18: "Availity couldn\u2019t process the request. Try again later." };
const availity = {
  async verify(k, o) { await availityToken(k, o.fetchImpl); },
  async start(k, q, o) {
    const token = await availityToken(k, o.fetchImpl);
    return this.read(await call("Availity", AV + "/coverages", { method: "POST", headers: { Authorization: "Bearer " + token, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: form({
      payerId: q.payerId, providerNpi: q.npi, providerLastName: q.clinic, asOfDate: q.date, serviceType: "30", memberId: q.member, patientLastName: q.last, patientFirstName: q.first, patientBirthDate: q.dob, patientGender: q.sex, patientState: q.state, subscriberRelationship: q.rel === "53" ? "G8" : q.rel }) }, o.fetchImpl), k);
  },
  async poll(k, ref, o) { const token = await availityToken(k, o.fetchImpl); return this.read(await call("Availity", AV + "/coverages/" + encodeURIComponent(ref), { headers: { Authorization: "Bearer " + token, Accept: "application/json" } }, o.fetchImpl), k); },
  read(r) {
    if (r.status === 401) { tokens.clear(); stop("key", "Availity stopped accepting this clinic\u2019s key. The organization administrator needs to check it."); }
    if (r.status === 403) stop("key", "This clinic\u2019s Availity account isn\u2019t allowed to run eligibility checks yet.");
    const d = Array.isArray(r.data?.coverages) ? r.data.coverages.length === 1 ? r.data.coverages[0] : null : r.data; if (!obj(d)) stop(r.status >= 500 ? "network" : "answer", r.status >= 500 ? "Availity is having a problem right now. Try again later." : "Availity\u2019s answer couldn\u2019t be read. Try again later.");
    const code = text(d.statusCode, 4), notes = list(d.validationMessages).filter(obj).slice(0, 8).map(m => [text(m.field, 40), text(m.errorMessage, 200)].filter(Boolean).join(": ")).filter(Boolean);
    if (PENDING.includes(code)) { const ref = text(d.id, 200); if (!/^[\w-]{1,200}$/.test(ref)) stop("answer", "Availity\u2019s answer couldn\u2019t be read. Try again later."); return { pending: true, ref }; }
    if (code !== "4") return { problem: AV_ERR[code] || (notes.length ? "The insurance company couldn\u2019t match this request." : "The insurance company didn\u2019t accept this request. Check the payer ID, member ID, name and date of birth."), notes };
    const plans = list(d.plans).filter(obj), lines = [];
    for (const p of plans) for (const b of list(p.benefits).filter(obj)) for (const [f, type] of [["coPayment", "Copay"], ["coInsurance", "Co-insurance"], ["deductibles", "Deductible"], ["outOfPocket", "Out of pocket"]]) for (const [n, network] of [["inNetwork", "In network"], ["outOfNetwork", "Out of network"], ["noNetwork", ""], ["notApplicableNetwork", ""]]) for (const a of list(b.amounts?.[f]?.[n]).filter(obj)) {
      const pct = f === "coInsurance" || /percent|%/i.test(text(a.units)); lines.push({ type, network, service: text(b.name, 80), level: text(a.level, 40), period: text(a.amountTimePeriod, 40), ...(pct ? { percent: percent(a.amount) } : { amount: money(a.amount), total: money(a.total), remaining: money(a.remaining) }) }); }
    const p = plans[0] || {}, codes = plans.map(x => text(x.statusCode, 3));
    return { summary: finish({ codes, plan: text(p.groupName || p.planName), planType: text(p.insuranceType), group: text(p.groupNumber, 40), begins: day(p.eligibilityStartDate || p.coverageStartDate), ends: day(p.eligibilityEndDate || p.coverageEndDate), lines }) };
  }
};

// Claim.MD: one request, answered while we wait.
const CM = "https://svc.claim.md/services/";
const cm = async (k, path, o, fields) => {
  const r = await call("Claim.MD", CM + path + "/", { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: form({ AccountKey: k.secret, ...fields }) }, o.fetchImpl);
  if (r.status === 401 || r.status === 403) stop("key", "Claim.MD didn\u2019t accept this clinic\u2019s AccountKey."); if (!r.ok) stop("network", "Claim.MD is having a problem right now. Try again later.");
  const d = obj(r.data?.result) ? r.data.result : r.data; if (!obj(d)) stop("answer", "Claim.MD\u2019s answer couldn\u2019t be read. Try again later.");
  return { d, errors: [...list(d.error), ...list(d.elig).filter(obj).flatMap(e => list(e.error))].map(e => obj(e) ? text(e.error_mesg || e.message, 200) : text(e, 200)) };
};
const claimmd = {
  async verify(k, o) { const { d, errors } = await cm(k, "payerlist", o, { payerid: "60054" }); if (errors.length) stop("key", "Claim.MD didn\u2019t accept this AccountKey. Copy it again from Settings, then Account Settings."); if (!("payer" in d)) stop("answer", "Claim.MD\u2019s answer couldn\u2019t be read, so the key wasn\u2019t saved. Try again."); },
  async start(k, q, o) {
    const self = q.rel === "18", ymd = v => String(v || "").replace(/-/g, "");
    const { d, errors } = await cm(k, "eligdata", o, { payerid: q.payerId, pat_rel: self ? "18" : "G8", fdos: ymd(q.date), service_code: "30", prov_npi: q.npi, prov_taxid: q.ein, prov_taxid_type: "E", prov_name_l: q.clinic, ins_number: q.member,
      ins_name_l: self ? q.last : q.subLast, ins_name_f: self ? q.first : q.subFirst, ins_dob: ymd(self ? q.dob : q.subDob), ins_sex: self ? q.sex : "", ...(self ? {} : { pat_name_l: q.last, pat_name_f: q.first, pat_dob: ymd(q.dob), pat_sex: q.sex }) });
    if (errors.length) return { problem: "Claim.MD or the insurance company didn\u2019t accept this request.", notes: errors.filter(Boolean).slice(0, 8) };
    const e = list(d.elig).filter(obj)[0], all = list(e?.benefit).filter(obj); if (!e || !all.length) stop("answer", "Claim.MD didn\u2019t return any coverage information. Try again later.");
    const lines = all.filter(b => ["A", "B", "C", "G"].includes(text(b.benefit_code, 2))).map(b => { const c = text(b.benefit_code, 2), left = text(b.benefit_period_code, 3) === "29", amount = money(b.benefit_amount);
      return { type: { A: "Co-insurance", B: "Copay", C: "Deductible", G: "Out of pocket" }[c], network: { Y: "In network", N: "Out of network" }[text(b.inplan_network, 1)] || "", service: text(b.benefit_coverage_description || b.benefit_description, 80), level: text(b.benefit_level_description, 40), period: left ? "" : text(b.benefit_period_description, 40), ...(c === "A" ? { percent: percent(b.benefit_percent) } : left ? { remaining: amount } : { amount }) }; });
    const cover = all.filter(b => /^[1-8]$/.test(text(b.benefit_code, 2))), general = cover.filter(b => text(b.benefit_coverage_code, 3) === "30"), [begins, ends] = text(e.plan_begin_date, 40).split("-").length === 2 ? text(e.plan_begin_date, 40).split("-") : [e.plan_begin_date, ""];
    return { summary: finish({ codes: (general.length ? general : cover).map(b => text(b.benefit_code, 2)), plan: text(cover.find(b => b.insurance_plan)?.insurance_plan), planType: text(cover.find(b => b.insurance_type_description)?.insurance_type_description), group: text(e.group_number, 40), begins: day(begins), ends: day(ends), lines }) };
  }
};
const adapters = { availity, claimmd };
function money(v) { const n = typeof v === "number" ? v : typeof v === "string" && /^(\d{1,9}(\.\d{0,4})?|\.\d{1,4})$/.test(v.trim()) ? Number(v) : NaN; return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; }
// Payers send 20% as either 20 or 0.2.
function percent(v) { const n = money(typeof v === "string" ? v.replace("%", "") : v); return n === null ? null : n > 0 && n <= 1 ? Math.round(n * 10000) / 100 : n; }
function day(v) { const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(text(v, 40)); return m ? m[1] + "-" + m[2] + "-" + m[3] : ""; }
function finish({ codes, lines, ...rest }) {
  const on = codes.some(c => /^[1-5]$/.test(c)), off = codes.some(c => /^[678]$/.test(c)), seen = new Set();
  const useful = lines.filter(l => [l.amount, l.percent, l.total, l.remaining].some(v => v !== null && v !== undefined)).filter(l => { const k = JSON.stringify(l); return !seen.has(k) && !!seen.add(k); });
  // A mix of active and inactive answers is left for a person to read, not guessed.
  const status = on && !off ? "active" : off && !on ? "inactive" : "unclear", code = codes.find(c => status === "active" ? /^[1-5]$/.test(c) : /^[678]$/.test(c));
  return { status, statusText: status === "unclear" ? "" : BENEFIT_INFO[code] || "", ...rest, lines: useful.slice(0, 60), more: Math.max(0, useful.length - 60) };
}

// ---- Clinic setup (organization administrator only) ----
async function clinicOf(id) { const r = okId(id) && await readRecord("clinics", id); if (!r || r.item.access?.status === "Suspended") fail(404, "Clinic not found."); return { ...r.item, id }; }
const vendorOf = async clinic => { const v = (await store.get(PREF, clinic))?.vendor; return Object.hasOwn(VENDORS, v || "") ? v : ""; };
async function view(c) {
  const vendor = await vendorOf(c.id), ids = await store.get("clinicIdentifiers", c.id), out = {};
  for (const [id, v] of Object.entries(VENDORS)) { const k = await store.get(KEYS, rowId(c.id, id)); out[id] = { name: v.name, ready: v.ready, fields: v.fields.map(([name, label]) => ({ name, label })), saved: !!k?.secret, last4: k?.last4 || "", savedAt: k?.savedAt || "", on: k?.on === "true" && !!k?.secret && id === vendor }; }
  return { clinic: c.id, name: c.name, vendor, canStore: sealReady(), npi: /^\d{10}$/.test(ids?.npi || ""), ein: /^\d{2}-?\d{7}$/.test(ids?.ein || ""), vendors: out };
}
export async function clearinghouseKeysApi(me, method, action, query, body, { fetchImpl = (...a) => globalThis.fetch(...a) } = {}) {
  if (me?.kind !== "admin") fail(403, "Only the organization administrator can set up a clinic\u2019s clearinghouse.");
  if (method === "GET" && action === "settings") return view(await clinicOf(query?.get("clinic")));
  if (method !== "POST" || !obj(body)) fail(404, "Not found.");
  const c = await clinicOf(body.clinic), v = body.vendor, def = Object.hasOwn(VENDORS, String(v)) ? VENDORS[v] : null; if (!def) fail(400, "Choose a clearinghouse."); const id = rowId(c.id, v), old = await store.get(KEYS, id);
  if (action === "save") {
    if (!def.ready) fail(409, def.name + " can\u2019t be connected yet. It shares its connection instructions with approved partners only."); if (!sealReady()) fail(409, "This server isn\u2019t set up to store keys yet."); if (body.confirmed !== true) fail(400, "Confirm that this key belongs to this clinic\u2019s own " + def.name + " account.");
    const k = {}; for (const [f, label] of def.fields) { const x = String(body[f] ?? "").trim(); if (!x) fail(400, "Enter the " + label + "."); if (!/^[\x21-\x7e]{6,300}$/.test(x)) fail(400, "The " + label + " has a space or character that doesn\u2019t belong. Check it and try again."); k[f] = x; }
    try { await adapters[v].verify(k, { fetchImpl }); } catch (e) { if (e instanceof VendorError) fail(e.code === "key" ? 400 : 502, e.message); throw e; }
    const sealed = Object.fromEntries(def.fields.map(([f]) => [f, seal(k[f], bind(c.id, v, f))])), at = iso(), last4 = (k.clientId || k.secret).slice(-4);
    // Turning it on stays a separate step. Replacing a key keeps a connection that is already on.
    await store.commit([{ coll: KEYS, id, fields: { clientId: "", ...sealed, clinic: c.id, vendor: v, last4, on: old?.secret && old.on === "true" ? "true" : "false", savedAt: at, savedBy: me.uid } }, { coll: PREF, id: c.id, fields: { ...bare(await store.get(PREF, c.id) || {}), clinic: c.id, vendor: v, updatedAt: at, updatedBy: me.uid } }, audit(c.id, me, def.name + " key saved, ending " + last4)]); return view(c);
  }
  if (action === "switch") {
    if (typeof body.on !== "boolean") fail(400, "Choose on or off.");
    if (body.on) { if (!old?.secret) fail(409, "Save this clinic\u2019s " + def.name + " key first."); if (v !== await vendorOf(c.id)) fail(409, "Choose " + def.name + " as this clinic\u2019s clearinghouse first."); if (body.agreement !== true) fail(400, "Confirm that a business associate agreement with " + def.name + " covers this clinic."); }
    if (old) await store.commit([{ coll: KEYS, id, fields: { ...bare(old), on: String(body.on) } }, audit(c.id, me, "Live eligibility checks through " + def.name + " turned " + (body.on ? "on; agreement confirmed" : "off"))]); return view(c);
  }
  if (action === "remove") { if (body.confirmed !== true) fail(400, "Confirm first."); if (old?.secret) await store.commit([{ coll: KEYS, id, fields: { ...bare(old), clientId: "", secret: "", last4: "", on: "false" } }, audit(c.id, me, def.name + " key removed")]); return view(c); }
  fail(404, "Not found.");
}
export async function eligibilityClinics(me) {
  if (!["admin", "staff"].includes(me?.kind)) return []; const on = await store.query(KEYS, [["on", "true"]]), out = [];
  for (const k of on) if (k.secret && (me.kind === "admin" || k.clinic === me.clinic) && await vendorOf(k.clinic) === k.vendor) out.push(k.clinic); return out;
}

// ---- One check ----
export async function liveConnection(clinic) {
  const vendor = await vendorOf(clinic), def = VENDORS[vendor], k = def?.ready && sealReady() ? await store.get(KEYS, rowId(clinic, vendor)) : null; if (!k?.secret || k.on !== "true") return null;
  try { return { vendor, name: def.name, key: Object.fromEntries(def.fields.map(([f]) => [f, unseal(k[f], bind(clinic, vendor, f))])) }; } catch { return null; }
}
// Only the people who already handle insurance in the EHR can send a request to a payer.
export async function mayCheck(me) { if (me.kind === "admin") return true; const s = (await readRecord("staff", me.recordId || "-"))?.item; return !!s && s.clinic === me.clinic && s.access?.status !== "Suspended" && (["Subadministrator", "Front desk", "Billing"].includes(me.role) || (s.access?.grants || []).some(g => ["billing", "payments"].includes(g))); }
// A clearinghouse has its own ID for each payer. One recorded for this clinic wins over the ID typed on the coverage.
export async function payerIdFor(clinic, vendor, name, typed) {
  const same = v => String(v || "").toLowerCase().replace(/\s+/g, " ").trim(), routes = await store.query("clearinghouseRoutes", [["clinic", clinic], ["vendor", vendor]]);
  for (const r of routes.filter(r => r.transaction === "270/271" && r.externalPayerId)) { const p = okId(r.payer) && await readRecord("payers", r.payer); if (p?.clinic === clinic && same(p.item.name) === same(name)) return r.externalPayerId; } return typed;
}
const running = new Set();
const wait = ms => new Promise(r => setTimeout(r, ms));
export async function runCheck(me, conn, { clinic, patient, kind, request, check = "" }, { fetchImpl = (...a) => globalThis.fetch(...a), pauseMs = 2000, tries = 8 } = {}) {
  const lock = patient + "|" + kind; if (running.has(lock)) fail(409, "A check for this coverage is already running."); running.add(lock);
  const opt = { fetchImpl }, a = adapters[conn.vendor]; let id = check, row = null;
  try {
    let r;
    if (check) { row = await store.get(CHECKS, check); if (!row || row.clinic !== clinic || row.patient !== patient || row.kind !== kind || row.vendor !== conn.vendor || row.status !== "pending" || !a.poll) fail(404, "That check has finished or can\u2019t be found. Start a new one."); r = await a.poll(conn.key, row.ref, opt); }
    else { id = crypto.randomUUID(); await store.commit([audit(clinic, me, "Eligibility request sent through " + conn.name + " \u00b7 " + kind + " coverage \u00b7 patient " + patient, patient)]); r = await a.start(conn.key, request, opt); }
    for (let i = 0; r.pending && i < tries; i++) { await wait(pauseMs); r = await a.poll(conn.key, r.ref, opt); }
    const at = iso(), status = r.pending ? "pending" : r.problem ? "problem" : "done", result = r.pending ? {} : r.problem ? { problem: r.problem, notes: r.notes || [] } : r.summary;
    await store.commit([{ coll: CHECKS, id, fields: { clinic, patient, kind, vendor: conn.vendor, status, ref: r.ref || "", data: JSON.stringify(result), at, by: me.uid } }]);
    return { check: id, status, vendor: conn.name, at, ...result, ...(r.pending ? { message: "The insurance company hasn\u2019t answered yet." } : {}) };
  } catch (e) { if (e instanceof VendorError) fail(502, e.message); throw e; } finally { running.delete(lock); }
}
export const relationshipCode = r => RELATIONSHIPS[r || "Self"] || "18";
