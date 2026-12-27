// Security monitor: records sign-ins, failed sign-ins, charts opened and records leaving the EHR, then
// looks for unusual patterns. Urgent findings are emailed right away; the rest go in a daily report.
// Everything stays in the EHR's own database, and emails never name patients. A finding is something for
// a person to check, not proof of a breach.
// Limits: failed sign-ins and chart openings are reported by the EHR's own pages, so someone using
// other tools could avoid creating those entries. Successful sign-ins and exports are seen by the server.
import crypto from "node:crypto";
import net from "node:net";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";
import { sendMail } from "./mailer.mjs";
import { restrictedSecurityEvent, restrictedSecurityFlag } from "./audit-visibility.mjs";
import { countryListDate, countryName, countryOf, isForeign } from "./country.mjs";

const EVENTS = "securityEvents", FLAGS = "securityFlags", DAYS = "securityDays", SEEN = "securitySeen", CONFIG = "securitySettings", REPORTS = "securityReports";
const SITE = "https://edgeclinicalehr.com", ZONE = "America/Chicago", MIN = 60000;
const OWNER = () => String(process.env.OWNER_EMAIL || "").trim().toLowerCase();
const fail = (s, m) => { throw new HttpError(s, m); };
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const hash = (...p) => crypto.createHash("sha256").update(p.join("|")).digest("hex").slice(0, 40);
const idOk = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(v);
const line = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/ +/g, " ").trim().slice(0, n);
const emailOk = v => typeof v === "string" && v.length <= 200 && /^[^\s@<>"',;:\\()[\]]+@[^\s@<>"',;:\\()[\]]+\.[A-Za-z]{2,}$/.test(v);
const list = v => Array.isArray(v) ? v : [];
const item = async (coll, id) => { const r = id && await store.get("records", coll + "__" + id); if (!r || r.coll !== coll) return null; try { return JSON.parse(r.data); } catch { return null; } };
export function localTime(ms, zone = ZONE) {
  let f; try { f = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }); } catch { f = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }); }
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return { day: p.year + "-" + p.month + "-" + p.day, hour: Number(p.hour) };
}
const shift = (day, n) => new Date(Date.parse(day + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

// ---------- settings: one set for the whole system, with optional changes per clinic ----------
export const DEFAULTS = { failedLimit: 5, failedMinutes: 10, hoursStart: 6, hoursEnd: 21, chartLimit: 60, exportLimit: 15, blockForeign: false };
let cache = { at: 0, v: null };
export async function settings(fresh = false) {
  if (!fresh && cache.v && Date.now() - cache.at < 30000) return cache.v;
  const d = await store.get(CONFIG, "main"); let v = {}; try { v = d ? JSON.parse(d.data) : {}; } catch {}
  cache = { at: Date.now(), v: { system: { ...DEFAULTS, ...v.system }, clinics: v.clinics || {}, recipients: list(v.recipients), travel: list(v.travel), updatedAt: d?.updatedAt || "" } };
  return cache.v;
}
const rulesFor = (s, clinic) => ({ ...s.system, ...(s.clinics[clinic]?.rules || {}) });
const traveling = (s, staff, day) => list(s.travel).some(t => t.staff === staff && t.from <= day && day <= t.to);

// ---------- recording ----------
const who = me => ({ uid: me.uid, who: line(me.name || (me.kind === "admin" ? "Organization administrator" : me.email || "Staff"), 100), role: me.role || "", staff: me.recordId || "", clinic: me.clinic || "" });
async function record(id, kind, f, now = Date.now()) {
  const fields = { kind, at: iso(now), day: localTime(now).day, ...f };
  try { await store.commit([{ coll: EVENTS, id, fields, createOnly: true }]); return { _id: id, ...fields }; } catch (e) { if (await store.get(EVENTS, id)) return null; throw e; }
}
const place = ip => { const c = countryOf(ip); return { ip: ip || "", country: c }; };
const network = ip => net.isIP(ip) === 6 ? ip.toLowerCase().split(":").slice(0, 2).join(":") : ip.split(".").slice(0, 2).join(".");
const at = (ms, zone = ZONE) => new Date(ms).toLocaleString("en-US", { timeZone: zone, dateStyle: "medium", timeStyle: "short" });
const from = e => (e.ip || "an unknown address") + (e.country ? " (" + countryName(e.country) + ")" : " (country unknown)");

// A finding is stored once; urgent ones are emailed as soon as they appear.
export async function flag(id, f, now = Date.now()) {
  const fields = { day: localTime(now).day, at: iso(now), status: "open", ...f, clinics: JSON.stringify([...new Set(list(f.clinics).filter(Boolean))]) };
  try { await store.commit([{ coll: FLAGS, id, fields, createOnly: true }]); } catch (e) { if (await store.get(FLAGS, id)) return false; throw e; }
  if (fields.level === "urgent") await urgentEmail({ _id: id, ...fields }).catch(e => console.error("security alert email", e.message));
  return true;
}

export async function noteSignIn(me, ip, now = Date.now()) {
  if (!["admin", "staff"].includes(me?.kind)) return;
  const w = who(me), p = place(ip), e = await record("in-" + hash(me.uid, me.authTime || localTime(now).day, ip), "signin", { ...w, ...p }, now); if (!e) return;
  const s = await settings(), day = e.day, clinics = [w.clinic], label = w.who + (w.role ? " (" + w.role + ")" : "");
  if (isForeign(p.country) && !(me.kind === "staff" && traveling(s, w.staff, day))) await flag("foreign-" + hash(me.uid, p.country, day), { rule: "foreign", level: "urgent", clinics, uid: w.uid, title: "Sign-in from outside the US", detail: label + " signed in from " + from(e) + " on " + at(now) + "." }, now);
  // A success right after many failures can mean a guessed password.
  const r = rulesFor(s, w.clinic), since = now - 60 * MIN, account = me.email ? hash("account", me.email) : "";
  const fails = (await store.query(EVENTS, [["kind", "failed"], ["day", day]])).filter(x => Date.parse(x.at) >= since && (account && x.account === account || ip && x.ip === ip));
  if (fails.length >= r.failedLimit) await flag("guessed-" + hash(me.uid, day), { rule: "guessed", level: "urgent", clinics, uid: w.uid, title: "Sign-in after repeated failures", detail: label + " signed in from " + from(e) + " after " + fails.length + " failed attempts in the past hour. If this wasn\u2019t them, reset their password and suspend the account." }, now);
  // Places this person has used before. The first one is the starting point, not a finding.
  const seen = await store.get(SEEN, me.uid), nets = seen ? JSON.parse(seen.networks) : {}, key = ip ? network(ip) : "", known = Object.keys(nets).length;
  if (key) {
    if (known && !nets[key] && !isForeign(p.country)) await flag("place-" + hash(me.uid, key), { rule: "place", level: "review", clinics, uid: w.uid, title: "Sign-in from a new place", detail: label + " signed in from " + from(e) + ", a network they hadn\u2019t used before." }, now);
    nets[key] = day; await store.commit([{ coll: SEEN, id: me.uid, fields: { networks: JSON.stringify(Object.fromEntries(Object.entries(nets).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 60))) } }]);
  }
}

// Refuses staff outside the US when that setting is on. Off by default; never applies to the administrator.
export async function requireCountry(me, ip) {
  if (me?.kind !== "staff") return; const s = await settings(); if (!rulesFor(s, me.clinic).blockForeign) return;
  const c = countryOf(ip); if (!isForeign(c) || traveling(s, me.recordId, localTime(Date.now()).day)) return;
  fail(403, "This clinic can\u2019t be opened from outside the United States. Ask your administrator to approve your travel dates.");
}
export const noteBlocked = (me, ip, why, now = Date.now()) => record("bl-" + hash(me.uid, ip, why, Math.floor(now / (10 * MIN))), "blocked", { ...who(me), ...place(ip), detail: why }, now);

// Failed sign-ins, reported by the sign-in page. No password is ever sent here. Capped per address so it can't be used to flood the log.
const heard = new Map();
export async function noteFailure(body, ip, now = Date.now()) {
  const email = String(body?.email || "").trim().toLowerCase(); if (!emailOk(email) || !ip) return { ok: true };
  const slot = Math.floor(now / (60 * MIN)), k = ip + "|" + slot, n = (heard.get(k) || 0) + 1, all = (heard.get("|" + slot) || 0) + 1;
  if (heard.size > 5000) heard.clear(); heard.set(k, n); heard.set("|" + slot, all); if (n > 60 || all > 1500) return { ok: true };
  const u = (await store.query("users", [["email", email]]))[0], owner = email === OWNER(), staff = u?.kind === "staff" ? await item("staff", u.recordId) : null;
  const type = owner || u?.kind === "admin" ? "admin" : u?.kind || "unknown", clinic = u?.kind === "patient" || u?.kind === "staff" ? u.clinic || "" : "";
  const e = { account: hash("account", email), type, clinic, uid: u?._id || "", who: type === "admin" ? "Organization administrator" : staff ? line(staff.name, 100) : type === "patient" ? "a patient portal account" : "an email with no account", ...place(ip) };
  await record("no-" + crypto.randomUUID(), "failed", e, now);
  await checkFailures(e, now); return { ok: true };
}
async function checkFailures(e, now) {
  const s = await settings(), day = localTime(now).day, rows = (await store.query(EVENTS, [["kind", "failed"], ["day", day]])).map(x => ({ ...x, t: Date.parse(x.at) }));
  const r = rulesFor(s, e.clinic), mins = r.failedMinutes, recent = rows.filter(x => x.t > now - mins * MIN);
  const ipRows = recent.filter(x => x.ip === e.ip), hourIp = rows.filter(x => x.ip === e.ip && x.t > now - 60 * MIN), accounts = new Set(hourIp.map(x => x.account));
  const clinicsOf = l => l.map(x => x.clinic), names = l => JSON.stringify([...new Map(l.map(x => [x.who + x.clinic, { who: x.who, clinic: x.clinic }])).values()].slice(0, 12)), staffHit = l => l.some(x => ["staff", "admin", "unknown"].includes(x.type));
  const slot = Math.floor(now / (60 * MIN));
  if (ipRows.length >= r.failedLimit) await flag("rapid-" + hash(e.ip, slot), { rule: "rapid", level: staffHit(ipRows) || isForeign(e.country) ? "urgent" : "review", clinics: clinicsOf(ipRows), uid: "", title: "Back-to-back failed sign-ins from one address", detail: ipRows.length + " failed attempts within " + mins + " minutes from " + from(e) + ".", tried: names(ipRows) }, now);
  if (accounts.size >= 4) await flag("many-" + hash(e.ip, slot), { rule: "many", level: "urgent", clinics: clinicsOf(hourIp), uid: "", title: "One address tried several accounts", detail: accounts.size + " different accounts were tried within an hour from " + from(e) + ".", tried: names(hourIp) }, now);
  const acct = rows.filter(x => x.account === e.account && x.t > now - 60 * MIN), places = new Set(acct.map(x => x.ip));
  if (acct.length >= r.failedLimit && places.size >= 3) await flag("spread-" + hash(e.account, slot), { rule: "spread", level: "urgent", clinics: [e.clinic], uid: e.uid, title: "One account tried from several addresses", detail: acct.length + " failed attempts for " + e.who + " within an hour, from " + places.size + " different addresses." }, now);
}

const people = new Map();
async function staffNames(clinic) {
  const c = people.get(clinic); if (c && Date.now() - c.at < 5 * MIN) return c.names;
  const names = new Set((await store.query("records", [["coll", "staff"], ["clinic", clinic]])).map(r => key(JSON.parse(r.data).name)).filter(Boolean)); people.set(clinic, { at: Date.now(), names }); return names;
}
const words = n => String(n || "").split(",")[0].toLowerCase().normalize("NFD").replace(/[^a-z\s-]/g, "").trim().split(/\s+/).filter(Boolean);
const key = n => { const w = words(n); return w.length > 1 ? w[0] + " " + w.at(-1) : ""; };
export async function noteChart(me, body, ip, now = Date.now()) {
  if (!["admin", "staff"].includes(me?.kind)) fail(403, "Staff only."); if (!idOk(body?.patient)) fail(400, "Choose a patient.");
  const row = await store.get("records", "patients__" + body.patient); if (!row || me.kind === "staff" && row.clinic !== me.clinic) fail(404, "Patient not found.");
  const p = JSON.parse(row.data), w = { ...who(me), clinic: row.clinic }, e = await record("ch-" + hash(me.uid, body.patient, localTime(now).day), "chart", { ...w, ...place(ip), patient: body.patient }, now); if (!e) return { ok: true };
  const mine = words(me.name), theirs = words(p.name), season = e.day.slice(0, 4) + Math.floor((Number(e.day.slice(5, 7)) - 1) / 3), label = w.who + (w.role ? " (" + w.role + ")" : "");
  const coworker = key(p.name) && key(p.name) !== key(me.name) && (await staffNames(row.clinic)).has(key(p.name)), self = key(p.name) && key(p.name) === key(me.name), family = !self && mine.length > 1 && theirs.length > 1 && mine.at(-1).length > 2 && mine.at(-1) === theirs.at(-1);
  if (self || coworker || family) await flag("related-" + hash(me.uid, body.patient, season), { rule: "related", level: "review", clinics: [row.clinic], uid: w.uid, patient: body.patient, title: self ? "Opened a chart that may be their own" : coworker ? "Opened a coworker\u2019s chart" : "Opened a chart with the same last name", detail: label + " opened a chart that " + (self ? "matches their own name" : coworker ? "matches the name of someone on staff" : "shares their last name") + ". Check that it was for their work." }, now);
  return { ok: true };
}

// Records leaving the EHR and access changes, taken from the activity log entries the server is saving.
const KINDS = [["export", /migration export|records export|Downloaded selected record package|Exported /i], ["print", /printed|print requested/i], ["fax", /^Faxed patient records/i], ["release", /released|external record delivery/i], ["access", /access (updated|changed|suspended|restored)|permission|view-only access:|Set as provider|Provider role|Clinic suspended|Clinic restored|staff account|Login location limits|Outbound fax turned/i], ["delete", /deleted|removed patient/i]];
export async function noteActivity(me, clinic, msg, ip = "", rid = crypto.randomUUID(), now = Date.now()) {
  if (!["admin", "staff"].includes(me?.kind)) return; const m = String(msg || ""), kind = KINDS.find(([, re]) => re.test(m))?.[0]; if (!kind || /Signed encounter note viewed/.test(m)) return;
  const w = { ...who(me), clinic: clinic || me.clinic || "" }, e = await record("ac-" + hash(rid), kind, { ...w, ...place(ip) }, now); if (!e) return;
  if (kind === "export" && /Authorized (migration|records) export/i.test(m)) await flag("bulk-" + hash(me.uid, clinic, Math.floor(now / (10 * MIN))), { rule: "bulk", level: "urgent", clinics: [w.clinic], uid: w.uid, title: "Clinic records exported", detail: w.who + (w.role ? " (" + w.role + ")" : "") + " downloaded a full records export on " + at(now) + (ip ? " from " + from(e) : "") + ". If you didn\u2019t expect this, act now." }, now);
}
export const noteSuspended = (email, ip, now = Date.now()) => record("su-" + hash(email, ip, Math.floor(now / (60 * MIN))), "suspended", { account: hash("account", email), who: "", clinic: "", ...place(ip) }, now);

// ---------- daily check ----------
export async function reviewDay(day, now = Date.now()) {
  const s = await settings(true), ev = await store.query(EVENTS, [["day", day]]), zones = new Map(), byUser = new Map();
  for (const r of await store.query("records", [["coll", "clinics"]])) { const c = JSON.parse(r.data); zones.set(c.id, { name: c.name || "Clinic", zone: c.scheduling?.timezone || ZONE }); }
  for (const e of ev) if (e.uid && ["admin", "staff"].includes(e.type || "staff")) { const u = byUser.get(e.uid) || { rows: [], charts: 0, out: 0 }; u.rows.push(e); if (e.kind === "chart") u.charts++; if (["export", "print", "fax", "release"].includes(e.kind)) u.out++; byUser.set(e.uid, u); }
  const past = (await Promise.all(Array.from({ length: 14 }, (_, i) => store.get(DAYS, shift(day, -i - 1))))).filter(Boolean).map(d => JSON.parse(d.charts || "{}"));
  const put = (id, f) => flag(id, { ...f, day }, now);
  for (const [uid, u] of byUser) {
    const e = u.rows[0], label = e.who + (e.role ? " (" + e.role + ")" : ""), clinics = u.rows.map(x => x.clinic), r = rulesFor(s, e.clinic), usual = past.map(d => d[uid]).filter(Boolean), avg = usual.length ? usual.reduce((a, b) => a + b, 0) / usual.length : 0;
    if (u.charts >= r.chartLimit || usual.length >= 5 && u.charts >= 20 && u.charts >= avg * 3) await put("charts-" + hash(uid, day), { rule: "charts", level: "review", clinics, uid, title: "Unusually many charts opened", detail: label + " opened " + u.charts + " different charts" + (avg ? ", compared with about " + Math.round(avg) + " on a usual day." : ".") });
    if (u.out >= r.exportLimit) await put("out-" + hash(uid, day), { rule: "out", level: "review", clinics, uid, title: "Many records printed, faxed or downloaded", detail: label + " printed, faxed, released or downloaded records " + u.out + " times." });
    const late = u.rows.filter(x => ["signin", "chart", "export", "print", "fax", "release"].includes(x.kind)).filter(x => { const q = rulesFor(s, x.clinic), h = localTime(Date.parse(x.at), zones.get(x.clinic)?.zone).hour; return h < q.hoursStart || h >= q.hoursEnd; });
    if (late.length) await put("late-" + hash(uid, day), { rule: "late", level: "review", clinics: late.map(x => x.clinic), uid, title: "Activity outside usual hours", detail: label + " was active outside the usual hours. First: " + at(Math.min(...late.map(x => Date.parse(x.at))), zones.get(late[0].clinic)?.zone) + "." });
    const nets = new Set(u.rows.filter(x => x.kind === "signin" && x.ip).map(x => network(x.ip))); if (nets.size >= 4) await put("nets-" + hash(uid, day), { rule: "nets", level: "review", clinics, uid, title: "One account used from many places", detail: label + " signed in from " + nets.size + " different networks in one day." });
    const blocked = u.rows.filter(x => x.kind === "blocked"); if (blocked.length >= 3) await put("blocked-" + hash(uid, day), { rule: "blocked", level: "review", clinics, uid, title: "Repeated blocked sign-ins", detail: label + " was blocked " + blocked.length + " times, last from " + from(blocked.at(-1)) + "." });
  }
  const susp = ev.filter(x => x.kind === "suspended"); if (susp.length) await put("suspended-" + day, { rule: "suspended", level: "review", clinics: [], uid: "", title: "Sign-in attempts with a suspended account", detail: susp.length + " attempt" + (susp.length === 1 ? "" : "s") + ", last from " + from(susp.at(-1)) + "." });
  await store.commit([{ coll: DAYS, id: day, fields: { charts: JSON.stringify(Object.fromEntries([...byUser].filter(([, u]) => u.charts).map(([k, u]) => [k, u.charts]))) } }]);
  return { events: ev, clinics: zones };
}
const COUNTS = [["signin", "Sign-ins"], ["failed", "Failed sign-ins"], ["blocked", "Blocked sign-ins"], ["chart", "Charts opened"], ["export", "Downloads and exports"], ["print", "Prints"], ["fax", "Faxes"], ["release", "Records released"], ["access", "Access and permission changes"], ["delete", "Deletions"]];
const tally = (ev, full=true) => COUNTS.filter(([k])=>full||!restrictedSecurityEvent({kind:k})).map(([k, l]) => [l, ev.filter(e => e.kind === k).length]);
// One address can try accounts at several clinics; a clinic's view and report name only its own people.
const detailFor = (f, scope) => { const t = JSON.parse(f.tried || "[]"), mine = [...new Set(t.filter(x => scope === "all" || x.clinic === scope).map(x => x.who))].slice(0, 5); return f.detail + (mine.length ? " Accounts tried" + (scope === "all" ? "" : " at this clinic") + ": " + mine.join(", ") + "." : ""); };
const seesFlag = (f, scope) => scope === "all" || JSON.parse(f.clinics || "[]").includes(scope);
const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const longDay = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
function email(title, intro, flags, counts, foot) {
  const items = flags.map(f => '<li style="margin:0 0 12px"><strong>' + (f.level === "urgent" ? "Urgent: " : "") + esc(f.title) + "</strong><br>" + esc(f.detail) + "</li>").join("");
  const html = '<!doctype html><html><body style="margin:0;background:#eef3f7;font-family:Arial,Helvetica,sans-serif;color:#193241"><div style="max-width:620px;margin:0 auto;padding:24px 16px"><div style="background:#fff;border-radius:12px;padding:26px"><p style="margin:0 0 6px;font-size:13px;color:#55707f">EdgeClinical EHR security check</p><h1 style="font-size:21px;margin:0 0 12px">' + esc(title) + '</h1><p style="font-size:15px;line-height:1.5">' + esc(intro) + "</p>" + (items ? '<ul style="padding-left:18px;font-size:15px;line-height:1.5">' + items + "</ul>" : "") + (counts ? '<table style="border-collapse:collapse;font-size:14px;margin:16px 0">' + counts.map(([l, n]) => '<tr><td style="padding:5px 24px 5px 0;border-bottom:1px solid #e3ebf0">' + esc(l) + '</td><td style="padding:5px 0;border-bottom:1px solid #e3ebf0;text-align:right">' + n + "</td></tr>").join("") + "</table>" : "") + '<p style="font-size:13px;color:#55707f;line-height:1.5">' + esc(foot) + "</p></div></div></body></html>";
  const text = [title, intro, ...flags.map(f => "- " + (f.level === "urgent" ? "URGENT: " : "") + f.title + ". " + f.detail), ...(counts ? counts.map(([l, n]) => l + ": " + n) : []), foot].join("\n\n");
  return { html, text };
}
const FOOT = "These are things to check, not proof of a breach. Patient names are left out on purpose. To review, the administrator can sign in at " + SITE + " and open Security monitor.";
const audience = async (scopeOf, urgent) => { const s = await settings(true), out = new Map(); if (OWNER()) out.set(OWNER() + "|all", { email: OWNER(), scope: "all" }); for (const r of s.recipients) if (!urgent || r.urgent) if (r.scope === "all" || !scopeOf || scopeOf.includes(r.scope)) out.set(r.email + "|" + r.scope, r); return [...out.values()]; };
// An email address or clinic scope alone doesn't grant administrator access.
// Only the owner or a current organization administrator may receive the
// sensitive rows in a whole-system report. All clinic-scoped reports are
// limited, even if the address was previously configured for urgent alerts.
async function fullReport(r) {
  if(r.scope !== "all")return false;
  if(OWNER() && r.email.toLowerCase()===OWNER())return true;
  const users=await store.query("users",[["email",r.email.toLowerCase()]]);
  return users.length===1&&users[0].kind==="admin"&&users[0].role==="Administrator"&&users[0].status==="Active";
}
async function urgentEmail(f) {
  const sent = new Set(), clinics = JSON.parse(f.clinics || "[]");
  for (const r of await audience(clinics, true)) { if (sent.has(r.email) || restrictedSecurityFlag(f) && !await fullReport(r)) continue; sent.add(r.email); const m = email("Urgent: " + f.title, "The EHR noticed this just now:", [{ ...f, detail: detailFor(f, r.scope) }], null, FOOT); await sendMail({ to: r.email, subject: "Urgent security alert: " + f.title, ...m }).catch(e => console.error("security alert email", e.message)); }
}
async function dailyEmails(day, events, clinics) {
  const flags = await store.query(FLAGS, [["day", day]]); flags.sort((a, b) => (a.level === "urgent" ? 0 : 1) - (b.level === "urgent" ? 0 : 1)); let sent = 0, failed = 0;
  for (const r of await audience(null, false)) {
    const full = await fullReport(r), mine = flags.filter(f => seesFlag(f, r.scope) && (full || !restrictedSecurityFlag(f))), ev = (r.scope === "all" ? events : events.filter(e => e.clinic === r.scope)).filter(e=>full||!restrictedSecurityEvent(e)), name = r.scope === "all" ? "all clinics" : clinics.get(r.scope)?.name; if (!name) continue;
    const m = email("Daily report for " + longDay(day), (mine.length ? mine.length + " item" + (mine.length === 1 ? "" : "s") + " to review" : "Nothing unusual was found") + " for " + name + ".", mine.slice(0, 40).map(f => ({ ...f, detail: detailFor(f, r.scope) })), tally(ev,full), (mine.length > 40 ? "Only the first 40 items are listed. " : "") + FOOT);
    try { await sendMail({ to: r.email, subject: "Daily security report: " + (mine.length ? mine.length + " to review" : "nothing unusual") + (r.scope === "all" ? "" : " \u00b7 " + line(name, 60)), ...m }); sent++; } catch (e) { failed++; console.error("daily security report", e.message); }
  }
  return { sent, failed, flags: flags.length };
}
// Runs from normal use and the existing scheduled jobs. Each finished day is reported once, after 7 a.m. Central.
let lastTry = 0;
export async function runDaily(force = false, now = Date.now()) {
  if (!force && now - lastTry < 10 * MIN) return { skipped: true }; lastTry = now;
  const t = localTime(now); if (t.hour < 7) return { waiting: true }; const done = [], first = await store.get(REPORTS, "start"); if (!first) await store.commit([{ coll: REPORTS, id: "start", fields: { day: t.day }, createOnly: true }]).catch(() => {}); const began = first?.day || t.day;
  for (const n of [3, 2, 1]) {
    const day = shift(t.day, -n); if (day < began) continue; const old = await store.get(REPORTS, day), tries = Number(old?.tries || 0);
    if (old && !(old.status === "failed" && tries < 5) && !(old.status === "working" && now - Date.parse(old.at) > 20 * MIN && tries < 5)) continue;
    if (!old) { try { await store.commit([{ coll: REPORTS, id: day, fields: { status: "working", at: iso(now), tries: "1" }, createOnly: true }]); } catch { continue; } } else await store.commit([{ coll: REPORTS, id: day, fields: { status: "working", at: iso(now), tries: String(tries + 1) } }]);
    try { const r = await reviewDay(day, now), m = await dailyEmails(day, r.events, r.clinics); await store.commit([{ coll: REPORTS, id: day, fields: { status: m.sent || !m.failed ? "sent" : "failed", at: iso(now), tries: String(tries + 1), sent: String(m.sent), failed: String(m.failed), flags: String(m.flags) } }]); done.push(day); }
    catch (e) { console.error("daily security check", e.message); await store.commit([{ coll: REPORTS, id: day, fields: { status: "failed", at: iso(now), tries: String(tries + 1) } }]); }
  }
  return { done };
}

// ---------- page ----------
function cleanRules(r, base) {
  const out = {}, num = (k, lo, hi, l) => { if (r?.[k] === undefined || r[k] === "" || r[k] === null) return; const n = Number(r[k]); if (!Number.isInteger(n) || n < lo || n > hi) fail(400, l + " must be a whole number from " + lo + " to " + hi + "."); out[k] = n; };
  num("failedLimit", 3, 50, "Failed sign-ins"); num("failedMinutes", 1, 60, "Minutes"); num("hoursStart", 0, 23, "Opening hour"); num("hoursEnd", 1, 24, "Closing hour"); num("chartLimit", 10, 1000, "Charts per day"); num("exportLimit", 3, 1000, "Prints and downloads");
  if (typeof r?.blockForeign === "boolean") out.blockForeign = r.blockForeign; const m = { ...base, ...out }; if (m.hoursStart >= m.hoursEnd) fail(400, "Usual hours must end after they start."); return out;
}
export async function securityApi(me, method, action, params, body, ip) {
  if (action === "chart" && method === "POST") return noteChart(me, body, ip);
  const admin = me?.kind === "admin", s = await settings(true), scope = (method === "GET" ? params.get("clinic") : body?.clinic) || "all";
  // A clinic's page opens for a subadministrator of that clinic only after the administrator approves that person.
  const viewer = me?.kind === "staff" && me.role === "Subadministrator" && scope === me.clinic && list(s.clinics[me.clinic]?.viewers).includes(me.recordId);
  if (!admin && !viewer) fail(403, "The administrator hasn\u2019t approved your access to the security monitor.");
  if (scope !== "all" && !(idOk(scope) && await item("clinics", scope))) fail(404, "Clinic not found.");
  if (method === "GET" && action === "status") {
    const today = localTime(Date.now()).day, days = Array.from({ length: 7 }, (_, i) => shift(today, -i)), ev = (await Promise.all(days.map(d => store.query(EVENTS, [["day", d]])))).flat().filter(e => (scope === "all" || e.clinic === scope) && (admin || !restrictedSecurityEvent(e)));
    const flags = (await store.query(FLAGS, [])).filter(f => seesFlag(f, scope) && (admin || f.uid !== me.uid && !restrictedSecurityFlag(f))).sort((a, b) => b.at.localeCompare(a.at));
    const open = flags.filter(f => f.status === "open"), shown = [...open.slice(0, 200), ...flags.filter(f => f.status !== "open").slice(0, 50)];
    return { scope, admin, today: tally(ev.filter(e => e.day === today),admin), week: tally(ev,admin), open: open.length,
      flags: shown.map(f => ({ id: f._id, day: f.day, at: f.at, level: f.level, title: f.title, detail: detailFor(f, scope), clinics: JSON.parse(f.clinics || "[]").filter(c => scope === "all" || c === scope), patient: f.patient || "", status: f.status, by: f.reviewedBy || "", reviewedAt: f.reviewedAt || "", note: f.note || "" })),
      signins: admin ? ev.filter(e => ["signin", "blocked"].includes(e.kind)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60).map(e => ({ at: e.at, who: e.who, role: e.role, clinic: e.clinic, ip: e.ip, country: e.country ? countryName(e.country) : "Unknown", foreign: isForeign(e.country), blocked: e.kind === "blocked" })) : [],
      listDate: countryListDate(), ...(admin ? { settings: { system: s.system, clinics: s.clinics, recipients: s.recipients, travel: s.travel, updatedAt: s.updatedAt }, owner: OWNER(), reports: (await Promise.all(days.slice(1).map(d => store.get(REPORTS, d)))).filter(Boolean).map(r => ({ day: r._id, status: r.status, sent: r.sent || "0", flags: r.flags || "0" })) } : {}) };
  }
  if (!admin) fail(403, "Only the administrator can change the security monitor.");
  if (method !== "POST") fail(405, "Method not allowed.");
  const now = iso();
  if (action === "review") {
    const f = idOk(body.id) && await store.get(FLAGS, body.id); if (!f) fail(404, "Item not found."); if (!["reviewed", "open"].includes(body.status)) fail(400, "Choose reviewed or open."); const { _id, ...rest } = f;
    await store.commit([{ coll: FLAGS, id: _id, fields: { ...rest, status: body.status, note: line(body.note, 500), reviewedBy: body.status === "open" ? "" : line(me.name || me.email || "Administrator", 100), reviewedAt: body.status === "open" ? "" : now } }]); return { ok: true };
  }
  if (action === "sample") { const m = email("Sample daily report", "This is a sample. Your real report arrives each morning after 7.", [{ level: "review", title: "Example item", detail: "Example Person (Nurse) signed in from a network they hadn\u2019t used before." }], COUNTS.map(([, l]) => [l, 0]), FOOT); if (!OWNER()) fail(409, "No administrator email is set."); await sendMail({ to: OWNER(), subject: "Sample daily security report", ...m }); return { ok: true, to: OWNER() }; }
  if (action !== "settings") fail(404, "Not found."); if ((body.expected || "") !== s.updatedAt) fail(409, "These settings changed. Close this window and open it again.");
  const next = { system: s.system, clinics: { ...s.clinics }, recipients: s.recipients, travel: s.travel };
  if (body.rules) { if (scope === "all") next.system = { ...DEFAULTS, ...cleanRules(body.rules, DEFAULTS) }; else next.clinics[scope] = { ...next.clinics[scope], rules: cleanRules(body.rules, s.system) }; }
  if (body.viewers) { if (scope === "all" || !Array.isArray(body.viewers) || body.viewers.length > 20) fail(400, "Choose a clinic."); for (const v of body.viewers) { const u = idOk(v) && await item("staff", v); if (!u || u.clinic !== scope || u.role !== "Subadministrator") fail(400, "Only that clinic\u2019s subadministrators can be approved."); } next.clinics[scope] = { ...next.clinics[scope], viewers: [...new Set(body.viewers)] }; }
  if (body.recipients) {
    if (!Array.isArray(body.recipients) || body.recipients.length > 30) fail(400, "Add up to 30 people."); const seen = new Set();
    next.recipients = await Promise.all(body.recipients.map(async r => { const e = String(r?.email || "").trim().toLowerCase(), to = r?.scope || "all"; if (!emailOk(e)) fail(400, "\u201c" + line(r?.email, 60) + "\u201d isn\u2019t a valid email address."); if (to !== "all" && !(idOk(to) && await item("clinics", to))) fail(400, "Choose a clinic for " + e + "."); if (seen.has(e + to)) fail(400, e + " is listed twice."); seen.add(e + to); return { email: e, name: line(r.name, 80), scope: to, urgent: r.urgent === true }; }));
  }
  if (body.travel) {
    if (!Array.isArray(body.travel) || body.travel.length > 100) fail(400, "Add up to 100 trips."); const d = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") && Number.isFinite(Date.parse(v));
    next.travel = await Promise.all(body.travel.map(async t => { if (!(idOk(t?.staff) && await item("staff", t.staff))) fail(400, "Choose a staff member for each trip."); if (!d(t.from) || !d(t.to) || t.to < t.from || Date.parse(t.to) - Date.parse(t.from) > 120 * 864e5) fail(400, "Enter trip dates of up to 120 days."); return { staff: t.staff, from: t.from, to: t.to }; }));
  }
  const a = { id: "security-" + crypto.randomUUID(), clinic: scope === "all" ? "" : scope, role: "Administrator", time: now, msg: "Security monitor settings changed: " + ["rules", "viewers", "recipients", "travel"].filter(k => body[k]).join(", ") };
  await store.commit([{ coll: CONFIG, id: "main", fields: { data: JSON.stringify(next), updatedAt: now, updatedBy: me.uid } }, { coll: "records", id: "audit__" + a.id, fields: { coll: "audit", rid: a.id, clinic: a.clinic, patient: "", data: JSON.stringify(a), updatedAt: now, updatedBy: me.uid } }]);
  cache = { at: 0, v: null }; return { ok: true };
}
export async function mayView(me) { if (me?.kind === "admin") return true; if (me?.kind !== "staff" || me.role !== "Subadministrator") return false; return list((await settings()).clinics[me.clinic]?.viewers).includes(me.recordId); }
