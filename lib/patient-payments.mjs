// Patient payments: bills sent by text or email, amounts due before a visit, and card payments that go to each
// clinic's own Stripe account. Every option is off until a clinic turns it on, and nothing is sent or required
// until that clinic's Stripe account is ready. Amounts always come from the clinic's set prices, the patient's
// copay and posted balances, worked out on the server each time.
import crypto from "node:crypto";
import { e164 } from "./sms.mjs";
import { HttpError, readRecord, normEmail, emailOk, canText, textPatient, publicLimit, niceDate, clinicTz, patientTz, SITE } from "./api.mjs";
import { store } from "./store.mjs";
import { sendMail, mailConfigured as mailSet } from "./mailer.mjs";
import { smsConfigured } from "./sms.mjs";
import { demo, stripeAvailable, seal, unseal, keyKind, stripeCall, verifyWebhook, signWebhook } from "./stripe.mjs";

const fail = (s, m) => { throw new HttpError(s, m); }, iso = (ms = Date.now()) => new Date(ms).toISOString(), DAY = 864e5;
const okId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v), hash = t => crypto.createHash("sha256").update(String(t)).digest("hex");
const bare = ({ _id, ...f }) => f, cents = v => Number.isSafeInteger(v) && v > 0 ? v : 0;
export const usd = c => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const escH = x => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// The memory test store keeps mail in a list instead of sending it.
const mailConfigured = mailSet || process.env.EDGE_STORE === "memory" && !process.env.K_SERVICE;
const GATES = ["off", "remind", "require"], LINK_DAYS = 30, TRIES = 5, LINKED = ["Cash pay visit", "Copay", "Other patient charge", "Deductible", "Coinsurance"];
const DONE = ["Cancelled", "No show", "Completed"];
export const DEFAULTS = { enabled: false, sources: { visit: true, copay: true, pastDue: false, balance: false }, pastDueDays: 30, telehealth: "off", checkin: "off", remindText: false, remindEmail: false, note: "", updatedAt: "", updatedBy: "" };

export async function paySettings(clinic) { const d = await store.get("paySettings", clinic); let s = {}; try { s = JSON.parse(d?.data || "{}"); } catch {} return { ...DEFAULTS, ...s, sources: { ...DEFAULTS.sources, ...s.sources }, conn: await connection(clinic) }; }
const settingsWrite = (clinic, { conn, ...s }) => ({ coll: "paySettings", id: clinic, fields: { data: JSON.stringify(s) } });
// The clinic's own Stripe connection. payKeys holds its encrypted key; payHooks holds the encrypted signing secret for
// the address Stripe sends payment news to, and stays after a key is removed so late payments and refunds still arrive.
async function connection(clinic) {
  if (demo()) return { ready: true, live: true, demo: true, hook: "demo", last4: "" };
  const k = await store.get("payKeys", clinic); if (!k?.key || !stripeAvailable()) return { ready: false, live: false, hook: k?.hook || "", last4: "" };
  return { ready: true, live: k.live === "true", hook: k.hook, last4: k.last4, sealed: k.key };
}
const keyOf = (clinic, conn) => unseal(conn.sealed, "stripe-key|" + clinic);
const canCharge = s => s.conn.ready;
const active = s => s.enabled && canCharge(s);
// With a test key staff can send themselves a bill to try, but patients are never reminded or held for a page that can't take money.
const enforced = s => active(s) && s.conn.live;
const audit = (clinic, who, msg, role = "") => { const a = { id: "pay-" + crypto.randomUUID(), clinic, role: role || who?.role || "Administrator", time: iso(), msg }; return row("audit", a, who?.uid || "payments"); };
function row(coll, x, by, extra = {}) { return { coll: "records", id: coll + "__" + x.id, fields: { coll, rid: x.id, clinic: x.clinic, patient: x.patient || "", data: JSON.stringify(x), updatedAt: iso(), updatedBy: by }, ...extra }; }

// ---- What a patient owes ----
const rows = async (coll, clinic, patient) => (await store.query("records", [["coll", coll], ["clinic", clinic], ["patient", patient]])).map(r => JSON.parse(r.data));
async function ledger(clinic, patient) {
  const [charges, pays, credits] = await Promise.all(["patientCharges", "patientPayments", "patientCredits"].map(c => rows(c, clinic, patient)));
  const sum = (l, id) => l.filter(x => x.charge === id).reduce((a, x) => a + Number(x.amount || 0), 0);
  return charges.filter(c => !c.void).map(c => ({ ...c, balance: c.amount - sum(pays, c.id) - sum(credits, c.id) })).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.createdAt).localeCompare(String(b.createdAt)));
}
const localDay = (tz, ms = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
// Lines: "visit" (this appointment), "pastDue" and "balance". The first two are due before the visit; balance is offered but never required.
export async function amountsDue({ settings: s, clinic, patient, appointment = null, now = Date.now() }) {
  const all = await ledger(clinic.id, patient.id), lines = [], src = s.sources, used = new Set();
  if (appointment && (src.visit || src.copay)) {
    const own = all.filter(c => c.appointment === appointment.id && LINKED.includes(c.kind)); own.forEach(c => used.add(c.id));
    if (own.length) { const open = own.filter(c => c.balance > 0), amount = open.reduce((a, c) => a + c.balance, 0); if (amount) lines.push({ key: "visit", label: "Balance for this visit", amount, charges: open.map(c => c.id), required: true }); }
    else {
      const types = clinic.scheduling?.types || [], t = types.find(x => x.id === appointment.typeId) || types.find(x => x.name === appointment.type), self = patient.ins === "Self pay", copay = cents(patient.registration?.primary?.copay);
      const [amount, kind, label] = self ? [src.visit ? cents(t?.cashFee) : 0, "Cash pay visit", "Visit fee"] : src.copay && patient.registration?.primary?.copay != null ? [copay, "Copay", "Copay"] : [src.visit ? cents(t?.insuredFee) : 0, "Copay", "Visit fee"];
      if (amount) lines.push({ key: "visit", label, amount, kind, charges: [], required: true, template: t?.id || "", fee: (self ? t?.cashFee : t?.insuredFee) ?? null });
    }
  }
  const cut = localDay(clinicTz(clinic), now - s.pastDueDays * DAY), rest = all.filter(c => !used.has(c.id) && c.balance > 0), old = src.pastDue ? rest.filter(c => c.date < cut && c.kind !== "Membership dues") : [];
  const add = (key, label, l, required) => { const amount = l.reduce((a, c) => a + c.balance, 0); if (amount) lines.push({ key, label, amount, charges: l.map(c => c.id), required }); };
  add("pastDue", "Past due balance", old, true);
  if (src.balance) add("balance", old.length ? "Other account balance" : "Account balance", rest.filter(c => !old.includes(c)), false);
  return { lines, required: lines.filter(l => l.required).reduce((a, l) => a + l.amount, 0), total: lines.reduce((a, l) => a + l.amount, 0) };
}

async function context(appointmentId, me = null) {
  if (!okId(appointmentId)) fail(400, "Choose an appointment.");
  const a = await readRecord("appointments", appointmentId); if (!a || me?.kind === "staff" && a.clinic !== me.clinic) fail(404, "Appointment not found.");
  const [p, c] = await Promise.all([readRecord("patients", a.item.patient || "-"), readRecord("clinics", a.clinic)]);
  if (!p || p.clinic !== a.clinic || !c || c.item.access?.status === "Suspended") fail(404, "Appointment not found.");
  return { appointment: a.item, pat: p, patient: p.item, clinic: { ...c.item, id: a.clinic } };
}
// What must be paid before this visit. A problem working it out never keeps a patient from care.
export async function visitGate(ctx, now = Date.now()) {
  const none = { mode: "off", amount: 0, lines: [] };
  try {
    const s = await paySettings(ctx.clinic.id), a = ctx.appointment, mode = a.mode === "Telehealth" ? s.telehealth : s.checkin;
    if (!enforced(s) || mode === "off" || DONE.includes(a.status)) return none;
    const o = await store.get("payOverrides", a.id); if (o?.active === "true") return { ...none, override: { by: o.by, reason: o.reason, at: o.at } };
    const d = await amountsDue({ settings: s, clinic: ctx.clinic, patient: ctx.patient, appointment: a, now });
    return d.required ? { mode, amount: d.required, lines: d.lines } : none;
  } catch (e) { console.error("payment check", e?.name || "Error"); return none; }
}
// Patient side of a video visit: the opened link, and the last check before joining.
export async function visitPayment(appointmentId) {
  try { const ctx = await context(appointmentId), g = await visitGate(ctx); if (g.mode === "off") return null; const l = await issueLink(ctx, "visit page"); return { required: g.mode === "require", amount: usd(g.amount), url: l.path }; }
  catch (e) { console.error("payment check", e?.name || "Error"); return null; }
}
export async function assertVisitPaid(appointmentId) {
  const p = await visitPayment(appointmentId); if (!p?.required) return;
  throw Object.assign(new HttpError(402, p.amount + " is due before this video visit. Pay it, or call the clinic."), { pay: p.url });
}

// ---- Bills and links ----
// One open bill for each appointment. Its amount is worked out again whenever it is opened.
async function openRequest(ctx, by, now = Date.now()) {
  const a = ctx.appointment, id = a ? "a-" + a.id : "p-" + ctx.patient.id, old = await store.get("payRequests", id), day = localDay(clinicTz(ctx.clinic), now).replaceAll("-", "");
  if (old) return { id, ...bare(old) };
  const f = { clinic: ctx.clinic.id, patient: ctx.patient.id, appointment: a?.id || "", number: "BILL-" + day + "-" + hash(id).slice(0, 5).toUpperCase(), createdAt: iso(now), createdBy: by, sentAt: "", sentVia: "", paidAt: "", paid: "0", attention: "" };
  try { await store.commit([{ coll: "payRequests", id, fields: f, createOnly: true }]); return { id, ...f }; } catch (e) { const x = await store.get("payRequests", id); if (!x) throw e; return { id, ...bare(x) }; }
}
async function issueLink(ctx, by) {
  const r = await openRequest(ctx, by), token = crypto.randomBytes(24).toString("base64url");
  await store.commit([{ coll: "payLinks", id: hash(token), fields: { request: r.id, clinic: r.clinic, patient: r.patient, createdAt: iso(), createdBy: by, expiresAt: iso(Date.now() + LINK_DAYS * DAY), attempts: "0" } }]);
  return { request: r, path: "/pay#" + token, url: SITE + "/pay#" + token };
}
// One sentence for a reminder, or nothing. kind is "text" or "email".
export async function reminderLine(appointmentId, kind) {
  try {
    const ctx = await context(appointmentId), s = await paySettings(ctx.clinic.id);
    if (!enforced(s) || !(kind === "text" ? s.remindText : s.remindEmail) || (await store.get("payOverrides", appointmentId))?.active === "true") return null;
    const d = await amountsDue({ settings: s, clinic: ctx.clinic, patient: ctx.patient, appointment: ctx.appointment }); if (!d.required) return null;
    const l = await issueLink(ctx, "reminder"); return { amount: usd(d.required), url: l.url, text: "Amount due before your visit: " + usd(d.required) + ". Pay securely: " + l.url };
  } catch (e) { console.error("payment reminder", e?.name || "Error"); return null; }
}
const emailHtml = (paras, url, button) => '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1d2b28">' + paras.map(p => "<p>" + p + "</p>").join("") + '<p><a href="' + escH(url) + '" style="display:inline-block;background:#0f5f8c;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">' + button + '</a></p><p style="color:#555">You\u2019ll confirm your date of birth first. Card details are entered on Stripe\u2019s secure page. Please don\u2019t share this link.</p></div>';
async function emailBill(ctx, { url, amount, when, note, number, reminder }) {
  const to = normEmail(ctx.patient.email), cname = ctx.clinic.messageName || ctx.clinic.name || "Your clinic", first = reminder ? "Reminder: your appointment with " + cname + " is " + when + "." : "You have a bill from " + cname + (when ? " for your visit on " + when : "") + ".";
  await sendMail({ to, fromName: cname, subject: (reminder ? "Appointment reminder and amount due" : "Your bill") + " \u2014 " + cname, text: [first, "Amount due" + (reminder ? " before your visit" : "") + ": " + amount + (number ? " (" + number + ")" : "") + ".", note, "View and pay securely (you'll confirm your date of birth first):\n" + url, "Card details are entered on Stripe's secure page. Please don't share this link." + (ctx.clinic.phone ? " Questions? Call " + ctx.clinic.phone + "." : "")].filter(Boolean).join("\n\n"),
    html: emailHtml([escH(first), "Amount due" + (reminder ? " before your visit" : "") + ": <strong>" + escH(amount) + "</strong>" + (number ? " (" + escH(number) + ")" : ""), ...(note ? [escH(note)] : []), ...(ctx.clinic.phone ? ["Questions? Call " + escH(ctx.clinic.phone) + "."] : [])], url, "View and pay") });
}
// In-person visits have no email reminder of their own, so clinics that turn on email amounts send this one, once per
// appointment, in the same window as reminder texts. Video visits carry the amount in their join email instead.
export async function runPayReminders(now = Date.now()) {
  if (!mailConfigured) return { skipped: true }; let sent = 0;
  for (const d of await store.query("paySettings")) {
    const s = await paySettings(d._id); if (!enforced(s) || !s.remindEmail) continue;
    const c = await readRecord("clinics", d._id); if (!c || c.item.access?.status === "Suspended") continue;
    const tz = clinicTz(c.item), hours = Number(c.item.sms?.hoursBefore) || 24, from = localDay(tz, now), to = localDay(tz, now + hours * 3600e3);
    for (const r of await store.query("records", [["coll", "appointments"], ["clinic", d._id]])) {
      const a = JSON.parse(r.data); if (!a.patient || a.mode === "Telehealth" || !["Scheduled", "Requested"].includes(a.status) || a.date < from || a.date > to) continue;
      try {
        const ctx = await context(a.id); if (!emailOk(normEmail(ctx.patient.email))) continue;
        const g = await amountsDue({ settings: s, clinic: ctx.clinic, patient: ctx.patient, appointment: a, now }); if (!g.required || (await store.get("payOverrides", a.id))?.active === "true") continue;
        try { await store.commit([{ coll: "payReminded", id: a.id, fields: { clinic: d._id, at: iso(now) }, createOnly: true }]); } catch { continue; }
        const l = await issueLink(ctx, "email reminder"); await emailBill(ctx, { url: l.url, amount: usd(g.required), when: niceDate(a.date, a.time, tz, patientTz(ctx.patient, ctx.clinic)), note: s.note, reminder: true }); sent++;
      } catch (e) { console.error("payment email reminder", e?.name || "Error"); }
    }
  }
  return { sent };
}

// ---- Patient page ----
async function fromLink(body, ip) {
  publicLimit("pay:" + (ip || "unknown")); const bad = "This payment link has expired or isn\u2019t valid. Contact your clinic for a new one.", t = body?.link;
  if (typeof t !== "string" || !/^[A-Za-z0-9_-]{24,100}$/.test(t)) fail(404, bad);
  const id = hash(t), link = await store.get("payLinks", id); if (!link || link.expiresAt < iso()) fail(404, bad);
  if (Number(link.attempts) >= TRIES) fail(423, "This link is locked after too many attempts. Contact your clinic for a new one.");
  const r = await store.get("payRequests", link.request), [p, c, a] = await Promise.all([readRecord("patients", link.patient), readRecord("clinics", link.clinic), r?.appointment ? readRecord("appointments", r.appointment) : null]);
  if (!r || !p || p.clinic !== link.clinic || !c || c.item.access?.status === "Suspended") fail(404, bad);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body?.dob || "") || body.dob !== p.item.dob) {
    const n = Number(link.attempts) + 1, left = TRIES - n; await store.commit([{ coll: "payLinks", id, fields: { ...bare(link), attempts: String(n) } }]);
    fail(403, left > 0 ? "That date of birth doesn\u2019t match our records. " + left + " attempt" + (left === 1 ? "" : "s") + " left." : "This link is now locked. Contact your clinic for a new one.");
  }
  const appointment = a && a.clinic === link.clinic && a.item.patient === link.patient && !["Cancelled", "No show"].includes(a.item.status) ? a.item : null;
  return { request: { id: link.request, ...bare(r) }, patient: p.item, clinic: { ...c.item, id: link.clinic }, appointment, settings: await paySettings(link.clinic) };
}
const attemptsOf = request => store.query("payCheckouts", [["request", request]]);
async function view(x) {
  const d = await amountsDue({ ...x }), tries = await attemptsOf(x.request.id), last = tries.filter(t => ["paid", "test"].includes(t.status)).sort((a, b) => b.paidAt.localeCompare(a.paidAt))[0];
  return { clinic: x.clinic.messageName || x.clinic.name || "Your clinic", colors: x.clinic.colorTheme || "", address: x.clinic.address || "", phone: x.clinic.phone || "", firstName: String(x.patient.name || "").split(/\s+/)[0], number: x.request.number, when: x.appointment ? niceDate(x.appointment.date, x.appointment.time, clinicTz(x.clinic), patientTz(x.patient, x.clinic)) : "",
    lines: d.lines.map(l => ({ key: l.key, label: l.label, amount: l.amount, required: l.required })), total: d.total, note: x.settings.note, ready: active(x.settings), test: active(x.settings) && !x.settings.conn.live, video: x.appointment?.mode === "Telehealth", lastPaid: last ? { amount: Number(last.amount), at: last.paidAt, test: last.status === "test" } : null, processing: tries.some(t => t.status === "processing") };
}
async function checkout(x, body, fetchImpl) {
  if (!active(x.settings)) fail(409, "Online payment isn\u2019t available right now. Please call the clinic.");
  const d = await amountsDue({ ...x }), keys = Array.isArray(body?.lines) ? body.lines : [], lines = d.lines.filter(l => l.required || keys.includes(l.key));
  const amount = lines.reduce((a, l) => a + l.amount, 0); if (!amount) fail(409, "Nothing is due. Thank you.");
  if (body?.amount !== amount) fail(409, "The amount changed. Reload this page to see the current bill.");
  if (amount < 50) fail(409, "Amounts under $0.50 can\u2019t be paid online. Please call the clinic."); if (amount > 99999999) fail(409, "Please call the clinic to pay this bill.");
  const c = x.settings.conn, account = c.hook, key = c.demo ? "" : keyOf(x.clinic.id, c), now = Date.now();
  // Only one Stripe page can be open for a bill, so it can't be paid twice from two phones or two links.
  for (const t of (await attemptsOf(x.request.id)).filter(t => ["open", "processing"].includes(t.status))) {
    if (t.status === "processing") fail(409, "A payment is already being processed. Give it a few minutes, then reload this page.");
    if (Number(t.amount) === amount && t.account === account && t.url && Date.parse(t.expiresAt) - now > 5 * 60e3) return { url: t.url };
    if (t.session && !c.demo && t.account === account) { try { await stripeCall("POST", "checkout/sessions/" + encodeURIComponent(t.session) + "/expire", {}, { key, fetchImpl }); } catch (e) {
      if (e.code === "unreachable") fail(503, "The payment page couldn\u2019t be opened. Please try again.");
      const s = await stripeCall("GET", "checkout/sessions/" + encodeURIComponent(t.session), {}, { key, fetchImpl }).catch(() => null);
      if (!s) fail(503, "The payment page couldn\u2019t be opened. Please try again."); if (s.status === "complete") { await settle(t._id, s, t.account); fail(409, "This bill was just paid. Reload this page."); }
    } }
    await store.commit([{ coll: "payCheckouts", id: t._id, fields: { ...bare(t), status: "expired" } }]);
  }
  const id = "pc-" + crypto.randomBytes(9).toString("hex"), expires = now + 45 * 60e3, name = x.clinic.messageName || x.clinic.name || "Clinic";
  const f = { request: x.request.id, clinic: x.clinic.id, patient: x.patient.id, appointment: x.appointment?.id || "", account, amount: String(amount), lines: JSON.stringify(lines.map(({ key, label, amount, kind, charges, template, fee }) => ({ key, label, amount, kind, charges, template, fee }))), status: "open", session: "", intent: "", url: "", live: String(c.live), createdAt: iso(now), expiresAt: iso(expires), paidAt: "", attention: "" };
  await store.commit([{ coll: "payCheckouts", id, fields: f, createOnly: true }]);
  if (c.demo) { const url = "/pay?demo=" + id; await store.commit([{ coll: "payCheckouts", id, fields: { ...f, session: "cs_demo_" + id, url } }]); return { url }; }
  let s; try {
    s = await stripeCall("POST", "checkout/sessions", { mode: "payment", payment_method_types: ["card"], client_reference_id: id, metadata: { attempt: id }, line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: amount, product_data: { name: "Payment to " + name } } }], payment_intent_data: { description: "Payment " + x.request.number, metadata: { attempt: id } }, expires_at: Math.floor(expires / 1000), success_url: SITE + "/pay?done=1", cancel_url: SITE + "/pay?back=1" }, { key, idempotency: id, fetchImpl });
  } catch (e) { await store.commit([{ coll: "payCheckouts", id, fields: { ...f, status: "failed" } }]); fail(502, "The payment page couldn\u2019t be opened. Please try again, or call the clinic."); }
  if (!/^https:\/\/checkout\.stripe\.com\//.test(s.url || "") || !s.id) { await store.commit([{ coll: "payCheckouts", id, fields: { ...f, status: "failed" } }]); fail(502, "The payment page couldn\u2019t be opened. Please call the clinic."); }
  await store.commit([{ coll: "payCheckouts", id, fields: { ...f, session: s.id, url: s.url } }]); return { url: s.url };
}
export async function publicPayApi(action, body, ip, { fetchImpl = fetch } = {}) {
  if (action === "demo") { // Pretend card page, only in the memory test store.
    if (!demo()) fail(404, "Not found."); const t = okId(body?.id) && await store.get("payCheckouts", body.id); if (!t) fail(404, "Not found.");
    if (body.pay) { const raw = JSON.stringify({ id: "evt_" + body.id, type: "checkout.session.completed", livemode: true, data: { object: { id: t.session, object: "checkout.session", client_reference_id: body.id, payment_status: "paid", status: "complete", amount_total: Number(t.amount), currency: "usd", payment_intent: "pi_demo_" + body.id } } }); await receiveStripe(signWebhook(raw, "whsec_demo"), Buffer.from(raw), "demo"); }
    return { amount: Number(t.amount), status: (await store.get("payCheckouts", body.id)).status };
  }
  if (!["open", "checkout"].includes(action)) fail(404, "Not found.");
  const x = await fromLink(body, ip); return action === "open" ? view(x) : checkout(x, body, fetchImpl);
}

// ---- Money received ----
// Posts a paid checkout once: creates the visit's charge if it has none, then pays the charges on the bill in order.
async function settle(id, session, account) {
  const t = await store.get("payCheckouts", id); if (!t || t.account !== account || t.session && session.id !== t.session) return "unknown";
  if (["paid", "test"].includes(t.status)) return "already posted";
  if (session.payment_status !== "paid") { await store.commit([{ coll: "payCheckouts", id, fields: { ...bare(t), status: "processing" } }]); return "processing"; }
  const got = Number(session.amount_total); if (session.currency !== "usd" || !Number.isSafeInteger(got) || got <= 0) { await store.commit([{ coll: "payCheckouts", id, fields: { ...bare(t), attention: "Stripe reported an unexpected amount or currency. Check this payment in Stripe." } }]); return "attention"; }
  if (t.live !== "true") { // Stripe's test mode: shows that the connection works, and touches no patient account.
    const q = await store.get("payRequests", t.request), at = iso(); await store.commit([{ coll: "payCheckouts", id, fields: { ...bare(t), status: "test", paidAt: at } }, ...(q ? [{ coll: "payRequests", id: t.request, fields: { ...bare(q), attention: "Test payment of " + usd(got) + " worked. No money moved, and nothing was posted to the account." } }] : [])]); return "test";
  }
  const clinic = (await readRecord("clinics", t.clinic))?.item || {}, r = await store.get("payRequests", t.request), all = await ledger(t.clinic, t.patient), at = iso(), day = localDay(clinicTz(clinic)), intent = String(session.payment_intent?.id || session.payment_intent || ""), writes = [];
  const lines = JSON.parse(t.lines); let left = got, n = 0, attention = got === Number(t.amount) ? "" : "Stripe collected " + usd(got) + " but the bill was " + usd(Number(t.amount)) + ".";
  const pay = (charge, amount) => { if (amount <= 0) return; left -= amount; const p = { id: "pp-" + id.slice(3) + "-" + n++, clinic: t.clinic, charge, patient: t.patient, amount, date: day, method: "Card (Stripe, online)", reference: intent, notes: "Online payment \u00b7 " + (r?.number || ""), at, by: "Online payment", reversalOf: "" }; writes.push(row("patientPayments", p, "stripe", { createOnly: true })); };
  for (const l of lines) {
    let ids = l.charges || [];
    if (l.kind) { // The visit had no charge when the page opened. Front desk may have posted one since.
      const now = all.filter(c => c.appointment === t.appointment && LINKED.includes(c.kind));
      if (now.length) ids = now.map(c => c.id);
      else { const a = (await readRecord("appointments", t.appointment))?.item, c = { id: "pcg-" + id.slice(3), clinic: t.clinic, patient: t.patient, date: a?.date || day, kind: l.kind, description: "Visit: " + (a?.type || "Visit"), amount: l.amount, appointment: t.appointment, encounter: "", claim: "", createdAt: at, by: "Online payment", void: null, source: "Online prepayment", template: l.template || "", configuredFee: l.fee ?? null, originalAmount: l.amount, adjustments: [], feeReason: l.fee === l.amount ? "" : "Patient's copay on file" };
        writes.push(row("patientCharges", c, "stripe", { createOnly: true })); pay(c.id, Math.min(l.amount, left)); continue; }
    }
    let part = Math.min(l.amount, left); for (const cid of ids) { const c = all.find(x => x.id === cid); if (!c || c.balance <= 0 || part <= 0) continue; const x = Math.min(c.balance, part); c.balance -= x; part -= x; pay(cid, x); }
  }
  if (left > 0) { // Paid at the desk or voided in the meantime. Keep the money visible instead of hiding it.
    const over = left, first = all.find(c => lines.some(l => l.charges?.includes(c.id))) || all.find(c => c.appointment === t.appointment && t.appointment);
    if (first) pay(first.id, over); attention = [attention, usd(over) + " more than was owed was paid online" + (first ? " and shows as a credit on the account" : " and isn't posted to a charge") + ". Review it, and refund it in Stripe if needed."].filter(Boolean).join(" ");
  }
  writes.push({ coll: "payCheckouts", id, fields: { ...bare(t), status: "paid", session: session.id, intent, received: String(got), paidAt: at, attention } }, audit(t.clinic, { uid: "stripe" }, "Online payment received: " + usd(got) + " \u00b7 " + (r?.number || "") + " \u00b7 patient " + t.patient, "Online payment"));
  if (r) writes.push({ coll: "payRequests", id: t.request, fields: { ...bare(r), paid: String(Number(r.paid || 0) + got), paidAt: at, attention: attention || r.attention || "" } });
  // The marker makes the whole posting happen once, even if Stripe sends the news twice at the same moment.
  writes.unshift({ coll: "payPosted", id, fields: { at }, createOnly: true });
  try { await store.commit(writes); return "posted"; } catch (e) { if (await store.get("payPosted", id)) return "already posted"; throw e; }
}
async function flag(t, text, extra = {}) { const r = await store.get("payRequests", t.request); await store.commit([{ coll: "payCheckouts", id: t._id, fields: { ...bare(t), ...extra, attention: text } }, ...(r ? [{ coll: "payRequests", id: t.request, fields: { ...bare(r), attention: text } }] : []), audit(t.clinic, { uid: "stripe" }, "Online payment: " + text, "Online payment")]); }
export async function receiveStripe(signature, raw, hook, now = Date.now()) {
  const h = hook === "demo" ? demo() && { live: "true" } : /^[A-Za-z0-9_-]{24,60}$/.test(hook || "") && await store.get("payHooks", hook); if (!h) return { status: 404 };
  let secret; try { secret = hook === "demo" ? "whsec_demo" : unseal(h.secret, "stripe-hook|" + hook); } catch { console.error("stripe webhook secret"); return { status: 500 }; }
  const e = verifyWebhook(signature, raw, secret, now); if (!e) return { status: 400 };
  if (String(e.livemode) !== h.live) return { status: 200, note: "ignored" };
  e.account = hook; const o = e.data?.object || {}, id = String(o.client_reference_id || "");
  if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(e.type) && okId(id)) return { status: 200, note: await settle(id, o, e.account) };
  if (["checkout.session.expired", "checkout.session.async_payment_failed"].includes(e.type) && okId(id)) { const t = await store.get("payCheckouts", id); if (t && t.account === e.account && ["open", "processing"].includes(t.status)) await store.commit([{ coll: "payCheckouts", id, fields: { ...bare(t), status: "expired" } }]); return { status: 200 }; }
  if (["charge.refunded", "charge.dispute.created"].includes(e.type) && o.payment_intent) {
    const t = (await store.query("payCheckouts", [["intent", String(o.payment_intent)]])).find(x => x.account === e.account);
    if (t) { const text = e.type === "charge.refunded" ? usd(Number(o.amount_refunded || 0)) + " was refunded in Stripe. Reverse it in the patient's account." : "The patient's bank disputed this payment. Answer it in Stripe."; if (t.attention !== text) await flag(t, text); }
    return { status: 200 };
  }
  return { status: 200 };
}

// ---- Staff ----
const PAY = ["Subadministrator", "Front desk", "Billing"];
async function staffOf(me) { if (me.kind === "admin") return { admin: true, pay: true, manage: true, clinical: true }; if (me.kind !== "staff") fail(403, "Not allowed."); const s = (await readRecord("staff", me.recordId || "-"))?.item; if (!s || s.clinic !== me.clinic || s.access?.status === "Suspended") fail(403, "Not allowed."); return { admin: false, pay: PAY.includes(me.role) || (s.access?.grants || []).includes("payments"), manage: me.role === "Subadministrator", clinical: ["Clinician", "Supervisor"].includes(me.role) || !!s.isProvider }; }
const clinicFor = async (me, id) => { const c = me.kind === "staff" ? me.clinic : String(id || ""); if (id && c !== id) fail(403, "Not allowed."); const r = okId(c) && await readRecord("clinics", c); if (!r || r.item.access?.status === "Suspended") fail(404, "Clinic not found."); return { ...r.item, id: c }; };
export async function payClinics(me) {
  if (!["admin", "staff"].includes(me.kind)) return {}; const out = {}, one = async id => { const s = await paySettings(id); if (s.enabled) out[id] = { ready: canCharge(s), live: enforced(s), telehealth: s.telehealth, checkin: s.checkin }; };
  if (me.kind === "staff") await one(me.clinic); else for (const d of await store.query("paySettings")) await one(d._id); return out;
}
const summary = ({ conn, ...s }, me) => ({ ...s, ready: conn.ready, stripe: { available: demo() || stripeAvailable(), live: conn.live, demo: !!conn.demo, last4: conn.last4 }, canConnect: me.kind === "admin" });
async function describe(ctx, s) {
  const d = await amountsDue({ settings: s, clinic: ctx.clinic, patient: ctx.patient, appointment: ctx.appointment }), p = ctx.patient, email = emailOk(normEmail(p.email));
  return { ...d, ready: active(s), enabled: s.enabled, text: canText(p) && smsConfigured(ctx.clinic.id), email: email && mailConfigured, textWhy: p.smsOptOut ? "opted out of texts" : p.smsConsent !== "Yes" ? "not marked OK to text" : !e164(p.phone) ? "no mobile number on file" : !canText(p) ? "hasn\u2019t agreed to texts from EdgeClinical EHR" : "text messaging isn\u2019t connected", emailWhy: email ? "email isn\u2019t set up" : "no email address on file" };
}
async function patientContext(me, body) {
  if (body.appointment) { const x = await context(body.appointment, me); if (body.patient && x.patient.id !== body.patient) fail(400, "That appointment belongs to another patient."); return x; }
  const p = okId(body.patient) && await readRecord("patients", body.patient); if (!p || me.kind === "staff" && p.clinic !== me.clinic) fail(404, "Patient not found."); return { appointment: null, pat: p, patient: p.item, clinic: await clinicFor(me, p.clinic) };
}
export async function payApi(me, method, action, query, body, { fetchImpl = fetch } = {}) {
  const who = await staffOf(me), b = body || {}; const need = ok => { if (!ok) fail(403, "This account can\u2019t do that."); };
  if (action === "settings" && method === "GET") { need(who.manage); return summary(await paySettings((await clinicFor(me, query.get("clinic"))).id), me); }
  if (action === "settings") {
    need(who.manage); const c = await clinicFor(me, b.clinic), old = await paySettings(c.id), src = b.sources || {}, days = Number(b.pastDueDays);
    if (!GATES.includes(b.telehealth) || !GATES.includes(b.checkin)) fail(400, "Choose what happens when a visit isn\u2019t paid."); if (!Number.isInteger(days) || days < 1 || days > 365) fail(400, "Past due must be 1 to 365 days.");
    const sources = Object.fromEntries(["visit", "copay", "pastDue", "balance"].map(k => [k, src[k] === true])); if (b.enabled === true && !Object.values(sources).some(Boolean)) fail(400, "Choose at least one amount to bill.");
    const s = { ...old, enabled: b.enabled === true, sources, pastDueDays: days, telehealth: b.telehealth, checkin: b.checkin, remindText: b.remindText === true, remindEmail: b.remindEmail === true, note: String(b.note || "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 240), updatedAt: iso(), updatedBy: me.uid };
    await store.commit([settingsWrite(c.id, s), audit(c.id, me, "Patient payment settings saved: " + (s.enabled ? "on" : "off") + "; unpaid video visits " + s.telehealth + "; unpaid check-ins " + s.checkin)]); return summary(s, me);
  }
  // Where a clinic's money goes is decided by the organization administrator only.
  if (action === "stripe-key" && method === "POST") {
    need(who.admin); const c = await clinicFor(me, b.clinic), key = String(b.key || "").trim(), kind = keyKind(key);
    if (demo() || !stripeAvailable()) fail(409, "Stripe keys can\u2019t be saved on this server yet.");
    if (/^pk_/.test(key)) fail(400, "That is the publishable key. Use the restricted or secret key, which starts with rk_ or sk_."); if (!kind) fail(400, "That doesn\u2019t look like a Stripe key. It starts with rk_live_ or sk_live_."); if (b.confirmed !== true) fail(400, "Confirm that this key belongs to this clinic\u2019s own Stripe account.");
    const old = await store.get("payKeys", c.id), opt = { key, fetchImpl }, why = (e, what) => fail(e.status === 401 ? 400 : e.code === "unreachable" ? 502 : 400, e.status === 401 ? "Stripe didn\u2019t accept this key. Copy it again, or create a new one." : e.code === "unreachable" ? "Stripe couldn\u2019t be reached. Try again." : e.status === 403 || e.needs?.length ? "This key isn\u2019t allowed to " + what + ". In Stripe, edit the key and turn on Write for " + (what === "take payments" ? "Checkout Sessions" : "Webhook Endpoints") + (e.needs?.length ? " (Stripe names: " + e.needs.join(", ") + ")" : "") + "." : "Stripe refused to " + what + ". Finish activating this Stripe account, then try again.");
    // Proves the key can open a payment page, then closes that page. No one is charged.
    try { const t = await stripeCall("POST", "checkout/sessions", { mode: "payment", payment_method_types: ["card"], line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 100, product_data: { name: "Connection check" } } }], success_url: SITE + "/pay?done=1", cancel_url: SITE + "/pay?back=1" }, opt); await stripeCall("POST", "checkout/sessions/" + encodeURIComponent(t.id) + "/expire", {}, opt); } catch (e) { why(e, "take payments"); }
    // A new key for the same Stripe account keeps the address Stripe already uses; otherwise a new one is made.
    let hook = "", endpoint = ""; if (old?.endpoint && old.live === String(kind === "live") && await store.get("payHooks", old.hook)) { const w = await stripeCall("GET", "webhook_endpoints/" + encodeURIComponent(old.endpoint), {}, opt).catch(() => null); if (w?.id === old.endpoint && w.status === "enabled") { hook = old.hook; endpoint = old.endpoint; } }
    if (!hook) {
      hook = crypto.randomBytes(24).toString("base64url"); let w; try { w = await stripeCall("POST", "webhook_endpoints", { url: SITE + "/api/stripe/webhook/" + hook, api_version: "2024-06-20", description: "EdgeClinical EHR patient payments", enabled_events: ["checkout.session.completed", "checkout.session.expired", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed", "charge.refunded", "charge.dispute.created"] }, opt); } catch (e) { why(e, "send payment notices to the EHR"); }
      if (!/^whsec_/.test(w.secret || "") || !w.id) fail(502, "Stripe couldn\u2019t finish the setup. Try again."); endpoint = w.id;
      await store.commit([{ coll: "payHooks", id: hook, fields: { clinic: c.id, secret: seal(w.secret, "stripe-hook|" + hook), live: String(kind === "live"), endpoint, createdAt: iso() } }]);
    }
    await store.commit([{ coll: "payKeys", id: c.id, fields: { key: seal(key, "stripe-key|" + c.id), hook, endpoint, live: String(kind === "live"), last4: key.slice(-4), savedAt: iso(), savedBy: me.uid } }, audit(c.id, me, "Stripe " + kind + " key saved for patient payments, ending " + key.slice(-4))]); return summary(await paySettings(c.id), me);
  }
  if (action === "stripe-remove" && method === "POST") { need(who.admin); const c = await clinicFor(me, b.clinic), k = await store.get("payKeys", c.id); if (b.confirmed !== true) fail(400, "Confirm first."); if (k?.key) await store.commit([{ coll: "payKeys", id: c.id, fields: { ...bare(k), key: "", last4: "" } }, audit(c.id, me, "Stripe key removed from patient payments")]); return summary(await paySettings(c.id), me); }
  if (action === "preview" && method === "POST") { need(who.pay); const x = await patientContext(me, b); return describe(x, await paySettings(x.clinic.id)); }
  if (action === "send" && method === "POST") {
    need(who.pay); const x = await patientContext(me, b), s = await paySettings(x.clinic.id), d = await describe(x, s); if (!d.ready) fail(409, "Online payments aren\u2019t ready for this clinic yet.");
    if (!d.total) fail(409, "Nothing is due for this patient."); if (b.total !== d.total) fail(409, "The amount changed. Reopen this window to review it."); if (!b.text && !b.email) fail(400, "Choose text, email or both."); if (b.text && !d.text) fail(400, "This patient can\u2019t be texted: " + d.textWhy + "."); if (b.email && !d.email) fail(400, "This patient can\u2019t be emailed: " + d.emailWhy + ".");
    const l = await issueLink(x, me.uid), when = x.appointment ? niceDate(x.appointment.date, x.appointment.time, clinicTz(x.clinic), patientTz(x.patient, x.clinic)) : "", done = [], problems = [];
    if (b.email) try { await emailBill(x, { url: l.url, amount: usd(d.total), when, note: s.note, number: l.request.number }); done.push("email"); } catch { problems.push("the email wasn\u2019t sent"); }
    if (b.text) try { await textPatient(x.pat, "bill", c => c + ": You have a bill of " + usd(d.total) + (when ? " for your visit on " + when : "") + ". View and pay securely (confirm your date of birth): " + l.url + " Reply STOP to opt out.", x.appointment ? { appointment: x.appointment.id } : {}); done.push("text"); } catch (e) { problems.push(e.message || "the text wasn\u2019t sent"); }
    if (!done.length) fail(502, "Nothing was sent: " + problems.join("; ") + ".");
    await store.commit([{ coll: "payRequests", id: l.request.id, fields: { ...bare(await store.get("payRequests", l.request.id)), sentAt: iso(), sentVia: done.join(" and ") } }, audit(x.clinic.id, me, "Bill sent by " + done.join(" and ") + ": " + l.request.number + " \u00b7 " + usd(d.total) + " \u00b7 patient " + x.patient.id)]); return { sent: done, problems, number: l.request.number };
  }
  if (action === "appointment" && method === "GET") {
    const x = await context(query.get("id"), me), s = await paySettings(x.clinic.id); if (!active(s)) return { on: false }; const d = await amountsDue({ settings: s, clinic: x.clinic, patient: x.patient, appointment: x.appointment }), g = await visitGate(x);
    return { on: true, amount: d.required, total: d.total, mode: g.mode, override: g.override || null, canSend: who.pay, canOverride: who.pay || who.clinical };
  }
  // Money taken at the desk before the visit: posts the visit's price or copay as a charge, once, without checking the visit out.
  if (action === "charge" && method === "POST") {
    need(who.pay); const x = await context(b.appointment, me), a = x.appointment, find = async () => (await ledger(x.clinic.id, x.patient.id)).filter(c => c.appointment === a.id && LINKED.includes(c.kind)), own = await find(), open = c => c.find(y => y.balance > 0), clean = c => { if (!c) return null; const { balance, ...y } = c; return y; };
    if (own.length) return { charge: clean(open(own)) }; const l = (await amountsDue({ settings: await paySettings(x.clinic.id), clinic: x.clinic, patient: x.patient, appointment: a })).lines.find(l => l.kind); if (!l) return { charge: null };
    const c = { id: "pcv-" + hash(a.id).slice(0, 16), clinic: x.clinic.id, patient: x.patient.id, date: a.date, kind: l.kind, description: "Visit: " + (a.type || "Visit"), amount: l.amount, appointment: a.id, encounter: "", claim: "", createdAt: iso(), by: me.role || "Administrator", void: null, source: "Payment before visit", template: l.template || "", configuredFee: l.fee ?? null, originalAmount: l.amount, adjustments: [], feeReason: l.fee === l.amount ? "" : "Patient's copay on file" };
    try { await store.commit([row("patientCharges", c, me.uid, { createOnly: true }), audit(x.clinic.id, me, "Visit charge posted before the visit: " + c.id + " \u00b7 " + usd(c.amount))]); return { charge: c }; } catch (e) { const l2 = await find(); if (l2.length) return { charge: clean(open(l2)) }; throw e; }
  }
  if (action === "override" && method === "POST") {
    need(who.pay || who.clinical); const x = await context(b.appointment, me), on = b.on !== false, reason = String(b.reason || "").replace(/\s+/g, " ").trim().slice(0, 300); if (on && reason.length < 3) fail(400, "Enter the reason.");
    const by = me.name || (me.kind === "admin" ? "Organization administrator" : me.role); await store.commit([{ coll: "payOverrides", id: x.appointment.id, fields: { clinic: x.clinic.id, active: String(on), reason, by, at: iso() } }, audit(x.clinic.id, me, on ? "Visit allowed without payment: appointment " + x.appointment.id + ". Reason: " + reason : "Payment required again: appointment " + x.appointment.id)]); return { ok: true };
  }
  if (action === "list" && method === "GET") {
    need(who.pay); const c = await clinicFor(me, query.get("clinic")), s = await paySettings(c.id), pid = query.get("patient") || "", l = (await store.query("payRequests", pid ? [["clinic", c.id], ["patient", pid]] : [["clinic", c.id]])).filter(r => r.sentAt || r.paidAt || r.attention).sort((a, b) => (b.paidAt || b.sentAt).localeCompare(a.paidAt || a.sentAt)).slice(0, 50), bills = [];
    for (const r of l) { let due = 0; try { const p = await readRecord("patients", r.patient), a = r.appointment ? await readRecord("appointments", r.appointment) : null; if (p) due = (await amountsDue({ settings: s, clinic: c, patient: p.item, appointment: a?.item })).total; } catch {} bills.push({ id: r._id, number: r.number, patient: r.patient, appointment: r.appointment, sentAt: r.sentAt, sentVia: r.sentVia, paid: Number(r.paid || 0), paidAt: r.paidAt, due, attention: r.attention }); }
    return { enabled: s.enabled, ready: active(s), manage: who.manage, bills };
  }
  if (action === "reviewed" && method === "POST") { need(who.pay); const c = await clinicFor(me, b.clinic), r = okId(b.id) && await store.get("payRequests", b.id); if (!r || r.clinic !== c.id) fail(404, "Bill not found."); await store.commit([{ coll: "payRequests", id: b.id, fields: { ...bare(r), attention: "" } }, audit(c.id, me, "Online payment notice reviewed: " + r.number + " \u00b7 " + r.attention)]); return { ok: true }; }
  fail(404, "Not found.");
}
