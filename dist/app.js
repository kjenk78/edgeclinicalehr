"use strict";
const loginDialogs = {
  staff: document.getElementById("staff-login-dialog"),
  patient: document.getElementById("patient-login-dialog"),
  admin: document.getElementById("admin-login-dialog")
};
let opener = null;
function showLoginStatus(mode, message) {
  const status = document.getElementById(mode + "-account-status");
  status.textContent = message;
  status.hidden = !message;
}
function resetLogin(mode) {
  const form = document.getElementById(mode + "-login-form");
  if (form) form.reset();
  showLoginStatus(mode, "");
}
// Sign in to a real account. The server checks every request against the account's clinic and role.
async function signIn(mode) {
  const email = document.getElementById(mode + "-email").value.trim().toLowerCase();
  const password = document.getElementById(mode + "-password").value;
  if (!email || !password) return showLoginStatus(mode, "Enter your email and password.");
  const button = document.getElementById(mode + "-login");
  button.disabled = true;
  showLoginStatus(mode, "Signing in…");
  try {
    await EdgeAuth.signIn(email, password, {mode,enrollMfa:document.getElementById(mode+"-enroll-mfa")?.checked===true});
    location.href = "/app";
  } catch (err) {
    showLoginStatus(mode, err.message);
  } finally {
    button.disabled = false;
  }
}
// Show voluntary authenticator enrollment only when explicitly enabled for
// workforce rollout. Requirement enforcement remains server-side.
EdgeAuth.config().then(c=>{
  if(!c.workforceMfaEnrollment||c.workforceMfaRequired||c.mock)return;
  for(const mode of ["staff","admin"]){
    const form=document.getElementById(mode+"-login-form");if(!form)return;
    const label=document.createElement("label");label.style.cssText="display:flex;gap:8px;align-items:center;font-size:13px";
    const check=document.createElement("input");check.type="checkbox";check.id=mode+"-enroll-mfa";label.append(check,document.createTextNode("Set up an authenticator app for two-step sign-in"));
    const btn=document.getElementById(mode+"-login");if(btn?.parentElement===form)form.insertBefore(label,btn);else form.append(label);
  }
}).catch(()=>{});
for (const mode of ["staff","patient","admin"]) {
  document.getElementById(mode + "-login-form").addEventListener("submit", event => {
    event.preventDefault();
    signIn(mode);
  });
}

function openLogin(mode, trigger = null) {
  if (trigger) opener = trigger;
  const next = loginDialogs[mode];
  if (!next) return;
  resetLogin(mode);
  Object.values(loginDialogs).forEach(dialog => {
    if (dialog !== next && dialog.open) dialog.close();
  });
  const helpButton = next.querySelector("[data-reset-help]");
  document.getElementById(helpButton.getAttribute("aria-controls")).hidden = true;
  helpButton.setAttribute("aria-expanded", "false");
  if (!next.open) next.showModal();
  next.querySelector("[data-close-login]").focus();
}
document.querySelectorAll("[data-access]").forEach(btn => btn.addEventListener("click", () => openLogin(btn.dataset.access, btn)));
Object.values(loginDialogs).forEach(dialog => {
  dialog.querySelectorAll("[data-switch-login]").forEach(btn => btn.addEventListener("click", event => openLogin(event.currentTarget.dataset.switchLogin)));
  dialog.querySelector("[data-close-login]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }
  });
  dialog.addEventListener("close", () => {
    if (!Object.values(loginDialogs).some(item => item.open) && opener) {
      opener.focus();
      opener = null;
    }
  });
  const helpButton = dialog.querySelector("[data-reset-help]");
  helpButton.addEventListener("click", async () => {
    const help = document.getElementById(helpButton.getAttribute("aria-controls"));
    const mode = help.id.replace("-reset-help", "");
    const email = document.getElementById(mode + "-email").value.trim().toLowerCase();
    help.hidden = false;
    helpButton.setAttribute("aria-expanded", "true");
    if (!email) { help.textContent = 'Enter your email above, then select "Forgot your password?" again.'; return; }
    help.textContent = "Sending…";
    try {
      await EdgeAuth.sendPasswordEmail(email, mode);
      help.textContent = "If an account exists for " + email + ", we've emailed a link to reset the password.";
    } catch (err) { help.textContent = err.message; }
  });
});
const tabs = [...document.querySelectorAll("[role=tab]")];
function selectTab(tab, focus = false) {
  tabs.forEach(btn => {
    const isSelected = btn === tab;
    btn.classList.toggle("active", isSelected);
    btn.setAttribute("aria-selected", String(isSelected));
    btn.tabIndex = isSelected ? 0 : -1;
    document.getElementById(btn.getAttribute("aria-controls")).hidden = !isSelected;
  });
  if (focus) tab.focus();
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", e => {
    let target;
    if (e.key === "ArrowLeft") target = tabs[(i + tabs.length - 1) % tabs.length];
    if (e.key === "ArrowRight") target = tabs[(i + 1) % tabs.length];
    if (e.key === "Home") target = tabs[0];
    if (e.key === "End") target = tabs[tabs.length - 1];
    if (target) { e.preventDefault(); selectTab(target, true); }
  });
});
const menu = document.querySelector(".mobile-menu");
const nav = document.getElementById("top-navigation");
function closeMenu(){menu.setAttribute("aria-expanded","false");menu.setAttribute("aria-label","Open navigation");nav.classList.remove("open");}
menu.addEventListener("click",()=>{
  const expanded=menu.getAttribute("aria-expanded")==="true";
  if (expanded) closeMenu();
  else {menu.setAttribute("aria-expanded","true");menu.setAttribute("aria-label","Close navigation");nav.classList.add("open");}
});
nav.querySelectorAll("a,button").forEach(a=>a.addEventListener("click",closeMenu));

// Clinic-specific staff sign-in link (/login/<code>): name the clinic on the sign-in screen.
(() => {
  const slug = new URLSearchParams(location.search).get("clinic");
  if (!slug || !/^[a-z0-9-]{4,80}$/.test(slug)) return;
  try { sessionStorage.setItem("edge.clinicSlug", slug); } catch {}
  fetch("/api/public-login/info", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug }) })
    .then(r => r.ok ? r.json() : null).then(info => {
      if (!info) return;
      const t = document.getElementById("staff-login-title"), sub = t && t.nextElementSibling;
      if (t) t.textContent = info.name + " sign in";
      if (sub) sub.textContent = "Sign in to the " + info.name + " workspace.";
      document.title = info.name + " · Staff sign in";
    }).catch(() => {});
})();
const loginHash = {"#admin-login":"admin","#staff-login":"staff","#patient-login":"patient"};
if (loginHash[location.hash]) openLogin(loginHash[location.hash]);
try {
  if (sessionStorage.getItem("edge-idle-signout") && loginHash[location.hash]) {
    sessionStorage.removeItem("edge-idle-signout");
    showLoginStatus(loginHash[location.hash], "You were signed out after 15 minutes without activity. Your work was saved.");
  }
} catch {}

// Contact us form (footer).
(() => {
  const dlg = document.getElementById("contact-dialog"), form = document.getElementById("contact-form"),
    status = document.getElementById("contact-status"), send = document.getElementById("contact-send");
  if (!dlg || !form) return;
  let opened = 0;
  const show = (msg, ok) => { status.hidden = false; status.textContent = msg; status.style.color = ok ? "#0a76b3" : "#a33b2a"; };
  document.addEventListener("click", e => {
    if (e.target.closest("[data-contact]")) { e.preventDefault(); status.hidden = true; opened = Date.now(); dlg.showModal(); document.getElementById("contact-name").focus(); }
    if (e.target.closest("[data-close-contact]")) dlg.close();
  });
  dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });
  form.addEventListener("input", () => { if (!status.hidden && status.style.color !== "rgb(10, 118, 179)") status.hidden = true; });
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    if (!d.name.trim()) return show("Enter your name.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())) return show("Enter a valid email address.");
    if (d.message.trim().length < 5) return show("Enter a message.");
    send.disabled = true; send.textContent = "Sending…";
    try {
      const r = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...d, elapsed: Date.now() - opened }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Your message couldn\u2019t be sent. Please try again.");
      form.reset(); show("Thanks. Your message was sent, and we\u2019ll reply by email.", true);
    } catch (err) { show(err.message || "Your message couldn\u2019t be sent. Please email support@edgeclinicalehr.com."); }
    finally { send.disabled = false; send.textContent = "Send message"; }
  });
  if (location.hash === "#contact") { opened = Date.now(); dlg.showModal(); }
})();

// Home page demo: the large play button. It leaves when the video starts and returns when it ends.
(() => {
  const video = document.querySelector(".demo-video"), play = document.querySelector(".demo-play");
  if (!video || !play) return;
  play.hidden = !video.paused;
  play.addEventListener("click", () => { video.focus({ preventScroll: true }); video.play().catch(() => { play.hidden = false; }); });
  video.addEventListener("play", () => { play.hidden = true; });
  video.addEventListener("ended", () => { play.hidden = false; });
})();
