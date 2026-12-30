// Deletes one appointment. Scheduling staff can delete visits that haven't been completed; only the organization
// administrator can delete a completed one. Notes, charges and payments stay in the chart: only the link is removed.
import crypto from "node:crypto";
import { HttpError, readRecord } from "./api.mjs";
import { projectStaffRecord, staffReadPolicy, lockedNote } from "./staff-read-access.mjs";
import { store } from "./store.mjs";

const fail = (status, message) => { throw new HttpError(status, message); };
const okId = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(v);
const ROLES = ["Subadministrator", "Clinician", "Supervisor", "General supervisor", "Nurse", "Front desk"];
const LINKS = ["telehealthVisitLinks", "screeningLinks"];

// A deleted appointment must not come back when a screen that still shows it saves.
export const appointmentDeleted = async id => !!await store.get("deletedAppointments", id);

export async function deleteAppointmentApi(me, body) {
  if (!me?.uid || !["admin", "staff"].includes(me.kind)) fail(403, "Your account can't delete appointments.");
  const id = body?.id, reason = String(body?.reason || "").trim().slice(0, 300), admin = me.kind === "admin";
  if (!okId(id)) fail(400, "Choose an appointment.");
  const row = await readRecord("appointments", id);
  if (!row || !admin && row.clinic !== me.clinic) fail(404, "This appointment was already deleted or isn't available.");
  let access = null;
  if (!admin) {
    const s = me.recordId && await readRecord("staff", me.recordId); access = s?.clinic === me.clinic ? s.item.access || {} : null;
    if (!access || !ROLES.includes(me.role) && !(access.grants || []).includes("schedule")) fail(403, "Your account can't delete appointments.");
  }
  const a = row.item, clinic = row.clinic, mine = async coll => (await store.query("records", [["coll", coll], ["clinic", clinic], ["patient", a.patient || ""]])).map(r => JSON.parse(r.data));
  const [notes, charges, payments] = await Promise.all(["notes", "patientCharges", "patientPayments"].map(mine)), linked = notes.filter(n => n.appointment === id);
  const billed = charges.some(c => c.appointment === id && !c.void) || payments.some(p => p.appointment === id && !p.void);
  const completed = a.status === "Completed" || !!a.checkout || billed || linked.some(lockedNote);
  if (completed && !admin) fail(403, "This visit is completed, or has a signed note or a charge. Only the organization administrator can delete it.");
  if (completed && reason.length < 5) fail(400, "Enter the reason for deleting this completed visit.");
  const at = new Date().toISOString(), by = admin ? "Administrator" : me.role;
  const save = (coll, item) => ({ coll: "records", id: coll + "__" + item.id, fields: { coll, rid: item.id, clinic, patient: item.patient || "", data: JSON.stringify(item), updatedAt: at, updatedBy: me.uid } });
  const writes = [{ coll: "records", id: "appointments__" + id, delete: true }];
  for (const n of linked) { n.appointment = ""; n.visitLink = { appointment: "", at, by }; writes.push(save("notes", n)); }
  for (const r of await store.query("records", [["coll", "reminders"], ["clinic", clinic]])) if (JSON.parse(r.data).appointment === id) writes.push({ coll: "records", id: r._id, delete: true });
  for (const coll of LINKS) for (const l of await store.query(coll, [["appointment", id]])) if (l.clinic === clinic) writes.push({ coll, id: l._id, delete: true });
  for (const coll of ["payOverrides", "payReminded"]) if (await store.get(coll, id)) writes.push({ coll, id, delete: true });
  writes.push({ coll: "deletedAppointments", id, fields: { clinic, patient: a.patient || "", at, by, uid: me.uid, reason, data: JSON.stringify(a) } });
  const msg = "Deleted appointment " + id + " \u00b7 " + [a.date, a.time, a.type, a.provider, a.status].filter(Boolean).join(" \u00b7 ") + (linked.length ? " \u00b7 " + linked.length + " note kept" : "") + (billed ? " \u00b7 charges kept" : "") + (reason ? ". Reason: " + reason : "");
  writes.push({ ...save("audit", { id: "apptdelete-" + crypto.randomUUID(), clinic, role: by, time: at, msg }), createOnly: true });
  await store.commit(writes);
  const policy = admin ? null : staffReadPolicy(me, access);
  return { deleted: id, notes: linked.map(n => policy ? projectStaffRecord(policy, "notes", n) : n) };
}
