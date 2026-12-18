// "Contact us" form on the public site. Sends the message to the clinic's
// support mailbox. Rate limited and screened for bots; never stores anything.
import { sendMail, mailConfigured } from "./mailer.mjs";
import { HttpError } from "./api.mjs";

const TO = process.env.CONTACT_TO || process.env.SMTP_USER || "";
const perIp = new Map();
let windowStart = Date.now(), windowCount = 0;
const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
const esc = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export async function contact(body, ip) {
  if (clean(body?.website, 200)) return { ok: true };              // honeypot: bots fill hidden field
  if (Number(body?.elapsed) > 0 && Number(body.elapsed) < 2500) return { ok: true }; // submitted too fast to be a person
  const name = clean(body?.name, 120), email = clean(body?.email, 254).toLowerCase(),
    org = clean(body?.organization, 160), phone = clean(body?.phone, 40), topic = clean(body?.topic, 60),
    message = clean(body?.message, 4000);
  if (!name) throw new HttpError(400, "Enter your name.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
  if (message.length < 5) throw new HttpError(400, "Enter a message.");
  const now = Date.now();
  if (now - windowStart > 3600_000) { windowStart = now; windowCount = 0; }
  const times = (perIp.get(ip) || []).filter(t => now - t < 3600_000);
  if (times.length >= 5 || windowCount >= 60) throw new HttpError(429, "Too many messages. Please try again later.");
  times.push(now); perIp.set(ip, times); windowCount++;
  if (perIp.size > 5000) for (const [k, v] of perIp) if (!v.some(t => now - t < 3600_000)) perIp.delete(k);
  if (!TO && mailConfigured) throw new HttpError(503, "Contact form is not available right now.");
  const rows = [["Name", name], ["Email", email], ["Organization", org], ["Phone", phone], ["Topic", topic]].filter(r => r[1]);
  const text = rows.map(([k, v]) => k + ": " + v).join("\n") + "\n\n" + message + "\n\n— Sent from the EdgeClinical EHR website contact form";
  const html = '<table style="font-family:Arial,sans-serif;font-size:14px">' + rows.map(([k, v]) => '<tr><td style="color:#5b6f6a;padding:2px 12px 2px 0">' + k + '</td><td>' + esc(v) + "</td></tr>").join("") +
    '</table><p style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap;margin-top:16px">' + esc(message) + '</p><p style="font-family:Arial,sans-serif;font-size:12px;color:#5b6f6a">Sent from the EdgeClinical EHR website contact form. Reply to this email to answer ' + esc(name) + '.</p>';
  await sendMail({ to: TO || "contact@example.invalid", subject: "Website contact: " + (topic || "General question") + " — " + name.replace(/[\r\n]/g, " "), text, html, replyTo: email });
  return { ok: true };
}
