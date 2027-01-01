/* New Patient Primary Care Intake Questionnaire.
   Same shape as health-history.js and psych-intake.js (render / collect / toIntake / applyToPatient),
   shared by the EHR workspace, the check-in kiosk, the patient portal, the no-login signing page
   and the server. Answers fill the chart history fields; the full answers are kept on the intake (item.pc). */
(function (root) {
  "use strict";
  var S = {
    reasons: ["Establish care", "Routine checkup", "New symptoms", "Chronic condition", "Medication refill", "Other"],
    medical: ["High blood pressure", "High cholesterol", "Heart disease", "Heart attack", "Heart failure", "Irregular heartbeat", "Stroke/TIA", "Blood clots", "Type 1 diabetes", "Type 2 diabetes", "Prediabetes", "Thyroid disease", "Obesity", "PCOS", "Asthma", "COPD", "Sleep apnea", "Acid reflux", "Liver disease", "Kidney disease", "Kidney stones", "Migraine", "Seizures", "Arthritis", "Osteoporosis", "Chronic pain", "Anemia", "Cancer", "Autoimmune disease", "Depression", "Anxiety", "Bipolar disorder", "ADHD", "PTSD", "Substance use disorder", "HIV", "Hepatitis", "Sexually transmitted infection (STD)", "None known"],
    medFlags: ["No current medications", "Difficulty taking medications", "Medication side effects"],
    allergyFlags: ["No known allergies", "Medication allergy", "Food allergy", "Latex/other allergy"],
    family: ["Diabetes", "High blood pressure", "High cholesterol", "Early heart disease", "Stroke", "Sudden cardiac death", "Breast cancer", "Colon cancer", "Prostate cancer", "Ovarian cancer", "Other cancer", "Thyroid disease", "Kidney disease", "Mental illness", "Dementia", "Unknown", "None known"],
    tobacco: ["Never smoked", "Former smoker", "Current smoker", "Vaping", "Other nicotine"],
    alcohol: ["No alcohol", "Occasional", "Regular"],
    drugs: ["No recreational drug use", "Past use", "Current use", "Prefer to discuss privately"],
    activity: ["Sedentary", "Light activity", "Moderate activity", "Vigorous activity"],
    relationship: ["Single", "Partnered/married", "Separated/divorced", "Widowed"],
    employment: ["Employed", "Student", "Retired", "Unemployed", "Disabled"],
    sdoh: ["Food", "Housing", "Transportation", "Finances", "Medication costs", "Safety at home", "Social support", "None", "Prefer to discuss privately"],
    sexual: ["Sexually active", "Not sexually active", "Prefer to discuss privately"],
    pregnancy: ["Pregnant", "Possibly pregnant", "Not pregnant", "Breastfeeding", "Planning pregnancy", "Not applicable"],
    sti: ["History of sexually transmitted infection", "No known history", "Unsure"],
    symptoms: [
      ["general", "General", ["Fever", "Fatigue", "Night sweats", "Unintended weight change"]],
      ["eent", "Eyes / ears / throat", ["Vision changes", "Hearing changes", "Congestion", "Sore throat"]],
      ["cardio", "Heart / lungs", ["Chest pain", "Palpitations", "Leg swelling", "Shortness of breath", "Cough", "Wheezing"]],
      ["gi", "Digestive", ["Abdominal pain", "Heartburn", "Nausea/vomiting", "Diarrhea", "Constipation", "Blood in stool"]],
      ["gu", "Urinary", ["Painful urination", "Frequent urination", "Blood in urine", "Incontinence"]],
      ["msk", "Muscles / skin", ["Joint pain", "Back pain", "Muscle pain", "Rash", "Changing skin lesion"]],
      ["neuro", "Neurologic", ["Headache", "Dizziness", "Fainting", "Weakness", "Numbness", "Memory concerns"]],
      ["other", "Other", ["Excessive thirst", "Heat/cold intolerance", "Easy bruising", "Depression", "Anxiety", "Sleep problems", "Thoughts of self-harm"]]
    ],
    preventive: ["Mammogram", "Pap / HPV test", "Colonoscopy / stool test", "Lung cancer screening", "Prostate screening", "Bone density test", "Dental examination", "Eye examination"],
    preventiveLabs: ["Lipid / cholesterol panel", "HbA1c / blood sugar test", "HIV screening", "Hepatitis B screening", "Hepatitis C screening"],
    preventiveLegacy: ["Cholesterol / diabetes testing", "HIV / hepatitis testing"],
    preventiveCols: ["", "Completed", "Never", "Unsure", "N/A"],
    vaccines: ["Influenza", "COVID-19", "Tetanus/Tdap", "Pneumococcal", "Shingles", "Hepatitis A", "Hepatitis B", "HPV", "RSV", "MMR", "Varicella", "Unsure"]
  };
  var MED_ROWS = 8, SURG_ROWS = 4, ALLERGY_ROWS = 4, MAXLEN = 2000;
  var CRISIS = "This form is not monitored continuously. For immediate danger, severe chest pain, difficulty breathing or other emergencies, call 911. For suicide crisis support, call or text 988.";
  var TITLE = "New Patient Primary Care Intake";

  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40); }
  function str(v, n) { return String(v == null ? "" : v).trim().slice(0, n || MAXLEN); }

  // ---------- rendering ----------
  function checks(key, opts, sel) { sel = sel || []; return '<div class="hh-grid">' + opts.map(function (o) { return '<label class="hh-opt"><input type="checkbox" name="pc_' + key + '__' + slug(o) + '"' + (sel.indexOf(o) >= 0 ? " checked" : "") + '> <span>' + esc(o) + '</span></label>'; }).join("") + '</div>'; }
  function radios(key, opts, val) { return '<div class="hh-radios">' + opts.map(function (o) { return '<label class="hh-opt"><input type="radio" name="pc_' + key + '" value="' + esc(o) + '"' + (val === o ? " checked" : "") + '> <span>' + esc(o) + '</span></label>'; }).join("") + '</div>'; }
  function text(key, label, val, ph) { return '<label class="hh-field"><span>' + esc(label) + '</span><input type="text" name="pc_' + key + '" value="' + esc(val || "") + '" maxlength="500"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + '></label>'; }
  function area(key, label, val) { return '<label class="hh-field"><span>' + esc(label) + '</span><textarea name="pc_' + key + '" rows="3" maxlength="' + MAXLEN + '">' + esc(val || "") + '</textarea></label>'; }
  function q(label, body, req) { return '<div class="hh-q"><div class="hh-qlabel">' + esc(label) + (req ? ' <b class="hh-req">*</b>' : "") + '</div>' + body + '</div>'; }
  function sec(n, title, body, note) { return '<section class="hh-sec"><h3>' + n + '. ' + esc(title) + '</h3>' + (note ? '<p class="hh-note">' + esc(note) + '</p>' : "") + body + '</section>'; }
  function row2(a, b) { return '<div class="hh-row2">' + a + b + '</div>'; }
  function table(head, rows) { return '<div class="pi-gridwrap"><table class="hh-table"><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join("") + '</tr></thead><tbody>' + rows + '</tbody></table></div>'; }
  function cell(name, val, label, n) { return '<td><input name="pc_' + name + '" value="' + esc(val) + '" maxlength="' + (n || 120) + '" aria-label="' + esc(label) + '"></td>'; }

  function render(prev) {
    var a = (prev && prev.pc) || {}, sx = a.symptoms || {}, pv = a.preventive || {}, i, r;
    var meds = "", surg = "", alg = "", prevRows = "", labRows = "";
    for (i = 0; i < MED_ROWS; i++) { r = (a.meds || [])[i] || {}; meds += '<tr>' + cell("med_name_" + i, r.name, "Medication " + (i + 1)) + cell("med_dose_" + i, r.dose, "Dose " + (i + 1), 80) + cell("med_freq_" + i, r.frequency, "How often " + (i + 1), 80) + cell("med_reason_" + i, r.reason, "Reason " + (i + 1)) + '</tr>'; }
    for (i = 0; i < SURG_ROWS; i++) { r = (a.surgeries || [])[i] || {}; surg += '<tr>' + cell("surg_what_" + i, r.what, "Surgery or hospital stay " + (i + 1), 160) + cell("surg_date_" + i, r.date, "Approximate date " + (i + 1), 40) + cell("surg_reason_" + i, r.reason, "Reason " + (i + 1), 160) + '</tr>'; }
    for (i = 0; i < ALLERGY_ROWS; i++) { r = (a.allergyRows || [])[i] || {}; alg += '<tr>' + cell("alg_sub_" + i, r.substance, "Allergy " + (i + 1)) + cell("alg_rx_" + i, r.reaction, "Reaction " + (i + 1), 160) + '</tr>'; }
    function statusRow(p) {
      var v=pv[p]||{},key=slug(p),status=v.status||"";
      return '<tr><td>'+esc(p)+'</td><td><select name="pc_prevx__'+key+'" aria-label="'+esc(p)+' history">'+S.preventiveCols.map(function(o){return '<option value="'+esc(o)+'"'+(status===o?" selected":"")+'>'+esc(o==="Unsure"?"Not sure":o==="N/A"?"Not applicable":o||"Choose")+'</option>';}).join("")+'</select></td>'+cell("prevdate__"+key,v.date||"",p+" approximate date",40)+cell("prev__"+key,v.last||"",p+" result or type",80)+'</tr>';
    }
    prevRows=S.preventive.map(statusRow).join("");labRows=S.preventiveLabs.map(statusRow).join("");
    var legacy=S.preventiveLegacy.map(function(k){var v=pv[k];return v&&(v.last||v.status)?'<p class="hh-note">'+esc(k)+': '+esc([v.status,v.last].filter(Boolean).join(" · "))+' (previous combined response; clarify individual tests below if known).</p>':"";}).join("");
    var vx=a.vaccineEntries||{}, vaccineRows=S.vaccines.map(function(v){
      var k=slug(v),checked=(a.vaccines||[]).indexOf(v)>=0,r=vx[v]||{};
      return '<div class="pc-vaccine-item"><label class="hh-opt"><input type="checkbox" name="pc_vaccines__'+k+'"'+(checked?" checked":"")+'> <span>'+esc(v)+'</span></label>'+(v==="Unsure"?"":'<div class="pc-vaccine-details">'+row2(text("vxdate__"+k,"Last dose (month / year)",r.date),text("vxdetail__"+k,"Doses / product (if known)",r.details))+'</div>')+'</div>';
    }).join("");

    return '<div class="hh-form pc-form">' +
      '<p class="hh-note">Please complete before your first visit. Mark all that apply. If unsure, write \u201cunknown.\u201d You may discuss sensitive questions privately.</p>' +
      sec(1, "Patient information", '<p class="hh-note" style="margin:0 0 8px">Your legal name, date of birth, address, phone, email and insurance come from your patient record. Tell the front desk if anything has changed.</p>' +
        row2(text("prefName", "Preferred name", a.prefName), text("pronouns", "Pronouns (optional)", a.pronouns)) + text("emergency", "Emergency contact / relationship / phone", a.emergency) + row2(text("pharmacy", "Preferred pharmacy and location", a.pharmacy), text("prevPcp", "Previous primary care provider", a.prevPcp)) + text("language", "Preferred language / interpreter needs", a.language)) +
      sec(2, "Reason for visit", checks("reasons", S.reasons, a.reasons) + area("concerns", "Main concerns *", a.concerns) + text("began", "When did symptoms begin?", a.began) + text("betterWorse", "What makes symptoms better or worse?", a.betterWorse) + area("goals", "Goals for your care", a.goals)) +
      sec(3, "Medical history", checks("medical", S.medical, a.medical) + area("medicalOther", "Other conditions / details", a.medicalOther), "Have you ever been diagnosed with any of the following?") +
      sec(4, "Surgery and hospital stays", table(["Surgery / hospital stay", "Approximate date", "Reason"], surg)) +
      sec(5, "Medications and allergies", '<p class="hh-note">List all prescriptions, over-the-counter medicines, vitamins and supplements. Bring bottles or a medication list if available.</p>' + table(["Medication", "Dose", "How often", "Reason"], meds) + checks("medFlags", S.medFlags, a.medFlags) + area("medDetails", "Details", a.medDetails) +
        q("Allergies", checks("allergyFlags", S.allergyFlags, a.allergyFlags), true) + table(["Allergy", "Reaction"], alg)) +
      sec(6, "Family health history", checks("family", S.family, a.family) + area("familyDetails", "Relative / condition / age at diagnosis", a.familyDetails), "Check conditions in biological relatives and identify the relative and age at diagnosis if known.") +
      sec(7, "Lifestyle and social history", q("Tobacco and nicotine", checks("tobacco", S.tobacco, a.tobacco)) + '<div class="hh-row3">' + text("packsDay", "Packs per day", a.packsDay) + text("yearsSmoked", "Years smoked", a.yearsSmoked) + text("quitDate", "Quit date", a.quitDate) + '</div>' +
        q("Alcohol", radios("alcohol", S.alcohol, a.alcohol)) + row2(text("drinksWeek", "Drinks per week", a.drinksWeek), text("binge", "How often 4 or more drinks on one occasion?", a.binge)) +
        q("Recreational drugs", radios("drugs", S.drugs, a.drugs)) + text("drugDetails", "Substances / frequency", a.drugDetails) +
        q("Physical activity", radios("activity", S.activity, a.activity)) + row2(text("exerciseDays", "Exercise days per week", a.exerciseDays), text("sleepHours", "Sleep hours per night", a.sleepHours)) + text("diet", "Dietary habits / restrictions", a.diet)) +
      sec(8, "Personal and reproductive health", q("Relationship status", radios("relationship", S.relationship, a.relationship)) + q("Employment", radios("employment", S.employment, a.employment)) + text("occupation", "Occupation / living arrangement", a.occupation) +
        q("Do you have concerns about any of the following?", checks("sdoh", S.sdoh, a.sdoh)) + '<p class="hh-note">If applicable:</p>' + q("Sexual activity", radios("sexual", S.sexual, a.sexual)) + q("Pregnancy", checks("pregnancy", S.pregnancy, a.pregnancy)) +
        row2(text("lmp", "Last menstrual period", a.lmp), text("contraception", "Contraception", a.contraception)) + row2(text("pregnancies", "Prior pregnancies / births", a.pregnancies), text("menstrual", "Menstrual concerns", a.menstrual)) +
        q("Sexually transmitted infections", radios("sti", S.sti, a.sti)) + text("reproOther", "Other sexual or reproductive health concerns", a.reproOther)) +
      sec(9, "Current symptoms", S.symptoms.map(function (g) { return '<h4 class="pi-h4">' + esc(g[1]) + '</h4>' + checks("sx_" + g[0], g[2], sx[g[0]]); }).join("") + checks("noSymptoms", ["No current symptoms"], a.noSymptoms ? ["No current symptoms"] : []) + area("symptomDetails", "Additional symptoms / details", a.symptomDetails) + '<div class="pi-crisis" role="note"><strong>Important:</strong> ' + esc(CRISIS) + '</div>', "Check symptoms you are currently experiencing.") +
      sec(10, "Preventive care and immunizations", '<p class="hh-note">Tell us which screenings and vaccinations you have received. Approximate month or year is fine. Answer only what you know. Your care team will verify the information and determine what is appropriate for you.</p><h4 class="pi-h4">Previous screenings</h4>' + table(["Screening", "History", "Approximate date", "Result / type (if known)"], prevRows) + '<h4 class="pi-h4">Previous laboratory screening</h4>' + legacy + table(["Test", "History", "Approximate date", "Result (if known)"], labRows) + q("Vaccines received (check if known)", '<div class="pc-vaccine-grid">'+vaccineRows+'</div>') + text("vaccineDetails", "Prior vaccine reactions or additional vaccination details", a.vaccineDetails)) +
      sec(11, "Additional information", text("specialists", "Specialists currently involved in your care", a.specialists) + text("equipment", "Medical equipment / assistance needs", a.equipment) + area("otherInfo", "Anything else you want your provider to know", a.otherInfo)) +
      sec(12, "Patient acknowledgment", '<p class="hh-note">I certify that the information provided is accurate to the best of my knowledge. I understand that it will be used to assist my healthcare provider in evaluating my health and planning care. This questionnaire is not a diagnosis or a substitute for a clinical evaluation, and does not replace separate treatment consent.</p>' + row2(text("signerName", "Printed name of patient or legal guardian *", a.signerName), text("signerRelationship", "Relationship to patient (if not the patient)", a.signerRelationship))) +
      '</div>';
  }
  var CSS = '.pi-crisis{border:1px solid #f3b8b2;background:#fdf1ef;color:#7a1f14;border-radius:10px;padding:10px 12px;font-size:13px;line-height:1.5;margin:10px 0 0}.pi-h4{margin:12px 0 6px;font-size:14px}.pi-gridwrap{overflow-x:auto}.pc-form select{width:100%;min-height:34px}.pc-vaccine-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:6px 12px}.pc-vaccine-item:has(input[type=checkbox]:checked){grid-column:1/-1}.pc-vaccine-details{display:none;padding-left:20px}.pc-vaccine-item:has(input[type=checkbox]:checked) .pc-vaccine-details{display:block}.hh-row3{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}@media(max-width:560px){.hh-row3{grid-template-columns:1fr}}';
  function injectCss(doc) {
    doc = doc || (typeof document !== "undefined" ? document : null); if (!doc) return;
    if (root.HH && root.HH.injectCss) root.HH.injectCss(doc);
    if (doc.getElementById("pc-css")) return; var st = doc.createElement("style"); st.id = "pc-css"; st.textContent = CSS; doc.head.appendChild(st);
  }

  // ---------- collecting & checking ----------
  function pickChecks(d, key, opts) { return opts.filter(function (o) { return !!d["pc_" + key + "__" + slug(o)]; }); }
  function pickRadio(d, key, opts) { var v = str(d["pc_" + key], 200); return opts.indexOf(v) >= 0 ? v : ""; }
  function collect(d) {
    d = d || {};
    var sx = {}; S.symptoms.forEach(function (g) { sx[g[0]] = pickChecks(d, "sx_" + g[0], g[2]); });
    var T = function (k, n) { return str(d["pc_" + k], n); };
    var a = {
      prefName: T("prefName", 120), pronouns: T("pronouns", 60), emergency: T("emergency", 300), pharmacy: T("pharmacy", 200), prevPcp: T("prevPcp", 200), language: T("language", 120),
      reasons: pickChecks(d, "reasons", S.reasons), concerns: T("concerns"), began: T("began", 200), betterWorse: T("betterWorse", 500), goals: T("goals"),
      medical: pickChecks(d, "medical", S.medical), medicalOther: T("medicalOther"), surgeries: [], meds: [], medFlags: pickChecks(d, "medFlags", S.medFlags), medDetails: T("medDetails"),
      allergyFlags: pickChecks(d, "allergyFlags", S.allergyFlags), allergyRows: [],
      family: pickChecks(d, "family", S.family), familyDetails: T("familyDetails"),
      tobacco: pickChecks(d, "tobacco", S.tobacco), packsDay: T("packsDay", 20), yearsSmoked: T("yearsSmoked", 20), quitDate: T("quitDate", 40),
      alcohol: pickRadio(d, "alcohol", S.alcohol), drinksWeek: T("drinksWeek", 20), binge: T("binge", 80), drugs: pickRadio(d, "drugs", S.drugs), drugDetails: T("drugDetails", 500),
      activity: pickRadio(d, "activity", S.activity), exerciseDays: T("exerciseDays", 20), sleepHours: T("sleepHours", 20), diet: T("diet", 500),
      relationship: pickRadio(d, "relationship", S.relationship), employment: pickRadio(d, "employment", S.employment), occupation: T("occupation", 300), sdoh: pickChecks(d, "sdoh", S.sdoh),
      sexual: pickRadio(d, "sexual", S.sexual), pregnancy: pickChecks(d, "pregnancy", S.pregnancy), lmp: T("lmp", 40), contraception: T("contraception", 120), pregnancies: T("pregnancies", 80), menstrual: T("menstrual", 200), sti: pickRadio(d, "sti", S.sti), reproOther: T("reproOther", 500),
      symptoms: sx, noSymptoms: !!d["pc_noSymptoms__no_current_symptoms"], symptomDetails: T("symptomDetails"),
      preventive: {}, vaccines: pickChecks(d, "vaccines", S.vaccines), vaccineEntries:{}, vaccineDetails: T("vaccineDetails", 500),
      specialists: T("specialists", 500), equipment: T("equipment", 300), otherInfo: T("otherInfo"), signerName: T("signerName", 160), signerRelationship: T("signerRelationship", 120)
    };
    var i;
    for (i = 0; i < MED_ROWS; i++) { var n = T("med_name_" + i, 120), ds = T("med_dose_" + i, 80), f = T("med_freq_" + i, 80), rs = T("med_reason_" + i, 120); if (!n && (ds || f || rs)) return { error: "Enter the medication name for each medication row you filled in." }; if (n) a.meds.push({ name: n, dose: ds, frequency: f, reason: rs }); }
    for (i = 0; i < SURG_ROWS; i++) { var w = T("surg_what_" + i, 160), dt = T("surg_date_" + i, 40), rr = T("surg_reason_" + i, 160); if (!w && (dt || rr)) return { error: "Describe the surgery or hospital stay for each row you filled in." }; if (w) a.surgeries.push({ what: w, date: dt, reason: rr }); }
    for (i = 0; i < ALLERGY_ROWS; i++) { var s = T("alg_sub_" + i, 120), x = T("alg_rx_" + i, 160); if (!s && x) return { error: "Enter the allergy for each allergy row you filled in." }; if (s) a.allergyRows.push({ substance: s, reaction: x }); }
    S.preventive.concat(S.preventiveLabs,S.preventiveLegacy).forEach(function(p){var k=slug(p),last=T("prev__"+k,80),dt=T("prevdate__"+k,40),st=str(d["pc_prevx__"+k],15);if(S.preventiveCols.indexOf(st)<0)st="";if(last||dt||st)a.preventive[p]={last:last,status:st,...(dt?{date:dt}:{})};});
    a.vaccines.filter(function(v){return v!=="Unsure";}).forEach(function(v){var k=slug(v),dt=T("vxdate__"+k,40),details=T("vxdetail__"+k,100);if(dt||details)a.vaccineEntries[v]={date:dt,details:details};});
    if (!a.concerns && !a.reasons.length) return { error: "Tell us the reason for your visit (section 2)." };
    var noMeds = a.medFlags.indexOf("No current medications") >= 0;
    if (!noMeds && !a.meds.length) return { error: "List your medications, or check \u201cNo current medications\u201d (section 5)." };
    if (noMeds && a.meds.length) return { error: "You checked \u201cNo current medications\u201d but listed medications. Clear the rows or uncheck the box." };
    var nka = a.allergyFlags.indexOf("No known allergies") >= 0;
    if (!nka && !a.allergyRows.length) return { error: "List your allergies and reactions, or check \u201cNo known allergies\u201d (section 5)." };
    if (nka && a.allergyRows.length) return { error: "You checked \u201cNo known allergies\u201d but listed allergies. Clear the rows or uncheck the box." };
    if (!a.signerName) return { error: "Enter the printed name of the patient or legal guardian (section 12)." };
    return { answers: a };
  }

  function safety(a) {
    var self = ((a.symptoms || {}).other || []).indexOf("Thoughts of self-harm") >= 0, home = (a.sdoh || []).indexOf("Safety at home") >= 0, chest = ((a.symptoms || {}).cardio || []).indexOf("Chest pain") >= 0;
    var items = [];
    if (self) items.push("Reports current thoughts of self-harm");
    if (home) items.push("Concerns about safety at home");
    if (chest) items.push("Reports current chest pain");
    return { flag: items.length > 0, current: self, items: items };
  }

  // ---------- turning answers into chart entries ----------
  function list(xs) { return (xs || []).join(", "); }
  function join(parts) { return parts.filter(function (x) { return x && String(x).trim(); }).join("\n"); }
  function summary(a) {
    var sx = S.symptoms.map(function (g) { var v = (a.symptoms || {})[g[0]] || []; return v.length ? g[1] + ": " + list(v) : ""; });
    var prev = Object.keys(a.preventive || {}).map(function (p) { var v = a.preventive[p]; return p + ": " + [v.status,v.date,v.last].filter(Boolean).join(" \u00b7 "); });
    var allergies = (a.allergyFlags || []).indexOf("No known allergies") >= 0 ? "NKA (no known allergies)" : (a.allergyRows || []).map(function (r) { return r.substance + (r.reaction ? " (" + r.reaction + ")" : ""); }).join("; ");
    var smoke = [a.packsDay && a.packsDay + " packs/day", a.yearsSmoked && a.yearsSmoked + " years", a.quitDate && "quit " + a.quitDate].filter(Boolean).join(", ");
    return {
      reason: join([a.reasons.length ? "Visit for: " + list(a.reasons) : "", a.concerns, a.began ? "Began: " + a.began : "", a.betterWorse ? "Better / worse: " + a.betterWorse : "", a.goals ? "Goals: " + a.goals : "",
        a.noSymptoms ? "No current symptoms" : join(sx) ? "Current symptoms:\n" + join(sx) : "", a.symptomDetails ? "Symptom details: " + a.symptomDetails : ""]),
      medical: join([a.medical.length ? list(a.medical) : "", a.medicalOther ? "Other: " + a.medicalOther : "", a.specialists ? "Specialists: " + a.specialists : "",
        join([a.sexual && "Sexual activity: " + a.sexual, a.pregnancy.length && "Pregnancy: " + list(a.pregnancy), a.lmp && "LMP: " + a.lmp, a.contraception && "Contraception: " + a.contraception, a.pregnancies && "Prior pregnancies / births: " + a.pregnancies, a.menstrual && "Menstrual concerns: " + a.menstrual, a.sti && "STI history: " + a.sti, a.reproOther])]),
      surgical: a.surgeries.map(function (s) { return s.what + (s.date ? " (" + s.date + ")" : "") + (s.reason ? " \u2014 " + s.reason : ""); }).join("\n"),
      family: join([a.family.length ? "Family history: " + list(a.family) : "", a.familyDetails]),
      social: join([a.tobacco.length ? "Tobacco / nicotine: " + list(a.tobacco) + (smoke ? " (" + smoke + ")" : "") : "", a.alcohol ? "Alcohol: " + a.alcohol + (a.drinksWeek ? " (" + a.drinksWeek + " drinks/week)" : "") + (a.binge ? "; 4+ drinks on one occasion: " + a.binge : "") : "",
        a.drugs ? "Recreational drugs: " + a.drugs + (a.drugDetails ? " (" + a.drugDetails + ")" : "") : "", a.activity ? "Activity: " + a.activity + (a.exerciseDays ? ", " + a.exerciseDays + " days/week" : "") : "", a.sleepHours ? "Sleep: " + a.sleepHours + " hours/night" : "", a.diet ? "Diet: " + a.diet : "",
        a.relationship ? "Relationship: " + a.relationship : "", a.employment ? "Employment: " + a.employment : "", a.occupation ? "Occupation / living: " + a.occupation : "", a.sdoh.length ? "Social needs: " + list(a.sdoh) : "", a.language ? "Language / interpreter: " + a.language : ""]),
      weight: "",
      vaccines: join([a.vaccines.length ? "Vaccines received (patient reported): " + a.vaccines.map(function(v){var r=(a.vaccineEntries||{})[v]||{};return [v,r.date,r.details].filter(Boolean).join(" · ");}).join("; ") : "", a.vaccineDetails, prev.length ? "Preventive screenings (patient reported):\n" + prev.join("\n") : ""]),
      other: join([a.medDetails ? "Medication details: " + a.medDetails : "", a.medFlags.filter(function (f) { return f !== "No current medications"; }).length ? "Medication issues: " + list(a.medFlags.filter(function (f) { return f !== "No current medications"; })) : "",
        a.pharmacy ? "Preferred pharmacy: " + a.pharmacy : "", a.prevPcp ? "Previous PCP: " + a.prevPcp : "", a.emergency ? "Emergency contact: " + a.emergency : "", a.prefName ? "Preferred name: " + a.prefName : "", a.pronouns ? "Pronouns: " + a.pronouns : "",
        a.equipment ? "Equipment / assistance needs: " + a.equipment : "", a.otherInfo, a.signerName ? "Completed by: " + a.signerName + (a.signerRelationship ? " (" + a.signerRelationship + ")" : "") : ""]),
      allergies: allergies
    };
  }
  var FIELDS = [["reason", "Reason for visit / current symptoms"], ["medical", "Medical history"], ["surgical", "Surgeries / hospital stays"], ["family", "Family history"], ["social", "Lifestyle and social history"], ["vaccines", "Immunizations and preventive care"], ["other", "Additional information"]];

  function toIntake(a, meta) {
    var s = summary(a), fields = {};
    ["reason", "medical", "surgical", "psychiatric", "family", "social", "weight", "vaccines", "other"].forEach(function (k) { fields[k] = s[k] || ""; });
    var noMeds = a.medFlags.indexOf("No current medications") >= 0;
    return { id: meta.id, at: meta.at, kind: "pc", form: TITLE + " Questionnaire", fields: fields,
      allergyStatus: a.allergyFlags.indexOf("No known allergies") >= 0 ? "No known allergies reported" : "Allergies reported", allergies: s.allergies,
      medStatus: noMeds ? "No current medications reported" : "Medications reported",
      meds: a.meds.map(function (m) { return { name: m.name, strength: m.dose, dose: "", route: "", frequency: m.frequency, indication: m.reason || "" }; }),
      pc: a, safety: safety(a), review: null, source: meta.source || "", completedBy: meta.completedBy || "" };
  }

  // Same rules as the other intakes: keep the intake, add reported medications,
  // fill chart fields not written by a clinician, never overwrite clinician entries.
  function applyToPatient(p, item, makeId) {
    p.intakes = p.intakes || []; p.medications = p.medications || []; p.clinicalHistory = p.clinicalHistory || {};
    p.intakes.push(item);
    var matches = 0, imported = 0;
    item.meds.forEach(function (m) {
      var key = m.name.trim().toLowerCase();
      var existing = p.medications.find(function (x) { return ["Stopped", "Discontinued", "Completed", "Entered in error"].indexOf(x.status) < 0 && String(x.name || "").trim().toLowerCase() === key; });
      if (existing) { matches++; return; }
      p.medications.push(Object.assign({}, m, { id: makeId(), status: "Active", source: "Patient reported", start: "", stop: "", stopReason: "", notes: "Patient-reported primary care intake \u2014 unverified. Reconcile before relying on this entry.", recordedBy: "Patient primary care intake", updatedAt: item.at, history: [], intakeId: item.id }));
      imported++;
    });
    item.imported = imported; item.matched = matches;
    var auto = p.historyAuto = p.historyAuto || {}, filled = [];
    Object.keys(item.fields).forEach(function (k) {
      var v = item.fields[k]; if (!v) return;
      var cur = p.clinicalHistory[k];
      if (!cur || auto[k] === cur) { p.clinicalHistory[k] = v; auto[k] = v; filled.push(k); }
    });
    var curA = p.allergies;
    if (item.allergies && (!curA || curA === "Not documented" || p.allergiesSource === "Patient reported")) { p.allergies = item.allergies; p.allergiesSource = "Patient reported"; p.allergiesAt = item.at; filled.push("allergies"); }
    item.chartFilled = filled;
    p.medReviewAt = null; p.medReviewedBy = ""; p.medReviewComment = "New patient-reported intake awaiting clinician reconciliation.";
    return item;
  }

  function detailHtml(item) {
    var a = item && item.pc; if (!a) return "";
    var s = summary(a), sf = item.safety || safety(a);
    var block = function (t, body) { return body ? '<div class="pi-detail"><h4 class="pi-h4">' + esc(t) + '</h4><div style="white-space:pre-line">' + esc(body) + '</div></div>' : ""; };
    return (sf.flag ? '<div class="pi-crisis"><strong>Needs prompt review:</strong> ' + esc(sf.items.join("; ")) + '</div>' : "") +
      block("Reason for visit and symptoms", s.reason) + block("Current medications", a.meds.map(function (m) { return m.name + [m.dose, m.frequency].filter(Boolean).map(function (x) { return " " + x; }).join("") + (m.reason ? " \u2014 " + m.reason : ""); }).join("\n") || (a.medFlags.indexOf("No current medications") >= 0 ? "No current medications" : "")) +
      block("Allergies", s.allergies) + block("Medical and reproductive history", s.medical) + block("Surgeries / hospital stays", s.surgical) + block("Family history", s.family) + block("Lifestyle and social history", s.social) + block("Immunizations and preventive care", s.vaccines) + block("Additional information", s.other);
  }

  var PCI = { kind: "pc", render: render, collect: collect, toIntake: toIntake, applyToPatient: applyToPatient, summary: summary, safety: safety, detailHtml: detailHtml, FIELDS: FIELDS, OPTIONS: S, injectCss: injectCss, CSS: CSS, CRISIS: CRISIS, title: TITLE };
  if (typeof module !== "undefined" && module.exports) module.exports = PCI; else root.PCI = PCI;
})(typeof self !== "undefined" ? self : this);
