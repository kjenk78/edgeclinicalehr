"use strict";
// Real-account sign-in for EdgeClinical EHR (Google Identity Platform REST API).
// Tokens live in sessionStorage, so closing the browser tab signs the person out.
window.EdgeAuth = (() => {
  const KEY = "edge-session";
  let configPromise = null;
  const config = () => configPromise ||= fetch("/api/config", { cache: "no-store" }).then(r => r.json());

  const messages = {
    INVALID_LOGIN_CREDENTIALS: "Email or password is incorrect.",
    INVALID_PASSWORD: "Email or password is incorrect.",
    EMAIL_NOT_FOUND: "Email or password is incorrect.",
    USER_DISABLED: "This account is disabled. Contact your practice administrator.",
    TOO_MANY_ATTEMPTS_TRY_LATER: "Too many attempts. Wait a few minutes and try again.",
    EXPIRED_OOB_CODE: "This link has expired. Ask your administrator to send a new one.",
    INVALID_OOB_CODE: "This link is no longer valid. It may have been used already.",
    WEAK_PASSWORD: "Choose a stronger password."
  };
  const friendly = code => messages[String(code || "").split(" ")[0].replace(/:$/, "")] || "Something went wrong. Please try again.";

  async function identity(path, body) {
    const c = await config();
    const res = await fetch("https://identitytoolkit.googleapis.com/v1/" + path + "?key=" + encodeURIComponent(c.apiKey), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(friendly(j.error?.message)), { code: String(j.error?.message || "").split(" ")[0] });
    return j;
  }

  const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; } };
  const write = s => sessionStorage.setItem(KEY, JSON.stringify(s));

  // A fresh login opens the account preference; refreshes keep the selected
  // site and current view for this session.
  function clearWorkspaceSelection() { sessionStorage.removeItem("edge-clinic"); sessionStorage.removeItem("edge-view"); }
  async function signIn(email, password) {
    const c = await config();
    if (c.mock) { clearWorkspaceSelection(); write({ idToken: "mock:" + email.trim().toLowerCase(), refreshToken: "", exp: Date.now() + 3600e3 }); return; }
    let j;
    try { j = await identity("accounts:signInWithPassword", { email: email.trim(), password, returnSecureToken: true }); }
    catch (e) {
      // Lets the security monitor notice repeated guessing. Only the email is sent, never the password.
      if (/^(INVALID_|EMAIL_NOT_FOUND|TOO_MANY|USER_DISABLED)/.test(e.code || "")) fetch("/api/signin-failed", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim() }), keepalive: true }).catch(() => {});
      throw e;
    }
    clearWorkspaceSelection();
    write({ idToken: j.idToken, refreshToken: j.refreshToken, exp: Date.now() + Number(j.expiresIn) * 1000 });
  }

  async function token() {
    const s = read();
    if (!s) return "";
    if (Date.now() < s.exp - 60000 || !s.refreshToken) return s.idToken;
    const c = await config();
    const res = await fetch("https://securetoken.googleapis.com/v1/token?key=" + encodeURIComponent(c.apiKey), {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(s.refreshToken)
    });
    if (!res.ok) { signOut(); return ""; }
    const j = await res.json();
    write({ idToken: j.id_token, refreshToken: j.refresh_token, exp: Date.now() + Number(j.expires_in) * 1000 });
    return j.id_token;
  }

  function signOut() { sessionStorage.removeItem(KEY); clearWorkspaceSelection(); }

  async function api(path, options = {}) {
    const t = await token();
    const res = await fetch(path, {
      ...options,
      headers: { ...(options.headers || {}), "Authorization": "Bearer " + t, ...(options.body ? { "Content-Type": "application/json" } : {}), ...(sessionStorage.getItem("edge-clinic") ? { "X-Edge-Clinic": sessionStorage.getItem("edge-clinic") } : {}) },
      cache: "no-store"
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(j.error || "Request failed"); e.status = res.status; throw e; }
    return j;
  }

  async function sendPasswordEmail(email, mode = "staff") {
    const res = await fetch("/api/password-reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), mode }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't send the email. Please try again.");
  }
  const checkCode = oobCode => identity("accounts:resetPassword", { oobCode });
  const setPassword = (oobCode, newPassword) => identity("accounts:resetPassword", { oobCode, newPassword });

  return { config, signIn, signOut, token, api, sendPasswordEmail, checkCode, setPassword, isSignedIn: () => !!read() };
})();
