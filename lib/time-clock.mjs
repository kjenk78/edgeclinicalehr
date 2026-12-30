// Employee time clock, off until a clinic turns it on. Employees clock in and out inside the EHR, or on the clinic's
// private /timeclock/<code> page with their own 4-digit time clock PIN. Punches are never overwritten: a correction
// keeps the earlier times, who changed them and why.
import crypto from "node:crypto";
import { HttpError, readRecord } from "./api.mjs";
import { networkAllows } from "./clinic-network.mjs";
import { store } from "./store.mjs";
import { DEFAULT_PERIOD, DEFAULT_RULES, addDays, classify, cleanRules, localDay, localTime, payPeriod, rulesFor, shiftDays, toInstant, weekOf } from "./time-rules.mjs";

const fail = (status, message) => { throw new HttpError(status, message); };
const okId = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(v), okDay = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)), okTime = v => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const parse = r => JSON.parse(r.data), sha = v => crypto.createHash("sha256").update(String(v)).digest("hex"), text = (v, n) => String(v || "").trim().slice(0, n);
const MISSED = 16 * 3600000, MAX_FAILS = 5, LOCK_MIN = 15;
const WEAK = new Set(["0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999", "1234", "4321", "0123", "9876"]);
const zone = c => { const z = c?.scheduling?.timezone || "America/Chicago"; try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return z; } catch { return "America/Chicago"; } };
const defaults = () => ({ enabled: false, link: "", approvedOnly: false, rules: [{ from: "1900-01-01", ...DEFAULT_RULES }], period: DEFAULT_PERIOD, exempt: [], off: [], photo: "off", photoRequired: false, photoDays: 60 });
async function settingsOf(clinic) { const r = await store.get("timeClockSettings", clinic); return { ...defaults(), ...(r ? parse(r) : {}) }; }
const saveSettings = (clinic, s) => ({ coll: "timeClockSettings", id: clinic, fields: { clinic, data: JSON.stringify(s) } });
const log = (clinic, me, msg) => { const id = "timeclock-" + crypto.randomUUID(), at = new Date().toISOString(); return { coll: "records", id: "audit__" + id, createOnly: true, fields: { coll: "audit", rid: id, clinic, patient: "", data: JSON.stringify({ id, clinic, time: at, role: me.kind === "admin" ? "Administrator" : me.role || "Staff", msg: "Time clock: " + msg }), updatedAt: at, updatedBy: me.uid || "" } }; };
const people = async clinic => (await store.query("records", [["coll", "staff"], ["clinic", clinic]])).map(parse).filter(u => u.access?.status !== "Suspended").sort((a, b) => String(a.name).localeCompare(String(b.name)));
const shiftWrite = s => ({ coll: "timeShifts", id: s.id, fields: { clinic: s.clinic, staff: s.staff, data: JSON.stringify(s) } });
const shiftsOf = async (clinic, staff) => (await store.query("timeShifts", staff ? [["clinic", clinic], ["staff", staff]] : [["clinic", clinic]])).map(parse).sort((a, b) => a.in.localeCompare(b.in));

// Which clinics show the Time clock page to this login.
export async function timeClinics(me) {
  if (!me?.uid || me.kind === "patient") return [];
  const rows = me.kind === "admin" ? await store.query("timeClockSettings") : [await store.get("timeClockSettings", me.clinic)].filter(Boolean);
  return rows.filter(r => parse(r).enabled).map(r => r._id);
}

async function clinicOf(id) {
  const c = okId(id) && await readRecord("clinics", id);
  if (!c || c.item.access?.status === "Suspended") fail(404, "This clinic isn't available.");
  return c.item;
}
// The person punching, and what they may do for others.
async function who(me, clinic) {
  if (!me?.uid || !["admin", "staff"].includes(me.kind)) fail(403, "The time clock is for clinic staff.");
  if (me.kind === "admin") { const mine = String(me.email || "").toLowerCase(), self = mine ? (await people(clinic)).find(u => String(u.adminLink || "").toLowerCase() === mine) : null; return { self, manage: true, report: true, admin: true }; }
  if (clinic !== me.clinic) fail(403, "Choose a clinic you work at.");
  const r = me.recordId && await readRecord("staff", me.recordId);
  if (!r || r.item.clinic !== clinic || r.item.access?.status === "Suspended") fail(403, "Your staff record isn't available at this clinic.");
  const manage = me.role === "Subadministrator" || (r.item.access?.grants || []).includes("timeclock");
  return { self: { ...r.item, id: me.recordId }, manage, report: manage || (r.item.access?.reportAccess?.view || []).includes("timeclock"), admin: false };
}

// ---- Punches ----
// One open shift per person: the pointer is created only if none exists, so two devices can't both clock in.
async function openShift(staff) { const p = await store.getVersioned("timeOpen", staff); if (!p) return null; const r = await store.get("timeShifts", p.row.shift); return { version: p.version, shift: r ? parse(r) : null }; }
async function state(clinic, staff, s, tz, now = Date.now()) {
  const o = await openShift(staff), open = o?.shift, missed = !!open && now - Date.parse(open.in) > MISSED, today = localDay(now, tz), r = rulesFor(s.rules, today), week = weekOf(today, r.weekStart);
  const done = (await shiftsOf(clinic, staff)).filter(x => !x.void && (x.out || !missed && x.id === open?.id)).map(x => x.out ? x : { ...x, out: new Date(now).toISOString() });
  const days = minutes(done, s.rules, tz);
  return { status: missed ? "missed" : open ? "in" : "out", since: open?.in || "", now: new Date(now).toISOString(), today: days[today] || 0, week: Object.entries(days).filter(([d]) => d >= week && d <= addDays(week, 6)).reduce((n, [, m]) => n + m, 0) };
}
function minutes(list, rules, tz) { const out = {}; for (const x of list) for (const [d, m] of shiftDays(x, rules, tz).days) out[d] = (out[d] || 0) + m; return out; }
// A small picture taken at the clock so a manager can see who punched. It is only looked at by people: nothing
// measures or matches faces. Pictures are kept apart from the hours and deleted after the days the clinic chose.
const wantsPhoto = (s, via) => s.photo === "all" || s.photo === "shared" && via !== "EHR";
function photoWrite(s, via, raw, clinic, staff, shift, dir, now) {
  if (!wantsPhoto(s, via)) return null;
  const m = typeof raw === "string" && raw.length < 120000 && /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw), bytes = m && Buffer.from(m[1], "base64");
  if (!bytes || bytes.length < 500 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) { if (s.photoRequired) fail(400, "A photo is needed to clock in or out. Allow the camera, then try again. If it doesn't work, tell your manager."); return { id: "", writes: [] }; }
  const id = crypto.randomUUID(); return { id, writes: [{ coll: "timePhotos", id, createOnly: true, fields: { clinic, staff, shift, dir, at: new Date(now).toISOString(), expires: new Date(now + s.photoDays * 86400000).toISOString().slice(0, 10), data: m[1] } }] };
}
// Runs at most once an hour. Looks back two weeks, so a few quiet days don't leave pictures behind.
let tidied = 0;
export async function timeClockTidy(now = Date.now()) {
  if (now - tidied < 3600000) return; tidied = now;
  for (let i = 1; i <= 14; i++) { const old = await store.query("timePhotos", [["expires", new Date(now - i * 86400000).toISOString().slice(0, 10)]]); if (old.length) await store.commit(old.map(p => ({ coll: "timePhotos", id: p._id, delete: true }))); }
}
async function punch(clinic, staff, dir, via, s, tz, raw) {
  const now = Date.now(), at = new Date(now).toISOString(), o = await openShift(staff.id), missed = !!o?.shift && now - Date.parse(o.shift.in) > MISSED, writes = [];
  if (dir === "out") {
    if (!o?.shift) fail(409, "You aren't clocked in.");
    if (missed) fail(409, "You've been clocked in for more than 16 hours, so a clock-out was missed. Ask your manager to enter the right time. You can clock in again now.");
    const pic = photoWrite(s, via, raw, clinic, staff.id, o.shift.id, dir, now); if (pic) writes.push(...pic.writes);
    writes.push(shiftWrite({ ...o.shift, out: at, outVia: via, ...(pic ? { photoOut: pic.id || "none" } : {}) }), { coll: "timeOpen", id: staff.id, delete: true, ifVersion: o.version });
  } else {
    if (o?.shift && !missed) fail(409, "You're already clocked in.");
    const shift = { id: crypto.randomUUID(), clinic, staff: staff.id, name: staff.name || "", in: at, out: "", inVia: via, outVia: "", edits: [] };
    const pic = photoWrite(s, via, raw, clinic, staff.id, shift.id, dir, now); if (pic) { shift.photoIn = pic.id || "none"; writes.push(...pic.writes); }
    writes.push({ ...shiftWrite(shift), createOnly: true }, { coll: "timeOpen", id: staff.id, fields: { clinic, shift: shift.id }, ...(o ? { ifVersion: o.version } : { createOnly: true }) });
  }
  try { await store.commit(writes); } catch { fail(409, "Your time clock just changed on another device. Check your status and try again."); }
  return { punched: dir, at, ...(await state(clinic, staff.id, s, tz, now)) };
}

// ---- PINs for the shared page ----
const pinHash = (pin, salt) => crypto.scryptSync(pin, salt, 32).toString("hex");
function pinWrite(clinic, staff, pin) {
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) fail(400, "Enter a 4-digit PIN.");
  if (WEAK.has(pin)) fail(400, "Choose a PIN that's harder to guess.");
  const salt = crypto.randomBytes(16).toString("hex"); return { coll: "timeClockPins", id: staff, fields: { clinic, staff, salt, hash: pinHash(pin, salt), fails: "0", lockedUntil: "", setAt: new Date().toISOString() } };
}
async function checkPin(clinic, staff, pin) {
  const row = await store.get("timeClockPins", staff);
  if (!row || row.clinic !== clinic) fail(409, "You don't have a time clock PIN yet. Set one in the EHR under Time clock, or ask your manager.");
  if (row.lockedUntil && Date.parse(row.lockedUntil) > Date.now()) fail(429, "Too many wrong PINs. Wait 15 minutes, or ask your manager to reset your PIN.");
  const ok = /^\d{4}$/.test(String(pin || "")) && crypto.timingSafeEqual(Buffer.from(pinHash(String(pin), row.salt), "hex"), Buffer.from(row.hash, "hex")), bare = { ...row }; delete bare._id;
  if (!ok) {
    const n = Number(row.fails || 0) + 1, lock = n >= MAX_FAILS;
    await store.commit([{ coll: "timeClockPins", id: staff, fields: { ...bare, fails: String(lock ? 0 : n), lockedUntil: lock ? new Date(Date.now() + LOCK_MIN * 60000).toISOString() : "" } }]);
    fail(403, lock ? "Too many wrong PINs. Wait 15 minutes, or ask your manager to reset your PIN." : "That PIN isn't right. " + (MAX_FAILS - n) + (MAX_FAILS - n === 1 ? " try" : " tries") + " left.");
  }
  if (row.fails !== "0" || row.lockedUntil) await store.commit([{ coll: "timeClockPins", id: staff, fields: { ...bare, fails: "0", lockedUntil: "" } }]);
}

// ---- The shared page. It shows names and that person's own hours after the PIN; nothing else from the EHR. ----
const misses = new Map(); // wrong links or PINs per network, so a whole clinic clocking in is never slowed
function guard(ip) { const now = Date.now(), l = (misses.get(ip) || []).filter(t => now - t < 3600000); if (l.length >= 40) fail(429, "Too many wrong tries from this location. Try again later."); return () => { l.push(now); misses.set(ip, l); if (misses.size > 5000) for (const [k, v] of misses) if (!v.some(t => now - t < 3600000)) misses.delete(k); }; }
// First name and last initial, or the full name when two people would look the same.
function shortNames(list) { const full = u => String(u.name || "").split(",")[0].trim(), short = u => { const p = full(u).split(/\s+/); return p.length > 1 ? p[0] + " " + p.at(-1)[0] + "." : p[0]; }, n = {}; for (const u of list) n[short(u)] = (n[short(u)] || 0) + 1; return list.map(u => ({ id: u.id, name: n[short(u)] > 1 ? full(u) : short(u) })); }
export async function publicTimeClock(token, body, { ip = "", address = ip } = {}) {
  const miss = guard(ip || "unknown"), gone = "This time clock link isn't active. Ask your manager for the current one.";
  const link = typeof token === "string" && /^[A-Za-z0-9_-]{32}$/.test(token) ? await store.get("timeClockLinks", sha(token)) : null;
  if (!link) { miss(); fail(404, gone); }
  const clinic = link.clinic, s = await settingsOf(clinic); if (!s.enabled || s.link !== token) fail(404, gone);
  const c = await clinicOf(clinic), tz = zone(c);
  if (s.approvedOnly && !await networkAllows(clinic, address)) fail(403, "This time clock works only from the clinic's approved locations.");
  const list = (await people(clinic)).filter(u => !s.off.includes(u.id));
  if (body?.action === "open") return { clinic: c.name || "Clinic", timezone: tz, now: new Date().toISOString(), photo: wantsPhoto(s, "link"), photoRequired: s.photoRequired, photoDays: s.photoDays, people: shortNames(list) };
  const staff = list.find(u => u.id === body?.staff); if (!staff) fail(404, "Choose your name again.");
  try { await checkPin(clinic, staff.id, body.pin); } catch (e) { if (e.status === 403) miss(); throw e; }
  if (body.action === "status") return state(clinic, staff.id, s, tz);
  if (body.action === "in" || body.action === "out") return punch(clinic, staff, body.action, "Time clock link", s, tz, body.photo);
  fail(400, "Choose clock in or clock out.");
}

// ---- Hours for a report or a timecard ----
async function hours(clinic, from, to, only = "") {
  const c = await clinicOf(clinic), s = await settingsOf(clinic), tz = zone(c), now = Date.now(), staff = new Map((await store.query("records", [["coll", "staff"], ["clinic", clinic]])).map(parse).map(u => [u.id, u]));
  const all = (await shiftsOf(clinic, only)).filter(x => !x.void), byStaff = new Map(); for (const x of all) (byStaff.get(x.staff) || byStaff.set(x.staff, []).get(x.staff)).push(x);
  const rows = [], shifts = [];
  for (const [id, list] of byStaff) {
    const days = classify(minutes(list.filter(x => x.out), s.rules, tz), s.rules, s.exempt.includes(id)), name = staff.get(id)?.name || list.at(-1).name || "Former employee";
    const t = { staff: id, name, role: staff.get(id)?.role || "", exempt: s.exempt.includes(id), days: 0, regular: 0, overtime: 0, double: 0, pay: 0, missing: 0, daily: [] };
    for (const [d, o] of Object.entries(days)) if (d >= from && d <= to) { const sum = o.regular + o.overtime + o.double; if (sum) t.days++; for (const k of ["regular", "overtime", "double", "pay"]) t[k] += o[k]; t.daily.push([d, o.regular, o.overtime, o.double]); }
    let shown = 0;
    for (const x of list) {
      const day = localDay(x.in, tz), last = x.out ? localDay(x.out, tz) : day; if (last < from || day > to) continue; shown++;
      const missed = !x.out && now - Date.parse(x.in) > MISSED, calc = x.out ? shiftDays(x, s.rules, tz) : null; if (missed) t.missing++;
      shifts.push({ id: x.id, staff: id, name, day, in: localTime(x.in, tz), out: x.out ? localTime(x.out, tz) : "", outDay: last, minutes: calc?.minutes || 0, meal: calc?.meal || 0, noMeal: !!x.noMeal, missed, open: !x.out && !missed, via: x.inVia, outVia: x.outVia, edits: x.edits || [], photoIn: x.photoIn || "", photoOut: x.photoOut || "" });
    }
    if (shown || t.days) rows.push(t);
  }
  return { clinic, clinicName: c.name || "Clinic", timezone: tz, from, to, today: localDay(now, tz), rules: rulesFor(s.rules, to), rows: rows.sort((a, b) => a.name.localeCompare(b.name)), shifts: shifts.sort((a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name) || a.in.localeCompare(b.in)) };
}

// ---- Inside the EHR ----
export async function timeClockApi(me, method, action, query, body) {
  const b = body || {}, clinic = method === "GET" ? query.get("clinic") : b.clinic;
  if (method === "GET" && action === "report" && clinic === "all") {
    if (me?.kind !== "admin") fail(403, "Choose one clinic."); const from = query.get("from"), to = query.get("to"); if (!okDay(from) || !okDay(to) || to < from) fail(400, "Choose the dates.");
    const out = []; for (const r of await store.query("timeClockSettings")) { const c = await readRecord("clinics", r._id); if (c && c.item.access?.status !== "Suspended") out.push(await hours(r._id, from, to)); } return { clinics: out };
  }
  const c = await clinicOf(clinic), w = await who(me, clinic), s = await settingsOf(clinic), tz = zone(c), self = w.self && !s.off.includes(w.self.id) ? w.self : null;
  if (method === "GET") {
    if (action === "mine") {
      const today = localDay(Date.now(), tz), period = payPeriod(s.period, today, Math.max(-60, Math.min(0, Number(query.get("step")) || 0)));
      if (!s.enabled) return { enabled: false, manage: w.manage };
      return { enabled: true, manage: w.manage, timezone: tz, period, photo: wantsPhoto(s, "EHR"), photoRequired: s.photoRequired, photoDays: s.photoDays, self: self ? { id: self.id, name: self.name, pin: !!await store.get("timeClockPins", self.id), ...(await state(clinic, self.id, s, tz)), card: await hours(clinic, period.from, period.to, self.id) } : null };
    }
    if (action === "report") { const from = query.get("from"), to = query.get("to"); if (!w.report) fail(403, "Employee hours aren't turned on for your account."); if (!okDay(from) || !okDay(to) || to < from) fail(400, "Choose the dates."); return { clinics: [await hours(clinic, from, to)] }; }
    if (!w.manage) fail(403, "Only a time clock manager can open this.");
    if (action === "team") {
      const today = localDay(Date.now(), tz), period = payPeriod(s.period, today, Math.max(-60, Math.min(0, Number(query.get("step")) || 0))), now = [];
      for (const o of await store.query("timeOpen", [["clinic", clinic]])) { const r = await store.get("timeShifts", o.shift); if (r) { const x = parse(r); now.push({ staff: x.staff, name: x.name, since: x.in, missed: Date.now() - Date.parse(x.in) > MISSED }); } }
      return { enabled: s.enabled, timezone: tz, period, selfId: w.admin ? "" : w.self?.id || "", now: now.sort((a, z) => a.since.localeCompare(z.since)), people: (await people(clinic)).map(u => ({ id: u.id, name: u.name })), ...(await hours(clinic, period.from, period.to)) };
    }
    if (action === "photo") { const p = okId(query.get("id")) && await store.get("timePhotos", query.get("id")); if (!p || p.clinic !== clinic) fail(404, "This photo was deleted or isn't available."); return { photo: "data:image/jpeg;base64," + p.data, at: p.at, dir: p.dir }; }
    if (action === "settings") {
      const pins = new Set((await store.query("timeClockPins", [["clinic", clinic]])).map(r => r._id)), today = localDay(Date.now(), tz), cur = rulesFor(s.rules, today), next = s.rules.filter(r => r.from > today).sort((x, y) => x.from.localeCompare(y.from))[0] || null;
      return { enabled: s.enabled, link: s.enabled ? s.link : "", approvedOnly: s.approvedOnly, photo: s.photo, photoRequired: s.photoRequired, photoDays: s.photoDays, period: s.period, rules: cur, next, today, weekStart: weekOf(today, cur.weekStart), canLink: true, people: (await people(clinic)).map(u => ({ id: u.id, name: u.name, role: u.role, uses: !s.off.includes(u.id), exempt: s.exempt.includes(u.id), pin: pins.has(u.id) })) };
    }
    fail(404, "Not found.");
  }
  if (method !== "POST") fail(405, "Not allowed.");
  if (action === "punch" || action === "pin") {
    if (!s.enabled) fail(403, "The time clock is off at this clinic.");
    if (!self) fail(409, w.admin ? "To use the time clock, open Credentials on your own staff record and choose This clinician is me." : "Your manager has turned the time clock off for you.");
    if (action === "pin") { await store.commit([pinWrite(clinic, self.id, b.pin)]); return { saved: true }; }
    if (!["in", "out"].includes(b.dir)) fail(400, "Choose clock in or clock out."); return punch(clinic, self, b.dir, "EHR", s, tz, b.photo);
  }
  if (!w.manage) fail(403, "Only a time clock manager can change this.");
  if (action === "settings") {
    // Turning the clock on or off and changing the rules is for the clinic's administrators, not for hours managers.
    if (!w.admin && me.role !== "Subadministrator") fail(403, "Only an administrator or subadministrator can change the time clock settings.");
    const n = { ...s, rules: s.rules.slice() }, writes = [], notes = [];
    if (typeof b.enabled === "boolean" && b.enabled !== s.enabled) { n.enabled = b.enabled; notes.push(b.enabled ? "turned on" : "turned off"); }
    if (typeof b.approvedOnly === "boolean" && b.approvedOnly !== s.approvedOnly) { n.approvedOnly = b.approvedOnly; notes.push(b.approvedOnly ? "link limited to approved locations" : "link works anywhere"); }
    if (b.photo !== undefined || b.photoRequired !== undefined || b.photoDays !== undefined) {
      const p = { photo: b.photo ?? s.photo, photoRequired: b.photoRequired ?? s.photoRequired, photoDays: Number(b.photoDays ?? s.photoDays) };
      if (!["off", "shared", "all"].includes(p.photo) || typeof p.photoRequired !== "boolean" || ![30, 60, 90].includes(p.photoDays)) fail(400, "Choose the photo options.");
      if (Object.keys(p).some(k => p[k] !== s[k])) { Object.assign(n, p); notes.push(p.photo === "off" ? "clock-in photos off" : "clock-in photos " + (p.photo === "all" ? "everywhere" : "on the shared clock") + (p.photoRequired ? ", required" : "") + ", kept " + p.photoDays + " days"); }
    }
    if (n.enabled && !n.link || b.newLink === true && n.enabled) {
      if (s.link) writes.push({ coll: "timeClockLinks", id: sha(s.link), delete: true });
      n.link = crypto.randomBytes(24).toString("base64url"); writes.push({ coll: "timeClockLinks", id: sha(n.link), fields: { clinic } }); if (s.link) notes.push("link replaced");
    }
    if (b.period) { if (!["weekly", "biweekly", "semimonthly", "monthly"].includes(b.period.type) || !okDay(b.period.start)) fail(400, "Choose the pay period and the day one starts."); const p = { type: b.period.type, start: b.period.start }; if (JSON.stringify(p) !== JSON.stringify(s.period)) { n.period = p; notes.push("pay period " + p.type + " from " + p.start); } }
    if (b.rules) {
      let r; try { r = cleanRules(b.rules); } catch (e) { fail(e.status || 400, e.message); }
      const first = s.rules.length === 1 && !(await store.query("timeShifts", [["clinic", clinic]])).length, from = first ? "1900-01-01" : b.rulesFrom; if (!okDay(from)) fail(400, "Choose the day the new rules start.");
      const cur = rulesFor(s.rules, from); if (Object.keys(r).some(k => r[k] !== cur[k])) { n.rules = [...n.rules.filter(x => x.from < from), { from, ...r }]; notes.push("rules changed from " + (first ? "the start" : from) + ": " + describeRules(r)); }
    }
    for (const k of ["exempt", "off"]) if (Array.isArray(b[k])) { const list = [...new Set(b[k].filter(okId))].sort(); if (list.join() !== s[k].slice().sort().join()) { n[k] = list; notes.push(k === "exempt" ? "overtime-exempt staff changed" : "who uses the clock changed"); } }
    if (notes.length || writes.length) await store.commit([saveSettings(clinic, n), ...writes, log(clinic, me, notes.join("; ") || "link created")]);
    return { saved: true, enabled: n.enabled };
  }
  const staff = okId(b.staff) && (await readRecord("staff", b.staff)); if (!staff || staff.item.clinic !== clinic) fail(404, "Choose a staff member at this clinic.");
  if (action === "resetpin") { await store.commit([pinWrite(clinic, b.staff, b.pin), log(clinic, me, "PIN set for " + staff.item.name)]); return { saved: true }; }
  if (action === "shift") {
    if (!w.admin && w.self?.id === b.staff) fail(403, "Someone else has to correct your own time.");
    const old = b.id ? await store.get("timeShifts", String(b.id)) : null, x = old && parse(old), reason = text(b.reason, 300); if (b.id && (!x || x.clinic !== clinic || x.staff !== b.staff || x.void)) fail(404, "That time entry isn't available.");
    if (reason.length < 3) fail(400, "Enter the reason for this change.");
    const at = new Date().toISOString(), by = me.kind === "admin" ? "Organization administrator" : w.self.name || me.role, ptr = await store.getVersioned("timeOpen", b.staff), isOpen = !!x && ptr?.row.shift === x.id, closeOpen = isOpen ? [{ coll: "timeOpen", id: b.staff, delete: true, ifVersion: ptr.version }] : [];
    if (b.remove === true) { if (!x) fail(400, "Choose a time entry."); await store.commit([shiftWrite({ ...x, void: { at, by, reason } }), ...closeOpen, log(clinic, me, "entry removed for " + staff.item.name + " \u00b7 " + localDay(x.in, tz) + ". Reason: " + reason)]); return { saved: true }; }
    if (!okDay(b.day) || !okTime(b.in) || !okTime(b.out)) fail(400, "Enter the date, clock-in time and clock-out time.");
    const a = toInstant(b.day, b.in, tz), z = toInstant(b.out <= b.in ? addDays(b.day, 1) : b.day, b.out, tz); // a clock-out at or before the clock-in is the next day
    if (z > Date.now() + 60000) fail(400, "The clock-out time can't be in the future."); if (z - a > 24 * 3600000) fail(400, "A shift can't be longer than 24 hours.");
    const mine = (await shiftsOf(clinic, b.staff)).filter(y => !y.void && y.id !== x?.id), hit = mine.find(y => Date.parse(y.in) < z && (y.out ? Date.parse(y.out) : Date.parse(y.in) + 60000) > a); if (hit) fail(409, "This overlaps another entry on " + localDay(hit.in, tz) + " at " + localTime(hit.in, tz) + ".");
    const next = { ...(x || { id: crypto.randomUUID(), clinic, staff: b.staff, inVia: "Manager", edits: [] }), name: staff.item.name || "", in: new Date(a).toISOString(), out: new Date(z).toISOString(), noMeal: b.noMeal === true, outVia: x?.outVia || "Manager" };
    next.edits = [...(x?.edits || []), { at, by, reason, was: x ? { in: x.in, out: x.out } : null }];
    await store.commit([shiftWrite(next), ...closeOpen, log(clinic, me, (x ? "entry corrected for " : "entry added for ") + staff.item.name + " \u00b7 " + b.day + " " + b.in + "\u2013" + b.out + ". Reason: " + reason)]); return { saved: true };
  }
  fail(404, "Not found.");
}
export function describeRules(r) {
  const d = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return ["workweek starts " + d[r.weekStart], r.weeklyOt ? "overtime over " + r.weeklyOt + " hours a week" : "no weekly overtime", r.dailyOt && "overtime over " + r.dailyOt + " hours a day", r.dailyDouble && "double time over " + r.dailyDouble + " hours a day", r.seventhDay && "seventh day in a row is overtime", r.rounding && "times rounded to " + r.rounding + " minutes", r.mealAfter && r.mealMinutes + "-minute unpaid break after " + r.mealAfter + " hours"].filter(Boolean).join(", ");
}
