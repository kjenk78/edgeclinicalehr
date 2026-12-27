// Communication notes and chart flags. Everyone on a clinic's staff may add them. The server stamps who and
// when, keeps a saved note's wording fixed (later information is a separate addendum) and never deletes
// either: clearing a flag records who cleared it. Patients can't see or save them.
export const CHART_RECORDS = new Set(["commNotes", "chartFlags"]);
export const CONTACT_TYPES = ["Phone call", "Voicemail", "Text or email", "In person", "Pharmacy", "Family or caregiver", "Another clinic or provider", "Insurance", "Other"];
export const DIRECTIONS = ["Incoming", "Outgoing"];
const fail = (s, m) => { throw Object.assign(new Error(m), { status: s }); };
const line = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/ +/g, " ").trim().slice(0, n);
const text = (v, n) => String(v ?? "").replace(/\r/g, "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, n);
const who = (me, at) => ({ by: me.name || (me.kind === "admin" ? "Organization administrator" : me.email || "Staff"), byRole: me.role || (me.kind === "admin" ? "Administrator" : "Staff"), byId: me.recordId || me.uid || "", at });
// Providers are alerted to notes written by anyone who isn't one. Any provider can mark a note reviewed.
const provider = me => me.kind === "admin" || ["Clinician", "Supervisor"].includes(me.role) || me.role === "Subadministrator" && me.isProvider === true;
// Clearing a flag: administrators, subadministrators, or staff given the "Remove chart flags" permission
// (me.canClearFlags is set from the stored staff record, never from the request).
const mayClear = me => me.kind === "admin" || me.role === "Subadministrator" || me.canClearFlags === true;
const okId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v);

export function stampChartRecord(coll, item, prior, me, at = new Date().toISOString()) {
  if (!["admin", "staff"].includes(me?.kind)) fail(403, "Not allowed.");
  if (!okId(item.id) || !okId(item.clinic) || !okId(item.patient)) fail(400, "Choose a patient.");
  if (prior && (prior.clinic !== item.clinic || prior.patient !== item.patient)) fail(409, "This record belongs to another chart.");
  if (coll === "chartFlags") {
    if (prior) return !prior.cleared && item.cleared && mayClear(me) ? { ...prior, cleared: { ...who(me, at), reason: line(item.cleared.reason, 200) } } : prior;
    const t = text(item.text, 500); if (!t) fail(400, "Enter the flag's text.");
    const made = { id: item.id, clinic: item.clinic, patient: item.patient, text: t, ...who(me, at) };
    // Added and cleared before the first save reached the server.
    return item.cleared ? stampChartRecord(coll, item, made, me, at) : made;
  }
  if (prior) {
    const old = Array.isArray(prior.addenda) ? prior.addenda : [], have = new Set(old.map(a => a.id));
    const added = (Array.isArray(item.addenda) ? item.addenda : []).filter(a => okId(a?.id) && !have.has(a.id) && text(a.text, 3000)).slice(0, 5).map(a => ({ id: a.id, text: text(a.text, 3000), ...who(me, at) }));
    const reviewed = prior.needsReview && !prior.reviewed && item.reviewed && provider(me) ? { reviewed: who(me, at) } : {};
    // New information from someone who isn't a provider needs another look.
    const again = added.length && !provider(me) ? { needsReview: true, reviewed: null } : {};
    return added.length || reviewed.reviewed ? { ...prior, ...reviewed, ...again, addenda: [...old, ...added] } : prior;
  }
  const details = text(item.details, 6000); if (!details) fail(400, "Enter what was discussed.");
  if (!CONTACT_TYPES.includes(item.contact)) fail(400, "Choose the type of contact.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date || "")) fail(400, "Enter a valid date.");
  const made = { id: item.id, clinic: item.clinic, patient: item.patient, date: item.date, time: /^\d{2}:\d{2}$/.test(item.time || "") ? item.time : "", contact: item.contact, direction: DIRECTIONS.includes(item.direction) ? item.direction : "", person: line(item.person, 120), phone: line(item.phone, 40), subject: line(item.subject, 160), details, verified: item.verified === true, followUp: text(item.followUp, 600), ...who(me, at), needsReview: !provider(me), addenda: [] };
  // Information added before the first save reached the server is kept too.
  return Array.isArray(item.addenda) && item.addenda.length ? stampChartRecord(coll, item, made, me, at) : made;
}
