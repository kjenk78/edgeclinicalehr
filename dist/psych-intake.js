/* New Patient Psychiatric Intake Questionnaire.
   Same shape as health-history.js (render / collect / toIntake / applyToPatient),
   shared by the EHR workspace, the check-in kiosk, the patient portal, the
   no-login signing page and the server. Answers fill the same chart history
   fields; the full answers are kept on the intake (item.pi). */
(function (root) {
  "use strict";
  var YN = ["Yes", "No"], YNU = ["Yes", "No", "Unsure"], YNUNA = ["Yes", "No", "Unsure", "Not applicable"];
  var S = {
    onset: ["Within past month", "1\u20136 months ago", "6\u201312 months ago", "More than one year ago", "Since childhood"],
    severity: ["Mild", "Moderate", "Severe", "Extremely severe"],
    symptoms: [
      ["mood", "Depression and mood", ["Sad or depressed", "Loss of interest or pleasure", "Hopelessness", "Guilt or worthlessness", "Low energy or motivation", "Frequent crying", "Irritability", "Mood swings", "Social withdrawal"]],
      ["anxiety", "Anxiety", ["Excessive worry", "Difficulty controlling worry", "Panic attacks", "Restlessness", "Fear of social situations", "Avoidance", "Racing thoughts", "Physical anxiety symptoms", "Fear of leaving home"]],
      ["attention", "Attention and concentration", ["Difficulty concentrating", "Easily distracted", "Forgetfulness", "Difficulty completing tasks", "Poor organization", "Impulsivity", "Hyperactivity", "Procrastination"]],
      ["elevated", "Elevated mood or increased energy", ["Unusually elevated or irritable mood", "Decreased need for sleep without fatigue", "Increased energy or activity", "Talking more or faster", "Unusually increased confidence", "Excessive spending or risky behavior", "Unusually increased productivity"]],
      ["trauma", "Trauma-related symptoms", ["Disturbing memories", "Nightmares", "Flashbacks", "Avoidance of reminders", "Constantly on guard", "Easily startled", "Emotional numbness", "Feeling disconnected from self or surroundings"]],
      ["ocd", "Obsessive or compulsive symptoms", ["Unwanted repetitive thoughts", "Excessive checking", "Excessive cleaning or handwashing", "Repetitive rituals", "Intrusive thoughts", "Need for order or symmetry"]],
      ["perception", "Perceptual or thought disturbances", ["Hearing voices or sounds others do not hear", "Seeing things others do not see", "Feeling watched or followed", "Unusual beliefs", "Difficulty organizing thoughts", "Feeling disconnected from reality"]],
      ["otherSx", "Other concerns", ["Anger or aggression", "Difficulty controlling emotions", "Relationship difficulties", "Disordered eating", "Grief or loss", "Substance use", "Sexual health concerns", "Memory difficulties", "Other"]]
    ],
    sleep: ["Difficulty falling asleep", "Difficulty staying asleep", "Waking too early", "Excessive sleeping", "Daytime fatigue", "Nightmares", "Snoring or possible sleep apnea", "Restless legs", "No sleep concerns"],
    appetite: ["Normal", "Increased", "Decreased", "Variable"],
    weightChange: ["No", "Weight gain", "Weight loss"],
    priorDx: ["Depression", "Generalized anxiety disorder", "Panic disorder", "Bipolar disorder", "ADHD/ADD", "PTSD", "OCD", "Schizophrenia or other psychotic disorder", "Personality disorder", "Autism spectrum disorder", "Eating disorder", "Substance use disorder", "Insomnia or other sleep disorder", "Other", "No previous diagnosis"],
    priorTx: ["ECT", "TMS", "Ketamine or esketamine", "Intensive outpatient (IOP)", "Partial hospitalization (PHP)", "Residential treatment", "Substance use rehabilitation", "None"],
    // Safety questions: [key, question, flag-if-yes, "current" (acute) item]
    safety: [
      ["siEver", "Have you ever experienced thoughts of suicide?", false, false],
      ["siMonth", "In the past month, have you had thoughts of suicide or wishing you were dead?", true, false],
      ["siNow", "Are you currently experiencing thoughts of suicide?", true, true],
      ["siPlan", "Do you currently have a suicide plan or intention to act?", true, true],
      ["attemptEver", "Have you ever attempted suicide?", true, false],
      ["selfHarmEver", "Have you ever intentionally harmed yourself without intending to die?", false, false],
      ["selfHarmNow", "Are you currently having thoughts of harming yourself?", true, true],
      ["hiEver", "Have you ever had thoughts of seriously harming another person?", false, false],
      ["hiNow", "Are you currently having thoughts of harming another person?", true, true]
    ],
    firearms: ["Yes", "No", "Prefer to discuss privately"],
    feelSafe: ["Yes", "No", "Unsure"],
    medStatus: ["I take medications or supplements (list below)", "No current medications", "Unsure"],
    allergyStatus: ["No known allergies", "Yes \u2014 I have allergies (list below)"],
    medical: ["High blood pressure", "Heart disease", "Abnormal heart rhythm", "Diabetes", "Thyroid disorder", "High cholesterol", "Asthma or chronic lung disease", "Sleep apnea", "Kidney disease", "Liver disease", "Seizures or epilepsy", "Traumatic brain injury or concussion", "Stroke", "Migraines", "Chronic pain", "Gastrointestinal disorder", "Autoimmune disorder", "Cancer", "Neurological disorder", "HIV", "Hepatitis", "Sexually transmitted infection (STD)", "Other", "No significant medical history"],
    repro: [["pregnant", "Are you currently pregnant?"], ["breastfeeding", "Are you currently breastfeeding?"], ["planPregnancy", "Are you planning to become pregnant?"], ["contraception", "Are you currently using contraception?"], ["perinatal", "Have you experienced psychiatric symptoms during or after pregnancy?"]],
    family: ["Depression", "Anxiety", "Bipolar disorder", "ADHD", "Schizophrenia or psychosis", "Substance use disorder", "Suicide attempt or death by suicide", "Dementia", "Sudden or unexplained cardiac death"],
    familyCols: ["Yes", "No", "Unknown"],
    alcohol: ["Never", "Monthly or less", "2\u20134 times per month", "2\u20133 times per week", "4 or more times per week"],
    nicotine: ["Never used", "Former user", "Current cigarettes", "Current vaping", "Smokeless tobacco or nicotine products"],
    substances: ["Marijuana/THC", "Cocaine", "Methamphetamine", "Nonprescribed opioids", "Nonprescribed benzodiazepines", "Nonprescribed stimulants", "Hallucinogens", "Kratom", "Other substances"],
    substanceCols: ["Never", "Past", "Current"],
    relationship: ["Single", "Married/partnered", "Separated", "Divorced", "Widowed", "Other"],
    living: ["Alone", "With spouse or partner", "With family", "With roommates", "Assisted living", "Unstable housing", "Other"],
    employment: ["Full-time", "Part-time", "Self-employed", "Student", "Unemployed", "Retired", "Disabled"],
    support: ["Yes", "No", "Limited"],
    stressors: ["Financial", "Employment", "Academic", "Relationship", "Family conflict", "Housing", "Legal", "Grief or loss", "Caregiver responsibilities", "Medical", "Other"],
    trauma: ["Childhood abuse or neglect", "Physical abuse", "Emotional abuse", "Sexual abuse or assault", "Domestic violence", "Military-related trauma", "Serious accident or injury", "Unexpected or traumatic loss", "Other trauma", "None", "Prefer to discuss privately"],
    functioning: ["Work or school", "Relationships", "Household responsibilities", "Personal hygiene and self-care", "Social activities", "Sleep", "Concentration"],
    functioningCols: ["None", "Mild", "Moderate", "Severe"],
    treatmentPrefs: ["Medication management", "Individual psychotherapy", "Medication and psychotherapy", "Nonmedication options", "Diagnostic evaluation", "Unsure; would like recommendations"],
    helpful: ["Yes", "Somewhat", "No"]
  };
  var MED_ROWS = 8, PRIOR_ROWS = 6, ALLERGY_ROWS = 4, MAXLEN = 2000;
  var CRISIS = "This questionnaire is not monitored continuously and is not an emergency service. If you are in immediate danger or believe you may act on thoughts of harming yourself or others, call 911 or go to the nearest emergency department. You may also call or text 988 for crisis support.";

  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40); }
  function str(v, n) { return String(v == null ? "" : v).trim().slice(0, n || MAXLEN); }

  // ---------- rendering ----------
  function checks(key, opts, sel) { sel = sel || []; return '<div class="hh-grid">' + opts.map(function (o) { return '<label class="hh-opt"><input type="checkbox" name="pi_' + key + '__' + slug(o) + '"' + (sel.indexOf(o) >= 0 ? " checked" : "") + '> <span>' + esc(o) + '</span></label>'; }).join("") + '</div>'; }
  function radios(key, opts, val) { return '<div class="hh-radios">' + opts.map(function (o) { return '<label class="hh-opt"><input type="radio" name="pi_' + key + '" value="' + esc(o) + '"' + (val === o ? " checked" : "") + '> <span>' + esc(o) + '</span></label>'; }).join("") + '</div>'; }
  function text(key, label, val, ph) { return '<label class="hh-field"><span>' + esc(label) + '</span><input type="text" name="pi_' + key + '" value="' + esc(val || "") + '" maxlength="500"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + '></label>'; }
  function area(key, label, val, ph) { return '<label class="hh-field"><span>' + esc(label) + '</span><textarea name="pi_' + key + '" rows="3" maxlength="' + MAXLEN + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + '>' + esc(val || "") + '</textarea></label>'; }
  function q(label, body, req) { return '<div class="hh-q"><div class="hh-qlabel">' + esc(label) + (req ? ' <b class="hh-req">*</b>' : "") + '</div>' + body + '</div>'; }
  function sec(n, title, body, note) { return '<section class="hh-sec"><h3>' + n + '. ' + esc(title) + '</h3>' + (note ? '<p class="hh-note">' + esc(note) + '</p>' : "") + body + '</section>'; }
  function grid(key, rows, cols, vals, head) {
    vals = vals || {};
    return '<div class="pi-gridwrap"><table class="hh-table pi-grid"><thead><tr><th>' + esc(head) + '</th>' + cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join("") + '</tr></thead><tbody>' +
      rows.map(function (r) { var nm = "pi_" + key + "__" + slug(r); return '<tr><td>' + esc(r) + '</td>' + cols.map(function (c) { return '<td><input type="radio" name="' + nm + '" value="' + esc(c) + '" aria-label="' + esc(r + ": " + c) + '"' + (vals[r] === c ? " checked" : "") + '></td>'; }).join("") + '</tr>'; }).join("") + '</tbody></table></div>';
  }

  function render(prev) {
    var a = (prev && prev.pi) || {}, sx = a.symptoms || {};
    var meds = a.meds || [], prior = a.priorMeds || [], alg = a.allergyRows || [];
    var medRows = "", priorRows = "", algRows = "", i;
    for (i = 0; i < MED_ROWS; i++) { var m = meds[i] || {}; medRows += '<tr><td><input name="pi_med_name_' + i + '" value="' + esc(m.name) + '" maxlength="120" aria-label="Medication ' + (i + 1) + '"></td><td><input name="pi_med_dose_' + i + '" value="' + esc(m.dose) + '" maxlength="80" aria-label="Dose ' + (i + 1) + '"></td><td><input name="pi_med_freq_' + i + '" value="' + esc(m.frequency) + '" maxlength="80" aria-label="Frequency ' + (i + 1) + '"></td><td><input name="pi_med_reason_' + i + '" value="' + esc(m.reason) + '" maxlength="120" aria-label="Reason ' + (i + 1) + '"></td></tr>'; }
    for (i = 0; i < PRIOR_ROWS; i++) { var pm = prior[i] || {}; priorRows += '<tr><td><input name="pi_prior_name_' + i + '" value="' + esc(pm.name) + '" maxlength="120" aria-label="Previous medication ' + (i + 1) + '"></td><td><select name="pi_prior_helpful_' + i + '" aria-label="Helpful ' + (i + 1) + '"><option value=""></option>' + S.helpful.map(function (h) { return '<option' + (pm.helpful === h ? " selected" : "") + '>' + h + '</option>'; }).join("") + '</select></td><td><input name="pi_prior_notes_' + i + '" value="' + esc(pm.notes) + '" maxlength="200" aria-label="Side effects or reason stopped ' + (i + 1) + '"></td></tr>'; }
    for (i = 0; i < ALLERGY_ROWS; i++) { var r = alg[i] || {}; algRows += '<tr><td><input name="pi_alg_sub_' + i + '" value="' + esc(r.substance) + '" maxlength="120" aria-label="Allergy ' + (i + 1) + '"></td><td><input name="pi_alg_rx_' + i + '" value="' + esc(r.reaction) + '" maxlength="160" aria-label="Reaction ' + (i + 1) + '"></td></tr>'; }
    var safety = S.safety.map(function (s) { return q(s[1], radios(s[0], YN, a[s[0]]), true); }).join("");
    return '<div class="hh-form pi-form">' +
      '<p class="hh-note">Please complete this questionnaire as accurately as possible. Your responses help your provider understand your concerns, history and treatment needs. You may discuss sensitive questions privately with your provider.</p>' +
      '<div class="pi-crisis" role="note"><strong>Need help now?</strong> ' + esc(CRISIS) + '</div>' +
      sec(1, "Patient information", '<p class="hh-note" style="margin:0">Your name, date of birth, address, phone, email and insurance come from your patient record. Tell the front desk if anything has changed.</p>') +
      sec(2, "Reason for seeking treatment", area("reason", "What brings you to our clinic today? *", a.reason) + q("When did your current symptoms begin?", radios("onset", S.onset, a.onset)) + q("How severe are your current symptoms?", radios("severity", S.severity, a.severity)) + area("goals", "Primary treatment goals", a.goals)) +
      sec(3, "Current psychiatric symptoms", S.symptoms.map(function (g) { return '<h4 class="pi-h4">' + esc(g[1]) + '</h4>' + checks("sx_" + g[0], g[2], sx[g[0]]); }).join("") + text("sxOther", "Other concern (details)", a.sxOther), "Select any symptoms you have recently experienced.") +
      sec(4, "Sleep and appetite", text("sleepHours", "Average hours of sleep per night", a.sleepHours) + checks("sleep", S.sleep, a.sleep) + q("Appetite", radios("appetite", S.appetite, a.appetite)) + q("Recent unintentional weight change", radios("weightChange", S.weightChange, a.weightChange)) + text("weightChangeLbs", "If yes, about how many pounds?", a.weightChangeLbs)) +
      sec(5, "Psychiatric treatment history", q("Have you ever received mental health treatment?", radios("txEver", YN, a.txEver)) + q("Previous diagnoses (select all that apply)", checks("priorDx", S.priorDx, a.priorDx)) + text("priorDxOther", "Other diagnosis", a.priorDxOther) + text("prevProvider", "Previous psychiatric provider", a.prevProvider) + q("Are you currently receiving psychotherapy or counseling?", radios("therapyNow", YN, a.therapyNow)) + text("therapist", "Therapist name", a.therapist) + q("Have you ever been hospitalized for psychiatric treatment?", radios("hospitalized", YN, a.hospitalized)) + area("hospDetails", "If yes, dates, locations and reasons", a.hospDetails) + q("Previous treatments", checks("priorTx", S.priorTx, a.priorTx))) +
      sec(6, "Safety and risk assessment", safety + text("attemptWhen", "If you have attempted suicide, when was the most recent attempt?", a.attemptWhen) + q("Do you have access to firearms or other potentially lethal means?", radios("firearms", S.firearms, a.firearms), true) + q("Do you feel safe in your home and relationships?", radios("feelSafe", S.feelSafe, a.feelSafe), true) + area("protective", "What people, responsibilities, beliefs or activities help you remain safe?", a.protective) + '<div class="pi-crisis"><strong>Important:</strong> ' + esc(CRISIS) + '</div>', "Please answer openly so your provider can address your safety and treatment needs.") +
      sec(7, "Current medications", q("Medications", radios("medStatus", S.medStatus, a.medStatus), true) + '<p class="hh-note">List all prescription medications, over-the-counter medications, vitamins and supplements.</p><div class="pi-gridwrap"><table class="hh-table"><thead><tr><th>Medication</th><th>Dose</th><th>Frequency</th><th>Reason</th></tr></thead><tbody>' + medRows + '</tbody></table></div>' + q("Are you currently experiencing medication side effects?", radios("sideEffects", YN, a.sideEffects)) + area("sideEffectsDesc", "If yes, describe", a.sideEffectsDesc) + q("Do you have difficulty taking medications as prescribed?", radios("adherence", YN, a.adherence))) +
      sec(8, "Previous psychiatric medications", '<div class="pi-gridwrap"><table class="hh-table"><thead><tr><th>Medication</th><th>Helpful?</th><th>Side effects or reason stopped</th></tr></thead><tbody>' + priorRows + '</tbody></table></div>' + q("Have you ever experienced a serious reaction to a psychiatric medication?", radios("seriousReaction", YN, a.seriousReaction)) + area("seriousReactionDesc", "Describe", a.seriousReactionDesc)) +
      sec(9, "Allergies", q("Allergies", radios("allergyStatus", S.allergyStatus, a.allergyStatus), true) + '<div class="pi-gridwrap"><table class="hh-table"><thead><tr><th>Allergy</th><th>Reaction</th></tr></thead><tbody>' + algRows + '</tbody></table></div>') +
      sec(10, "Medical history", checks("medical", S.medical, a.medical) + text("medicalOther", "Other condition", a.medicalOther) + q("Have you experienced fainting, unexplained chest pain or heart palpitations?", radios("cardiac", YN, a.cardiac)) + q("Have you had surgeries or significant medical hospitalizations?", radios("surgeries", YN, a.surgeries)) + area("surgeryDetails", "Describe", a.surgeryDetails), "Select current or previous medical conditions.") +
      sec(11, "Reproductive health (if applicable)", S.repro.map(function (r) { return q(r[1], radios(r[0], YNUNA, a[r[0]])); }).join("")) +
      sec(12, "Family history", grid("fam", S.family, S.familyCols, a.family, "Condition") + text("familyWho", "Affected family members, if known", a.familyWho), "Has anyone in your biological family experienced the following?") +
      sec(13, "Alcohol and substance use", '<h4 class="pi-h4">Alcohol</h4>' + q("How often do you consume alcohol?", radios("alcohol", S.alcohol, a.alcohol)) + text("drinks", "Typical number of drinks when drinking", a.drinks) + '<h4 class="pi-h4">Nicotine and tobacco</h4>' + checks("nicotine", S.nicotine, a.nicotine) + text("nicotineAmt", "Amount and frequency", a.nicotineAmt) + '<h4 class="pi-h4">Other substances</h4><p class="hh-note">Include medications taken other than as prescribed.</p>' + grid("sub", S.substances, S.substanceCols, a.substances, "Substance") + area("substanceDetails", "Current use: amount, frequency and most recent use", a.substanceDetails) + q("Have you experienced withdrawal, overdose or substance use treatment?", radios("withdrawal", YN, a.withdrawal)) + area("withdrawalDesc", "Describe", a.withdrawalDesc) + text("caffeine", "Daily caffeine consumption", a.caffeine)) +
      sec(14, "Social and personal history", q("Relationship status", radios("relationship", S.relationship, a.relationship)) + q("Living arrangement", radios("living", S.living, a.living)) + q("Employment status", radios("employment", S.employment, a.employment)) + '<div class="hh-row2">' + text("occupation", "Occupation", a.occupation) + text("education", "Highest level of education", a.education) + '</div>' + q("Do you have children or other dependents?", radios("dependents", YN, a.dependents)) + q("Do you have a reliable support system?", radios("support", S.support, a.support)) + q("Current stressors", checks("stressors", S.stressors, a.stressors)) + text("stressorsOther", "Other stressor", a.stressorsOther)) +
      sec(15, "Developmental and trauma history", q("Did you experience developmental delays, learning difficulties or behavioral concerns during childhood?", radios("development", YNU, a.development)) + q("Did you receive special education services or academic accommodations?", radios("specialEd", YN, a.specialEd)) + q("Have you experienced any of the following?", checks("trauma", S.trauma, a.trauma)) + '<p class="hh-note">You are not required to provide details about traumatic experiences on this questionnaire.</p>') +
      sec(16, "Daily functioning", grid("fn", S.functioning, S.functioningCols, a.functioning, "Activity"), "How much do your symptoms interfere with the following activities?") +
      sec(17, "Treatment preferences", q("What types of treatment are you interested in?", checks("prefs", S.treatmentPrefs, a.prefs)) + q("Do you have concerns about taking psychiatric medications?", radios("medConcerns", YN, a.medConcerns)) + area("medConcernsDesc", "Describe", a.medConcernsDesc) + area("avoid", "Medications or treatments you prefer to avoid", a.avoid)) +
      sec(18, "Additional information", area("otherInfo", "Anything else you would like your provider to know?", a.otherInfo)) +
      sec(19, "Patient acknowledgment", '<p class="hh-note">I certify that the information provided is accurate and complete to the best of my knowledge. I understand that it will be used by my healthcare provider to assist in evaluating my health, developing an appropriate treatment plan and providing psychiatric care. Completing this questionnaire does not establish a diagnosis or replace a comprehensive clinical evaluation.</p><div class="hh-row2">' + text("signerName", "Printed name of patient or legal guardian *", a.signerName) + text("signerRelationship", "Relationship to patient (if not the patient)", a.signerRelationship) + '</div>') +
      '</div>';
  }

  var CSS = '.pi-crisis{border:1px solid #f3b8b2;background:#fdf1ef;color:#7a1f14;border-radius:10px;padding:10px 12px;font-size:13px;line-height:1.5;margin:0 0 12px}.pi-h4{margin:12px 0 6px;font-size:14px}.pi-gridwrap{overflow-x:auto}.pi-grid td,.pi-grid th{text-align:center}.pi-grid td:first-child,.pi-grid th:first-child{text-align:left}.pi-grid input[type=radio]{width:18px;height:18px}.pi-form select{width:100%;min-height:34px}';
  function injectCss(doc) {
    doc = doc || (typeof document !== "undefined" ? document : null); if (!doc) return;
    if (root.HH && root.HH.injectCss) root.HH.injectCss(doc);
    if (doc.getElementById("pi-css")) return; var st = doc.createElement("style"); st.id = "pi-css"; st.textContent = CSS; doc.head.appendChild(st);
  }

  // ---------- collecting & checking ----------
  function pickChecks(d, key, opts) { return opts.filter(function (o) { return !!d["pi_" + key + "__" + slug(o)]; }); }
  function pickRadio(d, key, opts) { var v = str(d["pi_" + key], 200); return opts.indexOf(v) >= 0 ? v : ""; }
  function pickGrid(d, key, rows, cols) { var out = {}; rows.forEach(function (r) { var v = str(d["pi_" + key + "__" + slug(r)], 40); if (cols.indexOf(v) >= 0) out[r] = v; }); return out; }
  function collect(d) {
    d = d || {};
    var sx = {}; S.symptoms.forEach(function (g) { sx[g[0]] = pickChecks(d, "sx_" + g[0], g[2]); });
    var a = {
      reason: str(d.pi_reason), onset: pickRadio(d, "onset", S.onset), severity: pickRadio(d, "severity", S.severity), goals: str(d.pi_goals),
      symptoms: sx, sxOther: str(d.pi_sxOther, 500),
      sleepHours: str(d.pi_sleepHours, 40), sleep: pickChecks(d, "sleep", S.sleep), appetite: pickRadio(d, "appetite", S.appetite), weightChange: pickRadio(d, "weightChange", S.weightChange), weightChangeLbs: str(d.pi_weightChangeLbs, 40),
      txEver: pickRadio(d, "txEver", YN), priorDx: pickChecks(d, "priorDx", S.priorDx), priorDxOther: str(d.pi_priorDxOther, 300), prevProvider: str(d.pi_prevProvider, 300), therapyNow: pickRadio(d, "therapyNow", YN), therapist: str(d.pi_therapist, 300), hospitalized: pickRadio(d, "hospitalized", YN), hospDetails: str(d.pi_hospDetails), priorTx: pickChecks(d, "priorTx", S.priorTx),
      attemptWhen: str(d.pi_attemptWhen, 300), firearms: pickRadio(d, "firearms", S.firearms), feelSafe: pickRadio(d, "feelSafe", S.feelSafe), protective: str(d.pi_protective),
      medStatus: pickRadio(d, "medStatus", S.medStatus), meds: [], sideEffects: pickRadio(d, "sideEffects", YN), sideEffectsDesc: str(d.pi_sideEffectsDesc), adherence: pickRadio(d, "adherence", YN),
      priorMeds: [], seriousReaction: pickRadio(d, "seriousReaction", YN), seriousReactionDesc: str(d.pi_seriousReactionDesc),
      allergyStatus: pickRadio(d, "allergyStatus", S.allergyStatus), allergyRows: [],
      medical: pickChecks(d, "medical", S.medical), medicalOther: str(d.pi_medicalOther, 300), cardiac: pickRadio(d, "cardiac", YN), surgeries: pickRadio(d, "surgeries", YN), surgeryDetails: str(d.pi_surgeryDetails),
      family: pickGrid(d, "fam", S.family, S.familyCols), familyWho: str(d.pi_familyWho, 500),
      alcohol: pickRadio(d, "alcohol", S.alcohol), drinks: str(d.pi_drinks, 80), nicotine: pickChecks(d, "nicotine", S.nicotine), nicotineAmt: str(d.pi_nicotineAmt, 200), substances: pickGrid(d, "sub", S.substances, S.substanceCols), substanceDetails: str(d.pi_substanceDetails), withdrawal: pickRadio(d, "withdrawal", YN), withdrawalDesc: str(d.pi_withdrawalDesc), caffeine: str(d.pi_caffeine, 120),
      relationship: pickRadio(d, "relationship", S.relationship), living: pickRadio(d, "living", S.living), employment: pickRadio(d, "employment", S.employment), occupation: str(d.pi_occupation, 200), education: str(d.pi_education, 200), dependents: pickRadio(d, "dependents", YN), support: pickRadio(d, "support", S.support), stressors: pickChecks(d, "stressors", S.stressors), stressorsOther: str(d.pi_stressorsOther, 300),
      development: pickRadio(d, "development", YNU), specialEd: pickRadio(d, "specialEd", YN), trauma: pickChecks(d, "trauma", S.trauma),
      functioning: pickGrid(d, "fn", S.functioning, S.functioningCols),
      prefs: pickChecks(d, "prefs", S.treatmentPrefs), medConcerns: pickRadio(d, "medConcerns", YN), medConcernsDesc: str(d.pi_medConcernsDesc), avoid: str(d.pi_avoid),
      otherInfo: str(d.pi_otherInfo), signerName: str(d.pi_signerName, 160), signerRelationship: str(d.pi_signerRelationship, 120)
    };
    S.safety.forEach(function (s) { a[s[0]] = pickRadio(d, s[0], YN); });
    S.repro.forEach(function (r) { a[r[0]] = pickRadio(d, r[0], YNUNA); });
    var i;
    for (i = 0; i < MED_ROWS; i++) { var n = str(d["pi_med_name_" + i], 120), ds = str(d["pi_med_dose_" + i], 80), f = str(d["pi_med_freq_" + i], 80), rs = str(d["pi_med_reason_" + i], 120); if (!n && (ds || f || rs)) return { error: "Enter the medication name for each medication row you filled in." }; if (n) a.meds.push({ name: n, dose: ds, frequency: f, reason: rs }); }
    for (i = 0; i < PRIOR_ROWS; i++) { var pn = str(d["pi_prior_name_" + i], 120), ph = S.helpful.indexOf(str(d["pi_prior_helpful_" + i], 20)) >= 0 ? str(d["pi_prior_helpful_" + i], 20) : "", pnote = str(d["pi_prior_notes_" + i], 200); if (!pn && (ph || pnote)) return { error: "Enter the medication name for each previous psychiatric medication row you filled in." }; if (pn) a.priorMeds.push({ name: pn, helpful: ph, notes: pnote }); }
    for (i = 0; i < ALLERGY_ROWS; i++) { var s = str(d["pi_alg_sub_" + i], 120), r = str(d["pi_alg_rx_" + i], 160); if (!s && r) return { error: "Enter the allergy for each allergy row you filled in." }; if (s) a.allergyRows.push({ substance: s, reaction: r }); }
    if (!a.reason) return { error: "Tell us what brings you to the clinic (section 2)." };
    for (i = 0; i < S.safety.length; i++) if (!a[S.safety[i][0]]) return { error: "Answer every question in section 6, Safety and risk assessment." };
    if (!a.firearms) return { error: "Answer the question about access to firearms or other lethal means (section 6)." };
    if (!a.feelSafe) return { error: "Answer whether you feel safe in your home and relationships (section 6)." };
    if (!a.medStatus) return { error: "Choose an answer under Current medications (section 7)." };
    if (a.medStatus === S.medStatus[0] && !a.meds.length) return { error: "List at least one medication, or choose another answer under Current medications." };
    if (a.medStatus === S.medStatus[1] && a.meds.length) return { error: "You chose \u201cNo current medications\u201d but listed medications. Clear the rows or change the answer." };
    if (!a.allergyStatus) return { error: "Choose an answer under Allergies (section 9)." };
    if (a.allergyStatus === S.allergyStatus[1] && !a.allergyRows.length) return { error: "List your allergies and reactions, or choose \u201cNo known allergies\u201d." };
    if (a.allergyStatus === S.allergyStatus[0] && a.allergyRows.length) return { error: "You chose \u201cNo known allergies\u201d but listed allergies. Clear the rows or change the answer." };
    if (!a.signerName) return { error: "Enter the printed name of the patient or legal guardian (section 19)." };
    return { answers: a };
  }

  // Positive safety answers. `current` marks thoughts or plans happening now.
  function safety(a) {
    var items = [], current = false;
    S.safety.forEach(function (s) { if (a[s[0]] === "Yes" && s[2]) { items.push(s[1].replace(/\?$/, "")); if (s[3]) current = true; } });
    if (a.firearms === "Yes") items.push("Has access to firearms or other potentially lethal means");
    if (a.feelSafe === "No") items.push("Does not feel safe at home or in relationships");
    return { flag: items.length > 0, current: current, items: items };
  }

  // ---------- turning answers into chart entries ----------
  function list(xs) { return (xs || []).join(", "); }
  function join(parts) { return parts.filter(function (x) { return x && String(x).trim(); }).join("\n"); }
  function gridText(obj, onlyNot) { return Object.keys(obj || {}).filter(function (k) { return !onlyNot || obj[k] !== onlyNot; }).map(function (k) { return k + ": " + obj[k]; }).join("; "); }
  function summary(a) {
    var sf = safety(a);
    var sx = S.symptoms.map(function (g) { var v = (a.symptoms || {})[g[0]] || []; return v.length ? g[1] + ": " + list(v) : ""; });
    var safetyLines = S.safety.map(function (s) { return a[s[0]] ? s[1].replace(/\?$/, "") + ": " + a[s[0]] : ""; });
    var allergies = a.allergyStatus === S.allergyStatus[0] ? "NKA (no known allergies)" : a.allergyRows.map(function (r) { return r.substance + (r.reaction ? " (" + r.reaction + ")" : ""); }).join("; ");
    return {
      reason: join([a.reason, a.onset ? "Symptoms began: " + a.onset : "", a.severity ? "Severity: " + a.severity : "", a.goals ? "Treatment goals: " + a.goals : ""]),
      psychiatric: join([
        sf.flag ? "SAFETY \u2014 positive responses: " + sf.items.join("; ") + (sf.current ? " (CURRENT)" : "") : "Safety screening: no positive responses",
        "Current symptoms:", join(sx), a.sxOther ? "Other concern: " + a.sxOther : "",
        join([a.sleepHours ? "Sleep: about " + a.sleepHours + " hours/night" : "", a.sleep.length ? "Sleep concerns: " + list(a.sleep) : "", a.appetite ? "Appetite: " + a.appetite : "", a.weightChange ? "Unintentional weight change: " + a.weightChange + (a.weightChangeLbs ? " (" + a.weightChangeLbs + " lbs)" : "") : ""]),
        a.txEver ? "Previous mental health treatment: " + a.txEver : "", a.priorDx.length ? "Previous diagnoses: " + list(a.priorDx) + (a.priorDxOther ? " (" + a.priorDxOther + ")" : "") : "",
        a.prevProvider ? "Previous psychiatric provider: " + a.prevProvider : "", a.therapyNow ? "Currently in therapy: " + a.therapyNow + (a.therapist ? " (" + a.therapist + ")" : "") : "",
        a.hospitalized ? "Psychiatric hospitalization: " + a.hospitalized + (a.hospDetails ? " \u2014 " + a.hospDetails : "") : "", a.priorTx.length ? "Previous treatments: " + list(a.priorTx) : "",
        a.priorMeds.length ? "Previous psychiatric medications: " + a.priorMeds.map(function (m) { return m.name + (m.helpful ? " (helpful: " + m.helpful + ")" : "") + (m.notes ? " \u2014 " + m.notes : ""); }).join("; ") : "",
        a.seriousReaction ? "Serious reaction to a psychiatric medication: " + a.seriousReaction + (a.seriousReactionDesc ? " \u2014 " + a.seriousReactionDesc : "") : "",
        a.sideEffects ? "Current medication side effects: " + a.sideEffects + (a.sideEffectsDesc ? " \u2014 " + a.sideEffectsDesc : "") : "", a.adherence ? "Difficulty taking medications as prescribed: " + a.adherence : "",
        "Safety screening answers:", join(safetyLines), a.attemptWhen ? "Most recent attempt: " + a.attemptWhen : "", a.firearms ? "Access to firearms / lethal means: " + a.firearms : "", a.feelSafe ? "Feels safe at home / in relationships: " + a.feelSafe : "", a.protective ? "Protective factors: " + a.protective : "",
        a.development ? "Childhood developmental / learning / behavioral concerns: " + a.development : "", a.specialEd ? "Special education / accommodations: " + a.specialEd : "", a.trauma.length ? "Trauma history: " + list(a.trauma) : "",
        Object.keys(a.functioning || {}).length ? "Functional interference: " + gridText(a.functioning) : "",
        a.prefs.length ? "Treatment interests: " + list(a.prefs) : "", a.medConcerns ? "Concerns about psychiatric medications: " + a.medConcerns + (a.medConcernsDesc ? " \u2014 " + a.medConcernsDesc : "") : "", a.avoid ? "Prefers to avoid: " + a.avoid : ""
      ]),
      medical: join([a.medical.length ? list(a.medical) : "", a.medicalOther ? "Other: " + a.medicalOther : "", a.cardiac ? "Fainting, unexplained chest pain or palpitations: " + a.cardiac : "",
        join(S.repro.map(function (r) { return a[r[0]] && a[r[0]] !== "Not applicable" ? r[1].replace(/\?$/, "") + ": " + a[r[0]] : ""; }))]),
      surgical: join([a.surgeries ? "Surgeries / significant medical hospitalizations: " + a.surgeries : "", a.surgeryDetails]),
      family: join([gridText(a.family, "No") ? "Family history: " + gridText(a.family, "No") : "", a.familyWho ? "Affected family members: " + a.familyWho : ""]),
      social: join([a.alcohol ? "Alcohol: " + a.alcohol + (a.drinks ? " (" + a.drinks + " drinks when drinking)" : "") : "", a.nicotine.length ? "Nicotine / tobacco: " + list(a.nicotine) + (a.nicotineAmt ? " (" + a.nicotineAmt + ")" : "") : "",
        gridText(a.substances, "Never") ? "Substances: " + gridText(a.substances, "Never") : "", a.substanceDetails ? "Current use details: " + a.substanceDetails : "", a.withdrawal ? "Withdrawal, overdose or substance use treatment: " + a.withdrawal + (a.withdrawalDesc ? " \u2014 " + a.withdrawalDesc : "") : "", a.caffeine ? "Caffeine: " + a.caffeine : "",
        a.relationship ? "Relationship: " + a.relationship : "", a.living ? "Living: " + a.living : "", a.employment ? "Employment: " + a.employment + (a.occupation ? " (" + a.occupation + ")" : "") : "", a.education ? "Education: " + a.education : "", a.dependents ? "Children / dependents: " + a.dependents : "", a.support ? "Reliable support system: " + a.support : "", a.stressors.length ? "Current stressors: " + list(a.stressors) + (a.stressorsOther ? " (" + a.stressorsOther + ")" : "") : ""]),
      weight: "", vaccines: "",
      other: join([a.otherInfo, a.signerName ? "Completed by: " + a.signerName + (a.signerRelationship ? " (" + a.signerRelationship + ")" : "") : ""]),
      allergies: allergies
    };
  }
  var FIELDS = [["reason", "Reason for visit / current concerns"], ["medical", "Medical conditions / past medical history"], ["surgical", "Surgeries / procedures / hospitalizations"], ["psychiatric", "Mental health history / prior treatment"], ["family", "Family history"], ["social", "Social history (substances, relationships, work)"], ["other", "Additional information"]];
  var TITLE = "New Patient Psychiatric Intake";

  function toIntake(a, meta) {
    var s = summary(a), fields = {};
    ["reason", "medical", "surgical", "psychiatric", "family", "social", "weight", "vaccines", "other"].forEach(function (k) { fields[k] = s[k] || ""; });
    var medStatus = a.medStatus === S.medStatus[0] ? "Medications reported" : a.medStatus === S.medStatus[1] ? "No current medications reported" : "Unknown / unsure";
    var allergyStatus = a.allergyStatus === S.allergyStatus[0] ? "No known allergies reported" : "Allergies reported";
    return { id: meta.id, at: meta.at, kind: "psych", form: TITLE + " Questionnaire", fields: fields, allergyStatus: allergyStatus, allergies: s.allergies, medStatus: medStatus,
      meds: a.meds.map(function (m) { return { name: m.name, strength: m.dose, dose: "", route: "", frequency: m.frequency, indication: m.reason || "" }; }),
      pi: a, safety: safety(a), review: null, source: meta.source || "", completedBy: meta.completedBy || "" };
  }

  // Same rules as the health history: keep the intake, add reported medications,
  // fill chart fields not written by a clinician, never overwrite clinician entries.
  function applyToPatient(p, item, makeId) {
    p.intakes = p.intakes || []; p.medications = p.medications || []; p.clinicalHistory = p.clinicalHistory || {};
    p.intakes.push(item);
    var matches = 0, imported = 0;
    item.meds.forEach(function (m) {
      var key = m.name.trim().toLowerCase();
      var existing = p.medications.find(function (x) { return ["Stopped", "Discontinued", "Completed", "Entered in error"].indexOf(x.status) < 0 && String(x.name || "").trim().toLowerCase() === key; });
      if (existing) { matches++; return; }
      p.medications.push(Object.assign({}, m, { id: makeId(), status: "Active", source: "Patient reported", start: "", stop: "", stopReason: "", notes: "Patient-reported psychiatric intake \u2014 unverified. Reconcile before relying on this entry.", recordedBy: "Patient psychiatric intake", updatedAt: item.at, history: [], intakeId: item.id }));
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

  // Full answers, for the clinician's view of the intake.
  function detailHtml(item) {
    var a = item && item.pi; if (!a) return "";
    var s = summary(a), sf = item.safety || safety(a);
    var block = function (t, body) { return body ? '<div class="pi-detail"><h4 class="pi-h4">' + esc(t) + '</h4><div style="white-space:pre-line">' + esc(body) + '</div></div>' : ""; };
    return (sf.flag ? '<div class="pi-crisis"><strong>Safety responses' + (sf.current ? " \u2014 CURRENT" : "") + ':</strong> ' + esc(sf.items.join("; ")) + '</div>' : "") +
      block("Reason for seeking treatment", s.reason) + block("Psychiatric history, symptoms and safety", s.psychiatric) + block("Current medications", a.meds.map(function (m) { return m.name + [m.dose, m.frequency].filter(Boolean).map(function (x) { return " " + x; }).join("") + (m.reason ? " \u2014 " + m.reason : ""); }).join("\n") || a.medStatus) +
      block("Allergies", s.allergies) + block("Medical history", s.medical) + block("Surgeries / hospitalizations", s.surgical) + block("Family history", s.family) + block("Substance use and social history", s.social) + block("Additional information", s.other);
  }

  var PI = { kind: "psych", render: render, collect: collect, toIntake: toIntake, applyToPatient: applyToPatient, summary: summary, safety: safety, detailHtml: detailHtml, FIELDS: FIELDS, OPTIONS: S, injectCss: injectCss, CSS: CSS, CRISIS: CRISIS, title: TITLE };
  if (typeof module !== "undefined" && module.exports) module.exports = PI; else root.PI = PI;
})(typeof self !== "undefined" ? self : this);
