// Minimal SMTP sender for account emails (no third-party packages).
// Configure with env: SMTP_HOST, SMTP_PORT (465 = TLS, 587 = STARTTLS),
// SMTP_USER, SMTP_PASS, MAIL_FROM (e.g. "EdgeClinical EHR <no-reply@edgeclinicalehr.com>").
import tls from "node:tls";
import net from "node:net";
import crypto from "node:crypto";

const cfg = {
  host: process.env.SMTP_HOST || "",
  port: Number(process.env.SMTP_PORT || 465),
  user: process.env.SMTP_USER || "",
  pass: process.env.SMTP_PASS || "",
  from: process.env.MAIL_FROM || (process.env.SMTP_USER ? "EdgeClinical EHR <" + process.env.SMTP_USER + ">" : "")
};
export const mailConfigured = Boolean(cfg.host && cfg.user && cfg.pass && cfg.from);
export const mockMail = [];

function session(socket) {
  let buf = "", waiter = null;
  const complete = () => /(^|\r\n)\d{3} [^\r\n]*\r\n$/.test(buf);
  const deliver = () => { if (waiter && complete()) { const text = buf, w = waiter; buf = ""; waiter = null; w(text); } };
  const onData = d => { buf += d.toString("utf8"); deliver(); };
  socket.on("data", onData);
  const read = () => new Promise((resolve, reject) => {
    const t = setTimeout(() => { waiter = null; reject(new Error("SMTP timeout")); }, 20000);
    waiter = text => { clearTimeout(t); resolve(text); };
    deliver();
  });
  const cmd = async (line, expect) => {
    if (line !== null) socket.write(line + "\r\n");
    const reply = await read();
    const last = reply.trim().split("\r\n").pop();
    if (!last.startsWith(expect)) throw new Error("SMTP error: " + last);
    return reply;
  };
  return { cmd, detach: () => socket.off("data", onData) };
}

// Creates the socket and starts listening right away, so the server's greeting is never missed.
function connect(host, port, secure) {
  const socket = secure ? tls.connect({ host, port, servername: net.isIP(host) ? undefined : host }) : net.connect({ host, port });
  socket.setTimeout(30000, () => socket.destroy(new Error("SMTP connection timeout")));
  const s = session(socket);
  const ready = new Promise((resolve, reject) => { socket.once(secure ? "secureConnect" : "connect", resolve); socket.once("error", reject); });
  return { socket, s, ready };
}

const encodeHeader = s => /^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + Buffer.from(s).toString("base64") + "?=";
const addr = s => (String(s).match(/<([^>]+)>/) || [null, s])[1].trim();

// Patient emails show the clinic as the sender. The address itself stays the verified MAIL_FROM address.
export function fromHeader(from, name) {
  const clean = String(name || "").replace(/[\u0000-\u001f\u007f<>"\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 70);
  if (!clean) return from;
  return (/^[\x20-\x7e]*$/.test(clean) ? '"' + clean + '"' : encodeHeader(clean)) + " <" + addr(from) + ">";
}
export async function sendMail({ to, subject, text, html, replyTo = "", fromName = "" }) {
  if (/[\r\n]/.test(to + subject + replyTo)) throw new Error("Invalid header");
  if (!mailConfigured) { mockMail.push({ to, subject, text, replyTo, html, fromName }); console.log("[mail not configured] " + subject + " -> " + to); return; }
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : cfg.port === 465;
  let { socket, s, ready } = connect(cfg.host, cfg.port, secure);
  await ready;
  await s.cmd(null, "2");
  await s.cmd("EHLO edgeclinicalehr.com", "2");
  if (!secure) {
    await s.cmd("STARTTLS", "2");
    s.detach();
    socket = tls.connect({ socket, servername: net.isIP(cfg.host) ? undefined : cfg.host });
    s = session(socket);
    await new Promise((resolve, reject) => { socket.once("secureConnect", resolve); socket.once("error", reject); });
    await s.cmd("EHLO edgeclinicalehr.com", "2");
  }
  await s.cmd("AUTH PLAIN " + Buffer.from("\0" + cfg.user + "\0" + cfg.pass).toString("base64"), "2");
  await s.cmd("MAIL FROM:<" + addr(cfg.from) + ">", "2");
  await s.cmd("RCPT TO:<" + to + ">", "2");
  await s.cmd("DATA", "3");
  const boundary = "b" + crypto.randomBytes(12).toString("hex");
  const domain = addr(cfg.from).split("@")[1] || "edgeclinicalehr.com";
  const body = [
    "From: " + fromHeader(cfg.from, fromName),
    "To: <" + to + ">",
    ...(replyTo ? ["Reply-To: <" + replyTo + ">"] : []),
    "Subject: " + encodeHeader(subject),
    "Date: " + new Date().toUTCString(),
    "Message-ID: <" + crypto.randomUUID() + "@" + domain + ">",
    "MIME-Version: 1.0",
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
    "",
    "--" + boundary,
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(text).toString("base64").replace(/.{76}/g, "$&\r\n"),
    "--" + boundary,
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(html).toString("base64").replace(/.{76}/g, "$&\r\n"),
    "--" + boundary + "--",
    ""
  ].join("\r\n");
  await s.cmd(body + "\r\n.", "2");
  await s.cmd("QUIT", "2").catch(() => {});
  socket.end();
}
