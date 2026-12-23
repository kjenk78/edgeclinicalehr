// Text messages through Twilio's REST API (no third-party packages).
// Configure on the Cloud Run service (never in the browser):
//   TWILIO_ACCOUNT_SID   (AC...)
//   TWILIO_AUTH_TOKEN    or TWILIO_API_KEY_SID + TWILIO_API_KEY_SECRET
//   TWILIO_MESSAGING_SERVICE_SID (MG..., preferred)  or  TWILIO_FROM (+1XXXXXXXXXX)
// Twilio handles STOP / HELP replies automatically for registered numbers.
// Or SignalWire (Twilio-compatible API; used when set, ahead of Twilio):
//   SIGNALWIRE_SPACE (yourspace.signalwire.com), SIGNALWIRE_PROJECT_ID, SIGNALWIRE_API_TOKEN, SIGNALWIRE_FROM (+1XXXXXXXXXX)
const env = k => String(process.env[k] || "").trim();
const MOCK = env("EDGE_SMS") === "mock"; // local testing only
export const smsOutbox = [];

const signalwire = () => !!(env("SIGNALWIRE_SPACE") && env("SIGNALWIRE_PROJECT_ID") && env("SIGNALWIRE_API_TOKEN") && env("SIGNALWIRE_FROM"));
export function smsConfigured() {
  if (MOCK) return true;
  if (signalwire()) return true;
  const auth = env("TWILIO_AUTH_TOKEN") || (env("TWILIO_API_KEY_SID") && env("TWILIO_API_KEY_SECRET"));
  return !!(env("TWILIO_ACCOUNT_SID") && auth && (env("TWILIO_MESSAGING_SERVICE_SID") || env("TWILIO_FROM")));
}

export function smsSender() {
  if (MOCK) return { mode: "test", from: "mock" };
  if (signalwire()) return { mode: "SignalWire number", from: env("SIGNALWIRE_FROM").replace(/\d(?=\d{4})/g, "\u2022") };
  const ms = env("TWILIO_MESSAGING_SERVICE_SID"), from = env("TWILIO_FROM");
  return ms ? { mode: "Messaging Service", from: ms.slice(0, 4) + "\u2026" + ms.slice(-4) } : from ? { mode: "Phone number", from: from.replace(/\d(?=\d{4})/g, "\u2022") } : { mode: "", from: "" };
}

// US-centric normalization to E.164. Returns "" when the number can't be used.
export function e164(phone) {
  const raw = String(phone || "").trim();
  if (/^\+[1-9]\d{7,14}$/.test(raw.replace(/[\s().-]/g, ""))) return raw.replace(/[\s().-]/g, "");
  const d = raw.replace(/\D/g, "");
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d[0] === "1") return "+" + d;
  return "";
}
export const last4 = to => "\u2022\u2022\u2022" + String(to).slice(-4);

export async function sendSms(to, body) {
  const num = e164(to);
  if (!num) throw Object.assign(new Error("Not a valid mobile number."), { code: "invalid_number" });
  const text = String(body || "").slice(0, 640);
  if (MOCK) { smsOutbox.push({ to: num, body: text }); return { sid: "SMmock" + smsOutbox.length, status: "queued", to: num }; }
  if (!smsConfigured()) throw Object.assign(new Error("Text messaging isn't connected yet."), { code: "not_configured" });
  if (signalwire()) {
    const space = env("SIGNALWIRE_SPACE").replace(/^https?:\/\//, "").replace(/\/.*$/, ""), proj = env("SIGNALWIRE_PROJECT_ID");
    if (!/^[a-z0-9-]+\.signalwire\.com$/i.test(space)) throw Object.assign(new Error("SIGNALWIRE_SPACE must look like yourspace.signalwire.com."), { code: "not_configured" });
    const r = await fetch("https://" + space + "/api/laml/2010-04-01/Accounts/" + encodeURIComponent(proj) + "/Messages.json", {
      method: "POST",
      headers: { Authorization: "Basic " + Buffer.from(proj + ":" + env("SIGNALWIRE_API_TOKEN")).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: num, From: env("SIGNALWIRE_FROM"), Body: text })
    });
    const k = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(k.message || "SignalWire error " + r.status), { code: String(k.code || r.status) });
    return { sid: k.sid, status: k.status, to: num };
  }
  const sid = env("TWILIO_ACCOUNT_SID");
  const user = env("TWILIO_API_KEY_SID") || sid, pass = env("TWILIO_API_KEY_SID") ? env("TWILIO_API_KEY_SECRET") : env("TWILIO_AUTH_TOKEN");
  const form = new URLSearchParams({ To: num, Body: text });
  if (env("TWILIO_MESSAGING_SERVICE_SID")) form.set("MessagingServiceSid", env("TWILIO_MESSAGING_SERVICE_SID")); else form.set("From", env("TWILIO_FROM"));
  const res = await fetch("https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(sid) + "/Messages.json", {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(user + ":" + pass).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: form
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.message || "Twilio error " + res.status), { code: String(j.code || res.status) });
  return { sid: j.sid, status: j.status, to: num };
}
