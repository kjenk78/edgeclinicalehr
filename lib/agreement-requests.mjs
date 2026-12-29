// Sending clinic agreements for signature by email or text. The administrator signs for EdgeClinical when sending; the
// person authorized for the clinic site signs from a private link, and that second signature completes the agreement.
import crypto from "node:crypto";
import { store } from "./store.mjs";
import { agreementTools as T, currentAttempt } from "./clinic-agreements.mjs";
import { sendMail } from "./mailer.mjs";
import { sendSms, e164 } from "./sms.mjs";
import { textingClinic } from "./mfa.mjs";
const REQS = "agreementRequests", DAY = 864e5, OPEN_DAYS = 14, COPY_DAYS = 30, TRIES = 5, TYPES = Object.keys(T.templates);
const SITE = () => (process.env.SITE_URL || "https://edgeclinicalehr.com").replace(/\/+$/, "");
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const sha = v => crypto.createHash("sha256").update(v).digest("hex"), iso = (t = Date.now()) => new Date(t).toISOString(), bare = ({ _id, ...f }) => f, norm = e => String(e || "").trim().toLowerCase();
const okId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v), emailOk = e => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e) && e.length <= 254, items = r => JSON.parse(r.items);
const mask = r => r.via === "text" ? "mobile ending in " + r.to.slice(-4) : r.to.replace(/^(.).*(@.*)$/, "$1\u2022\u2022\u2022$2");
const clinicOf = async id => { const r = okId(id) && await store.get("records", "clinics__" + id); return r && r.coll === "clinics" ? { ...JSON.parse(r.data), id } : null; };
const admin = me => { if (me.kind !== "admin" || !me.uid || !me.email) fail(403, "Only the organization administrator can send agreements."); };
const state = r => r.status === "open" && r.expiresAt < iso() ? "expired" : r.status;
const stale = async it => { const c = await clinicOf(it.clinic); return !c || c.access?.status === "Suspended" || T.pricingOrNameChanged(it.snapshot, await T.makeSnapshot(it.type, c, it.attempt)); };

async function overview() {
  const rows = (await store.query("records", [["coll", "clinics"]])).map(r => JSON.parse(r.data)).sort((a, b) => String(a.name).localeCompare(String(b.name))), staff = (await store.query("records", [["coll", "staff"]])).map(r => JSON.parse(r.data));
  const approved = Object.fromEntries(await Promise.all(TYPES.map(async t => [t, !!await store.get("clinicAgreementApprovals", T.approvalKey(t))]))), all = (await store.query(REQS)).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  const clinics = await Promise.all(rows.map(async c => {
    const out = { id: c.id, name: c.name || "", suspended: c.access?.status === "Suspended", contacts: staff.filter(s => s.clinic === c.id && s.role === "Subadministrator" && s.access?.status !== "Suspended").map(s => ({ name: s.name || "", email: s.email || "" })), agreements: [] }, signed = await T.executed(c.id);
    for (const type of TYPES) {
      const cur = await currentAttempt(type, c.id), done = signed.find(d => d.type === type), wait = all.find(r => state(r) === "open" && items(r).some(i => i.clinic === c.id && i.type === type && !i.signedAt)), snap = await T.makeSnapshot(type, c, cur.attempt);
      if (!out.site) out.site = { kind: snap.site.kind, legalName: snap.site.legalName, address: snap.site.address }; if (type === "msa") out.billing = [snap.fields.billing_base_rate, snap.fields.billing_mode].join(" \u00b7 ");
      out.agreements.push({ type, title: T.templates[type].title, status: done ? "Fully signed" : cur.client ? "Clinic signed in the EHR; countersign it" : wait ? "Sent, waiting for signature" : "Not sent", signedAt: done?.signedAt || "", hash: T.digest(snap), canSend: approved[type] && !out.suspended && !cur.client && !wait });
    }
    return out;
  }));
  const names = new Map(rows.map(c => [c.id, c.name]));
  const requests = await Promise.all(all.slice(0, 40).map(async r => ({ id: r._id, name: r.name, to: mask(r), via: r.via, status: state(r), sentAt: r.sentAt, openedAt: r.openedAt || "", expiresAt: r.expiresAt, needsNew: state(r) === "open" && (await Promise.all(items(r).filter(i => !i.signedAt).map(stale))).some(Boolean), items: items(r).map(i => ({ clinic: names.get(i.clinic) || i.snapshot.site.name, title: T.templates[i.type].title, signedAt: i.signedAt || "" })) })));
  return { clinics, approved, requests, textReady: textingClinic("") !== null };
}
const message = (r, url) => { const names = [...new Set(items(r).map(i => i.snapshot.site.name))], what = names.length > 2 ? names.length + " clinic sites" : names.join(" and "); return { what, text: "Hello " + r.name + ",\n\nEdgeClinical EHR has sent agreements for you to review and sign for " + what + ".\n\nOpen the private link: " + url + "\n\nYou'll be asked for this email address to confirm it's you. The link works for " + OPEN_DAYS + " days. Please don't forward it. If you aren't authorized to sign for the clinic, reply to the person who sent it.\n\nEdgeClinical EHR" }; };
async function deliver(r, token) {
  const url = SITE() + "/agreement/" + token, m = message(r, url), esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  if (r.via === "text") { const line = textingClinic(""); if (line === null) fail(409, "Text messaging isn't connected. Send it by email."); try { await sendSms(r.to, "EdgeClinical EHR: your clinic agreements are ready to review and sign: " + url + " Reply STOP to opt out, HELP for help.", { clinic: line }); } catch (e) { fail(502, "The text wasn't sent: " + e.message); } }
  else try { await sendMail({ to: r.to, replyTo: r.sentByEmail, fromName: "EdgeClinical EHR", subject: "Please review and sign: agreements for " + m.what, text: m.text, html: m.text.split("\n\n").map(p => "<p>" + (p.includes(url) ? '<a href="' + url + '" style="display:inline-block;background:#05476f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Review and sign</a>' : esc(p)) + "</p>").join("") }); } catch (e) { console.error("agreement email", e?.message); fail(502, "The email wasn't sent. Check the address and try again."); }
}
const log = (r, msg) => [...new Set(items(r).map(i => i.clinic))].map(clinic => { const id = "agreement-" + crypto.randomUUID().slice(0, 16), at = iso(); return { coll: "records", id: "audit__" + id, fields: { coll: "audit", rid: id, clinic, patient: "", data: JSON.stringify({ id, clinic, time: at, role: "Administrator", msg }), updatedAt: at, updatedBy: r.sentBy } }; });

async function send(me, b) {
  const picks = Array.isArray(b.items) ? b.items : [], seen = new Set(); if (!picks.length || picks.length > 40) fail(400, "Choose at least one agreement.");
  const name = T.tidy(b.name, 100); if (name.length < 3) fail(400, "Enter the full name of the person who will sign.");
  const via = b.via === "text" ? "text" : "email", to = via === "text" ? e164(b.to) : norm(b.to); if (via === "text" ? !to : !emailOk(to)) fail(400, via === "text" ? "Enter a valid mobile number." : "Enter a valid email address."); if (via === "text" && b.textConsent !== true) fail(400, "Confirm that this person agreed to get texts at this number.");
  if (via === "email" && (await store.query("users", [["kind", "admin"]])).some(u => norm(u.email) === to)) fail(400, "This is an EdgeClinical administrator's email. The clinic's own representative must sign for the clinic.");
  const repName = T.tidy(b.repName, 100), repTitle = T.tidy(b.repTitle, 100); if (!repName || !repTitle) fail(400, "Enter your name and title to sign for EdgeClinical EHR."); if (b.attested !== true) fail(400, "Confirm that you reviewed the agreements and are signing for EdgeClinical EHR.");
  const now = iso(), list = []; const waiting = (await store.query(REQS, [["status", "open"]])).filter(r => state(r) === "open").flatMap(items).filter(i => !i.signedAt);
  for (const p of picks) {
    if (!TYPES.includes(p?.type) || seen.has(p.clinic + p.type)) fail(400, "Choose each agreement once."); seen.add(p.clinic + p.type); const c = await clinicOf(p.clinic); if (!c) fail(404, "Clinic not found."); if (c.access?.status === "Suspended") fail(409, c.name + " is suspended, so its agreements can't be sent.");
    if (!await store.get("clinicAgreementApprovals", T.approvalKey(p.type))) fail(409, "Approve the " + T.templates[p.type].title + " wording first."); const cur = await currentAttempt(p.type, c.id);
    if (cur.rep) fail(409, "The " + T.templates[p.type].title + " for " + c.name + " is already signed."); if (cur.client) fail(409, c.name + " already signed this in the EHR. Countersign it instead."); if (waiting.some(i => i.clinic === c.id && i.type === p.type)) fail(409, "This was already sent for " + c.name + ". Cancel that one or send it again.");
    const snapshot = await T.makeSnapshot(p.type, c, cur.attempt); if (T.digest(snapshot) !== p.hash) fail(409, "Clinic details or billing changed. Reload and review the agreements again."); await T.pdfFor(snapshot);
    list.push({ clinic: c.id, type: p.type, attempt: cur.attempt, hash: p.hash, snapshot });
  }
  const token = crypto.randomBytes(32).toString("base64url"), id = sha(token), rep = { party: "rep", name: repName, title: repTitle, uid: me.uid, email: me.email, kind: me.kind, role: me.role || "Administrator", clinic: "", signedAt: now };
  const fields = { status: "open", name, via, to, items: JSON.stringify(list), rep: JSON.stringify(rep), sentBy: me.uid, sentByEmail: me.email, sentAt: now, expiresAt: iso(Date.now() + OPEN_DAYS * DAY), attempts: "0" };
  // Saved first, so a link that arrives always works; withdrawn again if it could not be sent.
  await store.commit([{ coll: REQS, id, createOnly: true, fields }]); try { await deliver(fields, token); } catch (e) { await store.commit([{ coll: REQS, id, fields: { ...fields, status: "not sent" } }]); throw e; }
  await store.commit(log(fields, "Agreements sent for signature to " + name + " by " + via)); return overview();
}
async function change(me, b, resend) {
  const v = okId(b?.id) && await store.getVersioned(REQS, b.id); if (!v) fail(404, "Request not found."); const r = v.row; if (!["open", "locked"].includes(r.status)) fail(409, "This request is no longer open.");
  if (!resend) { await store.commit([{ coll: REQS, id: b.id, ifVersion: v.version, fields: { ...bare(r), status: "cancelled", closedAt: iso() } }, ...log(r, "Agreement signing link cancelled for " + r.name)]); return overview(); }
  const left = items(r).filter(i => !i.signedAt); for (const i of left) if (await stale(i)) fail(409, "Clinic details or billing changed since this was sent. Cancel it and send a new one."); if (!left.length) fail(409, "Everything in this request is signed.");
  const token = crypto.randomBytes(32).toString("base64url"), id = sha(token), fresh = { ...bare(r), items: JSON.stringify(left), status: "open", sentAt: iso(), expiresAt: iso(Date.now() + OPEN_DAYS * DAY), attempts: "0", openedAt: "" };
  await store.commit([{ coll: REQS, id, createOnly: true, fields: fresh }]); try { await deliver(fresh, token); } catch (e) { await store.commit([{ coll: REQS, id, fields: { ...fresh, status: "not sent" } }]); throw e; }
  await store.commit([{ coll: REQS, id: b.id, ifVersion: v.version, fields: { ...bare(r), status: "replaced", closedAt: iso() } }, ...log(r, "Agreement signing link sent again to " + r.name)]); return overview();
}
export async function agreementRequestsApi(me, method, action, params, body) {
  admin(me); if (method === "GET" && action === "overview") return overview();
  if (method === "POST" && action === "send") return send(me, body || {}); if (method === "POST" && action === "cancel") return change(me, body, false); if (method === "POST" && action === "resend") return change(me, body, true);
  fail(404, "Not found.");
}

// ---- The signer's private link: no EHR account ----
async function opened(b) {
  const token = b?.token; if (typeof token !== "string" || !/^[\w-]{40,64}$/.test(token)) fail(404, "This link isn't valid."); const id = sha(token), v = await store.getVersioned(REQS, id); const r = v?.row;
  if (!r || ["cancelled", "replaced", "not sent"].includes(r.status)) fail(404, "This link is no longer active. Ask EdgeClinical EHR for a new one."); if (r.status === "locked") fail(423, "This link is locked after too many tries. Ask EdgeClinical EHR for a new one."); if (r.expiresAt < iso()) fail(410, "This link has expired. Ask EdgeClinical EHR for a new one.");
  const given = r.via === "text" ? e164(b.contact) : norm(b.contact);
  if (given !== r.to) { const n = Number(r.attempts || 0) + 1; await store.commit([{ coll: REQS, id, ifVersion: v.version, fields: { ...bare(r), attempts: String(n), ...(n >= TRIES ? { status: "locked" } : {}) } }]).catch(() => fail(409, "Please try again.")); fail(n >= TRIES ? 423 : 403, n >= TRIES ? "This link is now locked. Ask EdgeClinical EHR for a new one." : "That isn't the " + (r.via === "text" ? "mobile number" : "email address") + " this link was sent to. " + (TRIES - n) + (TRIES - n === 1 ? " try" : " tries") + " left."); }
  return { id, v, r };
}
const view = r => ({ name: r.name, status: r.status, expiresAt: r.expiresAt, items: items(r).map((i, n) => ({ n, title: T.templates[i.type].title, clinic: i.snapshot.site.name, kind: i.snapshot.site.kind, address: i.snapshot.site.address, party: i.snapshot.site.legalName, billing: i.type === "msa" ? [i.snapshot.fields.billing_base_rate, i.snapshot.fields.billing_mode] : null, hash: i.hash, signedAt: i.signedAt || "", attestation: T.confirmations[i.type], entityConfirmation: T.entityConfirmation[i.type] })) });
export async function agreementLinkApi(action, b, meta) {
  const { id, v, r } = await opened(b), rep = JSON.parse(r.rep);
  if (action === "open") { if (!r.openedAt) await store.commit([{ coll: REQS, id, ifVersion: v.version, fields: { ...bare(r), openedAt: iso() } }]).catch(() => {}); return view(r); }
  const list = items(r), it = list[Number.isInteger(b.n) ? b.n : -1]; if (!it) fail(404, "Agreement not found."); const key = T.key(it.type, it.clinic, it.attempt);
  if (action === "document") { if (it.signedAt) { const d = await store.get("clinicAgreementExecutions", key); if (d?.state !== "executed") fail(404, "Signed copy not found."); return { data: d.pdf, signed: true }; } return { data: T.result(await T.pdfFor(it.snapshot, null, rep)).data, signed: false }; }
  if (action !== "sign") fail(404, "Not found."); if (r.status !== "open" || it.signedAt) fail(409, "This agreement is already signed.");
  if (b.hash !== it.hash || T.digest(it.snapshot) !== it.hash) fail(409, "This agreement changed. Reload the page."); if (b.attested !== true || b.nameConfirmed !== true) fail(400, "Check both boxes to sign.");
  const name = T.tidy(b.signerName, 100), title = T.tidy(b.signerTitle, 100); if (name.length < 3 || !title) fail(400, "Enter your full name and title."); if (await stale(it)) fail(409, "The clinic's details or billing changed after this was sent, so it can't be signed. EdgeClinical EHR will need to send a new one.");
  const at = iso(), client = { party: "client", name, title, uid: "link-" + id.slice(0, 24), email: r.to, kind: "link", via: r.via, role: "Authorized signer", clinic: it.clinic, signedAt: at, ip: String(meta?.ip || "").slice(0, 60), userAgent: String(meta?.userAgent || "").slice(0, 200), attestation: T.confirmations[it.type], entityConfirmation: T.entityConfirmation[it.type] };
  const us = { ...rep, attestation: T.confirmations[it.type], entityConfirmation: "I confirm I am authorized to execute this agreement for EdgeClinical EHR. Signed when it was sent, to take effect when the clinic signs this exact agreement." };
  const first = T.result(await T.pdfFor(it.snapshot, client)), full = T.result(await T.pdfFor(it.snapshot, client, us)), base = { clinic: it.clinic, type: it.type, version: T.VERSION, documentHash: it.hash };
  list[b.n] = { ...it, signedAt: at }; const done = list.every(i => i.signedAt), next = { ...bare(r), items: JSON.stringify(list), ...(done ? { status: "completed", closedAt: at, expiresAt: iso(Date.now() + COPY_DAYS * DAY) } : {}) };
  try { await store.commit([{ coll: "clinicAgreementSignatures", id: key, createOnly: true, fields: { ...base, snapshot: JSON.stringify(it.snapshot), signature: JSON.stringify(client), signedAt: at, pdf: first.data, pdfHash: first.pdfHash } }, { coll: "clinicAgreementExecutions", id: key, createOnly: true, fields: { ...base, state: "executed", signature: JSON.stringify(us), signedAt: at, pdf: full.data, pdfHash: full.pdfHash } }, { coll: REQS, id, ifVersion: v.version, fields: next }, ...log({ ...r, items: JSON.stringify([it]) }, T.templates[it.type].title + " fully signed. Clinic signer: " + name + ", " + title)]); }
  catch (e) { if (await store.get("clinicAgreementExecutions", key)) fail(409, "This agreement is already signed. Reload the page."); throw e; }
  if (done) { const m = message(r, ""), note = (to, text) => sendMail({ to, fromName: "EdgeClinical EHR", subject: "Fully signed: agreements for " + m.what, text, html: "<p>" + text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n\n/g, "</p><p>") + "</p>" }).catch(e => console.error("agreement notice", e?.message)); note(r.sentByEmail, name + " signed the agreements for " + m.what + ". They're fully signed and saved under Clinic agreements."); if (r.via === "email") note(r.to, "Thank you. The agreements for " + m.what + " are fully signed.\n\nThe same private link lets you download copies for " + COPY_DAYS + " days. Clinic subadministrators can also find them in Clinic & team settings, under Clinic agreements."); }
  return view(next);
}
