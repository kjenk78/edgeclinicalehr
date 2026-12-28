// 4-digit signing PIN for clinicians who sign SOAP notes.
// PINs are kept hashed (scrypt) in a server-only collection, never in chart sync.
// Signing a note requires a one-time grant from /api/sign-pin/verify, checked in writeItems.
import { store } from "./store.mjs";
import { sendMail, mailConfigured } from "./mailer.mjs";
import crypto from "node:crypto";

class PinError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (s, m) => { throw new PinError(s, m); };
const idOk = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v);
const pinOk = v => typeof v === "string" && /^\d{4}$/.test(v);
const parse = r => { try { return r ? JSON.parse(r.data) : null; } catch { return null; } };
const getRec = async (coll, id) => parse(await store.get("records", coll + "__" + id));
// Supervising physicians (role "Supervisor") do not use a signing PIN.
export const signerRole = s => s?.role === "Clinician" || s?.role === "Subadministrator" && s.isProvider === true;
const MAX_FAILS = 5, LOCK_MIN = 15, GRANT_SEC = 120;
const WEAK = new Set(["0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999", "1234", "4321", "0123", "9876"]);

const hash = (pin, salt) => crypto.scryptSync(pin, salt, 32).toString("hex");
const pinRow = async staffId => await store.get("signPins", staffId);
const savePin = (staffId, clinic, pin, setBy) => {
  const salt = crypto.randomBytes(16).toString("hex");
  return store.commit([{ coll: "signPins", id: staffId, fields: { staff: staffId, clinic, salt, hash: hash(pin, salt), setAt: new Date().toISOString(), setBy, fails: "0", lockedUntil: "" } }]);
};
const audit = (clinic, staff, actor, action) => store.commit([{ coll: "signPinAudit", id: crypto.randomUUID(), createOnly: true, fields: { clinic, staff, actor: actor || "", action, at: new Date().toISOString() } }]).catch(() => {});

// The clinician record this login signs as in a clinic: a staff login's own record, or the
// clinician record the organization administrator linked to their login ("This clinician is me").
export async function signerFor(me, clinic) {
  if (!me?.uid || !idOk(clinic)) return null;
  if (me.kind === "staff") {
    const rid = me.clinic === clinic ? me.recordId : (me.clinics || []).find(c => c.clinic === clinic)?.recordId;
    if (!idOk(rid)) return null;
    const s = await getRec("staff", rid);
    return s && s.clinic === clinic && signerRole(s) && s.access?.status !== "Suspended" ? s : null;
  }
  if (me.kind === "admin" && me.email) {
    const mine = String(me.email).toLowerCase();
    const rows = (await store.query("records", [["clinic", clinic], ["coll", "staff"]])).map(parse).filter(Boolean);
    const ok = u => signerRole(u) && u.access?.status !== "Suspended";
    return rows.find(u => ok(u) && String(u.adminLink || "").toLowerCase() === mine) || rows.find(u => ok(u) && String(u.email || "").toLowerCase() === mine) || null;
  }
  return null;
}

// Only the clinician record the organization administrator marked "This clinician is me".
export async function linkedClinician(me, clinic) {
  if (me?.kind !== "admin" || !me.email) return null;
  const s = await signerFor(me, clinic);
  return s && String(s.adminLink || "").toLowerCase() === String(me.email).toLowerCase() ? s : null;
}
// An administrator signing a supply as their linked clinician enters that clinician's PIN. The check is
// kept here for this login and this one order, so nothing secret travels with the chart data.
const orderGrant = (me, order) => "order-" + crypto.createHash("sha256").update(me.uid + "|" + order).digest("hex");
export async function assertOrderPin(me, staff, order) {
  const row = await store.get("signGrants", orderGrant(me, order));
  if (!row || row.staff !== staff.id || row.note !== order || Date.parse(row.exp) < Date.now()) fail(403, "Enter your 4-digit signing PIN to sign this supply.");
}

async function checkPin(staff, pin) {
  const row = await pinRow(staff.id);
  if (!row) fail(409, "Create your 4-digit signing PIN first.");
  if (row.lockedUntil && Date.parse(row.lockedUntil) > Date.now()) fail(429, "Too many wrong PINs. Try again after " + new Date(row.lockedUntil).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }) + ", or ask your administrator to reset it.");
  const ok = pinOk(pin) && crypto.timingSafeEqual(Buffer.from(hash(pin, row.salt), "hex"), Buffer.from(row.hash, "hex"));
  if (!ok) {
    const fails = Number(row.fails || 0) + 1, lock = fails >= MAX_FAILS;
    await store.commit([{ coll: "signPins", id: staff.id, fields: { ...row, _id: undefined, fails: String(lock ? 0 : fails), lockedUntil: lock ? new Date(Date.now() + LOCK_MIN * 60000).toISOString() : "" } }]);
    if (lock) await audit(staff.clinic, staff.id, "", "Locked after " + MAX_FAILS + " wrong PINs");
    fail(403, lock ? "Too many wrong PINs. Signing is locked for " + LOCK_MIN + " minutes." : "That PIN isn't right. " + (MAX_FAILS - fails) + " tries left.");
  }
  if (row.fails !== "0" || row.lockedUntil) await store.commit([{ coll: "signPins", id: staff.id, fields: { ...row, _id: undefined, fails: "0", lockedUntil: "" } }]);
}

// Admins: organization administrator for any clinic, subadministrator for their own clinic.
function canManage(me, staff) { return me?.kind === "admin" || me?.kind === "staff" && me.role === "Subadministrator" && staff.clinic === me.clinic; }

export async function signPinApi(me, method, action, body, query) {
  if (!me?.uid || !["admin", "staff"].includes(me.kind)) fail(403, "Sign in required.");
  if (method === "GET" && action === "status") {
    const clinic = query?.get("clinic") || "";
    const s = await signerFor(me, clinic);
    if (!s) return { signer: false };
    const row = await pinRow(s.id);
    return { signer: true, staff: s.id, name: s.name, hasPin: !!row, setAt: row?.setAt || "", setBy: row?.setBy || "", locked: !!(row?.lockedUntil && Date.parse(row.lockedUntil) > Date.now()) };
  }
  if (method === "GET" && action === "clinic") {
    const clinic = query?.get("clinic") || "";
    if (!idOk(clinic) || !(me.kind === "admin" || me.role === "Subadministrator" && me.clinic === clinic)) fail(403, "Administrator access required.");
    const rows = await store.query("signPins", [["clinic", clinic]]);
    return { pins: Object.fromEntries(rows.map(r => [r.staff, { setAt: r.setAt, setBy: r.setBy, locked: !!(r.lockedUntil && Date.parse(r.lockedUntil) > Date.now()) }])) };
  }
  if (method !== "POST" || !body || typeof body !== "object") fail(404, "Not found.");
  if (action === "set") {
    const s = await signerFor(me, body.clinic);
    if (!s) fail(403, "Only clinicians who sign notes have a signing PIN.");
    if (!pinOk(body.pin)) fail(400, "The PIN must be exactly 4 digits.");
    if (WEAK.has(body.pin)) fail(400, "Choose a less obvious PIN (not 1234 or repeated digits).");
    if (await pinRow(s.id)) await checkPin(s, String(body.current || ""));
    await savePin(s.id, s.clinic, body.pin, "Self");
    await audit(s.clinic, s.id, me.uid, "PIN set by clinician");
    return { ok: true };
  }
  if (action === "verify") {
    const s = await signerFor(me, body.clinic);
    if (!s) fail(403, "Only clinicians who sign notes have a signing PIN.");
    if (!idOk(body.note)) fail(400, "Invalid note.");
    await checkPin(s, String(body.pin || ""));
    if (body.order === true) {
      await store.commit([{ coll: "signGrants", id: orderGrant(me, body.note), fields: { staff: s.id, note: body.note, clinic: s.clinic, exp: new Date(Date.now() + 300000).toISOString() } }]);
      return { ok: true };
    }
    const grant = crypto.randomBytes(18).toString("base64url");
    await store.commit([{ coll: "signGrants", id: grant, createOnly: true, fields: { staff: s.id, note: body.note, clinic: s.clinic, exp: new Date(Date.now() + GRANT_SEC * 1000).toISOString() } }]);
    return { grant };
  }
  if (action === "assign" || action === "reset") {
    if (!idOk(body.staff)) fail(400, "Invalid staff member.");
    const s = await getRec("staff", body.staff);
    if (!s || !signerRole(s)) fail(404, "Signing PINs are only for clinicians who sign notes.");
    if (!canManage(me, s)) fail(403, "Administrator access required.");
    const by = me.kind === "admin" ? "Organization administrator" : "Subadministrator";
    if (action === "assign") {
      if (!pinOk(body.pin)) fail(400, "The PIN must be exactly 4 digits.");
      if (WEAK.has(body.pin)) fail(400, "Choose a less obvious PIN (not 1234 or repeated digits).");
      await savePin(s.id, s.clinic, body.pin, by);
      await audit(s.clinic, s.id, me.uid, "PIN assigned by " + by.toLowerCase());
      return { ok: true };
    }
    await store.commit([{ coll: "signPins", id: s.id, delete: true }]);
    await audit(s.clinic, s.id, me.uid, "PIN reset by " + by.toLowerCase());
    let emailed = false;
    if (body.email !== false && s.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email)) {
      try {
        await sendMail({ to: s.email, subject: "Your EdgeClinical signing PIN was reset", text: "Hello " + (s.name || "") + ",\n\nYour 4-digit note-signing PIN in EdgeClinical EHR was reset by your " + by.toLowerCase() + ".\n\nThe next time you sign a note, you'll be asked to create a new PIN. You can also set it now under Clinic & team settings → My signing PIN.\n\nIf you didn't expect this, contact your administrator.\n\nEdgeClinical EHR" });
        emailed = true;
      } catch (e) { console.error("sign pin reset mail", e.message); }
    }
    return { ok: true, emailed, mailConfigured };
  }
  fail(404, "Not found.");
}

// Called from writeItems for every note upsert. A note moving from unsigned to provider-signed
// by a clinician login (or an administrator acting as their linked clinician) must carry a fresh,
// unused grant for that note and that clinician. Server-side and automated writes are not affected.
export async function assertSignPin(me, prev, next, id, grant) {
  const unsignedBefore = !(prev && (prev.providerSignature || prev.signedBody || ["Pending review", "Signed", "Returned"].includes(prev.status)));
  if (!unsignedBefore || !next?.providerSignature || next.providerSignature.legacy || !me?.uid) return;
  const s = await signerFor(me, next.clinic);
  if (!s) return;
  if (typeof grant !== "string" || !/^[\w-]{10,60}$/.test(grant)) fail(403, "Enter your 4-digit signing PIN to sign this note.");
  const row = await store.get("signGrants", grant);
  if (row) await store.commit([{ coll: "signGrants", id: grant, delete: true }]);
  if (!row || row.staff !== s.id || row.note !== id || Date.parse(row.exp) < Date.now()) fail(403, "Your signing PIN check expired. Sign the note again.");
}
