// Stripe, called directly over HTTPS. Each clinic is paid into its own connected Stripe account; the EHR never
// holds money and never sees a card number (patients type it on Stripe's own page).
//   EDGE_STRIPE_MODE             off (default), test (Stripe's test mode), live, or demo (made-up; memory test store only)
//   EDGE_STRIPE_SECRET_KEY       the platform's Stripe secret or restricted key, from Secret Manager
//   EDGE_STRIPE_WEBHOOK_SECRET   signing secret of the webhook that listens to connected accounts
// Nothing sent to Stripe names a patient, a visit type or a condition.
import crypto from "node:crypto";
const env = k => String(process.env[k] || "").trim();
export function stripeConfig() {
  const mode = env("EDGE_STRIPE_MODE"), key = env("EDGE_STRIPE_SECRET_KEY"), hook = env("EDGE_STRIPE_WEBHOOK_SECRET");
  if (mode === "demo" && process.env.EDGE_STORE === "memory" && !process.env.K_SERVICE) return { mode, ready: true, live: false, hook: hook || "whsec_demo", missing: [] };
  const missing = [], on = ["test", "live"].includes(mode);
  if (!on) missing.push("Stripe to be switched on");
  if (!new RegExp("^(sk|rk)_" + (mode === "test" ? "test" : "live") + "_\\w{10,}$").test(key)) missing.push("the EHR's Stripe key");
  if (!/^whsec_\w{8,}$/.test(hook)) missing.push("Stripe's webhook signing secret");
  return { mode: on ? mode : "off", ready: !missing.length, live: mode === "live", key, hook, missing };
}
function flat(o, prefix = "", out = []) { for (const [k, v] of Object.entries(o)) { const n = prefix ? prefix + "[" + k + "]" : k; if (v && typeof v === "object") flat(v, n, out); else if (v !== undefined && v !== null) out.push([n, String(v)]); } return out; }
export async function stripeCall(method, path, params = {}, { account = "", idempotency = "", fetchImpl = fetch } = {}) {
  const c = stripeConfig(); if (!c.ready || c.mode === "demo") throw Object.assign(new Error("Stripe isn't connected."), { code: "not_ready" });
  const body = new URLSearchParams(flat(params)), get = method === "GET", q = get && String(body) ? "?" + body : "";
  let r, j;
  try {
    r = await fetchImpl("https://api.stripe.com/v1/" + path + q, { method, redirect: "error", signal: AbortSignal.timeout(20000), headers: { Authorization: "Bearer " + c.key, "Stripe-Version": "2024-06-20", ...(account ? { "Stripe-Account": account } : {}), ...(idempotency ? { "Idempotency-Key": idempotency } : {}), ...(get ? {} : { "Content-Type": "application/x-www-form-urlencoded" }) }, ...(get ? {} : { body }) });
    j = await r.json();
  } catch (e) { console.error("stripe request", e.name); throw Object.assign(new Error("Stripe didn't answer."), { code: "unreachable" }); }
  // Only the code is logged; messages can repeat what was sent.
  if (!r.ok) { console.error("stripe status", r.status, String(j?.error?.code || j?.error?.type || "").slice(0, 60)); throw Object.assign(new Error("Stripe refused the request."), { code: String(j?.error?.code || r.status), status: r.status }); }
  return j;
}
// Stripe signs "<time>.<exact body>" with the endpoint's secret. Several v1 signatures can appear while a secret is
// being replaced, and any one may match. Other entries in the header are ignored.
export function verifyWebhook(header, raw, secret, now = Date.now(), tolerance = 300) {
  const parts = String(header || "").split(",").map(x => { const i = x.indexOf("="); return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; });
  const t = parts.find(p => p[0] === "t")?.[1]; if (!/^\d{9,12}$/.test(t || "") || !secret) return null;
  const want = crypto.createHmac("sha256", secret).update(t + ".").update(raw).digest();
  const ok = parts.filter(p => p[0] === "v1" && /^[0-9a-f]{64}$/.test(p[1])).some(p => crypto.timingSafeEqual(Buffer.from(p[1], "hex"), want));
  if (!ok || Math.abs(now / 1000 - Number(t)) > tolerance) return null;
  try { return JSON.parse(Buffer.from(raw).toString("utf8")); } catch { return null; }
}
export function signWebhook(raw, secret, now = Date.now()) { const t = Math.floor(now / 1000); return "t=" + t + ",v1=" + crypto.createHmac("sha256", secret).update(t + "." + raw).digest("hex"); }
