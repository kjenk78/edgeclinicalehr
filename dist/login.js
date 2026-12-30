"use strict";
// The staff page (/login) and the patient portal page (/portal). Adding a clinic's code, as in /login/<code> or
// /portal/<code>, names that clinic. #admin on the staff page opens the administrator form. The server checks every request against the account's clinic and role.
const MODES = [...document.querySelectorAll(".signin-form")].map(el => el.dataset.mode), $ = id => document.getElementById(id);
const modeNow = () => MODES.find(m => location.hash === "#" + m || location.hash === "#" + m + "-login") || MODES[0];
let clinic = "";
function say(mode, text, info = false) { const el = $(mode + "-account-status"); el.textContent = text; el.hidden = !text; el.classList.toggle("info", info); }
function show(focus = true) {
  const mode = modeNow();
  for (const el of document.querySelectorAll(".signin-form")) el.hidden = el.dataset.mode !== mode;
  if ($("signin-admin")) { $("signin-admin").hidden = mode === "admin"; $("signin-staff").hidden = mode !== "admin"; }
  document.title = (clinic ? clinic + " \u00b7 " : "") + { staff: "Staff sign in", patient: "Patient portal", admin: "Administrator sign in" }[mode] + (clinic ? "" : " | EdgeClinical EHR");
  if (focus) $(mode + "-email").focus();
}
async function signIn(mode) {
  const email = $(mode + "-email").value.trim().toLowerCase(), password = $(mode + "-password").value, button = $(mode + "-login");
  if (!email || !password) return say(mode, "Enter your email and password.");
  button.disabled = true; say(mode, "Signing in\u2026", true);
  try { await EdgeAuth.signIn(email, password, { mode, enrollMfa: $(mode + "-enroll-mfa")?.checked === true }); location.href = "/app"; }
  catch (err) { say(mode, err.message); } finally { button.disabled = false; }
}
for (const mode of MODES) $(mode + "-login-form").addEventListener("submit", e => { e.preventDefault(); signIn(mode); });
for (const b of document.querySelectorAll("[data-reset]")) b.addEventListener("click", async () => {
  const mode = b.dataset.reset, help = $(mode + "-reset-help"), email = $(mode + "-email").value.trim().toLowerCase();
  help.hidden = false; b.setAttribute("aria-expanded", "true");
  if (!email) { help.textContent = "Enter your email above, then choose \u201cForgot your password?\u201d again."; $(mode + "-email").focus(); return; }
  help.textContent = "Sending\u2026";
  try { await EdgeAuth.sendPasswordEmail(email, mode); help.textContent = "If an account exists for " + email + ", we\u2019ve emailed a link to reset the password."; } catch (err) { help.textContent = err.message; }
});
// Voluntary authenticator enrollment, only while it is offered. Required two-step sign-in is enforced by the server.
EdgeAuth.config().then(c => {
  if (!c.workforceMfaEnrollment || c.workforceMfaRequired || c.mock) return;
  for (const mode of MODES.filter(m => m !== "patient")) {
    const label = document.createElement("label"), check = document.createElement("input"); label.style.cssText = "display:flex;gap:8px;align-items:center;font-size:14px;margin:0 0 14px";
    check.type = "checkbox"; check.id = mode + "-enroll-mfa"; label.append(check, document.createTextNode("Set up an authenticator app for two-step sign-in")); $(mode + "-login").before(label);
  }
}).catch(() => {});
// A clinic's own link names the clinic here and opens it after sign-in.
const slug = (/^\/(?:login|portal)\/([a-z0-9-]{4,80})\/?$/i.exec(location.pathname)?.[1] || "").toLowerCase();
try { slug ? sessionStorage.setItem("edge.clinicSlug", slug) : sessionStorage.removeItem("edge.clinicSlug"); } catch {}
if (slug) fetch("/api/public-login/info", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug }) })
  .then(r => r.ok ? r.json() : null).then(info => {
    if (!info?.name) return; clinic = info.name;
    $("signin-place").textContent = clinic; $("signin-line").textContent = MODES[0] === "patient" ? "Your appointments, forms, results and messages." : "Staff workspace";
    if (MODES[0] === "staff") $("staff-login-title").nextElementSibling.textContent = "Sign in to the " + clinic + " workspace.";
    else $("patient-login-title").nextElementSibling.textContent = "Sign in to your " + clinic + " portal.";
    for (const a of document.querySelectorAll("[data-other]")) a.href += "/" + slug;
    show(false);
  }).catch(() => {});
window.addEventListener("hashchange", () => { for (const m of MODES) { say(m, ""); $(m + "-password").value = ""; } show(); });
show();
try { if (sessionStorage.getItem("edge-idle-signout")) { sessionStorage.removeItem("edge-idle-signout"); say(modeNow(), "You were signed out after 15 minutes without activity. Your work was saved.", true); } } catch {}
