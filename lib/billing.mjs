// License tracking for per-clinic monthly subscription billing.
//
// A billable license is an active clinician: a Clinician or Supervisor account, or
// a Subadministrator who is also a provider. Support and clerical staff are free,
// as advertised on /pricing (keep the default prices below the same as that page).
// Every change that starts or ends a license
// (added, suspended, restored, role change, moved to another clinic, deleted)
// is written by the server to the "billingEvents" collection. Clinics never
// load or write that collection, so the log can't be edited from the app.
// Each clinic is billed on its peak license count during the calendar month,
// plus its peak count of providers with the e-prescribing add-on. The unlimited AI scribe add-on is one
// price per clinic for any calendar month in which it was on ("billingScribe", written by lib/scribe.mjs).
import { store } from "./store.mjs";
import { sendMail, mailConfigured } from "./mailer.mjs";
import { allPlans, planAmounts, planFor } from "./billing-plans.mjs";

export const BILLABLE_ROLES = new Set(["Clinician", "Supervisor", "Subadministrator"]);
export const PRESCRIBER_ROLES = new Set(["Clinician", "Supervisor"]);
const DEFAULT_RATE = 49, DEFAULT_ERX_RATE = 31, DEFAULT_SCRIBE_RATE = 19;
const NOTIFY_TO = process.env.BILLING_NOTIFY_TO || process.env.CONTACT_TO || process.env.SMTP_USER || "";

export function licenseOf(item) {
  if (!item || typeof item !== "object" || !BILLABLE_ROLES.has(item.role)) return null;
  if (item.role === "Subadministrator" && !item.isProvider) return null;
  if ((item.access?.status || "Active") === "Suspended") return null;
  return { clinic: String(item.clinic || ""), role: item.role, name: String(item.name || "Unnamed"), erx: !!item.erx && (PRESCRIBER_ROLES.has(item.role) || (item.role === "Subadministrator" && !!item.isProvider)) };
}

// Compare a staff record before and after a change and describe license changes.
export function licenseChanges(prev, next, staffId, by, at = new Date().toISOString()) {
  const a = licenseOf(prev), b = licenseOf(next), out = [];
  const ev = (type, lic, reason) => out.push({ type, clinic: lic.clinic, staffId, name: lic.name, role: lic.role, erx: String(!!lic.erx), reason, by, at });
  if (a && b && a.clinic === b.clinic) {
    if (a.role !== b.role) ev("changed", b, "Role changed from " + a.role + " to " + b.role + (a.erx && !b.erx ? "; e-prescribing removed" : ""));
    else if (a.erx !== b.erx) ev("changed", b, b.erx ? "E-prescribing add-on turned on" : "E-prescribing add-on turned off");
    return out;
  }
  if (a) ev("removed", a, !next ? "Staff account deleted" : (next.access?.status === "Suspended" ? "Account suspended"
    : b ? "Moved to another clinic" : prev.role === next.role ? "No longer a provider" : "Role changed to " + (next.role || "a non-billable role")));
  if (b) ev("added", b, !prev ? "New account" : (prev.access?.status === "Suspended" && BILLABLE_ROLES.has(prev.role) ? "Account restored"
    : a ? "Moved from another clinic" : prev.role === next.role ? "Became a provider" : "Role changed from " + (prev.role || "another role")));
  return out;
}

export async function recordLicenseEvents(events, clinicName = id => id) {
  if (!events.length) return;
  await store.commit(events.map(e => ({ coll: "billingEvents", id: e.at.replace(/[^0-9]/g, "") + "-" + Math.random().toString(36).slice(2, 10), fields: e })));
  const added = events.filter(e => e.type === "added");
  if (!added.length || !NOTIFY_TO || !mailConfigured) return;
  const lines = await Promise.all(added.map(async e => "• " + e.name + " (" + e.role + ") at " + await clinicName(e.clinic) + " — " + e.reason));
  sendMail({
    to: NOTIFY_TO,
    subject: "New billable license" + (added.length > 1 ? "s" : "") + " — EdgeClinical EHR",
    text: "A billable license was added:\n\n" + lines.join("\n") + "\n\nAdded by: " + added[0].by + "\nTime: " + added[0].at + "\n\nSee Administration → Usage & billing for the monthly totals.",
    html: "<p>A billable license was added:</p><ul>" + lines.map(l => "<li>" + l.slice(2).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])) + "</li>").join("") + "</ul><p>Added by: " + added[0].by.replace(/[&<>]/g, "") + "</p><p>See Administration → Usage &amp; billing for the monthly totals.</p>"
  }).catch(err => console.error("license notification failed", err.message));
}

const monthBounds = m => {
  const [y, mo] = m.split("-").map(Number);
  return [new Date(Date.UTC(y, mo - 1, 1)).toISOString(), new Date(Date.UTC(y, mo, 1)).toISOString()];
};

export async function billingSettings() {
  const d = await store.get("billing", "settings");
  const num = (v, dflt) => v !== undefined && v !== null && v !== "" && isFinite(Number(v)) ? Number(v) : dflt;
  return { rate: num(d?.rate, DEFAULT_RATE), erxRate: num(d?.erxRate, DEFAULT_ERX_RATE), scribeRate: num(d?.scribeRate, DEFAULT_SCRIBE_RATE) };
}

export async function saveBillingSettings(body) {
  const rate = Math.round(Number(body?.rate) * 100) / 100, erxRate = Math.round(Number(body?.erxRate) * 100) / 100;
  if (!isFinite(rate) || rate < 0 || rate > 100000) throw Object.assign(new Error("Enter a valid monthly price per license."), { status: 400 });
  if (!isFinite(erxRate) || erxRate < 0 || erxRate > 100000) throw Object.assign(new Error("Enter a valid monthly price for the e-prescribing add-on."), { status: 400 });
  const scribeRate = body?.scribeRate === undefined ? (await billingSettings()).scribeRate : Math.round(Number(body.scribeRate) * 100) / 100;
  if (!isFinite(scribeRate) || scribeRate < 0 || scribeRate > 100000) throw Object.assign(new Error("Enter a valid monthly price for unlimited AI scribe."), { status: 400 });
  await store.commit([{ coll: "billing", id: "settings", fields: { rate, erxRate, scribeRate, updatedAt: new Date().toISOString() } }]);
  return { rate, erxRate, scribeRate };
}

export async function usageReport(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || "")) month = new Date().toISOString().slice(0, 7);
  const [start, end] = monthBounds(month);
  const staffDocs = await store.query("records", [["coll", "staff"]]);
  const clinicDocs = await store.query("records", [["coll", "clinics"]]);
  const clinics = new Map(clinicDocs.map(d => { try { const c = JSON.parse(d.data); return [String(c.id), String(c.name || c.id)]; } catch { return [d.rid, d.rid]; } }));
  let events = await store.query("billingEvents", []);
  // First run: start tracking any license that already existed before this log.
  const tracked = new Set(events.map(e => e.staffId));
  const baseline = [];
  for (const d of staffDocs) {
    let item; try { item = JSON.parse(d.data); } catch { continue; }
    const lic = licenseOf(item);
    if (lic && !tracked.has(String(item.id))) baseline.push({ type: "added", clinic: lic.clinic, staffId: String(item.id), name: lic.name, role: lic.role, erx: String(lic.erx), reason: "Existing license when tracking began", by: "System", at: new Date().toISOString() });
  }
  // Someone logged as billable under earlier rules who no longer is stops counting from now on.
  const last = new Map(); for (const e of [...events].sort((a, b) => String(a.at).localeCompare(String(b.at)))) last.set(e.staffId, e);
  for (const d of staffDocs) {
    let item; try { item = JSON.parse(d.data); } catch { continue; }
    const e = last.get(String(item.id));
    if (e && e.type !== "removed" && !licenseOf(item)) baseline.push({ type: "removed", clinic: e.clinic, staffId: e.staffId, name: e.name, role: e.role, erx: String(e.erx), reason: "No longer a billable license", by: "System", at: new Date().toISOString() });
  }
  if (baseline.length) { await recordLicenseEvents(baseline); events = events.concat(baseline); }
  events.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const active = new Map(); // clinic -> Map(staffId -> {name, role})
  const stats = new Map();
  const st = c => { if (!stats.has(c)) stats.set(c, { startCount: 0, peak: 0, erxStart: 0, erxPeak: 0, added: 0, removed: 0, events: [] }); return stats.get(c); };
  const erxCount = m => [...m.values()].filter(x => x.erx).length;
  const set = c => { if (!active.has(c)) active.set(c, new Map()); return active.get(c); };
  let started = false;
  const snapStart = () => { for (const [c, m] of active) { const s = st(c); s.startCount = s.peak = m.size; s.erxStart = s.erxPeak = erxCount(m); } started = true; };
  for (const e of events) {
    if (!started && e.at >= start) snapStart();
    if (e.at >= end) break;
    const m = set(e.clinic);
    const erx = e.erx === "true" || e.erx === true;
    if (e.type === "added") m.set(e.staffId, { name: e.name, role: e.role, erx });
    else if (e.type === "removed") m.delete(e.staffId);
    else if (e.type === "changed" && m.has(e.staffId)) m.set(e.staffId, { name: e.name, role: e.role, erx });
    if (started) {
      const s = st(e.clinic);
      s.peak = Math.max(s.peak, m.size);
      s.erxPeak = Math.max(s.erxPeak, erxCount(m));
      if (e.type === "added") s.added++;
      if (e.type === "removed") s.removed++;
      s.events.push({ at: e.at, type: e.type, name: e.name, role: e.role, erx, reason: e.reason, by: e.by });
    }
  }
  if (!started) snapStart();
  const { rate, erxRate, scribeRate } = await billingSettings();
  const plans = await allPlans(), scribe = new Map();
  for (const e of (await store.query("billingScribe", [])).sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    if (e.at >= end) break;
    const x = scribe.get(e.clinic) || { on: false, billed: false }, on = e.on === "true"; if (!scribe.has(e.clinic)) scribe.set(e.clinic, x);
    if (e.at >= start) { x.billed ||= x.on || on; st(e.clinic).events.push({ at: e.at, type: "changed", name: "Unlimited AI scribe", role: "", erx: false, reason: on ? "Add-on turned on" : "Add-on turned off", by: e.by }); }
    x.on = on;
  }
  for (const x of scribe.values()) x.billed ||= x.on;
  for (const s of stats.values()) s.events.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const ids = new Set([...clinics.keys(), ...active.keys(), ...stats.keys()]);
  const rows = [...ids].filter(id => id && id !== "__all__").map(id => {
    const s = st(id), cur = [...(active.get(id) || new Map()).values()].sort((a, b) => a.name.localeCompare(b.name));
    const sc = scribe.get(id), plan = clinics.has(id) ? planFor(plans, id, month) : null, { licenseAmount, erxAmount, scribeAmount } = planAmounts(plan, { peak: s.peak, erxPeak: s.erxPeak, scribeBilled: !!sc?.billed }, { rate, erxRate, scribeRate });
    return { id, name: clinics.get(id) || "Removed clinic", endCount: cur.length, erxEnd: cur.filter(x => x.erx).length, licenses: cur, startCount: s.startCount, peak: s.peak, erxStart: s.erxStart, erxPeak: s.erxPeak, added: s.added, removed: s.removed, events: s.events, plan, licenseAmount, erxAmount, scribeOn: !!sc?.on, scribeBilled: sc?.billed ? 1 : 0, scribeAmount, amount: Math.round((licenseAmount + erxAmount + scribeAmount) * 100) / 100 };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const sum = k => Math.round(rows.reduce((n, r) => n + r[k], 0) * 100) / 100;
  return { month, rate, erxRate, scribeRate, basis: "Peak active licenses and peak e-prescribing add-ons during the month", billableRoles: ["Clinician", "Supervisor", "Subadministrator (providers only)"], prescriberRoles: [...PRESCRIBER_ROLES], clinics: rows,
    totals: { peak: sum("peak"), erxPeak: sum("erxPeak"), licenseAmount: sum("licenseAmount"), erxAmount: sum("erxAmount"), scribeBilled: sum("scribeBilled"), scribeAmount: sum("scribeAmount"), amount: sum("amount") } };
}
