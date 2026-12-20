// Psychiatric SOAP note templates (initial evaluation and follow-up), built from the clinic's
// Psychiatric SOAP Note and Psychiatric Follow-Up SOAP Note documents.
// Item types: c = select any, r = select one, t = text line, a = text box, g = table, sc = screening results.
// Chief complaint, HPI narrative, vital sign numbers, diagnosis codes and the final CPT stay in the
// encounter composer's own fields, so they are not repeated here.
(function (root) {
  "use strict";
  var L = function (s) { return s.split("|"); };
  var DENY = "Denies symptoms assessed", NA = "Not assessed";
  var sx = function (k, label, opts) { return ["c", k, label, L(DENY + "|" + opts + "|" + NA)]; };

  var INIT = [
    { id: "enc", part: "S", h: "Encounter details", items: [
      ["r", "modality", "Modality", L("In person|Video|Audio only")],
      ["c", "source", "Information source", L("Patient|Parent/guardian|Partner|Caregiver|Records|Other")],
      ["r", "reliability", "Reliability", L("Good|Fair|Limited|Undetermined")],
      ["t", "present", "Others present"]] },
    { id: "hpi", part: "S", h: "History of present illness", items: [
      ["r", "onset", "Onset", L("Acute|Gradual|Chronic|Episodic")],
      ["t", "duration", "Duration"],
      ["c", "course", "Course", L("Improving|Stable|Worsening|Fluctuating|New|Recurrent|Remission")],
      ["r", "severity", "Severity", L("Minimal|Mild|Moderate|Severe")],
      ["r", "frequency", "Frequency", L("Constant|Daily|Several times weekly|Intermittent|Situational")],
      ["c", "aggravating", "Aggravating factors", L("Work/school|Relationships|Family|Financial|Medical illness|Medication changes|Nonadherence|Substance use|Sleep|Trauma reminders|Grief|No identified trigger|Other")],
      ["c", "relieving", "Relieving factors", L("Medication|Therapy|Exercise|Support|Relaxation|Sleep|Removal of stressor|None identified|Other")]] },
    { id: "sx", part: "S", h: "Psychiatric symptom review", items: [
      sx("dep", "Depression", "Depressed mood|Anhedonia|Hopelessness|Helplessness|Worthlessness|Guilt|Low motivation|Fatigue|Tearfulness|Withdrawal|Poor concentration|Psychomotor slowing|Agitation|Appetite change|Sleep change|Passive death wish|Suicidal ideation"),
      ["t", "depD", "Depression details"],
      sx("anx", "Anxiety", "Excessive worry|Uncontrollable worry|Restlessness|Irritability|Muscle tension|Anticipatory anxiety|Panic|Palpitations|Dyspnea|Tremulousness|Social anxiety|Performance anxiety|Avoidance|Phobias|Separation anxiety"),
      ["t", "anxD", "Anxiety details"],
      sx("man", "Mania / hypomania", "Elevated/expansive mood|Irritability|Decreased need for sleep|Increased energy|Goal-directed activity|Grandiosity|Pressured speech|Racing thoughts|Flight of ideas|Distractibility|Spending|Hypersexuality|Risk-taking"),
      ["t", "manD", "Mania episode duration, impairment, hospitalization"],
      sx("psy", "Psychosis", "Auditory hallucinations|Visual|Tactile|Olfactory|Command hallucinations|Paranoia|Persecutory delusions|Grandiose delusions|Somatic delusions|Referential thinking|Thought insertion|Broadcasting|Disorganized thought/behavior|Negative symptoms"),
      ["t", "psyD", "Psychosis content, frequency, distress, insight and risk"],
      sx("adhd", "ADHD symptoms", "Inattention|Distractibility|Forgetfulness|Disorganization|Incomplete tasks|Poor time management|Loses items|Poor sustained attention|Procrastination|Impulsivity|Interrupting|Excessive talking|Fidgeting|Motor restlessness|Executive dysfunction"),
      ["r", "adhd12", "ADHD onset before 12", L("Yes|No|Uncertain|Not assessed")],
      ["c", "adhdSet", "ADHD settings", L("Home|Work|School|Social")],
      ["t", "adhdD", "ADHD details and collateral history"],
      sx("trauma", "Trauma/stressor symptoms", "Intrusions|Nightmares|Flashbacks|Avoidance|Hypervigilance|Startle|Numbing|Negative beliefs|Guilt|Dissociation|Depersonalization|Derealization"),
      ["t", "traumaD", "Trauma details, onset, impact"],
      sx("ocd", "Obsessive-compulsive symptoms", "Intrusive thoughts|Contamination|Checking|Washing|Counting|Ordering|Reassurance seeking|Mental rituals|Hoarding"),
      ["t", "ocdD", "OCD details, onset, impact"],
      sx("eat", "Eating symptoms", "Restriction|Binge eating|Vomiting|Laxative misuse|Excessive exercise|Body image concerns|Fear of weight gain|Loss of control"),
      ["t", "eatD", "Eating details, onset, impact"],
      sx("beh", "Behavior/personality symptoms", "Emotional dysregulation|Interpersonal instability|Fear of abandonment|Emptiness|Impulsivity|Anger|Aggression|Self-injury|Identity disturbance"),
      ["t", "behD", "Behavior details, onset, impact"],
      sx("cog", "Cognitive symptoms", "Short-term memory|Long-term memory|Word finding|Confusion|Disorientation|Executive dysfunction|Daily activity difficulties"),
      ["t", "cogD", "Cognitive details, onset, impact"]] },
    { id: "nv", part: "S", h: "Neurovegetative symptoms", items: [
      ["c", "sleep", "Sleep", L("Adequate|Improved|Poor|Unchanged|Initial insomnia|Middle insomnia|Early awakening|Hypersomnia|Nightmares|Nonrestorative|Decreased need|Daytime somnolence|Not assessed")],
      ["t", "sleepHrs", "Hours of sleep per night"],
      ["r", "appetite", "Appetite", L("Normal|Increased|Decreased|Variable|Not assessed")],
      ["r", "weight", "Weight", L("Stable|Increased|Decreased|Unknown")],
      ["t", "weightD", "Weight change and time frame"],
      ["r", "energy", "Energy", L("Normal|Improved|Decreased|Increased|Variable|Not assessed")],
      ["r", "libido", "Libido", L("Unchanged|Increased|Decreased|Not assessed")]] },
    { id: "med", part: "S", h: "Medication history", items: [
      ["r", "adh", "Adherence", L("Fully adherent by report|Occasional missed doses|Frequent missed doses|Self-discontinued|Different than prescribed|No psychiatric medications|Unknown")],
      ["c", "barriers", "Barriers", L("None reported|Cost|Forgetfulness|Side effects|Access|Transportation|Limited perceived benefit|Other")],
      ["r", "response", "Response", L("Significant|Partial|Minimal|None|Worsening|Too early")],
      ["c", "se", "Side effects", L("Denied|Sedation|Insomnia|Nausea|Vomiting|Diarrhea|Constipation|Dry mouth|Headache|Dizziness|Weight gain/loss|Appetite change|Sexual dysfunction|Emotional blunting|Tremor|Akathisia|EPS|Involuntary movements|Orthostasis|Palpitations|Sweating|Other|Not assessed")],
      ["t", "seD", "Side effect details"],
      ["g", "meds", "Medication response", ["Medication", "Dose/route", "Frequency", "Response"], 6],
      ["r", "recon", "Reconciliation", L("Completed|Partial|Deferred")]] },
    { id: "pph", part: "S", h: "Past psychiatric history", items: [
      ["c", "dx", "Prior diagnoses", L("MDD|Persistent depressive disorder|GAD|Panic|Social anxiety|Bipolar I|Bipolar II|ADHD|PTSD|OCD|Schizophrenia|Schizoaffective|Personality disorder|Eating disorder|SUD|Autism|Neurocognitive disorder|None reported|Other")],
      ["t", "dxD", "Diagnosis details"],
      ["c", "tx", "Prior treatment", L("Medication management|Individual/group/family therapy|Hospitalization|Residential|PHP|IOP|ECT|TMS|Ketamine/esketamine|Substance treatment|None reported")],
      ["g", "prior", "Prior psychiatric medications", ["Medication", "Dose/duration", "Response", "Reason stopped"], 6],
      ["r", "hosp", "Psychiatric hospitalizations", L("Denied|Reported|Unknown")],
      ["t", "hospD", "Hospitalization dates, circumstances, treatment"],
      ["r", "attempts", "Suicide attempts", L("Denied|Reported|Unknown")],
      ["t", "attemptsD", "Suicide attempt dates, circumstances, treatment"],
      ["r", "nssi", "Nonsuicidal self-injury", L("Denied|Reported|Unknown")],
      ["t", "nssiD", "Self-injury dates and circumstances"],
      ["r", "violence", "Aggression/violence", L("Denied|Reported|Unknown")],
      ["t", "violenceD", "Aggression or violence details"]] },
    { id: "mfs", part: "S", h: "Medical, family and social history", items: [
      ["c", "medhx", "Medical history", L("Hypertension|Diabetes|Dyslipidemia|Cardiovascular disease|Arrhythmia|Thyroid disorder|Obesity|OSA|Asthma/COPD|Seizures|TBI|Migraine|Chronic pain|Renal disease|Hepatic disease|Neurological disorder|GI disorder|Cancer|None reported|Other")],
      ["t", "medhxD", "Other medical history"],
      ["t", "surg", "Surgical history"],
      ["t", "pcp", "Primary care provider"],
      ["r", "algStatus", "Allergy status", L("No known drug allergies by report|Allergies reported|Unknown")],
      ["t", "alg", "Allergies and reactions"],
      ["c", "repro", "Reproductive considerations", L("Pregnant|Not pregnant by report|Pregnancy possible|Breastfeeding|Planning pregnancy|Contraception discussed|Not applicable|Not assessed")],
      ["c", "fam", "Family psychiatric history", L("Depression|Anxiety|Bipolar|ADHD|Psychosis|SUD|Suicide attempts|Death by suicide|Dementia|Sudden cardiac death|None reported|Unknown")],
      ["t", "famD", "Affected relatives and details"],
      ["r", "rel", "Relationship status", L("Single|Partnered/married|Separated|Divorced|Widowed|Other")],
      ["r", "living", "Living situation", L("Alone|Partner|Family|Roommates|Assisted living|Unstable housing|Other")],
      ["r", "employ", "Employment", L("Full-time|Part-time|Self-employed|Student|Unemployed|Retired|Disabled")],
      ["t", "edu", "Education and occupation"],
      ["c", "dev", "Development", L("No delays reported|Delays|Learning difficulties|Special education|Childhood behavioral concerns|Not assessed")],
      ["r", "support", "Support", L("Strong|Adequate|Limited|Absent")],
      ["c", "stress", "Stressors", L("Work|School|Financial|Relationship|Family|Housing|Legal|Medical|Bereavement|Caregiving|None reported|Other")],
      ["c", "trauma", "Trauma history", L("Childhood abuse/neglect|Physical abuse|Emotional abuse|Sexual abuse/assault|Domestic violence|Military trauma|Other|Denied|Deferred|Not assessed")],
      ["a", "socialN", "Social history narrative"]] },
    { id: "sub", part: "S", h: "Substance use", items: [
      ["g", "subs", "Substance use", ["Substance", "Status", "Amount/frequency"], ["Alcohol", "Nicotine", "Cannabis/THC", "Cocaine", "Methamphetamine", "Nonprescribed opioids", "Nonprescribed benzodiazepines", "Nonprescribed stimulants", "Hallucinogens", "Kratom", "Other"], ["", "Denied", "Past", "Current"]],
      ["t", "caffeine", "Caffeine and last use"],
      ["c", "subC", "Substance concerns", L("Tolerance|Withdrawal|Cravings|Loss of control|Overdose|Impairment|Prior treatment|Recovery|None reported")],
      ["t", "subD", "Substance details"]] },
    { id: "ros", part: "S", h: "Medical review of systems", items: [
      ["g", "ros", "Review of systems", ["System", "Finding"], ["Constitutional", "Eyes", "ENT", "Cardiovascular", "Respiratory", "GI", "GU", "Musculoskeletal", "Skin", "Neurological", "Endocrine", "Hematologic", "Allergic/immunologic"], ["", "Negative as assessed", "Positive", "Not assessed"]],
      ["t", "rosD", "Pertinent ROS findings"]] },
    { id: "fn", part: "S", h: "Functional status", items: [
      ["g", "fn", "Functional status", ["Domain", "Impairment"], ["Work", "School", "Social", "Relationships", "ADLs", "IADLs"], ["", "Intact", "Mild", "Moderate", "Severe"]],
      ["t", "fnD", "Changes and accommodations"]] },
    { id: "vs", part: "O", h: "Vital signs source", items: [
      ["r", "vsSrc", "Vital signs source", L("Clinic measured|Patient reported|Remote device|Not obtained")]] },
    { id: "mse", part: "O", h: "Mental status examination", items: [
      ["c", "app", "Appearance", L("Stated age|Younger|Older|Well groomed|Casual|Appropriate dress|Disheveled|Poor hygiene|Bizarre attire|Not assessed")],
      ["c", "beh", "Behavior", L("Cooperative|Pleasant|Engaged|Guarded|Withdrawn|Suspicious|Defensive|Irritable|Hostile|Agitated|Disinhibited|Uncooperative|Not assessed")],
      ["r", "eye", "Eye contact", L("Appropriate|Intermittent|Avoidant|Intense|Limited|Not assessed")],
      ["c", "pm", "Psychomotor", L("Normal|Agitation|Retardation|Restlessness|Fidgeting|Tremor|Akathisia|Involuntary movements|Catatonic features|Not assessed")],
      ["c", "gait", "Gait", L("Steady|Unsteady|Shuffling|Abnormal|Assistive device|Not assessed")],
      ["r", "rate", "Speech rate", L("Normal|Slow|Rapid|Pressured|Not assessed")],
      ["r", "vol", "Speech volume", L("Normal|Soft|Loud|Not assessed")],
      ["c", "qual", "Speech quality", L("Fluent|Clear|Spontaneous|Slurred|Monotone|Hesitant|Latency|Poverty|Mutism|Not assessed")],
      ["c", "mood", "Mood (reported)", L("Euthymic|Depressed|Anxious|Irritable|Angry|Elevated|Dysphoric|Expansive|Fearful|Other|Not assessed")],
      ["t", "moodWords", "Mood in patient\u2019s words"],
      ["r", "range", "Affect range", L("Full|Restricted|Blunted|Flat|Not assessed")],
      ["r", "stab", "Affect stability", L("Stable|Labile|Not assessed")],
      ["r", "cong", "Affect congruence", L("Congruent|Incongruent|Not assessed")],
      ["c", "aq", "Affect quality", L("Appropriate|Anxious|Tearful|Irritable|Euphoric|Dysphoric|Not assessed")],
      ["c", "tp", "Thought process", L("Linear|Logical|Coherent|Goal-directed|Circumstantial|Tangential|Flight of ideas|Loose associations|Blocking|Perseverative|Concrete|Disorganized|Incoherent|Not assessed")],
      ["c", "tc", "Thought content", L("No delusions elicited|Appropriate|Preoccupations|Rumination|Obsessions|Paranoia|Persecutory/grandiose/somatic delusions|Ideas of reference|Suicidal thoughts|Homicidal thoughts|Other|Not assessed")],
      ["c", "perc", "Perception", L("Denies hallucinations|Auditory|Visual|Tactile|Olfactory|Command|Illusions|Depersonalization|Derealization|Responding to internal stimuli|No response observed|Not assessed")]] },
    { id: "cog", part: "O", h: "Cognition, insight and judgment", items: [
      ["r", "loc", "Consciousness", L("Alert|Drowsy|Lethargic|Fluctuating|Altered|Not assessed")],
      ["c", "orient", "Orientation", L("Person|Place|Time|Situation|Disoriented|Not assessed")],
      ["r", "attn", "Attention", L("Intact|Mild impairment|Moderate impairment|Severe impairment|Distractible|Not assessed")],
      ["r", "imm", "Immediate recall", L("Intact|Impaired|Not assessed")],
      ["r", "recent", "Recent memory", L("Intact|Impaired|Not assessed")],
      ["r", "remote", "Remote memory", L("Intact|Impaired|Not assessed")],
      ["r", "fund", "Fund of knowledge", L("Appropriate to background|Limited|Not assessed")],
      ["r", "abst", "Abstract reasoning", L("Intact|Concrete|Impaired|Not assessed")],
      ["r", "insight", "Insight", L("Good|Fair|Limited|Poor|Absent|Not assessed")],
      ["r", "judg", "Judgment", L("Good|Fair|Limited|Poor|Impaired|Not assessed")],
      ["r", "impulse", "Impulse control", L("Intact|Fair|Limited|Poor|Not assessed")],
      ["a", "mseD", "Additional MSE findings"]] },
    { id: "pe", part: "O", h: "Focused physical examination", items: [
      ["c", "peGen", "General", L("No acute distress|Distressed|Well appearing|Ill appearing|Not assessed")],
      ["c", "peCv", "Cardiovascular", L("Regular rate/rhythm|Tachycardia|Bradycardia|Irregular|Not assessed")],
      ["c", "peResp", "Respiratory", L("Normal effort|Labored|No visible distress|Not assessed")],
      ["c", "peNeuro", "Neurological", L("No focal deficits on exam|Tremor|Rigidity|Bradykinesia|Abnormal movements|Gait disturbance|Focal deficit|Not assessed")],
      ["c", "peLim", "Exam limitations", L("Telehealth|Declined|Not indicated|Other")],
      ["t", "peD", "Additional physical findings"]] },
    { id: "scr", part: "O", h: "Screening instruments", items: [["sc", "screens", "Screening instruments"]] },
    { id: "lab", part: "O", h: "Laboratory review", items: [
      ["c", "labs", "Results", L("No new results|Prior results reviewed|New results reviewed|Abnormal results discussed|Monitoring indicated")],
      ["g", "labT", "Laboratory results", ["Test", "Result", "Date"], ["CBC", "CMP", "TSH/free T4", "Lipids", "HbA1c", "Lithium", "Valproate", "Carbamazepine", "UDS", "Pregnancy test", "ECG/QTc", "Other"]],
      ["t", "labD", "Clinical implications of results"]] },
    { id: "dxa", part: "A", h: "Diagnostic assessment", items: [
      ["r", "dxStatus", "Diagnostic status", L("Established|New|Provisional|Clarification needed")],
      ["r", "course", "Course", L("Stable|Improving|Partial response|Inadequately controlled|Worsening|Acute exacerbation|Partial remission|Full remission")],
      ["c", "ddx", "Differential considered", L("Mood|Bipolar|Anxiety|Trauma|Psychosis|Neurodevelopmental|Personality|Substance-induced|Medication-induced|Medical cause|Neurocognitive|Sleep-related|Adjustment|Other")],
      ["a", "ddxD", "Supporting and excluding findings"]] },
    { id: "form", part: "A", h: "Biopsychosocial formulation", items: [
      ["c", "pre", "Predisposing", L("Family/genetic|Childhood adversity|Developmental|Medical illness|Prior psychiatric illness|Other")],
      ["c", "prec", "Precipitating", L("Stress|Trauma|Relationship disruption|Medical illness|Substances|Medication changes|Sleep|Other")],
      ["c", "perp", "Perpetuating", L("Ongoing stress|Nonadherence|Maladaptive coping|Substances|Limited support|Sleep|Access barriers|Other")],
      ["c", "prot", "Protective", L("Support|Treatment engagement|Housing|Work/education|Future orientation|Coping|Spiritual/cultural beliefs|Responsibilities|Other")],
      ["a", "formD", "Integrated formulation"]] },
    { id: "safe", part: "A", h: "Safety and level of care", items: [
      ["c", "si", "Suicidal ideation", L("Denies current|Passive death wish|Active ideation|Method|Intent|Specific plan|Preparatory behavior|Undetermined")],
      ["a", "siD", "Ideation frequency, duration, controllability, changes"],
      ["r", "intent", "Intent", L("Denied|Present|Ambivalent|Unclear")],
      ["r", "plan", "Plan", L("Denied|Present|Unclear")],
      ["r", "means", "Access to lethal means", L("Denied|Present|Unknown")],
      ["c", "priorSB", "Prior suicidal behavior", L("None reported|Attempt|Interrupted attempt|Aborted attempt|Preparatory behavior|Unknown")],
      ["c", "nssiNow", "Nonsuicidal self-injury", L("Denied|Historical|Current|Unknown")],
      ["c", "vr", "Violence risk", L("Denies HI|HI present|Identified target|Intent|Plan|Means|Recent aggression|History of violence|Harm-related command hallucinations|Undetermined")],
      ["t", "vrD", "Violence risk details"],
      ["c", "rf", "Risk factors", L("Prior attempt|Recent hospitalization|Severe depression|Hopelessness|Psychosis|Impulsivity|Substance use/intoxication|Loss|Isolation|Pain|Lethal means|Disengagement|Agitation|Other")],
      ["c", "pf", "Protective factors", L("Reasons for living|Future goals|Support|Treatment engagement|Help seeking|Coping|Restricted means|Other")],
      ["r", "acuteSR", "Acute suicide risk", L("Low|Intermediate|High|Unable to determine")],
      ["r", "chronSR", "Chronic suicide risk", L("Low|Intermediate|High|Unable to determine")],
      ["r", "acuteVR", "Acute violence risk", L("Low|Intermediate|High|Unable to determine")],
      ["a", "riskD", "Individualized risk rationale and mitigation"],
      ["n", "Risk designation requires individualized clinical judgment, not a screening score or checklist alone."],
      ["c", "loc", "Level of care", L("Routine outpatient|Increased monitoring|IOP|PHP|Residential|Urgent crisis evaluation|ED evaluation|Inpatient evaluation")],
      ["a", "locD", "Rationale and disposition"]] },
    { id: "rx", part: "P", h: "Pharmacotherapy", items: [
      ["c", "action", "Medication action", L("Continue|Initiate|Increase|Decrease|Discontinue|Taper|Cross-taper|Augment|Change formulation|Reconcile|Not indicated|Declined|Defer")],
      ["g", "rxT", "Medication plan", ["Medication", "Action", "Dose/frequency", "Indication"], 5],
      ["a", "titr", "Titration or taper instructions"],
      ["a", "rationale", "Clinical rationale"],
      ["c", "edu", "Medication education", L("Indication|Benefits|Common effects|Serious effects|Boxed warning if applicable|Alternatives|Untreated illness risks|Interactions|Adherence|Discontinuation|Pregnancy/lactation|Driving/sedation|Alcohol/substances|Questions addressed|Understanding|Agreed|Declined")],
      ["t", "eduD", "Additional counseling"]] },
    { id: "mon", part: "P", h: "Medication-specific monitoring", items: [
      ["c", "monAP", "Antipsychotic monitoring", L("Weight/BMI|BP|Waist|Lipids|Glucose/A1c|AIMS|EPS/akathisia|Prolactin if indicated|ECG/QTc if indicated|Clozapine ANC as indicated")],
      ["c", "monMS", "Mood stabilizer monitoring", L("Lithium level|Renal|Thyroid|Calcium|Lithium toxicity education|Valproate level|CBC/platelets|Liver|Carbamazepine level|Sodium|Rash/SJS precautions|Reproductive risk|Interactions")],
      ["c", "monAD", "Antidepressant monitoring", L("Suicidality|Activation/mania|Serotonin syndrome|Discontinuation|Sexual effects|BP if indicated|Sodium if indicated")],
      ["c", "monCS", "Controlled medication monitoring", L("BP/HR|Weight/appetite|Sleep|Cardiac history|PDMP reviewed|Agreement reviewed|Misuse/diversion|UDS if indicated|Safe storage|Refill expectations|Dependence/withdrawal|Overdose counseling")],
      ["t", "monD", "Monitoring schedule and rationale"],
      ["c", "tests", "Testing ordered", L("CBC|CMP|BMP|TSH/free T4|Lipids|A1c|B12|Folate|Vitamin D|Ferritin/iron|Lithium|Valproate|Carbamazepine|UDS|Pregnancy|ECG|Sleep study|Neuropsychological testing|Other|None indicated")],
      ["t", "testsD", "Testing timing and indication"]] },
    { id: "ther", part: "P", h: "Psychotherapy and lifestyle", items: [
      ["c", "int", "Psychotherapy interventions", L("Supportive|CBT|DBT|Motivational interviewing|Solution-focused|Behavioral activation|Problem-solving|Mindfulness|Trauma-informed|Psychoeducation|Stress management|Relapse prevention|Coping skills|Sleep-focused|Family-focused|Referral|None provided")],
      ["t", "intMin", "Psychotherapy minutes and target symptoms"],
      ["a", "intD", "Specific interventions and response"],
      ["r", "part", "Participation", L("Engaged|Receptive|Minimally engaged|Guarded|Resistant|Other")],
      ["r", "prog", "Progress", L("Significant|Moderate|Minimal|None|Regression")],
      ["c", "life", "Lifestyle", L("Sleep hygiene|Consistent schedule|Exercise|Nutrition|Hydration|Reduce caffeine|Reduce/avoid alcohol|Substance reduction|Tobacco cessation|Relaxation|Mindfulness|Routine|Social engagement|Journaling|Behavioral activation|Other")]] },
    { id: "coord", part: "P", h: "Referrals, coordination and safety", items: [
      ["c", "ref", "Referrals", L("PCP|Psychiatrist|Psychologist|Therapist|SUD treatment|Neurology|Cardiology|Endocrinology|Sleep medicine|Neuropsychology|Social work|Case management|Community resources|Higher level of care|None")],
      ["c", "coord", "Care coordination", L("Collateral obtained|Records requested|Records reviewed|Release obtained|External clinician discussion|Family/caregiver involved with permission")],
      ["t", "coordD", "Coordination details"],
      ["c", "sp", "Safety planning", L("Plan developed|Plan reviewed|Warning signs|Coping strategies|Support persons|Crisis resources|Lethal means counseling|Medication storage|Emergency precautions|Increased monitoring|Support person involved|Crisis referral|Emergency transfer|Not indicated per assessment")],
      ["a", "spD", "Specific safety plan and disposition"],
      ["c", "res", "Resources discussed", L("988 crisis support|911 immediate danger|Nearest ED|Clinic for nonemergency worsening")],
      ["t", "prefs", "Patient treatment preferences"]] },
    { id: "goals", part: "P", h: "Treatment goals and follow-up", items: [
      ["g", "goals", "Treatment goals", ["Goal", "Target/measure", "Time frame"], ["Symptoms", "Function", "Sleep", "Adherence", "Safety", "Individualized"]],
      ["c", "sdm", "Shared decisions", L("Participated|Agreed|Reservations|Declined|Shared decision documented")],
      ["c", "early", "Earlier review if", L("Worsening symptoms|Adverse effects|New SI/HI|Mania|Psychosis|Functional decline|Other")],
      ["t", "instr", "Patient instructions"]] },
    { id: "mdm", part: "B", h: "Medical decision-making", items: [
      ["c", "mdmProb", "Problems addressed", L("Minor/self-limited|Stable chronic|Acute uncomplicated|Multiple stable chronic|Chronic exacerbation/progression|Undiagnosed uncertain prognosis|Acute systemic symptoms|Severe chronic exacerbation|Threat to life/bodily function")],
      ["c", "mdmData", "Data reviewed", L("Prior notes|External records|Labs|Diagnostic studies|Independent historian|Tests ordered|Independent interpretation of eligible tests|External clinician discussion")],
      ["c", "mdmRisk", "Management risk", L("Minimal|Low|Prescription management|Intensive toxicity monitoring|Hospitalization decision|Other")],
      ["a", "mdmD", "Supporting documentation"],
      ["c", "act", "Time activities", L("Preparation|Records/results review|History|Evaluation/exam|Counseling|Orders|Coordination|Documentation")],
      ["n", "Overall MDM, total minutes and the final CPT are recorded in the Coding assistant. Exclude separately billed psychotherapy from E/M time."],
      ["c", "attest", "Provider attestation", ["I attest that this documentation accurately reflects the history obtained, examination performed, clinical assessment, medical decision-making and treatment plan for this encounter. Selected findings represent information actually assessed, reported or observed."]]] }
  ];

  var FU = [
    { id: "enc", part: "S", h: "Encounter details", items: [
      ["r", "modality", "Modality", L("In person|Video|Audio only")],
      ["t", "tele", "Telehealth: patient location, consent, emergency contact"],
      ["c", "source", "Information source", L("Patient|Collateral|Records")],
      ["r", "reliability", "Reliability", L("Good|Fair|Limited")]] },
    { id: "int", part: "S", h: "Interval history and response", items: [
      ["c", "course", "Course", L("Improved|Stable|Worsened|Fluctuating|New symptoms|Remission")],
      ["r", "severity", "Severity", L("Minimal|Mild|Moderate|Severe")],
      ["r", "adh", "Adherence", L("Adherent|Missed doses|Stopped medication|Taking differently|Unknown")],
      ["r", "benefit", "Treatment response", L("Significant benefit|Partial benefit|No benefit|Too early to assess")],
      ["c", "events", "Interval events", L("No interval events reported|ED visit|Hospitalization|Medical change|New stressor")]] },
    { id: "med", part: "S", h: "Medication reconciliation", items: [
      ["r", "recon", "Reconciliation", L("Completed|Partial|Deferred")],
      ["g", "meds", "Medication response", ["Medication / dose / route", "Frequency", "Benefit / adherence", "Adverse effects"], 6],
      ["c", "se", "Adverse effects", L("No adverse effects reported|Sedation|Insomnia|GI upset|Headache|Dizziness|Weight change|Sexual dysfunction|Tremor|Akathisia|Abnormal movements|Other")],
      ["t", "seD", "Adherence barriers, allergies and medication changes"]] },
    { id: "sx", part: "S", h: "Psychiatric symptom review", items: [
      ["c", "dep", "Depression", L("Denied|Low mood|Anhedonia|Guilt|Hopelessness|Low energy|Poor concentration|Passive death wish|Not assessed")],
      ["c", "anx", "Anxiety", L("Denied|Worry|Restlessness|Panic|Avoidance|Social anxiety|Somatic anxiety|Not assessed")],
      ["c", "man", "Mania / hypomania", L("Denied|Elevated/irritable mood|Reduced need for sleep|Increased energy|Grandiosity|Racing thoughts|Impulsivity|Not assessed")],
      ["c", "psy", "Psychosis", L("Denied|Hallucinations|Paranoia|Delusions|Disorganization|Command hallucinations|Not assessed")],
      ["c", "adhd", "ADHD", L("Denied|Inattention|Distractibility|Disorganization|Forgetfulness|Hyperactivity|Impulsivity|Not assessed")],
      ["c", "trauma", "Trauma / OCD", L("Denied|Intrusions|Nightmares|Avoidance|Hypervigilance|Dissociation|Obsessions|Compulsions|Not assessed")],
      ["c", "sae", "Sleep, appetite, energy", L("Sleep adequate|Insomnia|Hypersomnia|Appetite increased|Appetite decreased|Energy low|Energy increased|Not assessed")],
      ["c", "func", "Functioning", L("Intact|Work/school impairment|Relationship impairment|ADL impairment|Social withdrawal|Not assessed")],
      ["t", "sleepHrs", "Hours of sleep per night"],
      ["t", "weightD", "Weight change"],
      ["t", "freq", "Symptom frequency and duration"],
      ["a", "sxD", "Pertinent positives, negatives and functional impact"]] },
    { id: "ims", part: "S", h: "Interval medical, social and substance history", items: [
      ["r", "imsStatus", "Interval history", L("Reviewed, unchanged by report|Changes noted|Not assessed")],
      ["c", "subs", "Substance use", L("Alcohol|Nicotine|Cannabis|Other substances|No use reported|Not assessed")],
      ["t", "subsD", "Amount, last use, medical changes, stressors and supports"],
      ["c", "ros", "Focused medical ROS", L("No symptoms in assessed systems|Cardiovascular|Respiratory|GI|Neurologic|Endocrine|Constitutional|Other|Not assessed")],
      ["t", "rosD", "Specific ROS findings"]] },
    { id: "vs", part: "O", h: "Vital signs source", items: [
      ["r", "vsSrc", "Vital signs source", L("Measured|Patient reported|Not obtained")]] },
    { id: "mse", part: "O", h: "Mental status examination", items: [
      ["c", "app", "Appearance", L("Well-groomed|Disheveled|Appropriate attire|Poor hygiene|Not observed")],
      ["c", "beh", "Behavior / eye contact", L("Cooperative|Guarded|Withdrawn|Agitated|Appropriate eye contact|Avoidant|Not assessed")],
      ["c", "motor", "Motor / gait", L("Normal observed activity|Restless|Slowed|Tremor|Akathisia|Abnormal movements|Gait abnormal|Not assessed")],
      ["c", "speech", "Speech", L("Normal rate/volume|Slow|Rapid|Pressured|Soft|Loud|Latency|Not assessed")],
      ["c", "mood", "Mood (reported)", L("Euthymic|Depressed|Anxious|Irritable|Elevated|Other|Not assessed")],
      ["c", "affect", "Affect", L("Full|Restricted|Blunted|Flat|Labile|Congruent|Incongruent|Not assessed")],
      ["c", "tp", "Thought process", L("Linear|Logical|Goal-directed|Circumstantial|Tangential|Loose associations|Blocking|Disorganized|Not assessed")],
      ["c", "tc", "Thought content / perception", L("No delusions elicited|Obsessions|Paranoia|Delusions|Hallucinations reported|Responding to internal stimuli observed|Not assessed")],
      ["c", "cog", "Cognition", L("Alert|Drowsy|Oriented to person|Place|Time|Situation|Attention impaired|Memory impaired|Not assessed")],
      ["r", "insight", "Insight", L("Good|Fair|Limited|Poor|Not assessed")],
      ["r", "judg", "Judgment", L("Good|Fair|Limited|Poor|Not assessed")],
      ["a", "mseD", "MSE narrative and examination limitations"]] },
    { id: "pe", part: "O", h: "Focused physical findings", items: [
      ["c", "pe", "Physical findings", L("No acute distress observed|Respiratory effort normal|Abnormal findings|Not assessed")],
      ["t", "peD", "Specific examination findings"]] },
    { id: "scr", part: "O", h: "Screening instruments", items: [["sc", "screens", "Screening instruments"]] },
    { id: "res", part: "O", h: "Monitoring results", items: [
      ["c", "resSt", "Results", L("Results reviewed|Pending|Abnormal results addressed|No new results|Not assessed")],
      ["g", "labT", "Diagnostic results", ["Test", "Current result / date", "Prior result / interpretation"], 4],
      ["t", "resD", "Clinical implications"]] },
    { id: "asmt", part: "A", h: "Assessment", items: [
      ["c", "status", "Status", L("Stable|Improving|Partial response|Exacerbation|Remission|Diagnostic clarification needed")],
      ["g", "dxT", "Diagnoses", ["Diagnosis", "Status / severity", "Clinical rationale"], 3]] },
    { id: "risk", part: "A", h: "Suicide, self-harm and violence risk", items: [
      ["c", "si", "Suicidal ideation", L("Current SI denied|Passive death wish|Active SI|Intent|Plan|Preparatory behavior|Unable to determine")],
      ["r", "nssi", "Nonsuicidal self-injury", L("NSSI denied|Historical NSSI|Current NSSI|Unknown")],
      ["r", "means", "Access to lethal means", L("Denied|Present|Unknown")],
      ["t", "siD", "Recent or past attempts and changes"],
      ["c", "vr", "Violence risk", L("HI denied|HI present|Target identified|Intent|Plan|Access to means|Recent aggression|Unable to determine")],
      ["t", "vrD", "Violence risk details and collateral"],
      ["c", "rf", "Risk factors", L("Prior attempt|Hopelessness|Psychosis|Substance use|Acute stress|Impulsivity|Isolation|Other")],
      ["c", "pf", "Protective factors", L("Support|Future orientation|Reasons for living|Treatment engagement|Coping skills|Means restriction")],
      ["r", "acuteSR", "Acute suicide risk", L("Low|Intermediate|High|Undetermined")],
      ["r", "chronSR", "Chronic suicide risk", L("Low|Intermediate|High|Undetermined")],
      ["r", "acuteVR", "Acute violence risk", L("Low|Intermediate|High|Undetermined")],
      ["a", "riskD", "Individualized risk rationale and mitigation"]] },
    { id: "rx", part: "P", h: "Medication management", items: [
      ["c", "action", "Medication action", L("Continue|Initiate|Increase|Decrease|Discontinue|Taper|Cross-taper|Augment|Defer|Patient declined")],
      ["g", "rxT", "Medication plan", ["Medication", "Action / dose / frequency", "Indication / instructions"], 4],
      ["a", "rationale", "Rationale, titration and alternatives"],
      ["c", "edu", "Education and shared decisions", L("Benefits|Risks/adverse effects|Alternatives|Interactions|Adherence|Boxed warning if applicable|Pregnancy/lactation if applicable|Patient questions addressed|Agreed|Declined")],
      ["t", "eduD", "Specific counseling"]] },
    { id: "mon", part: "P", h: "Medication-specific monitoring", items: [
      ["c", "monAP", "Antipsychotic monitoring", L("BMI/BP|A1c/glucose|Lipids|AIMS/EPS|ECG/QTc|ANC")],
      ["c", "monMS", "Mood stabilizer monitoring", L("Drug level|Renal|Thyroid|Calcium|CBC|LFTs|Sodium|Rash precautions")],
      ["c", "monAD", "Antidepressant monitoring", L("Activation|Suicidality|Serotonin toxicity|Withdrawal|BP")],
      ["c", "monCS", "Controlled medication monitoring", L("BP/HR|Weight/appetite|PDMP reviewed|Agreement|UDS|Diversion risk|Safe storage")],
      ["a", "monD", "Orders, monitoring interval and results follow-up"]] },
    { id: "coord", part: "P", h: "Coordination, safety and disposition", items: [
      ["c", "nonpharm", "Nonpharmacologic treatment and coordination", L("Sleep hygiene|Exercise|Nutrition|Substance reduction|Coping skills|Therapy referral|PCP|Specialist|Collateral|Records requested")],
      ["t", "coordD", "Referrals and care coordination"],
      ["c", "dispo", "Disposition", L("Outpatient appropriate|Closer monitoring|IOP/PHP|Urgent crisis evaluation|ED|Inpatient evaluation")],
      ["c", "safety", "Safety actions", L("Safety plan reviewed/developed|Means safety counseling|Support involved|988/911 precautions|Emergency transfer arranged")],
      ["a", "dispoD", "Specific disposition, safety actions and rationale"]] },
    { id: "ther", part: "P", h: "Psychotherapy", items: [
      ["c", "int", "Psychotherapy interventions", L("Supportive|CBT|DBT skills|MI|Behavioral activation|Problem solving|Other|Not provided")],
      ["t", "intMin", "Separate psychotherapy time (minutes)"],
      ["a", "intD", "Target symptoms, interventions, response and progress"]] },
    { id: "goals", part: "P", h: "Treatment goals and follow-up", items: [
      ["g", "goals", "Treatment goals", ["Goal", "Measurable target", "Review date"], 2],
      ["t", "early", "Earlier review if"],
      ["t", "instr", "Patient instructions and contingency plan"]] },
    { id: "mdm", part: "B", h: "Medical decision-making", items: [
      ["c", "mdmProb", "Problems addressed", L("Stable chronic illness|Multiple stable illnesses|Exacerbation|Uncertain prognosis|Severe exacerbation|Threat to life/function")],
      ["c", "mdmData", "Data reviewed", L("External notes|Tests reviewed|Tests ordered|Independent historian|Independent interpretation|External clinician discussion")],
      ["c", "mdmRisk", "Management risk", L("Minimal risk|Low risk|Prescription management|Intensive toxicity monitoring|Hospitalization decision")],
      ["a", "mdmD", "Supporting MDM rationale"],
      ["n", "Overall MDM, qualifying minutes and the final CPT are recorded in the Coding assistant. Verify actual service, time and payer requirements."],
      ["c", "attest", "Provider attestation", ["I attest that the selected findings and narrative accurately reflect the assessment and services performed."]]] }
  ];

  var TEMPLATES = { init: { name: "Psychiatric initial evaluation", sections: INIT }, fu: { name: "Psychiatric follow-up", sections: FU } };
  var PART_LABEL = { S: "Subjective", O: "Objective", A: "Assessment", P: "Plan", B: "Coding and attestation" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function rowsOf(it) { return Array.isArray(it[5 - 1]) ? it[4] : Array.from({ length: it[4] || 3 }, function () { return ""; }); }

  // ---------- Rendering (inside the encounter composer form) ----------
  function itemHtml(it, v) {
    var t = it[0], k = it[1], label = it[2], val = v[k];
    if (t === "n") return '<p class="psy-hint">' + esc(it[1]) + '</p>';
    if (t === "t") return '<label class="psy-line"><span>' + esc(label) + '</span><input name="psy_' + k + '" value="' + esc(val || "") + '" maxlength="600"></label>';
    if (t === "a") return '<label class="psy-line psy-area"><span>' + esc(label) + '</span><textarea name="psy_' + k + '" rows="2" maxlength="3000">' + esc(val || "") + '</textarea></label>';
    if (t === "c" || t === "r") {
      var sel = t === "c" ? (Array.isArray(val) ? val : []) : [val];
      return '<div class="psy-row"><span class="psy-lab">' + esc(label) + '</span><div class="psy-opts">' + it[3].map(function (o) {
        return '<label class="psy-opt"><input type="' + (t === "c" ? "checkbox" : "radio") + '" name="psy_' + k + '" value="' + esc(o) + '"' + (sel.indexOf(o) >= 0 ? " checked" : "") + (t === "r" ? ' data-psy-radio="1"' : "") + '><span>' + esc(o) + '</span></label>';
      }).join("") + '</div></div>';
    }
    if (t === "g") {
      var cols = it[3], rows = rowsOf(it), choice = it[5], g = val || {};
      return '<div class="psy-grid-wrap"><span class="psy-lab">' + esc(label) + '</span><table class="psy-grid"><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join("") + '</tr></thead><tbody>' + rows.map(function (r, i) {
        return '<tr>' + cols.map(function (c, j) {
          var key = i + "_" + j, cell = g[key] != null ? g[key] : (j === 0 && r ? r : "");
          if (j === 0 && r) return '<th scope="row">' + esc(r) + '</th>';
          if (choice && j === 1) return '<td><select name="psyg_' + k + '_' + key + '">' + choice.map(function (o) { return '<option' + (o === cell ? " selected" : "") + '>' + esc(o) + '</option>'; }).join("") + '</select></td>';
          return '<td><input name="psyg_' + k + '_' + key + '" value="' + esc(cell) + '" maxlength="200" aria-label="' + esc(c + (r ? " " + r : " row " + (i + 1))) + '"></td>';
        }).join("") + '</tr>';
      }).join("") + '</tbody></table></div>';
    }
    if (t === "sc") {
      var list = Array.isArray(val) ? val : [], n = Math.max(list.length + 1, 3);
      return '<div class="psy-grid-wrap"><p class="psy-hint">Only the tool, the score and its interpretation go into the note. Import results completed in the chart, or type others (MDQ, PCL-5, AIMS, MoCA…).</p><table class="psy-grid"><thead><tr><th>Tool</th><th>Score</th><th>Interpretation</th></tr></thead><tbody>' +
        Array.from({ length: n }, function (_, i) { var r = list[i] || {}; return '<tr><td><input name="psys_' + i + '_tool" value="' + esc(r.tool || "") + '" maxlength="80" aria-label="Screening tool"></td><td><input name="psys_' + i + '_score" value="' + esc(r.score || "") + '" maxlength="40" aria-label="Score"></td><td><input name="psys_' + i + '_interp" value="' + esc(r.interp || "") + '" maxlength="160" aria-label="Interpretation"></td></tr>'; }).join("") + '</tbody></table></div>';
    }
    return "";
  }
  function filledCount(sec, v) { return sec.items.filter(function (it) { var x = v[it[1]]; return it[0] !== "n" && (Array.isArray(x) ? x.length : x && typeof x === "object" ? Object.keys(x).some(function (q) { return x[q] && !/^\d+_0$/.test(q); }) : !!x); }).length; }
  function render(psy, open) {
    var tpl = TEMPLATES[psy && psy.tpl]; if (!tpl) return "";
    var v = psy.v || {}, last = "";
    return tpl.sections.map(function (sec) {
      var head = sec.part !== last ? '<h3 class="psy-part"><span class="soap-letter">' + (sec.part === "B" ? "$" : sec.part) + '</span>' + esc(PART_LABEL[sec.part]) + '</h3>' : ""; last = sec.part;
      var c = filledCount(sec, v);
      return head + '<details class="psy-sec" data-psy-sec="' + sec.id + '"' + (open && open[sec.id] ? " open" : "") + '><summary>' + esc(sec.h) + '<span class="muted"> ' + (c ? c + " documented" : "") + '</span></summary><div class="psy-body">' + sec.items.map(function (it) { return itemHtml(it, v); }).join("") + '</div></details>';
    }).join("");
  }

  // ---------- Capture ----------
  function capture(form, psy) {
    var tpl = TEMPLATES[psy && psy.tpl]; if (!tpl) return;
    var v = psy.v = psy.v || {};
    tpl.sections.forEach(function (sec) {
      sec.items.forEach(function (it) {
        var t = it[0], k = it[1];
        if (t === "c") v[k] = Array.prototype.map.call(form.querySelectorAll('[name="psy_' + k + '"]:checked'), function (e) { return e.value; });
        else if (t === "r") { var e = form.querySelector('[name="psy_' + k + '"]:checked'); v[k] = e ? e.value : ""; }
        else if (t === "t" || t === "a") { var x = form.querySelector('[name="psy_' + k + '"]'); if (x) v[k] = x.value; }
        else if (t === "g") { var g = {}; Array.prototype.forEach.call(form.querySelectorAll('[name^="psyg_' + k + '_"]'), function (e) { if (e.value.trim()) g[e.name.slice(("psyg_" + k + "_").length)] = e.value.trim(); }); v[k] = g; }
        else if (t === "sc") { var out = []; for (var i = 0; ; i++) { var tl = form.querySelector('[name="psys_' + i + '_tool"]'); if (!tl) break; var r = { tool: tl.value.trim(), score: form.querySelector('[name="psys_' + i + '_score"]').value.trim(), interp: form.querySelector('[name="psys_' + i + '_interp"]').value.trim() }; if (r.tool || r.score || r.interp) out.push(r); } v[k] = out; }
      });
    });
  }

  // ---------- Note text ----------
  function clean(s) { return String(s || "").trim().replace(/\s*\n\s*/g, " "); }
  function itemText(it, v) {
    var t = it[0], k = it[1], label = it[2], x = v[k];
    if (t === "c") return Array.isArray(x) && x.length ? (k === "attest" ? "Provider attestation: " + x[0] : label + ": " + x.join(", ")) : "";
    if (t === "r" || t === "t" || t === "a") return clean(x) ? label + ": " + clean(x) : "";
    if (t === "g") {
      var cols = it[3], rows = rowsOf(it), g = x || {}, lines = [];
      rows.forEach(function (r, i) {
        var cells = cols.map(function (c, j) { return j === 0 && r ? r : (g[i + "_" + j] || ""); });
        if (!cells.slice(r || k === "meds" ? 1 : 0).some(Boolean)) return;
        lines.push("- " + cells.map(function (c, j) { return c && j > 0 && cols[j] ? cols[j] + " " + c : c; }).filter(Boolean).join(" \u00b7 "));
      });
      return lines.length ? label + ":\n" + lines.join("\n") : "";
    }
    if (t === "sc") return (Array.isArray(x) ? x : []).map(function (r) { return [r.tool || "Screening", r.score].filter(Boolean).join(": ") + (r.interp ? " \u2014 " + r.interp : ""); }).join("\n");
    return "";
  }
  function text(psy, part) {
    var tpl = TEMPLATES[psy && psy.tpl]; if (!tpl) return "";
    var v = psy.v || {};
    return tpl.sections.filter(function (s) { return s.part === part; }).map(function (sec) {
      var body = sec.items.map(function (it) { return itemText(it, v); }).filter(Boolean);
      if (!body.length) return "";
      if (sec.id === "vs" || sec.id === "enc") return body.join("\n");
      return sec.h + ":\n" + body.join("\n");
    }).filter(Boolean).join("\n");
  }
  function documented(psy) { var tpl = TEMPLATES[psy && psy.tpl]; if (!tpl) return 0; return tpl.sections.reduce(function (a, s) { return a + filledCount(s, psy.v || {}); }, 0); }

  // ---------- Prefill from the patient's psychiatric intake ----------
  var MAP = {
    dep: { "Sad or depressed": "Depressed mood", "Loss of interest or pleasure": "Anhedonia", "Hopelessness": "Hopelessness", "Guilt or worthlessness": ["Guilt", "Worthlessness"], "Low energy or motivation": ["Low motivation", "Fatigue"], "Frequent crying": "Tearfulness", "Social withdrawal": "Withdrawal" },
    anx: { "Excessive worry": "Excessive worry", "Difficulty controlling worry": "Uncontrollable worry", "Panic attacks": "Panic", "Restlessness": "Restlessness", "Fear of social situations": "Social anxiety", "Avoidance": "Avoidance", "Fear of leaving home": "Phobias" },
    adhd: { "Difficulty concentrating": "Poor sustained attention", "Easily distracted": "Distractibility", "Forgetfulness": "Forgetfulness", "Difficulty completing tasks": "Incomplete tasks", "Poor organization": "Disorganization", "Impulsivity": "Impulsivity", "Hyperactivity": "Motor restlessness", "Procrastination": "Procrastination" },
    man: { "Unusually elevated or irritable mood": "Elevated/expansive mood", "Decreased need for sleep without fatigue": "Decreased need for sleep", "Increased energy or activity": "Increased energy", "Talking more or faster": "Pressured speech", "Unusually increased confidence": "Grandiosity", "Excessive spending or risky behavior": ["Spending", "Risk-taking"], "Unusually increased productivity": "Goal-directed activity" },
    trauma: { "Disturbing memories": "Intrusions", "Nightmares": "Nightmares", "Flashbacks": "Flashbacks", "Avoidance of reminders": "Avoidance", "Constantly on guard": "Hypervigilance", "Easily startled": "Startle", "Emotional numbness": "Numbing", "Feeling disconnected from self or surroundings": "Dissociation" },
    ocd: { "Unwanted repetitive thoughts": "Intrusive thoughts", "Intrusive thoughts": "Intrusive thoughts", "Excessive checking": "Checking", "Excessive cleaning or handwashing": "Washing", "Repetitive rituals": "Mental rituals", "Need for order or symmetry": "Ordering" },
    psy: { "Hearing voices or sounds others do not hear": "Auditory hallucinations", "Seeing things others do not see": "Visual", "Feeling watched or followed": "Paranoia", "Difficulty organizing thoughts": "Disorganized thought/behavior" },
    beh: { "Anger or aggression": "Anger", "Difficulty controlling emotions": "Emotional dysregulation", "Mood swings": "Emotional dysregulation" }
  };
  var GROUP_OF = { mood: ["dep", "beh"], anxiety: ["anx"], attention: ["adhd"], elevated: ["man"], trauma: ["trauma"], ocd: ["ocd"], perception: ["psy"], otherSx: ["beh"] };
  var DETAIL_OF = { mood: "depD", anxiety: "anxD", attention: "adhdD", elevated: "manD", trauma: "traumaD", ocd: "ocdD", perception: "psyD" };
  function add(v, k, vals) { v[k] = v[k] || []; [].concat(vals).forEach(function (x) { if (x && v[k].indexOf(x) < 0) v[k].push(x); }); }
  function mapList(list, table) { var out = []; (list || []).forEach(function (x) { var m = table[x]; if (m) out = out.concat(m); }); return out; }

  // chart: {meds:[{name,strength,dose,route,frequency}], allergies, pcp, screens:[{tool,score,interp}]}
  function prefill(tplId, intake, chart) {
    var v = {}, a = intake && intake.pi, when = intake ? " (patient reported on intake" + (intake.at ? " " + String(intake.at).slice(0, 10) : "") + ")" : "", filled = [];
    chart = chart || {};
    var meds = chart.meds || [];
    // Names only: doses and the full list print from the chart's medication reconciliation.
    if (meds.length) { var g = {}; meds.slice(0, 6).forEach(function (m, i) { g[i + "_0"] = m.name || ""; }); v.meds = g; filled.push("current medication names"); }
    if (chart.screens && chart.screens.length) { v.screens = chart.screens.slice(); filled.push("screening results"); }
    if (!a) return { v: v, filled: filled };
    var Y = function (x) { return x === "Yes"; };
    if (tplId === "init") {
      v.duration = a.onset ? "Began " + a.onset.charAt(0).toLowerCase() + a.onset.slice(1) + when : "";
      v.severity = { Mild: "Mild", Moderate: "Moderate", Severe: "Severe", "Extremely severe": "Severe" }[a.severity] || "";
      v.source = ["Patient"];
      var sx = a.symptoms || {};
      Object.keys(GROUP_OF).forEach(function (grp) {
        var list = sx[grp] || []; if (!list.length) return;
        GROUP_OF[grp].forEach(function (k) { var m = mapList(list, MAP[k] || {}); if (m.length) add(v, k, m); });
        var dk = DETAIL_OF[grp]; if (dk) v[dk] = "Endorsed on intake: " + list.join(", ").toLowerCase() + ".";
      });
      var other = (sx.otherSx || []).filter(function (x) { return !MAP.beh[x]; });
      if (other.length || a.sxOther) v.behD = ["Other concerns on intake: " + other.join(", ").toLowerCase(), a.sxOther].filter(function (x) { return x && !/: $/.test(x); }).join(". ");
      if ((sx.otherSx || []).indexOf("Disordered eating") >= 0) v.eatD = "Disordered eating endorsed on intake; assess details.";
      if ((sx.otherSx || []).indexOf("Memory difficulties") >= 0) v.cogD = "Memory difficulties endorsed on intake; assess details.";
      add(v, "sleep", mapList(a.sleep, { "Difficulty falling asleep": "Initial insomnia", "Difficulty staying asleep": "Middle insomnia", "Waking too early": "Early awakening", "Excessive sleeping": "Hypersomnia", "Daytime fatigue": "Daytime somnolence", "Nightmares": "Nightmares", "No sleep concerns": "Adequate" }));
      if (!v.sleep.length) delete v.sleep;
      if (a.sleepHours) v.sleepHrs = a.sleepHours;
      if (a.appetite) v.appetite = a.appetite;
      v.weight = { No: "Stable", "Weight gain": "Increased", "Weight loss": "Decreased" }[a.weightChange] || "";
      if (a.weightChangeLbs) v.weightD = a.weightChangeLbs;
      if (a.adherence === "Yes") v.adh = "Fully adherent by report";
      if (a.medStatus && /No current/.test(a.medStatus)) v.adh = "No psychiatric medications";
      if (a.sideEffects === "Yes") v.seD = "Reported on intake: " + (a.sideEffectsDesc || "side effects (details not given)");
      if (a.sideEffects === "No") v.se = ["Denied"];
      if ((a.priorMeds || []).length) { var pg = {}; a.priorMeds.slice(0, 6).forEach(function (m, i) { pg[i + "_0"] = m.name; if (m.helpful) pg[i + "_2"] = { Yes: "Helpful", Somewhat: "Somewhat helpful", No: "Not helpful" }[m.helpful] || m.helpful; if (m.notes) pg[i + "_3"] = m.notes; }); v.prior = pg; }
      var dxMap = { "Depression": "MDD", "Generalized anxiety disorder": "GAD", "Panic disorder": "Panic", "ADHD/ADD": "ADHD", "PTSD": "PTSD", "OCD": "OCD", "Personality disorder": "Personality disorder", "Autism spectrum disorder": "Autism", "Eating disorder": "Eating disorder", "Substance use disorder": "SUD", "No previous diagnosis": "None reported" };
      add(v, "dx", mapList(a.priorDx, dxMap));
      var unmapped = (a.priorDx || []).filter(function (x) { return !dxMap[x]; });
      if ((a.priorDx || []).length) v.dxD = "Reported on intake: " + a.priorDx.join(", ") + (a.priorDxOther ? " (" + a.priorDxOther + ")" : "") + (a.prevProvider ? ". Prior provider: " + a.prevProvider : "") + (unmapped.length ? ". Clarify: " + unmapped.join(", ") : "");
      if (!v.dx.length) delete v.dx;
      add(v, "tx", mapList(a.priorTx, { "ECT": "ECT", "TMS": "TMS", "Ketamine or esketamine": "Ketamine/esketamine", "Intensive outpatient (IOP)": "IOP", "Partial hospitalization (PHP)": "PHP", "Residential treatment": "Residential", "Substance use rehabilitation": "Substance treatment" }));
      if (Y(a.therapyNow)) add(v, "tx", "Individual/group/family therapy");
      if (Y(a.hospitalized)) add(v, "tx", "Hospitalization");
      if (!v.tx.length && (a.priorTx || []).indexOf("None") >= 0 && a.txEver === "No") v.tx = ["None reported"];
      if (!v.tx.length) delete v.tx;
      v.hosp = Y(a.hospitalized) ? "Reported" : a.hospitalized === "No" ? "Denied" : "";
      if (a.hospDetails) v.hospD = a.hospDetails;
      v.attempts = Y(a.attemptEver) ? "Reported" : a.attemptEver === "No" ? "Denied" : "";
      if (a.attemptWhen) v.attemptsD = a.attemptWhen;
      v.nssi = Y(a.selfHarmEver) ? "Reported" : a.selfHarmEver === "No" ? "Denied" : "";
      add(v, "medhx", mapList(a.medical, { "High blood pressure": "Hypertension", "Diabetes": "Diabetes", "High cholesterol": "Dyslipidemia", "Heart disease": "Cardiovascular disease", "Abnormal heart rhythm": "Arrhythmia", "Thyroid disorder": "Thyroid disorder", "Asthma or chronic lung disease": "Asthma/COPD", "Sleep apnea": "OSA", "Kidney disease": "Renal disease", "Liver disease": "Hepatic disease", "Seizures or epilepsy": "Seizures", "Traumatic brain injury or concussion": "TBI", "Migraines": "Migraine", "Chronic pain": "Chronic pain", "Gastrointestinal disorder": "GI disorder", "Cancer": "Cancer", "Neurological disorder": "Neurological disorder", "No significant medical history": "None reported", "Stroke": "Other", "Autoimmune disorder": "Other", "Other": "Other" }));
      if (!v.medhx.length) delete v.medhx;
      var medOther = (a.medical || []).filter(function (x) { return ["Stroke", "Autoimmune disorder"].indexOf(x) >= 0; }).concat(a.medicalOther ? [a.medicalOther] : []);
      if (medOther.length || Y(a.cardiac)) v.medhxD = medOther.join(", ") + (Y(a.cardiac) ? (medOther.length ? "; " : "") + "cardiac history reported on intake" : "");
      if (a.surgeryDetails) v.surg = a.surgeryDetails; else if (a.surgeries === "No") v.surg = "None reported";
      if (chart.pcp) v.pcp = chart.pcp;
      if ((a.allergyRows || []).length) { v.algStatus = "Allergies reported"; v.alg = a.allergyRows.map(function (r) { return r.substance + (r.reaction ? " (" + r.reaction + ")" : ""); }).join("; "); }
      else if (a.allergyStatus && /No known/.test(a.allergyStatus)) v.algStatus = "No known drug allergies by report";
      var rp = []; if (Y(a.pregnant)) rp.push("Pregnant"); else if (a.pregnant === "No") rp.push("Not pregnant by report"); else if (a.pregnant === "Not applicable") rp.push("Not applicable"); if (Y(a.breastfeeding)) rp.push("Breastfeeding"); if (Y(a.planPregnancy)) rp.push("Planning pregnancy"); if (rp.length) v.repro = rp;
      var famYes = Object.keys(a.family || {}).filter(function (k) { return a.family[k] === "Yes"; });
      add(v, "fam", mapList(famYes, { "Depression": "Depression", "Anxiety": "Anxiety", "Bipolar disorder": "Bipolar", "ADHD": "ADHD", "Schizophrenia or psychosis": "Psychosis", "Substance use disorder": "SUD", "Suicide attempt or death by suicide": "Suicide attempts", "Dementia": "Dementia", "Sudden or unexplained cardiac death": "Sudden cardiac death" }));
      if (!v.fam.length) { if (Object.keys(a.family || {}).length && famYes.length === 0 && Object.keys(a.family).every(function (k) { return a.family[k] === "No"; })) v.fam = ["None reported"]; else delete v.fam; }
      if (a.familyWho || famYes.indexOf("Suicide attempt or death by suicide") >= 0) v.famD = [a.familyWho, famYes.indexOf("Suicide attempt or death by suicide") >= 0 ? "Suicide attempt or death by suicide in family; clarify which" : ""].filter(Boolean).join(". ");
      v.rel = { "Married/partnered": "Partnered/married" }[a.relationship] || a.relationship || "";
      v.living = { "With spouse or partner": "Partner", "With family": "Family", "With roommates": "Roommates" }[a.living] || a.living || "";
      v.employ = a.employment || "";
      v.edu = [a.education, a.occupation].filter(Boolean).join("; ");
      var dv = []; if (a.development === "No") dv.push("No delays reported"); if (Y(a.development)) dv.push("Delays"); if (Y(a.specialEd)) dv.push("Special education"); if (dv.length) v.dev = dv;
      v.support = { Yes: "Adequate", Limited: "Limited", No: "Absent" }[a.support] || "";
      add(v, "stress", mapList(a.stressors, { "Financial": "Financial", "Employment": "Work", "Academic": "School", "Relationship": "Relationship", "Family conflict": "Family", "Housing": "Housing", "Legal": "Legal", "Grief or loss": "Bereavement", "Caregiver responsibilities": "Caregiving", "Medical": "Medical", "Other": "Other" }));
      if (!v.stress.length) delete v.stress;
      add(v, "trauma", mapList(a.trauma, { "Childhood abuse or neglect": "Childhood abuse/neglect", "Physical abuse": "Physical abuse", "Emotional abuse": "Emotional abuse", "Sexual abuse or assault": "Sexual abuse/assault", "Domestic violence": "Domestic violence", "Military-related trauma": "Military trauma", "Serious accident or injury": "Other", "Unexpected or traumatic loss": "Other", "Other trauma": "Other", "None": "Denied", "Prefer to discuss privately": "Deferred" }));
      if (!v.trauma.length) delete v.trauma;
      var soc = [a.stressorsOther && "Other stressors: " + a.stressorsOther, Y(a.dependents) && "Has dependents", a.feelSafe && a.feelSafe !== "Yes" && "Feels safe at home and in relationships: " + a.feelSafe.toLowerCase()].filter(Boolean);
      if (soc.length) v.socialN = soc.join(". ") + "." + when;
      var sg = {}, rowsS = ["Alcohol", "Nicotine", "Cannabis/THC", "Cocaine", "Methamphetamine", "Nonprescribed opioids", "Nonprescribed benzodiazepines", "Nonprescribed stimulants", "Hallucinogens", "Kratom", "Other"];
      if (a.alcohol) { sg["0_1"] = a.alcohol === "Never" ? "Denied" : "Current"; if (a.alcohol !== "Never") sg["0_2"] = [a.alcohol, a.drinks && a.drinks + " drinks"].filter(Boolean).join(", "); }
      if ((a.nicotine || []).length) { var nic = a.nicotine; sg["1_1"] = nic.indexOf("Never used") >= 0 ? "Denied" : nic.some(function (x) { return /^Current|Smokeless/.test(x); }) ? "Current" : "Past"; var nd = nic.filter(function (x) { return x !== "Never used"; }).join(", "); if (nd || a.nicotineAmt) sg["1_2"] = [nd, a.nicotineAmt].filter(Boolean).join("; "); }
      var subMap = { "Marijuana/THC": 2, "Cocaine": 3, "Methamphetamine": 4, "Nonprescribed opioids": 5, "Nonprescribed benzodiazepines": 6, "Nonprescribed stimulants": 7, "Hallucinogens": 8, "Kratom": 9, "Other substances": 10 };
      Object.keys(a.substances || {}).forEach(function (s) { var r = subMap[s]; if (r == null) return; sg[r + "_1"] = { Never: "Denied", Past: "Past", Current: "Current" }[a.substances[s]] || ""; });
      if (Object.keys(sg).length) v.subs = sg;
      if (a.caffeine) v.caffeine = a.caffeine;
      if (Y(a.withdrawal)) v.subC = ["Withdrawal"];
      var sd = [a.substanceDetails, Y(a.withdrawal) && a.withdrawalDesc && "Withdrawal: " + a.withdrawalDesc].filter(Boolean); if (sd.length) v.subD = sd.join(". ");
      var fg = {}, fmap = { "Work or school": [0, 1], "Social activities": [2], "Relationships": [3], "Personal hygiene and self-care": [4], "Household responsibilities": [5] }, fval = { None: "Intact", Mild: "Mild", Moderate: "Moderate", Severe: "Severe" };
      Object.keys(a.functioning || {}).forEach(function (d) { (fmap[d] || []).forEach(function (r) { fg[r + "_1"] = fval[a.functioning[d]] || ""; }); });
      if (Object.keys(fg).length) v.fn = fg;
      var fother = ["Sleep", "Concentration"].filter(function (d) { return a.functioning && a.functioning[d] && a.functioning[d] !== "None"; }).map(function (d) { return d + " impairment: " + a.functioning[d].toLowerCase(); });
      if (fother.length) v.fnD = fother.join("; ");
      // Safety: record what the patient reported; the clinician completes the risk assessment.
      var sf = intake.safety || {};
      var said = [["siEver", "lifetime suicidal thoughts"], ["siMonth", "suicidal thoughts or wish to be dead in past month"], ["siNow", "current suicidal thoughts"], ["siPlan", "current plan or intent"], ["selfHarmNow", "current thoughts of self-harm"]].map(function (q) { return a[q[0]] ? q[1] + ": " + a[q[0]].toLowerCase() : ""; }).filter(Boolean);
      if (said.length) v.siD = "Intake responses" + when + ": " + said.join("; ") + ". Clinician assessment required.";
      v.means = { Yes: "Present", No: "Denied", "Prefer to discuss privately": "Unknown" }[a.firearms] || "";
      var psb = []; if (Y(a.attemptEver)) psb.push("Attempt"); else if (a.attemptEver === "No") psb.push("None reported"); if (psb.length) v.priorSB = psb;
      var ns = []; if (Y(a.selfHarmNow)) ns.push("Current"); if (Y(a.selfHarmEver)) ns.push("Historical"); if (!ns.length && a.selfHarmEver === "No" && a.selfHarmNow === "No") ns.push("Denied"); if (ns.length) v.nssiNow = ns;
      var hi = [a.hiEver && "lifetime thoughts of harming others: " + a.hiEver.toLowerCase(), a.hiNow && "current thoughts of harming others: " + a.hiNow.toLowerCase()].filter(Boolean);
      if (hi.length) v.vrD = "Intake responses: " + hi.join("; ") + ".";
      if (a.protective) v.riskD = "Protective factors in patient\u2019s words: " + a.protective;
      if (sf.flag) add(v, "rf", Y(a.attemptEver) ? ["Prior attempt"] : []);
      var pr = [(a.prefs || []).join(", "), Y(a.medConcerns) && a.medConcernsDesc && "Medication concerns: " + a.medConcernsDesc, a.avoid && "Prefers to avoid: " + a.avoid, a.goals && "Goals: " + a.goals].filter(Boolean);
      if (pr.length) v.prefs = pr.join(". ");
      filled.push("psychiatric intake");
    }
    Object.keys(v).forEach(function (k) { if (v[k] === "" || (Array.isArray(v[k]) && !v[k].length)) delete v[k]; });
    return { v: v, filled: filled };
  }

  var CSS = ".psy-note .psy-part{display:flex;align-items:center;gap:8px;margin:18px 0 8px;font-size:15px}.psy-note .psy-part .soap-letter{width:24px;height:24px;font-size:13px}" +
    ".psy-sec{border:1px solid #d7e1e7;border-radius:10px;margin:6px 0;background:#fbfcfd}.psy-sec>summary{cursor:pointer;padding:10px 14px;font-weight:650;list-style:none}.psy-sec>summary::-webkit-details-marker{display:none}.psy-sec>summary::before{content:'\\25B8';display:inline-block;margin-right:8px;transition:transform .15s}.psy-sec[open]>summary::before{transform:rotate(90deg)}" +
    ".psy-body{padding:4px 14px 14px;display:grid;gap:10px}.psy-row{display:grid;grid-template-columns:minmax(120px,190px) 1fr;gap:10px;align-items:start}.psy-lab{font-size:13px;font-weight:600;color:#33454f;padding-top:4px}" +
    ".psy-opts{display:flex;flex-wrap:wrap;gap:5px}.psy-opt{display:inline-flex}.psy-opt input{position:absolute;opacity:0;pointer-events:none}.psy-opt span{border:1px solid #c9d6dd;border-radius:999px;padding:3px 10px;font-size:12.5px;cursor:pointer;background:#fff;user-select:none}.psy-opt input:checked+span{background:#0f5f73;border-color:#0f5f73;color:#fff}.psy-opt input:focus-visible+span{outline:2px solid #2d8fb0;outline-offset:1px}" +
    ".psy-line{display:grid;grid-template-columns:minmax(120px,190px) 1fr;gap:10px;align-items:center}.psy-line span{font-size:13px;font-weight:600;color:#33454f}.psy-line input,.psy-line textarea,.psy-grid input,.psy-grid select{width:100%;border:1px solid #c9d6dd;border-radius:7px;padding:6px 8px;font:inherit;font-size:13px;background:#fff}.psy-area{align-items:start}" +
    ".psy-grid-wrap{overflow-x:auto}.psy-grid{border-collapse:collapse;width:100%;margin-top:4px;font-size:13px}.psy-grid th,.psy-grid td{border:1px solid #dde5ea;padding:3px 5px;text-align:left}.psy-grid thead th{background:#eef3f6;font-weight:600}.psy-grid tbody th{font-weight:500;white-space:nowrap;background:#f6f9fa}.psy-hint{margin:0;font-size:12.5px;color:#5c6f79}" +
    ".psy-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0 6px}@media(max-width:640px){.psy-row,.psy-line{grid-template-columns:1fr}}";

  var PN = { TEMPLATES: TEMPLATES, render: render, capture: capture, text: text, prefill: prefill, documented: documented, CSS: CSS };
  if (typeof module !== "undefined" && module.exports) module.exports = PN; else root.PN = PN;
})(typeof self !== "undefined" ? self : this);
