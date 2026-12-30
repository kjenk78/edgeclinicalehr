"use strict";
// Shared time clock: choose your name, enter your PIN, clock in or out. Nothing is kept on this device, and the
// screen returns to the names after each person.
const main = document.getElementById("main"), token = decodeURIComponent(location.pathname.split("/")[2] || "");
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let info = null, person = null, pin = "", timer = 0, turn = 0, off = 0;
const api = async body => { const r = await fetch("/api/public-timeclock/" + encodeURIComponent(token), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || "Something went wrong. Try again."), { status: r.status }); return j; };
const at = (t, o) => new Date(t).toLocaleString("en-US", { timeZone: info?.timezone, ...o }), hm = m => { m = Math.round(m); return Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " min"; }, clock = t => at(t, { hour: "numeric", minute: "2-digit" });
const tick = () => { if (!info) return; const t = Date.now() + off; document.getElementById("now").textContent = clock(t); document.getElementById("day").textContent = at(t, { weekday: "long", month: "long", day: "numeric" }); };
setInterval(tick, 1000);
// Any screen past the names goes back by itself when nobody touches it.
function idle(ms = 45000) { clearTimeout(timer); timer = setTimeout(names, ms); }
for (const ev of ["pointerdown", "keydown"]) document.addEventListener(ev, () => { if (person) idle(); }, true);
function show(...kids) { TimeCamera.stop(); main.replaceChildren(...kids); }
async function load() { try { info = await api({ action: "open" }); off = Date.parse(info.now) - Date.now(); document.getElementById("clinic").textContent = info.clinic; document.title = "Time clock \u00b7 " + info.clinic; tick(); if (!person) names(); } catch (e) { if (!info || e.status === 404 || e.status === 403) { info = null; clearTimeout(timer); person = null; show(el("div", { className: "card" }, el("h1", { textContent: "Time clock" }), el("p", { textContent: e.message, role: "alert" }), el("button", { textContent: "Try again", onclick: load }))); } } }
setInterval(() => { if (info && !person) load(); }, 300000); // picks up new staff and a changed link
function names() {
  person = null; pin = ""; turn++; clearTimeout(timer); if (!info) return load();
  const grid = el("div", { className: "names" }), draw = q => grid.replaceChildren(...info.people.filter(p => p.name.toLowerCase().includes(q)).map(p => el("button", { type: "button", textContent: p.name, onclick: () => { person = p; idle(); pad(); } })));
  draw(""); const search = info.people.length > 15 ? [el("input", { type: "search", placeholder: "Find your name", ariaLabel: "Find your name", oninput: e => draw(e.target.value.trim().toLowerCase()) })] : [];
  show(el("h1", { textContent: "Choose your name" }), ...search, info.people.length ? grid : el("p", { textContent: "No staff are set up for the time clock yet." }));
}
function pad() {
  pin = ""; const mine = ++turn, dots = el("div", { className: "dots", ariaHidden: "true" }), count = el("p", { className: "muted", role: "status", textContent: "Enter your 4-digit time clock PIN" }), err = el("p", { className: "err", role: "alert" });
  const paint = () => dots.replaceChildren(...[0, 1, 2, 3].map(i => el("i", { className: i < pin.length ? "on" : "" }))); let busy = false;
  const key = async k => {
    if (busy || mine !== turn) return; if (k === "back") pin = pin.slice(0, -1); else if (pin.length < 4) pin += k; err.textContent = ""; paint(); if (pin.length < 4 || k === "back") return;
    busy = true; count.textContent = "Checking\u2026";
    try { const s = await api({ action: "status", staff: person.id, pin }); if (mine === turn) ready(s); } catch (e) { if (mine !== turn) return; busy = false; pin = ""; paint(); count.textContent = "Enter your 4-digit time clock PIN"; err.textContent = e.message; }
  };
  const b = (t, k, label) => el("button", { type: "button", textContent: t, onclick: () => key(k), ...(label ? { ariaLabel: label } : {}) });
  paint(); pad.key = k => mine === turn && key(k);
  show(el("div", { className: "card" }, el("h1", { textContent: person.name }), count, dots, el("div", { className: "pad" }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => b(String(n), String(n))), el("button", { type: "button", textContent: "Cancel", onclick: names }), b("0", "0"), b("\u232b", "back", "Delete last digit")), err));
}
document.addEventListener("keydown", e => { if (!person || e.target.matches("input")) return; if (e.key === "Escape") return names(); if (/^\d$/.test(e.key)) pad.key?.(e.key); else if (e.key === "Backspace") pad.key?.("back"); });
function ready(s) {
  const mine = ++turn, out = s.status === "in", go = el("button", { type: "button", className: "go" + (out ? " out" : ""), textContent: out ? "Clock out" : "Clock in" }), err = el("p", { className: "err", role: "alert" });
  const state = s.status === "in" ? "Clocked in since " + clock(s.since) : s.status === "missed" ? "You clocked in " + at(s.since, { weekday: "long", hour: "numeric", minute: "2-digit" }) + " and didn\u2019t clock out. Tell your manager the right time." : "You\u2019re clocked out.";
  let video = null, cam = [];
  if (info.photo) { video = el("video", { muted: true, playsInline: true, ariaLabel: "Camera preview" }); cam = [video, el("p", { className: "muted", textContent: "Your photo is taken when you clock in or out, so a manager can confirm it was you. Photos are deleted after " + info.photoDays + " days." })]; }
  go.onclick = async () => {
    const photo = video ? TimeCamera.snap(video) : ""; if (video && !photo && info.photoRequired) { err.textContent = "The camera isn\u2019t ready. Allow the camera and try again."; camera(); return; }
    go.disabled = true; err.textContent = "";
    try { const r = await api({ action: out ? "out" : "in", staff: person.id, pin, photo }); if (mine !== turn) return; pin = ""; done(r); } catch (e) { if (mine !== turn) return; go.disabled = false; err.textContent = e.message; }
  };
  const camera = () => TimeCamera.start(video).then(() => { if (mine === turn) err.textContent = ""; }).catch(e => { if (mine === turn) err.textContent = e.message + (info.photoRequired ? "" : " You can still continue without a photo."); });
  show(el("div", { className: "card" }, el("h1", { textContent: person.name }), el("p", { className: "big", textContent: state }), el("p", { className: "muted", textContent: "Today " + hm(s.today) + " \u00b7 This workweek " + hm(s.week) }), ...cam, go, err, el("button", { type: "button", textContent: "Not me", onclick: names })));
  if (video) camera(); go.focus();
}
function done(r) {
  turn++; const n = person.name; show(el("div", { className: "card", role: "status" }, el("h1", { textContent: r.punched === "in" ? "Clocked in" : "Clocked out" }), el("p", { className: "big", textContent: n + " \u00b7 " + clock(r.at) }), el("p", { className: "muted", textContent: "Today " + hm(r.today) + " \u00b7 This workweek " + hm(r.week) }), el("button", { type: "button", textContent: "Done", onclick: names })));
  person = null; clearTimeout(timer); timer = setTimeout(names, 6000);
}
load();
