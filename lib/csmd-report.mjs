// Tennessee CSMD dispensation reporting (ASAP 4.2A) with SFTP upload to Bamboo Health.
// Reports every Schedule II-V dispense (classified in the CSMD catalog) that has not been
// reported in production, plus revisions and voids of reported ones. Days with nothing to
// report send a zero report. Test files (TH07 = T) never count as reported.
//
// Settings (Cloud Run env): CSMD_SFTP_HOST (default www.tnrxreport.com), CSMD_SFTP_PORT (22),
// CSMD_SFTP_DIR (default /), CSMD_SFTP_USER, CSMD_SFTP_PASSWORD (Secret Manager),
// CSMD_SFTP_HOSTKEY (base64 SHA-256 of the server host key, required),
// CSMD_REPORT_CLINIC (clinic id), CSMD_REPORT_MODE (test | live), CSMD_REPORT_START (YYYY-MM-DD).
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { writeFile, rm, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";
import { csmdSiteProfile } from "./csmd-site.mjs";

const LOG = "csmdSubmissions", FIX = "csmdReportFixes";
const CONTROLLED = ["II", "III", "IV", "V"];
const fail = (s, m) => { throw new HttpError(s, m); };
const validId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v);
const dateOk = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
const sha = v => crypto.createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex");
const env = k => String(process.env[k] || "").trim();
const records = async (c, coll) => (await store.query("records", [["clinic", c], ["coll", coll]])).map(r => JSON.parse(r.data)).filter(x => x.clinic === c);

// ASAP text: '*' between elements, '~' after each segment. Strip characters that would break the file.
const val = v => String(v ?? "").replace(/[*~:\\^|\r\n\t]/g, " ").replace(/\s+/g, " ").trim();
const seg = (...f) => f.map(val).join("*") + "~";
const ymd = d => String(d || "").replace(/-/g, "");
const digits = v => String(v || "").replace(/\D/g, "");
const phone10 = v => { const d = digits(v).replace(/^1(?=\d{10}$)/, ""); return /^\d{10}$/.test(d) ? d : ""; };
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

export function config() {
  return {
    host: env("CSMD_SFTP_HOST") || "sftp.tncsmd.com", port: Number(env("CSMD_SFTP_PORT") || 22),
    dir: (env("CSMD_SFTP_DIR") || "/").replace(/\/?$/, "/"), user: env("CSMD_SFTP_USER"),
    hasPassword: !!env("CSMD_SFTP_PASSWORD"), hostKey: env("CSMD_SFTP_HOSTKEY"),
    clinic: env("CSMD_REPORT_CLINIC"), mode: env("CSMD_REPORT_MODE") === "live" ? "live" : "test",
    start: dateOk(env("CSMD_REPORT_START")) ? env("CSMD_REPORT_START") : ""
  };
}

// Split "Keith Jenkins, DNP, FNP-C" or "Jenkins, Keith" into first / middle / last.
export function splitName(full) {
  let s = String(full || "").trim();
  if (/^[^,]+,\s*[^,]+$/.test(s) && !/\b(MD|DO|DNP|NP|PA|APRN|FNP|PMHNP|RN|PhD|PharmD)\b/i.test(s.split(",")[1])) {
    const [last, rest] = s.split(",").map(x => x.trim()); const p = rest.split(/\s+/); return { first: p[0] || "", middle: p.slice(1).join(" "), last };
  }
  s = s.split(",")[0].replace(/^(dr|mr|mrs|ms|miss)\.?\s+/i, "").trim();
  const p = s.split(/\s+/).filter(Boolean);
  if (p.length === 1) return { first: "", middle: "", last: p[0] };
  return { first: p[0] || "", middle: p.slice(1, -1).join(" "), last: p.at(-1) || "" };
}

// Days' supply from quantity and frequency, when the directions are unambiguous.
export function daysSupply(qty, dose, frequency) {
  const f = String(frequency || "").toLowerCase(), q = Number(qty);
  if (!Number.isFinite(q) || q <= 0) return 0;
  const perDose = Math.max(1, Number(String(dose || "").match(/^\s*(\d+(?:\.\d+)?)\s*(tab|tablet|cap|capsule|each|pill)s?\b/i)?.[1] || 1));
  const table = [[/\b(once daily|daily|every day|qd|q24h|once a day|each morning|every morning|qam|at bedtime|qhs|nightly)\b/, 1], [/\b(twice daily|bid|two times (a|per) day|q12h)\b/, 2], [/\b(three times daily|tid|q8h)\b/, 3], [/\b(four times daily|qid|q6h)\b/, 4], [/\b(once weekly|weekly|every week|q7d|once a week)\b/, 1 / 7]];
  for (const [re, perDay] of table) if (re.test(f)) return Math.max(1, Math.round(q / (perDose * perDay)));
  return 0;
}
const unitCode = u => /\bml\b|millilit/i.test(u || "") ? "02" : /\b(g|gm|gram)s?\b/i.test(u || "") ? "03" : "01";
const payType = ins => { const s = String(ins || "").toLowerCase(); if (!s || /self|cash|private pay|none/.test(s)) return "01"; if (/medicaid|tenncare/.test(s)) return "02"; if (/medicare/.test(s)) return "03"; if (/tricare|military|va\b/.test(s)) return "05"; if (/workers/.test(s)) return "06"; return "04"; };
const sexCode = p => { const s = String(p.sexAtBirth || p.sex || "").toLowerCase(); return s.startsWith("f") ? "F" : s.startsWith("m") ? "M" : "U"; };

// Collect what must be reported up to `to`, with problems that block individual records.
async function gather(c, to, mode) {
  const cfg = config();
  const [dispenses, patients, creds, catalog, reviews, fixes, logs, clinicRow] = await Promise.all([
    records(c, "dispenses"), records(c, "patients"), records(c, "providerCredentials"), store.query("csmdCatalog", [["clinic", c]]),
    store.query("csmdReview", [["clinic", c]]), store.query(FIX, [["clinic", c]]), store.query(LOG, [["clinic", c]]), store.get("records", "clinics__" + c)]);
  const clinic = clinicRow ? JSON.parse(clinicRow.data) : {};
  const sched = new Map(catalog.map(x => [x.item, x])), excluded = new Set(reviews.filter(r => r.disposition === "excluded").map(r => r.dispense));
  const fixBy = new Map(fixes.map(x => [x.dispense, x])), pat = new Map(patients.map(p => [p.id, p]));
  // Production history: last digest sent per dispense, and whether its void was sent.
  const sent = new Map();
  for (const l of logs.filter(l => l.status === "Sent" && l.mode === "live").sort((a, b) => a.at.localeCompare(b.at)))
    for (const e of JSON.parse(l.items || "[]")) sent.set(e.id, e);
  const lastTo = logs.filter(l => l.status === "Sent" && l.mode === "live").map(l => l.to).sort().at(-1) || "";
  const start = cfg.start || "";
  const items = [], problems = [];
  for (const d of dispenses) {
    const cat = sched.get(d.item);
    if (!cat || !CONTROLLED.includes(cat.schedule) || excluded.has(d.id) || !dateOk(d.date) || d.date > to) continue;
    if (start && d.date < start && !sent.has(d.id)) continue;
    const prev = sent.get(d.id);
    if (d.void) { if (prev && prev.status !== "02") items.push({ d, cat, status: "02" }); continue; }
    const digest = sha([d, cat.ndc, fixBy.get(d.id)?.daysSupply || ""]);
    if (prev && prev.digest === digest && prev.status !== "02") continue;
    items.push({ d, cat, status: prev && prev.status !== "02" ? "01" : "00", digest });
  }
  for (const it of items) {
    const d = it.d, p = pat.get(d.patient) || {}, nm = splitName(p.name), a = p.addr || {};
    const cr = creds.find(r => (r.provider || "").toLowerCase() === String(d.provider || "").toLowerCase());
    const dea = (cr?.dea || []).filter(x => !x.archived).sort((x, y) => (y.state === "TN") - (x.state === "TN"))[0]?.number || "";
    const ds = Number(fixBy.get(d.id)?.daysSupply) || daysSupply(d.quantity, d.dose, d.frequency);
    const why = [];
    if (it.status !== "02") {
      if (!nm.last || !nm.first) why.push("Patient first and last name");
      if (!a.line1 || !a.city || !/^[A-Z]{2}$/.test(a.state || "") || !/^\d{5}/.test(a.zip || "")) why.push("Patient street address, city, state and ZIP");
      if (!phone10(p.phone)) why.push("Patient 10-digit phone");
      if (!dateOk(p.dob)) why.push("Patient date of birth");
      if (!/^[A-Z]{2}\d{7}$/.test(String(dea).toUpperCase())) why.push("Prescriber DEA number (Provider credentialing)");
      if (!it.cat.compounded && !/^\d{11}$/.test(it.cat.ndc || "")) why.push("11-digit NDC in the CSMD catalog");
      if (it.cat.compounded) why.push("Compounded product: report through the state portal (ingredient detail not supported)");
      if (!ds) why.push("Days' supply");
    }
    Object.assign(it, { p, nm, a, dea: String(dea).toUpperCase(), npi: cr?.npi || "", ds, prov: splitName(d.provider), why });
    if (why.length) problems.push({ dispense: d.id, date: d.date, patient: p.name || "", medication: [d.name, d.strength].filter(Boolean).join(" "), status: it.status, missing: why });
  }
  return { cfg, clinic, items, ready: items.filter(x => !x.why.length), problems, lastTo, from: lastTo ? addDays(lastTo, 1) : (start || to) };
}

export function buildFile({ site, clinic, ready, from, to, mode, now = new Date() }) {
  const control = String(now.getTime()).slice(-9);
  const tz = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const P = Object.fromEntries(tz.map(x => [x.type, x.value])), today = P.year + P.month + P.day, time = P.hour + P.minute + P.second;
  const s = site.profile, src = site.source, sitePhone = phone10(s.phone) || phone10(clinic.phone);
  // TH08 (composite separator) blank; TH09 names the segment terminator, then the terminator itself.
  const out = ["TH*4.2A*" + control + "*01**" + today + "*" + time + "*" + (mode === "live" ? "P" : "T") + "**~~"];
  out.push(seg("IS", sitePhone, s.dispenserName || clinic.name, "#" + ymd(from) + "#-#" + ymd(to) + "#"));
  const pha = seg("PHA", src.npi, s.ncpdp, s.dea, s.dispenserName || clinic.name, s.street, s.street2, s.city, s.locationState, s.zip, sitePhone, s.contactName, s.chainSiteId, s.dispenserType === "pharmacy" ? src.licenseNumber : "");
  let detail = [];
  if (!ready.length) {
    detail = [seg("PHA", "", "", s.dea), seg("PAT", "", "", "", "", "", "", "Report", "Zero"), seg("DSP", "", "", "", "", today), seg("PRE", "", "")];
  } else {
    detail.push(pha);
    for (const it of ready) {
      const d = it.d, p = it.p, a = it.a;
      detail.push(seg("PAT", "", "", "", "", "", "", it.nm.last, it.nm.first, it.nm.middle, "", "", a.line1, a.line2, a.city, a.state, String(a.zip || "").slice(0, 5), phone10(p.phone), ymd(p.dob), sexCode(p), "01", "", "", ""));
      const rx = String(d.id).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 25);
      detail.push(seg("DSP", it.status, rx, ymd(d.date), "0", ymd(d.date), "0", "01", it.cat.ndc, d.quantity, it.ds, unitCode(d.unit), "01", "00", "", "", payType(p.ins), ymd(d.date), "", "", "", "", d.quantity, [d.dose, d.route, d.frequency].filter(Boolean).join(" ").slice(0, 200), "", ""));
      detail.push(seg("PRE", it.npi, it.dea, "", "", it.prov.last, it.prov.first, it.prov.middle, sitePhone, ""));
    }
  }
  detail.push(seg("TP", detail.length + 1));
  const segments = [...out, ...detail];
  segments.push(seg("TT", control, segments.length + 1));
  return { text: segments.join(""), control, today, time };
}

async function sftpUpload(cfg, filename, text) {
  if (!cfg.user || !cfg.hasPassword) fail(409, "SFTP username or password isn't set up yet.");
  // Pinned server key: 32 hex digits = MD5 (works with every curl SSH library), else base64 SHA-256 (libssh2 only).
  const md5 = /^[0-9a-f]{32}$/i.test(cfg.hostKey);
  if (!md5 && !/^[A-Za-z0-9+/]{43}=?$/.test(cfg.hostKey)) fail(409, "The SFTP server's host key fingerprint isn't set up yet.");
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(filename)) fail(400, "Invalid file name.");
  const dir = await mkdtemp(join(tmpdir(), "csmd-")), file = join(dir, filename);
  try {
    await writeFile(file, text, { mode: 0o600 });
    const pin = md5 ? ["--hostpubmd5", cfg.hostKey.toLowerCase()] : ["--hostpubsha256", cfg.hostKey.length === 43 ? cfg.hostKey + "=" : cfg.hostKey];
    const url = "sftp://" + cfg.host + ":" + cfg.port + cfg.dir + filename;
    // Credentials go to curl on stdin (-K -), never on the command line.
    const conf = 'user = "' + (cfg.user + ":" + env("CSMD_SFTP_PASSWORD")).replace(/["\\]/g, m => "\\" + m) + '"\n';
    const code = await new Promise((resolve, reject) => {
      const p = spawn("curl", ["-sS", "--fail", "--connect-timeout", "20", "--max-time", "120", ...pin, "-K", "-", "-T", file, url], { stdio: ["pipe", "pipe", "pipe"] });
      let err = ""; p.stderr.on("data", b => { err += b; }); p.on("error", reject);
      p.on("close", c => c === 0 ? resolve(0) : reject(new Error((err || "curl exit " + c).replace(/\s+/g, " ").slice(0, 300))));
      p.stdin.end(conf);
    });
    return code;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

async function submit(c, to, mode, actor, send = true) {
  const g = await gather(c, to, mode), site = await csmdSiteProfile(c);
  const siteIssues = site.profile.planned ? site.missing : ["Turn on State CSMD setup for this clinic (Manage site)"];
  if (siteIssues.length) fail(409, "Finish the CSMD site setup first: " + siteIssues.join(", ") + ".");
  if (mode === "live" && !g.cfg.start && !g.lastTo) fail(409, "Set the CSMD reporting start date before the first live submission.");
  const f = buildFile({ site, clinic: g.clinic, ready: g.ready, from: g.from > to ? to : g.from, to, mode });
  const mmddyy = f.today.slice(4, 6) + f.today.slice(6, 8) + f.today.slice(2, 4);
  const filename = site.profile.dea + mmddyy + f.time + (mode === "live" ? "" : "T") + ".dat";
  const summary = { records: g.ready.filter(x => x.status !== "02").length, voids: g.ready.filter(x => x.status === "02").length, zero: !g.ready.length, blocked: g.problems.length };
  if (!send) return { ...summary, filename, problems: g.problems, from: g.from, to, mode, file: f.text };
  const at = new Date().toISOString(), id = crypto.randomUUID();
  const row = { clinic: c, at, by: actor, mode, from: g.from, to, filename, control: f.control, ...Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, String(v)])), items: JSON.stringify(g.ready.map(x => ({ id: x.d.id, status: x.status, digest: x.digest || "" }))), fileHash: sha(f.text) };
  try { await sftpUpload(g.cfg, filename, f.text); row.status = "Sent"; row.error = ""; }
  catch (e) { row.status = "Failed"; row.error = String(e.message || e).slice(0, 300); }
  await store.commit([{ coll: LOG, id, fields: row, createOnly: true }]);
  return { ...summary, filename, status: row.status, error: row.error, problems: g.problems, mode, from: g.from, to };
}

const yesterday = () => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value])); return addDays(p.year + "-" + p.month + "-" + p.day, -1); };

// Daily job (Cloud Scheduler): send everything up to yesterday for the configured clinic.
export async function runCsmdDaily() {
  const cfg = config();
  if (!cfg.clinic) return { skipped: "CSMD_REPORT_CLINIC not set" };
  const to = yesterday(), logs = await store.query(LOG, [["clinic", cfg.clinic]]);
  if (logs.some(l => l.status === "Sent" && l.mode === cfg.mode && l.to === to && l.by === "daily")) return { skipped: "already sent for " + to };
  return submit(cfg.clinic, to, cfg.mode, "daily");
}

export async function csmdReportApi(me, method, action, body, query) {
  if (!me?.uid || !(me.kind === "admin" || (me.kind === "staff" && me.role === "Subadministrator"))) fail(403, "CSMD reporting is restricted to authorized clinic administrators.");
  const c = method === "GET" ? query?.get("clinic") : body?.clinic;
  if (!validId(c) || (me.kind === "staff" && me.clinic !== c)) fail(403, "Not allowed for this clinic.");
  const cfg = config();
  if (action === "status" && method === "GET") {
    const logs = (await store.query(LOG, [["clinic", c]])).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 25).map(l => ({ at: l.at, by: l.by === "daily" ? "Daily schedule" : "Staff", mode: l.mode, from: l.from, to: l.to, filename: l.filename, records: +l.records, voids: +l.voids, zero: l.zero === "true", blocked: +l.blocked, status: l.status, error: l.error }));
    const g = await gather(c, yesterday(), cfg.mode), site = await csmdSiteProfile(c);
    return { configured: { host: cfg.host, port: cfg.port, user: cfg.user ? cfg.user.replace(/.(?=.{4})/g, "\u2022") : "", password: cfg.hasPassword, hostKey: !!cfg.hostKey, clinicIsReporting: cfg.clinic === c, mode: cfg.mode, start: cfg.start }, siteMissing: site.profile.planned ? site.missing : ["Turn on State CSMD setup for this clinic"], pending: { through: yesterday(), from: g.from, ready: g.ready.length, problems: g.problems }, logs };
  }
  const to = dateOk(body?.to) ? body.to : yesterday();
  if (to > yesterday() && !(dateOk(body?.to) && body?.allowToday === true)) fail(400, "Reports cover days that have ended.");
  const actor = me.uid;
  if (action === "preview" && method === "POST") return submit(c, to, body?.mode === "live" ? "live" : "test", actor, false);
  if (action === "send" && method === "POST") {
    const mode = body?.mode === "live" ? "live" : "test";
    if (mode === "live" && cfg.mode !== "live") fail(409, "Live reporting isn't switched on yet. Send a test file first.");
    return submit(c, to, mode, actor);
  }
  if (action === "dayssupply" && method === "POST") {
    const days = Number(body?.days);
    if (!validId(body?.dispense) || !Number.isInteger(days) || days < 1 || days > 365) fail(400, "Enter days' supply between 1 and 365.");
    const disp = (await records(c, "dispenses")).find(d => d.id === body.dispense);
    if (!disp) fail(404, "Dispense not found.");
    await store.commit([{ coll: FIX, id: c + "_" + body.dispense, fields: { clinic: c, dispense: body.dispense, daysSupply: String(days), at: new Date().toISOString(), by: actor } }]);
    return { saved: true };
  }
  fail(404, "Not found.");
}
