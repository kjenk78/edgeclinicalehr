"use strict";
const loginDialogs = {
  staff: document.getElementById("staff-login-dialog"),
  patient: document.getElementById("patient-login-dialog"),
  admin: document.getElementById("admin-login-dialog")
};
let opener = null;
const demoDirectory = {
  clinics: [
    { id: "c1", name: "Willow Creek Family Medicine" },
    { id: "c2", name: "Willow Behavioral Health" },
    { id: "c3", name: "Willow Wellness Clinic" }
  ],
  staff: [
    { id: "u1", clinic: "c1", name: "Dr. K. Jenkins", role: "Clinician" },
    { id: "u2", clinic: "c1", name: "Dr. Taylor", role: "Supervisor" },
    { id: "u3", clinic: "c1", name: "Avery (front desk)", role: "Front desk" },
    { id: "u4", clinic: "c1", name: "Billing specialist", role: "Billing" },
    { id: "u5", clinic: "c2", name: "Dr. R. Patel", role: "Clinician" },
    { id: "u6", clinic: "c3", name: "Dr. M. Lewis", role: "Clinician" }
  ],
  patients: [
    ["p1","c1","Alex Morgan","alex"], ["p2","c1","Jordan Taylor","jordan"],
    ["p3","c1","Casey Reed","casey"], ["p4","c1","Morgan Patel","morgan"],
    ["p5","c1","Avery Chen","avery"], ["p6","c2","Jamie Wilson","jamie"],
    ["p7","c2","Drew Parker","drew"], ["p8","c3","Riley Brooks","riley"]
  ].map(([id,clinic,name,email]) => ({id,clinic,name,email:email+"@example.invalid",portalAccess:{status:"Enabled"}}))
};
const directory = () => {
  try {
    const saved = JSON.parse(localStorage.getItem("careflow-ehr-demo-v3") || "null");
    if (saved && Array.isArray(saved.clinics) && Array.isArray(saved.staff) && Array.isArray(saved.patients)) return saved;
  } catch {}
  return demoDirectory;
};
function accountsFor(mode, db) {
  const list = mode === "staff" ? db.staff : db.patients;
  return list.filter(account => db.clinics.some(c => c.id === account.clinic) && (mode === "patient" || !["Administrator","Patient"].includes(account.role)));
}
function accountStatus(mode, account, clinic) {
  if (!account || !clinic) return "This account isn't assigned to a clinic yet. Contact your practice administrator.";
  if (clinic.access?.status === "Suspended") return "This clinic's access is suspended.";
  if (mode === "staff" && account.access?.status === "Suspended") return "This staff account is suspended.";
  if (mode === "patient" && account.portalAccess?.status !== "Enabled") return "Patient portal access is " + (account.portalAccess?.status || "Pending").toLowerCase() + ". Contact your clinic.";
  return "";
}
const accountEmail = account => String(account.email || account.id + "@example.invalid").trim().toLowerCase();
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
const isDemoEmail = email => email.endsWith("@example.invalid");
// Sign in. Demo addresses (@example.invalid) open the browser-only demo;
// every other address signs in to a real account checked by the server.
async function signIn(mode) {
  const email = document.getElementById(mode + "-email").value.trim().toLowerCase();
  const password = document.getElementById(mode + "-password").value;
  if (!email || !password) return showLoginStatus(mode, "Enter your email and password.");
  if (isDemoEmail(email)) {
    if (mode === "admin") { location.href = "workspace.html#demo=admin"; return; }
    const db = directory();
    const account = accountsFor(mode, db).find(a => accountEmail(a) === email);
    if (!account) return showLoginStatus(mode, "We couldn't find an account with that email. Contact your practice administrator.");
    const clinic = db.clinics.find(c => c.id === account.clinic);
    const message = accountStatus(mode, account, clinic);
    if (message) return showLoginStatus(mode, message);
    showLoginStatus(mode, "");
    location.href = "workspace.html#" + new URLSearchParams({demo: mode, account: account.id});
    return;
  }
  const button = document.getElementById(mode + "-login");
  button.disabled = true;
  showLoginStatus(mode, "Signing in…");
  try {
    await EdgeAuth.signIn(email, password);
    location.href = "/app";
  } catch (err) {
    showLoginStatus(mode, err.message);
  } finally {
    button.disabled = false;
  }
}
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
    if (isDemoEmail(email)) { help.textContent = "Demo accounts don't have passwords to reset."; return; }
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

const loginHash = {"#admin-login":"admin","#staff-login":"staff","#patient-login":"patient"};
if (loginHash[location.hash]) openLogin(loginHash[location.hash]);
