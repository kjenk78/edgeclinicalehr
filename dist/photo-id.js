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
  // opts: { clinic, intro, upload(dataUrl) -> Promise, done(uploaded:boolean) }
  function render(el, opts) {
    el.innerHTML = '<section class="card"><p class="muted">' + esc(opts.clinic || "") + '</p><h1>Photo of your ID</h1><p>' + esc(opts.intro || "Your visit is by telehealth, so we need a photo of a government-issued photo ID (driver\u2019s license, state ID or passport) to confirm who you are.") + '</p>' +
      '<ul class="muted" style="margin:10px 0 0 18px;padding:0"><li>Lay the ID flat in good light.</li><li>Make sure your name, photo and date of birth are readable.</li></ul>' +
      '<label for="pidFile" style="margin-top:14px">Take or choose a photo</label><input id="pidFile" type="file" accept="image/*" capture="environment">' +
      '<img id="pidPrev" alt="Preview of your ID photo" hidden style="max-width:100%;margin-top:12px;border-radius:10px;border:1px solid #d8dee6">' +
      '<div class="row"><button type="button" id="pidBtn" disabled>Upload ID photo</button><button type="button" class="secondary" id="pidSkip">I\u2019ll bring it to my visit</button></div><p class="err" id="pidErr" role="alert" hidden></p></section>';
    var q = function (id) { return el.querySelector("#" + id); }, data = "";
    var fail = function (m) { var e = q("pidErr"); e.textContent = m; e.hidden = false; };
    q("pidFile").onchange = function (e) {
      q("pidErr").hidden = true; q("pidBtn").disabled = true;
      shrink(e.target.files[0]).then(function (d) { data = d; q("pidPrev").src = d; q("pidPrev").hidden = false; q("pidBtn").disabled = false; }).catch(function (x) { fail(x.message); });
    };
    q("pidBtn").onclick = function () {
      if (!data) return fail("Take or choose a photo first.");
      q("pidBtn").disabled = true; q("pidBtn").textContent = "Uploading\u2026";
      opts.upload(data).then(function () { opts.done(true); }).catch(function (x) { fail(x.message); q("pidBtn").disabled = false; q("pidBtn").textContent = "Upload ID photo"; });
    };
    q("pidSkip").onclick = function () { opts.done(false); };
  }
  var api = { render: render, shrink: shrink };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PhotoID = api;
})(typeof self !== "undefined" ? self : this);
