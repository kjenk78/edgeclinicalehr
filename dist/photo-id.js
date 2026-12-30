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
  // Both sides are combined into one labeled JPEG within the existing upload limit.
  // The front alone retains the existing upload format.
  async function combineSides(front, back) {
    if (!back) return front;
    var load = data => new Promise((resolve, reject) => {
      var img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error("Unable to read ID image. Choose the photo again.")); img.src = data;
    });
    var imgs = await Promise.all([load(front), load(back)]);
    for (var [edge, quality] of [[1600, .85], [1400, .78], [1200, .72], [1000, .65], [800, .62]]) {
      var sizes = imgs.map(img => { var k = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight)); return [Math.round(img.naturalWidth*k), Math.round(img.naturalHeight*k)]; });
      var pad = 16, label = 30, c = document.createElement("canvas");
      c.width = Math.max(...sizes.map(x => x[0]))+pad*2;
      c.height = sizes.reduce((h, x) => h + x[1]+pad+label, pad);
      var ctx = c.getContext("2d"), y = pad;
      ctx.fillStyle = "#fff"; ctx.fillRect(0,0,c.width,c.height); ctx.fillStyle = "#222"; ctx.font = "bold 18px sans-serif";
      imgs.forEach((img,i) => { ctx.fillText(i ? "BACK" : "FRONT", pad, y+20); y+=label; ctx.drawImage(img,pad,y,...sizes[i]); y+=sizes[i][1]+pad; });
      var out = c.toDataURL("image/jpeg",quality);
      if (out.length <= 560000) return out;
    }
    throw new Error("Both ID photos are too large. Retake them a little farther from the card.");
  }
  // opts: { clinic, intro, sendText, skipText, upload(dataUrl, expires) -> Promise, done(uploaded:boolean) }
  function render(el, opts) {
    var sendText = opts.sendText || "Upload ID photo", skipText = opts.skipText || "I’ll bring it to my visit";
    el.innerHTML = '<section class="card"><p class="muted">' + esc(opts.clinic || "") + '</p><h1>Photo of your ID</h1><p>' + esc(opts.intro || "Your visit is by telehealth, so we need a photo of a government-issued photo ID (driver’s license, state ID or passport) to confirm who you are.") + '</p>' +
      '<ul class="muted" style="margin:10px 0 0 18px;padding:0"><li>Lay the ID flat in good light.</li><li>Make sure your name, photo and date of birth are readable.</li></ul>' +
      '<label for="pidFile" style="margin-top:14px">Front of photo ID</label><input id="pidFile" type="file" accept="image/*" capture="environment">' +
      '<img id="pidPrev" alt="Front of your photo ID" hidden style="max-width:100%;margin-top:12px;border-radius:10px;border:1px solid #d8dee6">' +
      '<div id="pidBackWrap" hidden><label for="pidBackFile" style="margin-top:14px">Back of photo ID (optional)</label><p class="muted">Skip this if the back is blank, not available or not needed.</p><input id="pidBackFile" type="file" accept="image/*" capture="environment">' +
      '<img id="pidBackPrev" alt="Back of your photo ID" hidden style="max-width:100%;margin-top:12px;border-radius:10px;border:1px solid #d8dee6"><button type="button" class="secondary" id="pidBackRemove" hidden>Remove back photo</button></div>' +
      '<div id="pidExpWrap" hidden><label for="pidExp" style="margin-top:12px">Expiration date on your ID</label><input id="pidExp" type="date"><p class="muted" id="pidExpNote" style="margin-top:6px"></p></div>' +
      '<div class="row"><button type="button" id="pidBtn" disabled>' + esc(sendText) + '</button><button type="button" class="secondary" id="pidSkip">' + esc(skipText) + '</button></div><p class="err" id="pidErr" role="alert" hidden></p></section>';
    var q = function (id) { return el.querySelector("#" + id); }, data = "", back = "", frontVersion = 0, backVersion = 0, readingFront = false, readingBack = false, sending = false;
    var active = () => !!q("pidBtn") && q("pidBtn") === button;
    var button = q("pidBtn");
    var fail = function (m) { var e = q("pidErr"); e.textContent = m; e.hidden = false; };
    var note = function (t) { q("pidExpNote").textContent = t; };
    var update = function () {
      if (!active()) return;
      button.disabled = !data || readingFront || readingBack || sending;
      q("pidFile").disabled = sending;
      q("pidBackFile").disabled = sending || readingFront;
      q("pidBackRemove").disabled = sending;
      q("pidSkip").disabled = sending;
    };
    var clearBack = function () {
      ++backVersion; back = ""; readingBack = false; q("pidBackFile").value = "";
      q("pidBackPrev").removeAttribute("src"); q("pidBackPrev").hidden = true; q("pidBackRemove").hidden = true;
    };
    q("pidFile").onchange = function (e) {
      var file = e.target.files[0], version = ++frontVersion;
      q("pidErr").hidden = true; clearBack(); data = ""; readingFront = true;
      q("pidPrev").removeAttribute("src"); q("pidPrev").hidden = true; q("pidExpWrap").hidden = true; q("pidBackWrap").hidden = true; update();
      shrink(file).then(function (d) {
        if (!active() || version !== frontVersion) return;
        data = d; q("pidPrev").src = d; q("pidPrev").hidden = false; q("pidExpWrap").hidden = false; q("pidBackWrap").hidden = false; q("pidExp").value = "";
        note("Reading the expiration date from your photo…");
        readExpiry(d).then(function (x) {
          if (!active() || version !== frontVersion || data !== d) return;
          if (x && !q("pidExp").value) q("pidExp").value = x;
          note(x ? "Check that the expiration date matches your ID and correct it if needed." : "We couldn’t read the date. Please enter the expiration date shown on your ID.");
        }).catch(function () { if (active() && version === frontVersion) note("Please enter the expiration date shown on your ID."); });
      }).catch(function (x) { if (active() && version === frontVersion) fail(x.message); }).finally(function () { if (active() && version === frontVersion) { readingFront = false; update(); } });
    };
    q("pidBackFile").onchange = function (e) {
      if (!data || sending) return;
      var file=e.target.files[0], version=++backVersion;
      q("pidErr").hidden=true; back=""; readingBack=!!file; q("pidBackPrev").removeAttribute("src"); q("pidBackPrev").hidden=true; q("pidBackRemove").hidden=!file; update();
      if(!file)return;
      shrink(file).then(function (d) {
        if (!active() || version !== backVersion) return;
        back=d; q("pidBackPrev").src=d; q("pidBackPrev").hidden=false;
      }).catch(function (x) { if (active() && version === backVersion) { fail(x.message); q("pidBackFile").value=""; q("pidBackRemove").hidden=true; } }).finally(function () { if (active() && version === backVersion) { readingBack=false; update(); } });
    };
    q("pidBackRemove").onclick = function () { if(!sending){clearBack();q("pidErr").hidden=true;update()} };
    q("pidBtn").onclick = async function () {
      if (!data || sending || readingFront || readingBack) return;
      var exp = q("pidExp").value;
      if (!exp) return fail("Enter the expiration date shown on your ID.");
      if (exp < todayIso()) return fail("This ID has expired. Please use a current, unexpired photo ID.");
      sending = true; update(); button.textContent = "Uploading…";
      try { var image = await combineSides(data, back); if(!active())return; await opts.upload(image, exp); if(active())opts.done(true); }
      catch(x) { if(active()){fail(x.message);sending=false;button.textContent=sendText;update()} }
    };
    q("pidSkip").onclick = function () { if(!sending)opts.done(false); };
  }
  var api = { render: render, intro: intro, shrink: shrink, findExpiry: findExpiry, readExpiry: readExpiry };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PhotoID = api;
})(typeof self !== "undefined" ? self : this);
