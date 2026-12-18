// Identity: verifies Identity Platform ID tokens and performs admin account
// operations (create account, send activation email) with the Cloud Run
// service account. No third-party packages.
import crypto from "node:crypto";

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

// Returns {uid, email, emailVerified} or throws.
export async function verifyIdToken(token) {
  if (MOCK) {
    const m = String(token).match(/^mock:(.+)$/);
    if (!m) throw new Error("Bad mock token");
    return { uid: "uid-" + m[1].toLowerCase(), email: m[1].toLowerCase(), emailVerified: true };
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
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== PROJECT || claims.iss !== "https://securetoken.google.com/" + PROJECT) throw new Error("Token is for another project");
  if (!claims.sub || claims.exp <= now || claims.iat > now + 300 || claims.auth_time > now + 300) throw new Error("Token expired or not yet valid");
  return { uid: claims.sub, email: String(claims.email || "").toLowerCase(), emailVerified: claims.email_verified === true };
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

// Sends the activation / password-setup email (Identity Platform's password reset template).
// After setting a password on Google's page, "Continue" brings the person to the right sign-in screen.
const SITE_URL = process.env.SITE_URL || "https://edgeclinical-ehr-preview-300556537572.us-central1.run.app";
export async function sendActivationEmail(email, kind = "admin") {
  if (MOCK) { mockOutbox.push(email); console.log("[mock] activation email to " + email); return; }
  const screen = kind === "patient" ? "patient" : kind === "staff" ? "staff" : "admin";
  await toolkit("/accounts:sendOobCode", { requestType: "PASSWORD_RESET", email, targetProjectId: PROJECT, continueUrl: SITE_URL + "/#" + screen + "-login" });
}

export const isMock = MOCK;
