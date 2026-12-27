// Special subscription billing for a clinic site: one monthly price for the site, or its own price per
// clinician, in place of the standard price. Only the organization administrator sets or approves a plan;
// a subadministrator can ask. Plans are kept as a history and never changed: the one approved last, among
// those already started, applies to a month, and a plan can't start in a month that has passed.
import crypto from "node:crypto";
import { store } from "./store.mjs";

const PLANS = "billingPlans", ASKS = "billingPlanRequests";
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
export const thisMonth = () => new Date().toISOString().slice(0, 7);
const month = v => /^\d{4}-(0[1-9]|1[0-2])$/.test(v || "");
const MODES = ["standard", "site", "clinician"], ADDON = ["standard", "included", "special"];
const line = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/ +/g, " ").trim().slice(0, n);
const money = (v, what) => { const n = Math.round(Number(v) * 100) / 100; if (v === "" || v === null || v === undefined || !Number.isFinite(n) || n < 0 || n > 100000) fail(400, "Enter " + what + "."); return n; };
const bare = ({ _id, ...f }) => f;
const plan = d => ({ clinic: d.clinic, mode: d.mode, price: Number(d.price || 0), erx: d.erx, erxPrice: Number(d.erxPrice || 0), scribe: d.scribe, scribePrice: Number(d.scribePrice || 0), starts: d.starts, ends: d.ends || "", note: d.note || "", by: d.by, at: d.at });

export async function allPlans() { return (await store.query(PLANS)).map(plan).sort((a, b) => a.at.localeCompare(b.at)); }
// The plan for a clinic in a month, or null for standard billing.
export function planFor(plans, clinic, m) {
  const p = plans.filter(x => x.clinic === clinic && x.starts <= m).at(-1);
  return p && p.mode !== "standard" && (!p.ends || m <= p.ends) ? p : null;
}
export function planAmounts(p, { peak, erxPeak, scribeBilled }, std) {
  const cents = n => Math.round(n * 100) / 100, add = (kind, price, count, normal) => cents(count * (kind === "included" ? 0 : kind === "special" ? price : normal));
  if (!p) return { licenseAmount: cents(peak * std.rate), erxAmount: cents(erxPeak * std.erxRate), scribeAmount: scribeBilled ? std.scribeRate : 0 };
  return { licenseAmount: p.mode === "site" ? p.price : cents(peak * p.price), erxAmount: add(p.erx, p.erxPrice, erxPeak, std.erxRate), scribeAmount: add(p.scribe, p.scribePrice, scribeBilled ? 1 : 0, std.scribeRate) };
}
const clinicOf = async id => { const d = /^[\w-]{1,120}$/.test(id || "") && await store.get("records", "clinics__" + id); if (!d) fail(404, "Clinic not found."); return JSON.parse(d.data); };
export async function savePlan(me, b) {
  if (me.kind !== "admin") fail(403, "Only the organization administrator can set special billing.");
  const c = await clinicOf(b?.clinic), now = thisMonth(); if (!MODES.includes(b.mode)) fail(400, "Choose how to bill this site.");
  if (!month(b.starts) || b.starts < now) fail(400, "Choose this month or a later month to start."); if (b.starts > (Number(now.slice(0, 4)) + 2) + now.slice(4)) fail(400, "Choose a start within two years.");
  if (b.ends && (!month(b.ends) || b.ends < b.starts)) fail(400, "The last month must be on or after the start.");
  const std = b.mode === "standard", erx = std ? "standard" : b.erx, scribe = std ? "standard" : b.scribe; if (!ADDON.includes(erx) || !ADDON.includes(scribe)) fail(400, "Choose how add-ons are billed.");
  const f = { clinic: c.id, mode: b.mode, price: std ? 0 : money(b.price, b.mode === "site" ? "the monthly price for the site" : "the monthly price per clinician"), erx, erxPrice: erx === "special" ? money(b.erxPrice, "the e-prescribing price") : 0, scribe, scribePrice: scribe === "special" ? money(b.scribePrice, "the AI scribe price") : 0, starts: b.starts, ends: std ? "" : b.ends || "", note: line(b.note, 300), by: me.email || "Organization administrator", at: new Date().toISOString() };
  const ask = await store.get(ASKS, c.id);
  await store.commit([{ coll: PLANS, id: f.at.replace(/\D/g, "") + "-" + crypto.randomBytes(4).toString("hex"), createOnly: true, fields: f }, ...(ask?.status === "pending" ? [{ coll: ASKS, id: c.id, fields: { ...bare(ask), status: "approved", decidedAt: f.at } }] : [])]);
  return { saved: true, plan: plan(f) };
}
export async function askPlan(me, clinic, note) {
  const c = await clinicOf(clinic), at = new Date().toISOString();
  await store.commit([{ coll: ASKS, id: c.id, fields: { clinic: c.id, note: line(note, 300), by: me.name || me.role || "Subadministrator", uid: me.uid || "", at, status: "pending" } }]);
  return { asked: true };
}
export const asks = async () => (await store.query(ASKS)).filter(x => x.status === "pending").map(x => ({ clinic: x.clinic, note: x.note || "", by: x.by, at: x.at }));
export async function billingPlansApi(me, method, body) {
  if (me.kind !== "admin") fail(403, "Only the organization administrator can see special billing.");
  if (method === "GET") return { plans: await allPlans(), requests: await asks(), month: thisMonth() };
  if (body?.action === "decline") { const a = await store.get(ASKS, String(body.clinic || "")); if (a?.status === "pending") await store.commit([{ coll: ASKS, id: a._id, fields: { ...bare(a), status: "declined", decidedAt: new Date().toISOString() } }]); return { declined: true }; }
  if (body?.action === "save") return savePlan(me, body);
  fail(400, "Unknown action.");
}
