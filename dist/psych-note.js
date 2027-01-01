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
      ["r", "reliability", "Reliability", L("Good|Fair|Limited|Undetermined")], ["r", "idConf", "Identity confirmed", ["Yes", "No"]],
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
      sx("pers", "Behavior/personality symptoms", "Emotional dysregulation|Interpersonal instability|Fear of abandonment|Emptiness|Impulsivity|Anger|Aggression|Self-injury|Identity disturbance"),
      ["t", "persD", "Behavior details, onset, impact"],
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
      ["c", "medhx", "Medical history", L("Hypertension|Diabetes|Dyslipidemia|Cardiovascular disease|Arrhythmia|Thyroid disorder|Obesity|OSA|Asthma/COPD|Seizures|TBI|Migraine|Chronic pain|Renal disease|Hepatic disease|Neurological disorder|GI disorder|Cancer|HIV|Hepatitis|STDs|None reported|Other")],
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
      ["t", "eduOcc", "Education and occupation"],
      ["c", "dev", "Development", L("No delays reported|Delays|Learning difficulties|Special education|Childhood behavioral concerns|Not assessed")],
      ["r", "support", "Support", L("Strong|Adequate|Limited|Absent")],
      ["c", "stress", "Stressors", L("Work|School|Financial|Relationship|Family|Housing|Legal|Medical|Bereavement|Caregiving|None reported|Other")],
      ["c", "traumaHx", "Trauma history", L("Childhood abuse/neglect|Physical abuse|Emotional abuse|Sexual abuse/assault|Domestic violence|Military trauma|Other|Denied|Deferred|Not assessed")],
      ["a", "socialN", "Social history narrative"]] },
    { id: "sub", part: "S", h: "Substance use", items: [
      ["g", "subs", "Substance use", ["Substance", "Status", "Amount/frequency"], ["Alcohol", "Nicotine", "Cannabis/THC", "Cocaine", "Methamphetamine", "Nonprescribed opioids", "Nonprescribed benzodiazepines", "Nonprescribed stimulants", "Hallucinogens", "Kratom", "Other"], ["", "Denied", "Past", "Current"]],
      ["t", "caffeine", "Caffeine and last use"],
      ["c", "subC", "Substance concerns", L("Tolerance|Withdrawal|Cravings|Loss of control|Overdose|Impairment|Prior treatment|Recovery|None reported")],
      ["t", "subD", "Substance details"]] },
    { id: "ros", part: "S", h: "Medical review of systems", items: [
      ["g", "ros", "Review of systems", ["System", "Finding"], ["Constitutional", "Pain", "Eyes", "ENT", "Cardiovascular", "Respiratory", "GI", "GU", "Musculoskeletal", "Skin", "Neurological", "Endocrine", "Hematologic", "Allergic/immunologic"], ["", "Negative as assessed", "Positive", "Not assessed"]],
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
      ["px", "peX", "Examination by system"], ["t", "peD", "Additional physical findings", "window"]] },
    { id: "scr", part: "O", h: "Screening instruments", items: [["sc", "screens", "Screening instruments"]] },
    { id: "lab", part: "O", h: "Laboratory review", items: [
      ["c", "labs", "Results", L("No new results|Prior results reviewed|New results reviewed|Abnormal results discussed|Monitoring indicated")],
      ["g", "labT", "Laboratory results", ["Test", "Result", "Date", "Interpretation"], ["CBC", "CMP", "TSH/free T4", "Lipids", "HbA1c", "Lithium", "Valproate", "Carbamazepine", "UDS", "Pregnancy test", "ECG/QTc", "Other"]],
      ["t", "labD", "Clinical implications of results"]] },
    { id: "dxa", part: "A", h: "Diagnostic assessment", items: [
      ["r", "dxStatus", "Diagnostic status", L("Established|New|Provisional|Clarification needed")],
      ["r", "dxCourse", "Course", L("Stable|Improving|Partial response|Inadequately controlled|Worsening|Acute exacerbation|Partial remission|Full remission")],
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
      ["c", "lvl", "Level of care", L("Routine outpatient|Increased monitoring|IOP|PHP|Residential|Urgent crisis evaluation|ED evaluation|Inpatient evaluation")],
      ["a", "locD", "Rationale and disposition"]] },
    { id: "rx", part: "P", h: "Pharmacotherapy", items: [
      ["c", "action", "Medication action", L("Continue|Initiate|Increase|Decrease|Discontinue|Taper|Cross-taper|Augment|Change formulation|Reconcile|Not indicated|Declined|Defer")],
      ["g", "rxT", "Medication plan", ["Medication", "Action", "Dose/frequency", "Indication"], 6],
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
      ["t", "testsD", "Testing timing and indication"],
      ["c", "pcpLabs", "Labs requested from PCP", L("CBC|CMP|BMP|Lipid panel|A1c|TSH|Vitamin D|B12/folate|Iron/ferritin|Urinalysis|Lithium level|Valproate level|ECG|Other")],
      ["t", "pcpLabsD", "PCP lab request: reason, timing and where results go"]] },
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
      ["r", "reliability", "Reliability", L("Good|Fair|Limited")], ["r", "idConf", "Identity confirmed", ["Yes", "No"]]] },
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
      ["c", "ros", "Focused medical ROS", L("No symptoms in assessed systems|Cardiovascular|Respiratory|GI|Neurologic|Endocrine|Constitutional|Pain|Other|Not assessed")],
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
      ["c", "pe", "Physical findings", L("No acute distress observed|Alert and responsive|Well nourished and hydrated|Respiratory effort normal|Lungs clear|Regular heart rate and rhythm|Pupils equal and reactive|Gait steady|Strength grossly normal|Muscle tone normal|No tremor|No abnormal movements|No focal neurological deficit|Skin warm, dry, no visible rash|No visible injuries or self-harm marks|No swelling in legs or feet|Abnormal findings|Not assessed")],
      ["px", "peX", "Examination by system"], ["t", "peD", "Specific examination findings", "window"]] },
    { id: "scr", part: "O", h: "Screening instruments", items: [["sc", "screens", "Screening instruments"]] },
    { id: "res", part: "O", h: "Monitoring results", items: [
      ["c", "resSt", "Results", L("Results reviewed|Pending|Abnormal results addressed|No new results|Not assessed")],
      ["g", "labT", "Diagnostic results", ["Test", "Current result / date", "Prior result / notes", "Interpretation"], 4],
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
      ["g", "rxT", "Medication plan", ["Medication", "Action / dose / frequency", "Indication / instructions"], 6],
      ["a", "rationale", "Rationale, titration and alternatives"],
      ["c", "edu", "Education and shared decisions", L("Benefits|Risks/adverse effects|Alternatives|Interactions|Adherence|Boxed warning if applicable|Pregnancy/lactation if applicable|Patient questions addressed|Agreed|Declined")],
      ["t", "eduD", "Specific counseling"]] },
    { id: "mon", part: "P", h: "Medication-specific monitoring", items: [
      ["c", "monAP", "Antipsychotic monitoring", L("BMI/BP|A1c/glucose|Lipids|AIMS/EPS|ECG/QTc|ANC")],
      ["c", "monMS", "Mood stabilizer monitoring", L("Drug level|Renal|Thyroid|Calcium|CBC|LFTs|Sodium|Rash precautions")],
      ["c", "monAD", "Antidepressant monitoring", L("Activation|Suicidality|Serotonin toxicity|Withdrawal|BP")],
      ["c", "monCS", "Controlled medication monitoring", L("BP/HR|Weight/appetite|PDMP reviewed|Agreement|UDS|Diversion risk|Safe storage")],
      ["a", "monD", "Orders, monitoring interval and results follow-up"],
      ["c", "pcpLabs", "Labs requested from PCP", L("CBC|CMP|BMP|Lipid panel|A1c|TSH|Vitamin D|B12/folate|Iron/ferritin|Urinalysis|Lithium level|Valproate level|ECG|Other")],
      ["t", "pcpLabsD", "PCP lab request: reason, timing and where results go"]] },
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

  var PART_LABEL = { S: "Subjective", O: "Objective", A: "Assessment", P: "Plan", B: "Coding and attestation" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var LAB_INTERPRETATIONS = ["Reviewed-WNL", "Pending", "Reviewed-see notes", "Reviewed-abnormal"];
  function labInterpretationOptions(value) {
    var v = String(value == null ? "" : value), opts = [""].concat(LAB_INTERPRETATIONS);
    if (v && opts.indexOf(v) < 0) opts.push(v);
    return opts.map(function (o) { return '<option value="' + esc(o) + '"' + (o === v ? " selected" : "") + '>' + esc(o || "Select interpretation") + (o && LAB_INTERPRETATIONS.indexOf(o) < 0 ? " (previous entry)" : "") + '</option>'; }).join("");
  }
  function rowsOf(it) { return Array.isArray(it[5 - 1]) ? it[4] : Array.from({ length: it[4] || 3 }, function () { return ""; }); }

  // Per-row clinical decisions are documentation only; they do not prescribe,
  // modify, or discontinue a chart medication. Preserve any legacy free-text
  // action rather than silently replacing it with the first menu option.
  var MED_ACTIONS = ["New", "Continue", "Dose change", "Increase", "Decrease", "Discontinue", "Refill", "Hold", "Taper", "Cross-taper", "Reconcile", "Defer", "Patient declined"];
  function medAction(g, i, cols) {
    var action = cols.indexOf("Action");
    return g[i + "_action"] != null ? String(g[i + "_action"]) : action >= 0 ? String(g[i + "_" + action] || "") : "";
  }
  function medActionSelect(g, i, cols) {
    var value = medAction(g, i, cols), options = [""].concat(MED_ACTIONS);
    if (value && options.indexOf(value) < 0) options.push(value);
    return '<td><select name="psyg_rxT_' + i + '_action" aria-label="Medication action row ' + (i + 1) + '">' + options.map(function (o) {
      return '<option value="' + esc(o) + '"' + (o === value ? " selected" : "") + '>' + esc(o || "Select action") + '</option>';
    }).join("") + '</select></td>';
  }

  // Keep existing template grid keys, including legacy free-text, for draft compatibility.
  function medicationRowCount(psy) {
    var g = (psy.v || {}).rxT || {};
    return Math.max(6, Number(g._rows) || 0, ...Object.keys(g).map(function(k){var m=k.match(/^(\d+)_/);return m ? Number(m[1])+1 : 0;}));
  }
  function medicationColumns(psy) {
    var cols = itemOf(psy.tpl, "rxT")[3];
    return {cols:cols, dose:cols.findIndex(function(c,j){return j && /dose/i.test(c);}), ind:cols.findIndex(function(c,j){return j && /indication/i.test(c)&&!/dose/i.test(c);})};
  }
  function chartRegimen(m) { return [m.strength,m.dose,m.route,m.frequency].filter(Boolean).join(" "); }
  // Reads a typed "new dose / directions" into the medication list's fields. Missing parts keep the chart's value.
  // Returns {same:true} when nothing changed and null when it isn't one clear regimen (a taper, "by 25 mg", free text).
  function parseRegimen(text, m) {
    var norm=normalizeMedication,clean=function(x){return /^not recorded$/i.test(String(x||"").trim())?"":String(x||"").trim();};
    var old={strength:clean(m.strength),dose:clean(m.dose),route:clean(m.route),frequency:clean(m.frequency)},t=String(text||"").replace(/not recorded/ig," ").replace(/\s+/g," ").trim().replace(/[.;,]$/,"");
    if(!t||norm(t)===norm(chartRegimen(old)))return {same:true};
    if(/\b(then|taper\w*|titrat\w*|until|cross|if tolerated|by\s+\d)/i.test(t))return null;
    t=t.replace(/^(?:increased?|decreased?|changed?|reduced?|raised?|lowered?)\s+(?:dose\s+)?to\s+/i,"").replace(/^(?:take|use|inject|now)\s+/i,"");
    var NUM="\\d[\\d,]*(?:\\.\\d+)?|\\.\\d+",UNIT="(?:mg|mcg|\u00b5g|gm?|ml|units?|iu|meq|%)",AMT="(?:"+NUM+")(?:\\s*[-/]\\s*(?:"+NUM+"))?\\s*"+UNIT+"(?![a-z])(?:\\s*/\\s*(?:"+NUM+")?\\s*(?:mg|mcg|g|ml|actuation|puff|spray|hr|hour|h|day)(?![a-z]))?",FORM="(?:tablets?|tabs?|capsules?|caps?|puffs?|sprays?|drops?|patch(?:es)?|pills?|gumm(?:y|ies)|films?|vials?|pens?|syringes?)(?![a-z])";
    var eat=function(re){var x=t.match(new RegExp("^(?:"+re+")","i"));if(!x)return "";t=t.slice(x[0].length).replace(/^[\s,;:]+/,"").replace(/^(?:take|use)\s+/i,"");return x[0].trim();};
    var strength=eat(AMT+"(?:\\s+(?:er|xr|sr|dr|cr|la|odt)(?![a-z]))?(?:\\s+"+FORM+")?"),dose=eat("(?:(?:"+NUM+"|\\d+/\\d+|\u00bd|one|two|three|half|one-half)(?:\\s*(?:-|to)\\s*\\d+)?\\s*(?:an?\\s+)?"+FORM+")|"+AMT);
    var esc=old.route.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),route=eat((esc?esc+"(?![a-z])|":"")+"(?:by mouth|orally|oral|po|sublingual(?:ly)?|sl|subcutaneous(?:ly)?|subq|sc|sq|intramuscular(?:ly)?|im|intravenous(?:ly)?|iv|topical(?:ly)?|inhaled|inhalation|intranasal(?:ly)?|nasal|transdermal|rectal(?:ly)?|vaginal(?:ly)?|ophthalmic|otic|buccal)(?![a-z])");
    var freq=t.trim();
    if(new RegExp("(?:"+NUM+")\\s*(?:mg|mcg|gm?|ml|units?|iu|meq)(?![a-z])|"+FORM,"i").test(freq))return null;
    if(freq&&norm(freq)!==norm(old.frequency)&&!/^(?:once|twice|one time|two times|three times|four times|\d+\s*(?:x|times)|1x|2x|3x|daily|nightly|weekly|monthly|biweekly|every|each|at (?:bed|night|noon)|bedtime|before|after|with|in the|(?:q\.?\s?)?(?:hs|am|pm|d|od|day|week|month|weekly|\d+\s?h\w*)(?![a-z])|bid|tid|qid|qod|qhs|qam|qpm|prn|as needed)/i.test(freq))return null;
    if(!strength&&!dose&&!route&&!freq)return null;
    var to={strength:strength||old.strength,dose:dose||(strength?"":old.dose),route:route||old.route,frequency:freq||old.frequency};
    if(strength&&!dose&&!old.strength&&old.dose){to.strength="";to.dose=strength;}
    if(strength&&dose&&old.strength&&norm(old.strength)===norm(old.dose)&&norm(strength)!==norm(dose))return null;
    return ["strength","dose","route","frequency"].every(function(k){return norm(to[k])===norm(old[k]);})?{same:true}:to;
  }
  function normalizeMedication(s) { return String(s||"").trim().toLowerCase().replace(/\s+/g," "); }
  function syncMedicationSnapshot(psy, snapshot) {
    if(!psy || !TEMPLATES[psy.tpl]) return;
    var v=psy.v=psy.v||{},g=v.rxT=v.rxT||{},c=medicationColumns(psy);
    var used=new Set(), rows=medicationRowCount(psy);
    (snapshot||[]).forEach(function(m){
      var matches=[];
      for(var i=0;i<rows;i++) if(m.id && g[i+"_chartId"]===m.id) matches.push(i);
      if(matches.length!==1) {
        matches=[];
        for(var i=0;i<rows;i++) if(!used.has(i)&&!g[i+"_chartId"]&&normalizeMedication(g[i+"_0"])===normalizeMedication(m.name)&&normalizeMedication(g[i+"_"+c.dose])===normalizeMedication(chartRegimen(m))) matches.push(i);
        // Never associate an ambiguous legacy row with a particular chart entry.
        var same=(snapshot||[]).filter(function(x){return normalizeMedication(x.name)===normalizeMedication(m.name)&&normalizeMedication(chartRegimen(x))===normalizeMedication(chartRegimen(m));});
        if(same.length!==1) matches=[];
      }
      var idx=matches.length===1&&!used.has(matches[0])?matches[0]:-1;
      if(idx<0){
        for(var i=0;i<rows;i++) if(!Object.keys(g).some(function(k){return k.indexOf(i+"_")===0&&g[k];})){idx=i;break;}
        if(idx<0) idx=rows++;
        g[idx+"_0"]=m.name||"";
        if(c.dose>0)g[idx+"_"+c.dose]=chartRegimen(m);
        if(c.ind>0)g[idx+"_"+c.ind]=m.indication||"";
      }
      if(m.id)g[idx+"_chartId"]=m.id;
      used.add(idx);
    });
  }
  function medicationRows(psy,snapshot) {
    if(!psy||!TEMPLATES[psy.tpl])return [];
    var g=(psy.v||{}).rxT||{},c=medicationColumns(psy),rows=[];
    for(var i=0;i<medicationRowCount(psy);i++){
      var name=g[i+"_0"]||"",dose=g[i+"_"+c.dose]||"",ind=g[i+"_"+c.ind]||"",action=medAction(g,i,c.cols);
      if(!name&&!dose&&!ind)continue;
      var chart=(snapshot||[]).find(function(m){return !!m.id&&m.id===g[i+"_chartId"];})||null;
      rows.push({index:i,name:name,dose:dose,indication:ind,action:action,reconciliation:g[i+"_reconciliation"]||"",response:g[i+"_response"]||"",chartId:g[i+"_chartId"]||"",chart:chart});
    }
    return rows;
  }
  function remapMedicationGrid(psy,target) {
    if(!psy||!TEMPLATES[psy.tpl]||!TEMPLATES[target])return undefined;
    var source=medicationColumns(psy),dest=medicationColumns({tpl:target}),old=(psy.v||{}).rxT||{},g={};
    if(old._rows)g._rows=old._rows;
    for(var i=0;i<medicationRowCount(psy);i++){
      ["_0","_chartId","_reconciliation","_response"].forEach(function(k){if(old[i+k])g[i+k]=old[i+k];});
      if(old[i+"_"+source.dose])g[i+"_"+dest.dose]=old[i+"_"+source.dose];
      if(old[i+"_"+source.ind])g[i+"_"+dest.ind]=old[i+"_"+source.ind];
      var action=medAction(old,i,source.cols);if(action)g[i+"_action"]=action;
    }
    return g;
  }
  function medicationGrid(psy,it,v,opts) {
    var c=medicationColumns(psy),g=v.rxT||{},snapshot=opts.medSnapshot||[];
    var input=function(i,j,label,readOnly=false,ph){return '<input name="psyg_rxT_'+i+'_'+j+'" value="'+esc(g[i+"_"+j]||"")+'" maxlength="600" aria-label="'+esc(label+' row '+(i+1))+'"'+(ph?' placeholder="'+esc(ph)+'"':'')+(readOnly?' readonly':'')+'>';};
    var QUICK=["Continue","Dose change","Discontinue","Hold","New"],RECON=["Confirmed","Discrepancy noted","Not taking","Review deferred"],RECON_LABEL={"Confirmed":"Taking as prescribed","Discrepancy noted":"Discrepancy","Not taking":"Not taking","Review deferred":"Review later"};
    var shown=0;
    var rows=Array.from({length:medicationRowCount(psy)},function(_,i){
      var id=g[i+"_chartId"]||"",m=snapshot.find(function(x){return id&&x.id===id;});
      var src=m?'<small class="med-chart-context">'+esc([chartRegimen(m),m.status,m.source].filter(Boolean).join(" \u00b7 "))+'</small>':id?'<small class="med-chart-context">Not in captured chart list; verify</small>':"";
      var reconciliation=g[i+"_reconciliation"]||"",o=[""].concat(RECON);if(reconciliation&&o.indexOf(reconciliation)<0)o.push(reconciliation);
      var action=medAction(g,i,c.cols)||"",hasDetail=[c.dose,c.ind,"response"].some(function(j){return String(g[i+"_"+j]||"").trim();});
      var used=!!(id||String(g[i+"_0"]||"").trim()||action||reconciliation||hasDetail);if(used)shown++;
      var noteDetail=[c.ind,"response"].some(function(j){return String(g[i+"_"+j]||"").trim();}),changing=noteDetail||(action&&["Continue","Reconcile"].indexOf(action)<0);
      var sel=medActionSelect(g,i,c.cols).replace(/^<td>/,"").replace(/<\/td>$/,"").replace('<select name="psyg_rxT_'+i+'_action"','<select name="psyg_rxT_'+i+'_action" class="ec-pill-src med-act-src"');
      var moreOpts=MED_ACTIONS.filter(function(a){return QUICK.indexOf(a)<0;});if(action&&QUICK.indexOf(action)<0&&moreOpts.indexOf(action)<0)moreOpts.push(action);
      var more='<select class="med-more" aria-label="More actions row '+(i+1)+'"><option value="">More\u2026</option>'+moreOpts.map(function(a){return '<option value="'+esc(a)+'"'+(a===action?" selected":"")+'>'+esc(a)+'</option>';}).join("")+'</select>';
      var quick='<div class="ec-pills med-quick" role="radiogroup" aria-label="Today\u2019s decision row '+(i+1)+'">'+QUICK.map(function(q){return '<button type="button" role="radio" class="ec-pill'+(q===action?" on":"")+'" aria-checked="'+(q===action)+'" data-ec-v="'+esc(q)+'">'+esc(q==="Discontinue"?"Stop":q)+'</button>';}).join("")+'</div>';
      var recon='<div class="med-recon-wrap'+(id||reconciliation?"":" med-recon-off")+'"><select name="psyg_rxT_'+i+'_reconciliation" class="ec-pill-src" aria-label="Reconciliation row '+(i+1)+'">'+o.map(function(x){return '<option value="'+esc(x)+'"'+(x===reconciliation?" selected":"")+'>'+esc(x||"Select status")+'</option>';}).join("")+'</select><div class="ec-pills med-recon">'+o.filter(Boolean).map(function(x){return '<button type="button" role="radio" class="ec-pill'+(x===reconciliation?" on":"")+'" aria-checked="'+(x===reconciliation)+'" data-ec-v="'+esc(x)+'">'+esc(RECON_LABEL[x]||x)+'</button>';}).join("")+'</div></div>';
      var detail='<div class="med-detail">'+input(i,c.dose,"Planned dose and directions",false,"New dose / directions")+input(i,c.ind,"Indication or instructions",false,"Indication / instructions")+input(i,"response","Response or adverse effects",false,"Response or side effects")+'</div>';
      return '<tr class="med-row'+(used?"":" med-empty")+(changing?" med-chg":"")+'" data-med-row="'+i+'"><td class="med-name">'+input(i,0,"Medication",!!m,"Medication name and strength")+(id?'<input type="hidden" name="psyg_rxT_'+i+'_chartId" value="'+esc(id)+'">':"")+src+'</td><td class="med-today"><div class="med-acts">'+quick+sel+more+'</div>'+recon+detail+'</td><td class="med-order"><button type="button" class="btn small soft" data-action="psyrx:'+i+'">Order</button></td></tr>';
    }).join("");
    return '<div class="psy-grid-wrap"><table class="psy-grid medication-management-grid med-compact'+(shown?"":" med-none")+'"><thead><tr><th>Medication</th><th>Today</th><th></th></tr></thead><tbody>'+rows+'</tbody></table><input type="hidden" name="psyg_rxT__rows" value="'+medicationRowCount(psy)+'">'+(shown?"":'<p class="med-empty-note">No medications listed for this visit yet.</p>')+'</div><div><button type="button" class="btn small" data-action="psyaddmedrow">+ Add medication</button></div><p class="muted" style="margin:6px 0 0"><small>When you sign, Stop takes the medication off the current list. Dose change, Increase and Decrease replace the old dose with the new dose you type here.</small></p>';
  }
  function isMedicationReview(sec) { return ["med","meds","medrev"].indexOf(sec.id)>=0; }

  var WEIGHT_ROS = [
    ["con","Constitutional",L("Fever|Chills|Fatigue|Weakness|Night sweats|Appetite changes")],
    ["pain","Pain",L("Current pain")],
    ["cv","Cardiovascular",L("Chest pain|Palpitations|Leg swelling|Exercise intolerance|Orthopnea|Syncope")],
    ["resp","Respiratory",L("Shortness of breath|Cough|Wheezing|Snoring|Witnessed apnea")],
    ["gi","Gastrointestinal",L("Nausea|Vomiting|Constipation|Diarrhea|Abdominal pain|Heartburn|Bloating|Difficulty swallowing|Early satiety")],
    ["endo","Endocrine",L("Excessive thirst|Increased urination|Heat intolerance|Cold intolerance|Excessive hunger")],
    ["neuro","Neurological",L("Headache|Dizziness|Numbness|Tingling|Tremor|Memory changes")],
    ["psych","Psychiatric / Behavioral",L("Anxiety|Depressed mood|Irritability|Insomnia|Mood changes|Difficulty concentrating|Binge eating")],
    ["msk","Musculoskeletal",L("Joint pain|Muscle pain|Back pain|Joint stiffness")],
    ["gu","Genitourinary / Reproductive",L("Painful urination|Urinary frequency|Urinary urgency|Menstrual irregularities|Pelvic pain")],
    ["skin","Skin",L("Rash|Itching|Hair loss|Injection-site reaction")],
    ["heent","HEENT",L("Vision changes|Hearing changes|Sore throat|Neck swelling|Hoarseness")],
    ["heme","Hematologic / Lymphatic",L("Easy bruising|Abnormal bleeding|Swollen lymph nodes")]
  ];
  // Follow-up visits ask only common weight-management/tolerability questions.
  // Retain any explicit additional findings if a clinician changes templates on a draft.
  var WEIGHT_FOCUSED_ROS={
    con:L("Fatigue|Appetite changes"),pain:L("Current pain"),cv:L("Chest pain|Palpitations|Leg swelling"),
    resp:L("Shortness of breath"),gi:L("Nausea|Vomiting|Constipation|Diarrhea|Abdominal pain|Heartburn|Bloating|Early satiety"),
    endo:L("Excessive thirst|Increased urination"),neuro:L("Headache|Dizziness"),
    psych:L("Anxiety|Depressed mood|Insomnia|Mood changes"),skin:L("Rash|Injection-site reaction")
  };
  function wmRosSystems(focused,values){
    if(!focused)return WEIGHT_ROS;
    var g=values||{};
    return WEIGHT_ROS.map(function(sys){
      var choices=WEIGHT_FOCUSED_ROS[sys[0]]||[],symptoms=sys[2].filter(function(sym){
        return choices.includes(sym)||["endorsed","denied"].includes(g[wmRosKey(sys[0],sym)]);
      });
      return [sys[0],sys[1],symptoms];
    }).filter(function(sys){return sys[2].length||clean(g["other_"+sys[0]]);});
  }
  function wmRosKey(sys,symptom){return sys+"_"+String(symptom).toLowerCase().replace(/[^a-z0-9]+/g,"_");}
  function wmRosSummary(sys,values){
    var pos=0,neg=0;
    sys[2].forEach(function(sym){var status=values[wmRosKey(sys[0],sym)];if(status==="endorsed")pos++;else if(status==="denied")neg++;});
    return [pos?pos+" endorsed":"",neg?neg+" denied":"",clean(values["other_"+sys[0]])?"other documented":""].filter(Boolean).join(" · ")||"Not reviewed";
  }
  function wmRosHtml(values,focused){
    var g=values||{}, choices=[["","Not reviewed"],["denied","Denies"],["endorsed","Endorses"]];
    return '<div class="wm-ros" data-wm-ros><p class="psy-hint">'+(focused?"Focused weight-management follow-up: symptoms and medication tolerance. ":"")+'Select individual symptoms. Unreviewed symptoms are omitted, not documented as negative.</p>'+
      wmRosSystems(focused,g).map(function(sys){
        var id=sys[0],label=sys[1],summary=wmRosSummary(sys,g);
        return '<details class="wm-ros-system" data-wm-ros-system="'+id+'"><summary><span>'+esc(label)+'</span><small data-wm-ros-summary>'+esc(summary)+'</small></summary><div class="wm-ros-body">'+
          '<div class="wm-ros-tools"><button type="button" class="btn small soft" data-wm-ros-action="deny-remaining">Deny remaining symptoms</button><button type="button" class="btn small soft" data-wm-ros-action="clear">Clear selections</button></div>'+
          sys[2].map(function(sym){
            var key=wmRosKey(id,sym),status=g[key];if(status!=="denied"&&status!=="endorsed")status="";
            return '<div class="wm-ros-row" role="group" aria-label="'+esc(label+" — "+sym)+'"><span>'+esc(sym)+'</span><div class="wm-ros-choice">'+choices.map(function(c){
              return '<label><input type="radio" name="psy_wmros_'+key+'" value="'+c[0]+'"'+(status===c[0]?' checked':'')+' aria-label="'+esc(sym+" — "+c[1])+'"><span>'+esc(c[1])+'</span></label>';
            }).join("")+'</div></div>';
          }).join("")+
          '<label class="wm-ros-other">Other symptoms / details<textarea rows="2" name="psy_wmros_other_'+id+'" maxlength="3000" placeholder="Additional findings and context">'+esc(g["other_"+id]||"")+'</textarea></label></div></details>';
      }).join("")+
      '<label class="wm-ros-other">Additional ROS narrative<textarea rows="3" maxlength="12000" name="psy_wmros_additional" placeholder="Any additional symptoms or clarifications">'+esc(g.additional||"")+'</textarea></label></div>';
  }
  function captureWeightRos(form){
    var g={};
    WEIGHT_ROS.forEach(function(sys){
      sys[2].forEach(function(sym){var key=wmRosKey(sys[0],sym),e=form.querySelector('[name="psy_wmros_'+key+'"]:checked');if(e&&(e.value==="denied"||e.value==="endorsed"))g[key]=e.value;});
      var other=form.querySelector('[name="psy_wmros_other_'+sys[0]+'"]');if(other&&other.value.trim())g["other_"+sys[0]]=other.value;
    });
    var extra=form.querySelector('[name="psy_wmros_additional"]');if(extra&&extra.value.trim())g.additional=extra.value;
    return g;
  }
  function weightRosText(g,focused){
    g=g||{};
    var lines=WEIGHT_ROS.map(function(sys){
      var p=sys[2].filter(function(sym){return g[wmRosKey(sys[0],sym)]==="endorsed";}),n=sys[2].filter(function(sym){return g[wmRosKey(sys[0],sym)]==="denied";});
      var parts=[p.length?"Endorses "+p.join(", ").toLowerCase()+".":"",n.length?"Denies "+n.join(", ").toLowerCase()+".":"",clean(g["other_"+sys[0]])?"Other: "+clean(g["other_"+sys[0]]):""].filter(Boolean);
      return parts.length?sys[1]+": "+parts.join(" "):"";
    }).filter(Boolean);
    if(clean(g.additional))lines.push("Additional ROS findings: "+clean(g.additional));
    return lines.length?(focused?"Focused review of systems:\n":"Review of systems:\n")+lines.join("\n"):"";
  }
  // Use existing native radio controls, preserving positive findings when denying
  // only the remaining unreviewed symptoms. Never select denials on opening.
  function weightRosAction(group,action){
    if(!group||!["deny-remaining","clear"].includes(action))return false;
    var changed=false,rows=group.querySelectorAll(".wm-ros-row");
    Array.prototype.forEach.call(rows,function(row){
      var current=row.querySelector('input:checked'),target=row.querySelector(action==="clear"?'input[value=""]':'input[value="denied"]');
      if(target&&(action==="clear"||!current||current.value==="")&&!target.checked){target.checked=true;changed=true;}
    });
    return changed;
  }
  function updateWeightRosSummaries(root,values){
    if(!root)return;
    WEIGHT_ROS.forEach(function(sys){var el=root.querySelector('[data-wm-ros-system="'+sys[0]+'"] [data-wm-ros-summary]');if(el)el.textContent=wmRosSummary(sys,values||{});});
  }
  // Historical draft data must not be silently dropped. Preserve original field
  // labels and values as narrative rather than guessing individual symptom status.
  function weightLegacyItems(tpl,section){
    if(tpl!=="wminit"&&tpl!=="wmfu")return [];
    var ordered=tpl==="wminit"?[PCINIT,PCFU]:[PCFU,PCINIT],seen=new Set(),items=[];
    ordered.forEach(function(base){base.filter(function(sec){return section==="history"?["hpi","int"].includes(sec.id):sec.id==="ros";}).forEach(function(sec){
      sec.items.forEach(function(it){if(it[0]!=="n"&&!seen.has(it[1])){seen.add(it[1]);items.push(it);}});
    });});
    return items;
  }
  function weightLegacyText(psy,section){
    if(!psy)return "";
    var v=psy.v||{};
    return weightLegacyItems(psy.tpl,section).map(function(it){return itemText(it,v);}).filter(Boolean).join("\n");
  }
  function upgradeWeightDraft(psy){
    if(!psy||!["wminit","wmfu"].includes(psy.tpl))return "";
    var v=psy.v=psy.v||{},history=weightLegacyText(psy,"history"),ros=weightLegacyText(psy,"ros");
    if(ros){
      var g=v.wmRos=v.wmRos||{},prior="Previously recorded ROS (review and update): "+ros;
      g.additional=[g.additional,prior].filter(Boolean).join("\n\n");
    }
    ["history","ros"].forEach(function(section){weightLegacyItems(psy.tpl,section).forEach(function(it){delete v[it[1]];delete v[it[1]+"_x"];});});
    return history;
  }

  function usesStructuredRos(tpl){
    return ["init","wminit","wmfu"].includes(tpl);
  }
  // Legacy psychiatric initial evaluations recorded a whole-system finding,
  // not individual symptoms. Preserve the exact finding as editable narrative.
  // Also handle follow-up checkboxes when switching templates on the same draft.
  function psychLegacyRosText(v){
    v=v||{};
    var items=Array.isArray(v.ros)?FU.find(function(sec){return sec.id==="ims";}).items.filter(function(it){return it[1]==="ros"||it[1]==="rosD";}):INIT.find(function(sec){return sec.id==="ros";}).items;
    return items.map(function(it){return itemText(it,v);}).filter(Boolean).join("\n").replace(/^Review of systems:\n/,"");
  }
  function upgradePsychInitialRos(psy){
    if(!psy||psy.tpl!=="init")return;
    var v=psy.v=psy.v||{},legacy=psychLegacyRosText(v);
    if(legacy){
      var g=v.wmRos=v.wmRos||{};
      g.additional=[g.additional,"Previously recorded ROS (review and update): "+legacy].filter(Boolean).join("\n\n");
    }
    delete v.ros;delete v.ros_x;delete v.rosD;
  }
  // A visit-template change must not silently discard the structured ROS.
  // Preserve initial-evaluation findings as narrative in the unchanged follow-up form.
  function remapPsychRos(values,from,to){
    if(from!=="init"||to!=="fu")return values;
    var v=Object.assign({},values||{}),structured=weightRosText(v.wmRos,false),legacy=psychLegacyRosText(v);
    var recorded=[structured,legacy].filter(Boolean).join("\n");
    delete v.wmRos;delete v.ros;delete v.ros_x;delete v.rosD;
    if(recorded)v.rosD="Previously entered in initial evaluation (review and update): "+clean(recorded);
    return v;
  }

  // ---------- Full physical exam by system (psychiatric notes; opened in a window) ----------
  // [system, normal findings, abnormal findings]. "abnormal>normal;normal" lists the normals it contradicts.
  var PX = [
    ["General", "Alert and in no acute distress|Well-appearing|Well-nourished|Well-hydrated", "Appears uncomfortable>Alert and in no acute distress|Acute distress>Alert and in no acute distress;Well-appearing|Ill-appearing>Well-appearing|Underweight or cachectic>Well-nourished|Obese body habitus|Dehydrated>Well-hydrated|Drowsy or sedated>Alert and in no acute distress|Appears intoxicated>Alert and in no acute distress;Well-appearing|Diaphoretic|Pale|Fatigued appearance"],
    ["Head / eyes", "Normocephalic, atraumatic|Pupils equal, round and reactive to light|Extraocular movements intact|Conjunctiva clear|Sclera anicteric", "Signs of head trauma>Normocephalic, atraumatic|Pupils dilated>Pupils equal, round and reactive to light|Pupils constricted>Pupils equal, round and reactive to light|Unequal pupils>Pupils equal, round and reactive to light|Nystagmus>Extraocular movements intact|Conjunctival injection>Conjunctiva clear|Scleral icterus>Sclera anicteric|Eyelid swelling|Exophthalmos"],
    ["Ears / nose / throat", "Tympanic membranes clear bilaterally|Nasal mucosa normal|Oropharynx clear|Moist mucous membranes|Dentition normal", "Tympanic membrane erythema or bulging>Tympanic membranes clear bilaterally|Cerumen impaction|Nasal congestion>Nasal mucosa normal|Nasal septal damage>Nasal mucosa normal|Pharyngeal erythema>Oropharynx clear|Tonsillar enlargement or exudate>Oropharynx clear|Dry mucous membranes>Moist mucous membranes|Poor dentition>Dentition normal|Dental enamel erosion>Dentition normal|Parotid swelling|Sinus tenderness"],
    ["Neck", "Supple|Trachea midline|Thyroid normal size, no nodules|No cervical lymphadenopathy", "Reduced range of motion or stiffness>Supple|Neck tenderness|Tracheal deviation>Trachea midline|Thyromegaly>Thyroid normal size, no nodules|Thyroid nodule>Thyroid normal size, no nodules|Cervical lymphadenopathy>No cervical lymphadenopathy|Jugular venous distention"],
    ["Cardiovascular", "Regular rate and rhythm|S1 and S2 normal|No murmurs, rubs or gallops|Capillary refill under 2 seconds", "Tachycardia>Regular rate and rhythm|Bradycardia>Regular rate and rhythm|Irregular rhythm>Regular rate and rhythm|Murmur>No murmurs, rubs or gallops|Rub>No murmurs, rubs or gallops|Gallop>No murmurs, rubs or gallops|Delayed capillary refill>Capillary refill under 2 seconds|Carotid bruit"],
    ["Respiratory", "Normal respiratory effort|Speaking in full sentences|Lungs clear to auscultation|No wheezes, rales or rhonchi", "Increased work of breathing>Normal respiratory effort|Accessory muscle use>Normal respiratory effort|Tachypnea>Normal respiratory effort|Shallow or slowed breathing>Normal respiratory effort|Wheezes>Lungs clear to auscultation;No wheezes, rales or rhonchi|Crackles>Lungs clear to auscultation;No wheezes, rales or rhonchi|Rhonchi>Lungs clear to auscultation;No wheezes, rales or rhonchi|Diminished breath sounds>Lungs clear to auscultation|Cough observed"],
    ["Abdomen", "Soft|Nontender|Nondistended|Normal bowel sounds|No hepatosplenomegaly|No guarding or rebound", "Tenderness>Nontender|Distention>Nondistended|Hypoactive bowel sounds>Normal bowel sounds|Hyperactive bowel sounds>Normal bowel sounds|Hepatomegaly>No hepatosplenomegaly|Splenomegaly>No hepatosplenomegaly|Guarding>No guarding or rebound;Soft|Rebound tenderness>No guarding or rebound;Nontender|Mass palpated|CVA tenderness|Hernia|Central adiposity"],
    ["Extremities", "No peripheral edema|Peripheral pulses palpable|No cyanosis or clubbing|No calf tenderness", "Trace edema>No peripheral edema|1+ pitting edema>No peripheral edema|2+ pitting edema>No peripheral edema|3+ pitting edema>No peripheral edema|Diminished pulses|Cyanosis>No cyanosis or clubbing|Clubbing>No cyanosis or clubbing|Calf tenderness>No calf tenderness|Varicose veins"],
    ["Musculoskeletal", "Range of motion intact|Normal muscle bulk|Strength 5/5 in all extremities|No joint swelling or deformity", "Reduced range of motion>Range of motion intact|Muscle wasting>Normal muscle bulk|Decreased strength>Strength 5/5 in all extremities|Joint tenderness|Joint swelling>No joint swelling or deformity|Joint deformity>No joint swelling or deformity|Spinal tenderness|Paraspinal muscle spasm|Crepitus"],
    ["Skin", "Warm, dry and intact|No rashes or lesions|No visible injuries or self-harm marks|Injection sites clear", "Rash>No rashes or lesions|Lesion>No rashes or lesions|Recent self-inflicted injury>No visible injuries or self-harm marks;Warm, dry and intact|Healed self-harm scars>No visible injuries or self-harm marks|Needle marks|Bruising>No visible injuries or self-harm marks|Excoriations or skin picking>Warm, dry and intact|Hair loss or hair pulling|Open wound>Warm, dry and intact|Injection-site reaction>Injection sites clear|Erythema|Jaundice|Pallor|Acanthosis nigricans"],
    ["Neurologic", "Alert|Oriented to person, place and time|No focal deficit on exam|Cranial nerves II to XII grossly intact|Sensation intact|Reflexes symmetric|Coordination normal|Gait steady|Speech clear", "Decreased level of alertness>Alert|Disoriented>Oriented to person, place and time|Focal weakness>No focal deficit on exam|Cranial nerve deficit>No focal deficit on exam;Cranial nerves II to XII grossly intact|Decreased sensation>Sensation intact;No focal deficit on exam|Asymmetric reflexes>Reflexes symmetric|Hyperreflexia|Clonus|Poor coordination>Coordination normal|Unsteady gait>Gait steady|Slurred speech>Speech clear"],
    ["Movement / medication effects", "No tremor|Muscle tone normal|No abnormal involuntary movements|No restlessness observed", "Resting tremor>No tremor|Fine postural tremor>No tremor|Coarse tremor>No tremor|Cogwheel rigidity>Muscle tone normal|Lead-pipe rigidity>Muscle tone normal|Slowed movements (bradykinesia)|Shuffling gait|Restlessness (akathisia)>No restlessness observed|Face or tongue movements (possible tardive dyskinesia)>No abnormal involuntary movements|Limb or trunk involuntary movements>No abnormal involuntary movements|Dystonia>Muscle tone normal;No abnormal involuntary movements|Tics>No abnormal involuntary movements|Catatonic posturing"],
    ["Lymphatic", "No lymphadenopathy", "Cervical lymphadenopathy>No lymphadenopathy|Supraclavicular lymphadenopathy>No lymphadenopathy|Axillary lymphadenopathy>No lymphadenopathy|Inguinal lymphadenopathy>No lymphadenopathy|Tender lymph nodes"],
    ["Breast (if examined)", "Chaperone present|Symmetric, no masses", "Mass palpated>Symmetric, no masses|Nipple discharge|Breast enlargement (gynecomastia)|Skin changes"],
    ["Genitourinary (if examined)", "Chaperone present|Normal external genitalia", "Lesion>Normal external genitalia|Discharge|Hernia"]
  ].map(function (s) {
    var rules = {}, abnormal = L(s[2]).map(function (a) { var p = a.split(">"); rules[p[0]] = p[1] ? p[1].split(";") : []; return p[0]; });
    return { system: s[0], normal: L(s[1]), abnormal: abnormal, rules: rules };
  });
  // Broad normal choices on the note itself that an abnormal finding in the window contradicts.
  var PX_NOTE = [
    ["pe", "No acute distress observed", "General", /distress|uncomfortable|intoxicated/i], ["pe", "Alert and responsive", "General", /drowsy/i], ["pe", "Alert and responsive", "Neurologic", /alertness/i], ["pe", "Well nourished and hydrated", "General", /underweight|dehydrated/i],
    ["pe", "Respiratory effort normal", "Respiratory", /work of breathing|accessory|tachypnea|slowed/i], ["pe", "Lungs clear", "Respiratory", /wheezes|crackles|rhonchi|diminished/i],
    ["pe", "Regular heart rate and rhythm", "Cardiovascular", /cardia|irregular/i], ["pe", "Pupils equal and reactive", "Head / eyes", /pupils/i],
    ["pe", "Skin warm, dry, no visible rash", "Skin", /rash|wound|excoriation|recent self/i], ["pe", "No visible injuries or self-harm marks", "Skin", /self|bruis|wound/i], ["pe", "No swelling in legs or feet", "Extremities", /edema/i],
    ["pe", "Gait steady", "Neurologic", /gait/i], ["pe", "Gait steady", "Movement / medication effects", /gait/i], ["pe", "No focal neurological deficit", "Neurologic", /focal|nerve|sensation|asymmetric|coordination/i], ["pe", "Strength grossly normal", "Musculoskeletal", /strength/i], ["pe", "Strength grossly normal", "Neurologic", /weakness/i],
    ["pe", "No tremor", "Movement / medication effects", /tremor/i], ["pe", "Muscle tone normal", "Movement / medication effects", /rigidity|dystonia/i], ["pe", "No abnormal movements", "Movement / medication effects", /./],
    ["peGen", "No acute distress", "General", /distress|uncomfortable|intoxicated/i], ["peGen", "Well appearing", "General", /ill-|intoxicated|distress/i], ["peCv", "Regular rate/rhythm", "Cardiovascular", /cardia|irregular/i],
    ["peResp", "Normal effort", "Respiratory", /work of breathing|accessory|tachypnea|slowed/i], ["peResp", "No visible distress", "Respiratory", /work of breathing|accessory/i], ["peNeuro", "No focal deficits on exam", "Neurologic", /focal|nerve|sensation|asymmetric|coordination/i],
    ["pGen", "No acute distress", "General", /distress|uncomfortable|intoxicated/i], ["pGen", "Well appearing", "General", /ill-|intoxicated|distress/i], ["pGen", "Alert", "General", /drowsy/i], ["pGen", "Alert", "Neurologic", /alertness/i],
    ["pCv", "Regular rhythm", "Cardiovascular", /irregular/i], ["pCv", "Normal S1/S2", "Cardiovascular", /murmur|gallop/i], ["pResp", "Normal effort", "Respiratory", /work of breathing|accessory|tachypnea|slowed/i], ["pResp", "Clear to auscultation", "Respiratory", /wheezes|crackles|rhonchi|diminished/i],
    ["pAbd", "Soft", "Abdomen", /^guarding/i], ["pAbd", "Nontender", "Abdomen", /^(tenderness|rebound)/i], ["pAbd", "Nondistended", "Abdomen", /distention/i], ["pExt", "No edema", "Extremities", /edema/i],
    ["pExt", "Normal gait", "Neurologic", /gait/i], ["pExt", "Normal gait", "Movement / medication effects", /gait/i], ["pNeuro", "No focal deficits on exam", "Neurologic", /focal|nerve|sensation|asymmetric|coordination/i], ["pNeuro", "Alert/oriented", "Neurologic", /alertness|disoriented/i]
  ];
  // The reverse: an abnormal choice on the note beside a normal finding in the window. Shown before signing.
  var PX_REVERSE = [
    ["peCv", /cardia|Irregular/, "Cardiovascular", "Regular rate and rhythm"], ["pCv", /Irregular/, "Cardiovascular", "Regular rate and rhythm"], ["pCv", /Murmur/, "Cardiovascular", "No murmurs, rubs or gallops"], ["peResp", /Labored/, "Respiratory", "Normal respiratory effort"], ["pResp", /Wheez|Crack/, "Respiratory", "Lungs clear to auscultation"],
    ["pResp", /Wheez|Crack/, "Respiratory", "No wheezes, rales or rhonchi"], ["pAbd", /Tenderness/, "Abdomen", "Nontender"], ["pExt", /^Edema/, "Extremities", "No peripheral edema"], ["pExt", /Reduced ROM/, "Musculoskeletal", "Range of motion intact"], ["peGen", /Distressed/, "General", "Alert and in no acute distress"], ["peGen", /Ill/, "General", "Well-appearing"], ["pGen", /Ill/, "General", "Well-appearing"],
    ["peNeuro", /Tremor/, "Movement / medication effects", "No tremor"], ["peNeuro", /Rigidity/, "Movement / medication effects", "Muscle tone normal"], ["peNeuro", /Abnormal movements/, "Movement / medication effects", "No abnormal involuntary movements"], ["peNeuro", /Gait/, "Neurologic", "Gait steady"], ["peNeuro", /Focal/, "Neurologic", "No focal deficit on exam"],
    ["pNeuro", /Weakness/, "Musculoskeletal", "Strength 5/5 in all extremities"], ["pNeuro", /Weakness|Sensory/, "Neurologic", "No focal deficit on exam"], ["pNeuro", /Sensory/, "Neurologic", "Sensation intact"]
  ];
  function pxMismatch(v) { var x = pxClean(v && v.peX), out = []; PX_REVERSE.forEach(function (c) { (Array.isArray(v && v[c[0]]) ? v[c[0]] : []).forEach(function (o) { if (c[1].test(o) && ((x[c[2]] || {}).f || []).indexOf(c[3]) >= 0) out.push("\u201c" + o + "\u201d is selected on the note, but the full physical exam says \u201c" + c[3] + "\u201d."); }); }); return out; }
  function pxClean(x) {
    var out = {}; x = x && typeof x === "object" ? x : {};
    PX.forEach(function (s) {
      var r = x[s.system] || {}, all = s.normal.concat(s.abnormal), f = all.filter(function (o) { return Array.isArray(r.f) && r.f.indexOf(o) >= 0; }), o = clean(r.o).slice(0, 500);
      if (f.length || o) out[s.system] = o ? { f: f, o: o } : { f: f };
    });
    return out;
  }
  // Turning a finding on turns off what it contradicts in the same system.
  function pxToggle(x, system, finding, on) {
    var s = PX.filter(function (q) { return q.system === system; })[0]; if (!s) return x;
    var r = x[system] = x[system] || { f: [] }, f = (r.f || []).filter(function (o) { return o !== finding; });
    if (on) {
      f = f.filter(function (o) { return (s.rules[finding] || []).indexOf(o) < 0 && (s.rules[o] || []).indexOf(finding) < 0; });
      if (/edema$/.test(finding) && s.abnormal.indexOf(finding) >= 0) f = f.filter(function (o) { return !/edema$/.test(o); });
      f.push(finding);
    }
    r.f = f; return x;
  }
  // "Normal (examined)" adds the normals that don't contradict an abnormal already chosen.
  function pxNormal(x, system) {
    var s = PX.filter(function (q) { return q.system === system; })[0], r = x[system] = x[system] || { f: [] }, bad = (r.f || []).filter(function (o) { return s.abnormal.indexOf(o) >= 0; });
    var blocked = [].concat.apply([], bad.map(function (o) { return s.rules[o] || []; }));
    r.f = s.normal.filter(function (o) { return o !== "Chaperone present" && blocked.indexOf(o) < 0; }).concat((r.f || []).indexOf("Chaperone present") >= 0 ? ["Chaperone present"] : [], bad); return x;
  }
  function pxAbnormal(x) { x = pxClean(x); return PX.reduce(function (n, s) { return n + ((x[s.system] || {}).f || []).filter(function (o) { return s.abnormal.indexOf(o) >= 0; }).length; }, 0); }
  function pxConflicts(v) {
    var x = pxClean(v && v.peX);
    return PX_NOTE.filter(function (c) { var s = PX.filter(function (q) { return q.system === c[2]; })[0]; return Array.isArray(v[c[0]]) && v[c[0]].indexOf(c[1]) >= 0 && ((x[c[2]] || {}).f || []).some(function (o) { return s.abnormal.indexOf(o) >= 0 && c[3].test(o); }); }).map(function (c) { return [c[0], c[1]]; });
  }
  function pxLines(x) { x = pxClean(x); return PX.filter(function (s) { return x[s.system]; }).map(function (s) { var r = x[s.system]; return s.system.replace(" (if examined)", "") + ": " + r.f.map(function (o) { return /^(CVA|S1)/.test(o) ? o : o.charAt(0).toLowerCase() + o.slice(1); }).concat(r.o ? [r.o] : []).join("; "); }); }
  // The weight management follow-up keeps its own text box for details. The wound map opens from Skin in the window.
  function pxHtml(v, wm) {
    var lines = pxLines(v.peX), n = lines.length, more = wm ? "" : clean(v.peD), marks = typeof window !== "undefined" && typeof window.PN_WOUNDS === "function" ? window.PN_WOUNDS() : 0;
    return '<div class="psy-row px-row"><span class="psy-lab">' + (wm ? "Additional findings" : "Full physical exam") + '</span><div class="psy-opts"><button type="button" class="wm-chip" data-px-open="full" title="Every body system, with normal and abnormal findings">Full physical exam' + (n ? " (" + n + ")" : "") + '\u2026</button>' + (Array.isArray(v.pe) && v.pe.indexOf("Abnormal findings") >= 0 ? '<button type="button" class="wm-chip" data-px-open="abnormal">Choose abnormal findings\u2026</button>' : "") +
      (n || more || marks ? '<ul class="px-sum">' + lines.concat(marks ? ["Wound / lesion map: " + marks + " marked"] : [], more ? ["Additional details: " + more] : []).map(function (l) { var i = l.indexOf(":"); return "<li><strong>" + esc(l.slice(0, i + 1)) + "</strong>" + esc(l.slice(i + 1)) + "</li>"; }).join("") + "</ul>" : "") + "</div></div>";
  }

  // ---------- Rendering (inside the encounter composer form) ----------
  // Orientation detail for "Alert/oriented" (person, place, time, situation). Stored as <key>_ao.
  var AO = ["Person", "Place", "Time", "Situation"];
  function aoHtml(k, v) {
    var sel = Array.isArray(v[k + "_ao"]) ? v[k + "_ao"] : [];
    return '<span class="psy-ao" role="group" aria-label="Oriented to"><span class="psy-ao-lab">Oriented to:</span>' + AO.map(function (o) { return '<label class="psy-opt"><input type="checkbox" name="psyao_' + k + '" value="' + o + '"' + (sel.indexOf(o) >= 0 ? " checked" : "") + '><span>' + o + '</span></label>'; }).join("") + '</span>';
  }
  // How identity was confirmed for "Identity confirmed: Yes". Stored as <key>_how and <key>_howx.
  var IDHOW = ["Patient identifiers (name and date of birth)", "Government-issued photo ID", "Other"];
  var IDHOW_SHORT = { "Patient identifiers (name and date of birth)": "Patient identifiers", "Government-issued photo ID": "Gov\u2019t-issued photo ID", "Other": "Other" };
  function idHtml(k, v) {
    var sel = Array.isArray(v[k + "_how"]) ? v[k + "_how"] : [];
    return '<span class="psy-ao psy-id" role="group" aria-label="Identity confirmed by"><span class="psy-ao-lab">Confirmed by:</span>' + IDHOW.map(function (o) { return '<label class="psy-opt" title="' + esc(o) + '"><input type="checkbox" name="psyid_' + k + '" value="' + esc(o) + '"' + (sel.indexOf(o) >= 0 ? " checked" : "") + '><span>' + esc(IDHOW_SHORT[o]) + '</span></label>'; }).join("") + '<input class="psy-other psy-id-x" name="psyidx_' + k + '" value="' + esc(v[k + "_howx"] || "") + '" maxlength="200" placeholder="Other method" aria-label="Other identity confirmation method"></span>';
  }
  function idNoHtml(k, v) {
    return '<span class="psy-ao psy-idno"><textarea class="psy-idno-x" name="psyidn_' + k + '" rows="2" maxlength="600" placeholder="Why identity could not be confirmed (required)" aria-label="Reason identity was not confirmed">' + esc(v[k + "_no"] || "") + '</textarea></span>';
  }
  function idText(v, k) {
    var how = IDHOW.filter(function (o) { return (v[k + "_how"] || []).indexOf(o) >= 0; }).map(function (o) { return o === "Other" ? (clean(v[k + "_howx"]) || "other method") : o === "Government-issued photo ID" ? "government-issued photo ID" : "patient identifiers (name and date of birth)"; });
    return how.length ? " (confirmed with " + how.join(", ") + ")" : "";
  }
  function aoText(parts, ao) {
    ao = AO.filter(function (o) { return (ao || []).indexOf(o) >= 0; });
    var i = parts.indexOf("Alert/oriented");
    if (i < 0 || !ao.length) return parts;
    parts = parts.slice(); parts[i] = "Alert and oriented x" + ao.length + " (" + ao.join(", ").toLowerCase() + ")"; return parts;
  }
  // The medical ROS grid gained a Pain row after Constitutional; shift older drafts' row keys once.
  function rosMig(v,k){ if(k!=="ros"||!v||v.rosPainRow)return; var g=v.ros; if(g&&typeof g==="object"&&!Array.isArray(g)){var n={};Object.keys(g).forEach(function(key){var p=key.split("_"),r=+p[0];n[(isNaN(r)?p[0]:(r>=1?r+1:r))+(p.length>1?"_"+p.slice(1).join("_"):"")]=g[key];});v.ros=n;} v.rosPainRow=1; }
  function itemHtml(it, v, opts) {
    opts = opts || {};
    var t = it[0], k = it[1], label = it[2], val = v[k];
    if (t === "n") return '<p class="psy-hint">' + esc(it[1]) + '</p>';
    if (t === "wmros") return wmRosHtml(val,label==="Focused review of systems");
    if (t === "px") return pxHtml(v, it[3] === "wm");
    if (it[4] === "if-used" && !(Array.isArray(val) && val.length) && !clean(v[k + "_x"])) return "";
    if (t === "t" && it[3] === "window") return '<input type="hidden" name="psy_' + k + '" value="' + esc(val || "") + '">';
    if (t === "t") return '<label class="psy-line"><span>' + esc(label) + '</span><input name="psy_' + k + '" value="' + esc(val || "") + '" maxlength="600"></label>';
    if (t === "a") return '<label class="psy-line psy-area"><span>' + esc(label) + '</span><textarea name="psy_' + k + '" rows="2" maxlength="3000">' + esc(val || "") + '</textarea></label>';
    if (t === "c" || t === "r") {
      var sel = t === "c" ? (Array.isArray(val) ? val : []) : [Array.isArray(val) ? val[0] : val];
      var options = it[4] === "preserve-legacy" ? it[3].concat(sel.filter(function (o) {return o && it[3].indexOf(o) < 0;})) : it[3];
      return '<div class="psy-row"><span class="psy-lab">' + esc(label) + '</span><div class="psy-opts">' + options.map(function (o) {
        return '<label class="psy-opt"><input type="' + (t === "c" ? "checkbox" : "radio") + '" name="psy_' + k + '" value="' + esc(o) + '"' + (sel.indexOf(o) >= 0 ? " checked" : "") + (t === "r" ? ' data-psy-radio="1"' : "") + '><span>' + esc(o) + (it[4] === "preserve-legacy" && it[3].indexOf(o) < 0 ? ' <small>(previous selection)</small>' : '') + '</span></label>' + (k === "pNeuro" && o === "Alert/oriented" ? aoHtml(k, v) : "") + (k === "idConf" && o === "Yes" ? idHtml(k, v) : "") + (k === "idConf" && o === "No" ? idNoHtml(k, v) : "");
      }).join("") + (k === "pSkin" && typeof window !== "undefined" && typeof window.PN_SKIN_EXTRA === "function" ? window.PN_SKIN_EXTRA() : "") + (k === "attest" || k === "idConf" ? "" : '<input class="psy-other" name="psyx_' + k + '" value="' + esc(v[k + "_x"] || "") + '" maxlength="500" placeholder="Other / details (optional)" aria-label="' + esc(label) + ' — other or details">') + '</div></div>';
    }
    if (t === "g") {
      rosMig(v, k); val = v[k];
      var cols = it[3], rows = rowsOf(it), choice = it[5], g = val || {};
      var med = k === "rxT", extraAction = med && cols.indexOf("Action") < 0;
      var quick = opts.testList && k === "labT" && Array.isArray(it[4]);
      var chooser = quick ? '<label class="psy-line"><span>Add test</span><select data-rm-lab-choose aria-label="Add laboratory or diagnostic test"><option value="">Choose test…</option>' + rows.map(function(r,i){return '<option value="'+i+'">'+esc(r)+'</option>';}).join("") + '</select></label>' : "";
      return '<div class="psy-grid-wrap"><span class="psy-lab">' + esc(label) + '</span>'+chooser+'<table class="psy-grid"><thead><tr>' + cols.map(function (c, j) { return '<th>' + esc(extraAction && c === "Action / dose / frequency" ? "Dose / frequency / details" : extraAction && c === "Action / indication" ? "Indication / details" : c) + '</th>' + (extraAction && j === 0 ? '<th>Action</th>' : ''); }).join("") + '</tr></thead><tbody>' + rows.map(function (r, i) {
        var populated=cols.some(function(c,j){return j>0&&Boolean(g[i+"_"+j]);});
        if(opts.gridRows&&Array.isArray(opts.gridRows[k])&&!opts.gridRows[k].includes(i)&&!populated)return "";
        return '<tr'+(quick?' data-rm-lab-row="'+i+'"'+(populated?"":" hidden"):"")+'>' + cols.map(function (c, j) {
          var key = i + "_" + j, cell = g[key] != null ? g[key] : (j === 0 && r ? r : "");
          if (med && c === "Action") return medActionSelect(g, i, cols);
          if (j === 0 && r) return '<th scope="row">' + esc(r) + '</th>';
          if ((k === "labT" || k === "resT") && c === "Interpretation") return '<td><select name="psyg_' + k + '_' + key + '" aria-label="' + esc(c + (r ? " " + r : " row " + (i + 1))) + '">' + labInterpretationOptions(cell) + '</select></td>';
          if (choice && j === 1) return '<td><select name="psyg_' + k + '_' + key + '">' + choice.map(function (o) { return '<option' + (o === cell ? " selected" : "") + '>' + esc(o) + '</option>'; }).join("") + '</select></td>';
          return '<td><input name="psyg_' + k + '_' + key + '" value="' + esc(cell) + '" maxlength="200" aria-label="' + esc(c + (r ? " " + r : " row " + (i + 1))) + '"' + (!j && !r && opts.testList ? ' list="' + esc(opts.testList) + '"' : '') + '></td>' + (extraAction && j === 0 ? medActionSelect(g, i, cols) : '');
        }).join("") + '</tr>';
      }).join("") + '</tbody></table>' + (med ? '<p class="psy-hint">Action documents the plan only; use Medication orders or the chart medication list to make actual prescribing changes.</p>' : '') + '</div>';
    }
    if (t === "sc") {
      var list = Array.isArray(val) ? val : [], n = Math.max(list.length + 1, 3);
      return '<div class="psy-grid-wrap"><p class="psy-hint">For screening results completed outside this chart, enter the tool, score and interpretation (include the date and source if known). Linked chart results above are included automatically.</p><table class="psy-grid"><thead><tr><th>Tool</th><th>Score</th><th>Interpretation</th></tr></thead><tbody>' +
        Array.from({ length: n }, function (_, i) { var r = list[i] || {}; return '<tr><td><input name="psys_' + i + '_tool" value="' + esc(r.tool || "") + '" maxlength="80" aria-label="Screening tool"' + (opts.screenList ? ' list="' + esc(opts.screenList) + '"' : '') + '></td><td><input name="psys_' + i + '_score" value="' + esc(r.score || "") + '" maxlength="40" aria-label="Score"></td><td><input name="psys_' + i + '_interp" value="' + esc(r.interp || "") + '" maxlength="160" aria-label="Interpretation"></td></tr>'; }).join("") + '</tbody></table></div>';
    }
    return "";
  }
  function filledCount(sec, v) { return sec.items.filter(function (it) { var x = v[it[1]]; if (v[it[1] + "_x"] && String(v[it[1] + "_x"]).trim()) return true; return it[0] !== "n" && (Array.isArray(x) ? x.length : x && typeof x === "object" ? Object.keys(x).some(function (q) { return x[q] && !/^\d+_0$/.test(q); }) : !!x); }).length; }
  // opts.part: only that SOAP part ("S", "O", "A", "P" or "B"); opts.before[secId]: html placed first in a section.
  function render(psy, open, opts) {
    var tpl = templateFor(psy); if (!tpl) return "";
    opts = opts || {};
    var v = psy.v || {}, before = opts.before || {}, combined=opts.combinedMedications===true;
    var html = tpl.sections.filter(function (sec) { return (!combined || !isMedicationReview(sec)) && (!opts.part || sec.part === opts.part) && (!opts.only || opts.only.indexOf(sec.id) >= 0) && (!opts.skip || opts.skip.indexOf(sec.id) < 0); }).map(function (sec) {
      var c = filledCount(sec, v), pre = before[sec.id] || "";
      var rx=combined&&sec.id==="rx";
      var items=sec.items.map(function(it){
        if(rx&&it[1]==="rxT")return medicationGrid(psy,it,v,opts);
        if(rx&&it[1]==="action"){
          var legacy=itemText(it,v);return legacy?'<p class="psy-hint">Previously documented section-wide action (not assigned to individual medications): '+esc(legacy)+'</p>':"";
        }
        return itemHtml(it,v,opts);
      }).join("");
      var review=rx?tpl.sections.filter(isMedicationReview).flatMap(function(s){return s.items;}).filter(function(it){return it[0]!=="n"&&(it[1]!=="meds"||Object.values(v.meds||{}).some(Boolean));}).map(function(it){return itemHtml(it,v);}).join(""):"";
      return '<details class="psy-sec" data-psy-sec="' + sec.id + '"' + (open && open[sec.id] ? " open" : "") + '><summary>' + esc(rx?"Medication management & reconciliation":sec.h) + '<span class="muted"> ' + (c ? c + " documented" : "") + '</span></summary><div class="psy-body">' + pre + items + (review?'<details class="med-review-details"><summary>Additional medication response, adherence and history</summary><div class="psy-body">'+review+'</div></details>':"") + '</div></details>';
    }).join("");
    return html ? '<div class="psy-note">' + html + '</div>' : "";
  }
  function renderItems(psy, keys, opts) {
    var tpl = templateFor(psy); if (!tpl) return "";
    var v = psy.v || {};
    return tpl.sections.filter(function(s){return s.part === "O";}).flatMap(function(s){return s.items;}).filter(function(it){return keys.indexOf(it[1]) >= 0;}).map(function(it){return itemHtml(it,v,opts);}).join("");
  }
  function hasPart(tplId, part) { var t = TEMPLATES[tplId]; return !!t && t.sections.some(function (s) { return s.part === part; }); }
  // MDM from the template's problems / data / risk selections (two of three elements).
  var LV = ["Straightforward", "Low", "Moderate", "High"];
  function mdm(psy) {
    var v = (psy && psy.v) || {}, pr = v.mdmProb || [], da = v.mdmData || [], ri = v.mdmRisk || [];
    var P = 0; pr.forEach(function (x) { var l = /threat to life|severe/i.test(x) ? 3 : /multiple|exacerbation|progression|undiagnosed|uncertain|systemic/i.test(x) ? 2 : /stable chronic|acute uncomplicated/i.test(x) ? 1 : 0; if (l > P) P = l; });
    var docs = da.filter(function (x) { return /notes|records|labs|studies|tests|results|imaging/i.test(x); }).length, hist = da.some(function (x) { return /historian/i.test(x); }), interp = da.some(function (x) { return /interpretation/i.test(x); }), disc = da.some(function (x) { return /discussion/i.test(x); });
    var c1 = docs + (hist ? 1 : 0) >= 3, cats = (c1 ? 1 : 0) + (interp ? 1 : 0) + (disc ? 1 : 0);
    var D = cats >= 2 ? 3 : (c1 || interp || disc) ? 2 : (docs >= 2 || hist) ? 1 : 0;
    var R = 0; ri.forEach(function (x) { var l = /intensive|hospitali/i.test(x) ? 3 : /prescription|social determinants/i.test(x) ? 2 : /^low/i.test(x) ? 1 : 0; if (l > R) R = l; });
    var any = pr.length || da.length || ri.length, lv = [P, D, R].sort(function (a, b) { return b - a; })[1];
    return { level: any ? LV[lv] : "", parts: { problems: pr.length ? LV[P] : "", data: da.length ? LV[D] : "", risk: ri.length ? LV[R] : "" } };
  }

  // ---------- Capture ----------
  function capture(form, psy) {
    var tpl = templateFor(psy); if (!tpl) return;
    var v = psy.v = psy.v || {};
    tpl.sections.forEach(function (sec) {
      sec.items.forEach(function (it) {
        var t = it[0], k = it[1];
        if (t === "c" || t === "r") { var ox = form.querySelector('[name="psyx_' + k + '"]'); if (ox) v[k + "_x"] = ox.value; }
        if (k === "action" && !form.querySelector('[name="psy_action"]')) return;
        if (t === "c") v[k] = Array.prototype.map.call(form.querySelectorAll('[name="psy_' + k + '"]:checked'), function (e) { return e.value; });
        if (t === "c" && form.querySelector('[name="psyao_' + k + '"]')) { var ao = Array.prototype.map.call(form.querySelectorAll('[name="psyao_' + k + '"]:checked'), function (e) { return e.value; }); if (ao.length) v[k + "_ao"] = ao; else delete v[k + "_ao"]; }
        else if (t === "r") { var e = form.querySelector('[name="psy_' + k + '"]:checked'); v[k] = e ? e.value : "";
          if (k === "idConf" && form.querySelector('[name="psyid_' + k + '"]')) { var how = Array.prototype.map.call(form.querySelectorAll('[name="psyid_' + k + '"]:checked'), function (e) { return e.value; }); var hx = form.querySelector('[name="psyidx_' + k + '"]'), hn = form.querySelector('[name="psyidn_' + k + '"]'); if (v[k] === "Yes" && how.length) v[k + "_how"] = how; else delete v[k + "_how"]; if (v[k] === "Yes" && hx && hx.value.trim() && how.indexOf("Other") >= 0) v[k + "_howx"] = hx.value.trim().slice(0, 200); else delete v[k + "_howx"]; if (v[k] === "No" && hn && hn.value.trim()) v[k + "_no"] = hn.value.trim().slice(0, 600); else delete v[k + "_no"]; } }
        else if (t === "t" || t === "a") { var x = form.querySelector('[name="psy_' + k + '"]'); if (x) v[k] = x.value; }
        else if (t === "g") { var g = {}; Array.prototype.forEach.call(form.querySelectorAll('[name^="psyg_' + k + '_"]'), function (e) { if (e.value.trim()) g[e.name.slice(("psyg_" + k + "_").length)] = e.value.trim(); }); v[k] = g; if (k === "ros") v.rosPainRow = 1; }
        else if (t === "wmros") { if(form.querySelector("[data-wm-ros]"))v[k]=captureWeightRos(form); }
        else if (t === "sc") { if (!form.querySelector('[name="psys_0_tool"]')) return; var out = []; for (var i = 0; ; i++) { var tl = form.querySelector('[name="psys_' + i + '_tool"]'); if (!tl) break; var r = { tool: tl.value.trim(), score: form.querySelector('[name="psys_' + i + '_score"]').value.trim(), interp: form.querySelector('[name="psys_' + i + '_interp"]').value.trim() }; if (r.tool || r.score || r.interp) out.push(r); } v[k] = out; }
      });
    });
  }

  // ---------- Note text ----------
  function clean(s) { return String(s || "").trim().replace(/\s*\n\s*/g, " "); }
  function itemText(it, v) {
    var t = it[0], k = it[1], label = it[2], x = v[k];
    var other = (t === "c" || t === "r") ? clean(v[k + "_x"]) : "";
    if (t === "c") { var parts = aoText((Array.isArray(x) ? x : []).slice(), v[k + "_ao"]); if (k === "attest") return parts.length ? "Provider attestation: " + parts[0] : ""; if (other) parts.push(other); return parts.length ? label + ": " + parts.join(", ") : ""; }
    if (t === "r" && k === "idConf") { var iv = Array.isArray(x) ? x[0] : x; if (iv === "Yes") return "Identity confirmed: Yes" + idText(v, k); if (iv === "No") return "Identity confirmed: No" + (clean(v[k + "_no"]) ? " \u2014 reason: " + clean(v[k + "_no"]) : " \u2014 reason not documented"); return ""; }
    if (t === "r") { var rv = [clean(x), other].filter(Boolean).join(", "); return rv ? label + ": " + rv : ""; }
    if (t === "t" || t === "a") return clean(x) ? label + ": " + clean(x) : "";
    if (t === "px") { var px = pxLines(x); return px.length ? label + ":\n" + px.map(function (l) { return "- " + l + "."; }).join("\n") : ""; }
    if (t === "wmros") return weightRosText(x,label==="Focused review of systems");
    if (t === "g") {
      if (k === "ros" && v && !v.rosPainRow) { rosMig(v, k); x = v[k]; }
      var cols = it[3], rows = k==="rxT"?Array.from({length:medicationRowCount({v:v})},function(){return "";}):rowsOf(it), g = x || {}, lines = [];
      rows.forEach(function (r, i) {
        var cells = cols.map(function (c, j) { return j === 0 && r ? r : (g[i + "_" + j] || ""); });
        if (k === "rxT") {
          var action = medAction(g, i, cols), idx = cols.indexOf("Action");
          // Use the new action key first; older draft action values remain readable.
          if (idx >= 0) cells[idx] = action;
          if (!cells.some(function(c,j){return j!==idx&&Boolean(c);})) return;
          // The separate action column on legacy combined follow-up grids has
          // its own stable key. Keep existing combined dose/details untouched.
          var tokens = cells.map(function(c,j){return c && j>0 && cols[j]?cols[j]+" "+c:c;});
          if (idx < 0 && action) tokens.splice(1,0,"Action "+action);
          if(g[i+"_reconciliation"])tokens.push("Reconciliation "+g[i+"_reconciliation"]);
          if(g[i+"_response"])tokens.push("Response / adverse effects "+g[i+"_response"]);
          lines.push("- " + tokens.filter(Boolean).join(" \u00b7 "));
          return;
        }
        if (!cells.slice(r || k === "meds" ? 1 : 0).some(Boolean)) return;
        lines.push("- " + cells.map(function (c, j) { return c && j > 0 && cols[j] ? cols[j] + " " + c : c; }).filter(Boolean).join(" \u00b7 "));
      });
      return lines.length ? label + ":\n" + lines.join("\n") : "";
    }
    if (t === "sc") return (Array.isArray(x) ? x : []).map(function (r) { return [r.tool || "Screening", r.score].filter(Boolean).join(": ") + (r.interp ? " \u2014 " + r.interp : ""); }).join("\n");
    return "";
  }
  function text(psy, part, opts) {
    opts = opts || {};
    var tpl = templateFor(psy); if (!tpl) return "";
    var v = psy.v || {};
    return tpl.sections.filter(function (s) { return s.part === part && (!opts.only || opts.only.indexOf(s.id) >= 0) && (!opts.skip || opts.skip.indexOf(s.id) < 0); }).map(function (sec) {
      var body = sec.items.filter(function(it){return !opts.skipMedicationGrid || it[1]!=="rxT";}).map(function (it) { var t=itemText(it,v);return opts.skipMedicationGrid&&it[1]==="action"&&t?"Previously recorded section-wide action (not assigned to rows): "+t:t; }).filter(Boolean);
      if(tpl.family==="wm"&&["hpi","int","ros"].includes(sec.id)){
        var legacy=weightLegacyText(psy,sec.id==="ros"?"ros":"history");
        if(legacy)body.push((sec.id==="ros"?"Previously recorded ROS:":"Previously recorded history details:")+"\n"+legacy);
        if(sec.id==="ros"&&body.length)return body[0].startsWith(sec.h+":\n")?body.join("\n"):sec.h+":\n"+body.join("\n");
      }
      if(psy.tpl==="init"&&sec.id==="ros"){
        var prior=psychLegacyRosText(v);
        if(prior)body.push("Previously recorded ROS:\n"+prior);
        if(body.length)return body[0].startsWith(sec.h+":\n")?body.join("\n"):sec.h+":\n"+body.join("\n");
      }
      if (!body.length) return "";
      if (sec.id === "vs" || sec.id === "enc") return body.join("\n");
      // One entry: no separate section heading. A lone table sits under the section heading without its own label.
      if (body.length === 1) { var one = body[0], nl = one.indexOf(":\n"), lab = one.slice(0, one.indexOf(":")).toLowerCase(); if (nl > 0 && one.indexOf("\n- ") > 0) return sec.h + ":" + one.slice(nl + 1); if (lab === sec.h.toLowerCase()) return one; }
      return sec.h + ":\n" + body.join("\n");
    }).filter(Boolean).join(opts.sectionSpacing ? "\n\n" : "\n");
  }
  function documented(psy) { var tpl = templateFor(psy); if (!tpl) return 0; return tpl.sections.reduce(function (a, s) { return a + filledCount(s, psy.v || {}); }, 0); }

  // ---------- Prefill from the patient's psychiatric intake ----------
  var MAP = {
    dep: { "Sad or depressed": "Depressed mood", "Loss of interest or pleasure": "Anhedonia", "Hopelessness": "Hopelessness", "Guilt or worthlessness": ["Guilt", "Worthlessness"], "Low energy or motivation": ["Low motivation", "Fatigue"], "Frequent crying": "Tearfulness", "Social withdrawal": "Withdrawal" },
    anx: { "Excessive worry": "Excessive worry", "Difficulty controlling worry": "Uncontrollable worry", "Panic attacks": "Panic", "Restlessness": "Restlessness", "Fear of social situations": "Social anxiety", "Avoidance": "Avoidance", "Fear of leaving home": "Phobias" },
    adhd: { "Difficulty concentrating": "Poor sustained attention", "Easily distracted": "Distractibility", "Forgetfulness": "Forgetfulness", "Difficulty completing tasks": "Incomplete tasks", "Poor organization": "Disorganization", "Impulsivity": "Impulsivity", "Hyperactivity": "Motor restlessness", "Procrastination": "Procrastination" },
    man: { "Unusually elevated or irritable mood": "Elevated/expansive mood", "Decreased need for sleep without fatigue": "Decreased need for sleep", "Increased energy or activity": "Increased energy", "Talking more or faster": "Pressured speech", "Unusually increased confidence": "Grandiosity", "Excessive spending or risky behavior": ["Spending", "Risk-taking"], "Unusually increased productivity": "Goal-directed activity" },
    trauma: { "Disturbing memories": "Intrusions", "Nightmares": "Nightmares", "Flashbacks": "Flashbacks", "Avoidance of reminders": "Avoidance", "Constantly on guard": "Hypervigilance", "Easily startled": "Startle", "Emotional numbness": "Numbing", "Feeling disconnected from self or surroundings": "Dissociation" },
    ocd: { "Unwanted repetitive thoughts": "Intrusive thoughts", "Intrusive thoughts": "Intrusive thoughts", "Excessive checking": "Checking", "Excessive cleaning or handwashing": "Washing", "Repetitive rituals": "Mental rituals", "Need for order or symmetry": "Ordering" },
    psy: { "Hearing voices or sounds others do not hear": "Auditory hallucinations", "Seeing things others do not see": "Visual", "Feeling watched or followed": "Paranoia", "Difficulty organizing thoughts": "Disorganized thought/behavior" },
    pers: { "Anger or aggression": "Anger", "Difficulty controlling emotions": "Emotional dysregulation", "Mood swings": "Emotional dysregulation" }
  };
  var GROUP_OF = { mood: ["dep", "pers"], anxiety: ["anx"], attention: ["adhd"], elevated: ["man"], trauma: ["trauma"], ocd: ["ocd"], perception: ["psy"], otherSx: ["pers"] };
  var DETAIL_OF = { mood: "depD", anxiety: "anxD", attention: "adhdD", elevated: "manD", trauma: "traumaD", ocd: "ocdD", perception: "psyD" };
  function add(v, k, vals) { v[k] = v[k] || []; [].concat(vals).forEach(function (x) { if (x && v[k].indexOf(x) < 0) v[k].push(x); }); }
  function mapList(list, table) { var out = []; (list || []).forEach(function (x) { var m = table[x]; if (m) out = out.concat(m); }); return out; }

  // chart: {meds:[{name,strength,dose,route,frequency}], allergies, pcp, screens:[{tool,score,interp}]}
  function prefill(tplId, intake, chart) {
    var v = {}, a = intake && intake.pi, when = intake ? " (patient reported on intake" + (intake.at ? " " + String(intake.at).slice(0, 10) : "") + ")" : "", filled = [];
    chart = chart || {};
    var meds = chart.meds || [];
    // Names only: doses and the full list print from the chart's medication reconciliation.
    if (meds.length) { var g = {}; meds.slice(0, 6).forEach(function (m, i) { g[i + "_0"] = m.name || ""; }); v.meds = g; if (TEMPLATES[tplId].family === "psych") filled.push("current medication names"); }
    if (chart.screens && chart.screens.length) { v.screens = chart.screens.slice(); filled.push("screening results"); }
    common(tplId, chart, v, filled);
    if (TEMPLATES[tplId].family !== "psych") {
      delete v.meds; prefillPc(tplId, intake, chart, v, filled);
      if (intake && intake.hh && !intake.pc) prefillHH(tplId, intake.hh, v, filled);
      if(TEMPLATES[tplId].family==="wm"){
        var reported=v.rosD||"",priorHistory=weightLegacyText({tpl:tplId,v:v},"history");
        // These are intake responses, not a current assessed finding.
        if(reported)v.wmRos={additional:reported+" (intake response; review for today's visit)."};
        var result=finish(tplId,v,filled);if(priorHistory)result.weightHistory=priorHistory;return result;
      }
      return finish(tplId, v, filled);
    }
    if (!a) return finish(tplId, v, filled);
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
      var other = (sx.otherSx || []).filter(function (x) { return !MAP.pers[x]; });
      if (other.length || a.sxOther) v.persD = ["Other concerns on intake: " + other.join(", ").toLowerCase(), a.sxOther].filter(function (x) { return x && !/: $/.test(x); }).join(". ");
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
      add(v, "medhx", mapList(a.medical, { "High blood pressure": "Hypertension", "Diabetes": "Diabetes", "High cholesterol": "Dyslipidemia", "Heart disease": "Cardiovascular disease", "Abnormal heart rhythm": "Arrhythmia", "Thyroid disorder": "Thyroid disorder", "Asthma or chronic lung disease": "Asthma/COPD", "Sleep apnea": "OSA", "Kidney disease": "Renal disease", "Liver disease": "Hepatic disease", "Seizures or epilepsy": "Seizures", "Traumatic brain injury or concussion": "TBI", "Migraines": "Migraine", "Chronic pain": "Chronic pain", "Gastrointestinal disorder": "GI disorder", "Cancer": "Cancer", "Neurological disorder": "Neurological disorder", "HIV": "HIV", "Hepatitis": "Hepatitis", "Sexually transmitted infection (STD)": "STDs", "No significant medical history": "None reported", "Stroke": "Other", "Autoimmune disorder": "Other", "Other": "Other" }));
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
      v.eduOcc = [a.education, a.occupation].filter(Boolean).join("; ");
      var dv = []; if (a.development === "No") dv.push("No delays reported"); if (Y(a.development)) dv.push("Delays"); if (Y(a.specialEd)) dv.push("Special education"); if (dv.length) v.dev = dv;
      v.support = { Yes: "Adequate", Limited: "Limited", No: "Absent" }[a.support] || "";
      add(v, "stress", mapList(a.stressors, { "Financial": "Financial", "Employment": "Work", "Academic": "School", "Relationship": "Relationship", "Family conflict": "Family", "Housing": "Housing", "Legal": "Legal", "Grief or loss": "Bereavement", "Caregiver responsibilities": "Caregiving", "Medical": "Medical", "Other": "Other" }));
      if (!v.stress.length) delete v.stress;
      add(v, "traumaHx", mapList(a.trauma, { "Childhood abuse or neglect": "Childhood abuse/neglect", "Physical abuse": "Physical abuse", "Emotional abuse": "Emotional abuse", "Sexual abuse or assault": "Sexual abuse/assault", "Domestic violence": "Domestic violence", "Military-related trauma": "Military trauma", "Serious accident or injury": "Other", "Unexpected or traumatic loss": "Other", "Other trauma": "Other", "None": "Denied", "Prefer to discuss privately": "Deferred" }));
      if (!v.traumaHx.length) delete v.traumaHx;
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
    return finish(tplId, v, filled);
  }
  function itemOf(tplId, k) { var hit = null; TEMPLATES[tplId].sections.forEach(function (s) { s.items.forEach(function (it) { if (it[1] === k && it[0] !== "n") hit = it; }); }); return hit; }
  // Keep only values this template can show, so nothing hidden ends up in the note.
  function finish(tplId, v, filled) {
    Object.keys(v).forEach(function (k) {
      var it = itemOf(tplId, /_x$/.test(k) ? k.slice(0, -2) : k); if (!it) { delete v[k]; return; }
      if (/_x$/.test(k)) { if (!String(v[k] || "").trim()) delete v[k]; return; }
      if (it[0] === "c") v[k] = [].concat(v[k]).filter(function (x) { return it[3].indexOf(x) >= 0; });
      if (it[0] === "r" && it[3].indexOf(v[k]) < 0) v[k] = "";
      if (v[k] === "" || v[k] == null || (Array.isArray(v[k]) && !v[k].length) || (typeof v[k] === "object" && !Array.isArray(v[k]) && !Object.keys(v[k]).length)) delete v[k];
    });
    return { v: v, filled: filled };
  }
  // Visit details and carry-forward from the last signed note of the same kind.
  function common(tplId, chart, v, filled) {
    var fam = TEMPLATES[tplId].family, fu = /fu$/.test(tplId), tele = chart.modality === "Telehealth", pcfu = fu && fam !== "psych";
    if (chart.modality) v.modality = tele ? (/^(pc|wm)init$/.test(tplId) ? "Telehealth" : "Video") : (fam === "psych" ? "In person" : "In-person");
    if (chart.vitals && !tele) v.vsSrc = { init: "Clinic measured", fu: "Measured", pcinit: "Clinic measured", pcfu: "Clinic", wminit: "Clinic measured", wmfu: "Clinic" }[tplId];
    var meds = (chart.meds || []), rxIt = itemOf(tplId, "rxT");
    if (meds.length && rxIt) {
      var cols = rxIt[3], rg = {}, dc = -1, ic = -1;
      cols.forEach(function (c, j) { if (j && dc < 0 && /dose/i.test(c)) dc = j; if (j && ic < 0 && /indication/i.test(c) && !/dose/i.test(c)) ic = j; });
      meds.forEach(function (m, i) { rg[i + "_0"] = m.name; if(m.id)rg[i+"_chartId"]=m.id; var d = [m.strength, m.dose, m.route, m.frequency].filter(Boolean).join(" "); if (d && dc > 0) rg[i + "_" + dc] = d; if (m.indication && ic > 0) rg[i + "_" + ic] = m.indication; });
      v.rxT = rg; filled.push("current medications in the medication plan");
    }
    var last = chart.last; if (!fu || !last) return;
    var lv = last.v || {}, dx = last.dx || [];
    if (dx.length) { var g = {}; dx.slice(0, tplId === "fu" ? 3 : 4).forEach(function (d, i) { g[i + "_0"] = d[1] + " (" + d[0] + ")"; }); v[tplId === "fu" ? "dxT" : "probs"] = g; }
    if (pcfu) { if (last.date) v.lastVisit = last.date; if (lv.goals && typeof lv.goals === "string") v.goals = lv.goals; else if (lv.lifeD) v.goals = lv.lifeD; }
    if (tplId === "fu") {
      ["rf", "pf", "monAP", "monMS", "monAD", "monCS", "int"].forEach(function (k) { if (Array.isArray(lv[k]) && lv[k].length) v[k] = lv[k].slice(); });
      if (lv.goals && typeof lv.goals === "object") { var gg = {}, n = 0, prevRows = last.tpl === "init" ? ["Symptoms", "Function", "Sleep", "Adherence", "Safety", "Individualized"] : null;
        Object.keys(lv.goals).forEach(function (key) { var p = key.split("_"), r = +p[0], c = +p[1]; if (n >= 2) return; if (prevRows) { if (c === 1) { gg[n + "_0"] = prevRows[r]; gg[n + "_1"] = lv.goals[key]; var tf = lv.goals[r + "_2"]; if (tf) gg[n + "_2"] = tf; n++; } } else if (r < 2) gg[key] = lv.goals[key]; });
        if (Object.keys(gg).length) v.goals = gg; }
    }
    filled.push("last signed note (" + (last.date || "") + ")");
  }

  // ---------- Primary care (initial evaluation and follow-up) ----------
  var NEG = "Negative as assessed";
  var ros = function (k, label, opts) { return ["c", k, label, L(NEG + "|" + opts + "|" + NA)]; };
  var PCINIT = [
    { id: "enc", part: "S", h: "Encounter details", items: [
      ["c", "visit", "Visit type", L("Establish care|New patient evaluation|Annual physical|Acute complaint|Chronic disease management|Hospital discharge follow-up|Other")],
      ["r", "modality", "Modality", L("In-person|Telehealth")],
      ["c", "source", "History obtained from", L("Patient|Caregiver|Records")],
      ["r", "reliability", "Reliability", L("Good|Fair|Limited")], ["r", "idConf", "Identity confirmed", ["Yes", "No"]]] },
    { id: "hpi", part: "S", h: "History of present illness", items: [
      ["c", "reasons", "Visit focus", L("Establish care|Routine evaluation|Medication management/refills|New symptoms|Chronic conditions|Lab review|Preventive care|Other")],
      ["t", "onset", "Onset"], ["t", "location", "Location"], ["t", "duration", "Duration"], ["t", "quality", "Quality"],
      ["t", "aggr", "Aggravating factors"], ["t", "reliev", "Relieving factors"], ["t", "timing", "Timing/frequency"],
      ["t", "sev", "Severity (0\u201310)"], ["t", "assoc", "Associated symptoms"],
      ["c", "course", "Course", L("New onset|Stable|Improving|Worsening|Intermittent|Recurrent")],
      ["t", "prevEval", "Previous evaluation/treatment"]] },
    { id: "pmh", part: "S", h: "Past medical history", items: [
      ["c", "cv", "Cardiovascular", L("None reported|Hypertension|Hyperlipidemia|CAD|MI|Heart failure|Arrhythmia|Peripheral vascular disease|Stroke/TIA|VTE")],
      ["c", "endo", "Endocrine/metabolic", L("None reported|Type 1 diabetes|Type 2 diabetes|Prediabetes|Hypothyroidism|Hyperthyroidism|Obesity|Metabolic syndrome|PCOS")],
      ["c", "resp", "Respiratory", L("None reported|Asthma|COPD|OSA|Chronic respiratory disease")],
      ["c", "gi", "Gastrointestinal", L("None reported|GERD|Peptic ulcer|IBS|IBD|Chronic liver disease|MASLD|Gallbladder disease|Pancreatitis")],
      ["c", "renal", "Renal/GU", L("None reported|CKD|Nephrolithiasis|Recurrent UTI|BPH|Incontinence")],
      ["c", "neuro", "Neurological/musculoskeletal", L("None reported|Migraine|Seizures|Neuropathy|Osteoarthritis|Rheumatoid arthritis|Osteoporosis|Chronic pain|Back pain")],
      ["c", "psyo", "Psychiatric/other", L("Depression|Anxiety|Bipolar disorder|ADHD|PTSD|Substance use disorder|Cancer|Anemia|Autoimmune disorder|Immunodeficiency|Chronic infection|HIV|Hepatitis|STDs|No significant history reported")],
      ["t", "pmhD", "Additional diagnoses"]] },
    { id: "surg", part: "S", h: "Surgical and hospitalization history", items: [
      ["c", "surg", "Surgical history", L("None reported|Appendectomy|Cholecystectomy|Hysterectomy|Cesarean section|Bariatric surgery|Orthopedic surgery|Cardiac procedure|Other")],
      ["g", "surgT", "Surgeries and hospitalizations", ["Surgery/hospitalization", "Date", "Indication"], 4]] },
    { id: "meds", part: "S", h: "Medication review", items: [
      ["n", "The medication list prints from the chart\u2019s medication reconciliation; it is not repeated here."],
      ["c", "medRev", "Medication review", L("Reconciled|Prescription reviewed|OTC reviewed|Supplements reviewed|None reported")],
      ["c", "adh", "Adherence", L("Adherent by report|Occasional missed doses|Frequent missed doses|Access difficulties|Side effects")],
      ["t", "pharmacy", "Pharmacy"]] },
    { id: "alg", part: "S", h: "Allergies", items: [
      ["c", "algT", "Allergy types", L("NKDA reported|Medication|Food|Environmental|Latex")],
      ["g", "algRows", "Allergy list", ["Allergen", "Reaction", "Severity"], 3]] },
    { id: "fam", part: "S", h: "Family history", items: [
      ["c", "fam", "Family history", L("Hypertension|Diabetes|Hyperlipidemia|Premature cardiovascular disease|Stroke|Sudden cardiac death|Breast cancer|Colorectal cancer|Prostate cancer|Ovarian cancer|Other cancer|Thyroid disease|Kidney disease|Psychiatric illness|Substance use disorder|Dementia|None reported|Unknown/adopted")],
      ["t", "famD", "Relatives and age at diagnosis"]] },
    { id: "soc", part: "S", h: "Social history", items: [
      ["r", "rel", "Relationship status", L("Single|Married/partnered|Divorced|Separated|Widowed")],
      ["r", "employ", "Employment", L("Employed|Self-employed|Student|Retired|Unemployed|Disabled")],
      ["t", "occ", "Occupation"],
      ["r", "living", "Lives", L("Alone|Family|Partner|Assisted living|Other")],
      ["c", "tob", "Tobacco", L("Never tobacco|Former|Current|Cigarettes|Vaping|Smokeless")],
      ["t", "packs", "Packs/day, years, pack-years, quit date"],
      ["r", "alc", "Alcohol", L("Alcohol denied|Occasional|Regular|Problematic use history")],
      ["t", "drinks", "Drinks per week"],
      ["c", "subs", "Substances", L("Substances denied|Cannabis|Other|Prior substance use disorder")],
      ["t", "subsD", "Substance details"]] },
    { id: "life", part: "S", h: "Lifestyle and social needs", items: [
      ["r", "act", "Physical activity", L("Sedentary|Light activity|Moderate|Vigorous")],
      ["c", "diet", "Diet", L("Balanced diet|High sodium|High carbohydrate|Processed foods|Dietary restrictions")],
      ["t", "dietD", "Diet and activity details"],
      ["t", "sleepHrs", "Sleep hours per night"],
      ["c", "sdoh", "Social needs", L("No social concerns identified|Food insecurity|Housing instability|Transportation|Financial difficulties|Medication affordability|Limited support|Safety concerns|Healthcare access barriers")]] },
    { id: "repro", part: "S", h: "Sexual and reproductive history", items: [
      ["r", "sexual", "Sexual activity", L("Sexually active|Not active|Deferred")],
      ["c", "contra", "Contraception", L("No contraception|Oral|IUD|Implant|Barrier|Sterilization|Other|N/A")],
      ["r", "sti", "STI history", L("STI history denied|Reported|Unknown")],
      ["c", "preg", "Pregnancy status", L("Pregnancy denied|Pregnant|Possible pregnancy|Planning pregnancy|Breastfeeding|N/A")],
      ["t", "lmp", "LMP, G/P"],
      ["c", "menses", "Menstrual status", L("Regular|Irregular|Amenorrhea|Perimenopausal|Postmenopausal")],
      ["t", "reproD", "Additional reproductive concerns"]] },
    { id: "ros", part: "S", h: "Review of systems", items: [
      ["n", "Select only findings assessed; unchecked findings do not imply negative responses."],
      ros("rCon", "Constitutional", "Fever|Chills|Fatigue|Night sweats|Weight gain|Unintentional weight loss"),
      ros("rPain", "Pain", "Pain present"),
      ros("rEye", "Eyes", "Visual changes|Eye pain|Blurred vision"),
      ros("rEnt", "ENT", "Hearing changes|Ear pain|Tinnitus|Congestion|Sore throat|Dysphagia"),
      ros("rCv", "Cardiovascular", "Chest pain|Palpitations|Edema|Orthopnea|Exertional dyspnea"),
      ros("rResp", "Respiratory", "Cough|Dyspnea|Wheezing|Hemoptysis"),
      ros("rGi", "GI", "Abdominal pain|Nausea|Vomiting|Diarrhea|Constipation|Heartburn|Blood in stool|Bowel changes"),
      ros("rGu", "GU", "Dysuria|Frequency|Urgency|Hematuria|Nocturia|Incontinence"),
      ros("rMsk", "Musculoskeletal", "Joint pain|Myalgia|Back pain|Swelling|Stiffness|Reduced mobility"),
      ros("rSkin", "Skin", "Rash|Pruritus|Lesions|Wounds|Mole changes"),
      ros("rNeuro", "Neurological", "Headache|Dizziness|Syncope|Weakness|Numbness|Tremor|Memory changes"),
      ros("rEndo", "Endocrine", "Polyuria|Polydipsia|Heat intolerance|Cold intolerance"),
      ros("rHem", "Hematologic/lymphatic", "Bruising|Bleeding|Lymphadenopathy"),
      ros("rAll", "Allergic/immunologic", "Seasonal allergies|Recurrent infections"),
      ros("rPsy", "Psychiatric", "Depression|Anxiety|Sleep disturbance|Mood changes|Suicidal ideation"),
      ["t", "rosD", "Pertinent ROS findings"]] },
    { id: "vs", part: "O", h: "Vital signs", items: [
      ["n", "Vital sign values come from the Vitals panel above; add only what it does not hold."],
      ["t", "bp2", "Repeat BP"], ["t", "pain", "Pain (0\u201310)"],
      ["r", "vsSrc", "Vital signs source", L("Clinic measured|Patient reported|Remote device|Not obtained")]] },
    { id: "pe", part: "O", h: "Physical examination", items: [
      ["n", "Document only findings actually examined or observed."],
      ["c", "pGen", "General", L("Alert/oriented|Well appearing|No acute distress|Ill appearing|Uncomfortable|Not assessed")],
      ["c", "pHead", "Head", L("Normocephalic|Atraumatic|Abnormal findings|Not assessed")],
      ["c", "pEye", "Eyes", L("PERRLA|EOM intact|Conjunctivae clear|Sclerae anicteric|Pallor|Abnormal findings|Not assessed")],
      ["c", "pEar", "Ears", L("External ears normal|Canals clear|TM intact|TM without erythema|Cerumen|TM erythema|Effusion|Not assessed")],
      ["c", "pNose", "Nose/sinuses", L("Patent|Normal mucosa|Congestion|Rhinorrhea|Sinus tenderness|Not assessed")],
      ["c", "pMouth", "Mouth/throat", L("Moist mucosa|Oropharynx clear|No erythema|No exudate|Erythema|Tonsillar enlargement|Oral lesions|Not assessed")],
      ["c", "pNeck", "Neck", L("Supple|Full ROM|No adenopathy|No thyromegaly|No nodules|No bruit|Adenopathy|Thyromegaly|Nodule|Not assessed")],
      ["c", "pCv", "Cardiovascular", L("Regular rate/rhythm|Normal S1/S2|No murmur|Pulses intact|Tachycardia|Bradycardia|Irregular rhythm|Murmur|Diminished pulses|Not assessed")],
      ["c", "pResp", "Respiratory", L("Normal effort|Clear bilaterally|No wheezes/rales/rhonchi|Wheezing|Crackles|Rhonchi|Diminished sounds|Increased effort|Not assessed")],
      ["c", "pAbd", "Abdomen", L("Soft|Nontender|Nondistended|Bowel sounds present|No masses|No hepatosplenomegaly|Tenderness|Distention|Guarding|Rebound|Mass|Not assessed")],
      ["c", "pMsk", "Musculoskeletal", L("Normal ROM in examined joints|No swelling|No deformity|Normal gait|Reduced ROM|Tenderness|Swelling|Gait abnormality|Not assessed")],
      ["c", "pExt", "Extremities", L("No edema|No cyanosis|No clubbing|Edema|Unilateral swelling|Varicosities|Not assessed")],
      ["c", "pSkin", "Skin", L("Warm/dry|Intact examined areas|No rash examined areas|Rash|Lesion|Ulcer|Erythema|Pallor|Jaundice|Not assessed")],
      ["c", "pNeuro", "Neurological", L("Alert/oriented|CN grossly intact on exam|Strength intact|Sensation intact|No focal deficits on exam|Weakness|Sensory deficit|Tremor|Abnormal reflexes|Coordination impairment|Not assessed")],
      ["c", "pPsy", "Psychiatric", L("Appropriate mood/affect|Cooperative|Normal speech|Logical thought|Anxious|Depressed|Agitated|Abnormal thought content|Not assessed")],
      ["c", "pSens", "GU/breast/rectal", L("Not indicated|Deferred|Declined|Performed with consent|Chaperone present")],
      ["t", "chap", "Chaperone and sensitive exam findings"],
      ["c", "pLim", "Exam limitations", L("Telehealth limitation|Patient declined portion|Physical limitation|Other")],
      ["t", "peD", "Additional exam findings"]] },
    { id: "lab", part: "O", h: "Laboratory and diagnostic review", items: [
      ["c", "labRev", "Data reviewed", L("Records reviewed|Labs reviewed|Imaging reviewed|No recent results|Outside records requested")],
      ["g", "labT", "Results", ["Test", "Result", "Date", "Interpretation"], ["CBC", "CMP/BMP", "A1c", "Lipid panel", "TSH", "eGFR", "Urinalysis", "Other"]],
      ["t", "labD", "Pertinent findings"]] },
    { id: "scr", part: "O", h: "Screening assessments", items: [["sc", "screens", "Screening assessments"], ["t", "scrD", "Interpretation and actions"]] },
    { id: "prev", part: "O", h: "Preventive care", items: [
      ["g", "prevT", "Preventive screening status", ["Screening", "Status", "Last date / result"], ["Breast cancer", "Cervical cancer", "Colorectal cancer", "Lung cancer", "Prostate cancer discussion", "Osteoporosis", "Diabetes", "Lipids", "HIV", "Hepatitis C", "Hepatitis B", "AAA", "Depression", "Dental", "Vision"], ["", "Current", "Due", "N/A", "Unknown"]],
      ["a", "prevHistory", "Other patient-reported preventive history (clarify test/date)"],
      ["n", "Eligibility depends on age, risk, history and applicable guidelines."]] },
    { id: "imm", part: "O", h: "Immunization review", items: [
      ["g", "immT", "Immunizations", ["Vaccine", "Status", "Date / notes"], ["Influenza", "COVID-19", "Tdap/Td", "Pneumococcal", "Zoster", "Hepatitis A", "Hepatitis B", "HPV", "RSV", "MMR", "Varicella"], ["", "Current", "Due", "Declined", "N/A"]],
      ["c", "immRev", "Immunization review", L("Records unavailable|Registry reviewed|Recommendations discussed")],
      ["t", "immD", "Vaccine dates and reactions"]] },
    { id: "asmt", part: "A", h: "Clinical assessment", items: [
      ["n", "Diagnosis codes and your overall impression are entered in the Assessment section below."],
      ["c", "common", "Problems assessed", L("Establish care|Routine adult examination|Hypertension|Hyperlipidemia|Type 2 diabetes|Prediabetes|Obesity|Overweight|Hypothyroidism|GERD|Asthma|COPD|CKD|Chronic pain|Osteoarthritis|Depression|Anxiety|Tobacco use|Medication management|Preventive needs|Other")],
      ["g", "probs", "Problem assessment", ["Problem", "Findings / differential / rationale"], 3]] },
    { id: "rx", part: "P", h: "Pharmacological management", items: [
      ["c", "action", "Medication action", L("Continue|Initiate|Increase|Decrease|Discontinue|Refill|Reconcile|No medication indicated|Defer pending evaluation")],
      ["g", "rxT", "Medication plan", ["Medication", "Action", "Dose/frequency", "Indication"], 6],
      ["t", "rxD", "Instructions and rationale"],
      ["c", "edu", "Medication counseling", L("Risks/benefits|Alternatives|Side effects|Interactions|Adherence|Questions addressed|Understanding demonstrated")]] },
    { id: "tests", part: "P", h: "Testing", items: [
      ["n", "Place lab, imaging and diagnostic orders in Orders below so they are tracked; they print with the note."],
      ["t", "testD", "Testing indication and timing"],
      ["c", "pcpLabs", "Labs requested from PCP", L("CBC|CMP|BMP|Lipid panel|A1c|TSH|Vitamin D|B12/folate|Iron/ferritin|Urinalysis|Lithium level|Valproate level|ECG|Other")],
      ["t", "pcpLabsD", "PCP lab request: reason, timing and where results go"]] },
    { id: "chronic", part: "P", h: "Chronic disease management", items: [
      ["c", "htn", "Hypertension", L("Home BP|DASH|Sodium reduction|Medication management|Individualized BP goal")], ["t", "bpGoal", "BP goal"],
      ["c", "dm", "Diabetes/prediabetes", L("Glycemic monitoring|A1c goal|Diet counseling|Hypoglycemia education|Foot exam|Retinal referral|Renal monitoring|Medication management")], ["t", "a1cGoal", "A1c goal"],
      ["c", "lip", "Hyperlipidemia", L("ASCVD risk|Statin discussion|Diet|Lipid monitoring|Medication management")],
      ["c", "obes", "Obesity", L("Weight counseling|Nutrition plan|Activity|Medication discussion|Referral")],
      ["t", "chronD", "Other condition plan"]] },
    { id: "prevP", part: "P", h: "Preventive care plan", items: [
      ["c", "prevP", "Preventive care", L("Screening reviewed|Cancer screening ordered|Vaccines recommended|Vaccines administered|Vaccines declined|Dental|Vision|Fall prevention|Advance care planning|Sexual health|STI prevention")],
      ["t", "prevD", "Recommendations"]] },
    { id: "lifeP", part: "P", h: "Lifestyle and education", items: [
      ["c", "lifeEdu", "Education provided", L("Balanced nutrition|Mediterranean diet|DASH|Reduce sodium|Reduce sugar|Weight management|Activity as tolerated|Resistance training|Hydration as appropriate|Sleep hygiene|Stress management|Tobacco cessation|Alcohol reduction|Substance counseling|Adherence|Home BP|Home glucose|Disease education")],
      ["t", "lifeD", "Individualized recommendations"]] },
    { id: "ref", part: "P", h: "Referrals and coordination", items: [
      ["c", "refs", "Referrals", L("Cardiology|Endocrinology|GI|Nephrology|Neurology|Pulmonology|Dermatology|Orthopedics|Rheumatology|Urology|Gynecology|Psychiatry|Psychotherapy|PT|OT|Dietitian|Weight management|Social work|Other|None indicated")],
      ["c", "coord", "Coordination", L("Prior PCP records requested|Specialist records requested|Outside records reviewed|Plan communicated|Release obtained")],
      ["t", "refD", "Referral indication"]] },
    { id: "fu", part: "P", h: "Follow-up focus", items: [
      ["n", "Interval and return precautions are set in Follow-up and return precautions below."],
      ["c", "fuFor", "Follow-up for", L("Labs|Diagnostic results|Medication response|BP|Diabetes|Chronic disease|Preventive care|Acute symptoms")],
      ["c", "understand", "Plan review", L("Plan reviewed|Questions addressed|Patient agreed|Return precautions|Emergency precautions|Worsening symptoms instructions")],
      ["t", "fuD", "Specific precautions"]] },
    { id: "mdm", part: "B", h: "Medical decision-making", items: [
      ["c", "mdmProb", "Problems addressed", L("Minor/self-limited|Stable chronic|Acute uncomplicated|Multiple stable chronic|Chronic exacerbation/progression|Undiagnosed uncertain prognosis|Acute systemic symptoms|Severe exacerbation|Threat to life/bodily function")],
      ["c", "mdmData", "Data", L("Prior records|External notes|Labs|Imaging|Tests ordered|Independent historian|Eligible independent interpretation|External clinician discussion")],
      ["c", "mdmRisk", "Management risk", L("Minimal|Low|Prescription management|Social determinants significantly limit treatment|Intensive toxicity monitoring|Hospitalization decision|Other")],
      ["a", "mdmD", "MDM rationale"],
      ["n", "Overall MDM, minutes and the final CPT (99202\u201399205, 99385\u201399387, G0402, G0438, G0439) are recorded in the Coding assistant."],
      ["c", "attest", "Provider attestation", ["I attest that this documentation accurately reflects the history, examination, assessment, medical decision-making, counseling and treatment plan for this encounter."]]] }
  ];
  var PCFU = [
    { id: "enc", part: "S", h: "Encounter details", items: [
      ["r", "modality", "Modality", L("In-person|Video|Audio-only")],
      ["c", "visit", "Visit type", L("Chronic disease follow-up|Acute concern|Medication refill|Results review|Post-discharge")],
      ["t", "lastVisit", "Last visit"], ["r", "idConf", "Identity confirmed", ["Yes", "No"]]] },
    { id: "int", part: "S", h: "Interval history", items: [
      ["c", "course", "Course", L("Improving|Stable|Worsening|New symptoms|Resolved")],
      ["t", "onset", "Onset/duration"], ["t", "location", "Location/quality"], ["t", "sev", "Severity (0\u201310)"],
      ["t", "trig", "Triggers/relief"], ["t", "assoc", "Associated symptoms"],
      ["c", "events", "Interval events", L("No interval changes reported|New diagnosis|Hospital/ED visit|New specialist care")],
      ["t", "eventsD", "Interval event details"]] },
    { id: "medrev", part: "S", h: "Medication and history review", items: [
      ["c", "review", "Reviewed", L("Medications reconciled|Allergies verified|History reviewed/updated")],
      ["c", "adh", "Adherence", L("Adherent by report|Missed doses|Stopped medication|Access barriers|Side effects")],
      ["t", "medD", "Medication changes, adverse effects and barriers"],
      ["t", "algD", "New allergies, reactions or history changes"]] },
    { id: "ros", part: "S", h: "Pertinent review of systems", items: [
      ["c", "rosPos", "Symptoms present", L("Fever/chills|Fatigue|Weight change|Pain|Chest pain|Palpitations|Edema|Dyspnea|Cough|Wheezing|Abdominal pain|Nausea/vomiting|Bowel changes|Urinary symptoms|Joint/back pain|Rash|Headache|Dizziness/syncope|Weakness/numbness|Polyuria/polydipsia|Mood/sleep concerns")],
      ["t", "rosNeg", "Pertinent negatives and other findings"],
      ["t", "home", "Home BP/glucose, lifestyle and functional changes"]] },
    { id: "vs", part: "O", h: "Vital signs", items: [
      ["n", "Vital sign values come from the Vitals panel above; add only what it does not hold."],
      ["t", "bp2", "Repeat BP"], ["t", "pain", "Pain (0\u201310)"],
      ["r", "vsSrc", "Vital signs source", L("Clinic|Patient|Remote|Not obtained")]] },
    { id: "pe", part: "O", h: "Focused examination", items: [
      ["n", "Select only observed or examined findings; unmarked items are not presumed normal."],
      ["c", "pGen", "General", L("Alert|Well appearing|No acute distress|Ill appearing|Not assessed")],
      ["c", "pHeent", "HEENT/neck", L("Normocephalic|Moist mucosa|Neck supple|Lymphadenopathy|Not assessed")],
      ["c", "pCv", "Cardiac", L("Regular rhythm|Normal S1/S2|Murmur|Irregular rhythm|Not assessed")],
      ["c", "pResp", "Pulmonary", L("Normal effort|Clear to auscultation|Wheezing|Crackles|Not assessed")],
      ["c", "pAbd", "Abdomen", L("Soft|Nontender|Nondistended|Tenderness|Not assessed")],
      ["c", "pExt", "Extremities/MSK", L("No edema|Edema|Normal gait|Reduced ROM|Tenderness|Not assessed")],
      ["c", "pSkin", "Skin", L("Warm/dry|Rash|Lesion/wound|Not assessed")],
      ["c", "pNeuro", "Neurologic", L("Alert/oriented|No focal deficits on exam|Weakness|Sensory change|Not assessed")],
      ["c", "pPsy", "Psychiatric", L("Appropriate affect|Cooperative|Anxious|Depressed|Not assessed")],
      ["t", "peD", "Additional findings and telehealth limitations"]] },
    { id: "res", part: "O", h: "Results and monitoring", items: [
      ["g", "resT", "Results", ["Test / measure", "Result / date", "Interpretation"], 3],
      ["c", "resSt", "Results status", L("Records reviewed|Results reviewed with patient|Pending results|No new data")],
      ["sc", "screens", "Screening scores"],
      ["t", "homeR", "Home readings"]] },
    { id: "asmt", part: "A", h: "Problem status", items: [
      ["n", "Diagnosis codes and the overall assessment are entered in the Assessment section below."],
      ["c", "status", "Overall status", L("Stable|Controlled|Improving|Uncontrolled|Exacerbation|New problem")],
      ["g", "probs", "Problems", ["Problem", "Status / clinical reasoning"], 4],
      ["a", "ddx", "Differential diagnosis and rationale"]] },
    { id: "rx", part: "P", h: "Medication management", items: [
      ["c", "action", "Medication action", L("Continue medication|Start|Increase|Decrease|Stop|Refill|Defer")],
      ["g", "rxT", "Medication plan", ["Medication", "Dose / route / frequency", "Action / indication"], 6],
      ["c", "edu", "Counseling", L("Risks/benefits reviewed|Side effects discussed|Adherence counseling|Shared decision-making")]] },
    { id: "orders", part: "P", h: "Orders, lifestyle and prevention", items: [
      ["n", "Place lab, imaging and referral orders in Orders below so they are tracked; problem-by-problem plans go in Plan by problem."],
      ["t", "ordD", "Testing indication, timing and referrals"],
      ["c", "pcpLabs", "Labs requested from PCP", L("CBC|CMP|BMP|Lipid panel|A1c|TSH|Vitamin D|B12/folate|Iron/ferritin|Urinalysis|Lithium level|Valproate level|ECG|Other")],
      ["t", "pcpLabsD", "PCP lab request: reason, timing and where results go"],
      ["c", "life", "Lifestyle", L("Nutrition|Exercise|Tobacco cessation|Alcohol counseling|Sleep|Home BP/glucose monitoring")],
      ["t", "goals", "Individualized goals"],
      ["c", "prevP", "Preventive care", L("Screenings reviewed|Vaccines reviewed|Orders placed|Deferred/declined")],
      ["t", "prevD", "Due preventive items and actions"]] },
    { id: "fu", part: "P", h: "Disposition", items: [
      ["n", "Interval and return precautions are set in Follow-up and return precautions below."],
      ["t", "nextFor", "Next visit purpose"],
      ["t", "pending", "Pending results: responsible clinician and communication plan"],
      ["c", "understand", "Patient understanding", L("Patient understands plan|Questions addressed|Patient declined recommendation")],
      ["t", "instr", "Additional instructions"]] },
    { id: "mdm", part: "B", h: "Medical decision-making", items: [
      ["c", "mdmProb", "Problems addressed", L("Minor/self-limited|Stable chronic illness|Acute uncomplicated illness|Multiple stable chronic illnesses|Chronic exacerbation|Undiagnosed problem with uncertain prognosis|Acute systemic illness|Threat to life or bodily function")],
      ["c", "mdmData", "Data", L("External notes|Test results|Tests ordered|Independent historian|Independent interpretation|External clinician discussion")],
      ["c", "mdmRisk", "Management risk", L("Minimal|Low|Prescription management|Intensive toxicity monitoring|Hospitalization decision")],
      ["a", "mdmD", "Supporting MDM rationale"],
      ["n", "Overall MDM, minutes and the final CPT are recorded in the Coding assistant. Checkboxes alone do not establish MDM level."],
      ["c", "attest", "Provider attestation", ["I attest that the note reflects the history, examination, assessment and plan actually performed or obtained."]]] }
  ];

  var PMH_SYS = ["cv", "endo", "resp", "gi", "renal", "neuro"];
  // "None reported" only for systems with nothing else selected.
  function pmhNone(v, systems) { (systems || PMH_SYS).forEach(function (k) { if (!(v[k] || []).length) v[k] = ["None reported"]; }); }
  // Weight management health history (intake.hh) -> past medical history.
  function prefillHH(tplId, h, v, filled) {
    if (/fu$/.test(tplId) || !h) return;
    var clarify = [], notes = [];
    var H = { "High blood pressure": ["cv", "Hypertension"], "High cholesterol": ["cv", "Hyperlipidemia"], "Heart attack / coronary artery disease": ["cv", "CAD"], "Heart failure / cardiomyopathy": ["cv", "Heart failure"], "Irregular heartbeat / arrhythmia": ["cv", "Arrhythmia"], "Stroke / TIA (mini-stroke)": ["cv", "Stroke/TIA"], "Blood clots (DVT or PE)": ["cv", "VTE"] };
    var M = { "Sleep apnea": ["resp", "OSA"], "Kidney disease": ["renal", "CKD"], "Liver disease / hepatitis": ["gi", "Chronic liver disease"], "Pancreatitis": ["gi", "Pancreatitis"], "Gallbladder disease": ["gi", "Gallbladder disease"], "Seizures / epilepsy": ["neuro", "Seizures"], "Cancer (other than thyroid)": ["psyo", "Cancer"], "HIV": ["psyo", "HIV"], "Hepatitis": ["psyo", "Hepatitis"], "Sexually transmitted infection (STD)": ["psyo", "STDs"] };
    var C = { "Heart valve disease / heart murmur": "heart valve disease / murmur", "Pacemaker / defibrillator / heart surgery": "pacemaker, defibrillator or heart surgery", "Diabetes / prediabetes": "diabetes or prediabetes (clarify type)", "Thyroid disorder (non-cancer)": "thyroid disorder (clarify type)", "Asthma / COPD": "asthma or COPD (clarify which)", "Gastroparesis (slow stomach emptying)": "gastroparesis", "Acid reflux / chronic digestive problems": "acid reflux or chronic digestive problems (clarify)" };
    var P = { "Depression": "Depression", "Anxiety / panic disorder": "Anxiety", "ADHD": "ADHD", "Bipolar disorder": "Bipolar disorder", "PTSD / trauma-related disorder": "PTSD", "Substance use disorder": "Substance use disorder" };
    var heart = h.heart || [], med = h.medical || [], mental = h.mental || [];
    heart.forEach(function (x) { if (H[x]) add(v, H[x][0], [H[x][1]]); else if (C[x]) clarify.push(C[x]); });
    med.forEach(function (x) { if (M[x]) add(v, M[x][0], [M[x][1]]); else if (C[x]) clarify.push(C[x]); });
    if (med.indexOf("Liver disease / hepatitis") >= 0) clarify.push("liver disease / hepatitis (clarify whether hepatitis)");
    mental.forEach(function (x) { if (P[x]) add(v, "psyo", [P[x]]); else if (["OCD", "Psychosis / schizophrenia", "Eating disorder", "Psychiatric hospitalization", "Other mental health condition"].indexOf(x) >= 0) clarify.push(x.toLowerCase()); });
    if (heart.indexOf("None known / no history") >= 0) pmhNone(v, ["cv"]);
    if (med.indexOf("None known / no history") >= 0) pmhNone(v, ["endo", "resp", "gi", "renal", "neuro"]);
    if (heart.indexOf("None known / no history") >= 0 && med.indexOf("None known / no history") >= 0 && (!mental.length || mental.indexOf("None known / no history") >= 0) && !(v.psyo || []).length) v.psyo = ["No significant history reported"];
    if (heart.indexOf("Unsure") >= 0) notes.push("unsure about heart history");
    if (med.indexOf("Unsure") >= 0) notes.push("unsure about other medical history");
    if (h.heartOther) notes.push("other heart condition: " + h.heartOther);
    if (h.medicalOther) notes.push("other: " + h.medicalOther);
    var d = [clarify.length && "Patient reported: " + clarify.join(", "), notes.length && notes.join("; ")].filter(Boolean);
    if (d.length && !v.pmhD) v.pmhD = d.join(". ") + " (intake)";
    if (heart.length || med.length || mental.length) filled.push("past medical history from the health history");
  }
  function prefillPc(tplId, intake, chart, v, filled) {
    var a = intake && intake.pc, mp = function (list, table) { return mapList(list, table); };
    if (/fu$/.test(tplId) || !a) return;
    var has = function (k) { return Array.isArray(v[k]) ? v[k].length : !!v[k]; };
    var map1 = function (val, table) { return table[val] || ""; };
    add(v, "visit", ["New patient evaluation"]);
    add(v, "source", ["Patient"]);
    add(v, "reasons", mp(a.reasons, { "Establish care": "Establish care", "Routine checkup": "Routine evaluation", "New symptoms": "New symptoms", "Chronic condition": "Chronic conditions", "Medication refill": "Medication management/refills", "Other": "Other" }));
    if ((a.reasons || []).indexOf("Establish care") >= 0) add(v, "visit", ["Establish care"]);
    if (a.began) v.onset = a.began;
    if (a.betterWorse) v.aggr = "Patient reports: " + a.betterWorse;
    var prev = [a.specialists && "Specialists: " + a.specialists, a.prevPcp && "Previous PCP: " + a.prevPcp].filter(Boolean); if (prev.length) v.prevEval = prev.join("; ");
    var M = { "High blood pressure": ["cv", "Hypertension"], "High cholesterol": ["cv", "Hyperlipidemia"], "Heart disease": ["cv", "CAD"], "Heart attack": ["cv", "MI"], "Heart failure": ["cv", "Heart failure"], "Irregular heartbeat": ["cv", "Arrhythmia"], "Stroke/TIA": ["cv", "Stroke/TIA"], "Blood clots": ["cv", "VTE"],
      "Type 1 diabetes": ["endo", "Type 1 diabetes"], "Type 2 diabetes": ["endo", "Type 2 diabetes"], "Prediabetes": ["endo", "Prediabetes"], "Obesity": ["endo", "Obesity"], "PCOS": ["endo", "PCOS"],
      "Asthma": ["resp", "Asthma"], "COPD": ["resp", "COPD"], "Sleep apnea": ["resp", "OSA"], "Acid reflux": ["gi", "GERD"], "Liver disease": ["gi", "Chronic liver disease"], "Kidney disease": ["renal", "CKD"], "Kidney stones": ["renal", "Nephrolithiasis"],
      "Migraine": ["neuro", "Migraine"], "Seizures": ["neuro", "Seizures"], "Osteoporosis": ["neuro", "Osteoporosis"], "Chronic pain": ["neuro", "Chronic pain"],
      "Depression": ["psyo", "Depression"], "Anxiety": ["psyo", "Anxiety"], "Bipolar disorder": ["psyo", "Bipolar disorder"], "ADHD": ["psyo", "ADHD"], "PTSD": ["psyo", "PTSD"], "Substance use disorder": ["psyo", "Substance use disorder"], "Cancer": ["psyo", "Cancer"], "Anemia": ["psyo", "Anemia"], "Autoimmune disease": ["psyo", "Autoimmune disorder"], "HIV": ["psyo", "HIV"], "Hepatitis": ["psyo", "Hepatitis"], "Sexually transmitted infection (STD)": ["psyo", "STDs"], "None known": ["psyo", "No significant history reported"] };
    var clarify = [];
    (a.medical || []).forEach(function (x) { var m = M[x]; if (m) add(v, m[0], [m[1]]); else clarify.push(x); });
    if ((a.medical || []).indexOf("None known") >= 0) pmhNone(v);
    var pmhD = [clarify.length && "Patient reported: " + clarify.join(", ") + " (clarify type)", a.medicalOther].filter(Boolean); if (pmhD.length) v.pmhD = pmhD.join(". ");
    if ((a.surgeries || []).length) { var sg = {}; a.surgeries.slice(0, 4).forEach(function (s, i) { sg[i + "_0"] = s.what; if (s.date) sg[i + "_1"] = s.date; if (s.reason) sg[i + "_2"] = s.reason; }); v.surgT = sg; }
    if (a.pharmacy) v.pharmacy = a.pharmacy;
    if ((a.medFlags || []).indexOf("Medication side effects") >= 0) add(v, "adh", ["Side effects"]);
    if ((a.medFlags || []).indexOf("No current medications") >= 0) add(v, "medRev", ["None reported"]);
    add(v, "algT", mp(a.allergyFlags, { "No known allergies": "NKDA reported", "Medication allergy": "Medication", "Food allergy": "Food", "Latex/other allergy": "Latex" }));
    if ((a.allergyRows || []).length) { var ag = {}; a.allergyRows.slice(0, 3).forEach(function (r, i) { ag[i + "_0"] = r.substance; if (r.reaction) ag[i + "_1"] = r.reaction; }); v.algRows = ag; }
    add(v, "fam", mp(a.family, { "Diabetes": "Diabetes", "High blood pressure": "Hypertension", "High cholesterol": "Hyperlipidemia", "Early heart disease": "Premature cardiovascular disease", "Stroke": "Stroke", "Sudden cardiac death": "Sudden cardiac death", "Breast cancer": "Breast cancer", "Colon cancer": "Colorectal cancer", "Prostate cancer": "Prostate cancer", "Ovarian cancer": "Ovarian cancer", "Other cancer": "Other cancer", "Thyroid disease": "Thyroid disease", "Kidney disease": "Kidney disease", "Mental illness": "Psychiatric illness", "Dementia": "Dementia", "Unknown": "Unknown/adopted", "None known": "None reported" }));
    if (a.familyDetails) v.famD = a.familyDetails;
    v.rel = map1(a.relationship, { "Single": "Single", "Partnered/married": "Married/partnered", "Widowed": "Widowed" });
    v.employ = map1(a.employment, { "Employed": "Employed", "Student": "Student", "Retired": "Retired", "Unemployed": "Unemployed", "Disabled": "Disabled" });
    if (a.occupation) v.occ = a.occupation;
    var tb = []; (a.tobacco || []).forEach(function (t) { tb = tb.concat({ "Never smoked": ["Never tobacco"], "Former smoker": ["Former"], "Current smoker": ["Current", "Cigarettes"], "Vaping": ["Current", "Vaping"], "Other nicotine": ["Current"] }[t] || []); }); add(v, "tob", tb);
    var pd = parseFloat(a.packsDay), yr = parseFloat(a.yearsSmoked);
    var pk = [a.packsDay && a.packsDay + " packs/day", a.yearsSmoked && a.yearsSmoked + " years", pd > 0 && yr > 0 && "about " + Math.round(pd * yr * 10) / 10 + " pack-years", a.quitDate && "quit " + a.quitDate].filter(Boolean); if (pk.length) v.packs = pk.join(", ");
    v.alc = map1(a.alcohol, { "No alcohol": "Alcohol denied", "Occasional": "Occasional", "Regular": "Regular" });
    var dk = [a.drinksWeek, a.binge && "4+ drinks on one occasion: " + a.binge].filter(Boolean); if (dk.length) v.drinks = dk.join("; ");
    if (a.drugs === "No recreational drug use") add(v, "subs", ["Substances denied"]);
    var sd = [a.drugs && a.drugs !== "No recreational drug use" && a.drugs, a.drugDetails].filter(Boolean); if (sd.length) v.subsD = sd.join(": ");
    v.act = map1(a.activity, { "Sedentary": "Sedentary", "Light activity": "Light activity", "Moderate activity": "Moderate", "Vigorous activity": "Vigorous" });
    var dd = [a.exerciseDays && "Exercises " + a.exerciseDays + " days/week", a.diet && "Diet: " + a.diet, a.equipment && "Equipment/assistance needs: " + a.equipment].filter(Boolean); if (dd.length) v.dietD = dd.join(". ");
    if (a.diet) add(v, "diet", ["Dietary restrictions"]);
    if (a.sleepHours) v.sleepHrs = a.sleepHours;
    add(v, "sdoh", mp(a.sdoh, { "Food": "Food insecurity", "Housing": "Housing instability", "Transportation": "Transportation", "Finances": "Financial difficulties", "Medication costs": "Medication affordability", "Safety at home": "Safety concerns", "Social support": "Limited support", "None": "No social concerns identified" }));
    v.sexual = map1(a.sexual, { "Sexually active": "Sexually active", "Not sexually active": "Not active", "Prefer to discuss privately": "Deferred" });
    add(v, "preg", mp(a.pregnancy, { "Pregnant": "Pregnant", "Possibly pregnant": "Possible pregnancy", "Not pregnant": "Pregnancy denied", "Breastfeeding": "Breastfeeding", "Planning pregnancy": "Planning pregnancy", "Not applicable": "N/A" }));
    v.sti = map1(a.sti, { "History of sexually transmitted infection": "Reported", "No known history": "STI history denied", "Unsure": "Unknown" });
    var lm = [a.lmp && "LMP " + a.lmp, a.pregnancies && "Prior pregnancies/births: " + a.pregnancies].filter(Boolean); if (lm.length) v.lmp = lm.join("; ");
    var rd = [a.contraception && "Contraception: " + a.contraception, a.menstrual && "Menstrual concerns: " + a.menstrual, a.reproOther].filter(Boolean); if (rd.length) v.reproD = rd.join(". ");
    // Patient-reported current symptoms become ROS positives.
    var R = { "Fever": ["rCon", "Fever"], "Fatigue": ["rCon", "Fatigue"], "Night sweats": ["rCon", "Night sweats"], "Vision changes": ["rEye", "Visual changes"], "Hearing changes": ["rEnt", "Hearing changes"], "Congestion": ["rEnt", "Congestion"], "Sore throat": ["rEnt", "Sore throat"],
      "Chest pain": ["rCv", "Chest pain"], "Palpitations": ["rCv", "Palpitations"], "Leg swelling": ["rCv", "Edema"], "Shortness of breath": ["rResp", "Dyspnea"], "Cough": ["rResp", "Cough"], "Wheezing": ["rResp", "Wheezing"],
      "Abdominal pain": ["rGi", "Abdominal pain"], "Heartburn": ["rGi", "Heartburn"], "Nausea/vomiting": ["rGi", "Nausea"], "Diarrhea": ["rGi", "Diarrhea"], "Constipation": ["rGi", "Constipation"], "Blood in stool": ["rGi", "Blood in stool"],
      "Painful urination": ["rGu", "Dysuria"], "Frequent urination": ["rGu", "Frequency"], "Blood in urine": ["rGu", "Hematuria"], "Incontinence": ["rGu", "Incontinence"], "Joint pain": ["rMsk", "Joint pain"], "Back pain": ["rMsk", "Back pain"], "Muscle pain": ["rMsk", "Myalgia"], "Rash": ["rSkin", "Rash"], "Changing skin lesion": ["rSkin", "Mole changes"],
      "Headache": ["rNeuro", "Headache"], "Dizziness": ["rNeuro", "Dizziness"], "Fainting": ["rNeuro", "Syncope"], "Weakness": ["rNeuro", "Weakness"], "Numbness": ["rNeuro", "Numbness"], "Memory concerns": ["rNeuro", "Memory changes"],
      "Excessive thirst": ["rEndo", "Polydipsia"], "Easy bruising": ["rHem", "Bruising"], "Depression": ["rPsy", "Depression"], "Anxiety": ["rPsy", "Anxiety"], "Sleep problems": ["rPsy", "Sleep disturbance"], "Thoughts of self-harm": ["rPsy", "Suicidal ideation"] };
    var all = [], other = [];
    Object.keys(a.symptoms || {}).forEach(function (g) { (a.symptoms[g] || []).forEach(function (x) { all.push(x); var m = R[x]; if (m) add(v, m[0], [m[1]]); else other.push(x); }); });
    var rd2 = [all.length && "Patient reported on intake: " + all.join(", ").toLowerCase(), other.length && "clarify: " + other.join(", ").toLowerCase(), a.symptomDetails].filter(Boolean); if (rd2.length) v.rosD = rd2.join("; ");
    // With health maintenance enabled, the shared reconciliation imports the
    // single canonical source of patient reports. No second automatic grid fill.
    if(!chart.preventiveMaintenance){
      var P={"Mammogram":0,"Pap / HPV test":1,"Colonoscopy / stool test":2,"Lung cancer screening":3,"Prostate screening":4,"Bone density test":5,"HbA1c / blood sugar test":6,"Lipid / cholesterol panel":7,"HIV screening":8,"Hepatitis C screening":9,"Hepatitis B screening":10,"Dental examination":13,"Eye examination":14},pg={},ambiguous=[];
      Object.keys(a.preventive||{}).forEach(function(k){var x=a.preventive[k],t=[x.status,x.date,x.last].filter(Boolean).join(" · ");if(!t)return;if(Object.hasOwn(P,k))pg[P[k]+"_2"]="Patient reported — awaiting verification: "+t;else if(["Cholesterol / diabetes testing","HIV / hepatitis testing"].includes(k))ambiguous.push(k+": "+t+" (patient reported; clarify individual tests)");});
      if(Object.keys(pg).length)v.prevT=pg;if(ambiguous.length)v.prevHistory=ambiguous.join("\n");
      var VX={"Influenza":0,"COVID-19":1,"Tetanus/Tdap":2,"Pneumococcal":3,"Shingles":4,"Hepatitis A":5,"Hepatitis B":6,"HPV":7,"RSV":8,"MMR":9,"Varicella":10},ig={};
      (a.vaccines||[]).forEach(function(x){if(Object.hasOwn(VX,x)){var r=a.vaccineEntries?.[x]||{};ig[VX[x]+"_2"]="Patient reported — awaiting verification: "+["Received",r.date,r.details].filter(Boolean).join(" · ");}});
      if(Object.keys(ig).length)v.immT=ig;if(a.vaccineDetails)v.immD="Patient reported: "+a.vaccineDetails;
    }
    if (a.goals) v.lifeD = "Patient goals: " + a.goals;
    filled.push("primary care intake");
  }

  // Weight management shares the clinical SOAP layout with primary care, but
  // uses its own encounter visit choices. Do not mutate the primary-care templates.
  function weightSections(base, choices, focused=false) {
    return base.map(function (sec) {
      if (["hpi","int"].includes(sec.id)) return Object.assign({},sec,{h:"History of Present Illness",items:[]});
      if (sec.id==="ros") {var heading=focused?"Focused review of systems":"Review of systems";return Object.assign({},sec,{h:heading,items:[["wmros","wmRos",heading]]});}
      // The follow-up leaves out HEENT/neck and Skin; the full physical exam window covers them. A draft that
      // already has findings in either row keeps showing it.
      if (focused && sec.id === "pe") return Object.assign({}, sec, {items: sec.items.reduce(function (out, it) {
        if (it[1] === "peD") out.push(["px", "peX", "Examination by system", "wm"]);
        out.push(["pHeent", "pSkin"].indexOf(it[1]) >= 0 ? it.concat("if-used") : it); return out;
      }, [])});
      if (sec.id !== "enc") return sec;
      return Object.assign({}, sec, {items: sec.items.map(function (it) {
        return it[1] === "visit" ? ["c", "visit", "Visit type", choices, "preserve-legacy"] : it;
      })});
    });
  }
  var WMINIT = weightSections(PCINIT, L("Establish care|New patient evaluation|Follow up|Acute complaint|Other"));
  var WMFU = weightSections(PCFU, L("Follow up|Acute concern|Medication refill|Results review|Other"),true);

  var PSYINIT = INIT.map(function(sec){
    if(sec.id!=="ros")return sec;
    return Object.assign({},sec,{h:"Review of systems",items:[["wmros","wmRos","Review of systems"]]});
  });
  var TEMPLATES = { init: { name: "Psychiatric initial evaluation", sections: PSYINIT, family: "psych" }, fu: { name: "Psychiatric follow-up", sections: FU, family: "psych" }, pcinit: { name: "Primary care initial evaluation", sections: PCINIT, family: "pc" }, pcfu: { name: "Primary care follow-up", sections: PCFU, family: "pc" }, wminit: { name: "Weight management initial evaluation", sections: WMINIT, family: "wm" }, wmfu: { name: "Weight management follow-up", sections: WMFU, family: "wm" } };
  // Clinic copies contain an independent configuration, not mutable master definitions.
  // Protect integrated clinical controls, coded choices, safety screens and medication/coding workflows.
  var OPTIONAL_SECTIONS=new Set(["hpi","int","soc","life","fam"]);
  function editablePrompts(master){
    var t=TEMPLATES[master];if(!t)return [];
    return t.sections.filter(s=>OPTIONAL_SECTIONS.has(s.id)).flatMap(s=>s.items.filter(i=>["c","r","t","a"].includes(i[0])).map(i=>({key:s.id+":"+i[1],section:s.h,label:i[2]})));
  }
  function normalizeClinicConfig(master,config){
    if(!Object.hasOwn(TEMPLATES,master)||!config||typeof config!=="object"||Array.isArray(config))return null;
    var allowed=new Set(editablePrompts(master).map(x=>x.key));
    if(!Array.isArray(config.hidden)||config.hidden.length>allowed.size||config.hidden.some(k=>!allowed.has(k)))return null;
    if(!Array.isArray(config.prompts)||config.prompts.length>20)return null;
    var prompts=[],seen=new Set();
    for(var row of config.prompts){
      if(!row||typeof row!=="object"||!["S","O","A","P"].includes(row.part)||typeof row.id!=="string"||!/^p[a-z0-9]{8,24}$/.test(row.id)||seen.has(row.id)||typeof row.label!=="string"||!row.label.trim()||row.label.trim().length>160)return null;
      seen.add(row.id);prompts.push({id:row.id,part:row.part,label:row.label.trim()});
    }
    return {hidden:[...new Set(config.hidden)].sort(),prompts};
  }
  function templateFor(psy){
    var t=psy&&TEMPLATES[psy.tpl];if(!t)return null;
    var copy=psy.clinicTemplate, config=copy&&copy.masterKey===psy.tpl&&normalizeClinicConfig(psy.tpl,copy);
    if(!config)return t;
    var hidden=new Set(config.hidden), sections=t.sections.map(s=>({...s,items:s.items.filter(i=>!hidden.has(s.id+":"+i[1]))}));
    // Append a separate narrative section for each SOAP part. Nothing is prefilled.
    for(var part of ["S","O","A","P"]){
      var items=config.prompts.filter(r=>r.part===part).map(r=>["a","clinic_"+r.id,r.label]);
      if(items.length)sections.push({id:"clinic_"+part,part,h:"Clinic-specific documentation",items});
    }
    return {...t,name:copy.name,sections};
  }
  var CSS = ".psy-note .psy-part{display:flex;align-items:center;gap:8px;margin:18px 0 8px;font-size:15px}.psy-note .psy-part .soap-letter{width:24px;height:24px;font-size:13px}" +
    ".psy-sec{border:1px solid #d7e1e7;border-radius:10px;margin:6px 0;background:#fbfcfd}.psy-sec>summary{cursor:pointer;padding:10px 14px;font-weight:650;list-style:none}.psy-sec>summary::-webkit-details-marker{display:none}.psy-sec>summary::before{content:'\\25B8';display:inline-block;margin-right:8px;transition:transform .15s}.psy-sec[open]>summary::before{transform:rotate(90deg)}" +
    ".psy-body{padding:4px 14px 14px;display:grid;gap:10px}.psy-row{display:grid;grid-template-columns:minmax(120px,190px) 1fr;gap:10px;align-items:start}.psy-lab{font-size:13px;font-weight:600;color:#33454f;padding-top:4px}" +
    ".psy-ao{display:none;align-items:center;gap:5px;flex-wrap:wrap;padding:2px 8px;border-left:2px solid #9cc3d8;background:#f3f8fb;border-radius:0 999px 999px 0}.psy-opts:has(input[value=\"Alert/oriented\"]:checked)>.psy-ao{display:inline-flex}.psy-opts:has(input[name=\"psy_idConf\"][value=\"Yes\"]:checked)>.psy-id{display:inline-flex}.psy-opts:has(input[name=\"psy_idConf\"][value=\"No\"]:checked)>.psy-idno{display:flex;flex:1 1 100%;border-left-color:#d9a441;background:#fdf8ee;border-radius:0 10px 10px 0;padding:6px 8px}.psy-idno-x{width:100%;border:1px solid #e3cf9f;border-radius:7px;padding:6px 8px;font:inherit;font-size:13px;background:#fff}.psy-id .psy-id-x{display:none;flex:0 1 180px;min-width:140px}.psy-id:has(input[value=\"Other\"]:checked) .psy-id-x{display:inline-block}.psy-ao-lab{font-size:12px;color:#33454f;font-weight:600}"+
    ".psy-opts{display:flex;flex-wrap:wrap;gap:5px}.psy-opt{display:inline-flex}.psy-opt input{position:absolute;opacity:0;pointer-events:none}.psy-opt span{border:1px solid #c9d6dd;border-radius:999px;padding:3px 10px;font-size:12.5px;cursor:pointer;background:#fff;user-select:none}.psy-opt input:checked+span{background:#0f5f73;border-color:#0f5f73;color:#fff}.psy-opt input:focus-visible+span{outline:2px solid #2d8fb0;outline-offset:1px}.psy-other{flex:1 1 220px;min-width:180px;border:1px dashed #c9d6dd;border-radius:999px;padding:3px 10px;font:inherit;font-size:12.5px;background:#fff}.psy-other:focus{border-style:solid;outline:none;border-color:#2d8fb0}" +
    ".psy-line{display:grid;grid-template-columns:minmax(120px,190px) 1fr;gap:10px;align-items:center}.psy-line span{font-size:13px;font-weight:600;color:#33454f}.psy-line input,.psy-line textarea,.psy-grid input,.psy-grid select{width:100%;border:1px solid #c9d6dd;border-radius:7px;padding:6px 8px;font:inherit;font-size:13px;background:#fff}.psy-area{align-items:start}" +
    ".psy-grid-wrap{overflow-x:auto}.psy-grid{border-collapse:collapse;width:100%;margin-top:4px;font-size:13px}.psy-grid th,.psy-grid td{border:1px solid #dde5ea;padding:3px 5px;text-align:left}.psy-grid thead th{background:#eef3f6;font-weight:600}.psy-grid tbody th{font-weight:500;white-space:nowrap;background:#f6f9fa}.psy-hint{margin:0;font-size:12.5px;color:#5c6f79}" +
    ".px-sum{flex-basis:100%;margin:6px 0 0;padding-left:18px;font-size:13px}.px-sum li{margin:2px 0}.modal:has(#pxRoot) .modal-foot{position:sticky;bottom:0;background:#fff;z-index:2}.px-head{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:12px}.px-head p{margin:0;flex:1 1 320px}.px-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:14px}.px-sys{border:1px solid #d6e0e6;border-radius:10px;padding:10px 12px;display:grid;gap:7px;align-content:start}.px-has{border-color:#d9a08f;background:#fffaf8}.px-title{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.px-title h3{margin:0;font-size:14.5px}.px-title small{color:#576973}.px-title .btn{margin-left:auto}.px-lab{font-size:12px;font-weight:600;color:#576973}.px-chips{display:flex;flex-wrap:wrap;gap:5px}.px-abn input:checked+span{background:#a4452c;border-color:#a4452c}@media(max-width:760px){.px-grid{grid-template-columns:1fr}}" +
    ".psy-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0 6px}@media(max-width:640px){.psy-row,.psy-line{grid-template-columns:1fr}}" +
    ".wm-ros{display:grid;gap:8px}.wm-ros-system{border:1px solid #d7e1e7;border-radius:8px;background:#fff;overflow:hidden}.wm-ros-system>summary{cursor:pointer;display:flex;align-items:center;gap:8px;padding:11px 12px;font-weight:650;list-style:none}.wm-ros-system>summary::-webkit-details-marker{display:none}.wm-ros-system>summary::before{content:'▶';font-size:11px;color:#5c6f79}.wm-ros-system[open]>summary::before{transform:rotate(90deg)}.wm-ros-system>summary small{margin-left:auto;color:#526976;font-weight:500;text-align:right}.wm-ros-body{display:grid;gap:7px;padding:9px 12px 13px;border-top:1px solid #e4ebee}.wm-ros-tools{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 3px}.wm-ros-row{display:grid;grid-template-columns:minmax(110px,1fr) auto;align-items:center;gap:12px;padding:5px 0;border-bottom:1px solid #edf2f5;font-size:13px}.wm-ros-choice{display:inline-flex;flex-wrap:wrap;gap:3px}.wm-ros-choice label{display:inline-flex;position:relative;cursor:pointer}.wm-ros-choice input{position:absolute;opacity:0;width:1px;height:1px}.wm-ros-choice span{border:1px solid #c9d6dd;border-radius:6px;background:#fff;padding:5px 9px;white-space:nowrap;font-size:12px}.wm-ros-choice input:checked+span{border-color:#9aabb5;background:#edf2f5;color:#33454f}.wm-ros-choice input[value=denied]:checked+span{border-color:#2c7969;background:#e5f4ed;color:#185d4d;font-weight:700}.wm-ros-choice input[value=endorsed]:checked+span{border-color:#b7791f;background:#fff3d8;color:#825712;font-weight:700}.wm-ros-choice input:focus-visible+span{outline:2px solid #1678a0;outline-offset:2px}.wm-ros-other{display:grid;gap:5px;font-size:13px;font-weight:600;margin-top:5px}.wm-ros-other textarea{width:100%;border:1px solid #c9d6dd;border-radius:7px;padding:7px 9px;font:inherit;font-weight:400;resize:vertical;background:#fff}@media(max-width:640px){.wm-ros-row{grid-template-columns:1fr;gap:5px}.wm-ros-choice span{padding:5px 7px}}";

  var PN = { PX: PX, pxClean: pxClean, pxToggle: pxToggle, pxNormal: pxNormal, pxAbnormal: pxAbnormal, pxConflicts: pxConflicts, pxMismatch: pxMismatch, labInterpretationOptions:labInterpretationOptions, TEMPLATES: TEMPLATES, editablePrompts:editablePrompts, normalizeClinicConfig:normalizeClinicConfig, templateFor:templateFor, render: render, renderItems: renderItems, capture: capture, text: text, prefill: prefill, documented: documented, mdm: mdm, hasPart: hasPart, PART_LABEL: PART_LABEL, CSS: CSS, parseRegimen:parseRegimen,medicationRows:medicationRows, medicationRowCount:medicationRowCount, syncMedicationSnapshot:syncMedicationSnapshot, remapMedicationGrid:remapMedicationGrid, upgradeWeightDraft:upgradeWeightDraft, usesStructuredRos:usesStructuredRos, upgradePsychInitialRos:upgradePsychInitialRos, remapPsychRos:remapPsychRos, weightRosAction:weightRosAction, updateWeightRosSummaries:updateWeightRosSummaries, weightRosLabels:WEIGHT_ROS.map(function(sys){return sys[1];}) };
  if (typeof module !== "undefined" && module.exports) module.exports = PN; else root.PN = PN;
})(typeof self !== "undefined" ? self : this);
