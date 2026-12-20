/* Weight Management Follow-Up questionnaire (MedWoRx).
   One definition shared by the EHR workspace (kiosk, portal, staff) and the
   server, so the questions, the checks and the signed text are identical. */
(function (root) {
  "use strict";
  var TITLE = "Weight Management Follow-Up Questionnaire";
  var CONSENT = "I confirm that the information provided is accurate to the best of my knowledge. I have had the opportunity to discuss my current treatment, its expected benefits, risks, side effects, and alternatives with my healthcare provider and to ask questions. I voluntarily consent to continued weight management care as recommended by my provider. I understand that I may decline or withdraw consent at any time.";
  var S = {
    feeling: ["Better", "About the same", "Worse"],
    appetite: ["Improved", "Unchanged", "Increased"],
    adherent: ["Yes", "No", "Not applicable"],
    sideEffects: ["None", "Nausea", "Vomiting", "Constipation", "Diarrhea", "Reflux", "Abdominal pain", "Headache", "Dizziness", "Injection-site reaction", "Other"],
    changes: ["Yes", "No"],
    pregnancy: ["Yes", "No", "N/A"],
    refill: ["Yes", "No", "Not applicable"]
  };
  var MAX = 600;
  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function str(v, n) { return String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, n || MAX); }
  function radios(name, opts, label, req) {
    return '<fieldset class="wlq-q"><legend>' + esc(label) + (req ? ' <span class="wlq-req">*</span>' : "") + '</legend><div class="wlq-opts">' +
      opts.map(function (o) { return '<label class="wlq-opt"><input type="radio" name="wlq_' + name + '" value="' + esc(o) + '"' + (req ? " required" : "") + '><span>' + esc(o) + '</span></label>'; }).join("") + "</div></fieldset>";
  }
  function checks(name, opts, label) {
    return '<fieldset class="wlq-q"><legend>' + esc(label) + '</legend><div class="wlq-opts">' +
      opts.map(function (o) { return '<label class="wlq-opt"><input type="checkbox" name="wlq_' + name + '_' + o.toLowerCase().replace(/[^a-z]+/g, "_") + '" value="1"><span>' + esc(o) + '</span></label>'; }).join("") + "</div></fieldset>";
  }
  function text(name, label, ph, big) {
    return '<label class="wlq-text"><span>' + esc(label) + '</span>' + (big ? '<textarea name="wlq_' + name + '" maxlength="' + MAX + '" rows="2" placeholder="' + esc(ph || "") + '"></textarea>' : '<input name="wlq_' + name + '" maxlength="' + MAX + '" placeholder="' + esc(ph || "") + '">') + "</label>";
  }
  function sec(title, body) { return '<section class="wlq-sec"><h3>' + esc(title) + "</h3>" + body + "</section>"; }
  // The questions only (the caller wraps them in its own form and adds the signature step).
  function render() {
    return '<div class="wlq">' +
      sec("Treatment progress",
        '<label class="wlq-text wlq-short"><span>Current weight, if known (lb)</span><input name="wlq_weight" inputmode="decimal" maxlength="6" placeholder="e.g. 212"></label>' +
        radios("feeling", S.feeling, "Since your last visit, have you been feeling", true) +
        radios("appetite", S.appetite, "Appetite or cravings", true) +
        radios("adherent", S.adherent, "Taking medication as prescribed?", true) +
        text("adherenceNote", "If no, please explain", "e.g. missed one weekly dose while traveling")) +
      sec("Medication tolerance",
        checks("se", S.sideEffects, "Side effects (check all that apply)") +
        text("seOther", "Other side effect", "Describe") +
        text("seDetail", "If you have side effects, describe when and how severe", "e.g. mild nausea the day after the injection", true)) +
      sec("Changes in health and treatment needs",
        radios("changes", S.changes, "New diagnoses, medications, allergies, or recent hospital or ER visits?", true) +
        text("changesDetail", "If yes, please describe", "", true) +
        radios("pregnancy", S.pregnancy, "Pregnant, breastfeeding, or planning pregnancy?", true) +
        radios("refill", S.refill, "Need a medication refill?", true) +
        text("questions", "Questions, concerns, or goals for this visit", "", true)) +
      sec("Consent to continued treatment", '<p class="wlq-consent">' + esc(CONSENT) + '</p><label class="wlq-attest"><input type="checkbox" name="wlq_attest" value="1" required> <span>I have read this statement. I will sign it on the next screen.</span></label>') +
      "</div>";
  }
  function pick(d, name, opts) { var v = str(d["wlq_" + name], 40); return opts.indexOf(v) >= 0 ? v : ""; }
  function collect(d) {
    d = d || {};
    var a = {
      weight: str(d.wlq_weight, 6), feeling: pick(d, "feeling", S.feeling), appetite: pick(d, "appetite", S.appetite),
      adherent: pick(d, "adherent", S.adherent), adherenceNote: str(d.wlq_adherenceNote),
      sideEffects: S.sideEffects.filter(function (o) { return !!d["wlq_se_" + o.toLowerCase().replace(/[^a-z]+/g, "_")]; }),
      seOther: str(d.wlq_seOther, 200), seDetail: str(d.wlq_seDetail),
      changes: pick(d, "changes", S.changes), changesDetail: str(d.wlq_changesDetail),
      pregnancy: pick(d, "pregnancy", S.pregnancy), refill: pick(d, "refill", S.refill), questions: str(d.wlq_questions)
    };
    if (a.weight && !/^\d{2,3}(\.\d)?$/.test(a.weight)) return { error: "Enter your weight as a number of pounds, or leave it blank." };
    if (!a.feeling || !a.appetite || !a.adherent) return { error: "Answer the three treatment progress questions." };
    if (a.adherent === "No" && !a.adherenceNote) return { error: "Please explain why the medication isn\u2019t being taken as prescribed." };
    if (!a.sideEffects.length) return { error: "Check \u201cNone\u201d or the side effects you have had." };
    if (a.sideEffects.indexOf("None") >= 0 && a.sideEffects.length > 1) return { error: "\u201cNone\u201d can\u2019t be checked together with a side effect." };
    if (a.sideEffects.indexOf("Other") >= 0 && !a.seOther) return { error: "Describe the other side effect." };
    if (!a.changes || !a.pregnancy || !a.refill) return { error: "Answer the questions about changes in health, pregnancy and refills." };
    if (a.changes === "Yes" && !a.changesDetail) return { error: "Describe the new diagnoses, medications, allergies or hospital visits." };
    if (!d.wlq_attest) return { error: "Check the box to confirm you have read the consent statement." };
    return { answers: a };
  }
  function seList(a) { return a.sideEffects.filter(function (x) { return x !== "None" && x !== "Other"; }).concat(a.seOther ? [a.seOther] : []); }
  function summary(a) {
    var se = a.sideEffects.indexOf("None") >= 0 ? "None" : seList(a).join(", ");
    return [["Current weight (patient reported)", a.weight ? a.weight + " lb" : "Not provided"], ["Feeling since last visit", a.feeling], ["Appetite or cravings", a.appetite],
      ["Taking medication as prescribed", a.adherent + (a.adherenceNote ? " \u2014 " + a.adherenceNote : "")], ["Side effects", se + (a.seDetail ? " \u2014 " + a.seDetail : "")],
      ["New diagnoses, medications, allergies or hospital/ER visits", a.changes + (a.changesDetail ? " \u2014 " + a.changesDetail : "")],
      ["Pregnant, breastfeeding or planning pregnancy", a.pregnancy], ["Needs a medication refill", a.refill], ["Questions, concerns or goals", a.questions || "None listed"]];
  }
  // Plain text that is signed and filed (answers + consent statement).
  function toText(a, meta) {
    meta = meta || {};
    return TITLE + "\n" + (meta.clinic ? meta.clinic + "\n" : "") + "\nPatient: " + (meta.name || "") + (meta.dob ? "   DOB: " + meta.dob : "") + "\nVisit date: " + (meta.date || "") + "\n\n" +
      summary(a).map(function (r) { return r[0] + ": " + r[1]; }).join("\n") + "\n\nCONSENT TO CONTINUED TREATMENT\n" + CONSENT;
  }
  // A short history sentence for the clinician to insert (patient reported).
  function hpiText(a) {
    var parts = [];
    parts.push("Per the follow-up questionnaire, the patient reports feeling " + a.feeling.toLowerCase() + " since the last visit, with appetite/cravings " + a.appetite.toLowerCase() + ".");
    if (a.adherent === "Yes") parts.push("Taking medication as prescribed."); else if (a.adherent === "No") parts.push("Not taking medication as prescribed: " + a.adherenceNote.replace(/\.$/, "") + ".");
    if (a.sideEffects.indexOf("None") >= 0) parts.push("Denies side effects."); else parts.push("Reports side effects of " + seList(a).join(", ").toLowerCase() + (a.seDetail ? " (" + a.seDetail.replace(/\.$/, "") + ")" : "") + ".");
    parts.push(a.changes === "Yes" ? "Reports health changes since the last visit: " + a.changesDetail.replace(/\.$/, "") + "." : "Denies new diagnoses, medications, allergies, or hospital/ER visits.");
    if (a.pregnancy === "No") parts.push("Denies pregnancy, breastfeeding, or plans for pregnancy."); else if (a.pregnancy === "Yes") parts.push("Reports pregnancy, breastfeeding, or plans for pregnancy.");
    if (a.refill === "Yes") parts.push("Requests a medication refill.");
    if (a.questions) parts.push("Questions or goals today: " + a.questions + (/[.?!]$/.test(a.questions) ? "" : "."));
    return parts.join(" ");
  }
  var CSS = ".wlq-sec{margin:0 0 16px;padding:14px 16px;border:1px solid #d7e3ea;border-radius:14px;background:#fff}.wlq-sec h3{margin:0 0 10px;font-size:16px;color:#0e3a5b}.wlq-q{border:0;margin:0 0 12px;padding:0}.wlq-q legend{font-weight:700;font-size:14px;margin-bottom:6px;padding:0}.wlq-req{color:#b3412e}.wlq-opts{display:flex;flex-wrap:wrap;gap:6px}.wlq-opt{position:relative}.wlq-opt input{position:absolute;opacity:0;pointer-events:none}.wlq-opt span{display:inline-block;padding:8px 14px;border:1px solid #c9d9e3;border-radius:999px;font-size:14px;font-weight:600;cursor:pointer;background:#fff;color:#33505f}.wlq-opt input:checked+span{background:#0a76b3;border-color:#0a76b3;color:#fff}.wlq-opt input:focus-visible+span{outline:2px solid #0a76b3;outline-offset:2px}.wlq-text{display:flex;flex-direction:column;gap:4px;margin:0 0 12px;font-size:14px;font-weight:700}.wlq-text input,.wlq-text textarea{font:inherit;font-weight:400;padding:9px 11px;border:1px solid #c9d9e3;border-radius:10px}.wlq-short{max-width:240px}.wlq-consent{font-size:14px;line-height:1.55;background:#f5fafd;border:1px solid #d7e3ea;border-radius:10px;padding:12px}.wlq-attest{display:flex;gap:8px;align-items:flex-start;font-size:14px;font-weight:600}";
  function injectCss(doc) { doc = doc || (typeof document !== "undefined" ? document : null); if (!doc || doc.getElementById("wlq-css")) return; var s = doc.createElement("style"); s.id = "wlq-css"; s.textContent = CSS; doc.head.appendChild(s); }
  var WLQ = { TITLE: TITLE, CONSENT: CONSENT, OPTIONS: S, render: render, collect: collect, summary: summary, toText: toText, hpiText: hpiText, seList: seList, injectCss: injectCss };
  if (typeof module !== "undefined" && module.exports) module.exports = WLQ; else root.WLQ = WLQ;
})(typeof self !== "undefined" ? self : this);
