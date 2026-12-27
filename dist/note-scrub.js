// Pre-sign note scrub: finds documentation in a draft note that contradicts other
// documentation in the same note or the chart, so the clinician can correct it
// before the note locks. Rule-based and deterministic; it never changes the note.
(function (root) {
  "use strict";
  function arr(x) { return Array.isArray(x) ? x : x ? [x] : []; }
  function has(list, o) { return arr(list).indexOf(o) >= 0; }
  function low(s) { return String(s || "").toLowerCase(); }

  // Options that mean "nothing here" and cannot be combined with findings in the same field.
  var EXCLUSIVE = ["None reported", "No significant history reported", "Not assessed", "Negative as assessed", "Denies symptoms assessed", "Substances denied", "No social concerns identified", "No contraception"];
  var BENIGN_WITH = { "No contraception": ["N/A"], "Not assessed": [] };
  // Normal finding vs. the abnormal finding it rules out, within one exam field.
  var EXAM_PAIRS = [
    ["Well appearing", "Ill appearing"], ["No acute distress", "Uncomfortable"],
    ["Regular rate/rhythm", "Irregular rhythm"], ["Regular rate/rhythm", "Tachycardia"], ["Regular rate/rhythm", "Bradycardia"],
    ["No murmur", "Murmur"], ["Pulses intact", "Diminished pulses"],
    ["Normal effort", "Increased effort"], ["Clear bilaterally", "Wheezing"], ["Clear bilaterally", "Crackles"], ["Clear bilaterally", "Rhonchi"], ["Clear bilaterally", "Diminished sounds"],
    ["No wheezes/rales/rhonchi", "Wheezing"], ["No wheezes/rales/rhonchi", "Crackles"], ["No wheezes/rales/rhonchi", "Rhonchi"],
    ["Nontender", "Tenderness"], ["Nondistended", "Distention"], ["No masses", "Mass"], ["Soft", "Guarding"],
    ["No adenopathy", "Adenopathy"], ["No thyromegaly", "Thyromegaly"], ["No nodules", "Nodule"],
    ["Normal ROM in examined joints", "Reduced ROM"], ["No swelling", "Swelling"], ["Normal gait", "Gait abnormality"],
    ["No edema", "Edema"], ["No edema", "Unilateral swelling"],
    ["No rash examined areas", "Rash"], ["Intact examined areas", "Ulcer"],
    ["No erythema", "Erythema"], ["No exudate", "Exudate"], ["Oropharynx clear", "Erythema"], ["TM without erythema", "TM erythema"], ["Normal mucosa", "Congestion"],
    ["Strength intact", "Weakness"], ["Sensation intact", "Sensory deficit"], ["No focal deficits on exam", "Weakness"], ["No focal deficits on exam", "Sensory deficit"], ["No focal deficits on exam", "Coordination impairment"],
    ["Appropriate mood/affect", "Depressed"], ["Appropriate mood/affect", "Agitated"], ["Logical thought", "Abnormal thought content"],
    ["Not indicated", "Performed with consent"]
  ];
  // Hands-on exam findings that cannot be obtained over video.
  var HANDS_ON = { pe: ["Lungs clear", "Regular heart rate and rhythm", "Pupils equal and reactive", "Muscle tone normal"], pCv: ["Normal S1/S2", "No murmur", "Murmur", "Pulses intact", "Diminished pulses"], pResp: ["Clear bilaterally", "No wheezes/rales/rhonchi", "Wheezing", "Crackles", "Rhonchi", "Diminished sounds"], pAbd: ["Soft", "Nontender", "Bowel sounds present", "No masses", "No hepatosplenomegaly", "Tenderness", "Guarding", "Rebound", "Mass"], pEar: ["Canals clear", "TM intact", "TM without erythema", "TM erythema", "Effusion"], pNeck: ["No thyromegaly", "No nodules", "No bruit", "Thyromegaly", "Nodule"] };
  // Diagnosis prefix -> PMH field that should not say "None reported".
  var DX_PMH = [["I10", "cv", "hypertension"], ["E78", "cv", "hyperlipidemia"], ["I25", "cv", "coronary artery disease"], ["I50", "cv", "heart failure"], ["E10", "endo", "type 1 diabetes"], ["E11", "endo", "type 2 diabetes"], ["R73", "endo", "prediabetes"], ["E03", "endo", "hypothyroidism"], ["E66", "endo", "obesity"], ["J45", "resp", "asthma"], ["J44", "resp", "COPD"], ["G47.3", "resp", "sleep apnea"], ["K21", "gi", "GERD"], ["N18", "renal", "CKD"]];
  var FEMALE_ONLY_DX = /^(O\d|Z3[2-9]|N7\d|N8\d|N9[0-8]|C5[1-8])/, MALE_ONLY_DX = /^(N4[0-9]|N5[01]|C6[0-3])/;
  var NEG_CUE = /(no|denies|denied|denying|without|negative for|not|none|resolved|absence of)\b[^.;\n]{0,40}$/;

  // A term mentioned affirmatively in free text (not just "denies X").
  function affirmed(text, term) {
    var t = low(text), k = low(term), i = t.indexOf(k);
    while (i >= 0) { if (!NEG_CUE.test(t.slice(Math.max(0, i - 50), i))) return true; i = t.indexOf(k, i + k.length); }
    return false;
  }
  function gridRows(g) {
    var rows = {}; Object.keys(g || {}).forEach(function (k) { var m = /^(\d+)_(\d+)$/.exec(k) || /^r(\d+)c(\d+)$/.exec(k); if (m) { (rows[m[1]] = rows[m[1]] || [])[+m[2]] = g[k]; } });
    return Object.keys(rows).map(function (r) { return rows[r]; });
  }
  function bmiBand(code) {
    var c = String(code || "").toUpperCase().replace(/\s/g, "");
    if (c === "Z68.1") return [0, 19.99]; var m = /^Z68\.(2\d|3\d)$/.exec(c); if (m) return [+m[1], +m[1] + 0.99];
    return { "Z68.41": [40, 44.99], "Z68.42": [45, 49.99], "Z68.43": [50, 59.99], "Z68.44": [60, 69.99], "Z68.45": [70, 999] }[c] || null;
  }

  function scrub(input) {
    var f = [], add = function (msg, where) { if (!f.some(function (x) { return x.msg === msg; })) f.push({ msg: msg, where: where || "" }); };
    input = input || {};
    var v = input.v || {}, tpl = input.sections || [], n = input.note || {}, pt = input.patient || {};
    var labels = {};
    tpl.forEach(function (sec) { (sec.items || []).forEach(function (it) { if (it[0] === "c" || it[0] === "r") labels[it[1]] = { label: it[2], sec: sec.h }; }); });
    var lab = function (k) { return labels[k] ? labels[k].label : k; }, sec = function (k) { return labels[k] ? labels[k].sec : ""; };

    // 1. A "nothing here" option checked together with findings in the same field.
    Object.keys(labels).forEach(function (k) {
      var sel = arr(v[k]); if (sel.length < 2) return;
      EXCLUSIVE.forEach(function (ex) {
        if (!has(sel, ex)) return;
        var others = sel.filter(function (o) { return o !== ex && (BENIGN_WITH[ex] || []).indexOf(o) < 0; });
        if (others.length) add(lab(k) + ": \u201c" + ex + "\u201d is selected together with " + others.map(function (o) { return "\u201c" + o + "\u201d"; }).join(", ") + ".", sec(k));
      });
      EXAM_PAIRS.forEach(function (p) { if (has(sel, p[0]) && has(sel, p[1])) add(lab(k) + ": \u201c" + p[0] + "\u201d and \u201c" + p[1] + "\u201d are both selected.", sec(k)); });
    });

    // 2. Allergies.
    var algRows = gridRows(v.algRows).filter(function (r) { return String(r[0] || "").trim(); });
    if (has(v.algT, "NKDA reported") && (has(v.algT, "Medication") || algRows.some(function (r) { return /(cillin|sulfa|mycin|cef|codeine|morphine|nsaid|ibuprofen|aspirin|statin|drug|medication)/i.test(r[0] + " " + r[1]); })))
      add("Allergies: NKDA is selected, but a medication allergy is also documented.", sec("algT"));
    var chartAlg = low(pt.allergies);
    if (has(v.algT, "NKDA reported") && chartAlg && !/^(nkda|no known|none|not documented|unknown)/.test(chartAlg) && !/nkda|no known drug/.test(chartAlg))
      add("Allergies: the note says NKDA, but the chart lists allergies (" + String(pt.allergies).slice(0, 80) + ").", sec("algT"));

    // 3. Social history.
    var tob = arr(v.tob);
    if (has(tob, "Never tobacco") && tob.some(function (o) { return ["Former", "Current", "Cigarettes", "Vaping", "Smokeless"].indexOf(o) >= 0; })) add("Tobacco: \u201cNever tobacco\u201d conflicts with other tobacco use selected.", sec("tob"));
    if (has(tob, "Former") && has(tob, "Current")) add("Tobacco: both \u201cFormer\u201d and \u201cCurrent\u201d are selected.", sec("tob"));
    if (has(tob, "Never tobacco") && /\d/.test(String(v.packs || "")) && !/^\s*0\b/.test(String(v.packs))) add("Tobacco: \u201cNever tobacco\u201d is selected, but pack-years/quit details are entered.", sec("tob"));
    if (v.alc === "Alcohol denied" && /[1-9]/.test(String(v.drinks || ""))) add("Alcohol: \u201cAlcohol denied\u201d is selected, but drinks per week are entered (" + String(v.drinks).trim() + ").", sec("alc"));
    if (has(v.subs, "Substances denied") && String(v.subsD || "").trim()) add("Substances: \u201cSubstances denied\u201d is selected, but substance details are entered.", sec("subs"));
    var dxCodes = arr(n.dx).map(function (d) { return String(Array.isArray(d) ? d[0] : d && d.code || "").toUpperCase(); });
    if (has(tob, "Never tobacco") && dxCodes.some(function (c) { return /^(F17|Z72\.0|Z87\.891)/.test(c); })) add("Tobacco: \u201cNever tobacco\u201d conflicts with a nicotine/tobacco diagnosis code.", "Assessment");

    // 4. Sex and reproductive documentation.
    var sex = low(pt.sex), preg = arr(v.preg);
    if (sex === "male") {
      if (preg.some(function (o) { return ["Pregnant", "Possible pregnancy", "Planning pregnancy", "Breastfeeding"].indexOf(o) >= 0; })) add("Pregnancy status \u201c" + preg.join(", ") + "\u201d is documented for a patient whose sex at birth is male.", sec("preg"));
      if (arr(v.menses).length || String(v.lmp || "").trim()) add("Menstrual history/LMP is documented for a patient whose sex at birth is male.", sec("menses"));
      if (arr(v.surg).some(function (o) { return o === "Hysterectomy" || o === "Cesarean section"; })) add("Surgical history lists a hysterectomy/cesarean for a patient whose sex at birth is male.", sec("surg"));
      dxCodes.forEach(function (c) { if (FEMALE_ONLY_DX.test(c)) add("Diagnosis " + c + " is a female-specific code, but the patient\u2019s sex at birth is male.", "Assessment"); });
    }
    if (sex === "female") {
      if (has(v.renal, "BPH")) add("Past medical history lists BPH for a patient whose sex at birth is female.", sec("renal"));
      dxCodes.forEach(function (c) { if (MALE_ONLY_DX.test(c)) add("Diagnosis " + c + " is a male-specific code, but the patient\u2019s sex at birth is female.", "Assessment"); });
    }
    if (has(preg, "Pregnancy denied") && preg.some(function (o) { return o === "Pregnant" || o === "Possible pregnancy"; })) add("Pregnancy status: \u201cPregnancy denied\u201d and \u201cPregnant/Possible pregnancy\u201d are both selected.", sec("preg"));
    var planText = low([input.planText, gridRows(v.rxT).map(function (r) { return r.join(" "); }).join(" "), v.rxD].join(" "));
    if (preg.some(function (o) { return ["Pregnant", "Possible pregnancy", "Breastfeeding"].indexOf(o) >= 0; }) && /(phentermine|semaglutide|tirzepatide|liraglutide|qsymia|topiramate|contrave|wegovy|ozempic|zepbound|mounjaro)/.test(planText))
      add("Pregnancy status is \u201c" + preg.filter(function (o) { return ["Pregnant", "Possible pregnancy", "Breastfeeding"].indexOf(o) >= 0; }).join(", ") + "\u201d, but the plan includes a weight-loss medication.", sec("preg"));
    if (has(v.action, "No medication indicated") && gridRows(v.rxT).some(function (r) { return /initiate|increase|start|refill|continue/i.test(r[1] || "") && String(r[0] || "").trim(); }))
      add("Medication action says \u201cNo medication indicated\u201d, but the medication plan lists medications to start or continue.", sec("action"));

    // 5. Diagnoses vs. past medical history marked "None reported".
    DX_PMH.forEach(function (m) {
      if (has(v[m[1]], "None reported") && dxCodes.some(function (c) { return c.indexOf(m[0]) === 0; })) add(lab(m[1]) + " history is \u201cNone reported\u201d, but " + m[2] + " (" + m[0] + ") is in the diagnoses.", sec(m[1]));
    });

    // 6. Review of systems: denied symptoms that the chief concern or HPI says are present.
    var hpi = [n.chief, n.history, n.s, v.assoc, v.quality, v.location, v.rosD, v.wmRos && v.wmRos.additional].join(" \n ");
    var wm = v.wmRos || {};
    Object.keys(wm).forEach(function (key) {
      if (wm[key] !== "denied") return;
      var sym = key.replace(/^[a-z]+_/, "").replace(/_/g, " ");
      if (sym.length > 3 && affirmed(hpi, sym)) add("Review of systems: \u201c" + sym + "\u201d is marked denied, but the chief concern/HPI documents it.", "Review of systems");
    });
    Object.keys(wm).forEach(function (key) { if (wm[key] === "endorsed" && sex === "male" && /menstrual_irregularities/.test(key)) add("Review of systems: menstrual irregularities are endorsed for a patient whose sex at birth is male.", "Review of systems"); });

    // 7. Skin exam vs. wound/lesion map.
    var wounds = arr(n.wounds).filter(function (w) { return w && !w.removed; });
    var skin = arr(v.pSkin);
    if (wounds.length && skin.length && skin.every(function (o) { return ["Warm/dry", "Intact examined areas", "No rash examined areas"].indexOf(o) >= 0; }) && (has(skin, "Intact examined areas") || has(skin, "No rash examined areas")))
      add("Skin exam says intact/no rash, but " + wounds.length + " wound/lesion" + (wounds.length === 1 ? " is" : "s are") + " documented on the wound map.", sec("pSkin") || "Physical examination");
    if (has(skin, "Not assessed") && wounds.length) add("Skin exam is \u201cNot assessed\u201d, but wounds are documented on the wound map.", sec("pSkin") || "Physical examination");

    // 8. Pain and severity.
    var pain = parseFloat(v.pain), sev = parseFloat(v.sev);
    if (!isNaN(pain) && !isNaN(sev) && pain === 0 && sev >= 3) add("Pain score is 0/10, but the HPI severity is " + sev + "/10.", "Vital signs");

    // 9. Telehealth: hands-on exam findings, and visit modality.
    var mode = v.modality || "", appt = low(input.appointmentMode);
    if (mode === "Telehealth" || /tele|video/.test(appt)) {
      var hands = []; Object.keys(HANDS_ON).forEach(function (k) { arr(v[k]).forEach(function (o) { if (HANDS_ON[k].indexOf(o) >= 0) hands.push(o); }); });
      if (hands.length && !has(v.pLim, "Telehealth limitation")) add("Telehealth visit, but the exam documents findings that need a hands-on exam (" + hands.slice(0, 4).join(", ") + (hands.length > 4 ? "\u2026" : "") + ").", "Physical examination");
    }
    if (mode === "In-person" && /tele|video/.test(appt)) add("Modality is \u201cIn-person\u201d, but the appointment is a telehealth visit.", sec("modality"));
    if (mode === "Telehealth" && appt && !/tele|video/.test(appt)) add("Modality is \u201cTelehealth\u201d, but the appointment is an in-person visit.", sec("modality"));

    // 10. BMI codes and obesity vs. recorded BMI.
    var bmi = parseFloat(input.bmi);
    if (!isNaN(bmi) && bmi > 0) {
      dxCodes.forEach(function (c) { var b = bmiBand(c); if (b && (bmi < b[0] - 0.05 || bmi > b[1] + 0.05)) add("BMI code " + c + " doesn\u2019t match the recorded BMI of " + bmi.toFixed(1) + ".", "Assessment"); });
      if (dxCodes.some(function (c) { return /^E66/.test(c); }) && bmi < 25) add("Obesity (E66) is coded, but the recorded BMI is " + bmi.toFixed(1) + ".", "Assessment");
    }

    // 11. New vs. established patient CPT.
    var cpt = String(n.cpt || "");
    if (/^9920[2-5]$/.test(cpt) && input.priorVisits > 0) add("CPT " + cpt + " is a new-patient code, but this patient has " + input.priorVisits + " prior signed visit" + (input.priorVisits === 1 ? "" : "s") + " in this practice.", "Coding");
    if (/^9921[2-5]$/.test(cpt) && input.priorVisits === 0 && /new patient|establish/i.test(arr(v.visit).join(" ") + " " + (n.type || ""))) add("CPT " + cpt + " is an established-patient code, but the visit is documented as a new patient evaluation.", "Coding");

    // 12. Medication review "None reported" while the chart lists medications.
    if (has(v.medRev, "None reported") && input.chartMeds > 0) add("Medication review says \u201cNone reported\u201d, but the chart lists " + input.chartMeds + " active medication" + (input.chartMeds === 1 ? "" : "s") + ".", sec("medRev"));

    return f;
  }
  var NoteScrub = { scrub: scrub, affirmed: affirmed };
  if (typeof module !== "undefined" && module.exports) module.exports = NoteScrub; else root.NoteScrub = NoteScrub;
})(typeof self !== "undefined" ? self : this);
