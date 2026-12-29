"use strict";
// Real-account sign-in for EdgeClinical EHR (Google Identity Platform REST API).
// Tokens live in sessionStorage, so closing the browser tab signs the person out.
window.EdgeAuth = (() => {
  const KEY = "edge-session", MFA = "edge-mfa";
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

  async function identity(path, body, version="v1") {
    const c = await config();
    const res = await fetch("https://identitytoolkit.googleapis.com/" + version + "/" + path + "?key=" + encodeURIComponent(c.apiKey), {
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
  // Issued by the server after a correct sign-in code; useless without this same sign-in.
  const setMfa = v => v ? sessionStorage.setItem(MFA, v) : sessionStorage.removeItem(MFA);
  function clearWorkspaceSelection() { sessionStorage.removeItem(MFA); sessionStorage.removeItem("edge-clinic"); sessionStorage.removeItem("edge-view"); }
  // Native dialog, no external QR generator and no persisted authenticator
  // secrets, verification codes or Google MFA pending credentials.
  function factorDialog({title,description,secret="",choices=[],digits=6,action="Verify",code=true}){
    return new Promise((resolve,reject)=>{
      const dialog=document.createElement("dialog");dialog.className="login-dialog";
      dialog.style.cssText="max-width:min(440px,90vw);padding:24px;border:1px solid #bbd0da;border-radius:12px;color:#17364a;background:white";
      const form=document.createElement("form");form.style.cssText="display:grid;gap:12px";
      const heading=document.createElement("h2");heading.textContent=title;
      const info=document.createElement("p");info.textContent=description;
      form.append(heading,info);
      if(secret){const key=document.createElement("code");key.textContent=secret;key.style.cssText="word-break:break-all;padding:12px;background:#f0f5f8;user-select:all";form.append(key);}
      let select;
      if(choices.length){const label=document.createElement("label");label.textContent="Authenticator";select=document.createElement("select");for(const c of choices){const o=document.createElement("option");o.value=c.id;o.textContent=c.label;select.append(o);}label.append(select);form.append(label);}
      let input;
      if(code){const label=document.createElement("label");label.textContent="Authenticator code";input=document.createElement("input");input.type="text";input.inputMode="numeric";input.autocomplete="one-time-code";input.required=true;input.pattern="[0-9]{"+digits+"}";input.maxLength=digits;input.style.cssText="display:block;width:100%;padding:8px";label.append(input);form.append(label);}
      const actions=document.createElement("div");actions.style.cssText="display:flex;gap:10px;justify-content:flex-end";
      const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Cancel";
      const ok=document.createElement("button");ok.type="submit";ok.textContent=action;ok.className="btn primary";actions.append(cancel,ok);form.append(actions);dialog.append(form);document.body.append(dialog);
      const finish=(value,error)=>{if(dialog.open)dialog.close();dialog.remove();if(error)reject(error);else resolve(value);};
      cancel.addEventListener("click",()=>finish(null,new Error("Authenticator setup or sign-in cancelled.")));
      dialog.addEventListener("cancel",e=>{e.preventDefault();finish(null,new Error("Authenticator setup or sign-in cancelled."));});
      form.addEventListener("submit",e=>{e.preventDefault();finish({factor:select?.value,code:input?.value});});
      dialog.showModal();if(input)input.focus();
    });
  }
  async function completeMfa(j){
    const choices=(j.mfaInfo||[]).filter(m=>m.totpInfo!==undefined&&m.mfaEnrollmentId).map((m,i)=>({id:m.mfaEnrollmentId,label:m.displayName||"Authenticator "+(i+1)}));
    if(!choices.length)throw new Error("No supported authenticator-app factor is enrolled. Contact your practice administrator for account recovery.");
    const answer=await factorDialog({title:"Two-step verification",description:"Enter your current code from your authenticator app.",choices});
    return identity("accounts/mfaSignIn:finalize",{mfaPendingCredential:j.mfaPendingCredential,mfaEnrollmentId:answer.factor,totpVerificationInfo:{verificationCode:answer.code}},"v2");
  }
  async function enrollTotp(j){
    if(!j.idToken)throw new Error("Sign in before setting up your authenticator.");
    const account=(await identity("accounts:lookup",{idToken:j.idToken})).users?.[0];
    if(!account?.emailVerified){
      await factorDialog({title:"Verify your email first",description:"Google requires a verified email address before enrolling an authenticator. Request a verification email, open its link, then sign in again.",action:"Send verification email",code:false});
      await identity("accounts:sendOobCode",{requestType:"VERIFY_EMAIL",idToken:j.idToken});
      throw new Error("Verification email requested. After verifying your address, sign in again to set up the authenticator.");
    }
    const r=(await identity("accounts/mfaEnrollment:start",{idToken:j.idToken,totpEnrollmentInfo:{}},"v2")).totpSessionInfo;
    if(!r?.sharedSecretKey||!r.sessionInfo||!Number.isInteger(r.verificationCodeLength)||r.verificationCodeLength<6||r.verificationCodeLength>8)throw new Error("Authenticator enrollment is unavailable. Contact your administrator.");
    const answer=await factorDialog({title:"Set up an authenticator app",description:"Add a time-based account named EdgeClinical EHR in your authenticator app using the setup key below. Keep this key private. Enter the code shown by the app.",secret:r.sharedSecretKey,digits:r.verificationCodeLength,action:"Enroll authenticator"});
    await identity("accounts/mfaEnrollment:finalize",{idToken:j.idToken,displayName:"EdgeClinical authenticator",totpVerificationInfo:{sessionInfo:r.sessionInfo,verificationCode:answer.code}},"v2");
    // Enrollment itself is not a completed second-factor sign-in.
    throw new Error("Authenticator enrolled. Sign in again using your password and authenticator code.");
  }
  async function signIn(email, password, options={}) {
    const c = await config();
    if (c.mock) { clearWorkspaceSelection(); write({ idToken: "mock:" + email.trim().toLowerCase() + "#" + Math.floor(Date.now() / 1000), refreshToken: "", exp: Date.now() + 3600e3 }); return; }
    let j;
    try { j = await identity("accounts:signInWithPassword", { email: email.trim(), password, returnSecureToken: true }); }
    catch (e) {
      // Lets the security monitor notice repeated guessing. Only the email is sent, never the password.
      if (/^(INVALID_|EMAIL_NOT_FOUND|TOO_MANY|USER_DISABLED)/.test(e.code || "")) fetch("/api/signin-failed", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim() }), keepalive: true }).catch(() => {});
      throw e;
    }
    if(j.mfaPendingCredential)j=await completeMfa(j);
    else if(["staff","admin"].includes(options.mode)&&(c.workforceMfaRequired||c.workforceMfaEnrollment&&options.enrollMfa))await enrollTotp(j);
    if(!j.idToken||!j.refreshToken)throw new Error("Sign-in could not be verified.");
    clearWorkspaceSelection();
    write({ idToken: j.idToken, refreshToken: j.refreshToken, exp: Date.now() + (Number(j.expiresIn)||3600) * 1000 });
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
      headers: { ...(options.headers || {}), ...(path==="/api/records"&&window.EdgeSharedBranch?.tab?{"X-Edge-Chart-Session":window.EdgeSharedBranch.tab}:{}), "Authorization": "Bearer " + t, ...(sessionStorage.getItem(MFA) ? { "X-Edge-Mfa": sessionStorage.getItem(MFA) } : {}), ...(options.body ? { "Content-Type": "application/json" } : {}), ...(sessionStorage.getItem("edge-clinic") ? { "X-Edge-Clinic": sessionStorage.getItem("edge-clinic") } : {}) },
      cache: "no-store"
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(j.error || "Request failed"); e.status = res.status; if (j.mfa) e.mfa = j.mfa; if (j.pay) e.pay = j.pay; throw e; }
    return j;
  }

  async function sendPasswordEmail(email, mode = "staff") {
    const res = await fetch("/api/password-reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), mode }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't send the email. Please try again.");
  }
  const checkCode = oobCode => identity("accounts:resetPassword", { oobCode });
  const setPassword = (oobCode, newPassword) => identity("accounts:resetPassword", { oobCode, newPassword });

  return { config, signIn, signOut, token, api, setMfa, sendPasswordEmail, checkCode, setPassword, isSignedIn: () => !!read() };
})();
