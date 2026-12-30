/* Photo ID capture for patients (online booking page and secure forms link).
   Shrinks the photo in the browser so it fits on the patient record, then hands
   a JPEG data URL to the caller's upload function. */
(function (root) {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type)) return reject(new Error("Choose a photo of your ID."));
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var max = 1600, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        var q = 0.85, out = c.toDataURL("image/jpeg", q);
        while (out.length > 560000 && q > 0.35) { q -= 0.1; out = c.toDataURL("image/jpeg", q); }
        if (out.length > 560000) { c.width = Math.round(c.width * 0.7); c.height = Math.round(c.height * 0.7); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); out = c.toDataURL("image/jpeg", 0.6); }
        out.length > 560000 ? reject(new Error("That photo is too large. Try again a little farther from the ID.")) : resolve(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("That file couldn\u2019t be read as a photo. Try a JPEG or PNG.")); };
      img.src = url;
    });
  }
  // ---- Expiration date reading (runs in the browser with self-hosted Tesseract) ----
  var MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12 };
  function iso(y, m, d) {
    y = Number(y); m = Number(m); d = Number(d);
    if (y < 100) y += 2000;
    if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return "";
    var t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 ? t.toISOString().slice(0, 10) : "";
  }
  function datesIn(line) {
    var out = [], m, L = line.toUpperCase().replace(/[O]/g, function (c, i, str) { return /\d/.test(str[i - 1] || "") || /\d/.test(str[i + 1] || "") ? "0" : c; });
    var re1 = /(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{4}|\d{2})(?!\d)/g; while ((m = re1.exec(L))) out.push(iso(m[3], m[1], m[2]));
    var re2 = /(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/g; while ((m = re2.exec(L))) out.push(iso(m[1], m[2], m[3]));
    var re3 = /(\d{1,2})\s*([A-Z]{3,4})[A-Z]*\s*[\/ ]?\s*(?:[A-Z]{3,4}\s*)?(\d{4})/g; while ((m = re3.exec(L))) if (MON[m[2]]) out.push(iso(m[3], MON[m[2]], m[1]));
    var re4 = /\b(\d{2})(\d{2})(\d{4})\b/g; while ((m = re4.exec(L))) out.push(iso(m[3], m[1], m[2]));
    return out.filter(Boolean);
  }
  // Picks the date on an "EXP"/"expires"/"4b" line; otherwise the latest date found (birth and issue dates are earlier).
  function findExpiry(text) {
    var lines = String(text || "").split(/\n/), tagged = [], all = [];
    lines.forEach(function (ln, i) {
      var ds = datesIn(ln); all = all.concat(ds);
      if (/\bEXP|EXPIR|\b4B\b|DATE OF EXPIRATION|VALID UNTIL|VALID THRU/i.test(ln)) tagged = tagged.concat(ds.length ? ds : datesIn(lines[i + 1] || ""));
    });
    var pick = function (a) { return a.sort().slice(-1)[0] || ""; };
    return pick(tagged) || pick(all);
  }
  var ocrWorker = null;
  function loadScript(src) { return new Promise(function (ok, no) { if (root.Tesseract) return ok(); var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
  function readExpiry(dataUrl) {
    return loadScript("/ocr/tesseract.min.js").then(function () {
      ocrWorker = ocrWorker || root.Tesseract.createWorker("eng", 1, { workerPath: "/ocr/worker.min.js", corePath: "/ocr/", langPath: "/ocr", gzip: true, workerBlobURL: false, cacheMethod: "none" });
      return ocrWorker;
    }).then(function (w) { return w.recognize(dataUrl); }).then(function (r) { return findExpiry(r.data.text); });
  }
  var todayIso = function () { var d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  // Why the clinic is asking: a telehealth visit, a new patient, or every ID on file has expired.
  var WHAT = "a government-issued photo ID (driver\u2019s license, state ID or passport)";
  function intro(reason) {
    return reason === "expired" ? "The photo ID we have on file has expired. Please upload a photo of your current government-issued photo ID (driver\u2019s license, state ID or passport)." :
      reason === "required" ? "To finish booking, add a photo of " + WHAT + ". Your visit isn\u2019t booked yet." :
      reason === "new" ? "Because you\u2019re a new patient, please add a photo of " + WHAT + " so we can confirm who you are." : "";
  }
  // opts: { clinic, intro, sendText, skipText, upload(dataUrl, expires) -> Promise, done(uploaded:boolean) }
  function render(el, opts) {
    var sendText = opts.sendText || "Upload ID photo", skipText = opts.skipText || "I\u2019ll bring it to my visit";
    el.innerHTML = '<section class="card"><p class="muted">' + esc(opts.clinic || "") + '</p><h1>Photo of your ID</h1><p>' + esc(opts.intro || "Your visit is by telehealth, so we need a photo of a government-issued photo ID (driver\u2019s license, state ID or passport) to confirm who you are.") + '</p>' +
      '<ul class="muted" style="margin:10px 0 0 18px;padding:0"><li>Lay the ID flat in good light.</li><li>Make sure your name, photo and date of birth are readable.</li></ul>' +
      '<label for="pidFile" style="margin-top:14px">Take or choose a photo</label><input id="pidFile" type="file" accept="image/*" capture="environment">' +
      '<img id="pidPrev" alt="Preview of your ID photo" hidden style="max-width:100%;margin-top:12px;border-radius:10px;border:1px solid #d8dee6">' +
      '<div id="pidExpWrap" hidden><label for="pidExp" style="margin-top:12px">Expiration date on your ID</label><input id="pidExp" type="date"><p class="muted" id="pidExpNote" style="margin-top:6px"></p></div>' +
      '<div class="row"><button type="button" id="pidBtn" disabled>' + esc(sendText) + '</button><button type="button" class="secondary" id="pidSkip">' + esc(skipText) + '</button></div><p class="err" id="pidErr" role="alert" hidden></p></section>';
    var q = function (id) { return el.querySelector("#" + id); }, data = "";
    var fail = function (m) { var e = q("pidErr"); e.textContent = m; e.hidden = false; };
    var note = function (t) { q("pidExpNote").textContent = t; };
    q("pidFile").onchange = function (e) {
      q("pidErr").hidden = true; q("pidBtn").disabled = true;
      shrink(e.target.files[0]).then(function (d) {
        data = d; q("pidPrev").src = d; q("pidPrev").hidden = false; q("pidExpWrap").hidden = false; q("pidExp").value = ""; q("pidBtn").disabled = false;
        note("Reading the expiration date from your photo\u2026");
        readExpiry(d).then(function (x) {
          if (data !== d) return;
          if (x) { q("pidExp").value = x; note("We read this from your photo. Check that it matches your ID and correct it if needed."); }
          else note("We couldn\u2019t read the date. Please enter the expiration date shown on your ID.");
        }).catch(function () { if (data === d) note("Please enter the expiration date shown on your ID."); });
      }).catch(function (x) { fail(x.message); });
    };
    q("pidBtn").onclick = function () {
      if (!data) return fail("Take or choose a photo first.");
      var exp = q("pidExp").value;
      if (!exp) return fail("Enter the expiration date shown on your ID.");
      if (exp < todayIso()) return fail("This ID has expired. Please use a current, unexpired photo ID.");
      q("pidBtn").disabled = true; q("pidBtn").textContent = "Uploading\u2026";
      opts.upload(data, exp).then(function () { opts.done(true); }).catch(function (x) { fail(x.message); q("pidBtn").disabled = false; q("pidBtn").textContent = sendText; });
    };
    q("pidSkip").onclick = function () { opts.done(false); };
  }
  var api = { render: render, intro: intro, shrink: shrink, findExpiry: findExpiry, readExpiry: readExpiry };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PhotoID = api;
})(typeof self !== "undefined" ? self : this);
