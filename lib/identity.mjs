// Identity: verifies Identity Platform ID tokens and performs admin account
// operations (create account, send activation email) with the Cloud Run
// service account. No third-party packages.
import crypto from "node:crypto";
import { sendMail, mailConfigured } from "./mailer.mjs";

const PROJECT = process.env.GOOGLE_CLOUD_PROJECT || process.env.PROJECT_ID || "";
const CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const TOOLKIT = "https://identitytoolkit.googleapis.com/v1";

let certCache = { at: 0, maxAge: 0, certs: {} };

async function certs() {
  if (Date.now() - certCache.at < certCache.maxAge && Object.keys(certCache.certs).length) return certCache.certs;
  const res = await fetch(CERTS_URL);
  if (!res.ok) throw new Error("Unable to load token signing keys");
  const maxAge = Number((res.headers.get("cache-control") || "").match(/max-age=(\d+)/)?.[1] || 3600) * 1000;
  certCache = { at: Date.now(), maxAge, certs: await res.json() };
  return certCache.certs;
}

const b64url = s => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

const MOCK = process.env.EDGE_AUTH === "mock"; // local testing only
export const mockOutbox = [];

// ID token claims are verified cryptographically first; require the mandatory
// claim values rather than allowing undefined/NaN to pass numeric comparisons.
export function validateIdentityClaims(claims,project,now=Math.floor(Date.now()/1000)){
  if(!claims||!project||claims.aud!==project||claims.iss!=="https://securetoken.google.com/"+project)throw Error("Token is for another project");
  if(typeof claims.sub!=="string"||!claims.sub||claims.sub.length>128||![claims.exp,claims.iat,claims.auth_time].every(Number.isInteger)||claims.exp<=now||claims.iat>now+300||claims.auth_time>now+300||claims.auth_time>claims.iat+300)throw Error("Token expired or not yet valid");
  return {uid:claims.sub,email:String(claims.email||"").toLowerCase(),emailVerified:claims.email_verified===true,authTime:claims.auth_time,secondFactor:typeof claims.firebase?.sign_in_second_factor==="string"?claims.firebase.sign_in_second_factor:""};
}
// Cache account status briefly, not the authorization decision. Firebase
// refreshes tokens without reauthentication; compare validSince to auth_time.
const accountCache=new Map();
export function checkIdentityAccount(who,user){
  if(!user||user.localId!==who.uid||user.disabled===true||String(user.email||"").toLowerCase()!==who.email)throw Error("Account disabled or no longer assigned");
  if(user.validSince!==undefined&&(!/^\d+$/.test(String(user.validSince))||Number(user.validSince)>who.authTime))throw Error("Account session revoked");
}
async function verifyAccountStatus(who){
  let cached=accountCache.get(who.uid),now=Date.now();
  if(!cached||cached.until<=now){
    let result;
    try{result=await toolkit(`/projects/${PROJECT}/accounts:lookup`,{localId:[who.uid]});}catch{throw Object.assign(new Error("Unable to verify account status."),{status:503});}
    const user=(result.users||[]).find(x=>x.localId===who.uid);
    cached={user,until:now+30_000};
    if(accountCache.size>=2048){for(const [k,v]of accountCache)if(v.until<=now)accountCache.delete(k);if(accountCache.size>=2048)accountCache.delete(accountCache.keys().next().value);}
    accountCache.set(who.uid,cached);
  }
  checkIdentityAccount(who,cached.user);
}
export function workforceMfaRequired(kind,env=process.env){return env.EDGE_REQUIRE_WORKFORCE_MFA==="true"&&["staff","admin"].includes(kind);}
export function checkWorkforceMfa(kind,who,env=process.env){
  if(workforceMfaRequired(kind,env)&&who.secondFactor!=="totp")throw Object.assign(new Error("A verified authenticator-app second factor is required. Sign in again and set up MFA."),{status:403});
}
// Returns {uid, email, emailVerified, authTime,secondFactor} or throws.
export async function verifyIdToken(token) {
  if (MOCK) {
    const m = String(token).match(/^mock:([^#]+)(?:#(\d+))?$/);
    if (!m) throw new Error("Bad mock token");
    return { uid: "uid-" + m[1].toLowerCase(), email: m[1].toLowerCase(), emailVerified: true, ...(m[2] ? { authTime: Number(m[2]) } : {}) };
  }
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Malformed token");
  const header = JSON.parse(b64url(parts[0]).toString("utf8"));
  const claims = JSON.parse(b64url(parts[1]).toString("utf8"));
  if (header.alg !== "RS256") throw new Error("Unexpected token algorithm");
  const pem = (await certs())[header.kid];
  if (!pem) throw new Error("Unknown token key");
  const ok = crypto.verify("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), crypto.createPublicKey(pem), b64url(parts[2]));
  if (!ok) throw new Error("Bad token signature");
  const who=validateIdentityClaims(claims,PROJECT);
  await verifyAccountStatus(who);
  return who;
}

// Access token for the Cloud Run service account, from the metadata server.
let tokenCache = { value: "", exp: 0 };
export async function serviceToken() {
  if (tokenCache.value && Date.now() < tokenCache.exp - 60000) return tokenCache.value;
  const res = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", { headers: { "Metadata-Flavor": "Google" } });
  if (!res.ok) throw new Error("Unable to get service credentials");
  const j = await res.json();
  tokenCache = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return tokenCache.value;
}

async function toolkit(path, body) {
  const res = await fetch(TOOLKIT + path, {
    method: "POST",
    headers: { "Authorization": "Bearer " + await serviceToken(), "Content-Type": "application/json", "X-Goog-User-Project": PROJECT },
    body: JSON.stringify(body)
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(j.error?.message || "Identity request failed");
    err.code = j.error?.message || "IDENTITY_ERROR";
    throw err;
  }
  return j;
}

// Creates the sign-in account if it doesn't exist yet. The random password is
// never shown to anyone; the person sets their own from the activation email.
export async function ensureAccount(email) {
  if (MOCK) return { uid: "uid-" + email, created: true };
  try {
    const j = await toolkit(`/projects/${PROJECT}/accounts`, { email, password: crypto.randomBytes(24).toString("base64url"), emailVerified: false });
    return { uid: j.localId, created: true };
  } catch (e) {
    if (e.code === "EMAIL_EXISTS") return { uid: "", created: false };
    throw e;
  }
}

// Account emails. With a mail sender configured (lib/mailer.mjs), the site sends
// its own "Set up your account" and "Reset your password" emails that open
// /activate. Without one, it falls back to Identity Platform's standard email.
const SITE_URL = process.env.SITE_URL || "https://edgeclinical-ehr-preview-300556537572.us-central1.run.app";
const screenFor = kind => kind === "patient" ? "patient" : kind === "staff" ? "staff" : "admin";
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function siteLink(email, purpose, kind) {
  if (MOCK) return SITE_URL + "/activate?mode=" + purpose + "&oobCode=mock-" + encodeURIComponent(email);
  const j = await toolkit("/accounts:sendOobCode", { requestType: "PASSWORD_RESET", email, targetProjectId: PROJECT, returnOobLink: true });
  const code = new URL(j.oobLink).searchParams.get("oobCode");
  if (!code) throw new Error("No code in link");
  return SITE_URL + "/activate?mode=" + purpose + "&as=" + screenFor(kind) + "&oobCode=" + encodeURIComponent(code);
}

function layout(heading, paragraphs, button, link, footer, brand = "EdgeClinical EHR") {
  const html = '<!doctype html><html><body style="margin:0;background:#eef4f2;font-family:Arial,Helvetica,sans-serif;color:#1d2b28">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px">' +
    '<tr><td style="padding:22px 28px;border-bottom:1px solid #e3ece9;font-size:18px;font-weight:bold;color:#14604f">' + esc(brand) + '</td></tr>' +
    '<tr><td style="padding:28px">' +
    '<h1 style="font-size:22px;margin:0 0 16px">' + esc(heading) + '</h1>' +
    paragraphs.map(p => '<p style="font-size:15px;line-height:1.55;margin:0 0 14px">' + esc(p) + '</p>').join("") +
    '<p style="margin:24px 0"><a href="' + esc(link) + '" style="background:#14604f;color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:8px;font-weight:bold;display:inline-block">' + esc(button) + '</a></p>' +
    '<p style="font-size:13px;color:#5b6f6a;line-height:1.5;margin:0 0 6px">If the button doesn\'t work, copy this link into your browser:</p>' +
    '<p style="font-size:13px;word-break:break-all;margin:0 0 20px"><a href="' + esc(link) + '" style="color:#14604f">' + esc(link) + '</a></p>' +
    '<p style="font-size:13px;color:#5b6f6a;line-height:1.5;margin:0">' + esc(footer) + '</p>' +
    '</td></tr></table></td></tr></table></body></html>';
  const text = heading + "\n\n" + paragraphs.join("\n\n") + "\n\n" + button + ":\n" + link + "\n\n" + footer + "\n\n" + brand;
  return { html, text };
}

// A fresh one-time password-setup code (Identity Platform codes last about an hour),
// handed out when someone opens a still-valid 12-hour setup link.
export async function freshSetupCode(email) {
  if (MOCK) return "mock-" + email;
  const j = await toolkit("/accounts:sendOobCode", { requestType: "PASSWORD_RESET", email, targetProjectId: PROJECT, returnOobLink: true });
  const code = new URL(j.oobLink).searchParams.get("oobCode");
  if (!code) throw new Error("No code in link");
  return code;
}

export async function sendActivationEmail(email, kind = "admin", opts = {}) {
  if (!mailConfigured && !MOCK) {
    await toolkit("/accounts:sendOobCode", { requestType: "PASSWORD_RESET", email, targetProjectId: PROJECT, continueUrl: SITE_URL + "/#" + screenFor(kind) + "-login" });
    return;
  }
  const link = opts.setupToken ? SITE_URL + "/activate?mode=setup&as=" + screenFor(kind) + "&setup=" + encodeURIComponent(opts.setupToken) : await siteLink(email, "setup", kind);
  const clinic = kind === "patient" ? String(opts.clinic || "").replace(/[\r\n]+/g, " ").trim() : "", title = clinic ? "Set up your " + clinic + " patient portal" : "Set up your EdgeClinical EHR account";
  const who = kind === "patient" ? (clinic || "Your care team") + " has set up a patient portal account for you." : "An EdgeClinical EHR account has been set up for you.";
  const { html, text } = layout(title,
    [who, "Choose a password to activate your account and sign in. " + (opts.setupToken ? "This link expires in 12 hours." : "This link can be used once and expires in about an hour.")],
    "Set up my account", link,
    "If you weren't expecting this, you can ignore this email. Your account stays inactive until a password is set.", clinic || undefined);
  if (MOCK) mockOutbox.push(email);
  await sendMail({ to: email, fromName: clinic, subject: title, html, text });
}

export async function sendResetEmail(email, kind = "staff", opts = {}) {
  if (!mailConfigured && !MOCK) {
    await toolkit("/accounts:sendOobCode", { requestType: "PASSWORD_RESET", email, targetProjectId: PROJECT, continueUrl: SITE_URL + "/#" + screenFor(kind) + "-login" });
    return;
  }
  const clinic = String(opts.clinic || "").replace(/[\r\n]+/g, " ").trim(), title = clinic ? "Reset your " + clinic + " patient portal password" : "Reset your EdgeClinical EHR password";
  const link = opts.resetToken ? SITE_URL + "/activate?mode=reset&as=" + screenFor(kind) + "&reset=" + encodeURIComponent(opts.resetToken) : await siteLink(email, "reset", kind);
  const { html, text } = layout(title,
    ["We received a request to reset the password for " + email + ".", "Use the button below to choose a new password. " + (opts.resetToken ? "We'll text a code to your phone first. " : "") + "This link can be used once and expires in about an hour."],
    "Reset my password", link,
    "If you didn't ask to reset your password, you can ignore this email. Your password won't change.", clinic || undefined);
  await sendMail({ to: email, fromName: clinic, subject: title, html, text });
}

export const isMock = MOCK;
