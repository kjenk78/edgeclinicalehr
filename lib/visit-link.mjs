// Links an encounter note to the appointment it belongs to, for notes that were started before the visit was on
// the schedule. Front desk staff may do this without being able to read or change the note: only the link is
// written, never the note's content or its signed copy.
import crypto from "node:crypto";
import { HttpError, readRecord } from "./api.mjs";
import { projectStaffRecord, staffReadPolicy, lockedNote } from "./staff-read-access.mjs";
import { store } from "./store.mjs";

const fail = (status, message) => { throw new HttpError(status, message); };
const okId = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(v);
const ROLES = ["Front desk", "Billing", "Subadministrator", "Nurse", "Clinician", "Supervisor"];
export const noteDate = n => n.signedBody?.date || n.date;
const CLOSED = ["Cancelled", "No show", "Requested"];

export async function visitLinkApi(me, body) {
  if (!me?.uid || !(me.kind === "admin" || me.kind === "staff" && ROLES.includes(me.role))) fail(403, "Your account can't link notes to appointments.");
  const undo = body?.action === "unlink";
  if (!okId(body?.note) || !undo && !okId(body?.appointment)) fail(400, "Choose the note and the appointment.");
  const nr = await readRecord("notes", body.note), clinic = nr?.clinic;
  if (!nr || me.kind === "staff" && clinic !== me.clinic || nr.item.masked) fail(404, "Note not found.");
  const note = nr.item, ar = await readRecord("appointments", undo ? note.appointment || "-" : body.appointment);
  if (!ar || ar.clinic !== clinic) fail(404, "Appointment not found.");
  const appt = ar.item, at = new Date().toISOString(), by = me.kind === "admin" ? "Administrator" : me.role, writes = [];
  const row = (coll, item) => ({ coll: "records", id: coll + "__" + item.id, fields: { coll, rid: item.id, clinic, patient: item.patient || "", data: JSON.stringify(item), updatedAt: at, updatedBy: me.uid } });
  let charge = null, warning = "";
  if (undo) {
    if (note.visitLink?.appointment !== note.appointment) fail(409, "This note was started from its appointment, so the link can't be removed.");
    if (appt.checkout) fail(409, "This visit is already checked out, so the link can't be removed.");
    note.appointment = ""; note.visitLink = { appointment: "", at, by };
  } else {
    if (appt.patient !== note.patient) fail(409, "The note and the appointment are for different patients.");
    if (appt.date !== noteDate(note)) fail(409, "The note and the appointment are on different dates.");
    if (CLOSED.includes(appt.status)) fail(409, "This appointment isn't open: " + appt.status + ".");
    if (note.appointment) fail(409, note.appointment === appt.id ? "This note is already linked to this appointment." : "This note is already linked to another appointment.");
    const taken = (await store.query("records", [["coll", "notes"], ["clinic", clinic], ["patient", note.patient]])).map(r => JSON.parse(r.data)).some(n => n.id !== note.id && !n.masked && n.appointment === appt.id);
    if (taken) fail(409, "Another note is already linked to this appointment.");
    note.appointment = appt.id; note.visitLink = { appointment: appt.id, at, by };
    const own = (await store.query("records", [["coll", "patientCharges"], ["clinic", clinic], ["patient", note.patient]])).map(r => JSON.parse(r.data)).filter(c => !c.void);
    // Checked out before the note was signed: the charge now points to its note, as it would have at signing.
    if (lockedNote(note) && appt.checkout && !appt.checkout.encounter) {
      appt.checkout = { ...appt.checkout, encounter: note.id, notePending: false };
      charge = own.find(c => c.id === appt.checkout.charge) || null;
      if (charge && !charge.encounter) { charge.encounter = note.id; charge.cpt = note.signedBody?.cpt || note.cpt || ""; charge.notePending = false; writes.push(row("patientCharges", charge)); } else charge = null;
      writes.push(row("appointments", appt));
    }
    const visit = own.filter(c => (c.encounter === note.id || c.appointment === appt.id) && ["Visit checkout", "Online prepayment"].includes(c.source));
    if (visit.length > 1) warning = "This visit has " + visit.length + " visit charges. Review the patient's account and void any duplicate.";
  }
  writes.unshift(row("notes", note));
  const msg = (undo ? "Note unlinked from appointment: " : "Note linked to appointment: ") + note.id + " \u00b7 " + appt.id;
  writes.push({ ...row("audit", { id: "visitlink-" + crypto.randomUUID(), clinic, role: by, time: at, msg }), createOnly: true });
  await store.commit(writes);
  let policy = null;
  if (me.kind === "staff") { const s = me.recordId && await readRecord("staff", me.recordId); policy = staffReadPolicy(me, s?.clinic === me.clinic ? s.item.access : null); }
  return { note: policy ? projectStaffRecord(policy, "notes", note) : note, appointment: appt, charge, warning };
}

// A provider's open draft doesn't know about a link someone else just made. The newer of the two links is kept.
export function keepVisitLink(next, prior) {
  const old = prior?.visitLink; if (!old?.at || String(next.visitLink?.at || "") >= old.at) return;
  next.visitLink = old; next.appointment = prior.appointment || "";
}
