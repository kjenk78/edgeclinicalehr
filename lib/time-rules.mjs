// Turns clock-in and clock-out times into regular, overtime and double-time hours, using each clinic's own rules.
// Pure functions: nothing is stored here. Punches are never changed; rounding and breaks apply only to the totals.
const MIN = 60000, DAY = 86400000;
export const DEFAULT_RULES = { weekStart: 0, weeklyOt: 40, dailyOt: 0, dailyDouble: 0, seventhDay: false, otRate: 1.5, dtRate: 2, rounding: 0, mealAfter: 0, mealMinutes: 0, midnight: "split" };
export const DEFAULT_PERIOD = { type: "biweekly", start: "2026-12-27" };
const fmts = new Map();
function parts(at, tz) {
  let f = fmts.get(tz); if (!f) fmts.set(tz, f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }));
  return Object.fromEntries(f.formatToParts(new Date(at)).map(p => [p.type, p.value]));
}
export const localDay = (at, tz) => { const p = parts(at, tz); return p.year + "-" + p.month + "-" + p.day; };
export const localTime = (at, tz) => { const p = parts(at, tz); return p.hour + ":" + p.minute; };
// A wall-clock date and time at the clinic, as an instant. A time skipped when clocks go forward lands just after it.
export function toInstant(day, time, tz) {
  const want = Date.parse(day + "T" + time + ":00Z"); let t = want;
  for (let i = 0; i < 3; i++) { const p = parts(t, tz), got = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second); if (got === want) break; t += want - got; }
  return t;
}
export const addDays = (day, n) => new Date(Date.parse(day + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
const weekday = day => new Date(day + "T12:00:00Z").getUTCDay();
export const weekOf = (day, start) => addDays(day, -((weekday(day) - start + 7) % 7));

// Rules are kept with the date they start, so changing them never rewrites hours already worked.
export function rulesFor(versions, day) {
  const list = (versions || []).slice().sort((a, b) => a.from.localeCompare(b.from)); let r = list[0], n = 0;
  list.forEach((v, i) => { if (v.from <= day) { r = v; n = i; } });
  return { ...DEFAULT_RULES, ...(r || {}), version: n };
}
const round = (t, m) => m ? Math.round(t / (m * MIN)) * m * MIN : Math.floor(t / MIN) * MIN;

// One finished shift as minutes on each local day, after rounding and the automatic unpaid break.
export function shiftDays(s, versions, tz) {
  const first = localDay(s.in, tz), r = rulesFor(versions, first), a = round(Date.parse(s.in), r.rounding), b = Math.max(a, round(Date.parse(s.out), r.rounding));
  const gross = (b - a) / MIN, meal = r.mealAfter && r.mealMinutes && !s.noMeal && gross > r.mealAfter * 60 ? Math.min(r.mealMinutes, gross) : 0;
  const days = []; let t = a;
  if (r.midnight === "split") while (t < b) { const d = localDay(t, tz), end = Math.min(b, toInstant(addDays(d, 1), "00:00", tz)); if (end <= t) break; days.push([d, (end - t) / MIN]); t = end; }
  else days.push([first, gross]);
  // The break comes off the longest part of the shift.
  if (meal) { const big = days.reduce((x, y) => y[1] > x[1] ? y : x); big[1] = Math.max(0, big[1] - meal); }
  return { days: days.length ? days : [[first, 0]], meal, minutes: days.reduce((n, d) => n + d[1], 0) };
}

// day -> { regular, overtime, double } in minutes for one person. Daily limits come first, then the weekly limit on
// what is still regular, so no hour is counted as overtime twice.
export function classify(minutesByDay, versions, exempt = false) {
  const out = {}, weeks = new Map();
  for (const day of Object.keys(minutesByDay).sort()) {
    const r = rulesFor(versions, day), key = r.version + "|" + weekOf(day, r.weekStart);
    if (!weeks.has(key)) weeks.set(key, { r, days: [] }); weeks.get(key).days.push(day);
  }
  for (const { r, days } of weeks.values()) {
    let used = 0;
    const seven = r.seventhDay && days.filter(d => minutesByDay[d] > 0).length === 7;
    days.forEach((day, i) => {
      const total = minutesByDay[day], o = { regular: total, overtime: 0, double: 0 };
      if (!exempt) {
        if (r.dailyDouble) o.double = Math.max(0, total - r.dailyDouble * 60);
        const rest = total - o.double;
        o.overtime = seven && i === 6 ? rest : r.dailyOt ? Math.max(0, rest - r.dailyOt * 60) : 0;
        o.regular = rest - o.overtime;
        if (r.weeklyOt) { const over = Math.min(o.regular, Math.max(0, used + o.regular - r.weeklyOt * 60)); o.regular -= over; o.overtime += over; }
        used += o.regular;
      }
      o.pay = o.regular + o.overtime * r.otRate + o.double * r.dtRate; out[day] = o;
    });
  }
  return out;
}

// The pay period that holds a day, and its neighbors.
export function payPeriod(p, day, step = 0) {
  const t = p?.type || DEFAULT_PERIOD.type, anchor = p?.start || DEFAULT_PERIOD.start; let [y, m, d] = day.split("-").map(Number);
  if (t === "weekly" || t === "biweekly") {
    const len = t === "weekly" ? 7 : 14, n = Math.floor((Date.parse(day + "T12:00:00Z") - Date.parse(anchor + "T12:00:00Z")) / DAY / len) + step, from = addDays(anchor, n * len);
    return { from, to: addDays(from, len - 1) };
  }
  const iso = (yy, mm, dd) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  if (t === "monthly") return { from: iso(y, m + step, 1), to: iso(y, m + step + 1, 0) };
  const half = (m - 1) * 2 + (d > 15 ? 1 : 0) + step, mm = Math.floor(half / 2) + 1, second = ((half % 2) + 2) % 2 === 1;
  return second ? { from: iso(y, mm, 16), to: iso(y, mm + 1, 0) } : { from: iso(y, mm, 1), to: iso(y, mm, 15) };
}

const num = (v, lo, hi, what) => { const n = Number(v || 0); if (!Number.isFinite(n) || n < lo || n > hi) throw Object.assign(new Error(what), { status: 400 }); return Math.round(n * 100) / 100; };
export function cleanRules(b) {
  const r = {
    weekStart: num(b.weekStart, 0, 6, "Choose the day the workweek starts."), weeklyOt: num(b.weeklyOt, 0, 168, "Weekly overtime must be between 0 and 168 hours."),
    dailyOt: num(b.dailyOt, 0, 24, "Daily overtime must be between 0 and 24 hours."), dailyDouble: num(b.dailyDouble, 0, 24, "Daily double time must be between 0 and 24 hours."),
    seventhDay: b.seventhDay === true, otRate: num(b.otRate || 1.5, 1, 5, "The overtime rate must be between 1 and 5."), dtRate: num(b.dtRate || 2, 1, 5, "The double-time rate must be between 1 and 5."),
    rounding: num(b.rounding, 0, 15, "Choose a rounding option."), mealAfter: num(b.mealAfter, 0, 24, "The break rule must be between 0 and 24 hours."), mealMinutes: num(b.mealMinutes, 0, 120, "The break must be between 0 and 120 minutes."),
    midnight: b.midnight === "start" ? "start" : "split"
  };
  if (![0, 5, 6, 10, 15].includes(r.rounding) || !Number.isInteger(r.weekStart)) throw Object.assign(new Error("Choose a rounding option."), { status: 400 });
  if (r.dailyOt && r.dailyDouble && r.dailyDouble <= r.dailyOt) throw Object.assign(new Error("Double time must start after daily overtime."), { status: 400 });
  if (!r.mealAfter !== !r.mealMinutes) throw Object.assign(new Error("For an automatic break, enter both the hours worked and the break minutes."), { status: 400 });
  return r;
}
