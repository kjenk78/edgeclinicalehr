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
const dateOk = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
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

const CONN = "csmdConnections";
const POLICY = "csmdReportingPolicies";
const STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR".split(" ");
// Passwords saved from the EHR are encrypted with CSMD_CRED_KEY (32 random bytes, base64, in Secret Manager).
function credKey() { const k = Buffer.from(env("CSMD_CRED_KEY"), "base64"); return k.length === 32 ? k : null; }
function seal(text) {
  const k = credKey(); if (!k) fail(409, "Credential encryption isn't set up yet (one-time step: scripts/setup-csmd-key.sh).");
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", k, iv), ct = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), ct].map(b => b.toString("base64")).join(".");
}
function unseal(v) {
  const k = credKey(); if (!k || !v) return "";
  try { const [iv, tag, ct] = v.split(".").map(x => Buffer.from(x, "base64")); const d = crypto.createDecipheriv("aes-256-gcm", k, iv); d.setAuthTag(tag); return Buffer.concat([d.update(ct), d.final()]).toString("utf8"); } catch { return ""; }
}
// The saved clinic policy is authoritative, including for legacy Cloud Run connections.
// Preserve the existing default (tools on unless explicitly turned off) for older clinics.
async function clinicPolicy(c) {
  const [row, policy] = await Promise.all([store.get("records", "clinics__" + c), store.get(POLICY, c)]);
  if (!row || row.coll !== "clinics" || row.clinic !== c) return { clinicAvailable: false, toolsEnabled: false, policyReason: "Clinic not found." };
  const clinic = JSON.parse(row.data);
  if (clinic.id !== c) return { clinicAvailable: false, toolsEnabled: false, policyReason: "Clinic not found." };
  if (clinic.access?.status === "Suspended") return { clinicAvailable: false, toolsEnabled: false, policyReason: "Clinic access is suspended." };
  // The server-only policy protects an explicit OFF from stale full-clinic writes.
  if (clinic.csmd?.enabled === false || (policy && (policy.clinic !== c || policy.enabled !== "true"))) return { clinicAvailable: true, toolsEnabled: false, policyReason: "CSMD tools are turned off for this clinic." };
  return { clinicAvailable: true, toolsEnabled: true, policyReason: "" };
}

async function setReportingPolicy(me, c, body) {
  if (me.kind !== "admin") fail(403, "Only the organization administrator can change CSMD tools.");
  if (typeof body?.expected !== "boolean" || typeof body?.enabled !== "boolean" || body.enabled === body.expected) fail(400, "Choose and confirm the CSMD setting change.");
  const row = await store.get("records", "clinics__" + c);
  if (!row || row.coll !== "clinics" || row.clinic !== c) fail(404, "Clinic not found.");
  const clinic = JSON.parse(row.data);
  if (clinic.id !== c) fail(404, "Clinic not found.");
  if (clinic.access?.status === "Suspended") fail(403, "Clinic access is suspended.");
  if ((clinic.csmd?.enabled !== false) !== body.expected) fail(409, "CSMD settings changed. Refresh the Administrator Console before trying again.");
  const at = new Date().toISOString(), by = me.email || me.uid, reason = String(body.reason || "").trim().slice(0, 300);
  const history = Array.isArray(clinic.csmd?.history) ? clinic.csmd.history : [];
  clinic.csmd = { ...(clinic.csmd || {}), enabled: body.enabled, history: [{ at, enabled: body.enabled, reason, by }, ...history].slice(0, 50) };
  const audit = { id: "csmd-tools-" + crypto.randomUUID(), clinic: c, time: at, role: "Administrator", msg: "CSMD tools turned " + (body.enabled ? "on" : "off") + " for " + (clinic.name || c) + (reason ? " · " + reason : "") };
  const update = { coll: "records", id: "clinics__" + c, fields: { ...Object.fromEntries(Object.entries(row).filter(([k]) => k !== "_id")), data: JSON.stringify(clinic), updatedAt: at, updatedBy: me.uid } };
  if (Buffer.byteLength(update.fields.data) > 600 * 1024) fail(413, "Clinic record is too large to save.");
  await store.commit([update, { coll: POLICY, id: c, fields: { clinic: c, enabled: String(body.enabled), updatedAt: at, updatedBy: me.uid } }, { coll: "records", id: "audit__" + audit.id, createOnly: true, fields: { coll: "audit", rid: audit.id, clinic: c, patient: "", data: JSON.stringify(audit), updatedAt: at, updatedBy: me.uid } }]);
  return { clinic, audit, enabled: body.enabled };
}

// An explicit EHR connection record (including a disconnected one) always wins over
// environment settings. Only a clinic with no EHR connection record can use the legacy fallback.
export async function clinicConfig(c) {
  const [policy, row] = await Promise.all([clinicPolicy(c), store.get(CONN, c)]);
  const e = config();
  const connectionEnabled = row ? row.clinic === c && row.enabled === "true" : e.clinic === c;
  const source = row ? "ehr" : e.clinic === c ? "cloud" : "none";
  const blockedReason = policy.policyReason || (!connectionEnabled ? (row ? "State CSMD connection is disconnected." : "This clinic isn't connected to a state CSMD yet.") : "");
  const password = blockedReason ? "" : row ? unseal(row.pass) : env("CSMD_SFTP_PASSWORD");
  const metadata = row
    ? { state: row.state || "TN", host: row.host || "", port: Number(row.port) || 22, dir: (row.dir || "/").replace(/\/?$/, "/"), user: row.user || "", hostKey: row.hostKey || "", mode: row.mode === "live" ? "live" : "test", start: dateOk(row.start) ? row.start : "", hasPassword: blockedReason ? !!row.pass : !!password }
    : source === "cloud" ? { ...e, state: "TN" }
      : { state: "TN", host: "", port: 22, dir: "/", user: "", hostKey: "", mode: "test", start: "", hasPassword: false };
  return { ...metadata, ...policy, clinic: c, source, connectionEnabled, clinicIsReporting: !blockedReason, blockedReason, password };
}

class ReportBlocked extends HttpError { constructor(message) { super(409, message); } }
function requireTools(cfg) {
  if (!cfg.toolsEnabled) throw new ReportBlocked(cfg.policyReason);
}
function requireTransmission(cfg, mode) {
  if (!cfg.clinicIsReporting) throw new ReportBlocked(cfg.blockedReason);
  if (mode === "live" && cfg.mode !== "live") throw new ReportBlocked("Live reporting isn't switched on yet. Send a test file first.");
}
const transmissionKeys = ["source", "state", "host", "port", "dir", "user", "password", "hostKey", "mode", "start"];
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
  const cfg = await clinicConfig(c);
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
  const lastTo = logs.filter(l => l.status === "Sent" && l.mode === "live" && dateOk(l.to) && (!l.from || (dateOk(l.from) && l.from <= l.to))).map(l => l.to).sort().at(-1) || "";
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
  const next = lastTo ? addDays(lastTo, 1) : "";
  // A new cutover supersedes older history. Late corrections can reopen a covered day.
  let from = [start, next].filter(Boolean).sort().at(-1) || to;
  if (mode === "test" && from > to) from = to;
  if (from > to && items.some(x => !x.why.length) && (!start || to >= start)) from = to;
  return { cfg, clinic, items, ready: items.filter(x => !x.why.length), problems, lastTo, from };
}

export function buildFile({ site, clinic, ready, from, to, mode, now = new Date() }) {
  if (!dateOk(from) || !dateOk(to) || from > to) fail(400, "Invalid reporting period.");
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

// SFTP with OpenSSH (Alpine's curl has no SFTP). The server key is fetched with ssh-keyscan and
// accepted only if it matches the pinned fingerprint (MD5 hex or SHA-256 base64); the password is
// passed to sshpass through its environment, never on a command line.
function run(cmd, args, { input = "", env = {}, timeout = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], env: { PATH: process.env.PATH, HOME: tmpdir(), ...env } });
    let out = "", err = ""; p.stdout.on("data", b => { out += b; }); p.stderr.on("data", b => { err += b; });
    const t = setTimeout(() => p.kill("SIGKILL"), timeout);
    p.on("error", e => { clearTimeout(t); reject(e); });
    p.on("close", code => { clearTimeout(t); resolve({ code, out, err }); });
    p.stdin.on("error", () => {}); // the tool may finish before reading its input; the exit code decides
    p.stdin.end(input);
  });
}
const keyFingerprints = b64 => { const blob = Buffer.from(b64, "base64"); return { md5: crypto.createHash("md5").update(blob).digest("hex"), sha256: crypto.createHash("sha256").update(blob).digest("base64").replace(/=+$/, "") }; };
async function scanKeys(host, port) {
  const r = await run("ssh-keyscan", ["-T", "15", "-p", String(port), host], { timeout: 30000 });
  return r.out.split("\n").map(l => l.trim().split(/\s+/)).filter(x => x.length >= 3 && /^(ssh-|ecdsa-)/.test(x[1])).map(([, type, key]) => ({ type, key, ...keyFingerprints(key) }));
}
const homeOf = out => /Remote working directory: (\/[^\r\n]{0,250})/.exec(out || "")?.[1].trim() || "";
// "/" means the folder the login opens in. On servers that give each login a full path, "/" itself is off limits.
const openDir = dir => !dir || dir === "/" ? [] : ["cd " + sftpQuote(dir)];
const sftpQuote = x => '"' + String(x).replace(/["\\]/g, m => "\\" + m) + '"';
async function sftpSession(cfg, batch, beforeTransfer) {
  if (!cfg.user || !cfg.password) fail(409, "SFTP username or password isn't set up yet.");
  const md5 = /^[0-9a-f]{32}$/i.test(cfg.hostKey || ""), pin = md5 ? cfg.hostKey.toLowerCase() : String(cfg.hostKey || "").replace(/=+$/, "");
  if (!md5 && !/^[A-Za-z0-9+/]{43}$/.test(pin)) fail(409, "The SFTP server's host key fingerprint isn't set up yet.");
  const keys = await scanKeys(cfg.host, cfg.port), hit = keys.filter(k => (md5 ? k.md5 : k.sha256) === pin);
  if (!keys.length) throw new Error("No SFTP server answered at " + cfg.host + ":" + cfg.port + ".");
  if (!hit.length) throw new Error("The SFTP server's key doesn't match the pinned fingerprint. Upload stopped.");
  const dir = await mkdtemp(join(tmpdir(), "csmd-")), known = join(dir, "known_hosts"), bfile = join(dir, "batch");
  try {
    const hostName = String(cfg.port) === "22" ? cfg.host : "[" + cfg.host + "]:" + cfg.port;
    await writeFile(known, hit.map(k => hostName + " " + k.type + " " + k.key).join("\n") + "\n", { mode: 0o600 });
    const steps = typeof batch === "function" ? await batch(dir) : batch;
    await writeFile(bfile, steps.join("\n") + "\n", { mode: 0o600 });
    // Re-read policy immediately before starting SFTP, after the host key scan and file preparation.
    if (beforeTransfer) await beforeTransfer();
    const r = await run("sshpass", ["-e", "sftp", "-F", "/dev/null", "-oBatchMode=no", "-oStrictHostKeyChecking=yes", "-oUserKnownHostsFile=" + known, "-oGlobalKnownHostsFile=/dev/null", "-oPubkeyAuthentication=no", "-oPreferredAuthentications=password,keyboard-interactive", "-oNumberOfPasswordPrompts=1", "-oConnectTimeout=20", "-P", String(cfg.port), "-b", bfile, cfg.user + "@" + cfg.host], { env: { SSHPASS: cfg.password } });
    if (r.code !== 0) {
      const e = (r.err || "").replace(/\s+/g, " ");
      // "Permission denied (password,...)" is the login. A bare "Permission denied" is the folder, after the login worked.
      const refused = r.code === 5 || /Permission denied \([a-z,-]+\)|Authentication failed|Too many authentication failures/i.test(e), home = homeOf(r.out), own = home ? " This login's own folder is " + home + "." : "";
      throw new Error(refused ? "The server refused that username or password." : /Permission denied|Access denied|Forbidden/i.test(e) ? "The login worked, but it isn't allowed to use that upload folder." + own : /No such file|not found/i.test(e) ? "The login worked, but that upload folder doesn't exist for it." + own : /Host key verification failed/i.test(e) ? "The SFTP server's key couldn't be verified." : (e || "SFTP exit " + r.code).slice(0, 300));
    }
    return r.out;
  } finally { await rm(dir, { recursive: true, force: true }); }
}
async function sftpUpload(cfg, filename, text, beforeTransfer) {
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(filename)) fail(400, "Invalid file name.");
  await sftpSession(cfg, async dir => { const file = join(dir, filename); await writeFile(file, text, { mode: 0o600 }); return [...openDir(cfg.dir), "put " + sftpQuote(file) + " " + sftpQuote(filename)]; }, beforeTransfer);
  return 0;
}

async function submit(c, to, mode, actor, send = true) {
  // Central guard applies to every caller, including scheduled, manual, test and zero-file submissions.
  const initial = await clinicConfig(c);
  if (send) requireTransmission(initial, mode); else requireTools(initial);
  const g = await gather(c, to, mode), site = await csmdSiteProfile(c);
  if (send) requireTransmission(g.cfg, mode); else requireTools(g.cfg);
  const siteIssues = site.profile.planned ? site.missing : ["Turn on State CSMD setup for this clinic (Manage site)"];
  if (siteIssues.length) fail(409, "Finish the CSMD site setup first: " + siteIssues.join(", ") + ".");
  if (mode === "live" && !g.cfg.start && !g.lastTo) fail(409, "Set the CSMD reporting start date before the first live submission.");
  if (mode === "live" && g.cfg.start && to < g.cfg.start) throw new ReportBlocked("Reporting starts on " + g.cfg.start + ". No earlier period may be submitted.");
  if (!dateOk(g.from) || !dateOk(to) || g.from > to) throw new ReportBlocked("No new reporting period is due.");
  if (!g.ready.length && g.problems.length) throw new ReportBlocked("Resolve held records before sending a zero report.");
  const f = buildFile({ site, clinic: g.clinic, ready: g.ready, from: g.from, to, mode });
  const mmddyy = f.today.slice(4, 6) + f.today.slice(6, 8) + f.today.slice(2, 4);
  // Tennessee: DEA + MMDDYY (+ time to keep names unique). Other Bamboo states: DEA_timestamp.
  const filename = g.cfg.state === "TN" ? site.profile.dea + mmddyy + f.time + (mode === "live" ? "" : "T") + ".dat" : site.profile.dea + "_" + f.today + f.time + (mode === "live" ? "" : "_TEST") + ".dat";
  const summary = { records: g.ready.filter(x => x.status !== "02").length, voids: g.ready.filter(x => x.status === "02").length, zero: !g.ready.length, blocked: g.problems.length };
  if (!send) return { ...summary, filename, problems: g.problems, from: g.from, to, mode, file: f.text };
  const at = new Date().toISOString(), id = crypto.randomUUID();
  const row = { clinic: c, at, by: actor, mode, from: g.from, to, filename, control: f.control, ...Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, String(v)])), items: JSON.stringify(g.ready.map(x => ({ id: x.d.id, status: x.status, digest: x.digest || "" }))), fileHash: sha(f.text) };
  // Do not use a stale connection, policy, start date or mode if changed while building a report.
  const recheck = async () => {
    const current = await clinicConfig(c);
    requireTransmission(current, mode);
    if (transmissionKeys.some(k => current[k] !== g.cfg[k])) throw new ReportBlocked("CSMD reporting configuration changed; review and retry.");
  };
  await recheck();
  try { await sftpUpload(g.cfg, filename, f.text, recheck); row.status = "Sent"; row.error = ""; }
  catch (e) {
    if (e instanceof ReportBlocked) throw e; // blocked before upload, not a submission attempt
    row.status = "Failed"; row.error = String(e.message || e).slice(0, 300);
  }
  await store.commit([{ coll: LOG, id, fields: row, createOnly: true }]);
  return { ...summary, filename, status: row.status, error: row.error, problems: g.problems, mode, from: g.from, to };
}

const yesterday = () => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value])); return addDays(p.year + "-" + p.month + "-" + p.day, -1); };

// Daily job (Cloud Scheduler): send everything up to yesterday for the configured clinic.
export async function runCsmdDaily() {
  const ids = new Set((await store.query(CONN, [["enabled", "true"]])).map(r => r.clinic));
  if (config().clinic) ids.add(config().clinic);
  const to = yesterday(), out = {};
  for (const c of ids) {
    try {
      const cfg = await clinicConfig(c);
      if (!cfg.clinicIsReporting) { out[c] = "skipped: " + cfg.blockedReason; continue; }
      if (cfg.mode === "live" && cfg.start && to < cfg.start) { out[c] = "skipped: reporting starts " + cfg.start; continue; }
      const logs = await store.query(LOG, [["clinic", c]]);
      if (logs.some(l => l.status === "Sent" && l.mode === cfg.mode && l.to === to && l.by === "daily")) { out[c] = "already sent for " + to; continue; }
      const r = await submit(c, to, cfg.mode, "daily"); out[c] = r.status + (r.error ? ": " + r.error : "");
    } catch (e) { out[c] = (e instanceof ReportBlocked ? "skipped: " : "error: ") + e.message; }
  }
  return out;
}

// Read the server's SSH key fingerprint (MD5, hex) without logging in. Prefers the RSA key.
async function serverKey(host, port) {
  const keys = await scanKeys(host, port).catch(() => []);
  if (!keys.length) throw new Error("No SFTP server answered at " + host + ":" + port + ".");
  return (keys.find(k => k.type === "ssh-rsa") || keys[0]).md5;
}
async function listDir(cfg) {
  const out = await sftpSession(cfg, ["pwd", ...openDir(cfg.dir), "ls -1"]);
  return out.split("\n").filter(l => l && !/^(sftp>|Remote working directory:)/.test(l)).length;
}
const hostOk = h => typeof h === "string" && /^[A-Za-z0-9.-]{3,253}$/.test(h);
const dirOk = d => typeof d === "string" && /^\/?[A-Za-z0-9._\/-]{0,250}$/.test(d) && !d.includes("..");

export async function csmdReportApi(me, method, action, body, query) {
  if (!me?.uid || !(me.kind === "admin" || (me.kind === "staff" && me.role === "Subadministrator"))) fail(403, "CSMD reporting is restricted to authorized clinic administrators.");
  const c = method === "GET" ? query?.get("clinic") : body?.clinic;
  if (!validId(c) || (me.kind === "staff" && me.clinic !== c)) fail(403, "Not allowed for this clinic.");
  if (action === "toggle" && method === "POST") return setReportingPolicy(me, c, body);
  const cfg = await clinicConfig(c);
  if (!cfg.clinicAvailable) fail(cfg.policyReason === "Clinic not found." ? 404 : 403, cfg.policyReason);
  // Record only an administrator's independent portal verification. Never transmit or alter the original log.
  if (action === "receipt" && method === "POST") {
    if (me.kind !== "admin") fail(403, "Administrator required.");
    if (!validId(body.id) || !/^[0-9]{1,20}$/.test(String(body.reference || "")) || body.confirm !== true) fail(400, "Verify the state file ID.");
    const entry = await store.get(LOG, body.id);
    if (!entry || entry.clinic !== c || entry.status !== "Sent" || entry.mode !== "live" || entry.filename !== body.filename) fail(409, "Select a matching live upload.");
    const reference = String(body.reference);
    const receipts = await store.query("csmdReceipts", [["clinic", c]]);
    if (receipts.some(r => r.reference === reference || r.submission === body.id)) fail(409, "Receipt already recorded. Refresh the history.");
    const fields = { clinic:c, submission:body.id, reference, verifiedBy:me.uid, verifiedAt:new Date().toISOString(), filename:entry.filename };
    await store.commit([{coll:"csmdReceipts", id:body.id, fields, createOnly:true},
      {coll:"csmdReceiptRefs", id:sha(c + ":" + reference), fields, createOnly:true}]);
    return { recorded:true };
  }
  if (action === "status" && method === "GET") {
    const receipts = new Map((await store.query("csmdReceipts", [["clinic", c]])).map(r => [r.submission,r]));
    const receiptFor = l => l.status === "Sent" && l.mode === "live" && receipts.get(l._id)?.filename === l.filename ? receipts.get(l._id) : null;
    const logs = (await store.query(LOG, [["clinic", c]])).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 25).map(l => ({ id:l._id, receipt:receiptFor(l), at: l.at, by: l.by === "daily" ? "Daily schedule" : "Staff", mode: l.mode, from: l.from, to: l.to, filename: l.filename, records: +l.records, voids: +l.voids, zero: l.zero === "true", blocked: +l.blocked, status: l.status, error: l.error }));
    const g = await gather(c, yesterday(), cfg.mode), site = await csmdSiteProfile(c), current = g.cfg;
    const siteMissing = site.profile.planned ? site.missing : ["Turn on State CSMD setup for this clinic"];
    const blockedReason = current.blockedReason || (!current.user || !current.password || !current.hostKey ? "SFTP credentials or server key are incomplete." : "") || (siteMissing.length ? "State CSMD setup is incomplete." : "");
    const liveStartMissing = current.mode === "live" && !current.start && !g.lastTo;
    return { canVerify:me.kind === "admin", canConnect: me.kind === "admin" && current.toolsEnabled, canDisconnect: me.kind === "admin" && current.connectionEnabled, canPreview: current.toolsEnabled && !siteMissing.length, canSendTest: !blockedReason, canSendLive: !blockedReason && current.mode === "live" && !liveStartMissing && g.from <= yesterday(), encryption: !!credKey(), configured: { source: current.source, state: current.state, host: current.host, port: current.port, dir: current.dir, user: current.user ? current.user.replace(/.(?=.{4})/g, "\u2022") : "", password: current.hasPassword, hostKey: !!current.hostKey, clinicIsReporting: current.clinicIsReporting, toolsEnabled: current.toolsEnabled, connectionEnabled: current.connectionEnabled, blockedReason: blockedReason || (liveStartMissing ? "Set the reporting start date before live submission." : ""), mode: current.mode, start: current.start }, testSent: (await store.query(LOG, [["clinic", c]])).some(l => l.status === "Sent" && l.mode === "test"), siteMissing, pending: { through: yesterday(), from: g.from, ready: g.ready.length, problems: g.problems }, logs };
  }
  if (["send","preview"].includes(action) && body?.to != null && !dateOk(body.to)) fail(400, "Choose a valid reporting end date.");
  const to = dateOk(body?.to) ? body.to : yesterday();
  if (to > yesterday() && !(dateOk(body?.to) && body?.allowToday === true)) fail(400, "Reports cover days that have ended.");
  const actor = me.uid;
  if (action === "preview" && method === "POST") return submit(c, to, body?.mode === "live" ? "live" : "test", actor, false);
  if (action === "send" && method === "POST") {
    const mode = body?.mode === "live" ? "live" : "test";
    requireTransmission(cfg, mode);
    return submit(c, to, mode, actor);
  }
  if (["serverkey", "connect", "golive", "disconnect"].includes(action)) {
    if (me.kind !== "admin" || method !== "POST") fail(403, "Only the organization administrator can change CSMD connections.");
    if (action !== "disconnect") requireTools(cfg);
    const port = Number(body?.port || 22);
    if (action === "serverkey") {
      if (!hostOk(body?.host) || !Number.isInteger(port) || port < 1 || port > 65535) fail(400, "Enter the SFTP host and port.");
      try { return { fingerprint: await serverKey(body.host, port) }; } catch (e) { fail(400, e.message); }
    }
    if (action === "connect") {
      const b = body || {};
      if (!STATES.includes(b.state)) fail(400, "Choose the reporting state.");
      if (!hostOk(b.host) || !Number.isInteger(port) || port < 1 || port > 65535) fail(400, "Enter the SFTP host and port.");
      if (!/^[A-Za-z0-9._@-]{2,100}$/.test(b.user || "")) fail(400, "Enter the SFTP username.");
      if (typeof b.password !== "string" || !b.password || b.password.length > 200 || /[\r\n]/.test(b.password)) fail(400, "Enter the SFTP password.");
      if (!/^[0-9a-f]{32}$/.test(b.fingerprint || "")) fail(400, "Check the server and confirm its fingerprint first.");
      if (!dirOk(b.dir || "/")) fail(400, "Enter a valid upload folder.");
      const dir = ("/" + String(b.dir || "").replace(/^\/+/, "")).replace(/\/?$/, "/");
      seal("check"); // fails early if encryption isn't set up
      let entries; try { entries = await listDir({ host: b.host, port, dir, user: b.user, password: b.password, hostKey: b.fingerprint }); } catch (e) { fail(400, "Not connected: " + e.message); }
      const prev = await store.get(CONN, c);
      await store.commit([{ coll: CONN, id: c, fields: { clinic: c, enabled: "true", state: b.state, host: b.host, port: String(port), dir, user: b.user, pass: seal(b.password), hostKey: b.fingerprint, mode: "test", start: "", updatedAt: new Date().toISOString(), updatedBy: me.uid, createdAt: prev?.createdAt || new Date().toISOString() } }]);
      return { saved: true, entries };
    }
    const row = await store.get(CONN, c);
    if (action === "golive") {
      if (!row) fail(404, "This clinic has no CSMD connection saved in the EHR.");
      if (row.clinic !== c || row.enabled !== "true") fail(409, "Reconnect this clinic before enabling live CSMD reporting.");
      if (body?.confirm !== "LIVE" || !dateOk(body?.start)) fail(400, "Type LIVE and choose the first dispensing date to report.");
      if (!(await store.query(LOG, [["clinic", c]])).some(l => l.status === "Sent" && l.mode === "test")) fail(409, "Send a test file and check the state's results first.");
      await store.commit([{ coll: CONN, id: c, fields: { ...Object.fromEntries(Object.entries(row).filter(([k]) => k !== "_id")), mode: "live", start: body.start, updatedAt: new Date().toISOString(), updatedBy: me.uid } }]);
      return { saved: true };
    }
    if (!row && cfg.source !== "cloud") fail(404, "This clinic has no CSMD connection to disconnect.");
    // A tombstone also disables a legacy Cloud Run connection without copying or deleting its secrets.
    const prior = row ? Object.fromEntries(Object.entries(row).filter(([k]) => k !== "_id")) : { clinic: c, state: cfg.state, host: cfg.host, port: String(cfg.port), dir: cfg.dir, mode: cfg.mode, start: cfg.start };
    await store.commit([{ coll: CONN, id: c, fields: { ...prior, clinic: c, enabled: "false", pass: "", updatedAt: new Date().toISOString(), updatedBy: me.uid } }]);
    return { saved: true };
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
