// Insurance eligibility (X12 270 inquiry / 271 response), version 005010X279A1.
// Pure functions only: no network, credentials, database or ledger access.
// Requests are always built with the ISA15 test indicator ("T") until a
// clearinghouse connection has been certified; production use is refused here.

export const ELIGIBILITY_VERSION = "005010X279A1";

const SEP = { element: "*", component: ":", repetition: "^", segment: "~" };
const clean = v => String(v ?? "").normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/[*~:^]/g, " ").replace(/\s+/g, " ").trim().toUpperCase();
const digits = v => String(v ?? "").replace(/\D/g, "");
const isoDate = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
const d8 = v => v.replace(/-/g, "");
const pad = (v, n) => clean(v).slice(0, n).padEnd(n, " ");

// Patient relationship to subscriber (X12 individual relationship codes).
export const RELATIONSHIPS = Object.freeze({ Self: "18", Spouse: "01", Child: "19", "Life partner": "53", Other: "G8" });

export function splitName(full) {
  const parts = String(full || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: parts[0] || "", last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

// What a request needs before it can be sent. Field labels are written for front-desk staff.
export function eligibilityReadiness(req) {
  const missing = [];
  const need = (ok, label) => { if (!ok) missing.push(label); };
  const cov = req?.coverage || {}, pat = req?.patient || {}, prov = req?.provider || {};
  need(clean(cov.payer), "Payer name");
  need(/^[A-Z0-9]{2,80}$/i.test(String(cov.payerId || "").trim()), "Payer ID");
  need(/^[A-Z0-9-]{2,80}$/i.test(String(cov.member || "").trim()), "Member ID");
  need(clean(pat.first) && clean(pat.last), "Patient first and last name");
  need(isoDate(pat.dob), "Patient date of birth");
  need(/^\d{10}$/.test(digits(prov.npi)) && digits(prov.npi).length === String(prov.npi || "").replace(/\s/g, "").length, "Clinic or provider NPI");
  need(clean(prov.name), "Clinic or provider name");
  need(isoDate(req?.serviceDate), "Date of service");
  const rel = cov.relationship || "Self";
  need(Object.hasOwn(RELATIONSHIPS, rel), "Patient relationship to subscriber");
  if (rel !== "Self") {
    const s = splitName(cov.subscriber);
    need(clean(s.first) && clean(s.last), "Subscriber first and last name");
    need(isoDate(cov.subscriberDob), "Subscriber date of birth");
  }
  return { ready: missing.length === 0, missing };
}

function control(n, width, label) {
  if (!Number.isSafeInteger(n) || n < 1 || String(n).length > width) throw new Error("Invalid " + label + " control number");
  return String(n).padStart(width, "0");
}

// Build a 270 inquiry. env: { senderId, receiverId, interchangeControl, groupControl, traceCompanyId, now, usage }
export function build270(req, env = {}) {
  const { ready, missing } = eligibilityReadiness(req);
  if (!ready) throw new Error("Eligibility request incomplete: " + missing.join(", "));
  if ((env.usage || "T") !== "T") throw new Error("Production eligibility requests are not enabled.");
  if (!clean(env.senderId) || !clean(env.receiverId)) throw new Error("Submitter and receiver IDs are required.");
  const traceCompany = String(env.traceCompanyId || "9000000000");
  if (!/^[19]\d{9}$/.test(traceCompany)) throw new Error("Trace company ID must be 10 digits starting with 1 or 9.");
  const trace = clean(req.trace || "");
  if (!/^[A-Z0-9-]{1,50}$/.test(trace)) throw new Error("A trace number is required.");
  const now = env.now instanceof Date ? env.now : new Date();
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, ""), hm = now.toISOString().slice(11, 16).replace(":", "");
  const isa13 = control(env.interchangeControl, 9, "interchange"), gs06 = String(Number(control(env.groupControl, 9, "group")));
  const cov = req.coverage, pat = req.patient, prov = req.provider, rel = cov.relationship || "Self";
  const services = (Array.isArray(req.serviceTypes) && req.serviceTypes.length ? req.serviceTypes : ["30"]).map(clean);
  if (!services.every(s => /^[A-Z0-9]{1,2}$/.test(s)) || services.length > 99) throw new Error("Invalid service type code.");
  const seg = (...e) => e.join(SEP.element).replace(/\*+$/, "");
  const body = [];
  body.push(seg("ST", "270", "0001", ELIGIBILITY_VERSION));
  body.push(seg("BHT", "0022", "13", trace, ymd, hm));
  body.push(seg("HL", "1", "", "20", "1"));
  body.push(seg("NM1", "PR", "2", clean(cov.payer).slice(0, 60), "", "", "", "", "PI", clean(cov.payerId)));
  body.push(seg("HL", "2", "1", "21", "1"));
  body.push(seg("NM1", "1P", prov.entity === "person" ? "1" : "2", clean(prov.name).slice(0, 60), prov.entity === "person" ? clean(prov.first) : "", "", "", "", "XX", digits(prov.npi)));
  const subscriber = rel === "Self" ? { first: pat.first, last: pat.last, dob: pat.dob } : { ...splitName(cov.subscriber), dob: cov.subscriberDob };
  body.push(seg("HL", "3", "2", "22", rel === "Self" ? "0" : "1"));
  if (rel === "Self") body.push(seg("TRN", "1", trace, traceCompany));
  body.push(seg("NM1", "IL", "1", clean(subscriber.last).slice(0, 60), clean(subscriber.first).slice(0, 35), "", "", "", "MI", clean(cov.member)));
  body.push(seg("DMG", "D8", d8(subscriber.dob)));
  const inquiry = () => { body.push(seg("DTP", "291", "D8", d8(req.serviceDate))); body.push(seg("EQ", services.join(SEP.repetition))); };
  if (rel === "Self") inquiry();
  else {
    body.push(seg("HL", "4", "3", "23", "0"));
    body.push(seg("TRN", "1", trace, traceCompany));
    body.push(seg("NM1", "03", "1", clean(pat.last).slice(0, 60), clean(pat.first).slice(0, 35)));
    body.push(seg("DMG", "D8", d8(pat.dob)));
    inquiry();
  }
  body.push(seg("SE", String(body.length + 1), "0001"));
  const isa = ["ISA", "00", " ".repeat(10), "00", " ".repeat(10), "ZZ", pad(env.senderId, 15), "ZZ", pad(env.receiverId, 15), ymd.slice(2), hm, SEP.repetition, "00501", isa13, "0", "T", SEP.component].join(SEP.element);
  const out = [isa, seg("GS", "HS", clean(env.senderId), clean(env.receiverId), ymd, hm, gs06, "X", ELIGIBILITY_VERSION), ...body, seg("GE", "1", gs06), seg("IEA", "1", isa13)];
  return out.join(SEP.segment) + SEP.segment;
}

export const BENEFIT_INFO = Object.freeze({
  "1": "Active coverage", "2": "Active – full risk capitation", "3": "Active – services capitated", "4": "Active – services capitated to primary care physician", "5": "Active – pending investigation",
  "6": "Inactive", "7": "Inactive – pending eligibility update", "8": "Inactive – pending investigation",
  A: "Co-insurance", B: "Co-payment", C: "Deductible", D: "Benefit description", E: "Exclusions", F: "Limitations", G: "Out of pocket (stop loss)", H: "Unlimited", I: "Non-covered",
  J: "Cost containment", K: "Reserve", L: "Primary care provider", M: "Pre-existing condition", N: "Services restricted to following provider", O: "Not deemed a medical necessity", P: "Benefit disclaimer",
  Q: "Second surgical opinion required", R: "Other or additional payer", S: "Prior year(s) history", T: "Card reported lost or stolen", U: "Contact following entity for eligibility or benefit information",
  V: "Cannot process", W: "Other source of data", X: "Health care facility", Y: "Spend down", CB: "Coverage basis", MC: "Managed care coordinator"
});
export const SERVICE_TYPES = Object.freeze({ "1": "Medical care", "30": "Health benefit plan coverage", "33": "Chiropractic", "35": "Dental care", "47": "Hospital", "48": "Hospital – inpatient", "50": "Hospital – outpatient", "86": "Emergency services", "88": "Pharmacy", "98": "Professional (physician) visit – office", "A4": "Psychiatric", "A6": "Psychotherapy", "A7": "Psychiatric – inpatient", "A8": "Psychiatric – outpatient", "AL": "Vision (optometry)", "MH": "Mental health", "UC": "Urgent care", "BZ": "Physician visit – office: well" });
const TIME_PERIODS = Object.freeze({ "6": "Hour", "7": "Day", "21": "Years", "22": "Service year", "23": "Calendar year", "24": "Year to date", "25": "Contract", "26": "Episode", "27": "Visit", "28": "Outlier", "29": "Remaining", "30": "Exceeded", "31": "Not exceeded", "32": "Lifetime", "33": "Lifetime remaining", "34": "Month", "35": "Week", "36": "Admission" });
export const REJECT_REASONS = Object.freeze({
  "04": "Authorized quantity exceeded", "15": "Required application data missing", "41": "Authorization or access restrictions", "42": "Payer unable to respond at this time", "43": "Invalid or missing provider identification",
  "44": "Invalid or missing provider name", "45": "Invalid or missing provider specialty", "46": "Invalid or missing provider phone number", "47": "Invalid or missing provider state", "48": "Invalid or missing referring provider identification",
  "49": "Provider is not primary care physician", "50": "Provider ineligible for inquiries", "51": "Provider not on file", "52": "Service dates not within provider plan enrollment", "53": "Inquired benefit inconsistent with provider type",
  "54": "Inappropriate product or service ID qualifier", "55": "Inappropriate product or service ID", "56": "Inappropriate date", "57": "Invalid or missing date(s) of service", "58": "Invalid or missing date of birth",
  "60": "Date of birth follows date(s) of service", "61": "Date of death precedes date(s) of service", "62": "Date of service not within allowable inquiry period", "63": "Date of service in future", "64": "Invalid or missing patient ID",
  "65": "Invalid or missing patient name", "66": "Invalid or missing patient gender code", "67": "Patient not found", "68": "Duplicate patient ID number", "69": "Inconsistent with patient's age", "70": "Inconsistent with patient's gender",
  "71": "Patient birth date does not match payer records", "72": "Invalid or missing subscriber/insured ID", "73": "Invalid or missing subscriber/insured name", "74": "Invalid or missing subscriber/insured gender code",
  "75": "Subscriber/insured not found", "76": "Duplicate subscriber/insured ID number", "77": "Subscriber found, patient not found", "78": "Subscriber/insured not in group or plan identified", "79": "Invalid participant identification"
});
const FOLLOW_UP = Object.freeze({ C: "Correct and resubmit", N: "Resubmission not allowed", P: "Resubmit original transaction", R: "Resubmission allowed", S: "Do not resubmit; inquiry sent to a third party", W: "Wait 30 days and resubmit", X: "Wait 10 days and resubmit", Y: "Do not resubmit; response will follow" });
const DATE_QUALIFIERS = Object.freeze({ "346": "planBegin", "347": "planEnd", "356": "eligibilityBegin", "357": "eligibilityEnd", "291": "plan", "307": "eligibility" });

function x12Date(fmt, v) {
  const one = s => /^\d{8}$/.test(s) ? s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6, 8) : "";
  if (fmt === "D8") return one(v);
  if (fmt === "RD8") { const [a, b] = String(v).split("-"); return [one(a), one(b)].filter(Boolean).join(" to "); }
  return "";
}

export function tokenize(text) {
  const raw = String(text || "").replace(/^\uFEFF/, "");
  const start = raw.indexOf("ISA");
  if (start < 0 || raw.length < start + 106) throw new Error("Not an X12 interchange.");
  const t = raw.slice(start), element = t[3], component = t[104], segment = t[105];
  if (!element || !segment || element === segment) throw new Error("Unreadable X12 separators.");
  const repetition = t.split(element)[11] || "^";
  const segments = t.split(segment).map(s => s.replace(/^[\r\n]+/, "")).filter(s => s.trim()).map(s => s.split(element));
  return { segments, element, component, repetition };
}

// Parse a 271 response into a structure the front desk can read.
export function parse271(text) {
  const { segments, component, repetition } = tokenize(text);
  const out = { transaction: null, version: null, test: null, trace: null, payer: null, provider: null, subscriber: null, dependent: null, dates: {}, active: null, coverageStatus: "", plan: "", benefits: [], rejections: [], messages: [] };
  let level = null, current = null;
  for (const e of segments) {
    const id = e[0];
    if (id === "ISA") out.test = (e[15] || "").trim() === "T";
    else if (id === "ST") { out.transaction = e[1] || null; out.version = e[3] || null; }
    else if (id === "HL") level = { "20": "payer", "21": "provider", "22": "subscriber", "23": "dependent" }[e[3]] || null;
    else if (id === "TRN" && !out.trace) out.trace = e[2] || null;
    else if (id === "NM1") {
      const entity = { last: e[3] || "", first: e[4] || "", id: e[9] || "", idQualifier: e[8] || "" };
      if (e[1] === "PR" && level === "payer") out.payer = { name: entity.last, id: entity.id };
      else if (e[1] === "1P" && level === "provider") out.provider = { name: [entity.first, entity.last].filter(Boolean).join(" "), npi: entity.idQualifier === "XX" ? entity.id : "" };
      else if (e[1] === "IL") out.subscriber = { last: entity.last, first: entity.first, memberId: entity.id };
      else if (e[1] === "03") out.dependent = { last: entity.last, first: entity.first };
      current = null;
    } else if (id === "DTP" && (level === "subscriber" || level === "dependent")) {
      const key = DATE_QUALIFIERS[e[1]], value = x12Date(e[2], e[3] || "");
      if (current) current.dates[e[1]] = value;
      else if (key && value && !out.dates[key]) out.dates[key] = value;
    } else if (id === "AAA") {
      const code = e[3] || "";
      out.rejections.push({ level, code, reason: REJECT_REASONS[code] || ("Reject reason " + code), followUp: FOLLOW_UP[e[4]] || "", valid: e[1] === "Y" });
    } else if (id === "EB") {
      const services = String(e[3] || "").split(repetition).filter(Boolean);
      const amount = e[7] !== undefined && e[7] !== "" && Number.isFinite(Number(e[7])) ? Number(e[7]) : null;
      const percent = e[8] !== undefined && e[8] !== "" && Number.isFinite(Number(e[8])) ? Number(e[8]) : null;
      current = {
        code: e[1] || "", label: BENEFIT_INFO[e[1]] || ("Benefit " + (e[1] || "")), level: e[2] || "", serviceTypes: services,
        services: services.map(s => SERVICE_TYPES[s] || s), insuranceType: e[4] || "", plan: e[5] || "", period: TIME_PERIODS[e[6]] || "",
        periodCode: e[6] || "", amount, percent, quantity: e[10] ? Number(e[10]) : null, authorizationRequired: e[11] === "Y" ? true : e[11] === "N" ? false : null,
        inNetwork: e[12] === "Y" ? true : e[12] === "N" ? false : null, messages: [], dates: {}, procedure: e[13] ? String(e[13]).split(component).slice(1, 2).join("") : ""
      };
      out.benefits.push(current);
      if (/^[1-5]$/.test(current.code) && out.active !== true) { out.active = true; out.coverageStatus = current.label; if (current.plan) out.plan = current.plan; }
      else if (/^[6-8]$/.test(current.code) && out.active === null) { out.active = false; out.coverageStatus = current.label; }
      if (!out.plan && current.plan && /^[1-5]$/.test(current.code)) out.plan = current.plan;
    } else if (id === "MSG") { const m = e[1] || ""; if (current) current.messages.push(m); else out.messages.push(m); }
    else if (id === "LS" || id === "LE") { /* loop markers for related entities */ }
  }
  if (out.transaction !== "271") throw new Error("This file is not a 271 eligibility response.");
  return out;
}

// Summary values staff usually record: office copay, deductible, coinsurance and out-of-pocket.
export function summarize271(parsed, serviceTypes = ["98", "30"]) {
  const pick = (code, opts = {}) => {
    const rows = parsed.benefits.filter(b => b.code === code && (b.level === "" || b.level === "IND") && b.inNetwork !== false && (!opts.period || b.periodCode === opts.period));
    for (const s of serviceTypes) { const hit = rows.find(b => b.serviceTypes.includes(s)); if (hit) return hit; }
    return rows.find(b => !b.serviceTypes.length) || null;
  };
  const copay = pick("B"), coins = pick("A"), ded = pick("C", { period: "23" }) || pick("C"), dedLeft = pick("C", { period: "29" }), oop = pick("G", { period: "23" }) || pick("G"), oopLeft = pick("G", { period: "29" });
  return {
    status: parsed.rejections.length ? "Rejected" : parsed.active === true ? "Active" : parsed.active === false ? "Inactive" : "Unknown",
    coverageStatus: parsed.coverageStatus, plan: parsed.plan,
    copay: copay?.amount ?? null, coinsurancePercent: coins?.percent != null ? Math.round(coins.percent * 100 * 100) / 100 : null,
    deductible: ded?.amount ?? null, deductibleRemaining: dedLeft?.amount ?? null, outOfPocket: oop?.amount ?? null, outOfPocketRemaining: oopLeft?.amount ?? null,
    planBegin: parsed.dates.planBegin || parsed.dates.eligibilityBegin || "", planEnd: parsed.dates.planEnd || parsed.dates.eligibilityEnd || "",
    rejections: parsed.rejections.map(r => r.reason + (r.followUp ? " (" + r.followUp + ")" : "")), test: parsed.test
  };
}
