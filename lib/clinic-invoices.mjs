// Billing clinics for EdgeClinical itself, through APRN Edge Inc's own Stripe account. This is separate from patient
// payments, which go to each clinic's own Stripe account (patient-payments.mjs), and the two never share a key.
// Amounts always come from the month's usage report. The organization administrator reviews and sends every invoice;
// nothing is billed on a schedule. A clinic is charged automatically only after its own subadministrator or the
// organization administrator saves a card on Stripe's page and authorizes it. Stripe gets the clinic's name, billing
// email, counts and amounts: never patients or staff names. Card numbers never reach the EHR.
import crypto from "node:crypto";
import { HttpError, readRecord, normEmail, emailOk, SITE } from "./api.mjs";
import { store } from "./store.mjs";
import { usageReport } from "./billing.mjs";
import { thisMonth } from "./billing-plans.mjs";
import { seal, unseal, sealReady, keyKind, stripeCall } from "./stripe.mjs";

const fail = (s, m) => { throw new HttpError(s, m); }, iso = (ms = Date.now()) => new Date(ms).toISOString(), bare = ({ _id, ...f }) => f;
const ACCOUNT = "platformStripe", CUSTOMERS = "clinicBilling", BILLS = "clinicBills", BIND = "platform-stripe-key", DUE = [7, 15, 30];
const okId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v), cents = n => Math.round(Number(n) * 100), usd = c => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthName = m => new Date(m + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const audit = (clinic, me, msg) => { const a = { id: "sub-" + crypto.randomUUID(), clinic, role: me.role || "Administrator", time: iso(), msg }; return { coll: "records", id: "audit__" + a.id, createOnly: true, fields: { coll: "audit", rid: a.id, clinic, patient: "", data: JSON.stringify(a), updatedAt: a.time, updatedBy: me.uid } }; };
const link = v => { try { const u = new URL(v); return u.protocol === "https:" && (u.hostname === "stripe.com" || u.hostname.endsWith(".stripe.com")) ? u.href : ""; } catch { return ""; } };
const oops = (e, what) => fail(e.code === "unreachable" ? 502 : 400, e.code === "unreachable" ? "Stripe couldn\u2019t be reached. Try again." : e.status === 401 ? "Stripe didn\u2019t accept the APRN Edge key. Replace it, then try again." : e.status === 403 || e.needs?.length ? "The Stripe key isn\u2019t allowed to " + what + ". In Stripe, edit the restricted key" + (e.needs?.length ? " and add: " + e.needs.join(", ") : "") + "." : "Stripe couldn\u2019t " + what + ". Nothing was charged. Try again, or check Stripe.");

async function account() { const a = await store.get(ACCOUNT, "account"); if (!a?.key || !sealReady()) return { ready: false, live: false, last4: "", dueDays: Number(a?.dueDays) || 15, row: a }; return { ready: true, live: a.live === "true", last4: a.last4, dueDays: Number(a.dueDays) || 15, row: a, mode: a.live === "true" ? "live" : "test" }; }
const caller = (a, fetchImpl) => { let key; try { key = unseal(a.row.key, BIND); } catch { fail(409, "The Stripe key can\u2019t be read. Enter it again."); } return (method, path, params, idempotency) => stripeCall(method, path, params, { key, idempotency, ...(fetchImpl ? { fetchImpl } : {}) }); };
const need = async () => { const a = await account(); if (!a.ready) fail(409, "Clinic billing isn\u2019t connected to Stripe yet."); return a; };
async function clinicOf(id) { const r = okId(id) && await readRecord("clinics", id); if (!r) fail(404, "Clinic not found."); return { ...r.item, id }; }
// A test key keeps its own customers and invoices, so trying it out never blocks or mixes with real billing.
const custId = (clinic, a) => clinic + "__" + a.mode, billId = (clinic, month, a) => clinic + "__" + month + "__" + a.mode;

// ---- What a clinic owes ----
export function invoiceLines(c, r, month) {
  const p = c.plan, plural = (n, w) => n + " " + w + (n === 1 ? "" : "s"), out = [], m = monthName(month);
  if (cents(c.licenseAmount) > 0) out.push([p?.mode === "site" ? "EdgeClinical EHR, one price for the site" : "EdgeClinical EHR, " + plural(c.peak, "clinician") + " at " + usd(cents(p ? p.price : r.rate)), cents(c.licenseAmount)]);
  if (cents(c.erxAmount) > 0) out.push(["E-prescribing, " + plural(c.erxPeak, "prescriber") + " at " + usd(cents(p?.erx === "special" ? p.erxPrice : r.erxRate)), cents(c.erxAmount)]);
  if (cents(c.scribeAmount) > 0) out.push(["Unlimited AI scribe", cents(c.scribeAmount)]);
  return { lines: out.map(([label, amount]) => ({ label: label + " \u00b7 " + m, amount })), total: out.reduce((n, x) => n + x[1], 0) };
}
const UNSENT = "This invoice may not have been emailed. Open it and send the clinic the link.";
const FINAL = ["paid", "void", "uncollectible"];
const showBill = b => ({ clinic: b.clinic, month: b.month, status: b.status, amount: Number(b.amount || 0), number: b.number || "", sentAt: b.sentAt || "", due: b.due || "", paidAt: b.paidAt || "", url: link(b.url), auto: b.auto === "true", problem: b.problem || "", overdue: b.status === "open" && !!b.due && b.due < iso() });
function fromStripe(b, i) { return { ...bare(b), status: i.status === "draft" ? "creating" : i.status, amount: String(i.amount_due ?? b.amount), number: i.number || b.number || "", url: link(i.hosted_invoice_url) || b.url || "", due: i.due_date ? iso(i.due_date * 1000) : b.due || "", paidAt: i.status === "paid" ? b.paidAt || iso((i.status_transitions?.paid_at || Date.now() / 1000) * 1000) : "", problem: i.status === "open" && b.auto === "true" && i.attempted ? "The card payment didn\u2019t go through." : i.status === "open" && b.unsent === "true" ? UNSENT : "" }; }
// Statuses are read from Stripe when someone looks, so a payment shows up without anyone recording it.
async function refresh(bills, call) {
  const out = [...bills], open = out.map((b, i) => [b, i]).filter(([b]) => b.invoice && !FINAL.includes(b.status)).slice(0, 60);
  for (let i = 0; i < open.length; i += 10) await Promise.all(open.slice(i, i + 10).map(async ([b, at]) => { try { const n = fromStripe(b, await call("GET", "invoices/" + encodeURIComponent(b.invoice))); if (JSON.stringify(n) !== JSON.stringify(bare(b))) await store.commit([{ coll: BILLS, id: b._id, fields: n }]); out[at] = { ...n, _id: b._id }; } catch { out[at] = { ...b, stale: true }; } }));
  return out;
}
// A card saved on Stripe's page is picked up here. Until this finds a finished page, nothing is set to charge.
async function finishCard(cu, call) {
  if (!cu?.pending) return cu; let s; try { s = await call("GET", "checkout/sessions/" + encodeURIComponent(cu.pending), { expand: ["setup_intent"] }); } catch { return cu; }
  if (s.status === "open") return cu; const pm = s.status === "complete" && s.customer === cu.customer && s.setup_intent?.status === "succeeded" ? s.setup_intent.payment_method : ""; let next = { ...bare(cu), pending: "" };
  if (pm) { let card; try { await call("POST", "customers/" + encodeURIComponent(cu.customer), { invoice_settings: { default_payment_method: pm } }); card = (await call("GET", "payment_methods/" + encodeURIComponent(pm))).card || {}; } catch { return cu; }
    next = { ...next, card: pm, brand: String(card.brand || "card").slice(0, 20), last4: String(card.last4 || "").slice(0, 4), exp: card.exp_month ? String(card.exp_month).padStart(2, "0") + "/" + String(card.exp_year).slice(-2) : "", cardAt: iso() }; }
  await store.commit([{ coll: CUSTOMERS, id: cu._id, fields: next }, ...(pm ? [audit(cu.clinic, { uid: cu.authUid, role: cu.authRole }, "Automatic payment of EdgeClinical invoices turned on: " + next.brand + " ending " + next.last4 + ", authorized by " + cu.authBy)] : [])]); return { ...next, _id: cu._id };
}
const showCustomer = cu => ({ email: cu?.email || "", auto: !!cu?.card, card: cu?.card ? cu.brand + " ending " + cu.last4 + (cu.exp ? ", expires " + cu.exp : "") : "", waiting: !!cu?.pending });
async function customer(c, a, call, email) {
  const id = custId(c.id, a), old = await store.get(CUSTOMERS, id), want = { name: String(c.name).slice(0, 200), email, metadata: { edge_clinic: c.id } }; let sid = old?.customer || "";
  if (sid) { try { const x = await call("GET", "customers/" + encodeURIComponent(sid)); if (x.deleted) sid = ""; else if (x.email !== want.email || x.name !== want.name) await call("POST", "customers/" + encodeURIComponent(sid), want); } catch (e) { if (e.status === 404) sid = ""; else oops(e, "open this clinic\u2019s billing account"); } }
  if (sid) { if (old.email !== email) await store.commit([{ coll: CUSTOMERS, id, fields: { ...bare(old), email } }]); return { ...old, email, _id: id }; }
  try { sid = (await call("POST", "customers", want, "cust-" + id + "-" + crypto.createHash("sha256").update(a.row.savedAt + email).digest("hex").slice(0, 16))).id; } catch (e) { oops(e, "create this clinic\u2019s billing account"); }
  const f = { clinic: c.id, customer: sid, email, card: "", pending: "" }; await store.commit([{ coll: CUSTOMERS, id, fields: f }]); return { ...f, _id: id };
}
const emailFrom = v => { const e = normEmail(v); if (!emailOk(e)) fail(400, "Enter the clinic\u2019s billing email."); return e; };

// ---- Sending one month's invoice ----
const busy = new Set();
async function send(me, a, call, b) {
  const month = String(b.month || ""); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month >= thisMonth()) fail(400, "A month can be invoiced once it\u2019s over.");
  const c = await clinicOf(b.clinic), id = billId(c.id, month, a), email = emailFrom(b.email); if (b.confirmed !== true) fail(400, "Confirm the invoice first."); if (busy.has(id)) fail(409, "This invoice is already being sent."); busy.add(id);
  try {
    const report = await usageReport(month), row = report.clinics.find(x => x.id === c.id), { lines, total } = row ? invoiceLines(row, report, month) : { lines: [], total: 0 }; if (total <= 0) fail(409, "This clinic owes nothing for " + monthName(month) + "."); if (b.total !== total) fail(409, "The amount changed. Reopen this window to review it.");
    let old = await store.get(BILLS, id); if (old && !["creating", "void"].includes(old.status)) fail(409, "This clinic already has an invoice for " + monthName(month) + "."); if (old?.status === "creating" && Date.now() - Date.parse(old.startedAt) < 90000) fail(409, "This invoice is still being created. Wait a minute, then try again.");
    let cu = await finishCard(await customer(c, a, call, email), call); const auto = b.auto === true; if (auto && !cu.card) fail(409, "This clinic hasn\u2019t set up automatic payment."); const tag = id + "#" + ((Number(old?.attempt) || 0) + 1);
    // An earlier try may have stopped halfway. Reuse what reached Stripe instead of billing twice.
    if (old?.status === "creating") { let l; try { l = await call("GET", "invoices", { customer: cu.customer, limit: 100 }); } catch (e) { oops(e, "check for an earlier invoice"); } for (const x of l.data || []) if (String(x.metadata?.edge_bill || "").startsWith(id + "#")) { if (x.status === "draft") { try { await call("DELETE", "invoices/" + encodeURIComponent(x.id)); } catch (e) { oops(e, "clear an unfinished invoice"); } } else if (x.status !== "void") { const f = fromStripe({ ...old, invoice: x.id, sentAt: old.sentAt || iso(), unsent: String(x.collection_method !== "charge_automatically"), auto: String(x.collection_method === "charge_automatically") }, x); await store.commit([{ coll: BILLS, id, fields: f }]); return showBill(f); } } }
    const base = { clinic: c.id, month, mode: a.mode, status: "creating", amount: String(total), attempt: tag.split("#")[1], startedAt: iso(), auto: String(auto), by: me.uid, number: "", url: "", due: "", invoice: "", paidAt: "", problem: "" };
    try { await store.commit([{ coll: BILLS, id, fields: base, ...(old ? {} : { createOnly: true }) }]); } catch (e) { if (!old && await store.get(BILLS, id)) fail(409, "This invoice is already being sent."); throw e; }
    let inv; try {
      inv = await call("POST", "invoices", { customer: cu.customer, collection_method: auto ? "charge_automatically" : "send_invoice", ...(auto ? { default_payment_method: cu.card } : { days_until_due: a.dueDays }), auto_advance: false, pending_invoice_items_behavior: "exclude", description: "EdgeClinical EHR for " + String(c.name).slice(0, 200) + ", " + monthName(month) + ". EdgeClinical EHR is a product of APRN Edge Inc.", metadata: { edge_bill: tag } }, "inv-" + tag);
      for (const [i, l] of lines.entries()) await call("POST", "invoiceitems", { customer: cu.customer, invoice: inv.id, amount: l.amount, currency: "usd", description: l.label }, "item-" + tag + "-" + i);
      const check = await call("GET", "invoices/" + encodeURIComponent(inv.id)); if (check.subtotal !== total) { await call("DELETE", "invoices/" + encodeURIComponent(inv.id)).catch(() => {}); throw Object.assign(new Error("total"), { code: "total" }); }
      inv = await call("POST", "invoices/" + encodeURIComponent(inv.id) + "/finalize", { auto_advance: true }, "fin-" + tag);
    } catch (e) { await store.commit([{ coll: BILLS, id, fields: { ...base, startedAt: iso(0) } }]); oops(e, "create this invoice"); }
    let problem = ""; try { inv = await call("POST", "invoices/" + encodeURIComponent(inv.id) + (auto ? "/pay" : "/send"), {}, (auto ? "pay-" : "send-") + tag); } catch (e) { problem = auto ? "The card payment didn\u2019t go through. Stripe may try again, or the clinic can pay from the link." : UNSENT; }
    const f = { ...fromStripe({ ...base, invoice: inv.id, sentAt: iso(), unsent: String(!auto && !!problem) }, inv), problem }; await store.commit([{ coll: BILLS, id, fields: f }, audit(c.id, me, "EdgeClinical invoice " + (f.number || "") + " for " + monthName(month) + ": " + usd(total) + (auto ? problem ? ", card payment failed" : ", charged to the saved card" : ", emailed"))]); return showBill(f);
  } finally { busy.delete(id); }
}

// ---- API ----
async function overview(a, call, month) {
  const report = await usageReport(month), all = (await store.query(BILLS)).filter(b => !a.ready || b.mode === a.mode); let bills = all.filter(b => b.month === report.month || !FINAL.includes(b.status)); if (call) bills = await refresh(bills, call);
  const customers = new Map((await store.query(CUSTOMERS)).filter(x => a.ready && x._id === custId(x.clinic, a)).map(x => [x.clinic, x])), names = new Map(report.clinics.map(c => [c.id, c.name]));
  return { stripe: { ready: a.ready, live: a.live, last4: a.last4, canStore: sealReady(), dueDays: a.dueDays }, month: report.month, finished: report.month < thisMonth(), stale: bills.some(b => b.stale),
    clinics: report.clinics.filter(c => c.name !== "Removed clinic").map(c => { const { lines, total } = invoiceLines(c, report, report.month), bill = bills.find(b => b.clinic === c.id && b.month === report.month); return { id: c.id, name: c.name, lines, total, billing: showCustomer(customers.get(c.id)), bill: bill && bill.status !== "void" ? showBill(bill) : null }; }),
    open: bills.filter(b => b.status === "open" && b.month !== report.month).map(b => ({ ...showBill(b), name: names.get(b.clinic) || "Removed clinic" })).sort((x, y) => x.month.localeCompare(y.month)) };
}
async function mine(c, a, call) {
  const id = a.ready ? custId(c.id, a) : "", cu = call && id ? await finishCard(await store.get(CUSTOMERS, id), call) : null; let bills = a.ready ? (await store.query(BILLS, [["clinic", c.id]])).filter(b => b.mode === a.mode && b.invoice && b.status !== "void") : []; if (call) bills = await refresh(bills.sort((x, y) => y.month.localeCompare(x.month)).slice(0, 24), call);
  return { clinic: c.id, name: c.name, ready: a.ready, live: a.live, billing: showCustomer(cu), bills: bills.map(showBill) };
}
const ORIGINS = () => [new URL(SITE).origin, "https://edgeclinicalehr.com", "https://www.edgeclinicalehr.com", ...(process.env.EDGE_AUTH === "mock" && !process.env.K_SERVICE ? ["http://127.0.0.1:" + process.env.PORT] : [])];
export async function clinicInvoicesApi(me, method, action, query, body, { fetchImpl } = {}) {
  const admin = me?.kind === "admin", sub = me?.kind === "staff" && me.role === "Subadministrator", b = body && typeof body === "object" ? body : {}; if (!admin && !sub) fail(403, "Only administrators can see EdgeClinical billing.");
  const a = await account(), call = a.ready ? caller(a, fetchImpl) : null;
  // A clinic's own bills: a subadministrator approved for Manage site, or the organization administrator.
  if (["mine", "card", "card-off"].includes(action)) {
    const id = String((method === "GET" ? query?.get("clinic") : b.clinic) || ""); if (sub) { if (id !== me.clinic) fail(403, "Not allowed."); const s = (await readRecord("staff", me.recordId || "-"))?.item; if (!s || s.clinic !== me.clinic || s.access?.status === "Suspended" || s.access?.consoleGranted !== true) fail(403, "Not allowed."); } const c = await clinicOf(id);
    if (method === "GET" && action === "mine") return mine(c, a, call); if (method !== "POST" || action === "mine") fail(405, "Method not allowed."); await need();
    const cid = custId(c.id, a), who = me.name || me.email || (admin ? "Organization administrator" : "Subadministrator");
    if (action === "card-off") { const cu = await store.get(CUSTOMERS, cid); if (cu?.card) { try { await call("POST", "payment_methods/" + encodeURIComponent(cu.card) + "/detach"); } catch (e) { if (e.status !== 404 && e.status !== 400) oops(e, "remove the card"); } await store.commit([{ coll: CUSTOMERS, id: cid, fields: { ...bare(cu), card: "", brand: "", last4: "", exp: "", pending: "" } }, audit(c.id, me, "Automatic payment of EdgeClinical invoices turned off")]); } return mine(c, a, call); }
    if (b.authorized !== true) fail(400, "Authorize automatic payments first."); if (!ORIGINS().includes(b.origin)) fail(400, "Open this from the EHR and try again."); const cu = await customer(c, a, call, emailFrom(b.email)); let s;
    try { s = await call("POST", "checkout/sessions", { mode: "setup", customer: cu.customer, currency: "usd", payment_method_types: ["card"], success_url: b.origin + "/app", cancel_url: b.origin + "/app", metadata: { edge_clinic: c.id } }); } catch (e) { oops(e, "open the card page"); } const url = link(s.url); if (!url) fail(502, "Stripe couldn\u2019t open the card page. Try again.");
    await store.commit([{ coll: CUSTOMERS, id: cid, fields: { ...bare(cu), pending: s.id, authBy: who, authRole: me.role || "Administrator", authUid: me.uid, authAt: iso() } }, audit(c.id, me, "Automatic payment of EdgeClinical invoices authorized by " + who + "; card page opened")]); return { url };
  }
  if (!admin) fail(403, "Only the organization administrator can bill clinics.");
  if (method === "GET" && action === "overview") return overview(a, call, query?.get("month"));
  if (method !== "POST") fail(405, "Method not allowed.");
  if (action === "key") {
    const key = String(b.key || "").trim(), kind = keyKind(key); if (!sealReady()) fail(409, "This server isn\u2019t set up to store keys yet."); if (/^pk_/.test(key)) fail(400, "That is the publishable key. Use the restricted or secret key, which starts with rk_ or sk_."); if (!kind) fail(400, "That doesn\u2019t look like a Stripe key. It starts with rk_live_ or sk_live_."); if (b.confirmed !== true) fail(400, "Confirm that this key belongs to APRN Edge Inc\u2019s Stripe account.");
    // Proves each permission with a made-up customer, an empty draft and a card page, then removes them. No one is billed or emailed.
    const t = caller({ row: { key: seal(key, BIND) } }, fetchImpl); let cu, what = "work with customers"; try { cu = (await t("POST", "customers", { name: "EdgeClinical connection check" })).id; what = "create invoices"; const i = await t("POST", "invoices", { customer: cu, auto_advance: false, collection_method: "send_invoice", days_until_due: 7 }); await t("DELETE", "invoices/" + encodeURIComponent(i.id)); what = "save cards on Stripe\u2019s page"; const s = await t("POST", "checkout/sessions", { mode: "setup", customer: cu, currency: "usd", payment_method_types: ["card"], success_url: SITE + "/app", cancel_url: SITE + "/app" }); await t("GET", "checkout/sessions/" + encodeURIComponent(s.id), { expand: ["setup_intent"] }); await t("POST", "checkout/sessions/" + encodeURIComponent(s.id) + "/expire"); what = "read saved cards"; await t("GET", "customers/" + encodeURIComponent(cu) + "/payment_methods", { limit: 1 }); }
    catch (e) { if (e.status === 401) fail(400, "Stripe didn\u2019t accept this key. Copy it again, or create a new one."); oops(e, what); } finally { if (cu) await t("DELETE", "customers/" + encodeURIComponent(cu)).catch(() => {}); }
    await store.commit([{ coll: ACCOUNT, id: "account", fields: { key: seal(key, BIND), live: String(kind === "live"), last4: key.slice(-4), dueDays: String(a.dueDays), savedAt: iso(), savedBy: me.uid } }]); return { saved: true, live: kind === "live" };
  }
  if (action === "due") { const d = Number(b.days); if (!DUE.includes(d)) fail(400, "Choose 7, 15 or 30 days."); await store.commit([{ coll: ACCOUNT, id: "account", fields: { ...bare(a.row || {}), dueDays: String(d) } }]); return { saved: true }; }
  if (action === "key-remove") { if (b.confirmed !== true) fail(400, "Confirm first."); if (a.row) await store.commit([{ coll: ACCOUNT, id: "account", fields: { ...bare(a.row), key: "", last4: "" } }]); return { saved: true }; }
  await need(); if (action === "send") return send(me, a, call, b);
  if (action === "void") {
    const c = await clinicOf(b.clinic), id = billId(c.id, String(b.month || ""), a), x = okId(id) && await store.get(BILLS, id); if (!x?.invoice) fail(404, "Invoice not found."); if (b.confirmed !== true) fail(400, "Confirm first."); const [now] = await refresh([x], call); if (now.status !== "open") fail(409, now.status === "paid" ? "This invoice is paid. Refund it in Stripe instead." : "This invoice can\u2019t be voided.");
    let i; try { i = await call("POST", "invoices/" + encodeURIComponent(x.invoice) + "/void"); } catch (e) { oops(e, "void this invoice"); } const f = fromStripe(now, i); await store.commit([{ coll: BILLS, id, fields: f }, audit(c.id, me, "EdgeClinical invoice " + f.number + " for " + monthName(x.month) + " voided")]); return showBill(f);
  }
  fail(404, "Not found.");
}
