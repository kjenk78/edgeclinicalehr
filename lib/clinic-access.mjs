// Multi-clinic staff access: one sign-in, a staff record in each clinic.
// The organization administrator links a staff member's existing login to
// another clinic. That creates a staff record in the other clinic (its own role
// and permissions there) and a server-only clinicAccess entry keyed by the
// login email. At sign-in the person picks a clinic; every request is scoped to
// the one selected clinic exactly like a single-clinic account.
import crypto from "node:crypto";
import { store } from "./store.mjs";

class AccessError extends Error { constructor(status, message) { super(message); this.status = status; } }
const deny = (s, m) => { throw new AccessError(s, m); };
const ID = /^[A-Za-z0-9_-]{1,120}$/;
const ROLES = new Set(["Subadministrator", "Clinician", "Supervisor", "General supervisor", "Nurse", "Front desk", "Billing"]);
const COLL = "clinicAccess";
export const accessId = (email, clinic) => crypto.createHash("sha256").update(email + "|" + clinic).digest("hex").slice(0, 40);

async function readItem(coll, id) {
  const d = await store.get("records", coll + "__" + id);
  if (!d || d.coll !== coll) return null;
  try { const x = JSON.parse(d.data); return x.id === id ? { doc: d, item: x } : null; } catch { return null; }
}

// Active extra clinics for a login email: [{clinic, recordId}]
export async function memberships(email) {
  if (!email) return [];
  return (await store.query(COLL, [["email", String(email).toLowerCase()]]))
    .filter(r => r.status === "Active" && ID.test(r.clinic || "") && ID.test(r.recordId || ""))
    .map(r => ({ clinic: r.clinic, recordId: r.recordId }));
}

// Clinics this person can switch between, with names; skips suspended clinics/records.
export async function clinicChoices(me) {
  if (me.kind !== "staff" || !Array.isArray(me.clinics)) return [];
  const out = [];
  for (const m of me.clinics) {
    const [c, s] = await Promise.all([readItem("clinics", m.clinic), readItem("staff", m.recordId)]);
    if (!c || !s || s.item.clinic !== m.clinic || c.item.access?.status === "Suspended" || s.item.access?.status === "Suspended") continue;
    out.push({ id: m.clinic, name: c.item.name || "Clinic", role: s.item.role || "" });
  }
  return out;
}

export async function loginEmailFor(staffId) {
  const users = (await store.query("users", [["recordId", staffId]])).filter(u => u.kind === "staff" && u.email);
  if (users.length) return String(users[0].email).toLowerCase();
  const inv = (await store.query("invites", [["recordId", staffId]])).filter(i => i.kind === "staff");
  if (inv.length) return decodeURIComponent(inv[0]._id).toLowerCase();
  return "";
}

// writeStaff: function(upserts, me) that saves records through the normal audited path.
export async function clinicAccessApi(me, method, body, writeStaff) {
  if (me?.kind !== "admin") deny(403, "Only the organization administrator can manage multi-clinic access.");
  if (method === "GET") {
    const rows = await store.query(COLL, []);
    return { access: rows.map(r => ({ id: r._id, email: r.email, clinic: r.clinic, recordId: r.recordId, sourceClinic: r.sourceClinic, sourceRecord: r.sourceRecord, status: r.status, at: r.at, revokedAt: r.revokedAt || "" })) };
  }
  if (method !== "POST" || !body || typeof body !== "object") deny(400, "Bad request.");
  const now = new Date().toISOString();
  if (body.action === "grant") {
    if (!ID.test(body.staffId || "") || !ID.test(body.clinic || "")) deny(400, "Choose a staff member and a clinic.");
    if (!ROLES.has(body.role)) deny(400, "Choose the role this person has at the other clinic.");
    const src = await readItem("staff", body.staffId), target = await readItem("clinics", body.clinic);
    if (!src) deny(404, "Staff member not found.");
    if (!target) deny(404, "Clinic not found.");
    if (src.item.clinic === body.clinic) deny(400, "This person already works at that clinic.");
    if (src.item.linkedLogin) deny(400, "Open the person's home clinic record to add clinics.");
    if (src.item.access?.status === "Suspended") deny(400, "This staff account is suspended.");
    const email = await loginEmailFor(src.item.id);
    if (!email) deny(400, "Send this person's account invitation first, so their sign-in exists.");
    const aid = accessId(email, body.clinic);
    const existing = await store.get(COLL, aid);
    if (existing?.status === "Active") deny(409, "This person already has access to that clinic.");
    const { id: _i, clinic: _c, access: _a, role: _r, history: _h, linkedLogin: _l, ...rest } = src.item;
    const recordId = existing?.recordId && (await readItem("staff", existing.recordId)) ? existing.recordId : crypto.randomUUID().slice(0, 12);
    const prior = (await readItem("staff", recordId))?.item;
    const item = { ...(prior || rest), id: recordId, clinic: body.clinic, role: body.role, email,
      access: { ...(prior?.access || {}), status: "Active", grants: prior?.access?.grants || [] },
      linkedLogin: { clinic: src.item.clinic, recordId: src.item.id } };
    await writeStaff([{ coll: "staff", item }], me);
    await store.commit([{ coll: COLL, id: aid, fields: { email, clinic: body.clinic, recordId, sourceClinic: src.item.clinic, sourceRecord: src.item.id, role: body.role, status: "Active", grantedBy: me.email || me.uid, at: now } }]);
    return { granted: true, record: item };
  }
  if (body.action === "revoke") {
    if (!ID.test(body.recordId || "")) deny(400, "Choose the clinic access to remove.");
    const rows = (await store.query(COLL, [["recordId", body.recordId]])).filter(r => r.status === "Active");
    if (!rows.length) deny(404, "No active multi-clinic access for that record.");
    for (const r of rows) await store.commit([{ coll: COLL, id: r._id, fields: { ...Object.fromEntries(Object.entries(r).filter(([k]) => k !== "_id")), status: "Revoked", revokedAt: now, revokedBy: me.email || me.uid } }]);
    const rec = await readItem("staff", body.recordId);
    let record = null;
    if (rec) { record = { ...rec.item, access: { ...(rec.item.access || {}), status: "Suspended" } }; await writeStaff([{ coll: "staff", item: record }], me); }
    return { revoked: true, record };
  }
  deny(400, "Unknown action.");
}
