// API for real accounts: sessions, scoped records, invitations.
// Authorization is decided here, on the server, from the signed-in user's
// profile in the database, never from anything the browser claims.
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { verifyIdToken, ensureAccount, sendActivationEmail, sendResetEmail } from "./identity.mjs";
import { store } from "./store.mjs";
import { licenseChanges, recordLicenseEvents, usageReport, saveBillingSettings } from "./billing.mjs";

const template = JSON.parse(readFileSync(new URL("./real-template.json", import.meta.url), "utf8"));
const COLLECTIONS = new Set(template.collections);
const OWNER_EMAIL = String(process.env.OWNER_EMAIL || "").trim().toLowerCase();
const MAX_ITEM_BYTES = 900_000;
const ORG_WIDE = "__all__"; // clinic value for records shared by all clinics (only the organization administrator can write these)
// Collections a patient may add to or change, always limited to their own records.
const PATIENT_WRITABLE = new Set(["patients", "appointments", "threads", "officeRequests", "patientPayments", "recordReleases"]);
// Roles that may invite people.
const INVITER_ROLES = new Set(["Subadministrator"]);

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const docId = (coll, id) => coll + "__" + id;
const normEmail = e => String(e || "").trim().toLowerCase();
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;
const itemId = item => typeof item.id === "string" && item.id ? item.id : crypto.createHash("sha1").update(JSON.stringify(item)).digest("hex").slice(0, 24);
const scopeOf = (coll, item) => ({
  clinic: String(coll === "clinics" ? item.id : item.clinic || ""),
  patient: String(coll === "patients" ? item.id : item.patient || "")
});

async function readRecord(coll, id) {
  const d = await store.get("records", docId(coll, id));
  return d ? { ...d, item: JSON.parse(d.data) } : null;
}

// Resolve the caller's profile from their ID token.
export async function session(req) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new HttpError(401, "Sign in required.");
  let who;
  try { who = await verifyIdToken(token); } catch { throw new HttpError(401, "Your session has expired. Please sign in again."); }
  let profile = await store.get("users", who.uid);
  if (!profile) {
    if (OWNER_EMAIL && who.email === OWNER_EMAIL) {
      profile = { email: who.email, kind: "admin", role: "Administrator", clinic: "", recordId: "", status: "Active" };
    } else {
      const invite = await store.get("invites", who.email);
      if (!invite) throw new HttpError(403, "This account hasn't been given access yet. Contact your practice administrator.");
      profile = { email: who.email, kind: invite.kind, role: invite.role, clinic: invite.clinic, recordId: invite.recordId, status: "Active" };
    }
    await store.commit([{ coll: "users", id: who.uid, fields: { ...profile, createdAt: new Date().toISOString() } }]);
  }
  if (profile.status === "Suspended") throw new HttpError(403, "This account is suspended.");
  const me = { uid: who.uid, email: who.email, kind: profile.kind, role: profile.role, clinic: profile.clinic || "", recordId: profile.recordId || "" };
  if (me.kind !== "admin") {
    const rec = await readRecord(me.kind === "staff" ? "staff" : "patients", me.recordId);
    const clinic = await readRecord("clinics", me.clinic);
    if (!rec || !clinic) throw new HttpError(403, "This account's clinic assignment is missing. Contact your practice administrator.");
    if (clinic.item.access?.status === "Suspended") throw new HttpError(403, "This clinic's access is suspended.");
    if (me.kind === "staff" && rec.item.access?.status === "Suspended") throw new HttpError(403, "This staff account is suspended.");
    if (me.kind === "patient" && rec.item.portalAccess?.status !== "Enabled") throw new HttpError(403, "Patient portal access isn't enabled. Contact your clinic.");
    if (me.kind === "staff") me.role = rec.item.role;
    me.name = rec.item.name || "";
  }
  return me;
}

async function ensureFirstClinic() {
  const existing = await store.query("records", [["coll", "clinics"]]);
  if (existing.length) return;
  const clinic = JSON.parse(JSON.stringify(template.clinic).replace(/CLINIC_ID/g, "c" + crypto.randomBytes(4).toString("hex")));
  await writeItems([{ coll: "clinics", item: clinic }], [], "system");
}

// Everything this person may see, shaped like the workspace's db object.
export async function loadDb(me) {
  if (me.kind === "admin") await ensureFirstClinic();
  let docs;
  if (me.kind === "admin") docs = await store.query("records");
  else if (me.kind === "staff") {
    docs = await store.query("records", [["clinic", me.clinic]]);
    // Organization-wide blank forms (clinic "__all__") are visible to every clinic's staff.
    docs = docs.concat(await store.query("records", [["clinic", ORG_WIDE], ["coll", "formTemplates"]]));
  }
  else {
    const own = await store.query("records", [["clinic", me.clinic], ["patient", me.recordId]]);
    const staff = (await store.query("records", [["clinic", me.clinic], ["coll", "staff"]]))
      .map(d => ({ ...d, data: JSON.stringify((({ id, name, role, clinic }) => ({ id, name, role, clinic }))(JSON.parse(d.data))) }));
    const clinic = await store.get("records", docId("clinics", me.clinic));
    docs = [...own, ...staff, ...(clinic ? [clinic] : [])];
  }
  const db = Object.fromEntries([...COLLECTIONS].map(c => [c, []]));
  const seen = new Set();
  for (const d of docs) {
    if (!COLLECTIONS.has(d.coll) || seen.has(d._id)) continue;
    seen.add(d._id);
    db[d.coll].push(JSON.parse(d.data));
  }
  const settings = await store.get("org", "settings");
  db.settings = settings ? JSON.parse(settings.data) : template.settings;
  return db;
}

// Roles only the organization administrator can hand out.
const PROTECTED_ROLES = ["Administrator", "Subadministrator", "Patient"];

function assertAllowed(me, coll, scope, existing, isDelete, item = null) {
  if (me.kind === "admin") return;
  if (me.kind === "staff") {
    if (scope.clinic !== me.clinic) throw new HttpError(403, "Changes are limited to your clinic.");
    if (existing && existing.clinic !== me.clinic) throw new HttpError(403, "Changes are limited to your clinic.");
    if (coll === "clinics" && isDelete) throw new HttpError(403, "Only the organization administrator can remove a clinic.");
    if (coll === "staff") assertStaffChange(me, existing ? JSON.parse(existing.data) : null, item, isDelete);
    return;
  }
  // patient
  if (isDelete) throw new HttpError(403, "Patients can't delete records.");
  if (coll === "audit") { if (scope.clinic !== me.clinic || existing) throw new HttpError(403, "Not allowed."); return; }
  // Booking or messaging from the portal can add a reminder or task for the office.
  // Patients may create these for themselves but never edit existing ones.
  if (coll === "reminders" || coll === "tasks") {
    if (existing || scope.clinic !== me.clinic || (scope.patient && scope.patient !== me.recordId)) throw new HttpError(403, "Not allowed.");
    return;
  }
  if (!PATIENT_WRITABLE.has(coll) || scope.clinic !== me.clinic || scope.patient !== me.recordId) throw new HttpError(403, "Patients can only change their own records.");
  if (existing && (existing.clinic !== me.clinic || existing.patient !== me.recordId)) throw new HttpError(403, "Patients can only change their own records.");
}

// Staff records decide who can sign in and with what role. A clinic's
// subadministrator may add staff (including providers) and change their roles
// in that clinic; nobody else can, and nobody can change their own role.
function assertStaffChange(me, prev, next, isDelete) {
  const sub = me.role === "Subadministrator";
  const deny = () => { throw new HttpError(403, "Only an administrator can add staff or change staff roles."); };
  if (isDelete) { if (!sub || !prev || PROTECTED_ROLES.includes(prev.role) || prev.id === me.recordId) deny(); return; }
  if (!prev) { if (!sub || PROTECTED_ROLES.includes(next?.role)) deny(); return; }
  const changed = prev.role !== next.role || prev.clinic !== next.clinic || prev.email !== next.email
    || (prev.access?.status || "") !== (next.access?.status || "") || !!prev.access?.consoleGranted !== !!next.access?.consoleGranted
    || !!prev.erx !== !!next.erx;
  if (!changed) return;
  if (!sub || prev.id === me.recordId || [prev.role, next.role].some(r => PROTECTED_ROLES.includes(r))) deny();
}

async function writeItems(upserts, deletes, actor, me = { kind: "admin" }) {
  const writes = [], licenseEvents = [];
  const now = new Date().toISOString();
  const by = me.kind === "admin" ? "Organization administrator" + (me.email ? " (" + me.email + ")" : "") : (me.role || "Staff") + (me.email ? " (" + me.email + ")" : "");
  for (const u of upserts) {
    if (!COLLECTIONS.has(u.coll) || !u.item || typeof u.item !== "object" || Array.isArray(u.item)) throw new HttpError(400, "Unknown record type.");
    const id = itemId(u.item);
    if (id.length > 120) throw new HttpError(400, "Record id is too long.");
    const data = JSON.stringify(u.item);
    if (Buffer.byteLength(data) > MAX_ITEM_BYTES) throw new HttpError(413, "A record is too large to save. Large attached files need to be smaller than about 600 KB.");
    const scope = scopeOf(u.coll, u.item);
    const existing = me.kind === "admin" && u.coll !== "staff" ? null : await store.get("records", docId(u.coll, id));
    assertAllowed(me, u.coll, scope, existing, false, u.item);
    if (u.coll === "staff") licenseEvents.push(...licenseChanges(existing ? JSON.parse(existing.data) : null, u.item, id, by, now));
    writes.push({ coll: "records", id: docId(u.coll, id), fields: { coll: u.coll, rid: id, clinic: scope.clinic, patient: scope.patient, data, updatedAt: now, updatedBy: actor } });
  }
  for (const d of deletes) {
    if (!COLLECTIONS.has(d.coll) || typeof d.id !== "string") throw new HttpError(400, "Unknown record type.");
    const existing = await store.get("records", docId(d.coll, d.id));
    if (!existing) continue;
    assertAllowed(me, d.coll, { clinic: existing.clinic, patient: existing.patient }, existing, true);
    if (d.coll === "staff") licenseEvents.push(...licenseChanges(JSON.parse(existing.data), null, d.id, by, now));
    writes.push({ coll: "records", id: docId(d.coll, d.id), delete: true });
  }
  if (writes.length) await store.commit(writes);
  if (licenseEvents.length) await recordLicenseEvents(licenseEvents, async cid => {
    const pending = upserts.find(u => u.coll === "clinics" && String(u.item?.id) === cid)?.item?.name;
    if (pending) return pending;
    const c = await store.get("records", docId("clinics", cid)); try { return JSON.parse(c.data).name; } catch { return "clinic " + cid; }
  });
  return writes.length;
}

export async function saveRecords(me, body) {
  const upserts = Array.isArray(body?.upserts) ? body.upserts : [];
  const deletes = Array.isArray(body?.deletes) ? body.deletes : [];
  if (upserts.length + deletes.length > 2000) throw new HttpError(413, "Too many changes at once.");
  const count = await writeItems(upserts, deletes, me.uid, me);
  if (body?.settings && typeof body.settings === "object") {
    if (me.kind !== "admin") throw new HttpError(403, "Only the organization administrator can change organization settings.");
    await store.commit([{ coll: "org", id: "settings", fields: { data: JSON.stringify(body.settings), updatedAt: new Date().toISOString() } }]);
  }
  return { saved: count };
}

// Send (or resend) an activation email for a staff member or patient record.
export async function invite(me, body) {
  const kind = body?.kind === "patient" ? "patient" : body?.kind === "staff" ? "staff" : "";
  const email = normEmail(body?.email);
  if (!kind || !emailOk(email) || typeof body?.recordId !== "string") throw new HttpError(400, "A valid email is required.");
  const rec = await readRecord(kind === "staff" ? "staff" : "patients", body.recordId);
  if (!rec) throw new HttpError(404, "Save the record first, then send the invitation.");
  const canInvite = me.kind === "admin" || (me.kind === "staff" && INVITER_ROLES.has(me.role) && rec.clinic === me.clinic);
  if (!canInvite) throw new HttpError(403, "Only administrators can send account invitations.");
  if (kind === "staff" && ["Administrator", "Patient"].includes(rec.item.role)) throw new HttpError(400, "This role can't be invited as staff.");
  if (OWNER_EMAIL && email === OWNER_EMAIL) throw new HttpError(400, "This email belongs to the organization administrator.");
  const role = kind === "staff" ? rec.item.role : "Patient";
  await store.commit([{ coll: "invites", id: email, fields: { kind, role, clinic: rec.clinic, recordId: body.recordId, invitedBy: me.uid, at: new Date().toISOString() } }]);
  // If this person already signed in before, point their profile at the new assignment.
  for (const u of await store.query("users", [["email", email]])) {
    await store.commit([{ coll: "users", id: u._id, fields: { ...Object.fromEntries(Object.entries(u).filter(([k]) => k !== "_id")), kind, role, clinic: rec.clinic, recordId: body.recordId } }]);
  }
  await ensureAccount(email);
  await sendActivationEmail(email, kind);
  return { sent: true, email };
}

// Owner activation: only ever emails OWNER_EMAIL, at most every 10 minutes.
let lastOwnerEmail = 0;
export async function activateOwner() {
  if (!OWNER_EMAIL) throw new HttpError(404, "Not configured.");
  if (Date.now() - lastOwnerEmail < 600_000) return { sent: true };
  lastOwnerEmail = Date.now();
  await ensureAccount(OWNER_EMAIL);
  await sendActivationEmail(OWNER_EMAIL);
  return { sent: true };
}

// Forgot password. Always answers the same way so it never reveals whether an
// email has an account. At most one email per address every 2 minutes.
const resetTimes = new Map();
export async function passwordReset(body) {
  const email = String(body?.email || "").trim().toLowerCase();
  const kind = ["staff", "patient", "admin"].includes(body?.mode) ? body.mode : "staff";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) throw new HttpError(400, "Enter a valid email address.");
  const now = Date.now();
  if (now - (resetTimes.get(email) || 0) < 120_000) return { ok: true };
  resetTimes.set(email, now);
  if (resetTimes.size > 5000) for (const [k, t] of resetTimes) if (now - t > 120_000) resetTimes.delete(k);
  const known = email === OWNER_EMAIL || (await store.query("users", [["email", email]])).length || await store.get("invites", email);
  if (!known) return { ok: true };
  try { await sendResetEmail(email, kind); }
  catch (e) { if (!/EMAIL_NOT_FOUND|USER_NOT_FOUND/.test(e.code || e.message)) console.error("reset email failed", e.message); }
  return { ok: true };
}

// Usage & billing (organization administrator only).
export async function billingUsage(me, month) {
  if (me.kind !== "admin") throw new HttpError(403, "Only the organization administrator can view billing.");
  return usageReport(month);
}
export async function billingSettingsSave(me, body) {
  if (me.kind !== "admin") throw new HttpError(403, "Only the organization administrator can change billing.");
  try { return await saveBillingSettings(body); } catch (e) { throw new HttpError(e.status || 500, e.message); }
}

export { HttpError };
