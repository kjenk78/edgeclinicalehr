/* New Patient Health History (weight management) questionnaire.
   One definition shared by the EHR workspace, the check-in kiosk, the patient
   portal, the no-login signing page and the server, so the questions, the
   checks and the way answers fill the chart are the same everywhere. */
(function (root) {
  "use strict";
  var YNU = ["Yes", "No", "Unsure"];
  var S = {
    heart: ["High blood pressure", "High cholesterol", "Heart attack / coronary artery disease", "Heart failure / cardiomyopathy", "Irregular heartbeat / arrhythmia", "Heart valve disease / heart murmur", "Stroke / TIA (mini-stroke)", "Blood clots (DVT or PE)", "Pacemaker / defibrillator / heart surgery", "None known / no history", "Unsure"],
    medical: ["Diabetes / prediabetes", "Thyroid disorder (non-cancer)", "Asthma / COPD", "Sleep apnea", "Kidney disease", "Liver disease / hepatitis", "Pancreatitis", "Gallbladder disease", "Gastroparesis (slow stomach emptying)", "Acid reflux / chronic digestive problems", "Seizures / epilepsy", "Cancer (other than thyroid)", "HIV", "Hepatitis", "Sexually transmitted infection (STD)", "Other medical condition", "None known / no history", "Unsure"],
    weightPerception: ["Normal weight", "At risk of excess weight", "Overweight", "Obese", "Severe obesity (morbid obesity)", "Unsure / prefer not to answer"],
    barriers: ["Hunger / cravings", "Portion sizes / eating habits", "Stress / emotional eating", "Physical activity limitations", "Time / motivation / consistency", "Sleep, medicines or health conditions", "Cost / access to healthy options", "Other / prefer to discuss"],
    approaches: ["Nutrition or lifestyle changes", "Exercise / physical activity", "Structured program / coaching", "Weight-loss medications / injections", "Weight-loss surgery", "Other approach", "None tried"],
    thyroid: [["thyCancer", "Have you ever had thyroid cancer?"], ["thyFamily", "Has a blood relative had thyroid cancer?"], ["mtc", "Personal or family history of medullary thyroid cancer (MTC)?"], ["men2", "Personal or family history of multiple endocrine neoplasia type 2 (MEN2)?"], ["famMajor", "Family history of heart disease, diabetes or other major illness?"]],
    mental: ["Depression", "Anxiety / panic disorder", "ADHD", "Bipolar disorder", "PTSD / trauma-related disorder", "OCD", "Psychosis / schizophrenia", "Eating disorder", "Substance use disorder", "Psychiatric hospitalization", "Other mental health condition", "None known / no history", "Unsure"],
    medStatus: ["I take medications or supplements (list below)", "No current medications", "Medication list attached / brought to visit", "Unsure"],
    allergyStatus: ["No known drug allergies", "Known allergy or reaction (list below)", "Unsure"],
    vaccines: ["Influenza (flu)", "COVID-19", "Tetanus (Td / Tdap)", "Hepatitis B", "Pneumococcal (pneumonia)", "Shingles (zoster)", "HPV", "Other vaccine"],
    vaccineRecord: ["Vaccination record attached / available", "None received", "Unsure"],
    surgeries: YNU, tobacco: ["Never", "Former", "Current"], alcohol: ["None", "Occasional", "Regular"],
    drugs: ["No", "Yes", "Prefer to discuss with provider"], pregnancy: ["Yes", "No", "Unsure", "N/A"]
  };
  var MED_ROWS = 10, ALLERGY_ROWS = 6, MAXLEN = 2000;

  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40); }
  function str(v, n) { return String(v == null ? "" : v).trim().slice(0, n || MAXLEN); }

  // ---------- rendering ----------
  function checks(key, opts, sel) { sel = sel || []; return '<div class="hh-grid">' + opts.map(function (o) { return '<label class="hh-opt"><input type="checkbox" name="hh_' + key + '__' + slug(o) + '"' + (sel.indexOf(o) >= 0 ? " checked" : "") + '> <span>' + esc(o) + '</span></label>'; }).join("") + '</div>'; }
  function radios(key, opts, val, req) { return '<div class="hh-radios">' + opts.map(function (o, i) { return '<label class="hh-opt"><input type="radio" name="hh_' + key + '" value="' + esc(o) + '"' + (val === o ? " checked" : "") + (req && i === 0 ? " required" : "") + '> <span>' + esc(o) + '</span></label>'; }).join("") + '</div>'; }
  function text(key, label, val, ph) { return '<label class="hh-field"><span>' + esc(label) + '</span><input type="text" name="hh_' + key + '" value="' + esc(val || "") + '" maxlength="500"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + '></label>'; }
  function area(key, label, val, ph) { return '<label class="hh-field"><span>' + esc(label) + '</span><textarea name="hh_' + key + '" rows="3" maxlength="' + MAXLEN + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + '>' + esc(val || "") + '</textarea></label>'; }
  function q(label, body, req) { return '<div class="hh-q"><div class="hh-qlabel">' + esc(label) + (req ? ' <b class="hh-req">*</b>' : "") + '</div>' + body + '</div>'; }
  function sec(n, title, body, note) { return '<section class="hh-sec"><h3>' + n + '. ' + esc(title) + '</h3>' + (note ? '<p class="hh-note">' + esc(note) + '</p>' : "") + body + '</section>'; }

  function render(prev) {
    var a = (prev && prev.hh) || {}, meds = a.meds || [], alg = a.allergyRows || [], vy = a.vaccineYears || {};
    var medRows = ""; for (var i = 0; i < MED_ROWS; i++) { var m = meds[i] || {}; medRows += '<tr><td><input name="hh_med_name_' + i + '" value="' + esc(m.name) + '" maxlength="120" aria-label="Medication ' + (i + 1) + '"></td><td><input name="hh_med_dose_' + i + '" value="' + esc(m.dose) + '" maxlength="80" aria-label="Dose ' + (i + 1) + '"></td><td><input name="hh_med_freq_' + i + '" value="' + esc(m.frequency) + '" maxlength="80" aria-label="How often ' + (i + 1) + '"></td></tr>'; }
    var algRows = ""; for (var j = 0; j < ALLERGY_ROWS; j++) { var r = alg[j] || {}; algRows += '<tr><td><input name="hh_alg_sub_' + j + '" value="' + esc(r.substance) + '" maxlength="120" aria-label="Allergy ' + (j + 1) + '"></td><td><input name="hh_alg_rx_' + j + '" value="' + esc(r.reaction) + '" maxlength="160" aria-label="Reaction ' + (j + 1) + '"></td></tr>'; }
    return '<div class="hh-form">' +
      '<p class="hh-note">Check all conditions that apply now or in the past. If you are unsure, choose \u201cUnsure\u201d or add details in the notes. This form is not monitored for emergencies.</p>' +
      sec("", "About your visit", area("reason", "Reason for visit", a.reason, "") + q("Do you have an eating disorder (for example bulimia or binge eating)?", radios("eatingDisorder", ["No", "Yes"], a.eatingDisorder, true), true)).replace('<h3>. ', '<h3>') +
      sec(1, "Heart and circulation", checks("heart", S.heart, a.heart) + text("heartOther", "Other heart condition", a.heartOther)) +
      sec(2, "Other medical history", checks("medical", S.medical, a.medical) + text("medicalOther", "Other medical condition (details)", a.medicalOther)) +
      sec(3, "Weight-management history", q("How would you describe your current weight? (your own perception)", radios("weightPerception", S.weightPerception, a.weightPerception)) + q("What makes weight loss difficult for you? (check all that apply)", checks("barriers", S.barriers, a.barriers)) + area("goals", "What are your weight or health goals?", a.goals) + text("goalWeight", "Goal weight (optional)", a.goalWeight) + q("Previous approaches (check all that apply)", checks("approaches", S.approaches, a.approaches)) + area("approachNotes", "What helped or caused side effects?", a.approachNotes), "If applicable.") +
      sec(4, "Thyroid cancer and family history", S.thyroid.map(function (t) { return q(t[1], radios(t[0], YNU, a[t[0]])); }).join("") + text("familyDetails", "If yes: type of cancer or condition, and relative (if known)", a.familyDetails)) +
      sec(5, "Mental health history", checks("mental", S.mental, a.mental) + q("Currently receiving mental health care?", radios("mhCare", YNU, a.mhCare))) +
      sec(6, "Current medications", q("Medications", radios("medStatus", S.medStatus, a.medStatus, true), true) + '<table class="hh-table"><thead><tr><th>Medication or supplement</th><th>Dose / strength</th><th>How often</th></tr></thead><tbody>' + medRows + '</tbody></table>', "Include prescriptions, injections, over-the-counter medicines, supplements and vitamins. List the dose and how often you actually take each.") +
      sec(7, "Drug allergies and adverse reactions", q("Allergies", radios("allergyStatus", S.allergyStatus, a.allergyStatus, true), true) + '<table class="hh-table"><thead><tr><th>Medication / substance</th><th>Reaction (rash, swelling, nausea\u2026)</th></tr></thead><tbody>' + algRows + '</tbody></table>') +
      sec(8, "Vaccination history", checks("vaccines", S.vaccines, a.vaccines) + '<div class="hh-row2">' + text("fluYear", "Flu vaccine \u2013 year (if known)", vy.flu) + text("covidYear", "COVID-19 vaccine \u2013 year (if known)", vy.covid) + '</div>' + text("vaccineNotes", "Dates, other vaccines or prior vaccine reactions (if known)", a.vaccineNotes) + checks("vaccineRecord", S.vaccineRecord, a.vaccineRecord), "Check vaccines you recall receiving. Add the most recent date if known; do not guess.") +
      sec(9, "Additional health information", q("Past surgeries or hospitalizations", radios("surgeries", S.surgeries, a.surgeries)) + area("surgeryDetails", "Surgery / hospitalization details", a.surgeryDetails) + q("Tobacco / nicotine", radios("tobacco", S.tobacco, a.tobacco)) + q("Alcohol", radios("alcohol", S.alcohol, a.alcohol)) + q("Nonprescribed / recreational drug use", radios("drugs", S.drugs, a.drugs)) + q("If applicable: pregnant, breastfeeding or planning pregnancy?", radios("pregnancy", S.pregnancy, a.pregnancy))) +
      sec(10, "Other information (optional)", area("otherInfo", "Add details about your health history, weight-related challenges or other concerns", a.otherInfo)) +
      '</div>';
  }

  var CSS = '.hh-form{display:block}.hh-sec{border:1px solid #dfe7e4;border-radius:12px;padding:14px 16px;margin:0 0 12px;background:#fff}.hh-sec h3{margin:0 0 8px;font-size:16px}.hh-note{color:#5b6f6a;font-size:13px;margin:0 0 10px}.hh-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:4px 14px;margin:4px 0 8px}.hh-radios{display:flex;flex-wrap:wrap;gap:4px 16px}.hh-opt{display:flex;gap:7px;align-items:flex-start;font-size:14px;padding:4px 0;cursor:pointer}.hh-opt input{margin-top:3px;width:auto}.hh-q{margin:8px 0}.hh-qlabel{font-weight:600;font-size:14px;margin-bottom:2px}.hh-req{color:#b42318}.hh-field{display:block;margin:8px 0}.hh-field span{display:block;font-weight:600;font-size:13px;margin-bottom:4px}.hh-field input,.hh-field textarea,.hh-table input{width:100%;box-sizing:border-box;border:1px solid #cfdad6;border-radius:8px;padding:8px 10px;font:inherit;font-size:14px}.hh-row2{display:grid;grid-template-columns:1fr 1fr;gap:12px}.hh-table{width:100%;border-collapse:collapse;margin-top:8px}.hh-table th{text-align:left;font-size:12px;color:#5b6f6a;padding:4px}.hh-table td{padding:3px 4px}@media(max-width:600px){.hh-row2{grid-template-columns:1fr}}.hh-brand{display:flex;align-items:center;gap:10px;padding:0 0 10px;margin:0 0 12px;border-bottom:2px solid #1F5FAE}.hh-brand svg{flex:none}.hh-brand-name b{display:block;font:800 22px/1.1 Montserrat,Arial,sans-serif;color:#12284A;letter-spacing:-.2px}.hh-brand-name b span{color:#C8203A}.hh-brand-name small{display:block;font:700 10px/1.4 Montserrat,Arial,sans-serif;color:#5A6B82;letter-spacing:2px}.hh-brand-contact{margin-left:auto;text-align:right;font-size:12px;color:#5A6B82;line-height:1.45}@media(max-width:600px){.hh-brand-contact{display:none}}';
  // MedWoRx letterhead, shown above the questionnaire for MedWoRx clinics only.
  function brand(clinicName) {
    if (!/medworx/i.test(String(clinicName || ""))) return "";
    return '<div class="hh-brand"><svg viewBox="0 0 52 52" width="44" height="44" aria-hidden="true"><rect width="44" height="44" rx="12" fill="#1F5FAE"/><path d="M17 9h10v8h8v10h-8v8H17v-8H9V17h8z" fill="#fff"/><circle cx="40" cy="40" r="11" fill="#C8203A" stroke="#fff" stroke-width="3"/><path d="M40 34v11M35.5 40.5 40 45l4.5-4.5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg><div class="hh-brand-name"><b>Med<span>WoRx</span></b><small>WEIGHT MANAGEMENT</small></div><div class="hh-brand-contact">4822 Old Hickory Blvd, Hermitage, TN 37076<br>571-490-7600 \u00b7 medworxweightloss.com</div></div>';
  }
  function injectCss(doc) { doc = doc || (typeof document !== "undefined" ? document : null); if (!doc || doc.getElementById("hh-css")) return; var st = doc.createElement("style"); st.id = "hh-css"; st.textContent = CSS; doc.head.appendChild(st); }

  // ---------- collecting & checking ----------
  // `d` is a plain object of form values (checkbox -> any truthy value).
  function pickChecks(d, key, opts) { return opts.filter(function (o) { return !!d["hh_" + key + "__" + slug(o)]; }); }
  function pickRadio(d, key, opts) { var v = str(d["hh_" + key], 200); return opts.indexOf(v) >= 0 ? v : ""; }
  function collect(d) {
    d = d || {};
    var a = {
      reason: str(d.hh_reason), eatingDisorder: pickRadio(d, "eatingDisorder", ["No", "Yes"]),
      heart: pickChecks(d, "heart", S.heart), heartOther: str(d.hh_heartOther, 500),
      medical: pickChecks(d, "medical", S.medical), medicalOther: str(d.hh_medicalOther, 500),
      weightPerception: pickRadio(d, "weightPerception", S.weightPerception), barriers: pickChecks(d, "barriers", S.barriers),
      goals: str(d.hh_goals), goalWeight: str(d.hh_goalWeight, 60), approaches: pickChecks(d, "approaches", S.approaches), approachNotes: str(d.hh_approachNotes),
      familyDetails: str(d.hh_familyDetails, 500), mental: pickChecks(d, "mental", S.mental), mhCare: pickRadio(d, "mhCare", YNU),
      medStatus: pickRadio(d, "medStatus", S.medStatus), meds: [], allergyStatus: pickRadio(d, "allergyStatus", S.allergyStatus), allergyRows: [],
      vaccines: pickChecks(d, "vaccines", S.vaccines), vaccineYears: { flu: str(d.hh_fluYear, 10), covid: str(d.hh_covidYear, 10) }, vaccineNotes: str(d.hh_vaccineNotes, 500), vaccineRecord: pickChecks(d, "vaccineRecord", S.vaccineRecord),
      surgeries: pickRadio(d, "surgeries", S.surgeries), surgeryDetails: str(d.hh_surgeryDetails), tobacco: pickRadio(d, "tobacco", S.tobacco), alcohol: pickRadio(d, "alcohol", S.alcohol), drugs: pickRadio(d, "drugs", S.drugs), pregnancy: pickRadio(d, "pregnancy", S.pregnancy),
      otherInfo: str(d.hh_otherInfo)
    };
    S.thyroid.forEach(function (t) { a[t[0]] = pickRadio(d, t[0], YNU); });
    for (var i = 0; i < MED_ROWS; i++) { var n = str(d["hh_med_name_" + i], 120), ds = str(d["hh_med_dose_" + i], 80), f = str(d["hh_med_freq_" + i], 80); if (!n && (ds || f)) return { error: "Enter the medication name for each medication row you filled in." }; if (n) a.meds.push({ name: n, dose: ds, frequency: f }); }
    for (var j = 0; j < ALLERGY_ROWS; j++) { var s = str(d["hh_alg_sub_" + j], 120), r = str(d["hh_alg_rx_" + j], 160); if (!s && r) return { error: "Enter the medication or substance for each allergy row you filled in." }; if (s) a.allergyRows.push({ substance: s, reaction: r }); }
    if (!a.eatingDisorder) return { error: "Answer the eating disorder question." };
    if (!a.medStatus) return { error: "Choose an answer under Current medications." };
    if (a.medStatus === S.medStatus[0] && !a.meds.length) return { error: "List at least one medication, or choose another answer under Current medications." };
    if (a.medStatus === S.medStatus[1] && a.meds.length) return { error: "You chose \u201cNo current medications\u201d but listed medications. Clear the rows or change the answer." };
    if (!a.allergyStatus) return { error: "Choose an answer under Drug allergies." };
    if (a.allergyStatus === S.allergyStatus[1] && !a.allergyRows.length) return { error: "List the allergy or reaction, or choose another answer under Drug allergies." };
    if (a.allergyStatus === S.allergyStatus[0] && a.allergyRows.length) return { error: "You chose \u201cNo known drug allergies\u201d but listed allergies. Clear the rows or change the answer." };
    return { answers: a };
  }

  // ---------- turning answers into chart entries ----------
  function list(xs) { return (xs || []).join(", "); }
  function join(parts) { return parts.filter(function (x) { return x && String(x).trim(); }).join("\n"); }
  function summary(a) {
    var thy = S.thyroid.filter(function (t) { return a[t[0]]; }).map(function (t) { return t[1].replace(/\?$/, "") + ": " + a[t[0]]; });
    var allergies = a.allergyStatus === S.allergyStatus[0] ? "NKDA (no known drug allergies)" : a.allergyStatus === S.allergyStatus[2] ? "Unsure" + (a.allergyRows.length ? " \u2014 " : "") : "";
    allergies += a.allergyRows.map(function (r) { return r.substance + (r.reaction ? " (" + r.reaction + ")" : ""); }).join("; ");
    var vac = (a.vaccines || []).map(function (v) { return v + (v === "Influenza (flu)" && a.vaccineYears.flu ? " " + a.vaccineYears.flu : v === "COVID-19" && a.vaccineYears.covid ? " " + a.vaccineYears.covid : ""); });
    return {
      reason: a.reason,
      medical: join([a.heart.length ? "Heart / circulation: " + list(a.heart) : "", a.heartOther ? "Other heart condition: " + a.heartOther : "", a.medical.length ? "Medical: " + list(a.medical) : "", a.medicalOther ? "Other medical: " + a.medicalOther : "", a.eatingDisorder ? "Eating disorder: " + a.eatingDisorder : ""]),
      surgical: join([a.surgeries ? "Past surgeries / hospitalizations: " + a.surgeries : "", a.surgeryDetails]),
      psychiatric: join([a.mental.length ? list(a.mental) : "", a.mhCare ? "Currently receiving mental health care: " + a.mhCare : ""]),
      family: join(thy.concat([a.familyDetails ? "Details: " + a.familyDetails : ""])),
      social: join([a.tobacco ? "Tobacco / nicotine: " + a.tobacco : "", a.alcohol ? "Alcohol: " + a.alcohol : "", a.drugs ? "Nonprescribed / recreational drugs: " + a.drugs : "", a.pregnancy ? "Pregnant / breastfeeding / planning pregnancy: " + a.pregnancy : ""]),
      weight: join([a.weightPerception ? "Self-described weight: " + a.weightPerception : "", a.barriers.length ? "Barriers: " + list(a.barriers) : "", a.goals ? "Goals: " + a.goals : "", a.goalWeight ? "Goal weight: " + a.goalWeight : "", a.approaches.length ? "Previous approaches: " + list(a.approaches) : "", a.approachNotes ? "What helped / side effects: " + a.approachNotes : ""]),
      vaccines: join([vac.length ? list(vac) : "", a.vaccineNotes, a.vaccineRecord.length ? list(a.vaccineRecord) : ""]),
      other: a.otherInfo,
      allergies: allergies
    };
  }
  var FIELDS = [["reason", "Reason for visit / current concerns"], ["medical", "Medical conditions / past medical history"], ["surgical", "Surgeries / procedures / hospitalizations"], ["psychiatric", "Mental health history / prior treatment"], ["family", "Family history / thyroid cancer screening"], ["social", "Social history (tobacco, alcohol, substances, pregnancy)"], ["weight", "Weight-management history"], ["vaccines", "Vaccination history (patient recalled)"], ["other", "Other relevant information"]];

  // Build the stored intake item from answers.
  function toIntake(a, meta) {
    var s = summary(a);
    var fields = {}; FIELDS.forEach(function (f) { fields[f[0]] = s[f[0]] || ""; });
    var medStatus = a.medStatus === S.medStatus[0] ? "Medications reported" : a.medStatus === S.medStatus[1] ? "No current medications reported" : a.medStatus === S.medStatus[2] ? "Medication list attached / brought to visit" : "Unknown / unsure";
    var allergyStatus = a.allergyStatus === S.allergyStatus[0] ? "No known allergies reported" : a.allergyStatus === S.allergyStatus[1] ? "Allergies reported" : "Unknown / unsure";
    return { id: meta.id, at: meta.at, form: "New Patient Health History (weight management)", fields: fields, allergyStatus: allergyStatus, allergies: s.allergies, medStatus: medStatus,
      meds: a.meds.map(function (m) { return { name: m.name, strength: m.dose, dose: "", route: "", frequency: m.frequency, indication: "" }; }), hh: a, review: null, source: meta.source || "", completedBy: meta.completedBy || "" };
  }

  // Apply an intake to a patient record: keep the intake, add reported medications,
  // and fill the chart's history and allergy fields. Fields a clinician has written
  // are never overwritten; fields filled from an earlier intake are refreshed.
  function applyToPatient(p, item, makeId) {
    p.intakes = p.intakes || []; p.medications = p.medications || []; p.clinicalHistory = p.clinicalHistory || {};
    p.intakes.push(item);
    var matches = 0, imported = 0;
    item.meds.forEach(function (m) {
      var key = m.name.trim().toLowerCase();
      var existing = p.medications.find(function (x) { return !["Stopped", "Discontinued", "Completed", "Entered in error"].includes(x.status) && String(x.name || "").trim().toLowerCase() === key; });
      if (existing) { matches++; return; }
      p.medications.push(Object.assign({}, m, { id: makeId(), status: "Active", source: "Patient reported", start: "", stop: "", stopReason: "", notes: "Patient-reported health history \u2014 unverified. Reconcile before relying on this entry.", recordedBy: "Patient health history", updatedAt: item.at, history: [], intakeId: item.id }));
      imported++;
    });
    item.imported = imported; item.matched = matches;
    var auto = p.historyAuto = p.historyAuto || {}, filled = [];
    FIELDS.forEach(function (f) {
      var k = f[0], v = item.fields[k];
      if (!v) return;
      var cur = p.clinicalHistory[k];
      if (!cur || auto[k] === cur) { p.clinicalHistory[k] = v; auto[k] = v; filled.push(k); }
    });
    var curA = p.allergies;
    if (item.allergies && (!curA || curA === "Not documented" || p.allergiesSource === "Patient reported")) { p.allergies = item.allergies; p.allergiesSource = "Patient reported"; p.allergiesAt = item.at; filled.push("allergies"); }
    item.chartFilled = filled;
    p.medReviewAt = null; p.medReviewedBy = ""; p.medReviewComment = "New patient-reported health history awaiting clinician reconciliation.";
    return item;
  }

  var HH = { brand: brand, render: render, collect: collect, toIntake: toIntake, applyToPatient: applyToPatient, summary: summary, FIELDS: FIELDS, OPTIONS: S, injectCss: injectCss, CSS: CSS, title: "New Patient Health History" };
  if (typeof module !== "undefined" && module.exports) module.exports = HH; else root.HH = HH;
})(typeof self !== "undefined" ? self : this);
