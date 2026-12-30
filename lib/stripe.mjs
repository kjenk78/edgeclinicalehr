// Stripe, called directly over HTTPS. Each clinic is paid into its own Stripe account with its own key, which the
// organization administrator enters in the EHR. The EHR never holds money and never sees a card number (patients type
// it on Stripe's own page). Nothing sent to Stripe names a patient, a visit type or a condition.
// EDGE_STRIPE_MODE is optional: "off" stops every clinic at once; "demo" is a pretend card page for the memory test store.
import crypto from "node:crypto";
const env = k => String(process.env[k] || "").trim();
export const demo = () => env("EDGE_STRIPE_MODE") === "demo" && process.env.EDGE_STORE === "memory" && !process.env.K_SERVICE;
// Clinic keys are encrypted with a key kept in Secret Manager. The saved value says which one, so adding another later is safe.
function master(which) {
  if (process.env.EDGE_AUTH === "mock" && process.env.EDGE_STORE === "memory" && !process.env.K_SERVICE) return crypto.createHash("sha256").update("mock-stripe").digest();
  const b = Buffer.from(env(which === "c" ? "CSMD_CRED_KEY" : "EDGE_MFA_KEY"), "base64"); return b.length === 32 ? Buffer.from(crypto.hkdfSync("sha256", b, "edgeclinical", "stripe-key-v1", 32)) : null;
}
const which = () => master("c") ? "c" : master("m") ? "m" : "";
export const sealReady = () => !!which();
export const stripeAvailable = () => env("EDGE_STRIPE_MODE") !== "off" && !!which();
export function seal(text, bind) { const w = which(), k = w && master(w); if (!k) throw new Error("no key"); const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", k, iv); c.setAAD(Buffer.from(bind)); const ct = Buffer.concat([c.update(text, "utf8"), c.final()]); return [w, ...[iv, c.getAuthTag(), ct].map(b => b.toString("base64"))].join("."); }
export function unseal(v, bind) { const [w, ...r] = String(v).split("."), [iv, tag, ct] = r.map(x => Buffer.from(x, "base64")), d = crypto.createDecipheriv("aes-256-gcm", master(w), iv); d.setAAD(Buffer.from(bind)); d.setAuthTag(tag); return Buffer.concat([d.update(ct), d.final()]).toString("utf8"); }
export const keyKind = k => /^(sk|rk)_live_\w{16,250}$/.test(k) ? "live" : /^(sk|rk)_test_\w{16,250}$/.test(k) ? "test" : "";
function flat(o, prefix = "", out = []) { for (const [k, v] of Object.entries(o)) { const n = prefix ? prefix + "[" + k + "]" : k; if (v && typeof v === "object") flat(v, n, out); else if (v !== undefined && v !== null) out.push([n, String(v)]); } return out; }
export async function stripeCall(method, path, params = {}, { key = "", idempotency = "", fetchImpl = fetch } = {}) {
  if (!keyKind(key) || !stripeAvailable()) throw Object.assign(new Error("Stripe isn't connected."), { code: "not_ready" });
  const body = new URLSearchParams(flat(params)), get = method === "GET", q = get && String(body) ? "?" + body : "";
  let r, j;
  try {
    r = await fetchImpl("https://api.stripe.com/v1/" + path + q, { method, redirect: "error", signal: AbortSignal.timeout(20000), headers: { Authorization: "Bearer " + key, "Stripe-Version": "2024-06-20", ...(idempotency ? { "Idempotency-Key": idempotency } : {}), ...(get ? {} : { "Content-Type": "application/x-www-form-urlencoded" }) }, ...(get ? {} : { body }) });
    j = await r.json();
  } catch (e) { console.error("stripe request", e.name); throw Object.assign(new Error("Stripe didn't answer."), { code: "unreachable" }); }
  // Only the code is logged; messages can repeat what was sent.
  if (!r.ok) { console.error("stripe status", r.status, String(j?.error?.code || j?.error?.type || "").slice(0, 60)); throw Object.assign(new Error("Stripe refused the request."), { code: String(j?.error?.code || r.status), status: r.status, needs: [...new Set(String(j?.error?.message || "").match(/\brak_[a-z_]{3,60}/g) || [])] }); }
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
