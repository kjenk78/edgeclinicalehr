/* Online booking slot rules, shared by the public booking page and the server
   so both agree on which times are open. Mirrors the workspace scheduler. */
(function (root) {
  "use strict";
  var minOf = function (t) { return /^\d{2}:\d{2}$/.test(t || "") ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : NaN; };
  var hhmm = function (m) { return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
  var validDate = function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || "") && !isNaN(Date.parse(d + "T12:00:00Z")) && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d; };
  var dow = function (d) { return new Date(d + "T12:00:00Z").getUTCDay(); };
  var overlaps = function (s, e, os, oe) { return s < oe && os < e; };
  var holds = function (a) { return ["Cancelled", "No show"].indexOf(a.status) < 0; };
  function dateShift(d, n) { var a = new Date(d + "T12:00:00Z"); a.setUTCDate(a.getUTCDate() + n); return a.toISOString().slice(0, 10); }
  function dateDiff(a, b) { return Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86400000); }
  function clinicNow(tz, at) {
    var parts = {}; new Intl.DateTimeFormat("en-CA", { timeZone: tz || "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at || new Date()).forEach(function (p) { parts[p.type] = p.value; });
    return { date: parts.year + "-" + parts.month + "-" + parts.day, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
  }
  // Blocked time: one day, a date range, or weekly on chosen days (every 1 or 2 weeks) until an optional end date.
  function blockApplies(b, date) {
    if (!b || !validDate(date) || !validDate(b.date) || date < b.date) return false;
    if (b.repeat === "range") return validDate(b.endDate) && date <= b.endDate;
    if (b.repeat === "weekly") {
      if (b.until && date > b.until) return false;
      if ((b.days || []).indexOf(dow(date)) < 0) return false;
      var every = Number(b.every) === 2 ? 2 : 1, weekStart = dateShift(b.date, -dow(b.date));
      return Math.floor(dateDiff(date, weekStart) / 7) % every === 0;
    }
    return b.date === date;
  }
  function hoursFor(s, d) { var h = (s.hours || [])[dow(d)]; return h && h.open ? h.periods || [] : []; }
  function teleOn(s) { return !!(s.telehealth && s.telehealth.enabled); }
  function teleHoursFor(s, d) { if (!teleOn(s)) return []; var h = (s.telehealth.hours || [])[dow(d)]; return h && h.open ? h.periods || [] : []; }
  // Visit modes a patient may pick: telehealth only when the clinic has turned it on.
  function typeModes(s, t) { var m = (t && t.modes) || ["In person"]; return m.filter(function (x) { return x !== "Telehealth" || teleOn(s); }); }
  function inWindow(s, date, time, now) { var ahead = dateDiff(date, now.date); return ahead >= 0 && ahead <= Number(s.horizon) && ahead * 1440 + minOf(time) - now.minutes >= Number(s.lead); }
  function providerFits(s, appts, date, time, duration, provider, windows) {
    var start = minOf(time), end = start + Number(duration);
    var p = (s.providers || []).find(function (x) { return x.name === provider && x.active; });
    if (!p || (p.days || []).indexOf(dow(date)) < 0) return false;
    if (!(windows || hoursFor(s, date)).some(function (w) { return start >= minOf(w.start) && end <= minOf(w.end); })) return false;
    if ((s.blocks || []).some(function (b) { return blockApplies(b, date) && (!b.provider || b.provider === provider) && overlaps(start, end, minOf(b.start), minOf(b.end)); })) return false;
    return !appts.some(function (a) { return a.date === date && holds(a) && a.provider === provider && overlaps(start, end, minOf(a.time), minOf(a.time) + (Number(a.duration) || 30)); });
  }
  function onlineTypes(s) { return (s.types || []).filter(function (t) { return t.active && t.online && typeModes(s, t).length; }); }
  function slots(s, appts, date, typeId, provider, at, mode) {
    var t = onlineTypes(s).find(function (x) { return x.id === typeId; });
    if (!s.online || !t || !validDate(date)) return [];
    var now = clinicNow(s.timezone, at), dur = Number(t.duration), step = Number(s.step) || 15, out = {};
    var provs = (s.providers || []).filter(function (p) { return p.active && (!provider || p.name === provider); });
    if (mode && typeModes(s, t).indexOf(mode) < 0) return [];
    var windows = mode === "Telehealth" ? teleHoursFor(s, date) : hoursFor(s, date);
    windows.forEach(function (w) {
      for (var i = minOf(w.start); i + dur <= minOf(w.end); i += step) {
        var tm = hhmm(i);
        if (!inWindow(s, date, tm, now)) continue;
        var free = provs.filter(function (p) { return providerFits(s, appts, date, tm, dur, p.name, windows); }).map(function (p) { return p.name; });
        if (free.length) out[tm] = { time: tm, providers: free, end: hhmm(i + dur) };
      }
    });
    return Object.keys(out).sort().map(function (k) { return out[k]; });
  }
  // Providers with at least one open time on a date (for the booking page's provider list).
  function providersOn(s, appts, date, typeId, at, mode) { var seen = {}; slots(s, appts, date, typeId, "", at, mode).forEach(function (x) { x.providers.forEach(function (n) { seen[n] = 1; }); }); return (s.providers || []).filter(function (p) { return seen[p.name]; }).map(function (p) { return p.name; }); }
  // Keep the consent wording identical between the registration UI and the server's record.
  function registrationSmsDisclosure(clinic, phone) {
    return "I agree to receive automated appointment reminders and form links by text from " + (clinic || "the clinic") + " at " + phone + ". Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not required to register or receive care.";
  }
  var BC = { registrationSmsDisclosure: registrationSmsDisclosure, slots: slots, providersOn: providersOn, typeModes: typeModes, teleOn: teleOn, onlineTypes: onlineTypes, clinicNow: clinicNow, dateShift: dateShift, dateDiff: dateDiff, validDate: validDate, minOf: minOf, hhmm: hhmm, dow: dow, blockApplies: blockApplies };
  if (typeof module !== "undefined" && module.exports) module.exports = BC; else root.BookingCore = BC;
})(typeof self !== "undefined" ? self : this);
