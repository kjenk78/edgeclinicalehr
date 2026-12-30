"use strict";
// Older links and bookmarks opened the sign-in popup here. Sign-in has its own page now.
{ const old = { "#admin-login": ["/login", "#admin"], "#staff-login": ["/login", ""], "#patient-login": ["/portal", ""] }[location.hash], slug = new URLSearchParams(location.search).get("clinic");
  if (old) location.replace(old[0] + (slug && /^[a-z0-9-]{4,80}$/.test(slug) ? "/" + slug : "") + old[1]); }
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
