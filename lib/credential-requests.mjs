// A provider's own credentials, view only, and the updates they ask for. A request changes nothing until someone who
// may review it approves: any subadministrator at that clinic, a person given credential access, or the organization administrator.
import crypto from "node:crypto";
import { store } from "./store.mjs";
import { mayManageCredentials, limitCredential } from "./credential-access.mjs";
import { sendMail } from "./mailer.mjs";
const REQS = "credentialRequests", KINDS = { licenses: "State license", dea: "DEA registration", stateCs: "State controlled substance registration", npi: "NPI" };
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const parse = r => { try { return JSON.parse(r.data); } catch { return {}; } }, bare = ({ _id, ...f }) => f, norm = v => String(v || "").trim().toLowerCase();
const okId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v), line = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/ +/g, " ").trim().slice(0, n);
const day = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const mask = v => v ? "\u2022\u2022\u2022\u2022" + String(v).slice(-4) : "";
const npiOk = v => { if (!/^\d{10}$/.test(v)) return false; let s = 24; [...v].reverse().forEach((c, i) => { let n = Number(c); if (i % 2) { n *= 2; if (n > 9) n -= 9; } s += n; }); return s % 10 === 0; };
const deaOk = v => /^[A-Z]{2}\d{7}$/.test(v) && (Number(v[2]) + Number(v[4]) + Number(v[6]) + 2 * (Number(v[3]) + Number(v[5]) + Number(v[7]))) % 10 === Number(v[8]);
const row = async (coll, id) => { const d = okId(id) && await store.get("records", coll + "__" + id); return d && d.coll === coll ? { ...parse(d), id } : null; };
const isProvider = s => ["Clinician", "Supervisor"].includes(s.role) || s.role === "Subadministrator" && s.isProvider === true;

// The signed-in person's own record. Matched by their stored staff record; two people with one name is never guessed.
async function own(me) {
  if (me.kind !== "staff") fail(403, "This page is for providers.");
  const s = await row("staff", me.recordId); if (!s || s.clinic !== me.clinic || !isProvider(s)) fail(403, "This page is for providers.");
  const same = (await store.query("records", [["coll", "staff"], ["clinic", me.clinic]])).map(parse).filter(x => norm(x.name) === norm(s.name));
  if (same.length !== 1) fail(409, "Two people at this clinic have your name. Ask your administrator to correct it.");
  const d = (await store.query("records", [["coll", "providerCredentials"], ["clinic", me.clinic]])).find(x => parse(x).rosterKey === norm(s.name));
  return { staff: s, cred: d ? parse(d) : null };
}
async function reviewer(me, clinic) {
  if (!okId(clinic)) fail(400, "Choose a clinic."); if (me.kind === "admin") return true;
  if (me.kind !== "staff" || me.clinic !== clinic) fail(403, "Not allowed.");
  if (me.role === "Subadministrator" || mayManageCredentials(me, null, (await row("staff", me.recordId))?.access)) return true;
  fail(403, "Only a subadministrator or someone with credential access can review updates.");
}
const mineView = r => ({ id: r._id, kind: r.kind, entry: r.entry, label: KINDS[r.kind], type: r.type, state: r.state, number: mask(r.number), expiration: r.expiration, note: r.note, status: r.status, at: r.at, decidedAt: r.decidedAt || "", decidedBy: r.decidedBy || "", reason: r.reason || "" });
const current = (c, r) => { if (r.kind === "npi") return c?.npi ? { number: mask(c.npi) } : null; const x = r.kind === "stateCs" ? c?.stateCs : (c?.[r.kind] || []).find(e => e.id === r.entry); return x ? { type: x.type || "", state: x.state || "", number: mask(x.number), expiration: x.expiration || "" } : null; };

function clean(b, cred) {
  const kind = b?.kind; if (!Object.hasOwn(KINDS, kind)) fail(400, "Choose what to update.");
  const list = ["licenses", "dea"].includes(kind) ? (cred?.[kind] || []).filter(x => !x.archived) : [], entry = String(b.entry || ""), old = entry ? list.find(x => x.id === entry) : null;
  if (entry && !old) fail(409, "That record changed. Reload the page."); let number = line(b.number, 40); if (!number && old) number = old.number; if (kind === "dea" || kind === "npi") number = number.replace(/[\s-]/g, "").toUpperCase();
  const r = { kind, entry, number, type: kind === "licenses" ? line(b.type, 40) || old?.type || "" : "", state: kind === "npi" ? "" : String(b.state || old?.state || ""), expiration: kind === "npi" ? "" : String(b.expiration || ""), note: line(b.note, 300) };
  if (!number) fail(400, "Enter the number."); if (kind === "npi" && !npiOk(number)) fail(400, "That NPI isn't valid. Check the 10 digits."); if (kind === "dea" && number !== old?.number && !deaOk(number)) fail(400, "That DEA number isn't valid. It has 2 letters and 7 digits.");
  if (kind === "licenses" && !r.type) fail(400, "Enter the license type, such as APRN."); if (kind !== "npi" && !/^[A-Z]{2}$/.test(r.state)) fail(400, "Choose the state."); if (kind !== "npi" && !day(r.expiration)) fail(400, "Enter the expiration date.");
  if (old && old.number === number && old.state === r.state && old.expiration === r.expiration && (kind !== "licenses" || old.type === r.type)) fail(400, "Nothing is different from what's on file."); if (kind === "npi" && cred?.npi === number) fail(400, "That NPI is already on file.");
  if (!old && list.some(x => String(x.number).toUpperCase() === number.toUpperCase() && x.state === r.state)) fail(400, "That record is already on file. Choose it from the list to update it.");
  return r;
}
// Email says only that something is waiting: no numbers, no names of licenses.
async function tell(clinic, who) {
  const c = await row("clinics", clinic), subs = (await store.query("records", [["coll", "staff"], ["clinic", clinic]])).map(parse).filter(s => s.role === "Subadministrator" && s.access?.status !== "Suspended" && /@/.test(s.email || ""));
  const to = subs.length ? subs.map(s => s.email) : (await store.query("users", [["kind", "admin"]])).map(u => u.email).filter(Boolean);
  const text = who + " asked for an update to their credentials at " + (c?.name || "your clinic") + ". Sign in to EdgeClinical EHR and open Work inbox to review it.\n\nNothing changes until it's approved.";
  for (const email of new Set(to.map(e => e.toLowerCase()))) sendMail({ to: email, subject: "A credential update is waiting for your review", text, html: "<p>" + text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n\n/g, "</p><p>") + "</p>" }).catch(e => console.error("credential request email", e?.message));
}
async function request(me, b) {
  const { staff, cred } = await own(me), r = clean(b, cred), open = (await store.query(REQS, [["staff", staff.id]])).filter(x => x.status === "pending" && x.clinic === me.clinic);
  if (open.some(x => x.kind === r.kind && x.entry === r.entry && (r.entry || ["npi", "stateCs"].includes(r.kind) || x.number === r.number))) fail(409, "You already asked for this update. Withdraw it first to send a different one."); if (open.length >= 10) fail(409, "You have 10 updates waiting. Wait for those to be reviewed.");
  await store.commit([{ coll: REQS, id: crypto.randomUUID(), createOnly: true, fields: { clinic: me.clinic, staff: staff.id, rosterKey: norm(staff.name), provider: staff.name, email: norm(me.email), ...r, status: "pending", at: new Date().toISOString() } }]);
  await tell(me.clinic, staff.name).catch(() => {}); return mine(me);
}
async function mine(me) {
  const { staff, cred } = await own(me), rows = (await store.query(REQS, [["staff", staff.id]])).filter(r => r.clinic === me.clinic).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20);
  const sup = cred?.supervisionAssignment?.supervisorId ? await row("staff", cred.supervisionAssignment.supervisorId) : null, live = v => (v || []).filter(x => !x.archived).map(({ id, type, number, state, expiration, location }) => ({ id, type: type || "", number, state: state || "", expiration: expiration || "", location: location || "" }));
  return { provider: staff.name, npi: cred?.npi || "", licenses: live(cred?.licenses), dea: live(cred?.dea), stateCs: cred?.stateCs || null, supervisor: sup?.name || "", requireCosign: cred?.supervisionAssignment?.requireCosign === true, requests: rows.map(mineView) };
}
async function waiting(me, clinic) {
  await reviewer(me, clinic); const creds = (await store.query("records", [["coll", "providerCredentials"], ["clinic", clinic]])).map(parse);
  return { requests: (await store.query(REQS, [["clinic", clinic], ["status", "pending"]])).filter(r => me.kind === "admin" || r.staff !== me.recordId).sort((a, b) => a.at.localeCompare(b.at)).map(r => ({ id: r._id, provider: r.provider, kind: r.kind, label: KINDS[r.kind], type: r.type, state: r.state, number: r.number, expiration: r.expiration, note: r.note, at: r.at, was: current(creds.find(c => c.rosterKey === r.rosterKey), r) })) };
}
async function decide(me, b) {
  const v = okId(b?.id) && await store.getVersioned(REQS, b.id); if (!v) fail(404, "This request is no longer here."); const r = v.row; await reviewer(me, r.clinic);
  if (r.status !== "pending") fail(409, "Someone already " + (r.status === "withdrawn" ? "withdrew" : "answered") + " this request."); if (me.kind !== "admin" && (r.staff === me.recordId || r.email === norm(me.email))) fail(403, "Someone else has to approve your own update.");
  const reason = line(b.reason, 300), at = new Date().toISOString(), by = me.name || me.email || me.role || "Administrator"; if (b.approve !== true && reason.length < 3) fail(400, "Enter why it isn't approved.");
  const done = { coll: REQS, id: b.id, ifVersion: v.version, fields: { ...bare(r), number: mask(r.number), status: b.approve === true ? "approved" : "declined", decidedAt: at, decidedBy: by, reason } };
  let saved = null; const writes = [done];
  if (b.approve === true) {
    const s = await row("staff", r.staff); if (!s || norm(s.name) !== r.rosterKey || s.clinic !== r.clinic) fail(409, "This person's name or clinic changed after they asked. Decline it and ask them to send it again.");
    const d = (await store.query("records", [["coll", "providerCredentials"], ["clinic", r.clinic]])).find(x => parse(x).rosterKey === r.rosterKey), cv = d && await store.getVersioned("records", d._id);
    const c = cv ? parse(cv.row) : { id: crypto.randomUUID().slice(0, 12), clinic: r.clinic, rosterKey: r.rosterKey, provider: r.provider, active: true, npi: "", npiReview: "", npiVerified: "", controlled: "Not documented", licenses: [], dea: [], history: [] };
    if (r.kind === "npi") Object.assign(c, { npi: r.number, npiReview: "Not verified", npiVerified: "" }); else if (r.kind === "stateCs") c.stateCs = { number: r.number, state: r.state, expiration: r.expiration };
    else { const next = { number: r.number, state: r.state, type: r.kind === "licenses" ? r.type : "DEA registration", expiration: r.expiration, review: "Not verified", verified: "", reference: "", archived: false, updatedAt: at, updatedBy: by }, list = c[r.kind] ||= [], i = list.findIndex(x => x.id === r.entry); if (r.entry && i < 0) fail(409, "That record was removed after they asked. Decline it and ask them to send it again."); if (i >= 0) list[i] = { ...list[i], ...next }; else list.push({ id: crypto.randomUUID().slice(0, 12), location: "", issued: "", ...next }); }
    (c.history ||= []).push({ at, by, action: (r.entry || r.kind === "npi" && cv ? "Updated " : "Added ") + KINDS[r.kind] + (r.state ? " \u00b7 " + r.state : ""), reason: "Requested by " + r.provider + (reason ? "; " + reason : "") });
    writes.push({ coll: "records", id: "providerCredentials__" + c.id, ...(cv ? { ifVersion: cv.version } : { createOnly: true }), fields: { coll: "providerCredentials", rid: c.id, clinic: r.clinic, patient: "", data: JSON.stringify(c), updatedAt: at, updatedBy: me.uid } }); saved = c;
  }
  const aid = "cred-request-" + crypto.randomUUID().slice(0, 12); writes.push({ coll: "records", id: "audit__" + aid, fields: { coll: "audit", rid: aid, clinic: r.clinic, patient: "", data: JSON.stringify({ id: aid, clinic: r.clinic, time: at, role: me.role || "Administrator", msg: "Credential update " + (saved ? "approved" : "declined") + " for " + r.provider + " \u00b7 " + KINDS[r.kind] + " by " + by }), updatedAt: at, updatedBy: me.uid } });
  try { await store.commit(writes); } catch (e) { if (/changed|exists|precondition|does not match|stored version/i.test(e.message)) fail(409, "Something changed while you were reviewing. Reopen the request."); throw e; }
  const full = saved && (me.kind === "admin" || mayManageCredentials(me, await row("clinics", r.clinic), (await row("staff", me.recordId))?.access));
  return { ...(await waiting(me, r.clinic)), record: saved ? full ? saved : limitCredential(saved) : null };
}
async function withdraw(me, b) {
  const v = okId(b?.id) && await store.getVersioned(REQS, b.id); if (!v || me.kind !== "staff" || v.row.staff !== me.recordId) fail(404, "This request is no longer here."); if (v.row.status !== "pending") fail(409, "This request was already answered.");
  await store.commit([{ coll: REQS, id: b.id, ifVersion: v.version, fields: { ...bare(v.row), number: mask(v.row.number), status: "withdrawn", decidedAt: new Date().toISOString() } }]); return mine(me);
}
export async function credentialRequestsApi(me, method, action, params, body) {
  if (method === "GET" && action === "mine") return mine(me); if (method === "GET" && action === "waiting") return waiting(me, params.get("clinic"));
  if (method === "POST" && action === "request") return request(me, body); if (method === "POST" && action === "withdraw") return withdraw(me, body); if (method === "POST" && action === "decide") return decide(me, body);
  fail(404, "Not found.");
}
