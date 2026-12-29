// Who may see and change license, DEA and state registration numbers. Decided on the server from the
// signed-in person's role and the clinic's stored setting, never from what the browser sends.
const obj = x => x && typeof x === "object" && !Array.isArray(x);
const str = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
// Subadministrators only when the organization administrator turned it on for that clinic; other staff (such as HR) only
// with the "credentials" permission, which only the organization administrator can give.
export const mayManageCredentials = (me, clinic, access) => me?.kind === "admin" || me?.kind === "staff" && Array.isArray(access?.grants) && access.grants.includes("credentials") || me?.kind === "staff" && me.role === "Subadministrator" && clinic?.id === me.clinic && clinic?.credentialAccess?.subadmins === true;
// Everyone else keeps what billing and co-sign routing need. An NPI is a public number.
export function limitCredential(row) {
  const { id, clinic, rosterKey, provider, active, directoryInactive, npi, supervisionAssignment } = row;
  return { id, clinic, rosterKey, provider, active, ...(directoryInactive === undefined ? {} : { directoryInactive }), npi: npi || "", npiReview: "", npiVerified: "", controlled: "Not documented", licenses: [], dea: [], history: [], ...(supervisionAssignment ? { supervisionAssignment } : {}), limited: true };
}
export function limitStaff(row) { if (!row.creds) return row; const { creds, ...rest } = row; return rest; }
// Only the organization administrator deletes a license or registration. For anyone else a missing entry is put back,
// an entry the administrator deleted stays deleted, and the history only grows.
function keepEntries(me, item, prior) {
  const list = v => Array.isArray(v) ? v.filter(obj) : [], gone = new Set(list(prior.removedEntries?.map?.(id => ({ id }))).map(x => x.id)), out = { ...item };
  for (const k of ["licenses", "dea"]) { const sent = list(item[k]).filter(x => !gone.has(x.id)), have = new Set(sent.map(x => x.id)); out[k] = [...sent, ...list(prior[k]).filter(x => !have.has(x.id))]; }
  if (prior.stateCs && !obj(item.stateCs)) out.stateCs = prior.stateCs;
  if (list(item.history).length < list(prior.history).length) out.history = prior.history;
  if (me.role !== "Subadministrator") { if (prior.supervisionAssignment) out.supervisionAssignment = prior.supervisionAssignment; else delete out.supervisionAssignment; }
  if (prior.removedEntries) out.removedEntries = prior.removedEntries; else delete out.removedEntries;
  return out;
}
// The record to store, or null when this save changes nothing. A browser holding a shortened copy can never erase the full one.
export function guardCredentialSave(me, full, item, prior, now) {
  if (full && !item.limited) return me.kind === "admin" || !prior ? item : keepEntries(me, item, prior);
  const sub = me.role === "Subadministrator", next = obj(item.supervisionAssignment) ? item.supervisionAssignment : null;
  const assignment = next && { type: str(next.type, 40), supervisorId: str(next.supervisorId, 120), requireCosign: !!next.supervisorId && next.requireCosign === true, updatedAt: now, by: me.name || me.email || me.role || "Administrator" };
  if (!prior) return { id: item.id, clinic: item.clinic, rosterKey: str(item.rosterKey, 200), provider: str(item.provider, 200), active: item.active !== false, npi: "", npiReview: "", npiVerified: "", controlled: "Not documented", licenses: [], dea: [], history: [], ...(sub && assignment ? { supervisionAssignment: assignment } : {}) };
  if (!sub && me.kind !== "admin" || !assignment) return null;
  const old = prior.supervisionAssignment || {};
  if ((old.type || "") === assignment.type && (old.supervisorId || "") === assignment.supervisorId && !!old.requireCosign === assignment.requireCosign) return null;
  return { ...prior, supervisionAssignment: assignment, history: [...(prior.history || []), { at: now, by: assignment.by, action: "Supervision assignment updated", reason: "Changed by " + (me.role || "Administrator") }] };
}
