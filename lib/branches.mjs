// Clinic branches: sites run by the same owner or partners, kept in one group with a primary branch. Every
// branch is an ordinary clinic, so its patients, stock, claims, integrations and staff records stay separate.
// A subadministrator manages the branches where they hold that role: details, a copy of another branch's setup,
// and which staff can open which branch. The organization administrator approves every new branch.
// Groups and requests live in their own collections, which ordinary record saves can't write.
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { store } from "./store.mjs";
import { accessId, clinicAccessApi, loginEmailFor } from "./clinic-access.mjs";
import { sendMail, mailConfigured } from "./mailer.mjs";
import { allPlans, askPlan, asks, planFor, savePlan, thisMonth } from "./billing-plans.mjs";

const GROUPS = "branchGroups", LINKS = "branchLinks", REQS = "branchRequests", DETAILS = "branchDetails", IDS = "clinicIdentifiers";
const template = JSON.parse(readFileSync(new URL("./real-template.json", import.meta.url), "utf8"));
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const okId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v), bare = ({ _id, ...f }) => f, list = v => Array.isArray(v) ? v : [];
const line = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/ +/g, " ").trim().slice(0, n);
const hex = n => crypto.randomBytes(n).toString("hex");
export const ROLES = ["Subadministrator", "Clinician", "Supervisor", "General supervisor", "Nurse", "Front desk", "Billing"];
export const SPECIALTIES = ["Primary care", "Psychiatry", "Psychotherapy", "Weight management"];
export const ZONES = ["America/Chicago", "America/New_York", "America/Denver", "America/Los_Angeles", "America/Phoenix", "America/Anchorage", "Pacific/Honolulu"];
// What one branch can take from another. Never copied: patients, stock, staff, DEA numbers, Stripe keys,
// clearinghouse account numbers, fax and text numbers, CSMD logins, login locations.
export const COPY = { types: "Visit types and prices", hours: "Clinic hours", forms: "Forms and consents", templates: "Note templates and screening tools", reminders: "Reminder and telehealth settings", prices: "Medication prices", billing: "Insurance billing details and payers" };

const item = async (coll, id) => { const d = okId(id) && await store.get("records", coll + "__" + id); return d && d.coll === coll ? JSON.parse(d.data) : null; };
const rows = async (coll, clinic) => (await store.query("records", [["coll", coll], ["clinic", clinic]])).map(d => JSON.parse(d.data));
const active = x => x && x.access?.status !== "Suspended";

// ---- Who manages what ----
// `reach` lists the clinics this session may act on: the person's own network and two-step rules were checked for each.
async function managed(me, reach) {
  if (me.kind === "admin") return new Map((await store.query("records", [["coll", "clinics"]])).map(d => JSON.parse(d.data)).map(c => [c.id, { clinic: c, me }]));
  if (me.kind !== "staff") fail(403, "Not allowed.");
  const out = new Map();
  for (const m of me.clinics || [{ clinic: me.clinic, recordId: me.recordId }]) {
    if (!reach.has(m.clinic)) continue;
    const [c, s] = await Promise.all([item("clinics", m.clinic), item("staff", m.recordId)]);
    if (active(c) && active(s) && s.clinic === m.clinic && s.role === "Subadministrator") out.set(m.clinic, { clinic: c, me: { ...me, clinic: m.clinic, recordId: m.recordId, role: "Subadministrator", ...(s.isProvider ? { isProvider: true } : {}) } });
  }
  if (!out.size) fail(403, "Only subadministrators can manage branches."); return out;
}
const groupOf = async clinic => (await store.get(LINKS, clinic))?.group || "";
const clean = d => ({ id: d._id, name: d.name, primary: d.primary });

// ---- Details and numbers ----
const npiOk = v => { if (!/^\d{10}$/.test(v)) return false; let s = 24; [...v].reverse().forEach((c, i) => { let n = Number(c); if (i % 2) { n *= 2; if (n > 9) n -= 9; } s += n; }); return s % 10 === 0; };
const deaOk = v => /^[A-Z][A-Z9]\d{7}$/.test(v) && (Number(v[2]) + Number(v[4]) + Number(v[6]) + 2 * (Number(v[3]) + Number(v[5]) + Number(v[7]))) % 10 === Number(v[8]);
export function cleanDetails(b) {
  const d = { name: line(b?.name, 120), legalName: line(b?.legalName, 120), specialty: SPECIALTIES.includes(b?.specialty) ? b.specialty : SPECIALTIES[0], address: line(b?.address, 240), phone: line(b?.phone, 30), fax: line(b?.fax, 30), timezone: ZONES.includes(b?.timezone) ? b.timezone : ZONES[0],
    npi: line(b?.npi, 20).replace(/[\s-]/g, ""), ein: line(b?.ein, 20).replace(/[\s-]/g, ""), dea: line(b?.dea, 20).replace(/[\s-]/g, "").toUpperCase(), license: line(b?.license, 120) };
  if (!d.name) fail(400, "Enter the branch name."); if (d.phone && d.phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "").length !== 10) fail(400, "Enter a 10-digit phone number.");
  if (d.npi && !npiOk(d.npi)) fail(400, "Check the NPI. It has 10 digits, and this one isn\u2019t valid."); if (d.ein && !/^\d{9}$/.test(d.ein)) fail(400, "The EIN has 9 digits."); if (d.dea && !deaOk(d.dea)) fail(400, "Check the DEA number. This one isn\u2019t valid.");
  if (d.ein) d.ein = d.ein.slice(0, 2) + "-" + d.ein.slice(2); return d;
}
const tin = b => { const t = String(b?.taxIdType || "EIN") === "EIN" ? String(b?.taxId || "").replace(/\D/g, "") : ""; return t.length === 9 ? t.slice(0, 2) + "-" + t.slice(2) : ""; };
async function numbers(clinic) { const [i, d, bp] = await Promise.all([store.get(IDS, clinic), store.get(DETAILS, clinic), rows("billingProfiles", clinic)]); return { legalName: d?.legalName || bp[0]?.legalName || "", npi: i?.npi || bp[0]?.npi || "", ein: i?.ein || tin(bp[0]), dea: d?.dea || "", license: i?.licenseNumber || "" }; }
async function saveNumbers(clinic, d, uid) {
  const [i, x] = await Promise.all([store.get(IDS, clinic), store.get(DETAILS, clinic)]), at = new Date().toISOString();
  await store.commit([{ coll: IDS, id: clinic, fields: { ...(i ? bare(i) : {}), clinic, npi: d.npi, ein: d.ein, licenseNumber: d.license, updatedAt: at, updatedBy: uid } }, { coll: DETAILS, id: clinic, fields: { ...(x ? bare(x) : {}), clinic, legalName: d.legalName, dea: d.dea, updatedAt: at, updatedBy: uid } }]);
}
function steps(c, n, staff) {
  return [["Name, address and phone", !!(c.name && c.address && c.phone)], ["NPI and EIN", !!(n.npi && n.ein)], ["State license", !!n.license], ["A provider on the schedule", list(c.scheduling?.providers).some(p => p.active)], ["Staff access", staff > 0], ["Online booking", c.scheduling?.online === true]].map(([label, done]) => ({ label, done }));
}

// ---- Copying setup ----
const noCase = v => String(v || "").trim().toLowerCase();
// Records to save on `target` so it matches `source`. Things are matched by name: a match is updated in place, so
// existing appointments and notes keep pointing at it; the rest is added; nothing is removed.
export async function copySetup(source, target, what) {
  const c = structuredClone(target), up = [], want = new Set(what), ids = {}, S = source.scheduling || {}; c.scheduling = c.scheduling || structuredClone(template.clinic.scheduling);
  const bring = async (coll, name, same = () => true) => {
    const have = await rows(coll, target.id);
    for (const x of await rows(coll, source.id)) {
      if (x.status === "Archived" || x.status === "Retired" || x.active === false) continue;
      const old = have.find(y => noCase(y[name]) === noCase(x[name]) && same(x, y)), id = old?.id || (/^[a-z]+-?/.exec(String(x.id))?.[0] || "").slice(0, 12) + hex(6); ids[x.id] = id;
      up.push({ coll, item: { ...x, id, clinic: target.id, ...(coll === "payers" ? {} : { copiedFrom: source.id }) } });
    }
  };
  if (want.has("forms")) await bring("formTemplates", "title"); if (want.has("templates")) await bring("templates", "name", (x, y) => x.kind === y.kind && x.type === y.type);
  const remap = v => { let s = JSON.stringify(v ?? null); for (const [a, b] of Object.entries(ids)) s = s.split(a).join(b); return JSON.parse(s); };
  if (want.has("forms")) { if (Array.isArray(source.signForms)) c.signForms = remap(source.signForms); else delete c.signForms; }
  if (want.has("templates")) { if (source.builtinTplOff) c.builtinTplOff = structuredClone(source.builtinTplOff); else delete c.builtinTplOff; }
  if (want.has("types")) { const have = list(c.scheduling.types), taken = new Set(have.map(t => t.id)); c.scheduling.types = [...have]; for (const t of list(S.types)) { const i = c.scheduling.types.findIndex(x => noCase(x.name) === noCase(t.name)), n = remap(t); if (i >= 0) c.scheduling.types[i] = { ...n, id: c.scheduling.types[i].id }; else { if (taken.has(n.id)) n.id = "t" + hex(5); taken.add(n.id); c.scheduling.types.push(n); } } }
  if (want.has("hours")) for (const k of Object.keys(S)) if (!["types", "providers", "blocks", "timezone", "online"].includes(k)) c.scheduling[k] = structuredClone(S[k]);
  // Texts are never switched on by a copy: the branch needs its own number first.
  if (want.has("reminders")) { c.sms = { ...(c.sms || {}), hoursBefore: source.sms?.hoursBefore || 24, formLinks: source.sms?.formLinks !== false, reminders: c.sms?.reminders === true }; if (source.telehealthPrep) c.telehealthPrep = structuredClone(source.telehealthPrep); }
  if (want.has("prices") && Array.isArray(source.medicationRates)) c.medicationRates = structuredClone(source.medicationRates);
  if (want.has("billing")) {
    await bring("payers", "name"); const [from] = await rows("billingProfiles", source.id), [to] = await rows("billingProfiles", target.id);
    if (from) up.push({ coll: "billingProfiles", item: { ...from, id: to?.id || "bp-" + target.id, clinic: target.id, providers: to?.providers || {} } });
  }
  return { clinic: c, upserts: up };
}
const picks = v => { const l = [...new Set(list(v))].filter(k => Object.hasOwn(COPY, k)); if (!l.length) fail(400, "Choose at least one thing to copy."); return l; };

// ---- Staff across branches ----
const personOf = s => s.linkedLogin?.recordId || s.id;
async function people(clinics) {
  const out = new Map();
  for (const c of clinics) for (const s of await rows("staff", c)) {
    if (!ROLES.includes(s.role)) continue; const k = personOf(s), p = out.get(k) || { id: k, name: s.name, email: s.email || "", at: {} };
    p.at[c] = { role: s.role, active: active(s), record: s.id }; if (s.id === k) { p.name = s.name; p.email = s.email || p.email; } out.set(k, p);
  }
  return [...out.values()].filter(p => Object.values(p.at).some(x => x.active)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
const patchRow = async (coll, id, change) => { const d = await store.get("records", coll + "__" + id); if (!d) return; const next = change(JSON.parse(d.data)); await store.commit([{ coll: "records", id: d._id, fields: { ...bare(d), data: JSON.stringify(next) } }]); };
// Someone who no longer works at the branch where their sign-in began: another of their branches takes over as home.
async function moveHome(home, next, email, now) {
  const f = { clinic: next.clinic, recordId: next.id, role: next.role }, writes = [];
  for (const u of await store.query("users", [["recordId", home.id]])) if (u.kind === "staff") writes.push({ coll: "users", id: u._id, fields: { ...bare(u), ...f, ...(u.defaultClinic === home.clinic ? { defaultClinic: next.clinic } : {}) } });
  for (const i of await store.query("invites", [["recordId", home.id]])) if (i.kind === "staff") writes.push({ coll: "invites", id: decodeURIComponent(i._id), fields: { ...bare(i), ...f } }, ...(decodeURIComponent(i._id) !== i._id ? [{ coll: "invites", id: i._id, delete: true }] : []));
  for (const r of await store.query("clinicAccess", [["email", email]])) writes.push({ coll: "clinicAccess", id: r._id, fields: { ...bare(r), sourceClinic: next.clinic, sourceRecord: next.id, ...(r.recordId === next.id ? { status: "Home" } : {}) } });
  writes.push({ coll: "clinicAccess", id: accessId(email, home.clinic), fields: { email, clinic: home.clinic, recordId: home.id, sourceClinic: next.clinic, sourceRecord: next.id, role: home.role, status: "Revoked", grantedBy: "branches", at: now, revokedAt: now } });
  await store.commit(writes);
  for (const d of await store.query("records", [["coll", "staff"]])) { const s = JSON.parse(d.data); if (s.id === next.id) await patchRow("staff", s.id, ({ linkedLogin, ...x }) => x); else if (s.id === home.id || s.linkedLogin?.recordId === home.id) await patchRow("staff", s.id, x => ({ ...x, linkedLogin: { clinic: next.clinic, recordId: next.id } })); }
}

const audit = (clinic, me, msg) => ({ coll: "audit", item: { id: "branch-" + crypto.randomUUID(), clinic, time: new Date().toISOString(), role: me.role || "Administrator", msg } });
const escape = l => l.replace(/[&<>]/g, x => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[x]));
const mail = (to, subject, text) => { if (mailConfigured && to) sendMail({ to, subject, text, html: text.split("\n").filter(Boolean).map(l => "<p>" + escape(l) + "</p>").join("") }).catch(e => console.error("branch mail", e.message)); };
const showReq = r => ({ id: r._id, kind: r.kind || "full", record: r.record || "", status: r.status, group: r.group || "", groupName: r.groupName || "", from: r.from, by: r.by, at: r.at, copyFrom: r.copyFrom || "", copy: JSON.parse(r.copy || "[]"), billing: r.billing, note: r.note || "", details: JSON.parse(r.details) });

export async function branchesApi(me, method, query, body, { save, reach = new Set() }) {
  const mine = await managed(me, reach), admin = me.kind === "admin", now = new Date().toISOString();
  const need = id => mine.get(id) || fail(403, "You don\u2019t manage that branch."), as = id => admin ? me : need(id).me;
  if (method === "GET") {
    const [groups, links, reqs, plans, waiting] = await Promise.all([store.query(GROUPS), store.query(LINKS), store.query(REQS), allPlans(), asks()]), of = Object.fromEntries(links.map(l => [l._id, l.group])), show = [];
    for (const { clinic: c } of mine.values()) {
      const [n, staff] = await Promise.all([numbers(c.id), rows("staff", c.id)]), count = staff.filter(s => active(s) && ROLES.includes(s.role)).length, p = planFor(plans, c.id, thisMonth()), next = plans.filter(x => x.clinic === c.id && x.starts > thisMonth()).at(-1);
      show.push({ id: c.id, name: c.name, specialty: c.specialty || "", address: c.address || "", phone: c.phone || "", fax: c.fax || "", timezone: c.scheduling?.timezone || ZONES[0], suspended: !active(c), group: of[c.id] || "", staff: count, ...n, steps: steps(c, n, count), billedBy: p?.mode === "site" ? "site" : "clinician", billingNext: next?.starts || "", billingAsked: waiting.some(a => a.clinic === c.id) });
    }
    const seen = new Set(show.map(c => c.group).filter(Boolean)), out = groups.filter(g => admin || seen.has(g._id)).map(clean).sort((a, b) => a.name.localeCompare(b.name));
    const managers = admin ? show.length ? (await store.query("records", [["coll", "staff"]])).map(d => JSON.parse(d.data)).filter(s => active(s) && s.role === "Subadministrator").map(s => ({ id: s.id, name: s.name, clinic: s.clinic, person: personOf(s) })) : [] : [];
    for (const g of out) { const has = show.filter(c => c.group === g.id); g.people = has.length > 1 ? await people(has.map(c => c.id)) : []; if (!has.some(c => c.id === g.primary)) g.primary = ""; }
    return { admin, current: me.clinic || "", groups: out, branches: show.sort((a, b) => a.name.localeCompare(b.name)), requests: reqs.filter(r => r.status === "pending" && (admin || r.uid === me.uid || mine.has(r.from))).map(showReq).sort((a, b) => a.at.localeCompare(b.at)), managers, copy: COPY };
  }
  const b = body || {};
  // A subadministrator asks with one click: an email to the administrator and support, and a note on the Clinics tile.
  if (b.action === "ask") {
    const { clinic: c, me: who } = need(b.clinic), id = "ask-" + c.id, old = await store.get(REQS, id), by = who.name || me.name || "A subadministrator";
    if (old?.status === "pending" && Date.now() - Date.parse(old.at) < 24 * 3600_000) return { asked: true, already: true, at: old.at };
    await store.commit([{ coll: REQS, id, fields: { status: "pending", kind: "ask", from: c.id, uid: me.uid, record: who.recordId || "", email: me.email || "", by, at: now, details: JSON.stringify({ name: c.name }) } }]);
    const subject = "New branch request from " + line(c.name, 120), when = new Date(now).toLocaleString("en-US", { timeZone: c.scheduling?.timezone || ZONES[0], dateStyle: "long", timeStyle: "short" }), text = by + " (" + (who.role || "Subadministrator") + ") at " + c.name + " asked for a new branch to be set up.\n\n" + ["Reply to: " + (me.email || "not on file"), "Clinic phone: " + (c.phone || "not on file"), "Sent " + when].join("\n") + "\n\nTo add it, sign in and open Settings, Clinic & team settings, Branches.";
    let emailed = 0; for (const to of [...new Set([process.env.OWNER_EMAIL || process.env.BILLING_NOTIFY_TO || "", process.env.SUPPORT_EMAIL || "support@edgeclinicalehr.com"].map(x => x.trim().toLowerCase()).filter(Boolean))]) try { await sendMail({ to, subject, text, html: text.split("\n").filter(Boolean).map(l => "<p>" + escape(l) + "</p>").join(""), replyTo: /^[^\s@<>]+@[^\s@<>]+$/.test(me.email || "") ? me.email : "" }); emailed++; } catch (e) { console.error("branch request mail", e.message); }
    return { asked: true, emailed };
  }
  if (b.action === "request") {
    if (!admin) fail(403, "Only the organization administrator can add a branch.");
    const src = need(b.from).clinic, d = cleanDetails(b.details), group = await groupOf(src.id), copyFrom = b.copyFrom ? need(b.copyFrom).clinic.id : "", copy = copyFrom ? picks(b.copy) : [];
    if ((await store.query(REQS, [["uid", me.uid]])).filter(r => r.status === "pending").length >= 10) fail(429, "Several requests are already waiting for approval.");
    let manager = ""; if (b.manager) { const s = await item("staff", b.manager); if (!active(s) || s.role !== "Subadministrator" || s.clinic !== src.id && (!group || await groupOf(s.clinic) !== group)) fail(400, "Choose a subadministrator from this group."); manager = s.id; }
    const id = "br-" + hex(8); await store.commit([{ coll: REQS, id, createOnly: true, fields: { status: "pending", from: src.id, group, groupName: group ? "" : line(b.groupName, 120) || src.name, uid: me.uid, record: manager, email: me.email || "", by: me.name || (admin ? "Organization administrator" : me.role), at: now, copyFrom, copy: JSON.stringify(copy), billing: ["standard", "site", "match"].includes(b.billing) && (b.billing !== "match" || copyFrom) ? b.billing : "standard", note: line(b.note, 300), details: JSON.stringify(d) } }]);
    const out = await approve(me, id, save), ask = await store.get(REQS, "ask-" + src.id); if (ask?.status === "pending") await store.commit([{ coll: REQS, id: ask._id, fields: { ...bare(ask), status: "approved", decidedAt: now, clinic: out.clinic } }]);
    return out;
  }
  if (b.action === "withdraw") { const r = okId(b.id) && await store.get(REQS, b.id); if (!r || r.status !== "pending" || !admin && r.uid !== me.uid) fail(404, "This request is no longer waiting."); await store.commit([{ coll: REQS, id: r._id, fields: { ...bare(r), status: admin && r.uid !== me.uid ? "declined" : "withdrawn", decidedAt: now, reason: line(b.reason, 300) } }]); if (admin && r.uid !== me.uid && r.kind !== "ask") mail(r.email, "Your branch request \u2014 EdgeClinical EHR", "Your request to add " + JSON.parse(r.details).name + " wasn\u2019t approved." + (line(b.reason, 300) ? "\n\nReason: " + line(b.reason, 300) : "")); return { closed: true }; }
  if (b.action === "approve") { if (!admin) fail(403, "Only the organization administrator can approve a branch."); return approve(me, b.id, save); }
  if (b.action === "group") {
    if (!admin) fail(403, "Only the organization administrator can change branch groups."); const name = line(b.name, 120); if (!name) fail(400, "Enter the group name.");
    const chosen = [...new Set(list(b.clinics))].filter(id => mine.has(id)); if (!chosen.length) fail(400, "Choose at least one clinic."); if (!chosen.includes(b.primary)) fail(400, "Choose the primary branch.");
    const id = b.id ? (await store.get(GROUPS, okId(b.id) ? b.id : "-"))?._id || fail(404, "Group not found.") : "g" + hex(6), links = await store.query(LINKS);
    if (links.some(l => chosen.includes(l._id) && l.group !== id)) fail(409, "One of these clinics is already in another group.");
    await store.commit([{ coll: GROUPS, id, fields: { name, primary: b.primary, updatedAt: now } }, ...chosen.map(c => ({ coll: LINKS, id: c, fields: { group: id, at: now } })), ...links.filter(l => l.group === id && !chosen.includes(l._id)).map(l => ({ coll: LINKS, id: l._id, delete: true }))]); return { saved: true, id };
  }
  if (b.action === "details") {
    const { clinic: c } = need(b.clinic), d = cleanDetails(b.details), next = { ...c, name: d.name, specialty: d.specialty, address: d.address, phone: d.phone, fax: d.fax, scheduling: { ...c.scheduling, timezone: d.timezone } };
    await save([{ coll: "clinics", item: next }, audit(c.id, me, "Branch details updated: " + d.name)], as(c.id)); await saveNumbers(c.id, d, me.uid); return { saved: true, clinic: await item("clinics", c.id) };
  }
  if (b.action === "copy") {
    const src = need(b.source).clinic, dst = need(b.clinic).clinic, what = picks(b.copy); if (src.id === dst.id) fail(400, "Choose a different branch to copy from.");
    if (!admin) { const g = await groupOf(src.id); if (!g || g !== await groupOf(dst.id)) fail(403, "Both branches must be in the same group."); }
    const r = await copySetup(src, dst, what); await save([{ coll: "clinics", item: r.clinic }, ...r.upserts, audit(dst.id, me, "Setup copied from " + src.name + ": " + what.map(k => COPY[k]).join(", "))], as(dst.id)); return { copied: true, clinic: dst.id };
  }
  if (b.action === "billing") { need(b.clinic); return askPlan(me, b.clinic, b.note); }
  if (b.action === "access") return setAccess();
  fail(400, "Unknown action.");

  async function setAccess() {
    const { clinic: c } = need(b.clinic), group = await groupOf(c.id), role = String(b.role || ""); if (!okId(b.person) || role && !ROLES.includes(role)) fail(400, "Choose a staff member and a role.");
    if (!group) fail(400, "This clinic isn\u2019t in a branch group."); const peers = []; for (const id of mine.keys()) if (await groupOf(id) === group) peers.push(id);
    const p = (await people(peers)).find(x => x.id === b.person); if (!p) fail(404, "Staff member not found at your branches.");
    if (me.kind === "staff" && (me.clinics || [{ recordId: me.recordId }]).some(m => Object.values(p.at).some(x => x.record === m.recordId))) fail(403, "Someone else needs to change your own access.");
    const here = p.at[c.id]; if (!admin && (role === "Subadministrator" || here?.active && here.role === "Subadministrator")) fail(403, "Only the organization administrator can add or remove a subadministrator.");
    const write = ups => save(ups, as(c.id)), rec = here && await item("staff", here.record);
    if (!role) {
      if (!here?.active) return { saved: true };
      if (rec.linkedLogin) await clinicAccessApi({ kind: "admin", uid: me.uid, email: me.email }, "POST", { action: "revoke", recordId: rec.id }, write);
      else {
        const email = await loginEmailFor(rec.id), others = email ? (await store.query("clinicAccess", [["email", email]])).filter(r => r.status === "Active") : []; let next = null;
        for (const o of others) { const s = await item("staff", o.recordId); if (active(s) && active(await item("clinics", o.clinic))) { next = s; break; } }
        await write([{ coll: "staff", item: { ...rec, access: { ...(rec.access || {}), status: "Suspended" } } }]); if (next) await moveHome(rec, next, email, now);
      }
    } else if (here?.active) { if (here.role !== role) await write([{ coll: "staff", item: { ...rec, role, ...(role === "Subadministrator" ? { access: { ...rec.access, consoleGranted: true } } : rec.isProvider ? { isProvider: false } : {}), ...(["Clinician", "Supervisor"].includes(role) ? {} : { erx: false }) } }]); }
    else if (rec && !rec.linkedLogin) await write([{ coll: "staff", item: { ...rec, role, access: { ...(rec.access || {}), status: "Active" } } }]);
    else await grant(p.id, c.id, role, write);
    if (["Clinician", "Supervisor"].includes(role)) { const fresh = await item("clinics", c.id), ps = list(fresh.scheduling?.providers); if (role === "Clinician" && !ps.some(x => x.name === p.name)) await write([{ coll: "clinics", item: { ...fresh, scheduling: { ...fresh.scheduling, providers: [...ps, { name: p.name, active: true, days: [1, 2, 3, 4, 5] }] } } }]); }
    await write([audit(c.id, me, "Branch access for " + p.name + ": " + (role || "no access"))]); return { saved: true };
  }
  // A new branch record never starts with paid add-ons or extra permissions copied from another branch.
  function grant(person, clinic, role, write) { return clinicAccessApi({ kind: "admin", uid: me.uid, email: me.email }, "POST", { action: "grant", staffId: person, clinic, role }, ups => write(ups.map(u => ({ ...u, item: { ...u.item, erx: false, isProvider: false, access: { status: "Active", grants: [], history: [], ...(role === "Subadministrator" ? { consoleGranted: true } : {}) } } })))); }
  async function approve(me, id, save) {
    const r = okId(id) && await store.get(REQS, id); if (!r || r.status !== "pending" || r.kind === "ask") fail(404, "This request is no longer waiting.");
    try { await store.commit([{ coll: "branchApprovals", id, createOnly: true, fields: { at: now, uid: me.uid } }]); } catch { fail(409, "This request is already being approved."); }
    try {
      const d = JSON.parse(r.details), cid = "c" + r._id.slice(3), from = await item("clinics", r.from); if (!from) fail(409, "The requesting clinic no longer exists.");
      let c = JSON.parse(JSON.stringify(template.clinic).replace(/CLINIC_ID/g, cid)), extra = []; c = { ...c, id: cid, name: d.name, specialty: d.specialty, address: d.address, phone: d.phone, fax: d.fax };
      const slug = n => d.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + "-" + hex(2) + n; c.booking = { slug: slug(""), enabled: true, createdAt: now }; c.login = { slug: slug("-staff"), enabled: true, createdAt: now };
      const src = r.copyFrom && await item("clinics", r.copyFrom), copy = JSON.parse(r.copy || "[]"); if (src) { const x = await copySetup(src, c, copy); c = x.clinic; extra = x.upserts; if (copy.includes("types")) { const names = new Set(list(src.scheduling?.types).map(t => noCase(t.name))); c.scheduling.types = c.scheduling.types.filter(t => names.has(noCase(t.name))); } }
      // Patients can't book until the branch has a provider and someone turns online booking on.
      c.scheduling = { ...c.scheduling, timezone: d.timezone, providers: [], blocks: [], online: false };
      await save([{ coll: "clinics", item: c }, ...extra, audit(cid, me, "Branch opened" + (src ? "; setup copied from " + src.name : ""))], me);
      // Copied billing details carry the numbers only when this branch has none of its own.
      if (src && copy.includes("billing")) { const n = await numbers(src.id); for (const k of ["legalName", "npi", "ein"]) d[k] ||= n[k]; }
      await saveNumbers(cid, d, me.uid); const [bp] = await rows("billingProfiles", cid); if (bp || d.legalName || d.npi || d.ein) await save([{ coll: "billingProfiles", item: { entity: "Organization", taxIdType: "EIN", ...(bp || { id: "bp-" + cid }), clinic: cid, legalName: d.legalName, npi: d.npi, taxId: d.ein.replace(/\D/g, "") || bp?.taxId || "" } }], me);
      let group = r.group || await groupOf(r.from); const writes = [];
      if (!group) { group = "g" + hex(6); writes.push({ coll: GROUPS, id: group, fields: { name: r.groupName || from.name, primary: from.id, updatedAt: now } }, { coll: LINKS, id: from.id, fields: { group, at: now } }); }
      writes.push({ coll: LINKS, id: cid, fields: { group, at: now } }, { coll: REQS, id, fields: { ...bare(r), status: "approved", decidedAt: now, clinic: cid } }); await store.commit(writes);
      let access = true; const staff = r.record && await item("staff", r.record); if (staff) try { await grant(personOf(staff), cid, "Subadministrator", ups => save(ups, me)); } catch (e) { access = false; console.error("branch manager access", e.message); }
      if (r.billing === "site") await askPlan({ ...me, name: r.by }, cid, r.note || "Bill this branch as one site.");
      const like = r.billing === "match" && src && planFor(await allPlans(), src.id, thisMonth()); if (like) await savePlan(me, { ...like, clinic: cid, starts: thisMonth(), note: "Same billing as " + src.name });
      if (r.uid !== me.uid) mail(r.email, "Your new branch is open \u2014 EdgeClinical EHR", d.name + " was approved." + (access ? "\n\nSign in, switch to it from the top of the page, then open Settings, Branches to finish its setup." : "\n\nYour administrator still needs to give you access to it."));
      return { approved: true, clinic: cid, group, access };
    } catch (e) { await store.commit([{ coll: "branchApprovals", id, delete: true }]); throw e; }
  }
}
