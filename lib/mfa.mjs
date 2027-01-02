// Two-step sign-in for staff and administrators: an authenticator app or a texted code, with one-time recovery codes.
// The password sign-in alone opens nothing. The server accepts a request only with a separate random MFA session
// value that it issued after a correct code. Settings, secrets and sessions live in server-only collections that
// ordinary record saves can't read or write. Patients are not affected.
import crypto from "node:crypto";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";
import { e164, last4, sendSms, smsConfigured } from "./sms.mjs";
import { sendMail, mailConfigured } from "./mailer.mjs";
import { COMPANY_BRAND, staffCodeClinic } from "./telnyx.mjs";

// Settings for organization administrators. Firestore refuses document ids like "__name__", so this must not look like one.
export const ORG = "org-admins";
const POLICY = "mfaPolicy", FACTOR = "mfaFactors", PENDING = "mfaPending", CODES = "mfaCodes", SESSION = "mfaSessions", CLAIM = "mfaClaims";
const TEXT_USE = "sign-in and password reset"; // what the phone's owner agreed to get
const MODES = ["off", "optional", "required"], HOUR = 3600e3, SESSION_MS = 12 * HOUR, CODE_MS = 10 * 60e3, FRESH_MS = 15 * 60e3;
const fail = (s, m, mfa) => { throw Object.assign(new HttpError(s, m), mfa ? { mfa } : {}); };
const id = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(v);
const iso = (t = Date.now()) => new Date(t).toISOString();
const sha = (...p) => crypto.createHash("sha256").update(JSON.stringify(p)).digest("hex");
const same = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Authenticator secrets are encrypted with a key kept in Secret Manager, separated from its other use.
function key() {
  if (process.env.EDGE_AUTH === "mock") return crypto.createHash("sha256").update("mock-mfa").digest();
  const base = Buffer.from(process.env.EDGE_MFA_KEY || process.env.CSMD_CRED_KEY || "", "base64");
  return base.length === 32 ? Buffer.from(crypto.hkdfSync("sha256", base, "edgeclinical", "mfa-secret-v1", 32)) : null;
}
function seal(text, uid) {
  const k = key(); if (!k) fail(409, "Authenticator apps aren't available on this server yet.");
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", k, iv); c.setAAD(Buffer.from(uid));
  const ct = Buffer.concat([c.update(text, "utf8"), c.final()]); return [iv, c.getAuthTag(), ct].map(b => b.toString("base64")).join(".");
}
function unseal(v, uid) {
  const [iv, tag, ct] = String(v).split(".").map(x => Buffer.from(x, "base64")), d = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  d.setAAD(Buffer.from(uid)); d.setAuthTag(tag); return Buffer.concat([d.update(ct), d.final()]).toString("utf8");
}

// Standard authenticator codes (RFC 6238: SHA-1, 30 seconds, 6 digits).
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const base32 = buf => { let bits = "", out = ""; for (const b of buf) bits += b.toString(2).padStart(8, "0"); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)]; return out; };
const unbase32 = s => { let bits = ""; for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, "0"); return Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2))); };
export function totpCode(secret, step) {
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step)); const h = crypto.createHmac("sha1", unbase32(secret)).update(m).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
const totpStep = (secret, code, now = Date.now()) => { const t = Math.floor(now / 30e3); return [t, t - 1, t + 1].find(s => same(totpCode(secret, s), code)); };

// Each try takes one numbered place that can be created only once, so many tries at the same moment can't pass the limit.
async function claim(cid) { try { await store.commit([{ coll: CLAIM, id: cid, fields: { at: iso() }, createOnly: true }]); return true; } catch (e) { if (await store.get(CLAIM, cid)) return false; throw e; } }
async function limit(uid, kind, max, ms) { const w = Math.floor(Date.now() / ms); for (let i = 0; i < max; i++) if (await claim(sha(kind, uid, ms, w, i))) return true; return false; }
async function takeTry(me) { if (!await limit(me.uid, "try", 8, 15 * 60e3) || !await limit(me.uid, "try", 40, 24 * HOUR)) fail(429, "Too many codes were tried. Wait 15 minutes and try again."); }

// Settings
const policies = new Map(); // short cache: read on every request
export function _clearMfaCache() { policies.clear(); }
async function policy(clinic) {
  const hit = policies.get(clinic); if (hit && Date.now() - hit.at < 10e3) return hit.value;
  const d = await store.get(POLICY, clinic), value = { mode: MODES.includes(d?.mode) ? d.mode : "off", app: d ? d.app === "true" : true, sms: d ? d.sms === "true" : true, since: d?.since || "", updatedAt: d?.updatedAt || "" };
  policies.set(clinic, { at: Date.now(), value }); return value;
}
// Someone who works at several clinics follows the strictest of them.
async function rules(me) {
  const list = await Promise.all((me.kind === "admin" ? [ORG] : [...new Set((me.clinics || [{ clinic: me.clinic }]).map(c => c.clinic))]).map(policy)), on = list.filter(p => p.mode !== "off");
  if (!on.length) return { mode: "off", app: false, sms: false, since: "" };
  const req = on.filter(p => p.mode === "required"), use = req.length ? req : on; let app = use.every(p => p.app), sms = use.every(p => p.sms);
  if (!app && !sms) app = true;
  return { mode: req.length ? "required" : "optional", app, sms, since: req.map(p => p.since).sort()[0] || "" };
}
// Texts go out through the clinic's own line, or the organization's connected line when the clinic has none.
export function textingClinic(clinic) { const org = String(process.env.SIGNALWIRE_CLINIC_ID || "").trim(); return org === ORG && smsConfigured(ORG) ? ORG : clinic && clinic !== ORG && smsConfigured(clinic) ? clinic : org && smsConfigured(org) ? org : smsConfigured("") ? "" : null; }
// Sign-in and reset codes can have their own EdgeClinical EHR number (Telnyx). Other texts keep their usual line.
const codeLine = clinic => { const own = staffCodeClinic(); return own && smsConfigured(own) ? own : textingClinic(clinic); };
const ready = clinic => ({ app: !!key(), sms: codeLine(clinic) !== null });
// The methods someone can really use now. If a clinic allows only a method that stopped working, the app stays open to them.
const usable = (me, rule) => { const r = ready(me.kind === "admin" ? ORG : me.clinic), app = rule.app && r.app, sms = rule.sms && r.sms; return { app: app || !sms && r.app, sms }; };
const factorOf = uid => store.get(FACTOR, uid);

async function verified(req, me, factor) {
  const t = String(req.headers["x-edge-mfa"] || ""); if (!/^[\w-]{43}$/.test(t) || !factor) return false;
  const s = await store.get(SESSION, sha(t));
  return !!s && s.uid === me.uid && s.auth === String(me.authTime || 0) && s.factor === factor.enrolledAt && s.expires > iso();
}
// "ok", or what the person must do before anything opens.
async function state(req, me) {
  if (me.kind !== "admin" && me.kind !== "staff") return { state: "ok", rule: { mode: "off" } };
  const rule = await rules(me); if (rule.mode === "off") return { state: "ok", rule };
  const factor = await factorOf(me.uid), passed = await verified(req, me, factor);
  if (factor && !passed) return { state: "verify", rule, factor };
  if (rule.mode === "required" && (!factor || !rule[factor.method] && !usable(me, rule)[factor.method])) {
    // People already working when a clinic starts requiring this finish their day; it applies at their next sign-in.
    const since = Date.parse(rule.since) || 0; if (me.authTime && me.authTime * 1000 < since && Date.now() < since + SESSION_MS) return { state: "ok", rule, factor, passed };
    return { state: "setup", rule, factor, passed };
  }
  return { state: "ok", rule, factor, passed };
}
const describe = (me, s) => { return { state: s.state, mode: s.rule.mode, methods: usable(me, s.rule), method: s.factor?.method || "", phone: s.factor?.phone ? last4(s.factor.phone) : "", enrolledAt: s.factor?.enrolledAt || "", codesLeft: s.factor && s.state === "ok" ? JSON.parse(s.factor.codes || "[]").length : 0 }; };
export async function mfaCheck(req, me) {
  const s = await state(req, me); me.mfa = s.rule.mode === "off" ? { mode: "off" } : describe(me, s);
  return s.state === "ok" ? null : Object.assign(new HttpError(403, s.state === "verify" ? "Enter your sign-in code to continue." : "Set up two-step sign-in to continue."), { mfa: me.mfa });
}

const audit = (clinic, role, msg) => { const rid = "mfa-" + crypto.randomUUID(), a = { id: rid, clinic, role, time: iso(), msg }; return { coll: "records", id: "audit__" + rid, fields: { coll: "audit", rid, clinic, patient: "", data: JSON.stringify(a), updatedAt: a.time, updatedBy: "mfa" } }; };
const who = me => me.name || (me.kind === "admin" ? "Organization administrator" : "a staff member");
function notice(email, what) {
  if (!mailConfigured || !email) return;
  const text = what + "\n\nIf this wasn't you, tell your administrator right away and change your password.\n\nEdgeClinical EHR";
  sendMail({ to: email, subject: "Your EdgeClinical sign-in security changed", text, html: "<p>" + text.replace(/\n\n/g, "</p><p>") + "</p>" }).catch(e => console.error("mfa notice", e.message));
}
async function openSession(me, factor) {
  const token = crypto.randomBytes(32).toString("base64url");
  await store.commit([{ coll: SESSION, id: sha(token), fields: { uid: me.uid, auth: String(me.authTime || 0), factor: factor.enrolledAt, expires: iso(Date.now() + SESSION_MS) } }]); return token;
}
async function text(me, phone, purpose) {
  const line = codeLine(me.kind === "admin" ? ORG : me.clinic); if (line === null) fail(409, "Text messaging isn't connected. Use an authenticator app.");
  if (!await limit(me.uid, "text", 5, HOUR) || !await limit(me.uid, "text", 15, 24 * HOUR)) fail(429, "Too many codes were sent. Wait an hour and try again.");
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, "0"), salt = crypto.randomBytes(16).toString("hex");
  await store.commit([{ coll: CODES, id: sha(purpose, me.uid), fields: { hash: sha(salt, code), salt, phone, expires: iso(Date.now() + CODE_MS) } }]);
  try { await sendSms(phone, (line && line === staffCodeClinic() ? COMPANY_BRAND : (process.env.SIGNALWIRE_BRAND || COMPANY_BRAND).trim()) + ": " + code + " is your " + (purpose === "password-reset" ? "password reset" : "sign-in") + " code. It expires in 10 minutes. Never share it. Reply STOP to opt out, HELP for help.", { clinic: line }); }
  catch (e) { fail(502, e.code === "opted_out" ? "This number can't get our texts because it opted out or replied to one. Use a recovery code or ask your administrator." : "The code couldn't be texted. Check the number or use another method."); }
}
async function checkText(me, code, purpose) {
  const cid = sha(purpose, me.uid), c = await store.get(CODES, cid); if (!c || c.expires <= iso() || !same(c.hash, sha(c.salt, code))) return null;
  if (!await claim(sha("used", cid, c.salt))) return null; // one use
  await store.commit([{ coll: CODES, id: cid, delete: true }]); return c;
}
// Password reset by texted code. Only for someone whose confirmed phone agreed to sign-in and reset codes;
// everyone else keeps the emailed link. A recovery code also works, for a lost phone.
export async function resetTextUser(email) {
  const u = (await store.query("users", [["email", email]])).find(x => x.kind === "staff" || x.kind === "admin"); if (!u) return "";
  const f = await factorOf(u._id); return f?.method === "sms" && f.textUse === TEXT_USE && codeLine(u.kind === "admin" ? ORG : u.clinic) !== null ? u._id : "";
}
async function resetPerson(uid) {
  const u = await store.get("users", uid), f = await factorOf(uid);
  if (!u || f?.method !== "sms") fail(410, "This reset link has expired or was already used.");
  return { me: { uid, kind: u.kind, clinic: u.clinic, email: u.email, name: u.email, role: u.role || "Administrator" }, f };
}
export const resetTextPhone = async uid => last4((await resetPerson(uid)).f.phone);
export async function resetTextSend(uid) { const { me, f } = await resetPerson(uid); await text(me, f.phone, "password-reset"); return { sent: true, phone: last4(f.phone) }; }
export async function resetTextVerify(uid, value) {
  const { me, f } = await resetPerson(uid), code = String(value || "").trim(), digits = code.replace(/\s/g, ""), clinic = me.kind === "admin" ? ORG : me.clinic;
  if (!await limit(uid, "reset-try", 8, 15 * 60e3) || !await limit(uid, "reset-try", 20, 24 * HOUR)) fail(429, "Too many codes were tried. Wait 15 minutes and try again.");
  if (/^\d{6}$/.test(digits)) { if (!await checkText(me, digits, "password-reset")) fail(400, "That code didn't match or has expired. Try the newest code."); await store.commit([audit(clinic, me.role, "Password reset confirmed with a texted code for " + me.email)]); return; }
  const h = recoveryHash(uid, code), codes = JSON.parse(f.codes || "[]");
  if (!codes.includes(h) || !await claim(sha("recovery", uid, f.enrolledAt, h))) fail(400, "That code didn't match or has expired. Try the newest code.");
  const { _id, ...rest } = f; await store.commit([{ coll: FACTOR, id: uid, fields: { ...rest, codes: JSON.stringify(codes.filter(x => x !== h)) } }, audit(clinic, me.role, "Password reset confirmed with a recovery code for " + me.email)]);
}
const newCodes = () => Array.from({ length: 10 }, () => { const s = Array.from({ length: 10 }, () => "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"[crypto.randomInt(32)]).join(""); return s.slice(0, 5) + "-" + s.slice(5); });
const recoveryHash = (uid, c) => sha("recovery", uid, c.toUpperCase().replace(/[^A-Z0-9]/g, ""));

// The signed-in person's own sign-in step. Works before the second step has passed, and says nothing about anyone else.
export async function mfaSelfApi(req, me, method, action, body) {
  if (me.kind !== "admin" && me.kind !== "staff") fail(403, "Two-step sign-in is for staff and administrators.");
  const s = await state(req, me);
  if (method === "GET" && action === "status") return describe(me, s);
  if (method !== "POST") fail(405, "Method not allowed.");
  if (s.rule.mode === "off") fail(409, "Two-step sign-in is turned off. An administrator can turn it on in the Administrator console.");
  const clinic = me.kind === "admin" ? ORG : me.clinic, code = String(body?.code || "").trim();
  if (action === "send") { if (s.factor?.method !== "sms") fail(409, "Texted codes aren't set up for this account."); await text(me, s.factor.phone, "sign-in"); return { sent: true, phone: last4(s.factor.phone) }; }
  if (action === "verify") {
    if (!s.factor) fail(409, "Two-step sign-in isn't set up for this account."); await takeTry(me);
    const digits = code.replace(/\s/g, ""); let ok = false, left = null;
    if (/^\d{6}$/.test(digits)) {
      if (s.factor.method === "sms") ok = !!await checkText(me, digits, "sign-in");
      else { const step = totpStep(unseal(s.factor.secret, me.uid), digits); ok = step !== undefined && await claim(sha("totp", me.uid, s.factor.enrolledAt, step)); }
    } else {
      const h = recoveryHash(me.uid, code), codes = JSON.parse(s.factor.codes || "[]");
      if (codes.includes(h) && await claim(sha("recovery", me.uid, s.factor.enrolledAt, h))) { ok = true; left = codes.filter(x => x !== h); const { _id, ...f } = s.factor; await store.commit([{ coll: FACTOR, id: me.uid, fields: { ...f, codes: JSON.stringify(left) } }, audit(clinic, me.role, "Recovery code used to sign in by " + who(me) + " (" + left.length + " left)")]); notice(me.email, "A recovery code was used to sign in to your EdgeClinical account. " + left.length + " are left."); }
    }
    if (!ok) fail(400, "That code didn't match or has expired. Try the newest code."); return { ok: true, session: await openSession(me, s.factor), ...(left ? { codesLeft: left.length } : {}) };
  }
  // Changing an existing method needs a passed second step. A first setup needs a recent password sign-in, so
  // nobody can attach their own phone to a workspace left open.
  if (s.factor && !s.passed) fail(403, "Enter your sign-in code first.", describe(me, s));
  if (action === "remove") {
    if (s.rule.mode === "required") fail(409, "Your clinic requires two-step sign-in."); if (!s.factor) return { removed: true };
    await store.commit([{ coll: FACTOR, id: me.uid, delete: true }, audit(clinic, me.role, "Two-step sign-in turned off by " + who(me))]); notice(me.email, "Two-step sign-in was turned off for your EdgeClinical account."); return { removed: true };
  }
  if (action === "codes") { if (!s.factor) fail(409, "Set up two-step sign-in first."); const codes = newCodes(), { _id, ...f } = s.factor; await store.commit([{ coll: FACTOR, id: me.uid, fields: { ...f, codes: JSON.stringify(codes.map(c => recoveryHash(me.uid, c))) } }]); return { codes }; }
  if (action === "setup-start") {
    if (!s.factor && !(me.authTime && Date.now() - me.authTime * 1000 < FRESH_MS)) fail(403, "For your safety, sign out and sign in again, then set this up.");
    const m = body?.method, can = describe(me, s).methods; if (!["app", "sms"].includes(m) || !can[m]) fail(400, "Choose an available method.");
    if (m === "sms") { const phone = e164(body?.phone); if (!/^\+1[2-9]\d{9}$/.test(phone)) fail(400, "Enter a 10-digit US mobile number."); if (body?.consent !== true) fail(400, "Check the box to agree to texts, or go back and use another method."); await text(me, phone, "setup"); await store.commit([{ coll: PENDING, id: me.uid, fields: { method: m, phone, textUse: body?.textUse === TEXT_USE ? TEXT_USE : "", consentAt: iso(), expires: iso(Date.now() + CODE_MS) } }]); return { method: m, phone: last4(phone) }; }
    const secret = base32(crypto.randomBytes(20)); await store.commit([{ coll: PENDING, id: me.uid, fields: { method: m, secret: seal(secret, me.uid), expires: iso(Date.now() + 2 * CODE_MS) } }]);
    return { method: m, secret, uri: "otpauth://totp/" + encodeURIComponent("EdgeClinical EHR:" + me.email) + "?secret=" + secret + "&issuer=" + encodeURIComponent("EdgeClinical EHR") };
  }
  if (action === "setup-confirm") {
    const p = await store.get(PENDING, me.uid); if (!p || p.expires <= iso()) fail(409, "This setup expired. Start again."); await takeTry(me);
    const digits = code.replace(/\s/g, ""), step = p.method === "app" ? totpStep(unseal(p.secret, me.uid), digits) : undefined, sent = p.method === "sms" ? await checkText(me, digits, "setup") : null;
    if (p.method === "app" ? step === undefined : sent?.phone !== p.phone) fail(400, "That code didn't match or has expired. Try the newest code.");
    const codes = newCodes(), f = { kind: me.kind, clinic: me.kind === "admin" ? ORG : me.clinic, method: p.method, ...(p.method === "app" ? { secret: p.secret } : { phone: p.phone, textConsentAt: p.consentAt || "", textUse: p.textUse || "" }), codes: JSON.stringify(codes.map(c => recoveryHash(me.uid, c))), enrolledAt: iso() };
    await store.commit([{ coll: FACTOR, id: me.uid, fields: f }, { coll: PENDING, id: me.uid, delete: true }, audit(clinic, me.role, "Two-step sign-in set up by " + who(me) + " with " + (p.method === "app" ? "an authenticator app" : "texts to " + last4(p.phone)))]);
    if (step !== undefined) await claim(sha("totp", me.uid, f.enrolledAt, step));
    notice(me.email, "Two-step sign-in was set up for your EdgeClinical account using " + (p.method === "app" ? "an authenticator app." : "texts to a number ending in " + p.phone.slice(-4) + "."));
    return { ok: true, session: await openSession(me, f), codes };
  }
  fail(404, "Unknown action.");
}

// Administrator console. Subadministrators manage only the clinic they are signed in to.
const isSub = me => me?.kind === "staff" && me.role === "Subadministrator";
async function people(me, clinic) {
  if (clinic === ORG) return Promise.all((await store.query("users", [["kind", "admin"]])).map(async u => ({ id: u._id, name: u.email, role: "Administrator", uid: u._id, factor: await factorOf(u._id), may: u._id !== me.uid })));
  const staff = (await store.query("records", [["coll", "staff"], ["clinic", clinic]])).map(r => JSON.parse(r.data)).filter(s => s.access?.status !== "Suspended");
  return Promise.all(staff.map(async s => {
    const email = String(s.email || "").trim().toLowerCase(), u = email ? (await store.query("users", [["email", email]])).find(x => x.kind === "staff") : null;
    const elsewhere = u ? [u.clinic, ...(await store.query("clinicAccess", [["email", email]])).filter(x => x.status === "Active").map(x => x.clinic)].some(c => c !== clinic) : false;
    return { id: s.id, name: s.name || email, role: s.role, uid: u?._id || "", email, factor: u ? await factorOf(u._id) : null, may: !!u && u._id !== me.uid && (me.kind === "admin" || s.role !== "Subadministrator" && !elsewhere) };
  }));
}
export async function mfaAdminApi(me, method, action, params, body) {
  if (me?.kind !== "admin" && !isSub(me)) fail(403, "Only administrators and subadministrators can manage two-step sign-in.");
  const clinic = method === "GET" ? params?.get("clinic") : body?.clinic, org = clinic === ORG;
  if (org ? me.kind !== "admin" : !id(clinic) || isSub(me) && me.clinic !== clinic) fail(404, "Clinic not found.");
  if (!org) { const c = await store.get("records", "clinics__" + clinic); if (!c || c.coll !== "clinics") fail(404, "Clinic not found."); }
  const view = async () => { policies.delete(clinic); const p = await policy(clinic); return { clinic, ...p, ready: ready(clinic), people: (await people(me, clinic)).map(x => ({ id: x.id, name: x.name, role: x.role, login: !!x.uid, self: x.uid === me.uid, method: x.factor?.method || "", phone: x.factor?.phone ? last4(x.factor.phone) : "", enrolledAt: x.factor?.enrolledAt || "", mayReset: x.may && !!x.factor })).sort((a, b) => String(a.name).localeCompare(String(b.name))) }; };
  if (method === "GET" && action === "settings") return view();
  if (method !== "POST") fail(405, "Method not allowed.");
  if (action === "settings") {
    policies.delete(clinic); const old = await policy(clinic), can = ready(clinic);
    if (!MODES.includes(body.mode) || typeof body.app !== "boolean" || typeof body.sms !== "boolean") fail(400, "Choose the two-step sign-in settings.");
    if ((body.expected || "") !== old.updatedAt) fail(409, "Someone else changed these settings. Close this window and open it again.");
    if (body.mode !== "off" && !(body.app && can.app) && !(body.sms && can.sms)) fail(400, "Allow at least one method that is available.");
    if (body.mode === "required" && org) { const f = await factorOf(me.uid); if (!f || !body[f.method]) fail(400, "Set up two-step sign-in on your own account with an allowed method first, so you can't be locked out."); }
    const at = iso(), since = body.mode === "required" ? old.mode === "required" && old.since ? old.since : at : "", words = { off: "turned off", optional: "made optional", required: "made required" }[body.mode];
    await store.commit([{ coll: POLICY, id: clinic, fields: { mode: body.mode, app: String(body.app), sms: String(body.sms), since, updatedAt: at, updatedBy: me.uid } }, audit(clinic, me.role || "Administrator", "Two-step sign-in " + words + (org ? " for organization administrators" : "") + (body.mode === "off" ? "" : " (" + [body.app && "authenticator app", body.sms && "texted code"].filter(Boolean).join(" or ") + ")") + " by " + who(me))]);
    return view();
  }
  if (action === "reset") {
    const reason = String(body?.reason || "").trim().slice(0, 300); if (reason.length < 3) fail(400, "Enter a reason for the reset.");
    const p = (await people(me, clinic)).find(x => x.id === body?.person); if (!p) fail(404, "Person not found.");
    if (!p.may) fail(403, p.uid === me.uid ? "Change your own method from Sign-in security." : "Only the organization administrator can reset this person.");
    if (!p.factor) fail(409, "This person hasn't set up two-step sign-in.");
    await store.commit([{ coll: FACTOR, id: p.uid, delete: true }, { coll: PENDING, id: p.uid, delete: true }, audit(clinic, me.role || "Administrator", "Two-step sign-in reset for " + p.name + " by " + who(me) + ": " + reason)]);
    notice(org ? p.name : p.email, "An administrator reset two-step sign-in for your EdgeClinical account. You can set it up again at your next sign-in."); return view();
  }
  fail(404, "Unknown action.");
}
