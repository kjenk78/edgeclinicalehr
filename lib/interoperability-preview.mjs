// Certification engineering preview. No production data or third-party access.
// Mapping layer reads the existing chart shape without updating clinical records.
import { createHash, randomUUID } from "node:crypto";
import { store } from "./store.mjs";

const FHIR = "http://hl7.org/fhir";
const LOINC = "http://loinc.org";
const UCUM = "http://unitsofmeasure.org";
const ID = /^[A-Za-z0-9_-]{1,120}$/;
const validId = x => typeof x === "string" && ID.test(x);
const ROLES = new Set(["Clinician", "Supervisor", "Subadministrator"]);
const text = x => typeof x === "string" ? x.trim() : "";
const list = x => Array.isArray(x) ? x : [];
const date = x => {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x) || x.startsWith("0000")) return undefined;
  const t = Date.parse(x + "T00:00:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === x ? x : undefined;
};
const instant = x => typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(x) &&
  date(x.slice(0,10)) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,19) === x.slice(0,19);
const concept = (system, code, display) => ({ coding: [{ system, code, ...(display ? { display } : {}) }] });
const quantity = (value, code, unit) => ({ value, system: UCUM, code, unit });
const isNumber = x => typeof x === "number" && Number.isFinite(x) && x >= 0;
class PreviewError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const deny = (status, message) => { throw new PreviewError(status, message); };

// Stable, scoped UUIDs for collection Bundle fullUrl and internal references.
// No cleartext chart identifiers appear in the URL. These are not access tokens.
function uuid(...parts) {
  const h = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-8" + h.slice(13, 16) +
    "-" + ((parseInt(h[16], 16) & 3) | 8).toString(16) + h.slice(17, 20) + "-" + h.slice(20, 32);
}
const urn = id => "urn:uuid:" + id;
export function previewPatientLogicalId(clinic, patient) {
  if (!validId(clinic) || !validId(patient)) deny(422, "Invalid chart identifier.");
  return uuid(clinic, patient, "Patient");
}
const VITALS = [
  ["pulse", "8867-4", "Heart rate", "/min", "beats/min"],
  ["resp", "9279-1", "Respiratory rate", "/min", "breaths/min"],
  ["temp", "8310-5", "Body temperature", "[degF]", "°F"],
  ["spo2", "2708-6", "Oxygen saturation", "%", "%"],
  ["weight", "29463-7", "Body weight", "[lb_av]", "lb"],
  ["height", "8302-2", "Body height", "[in_i]", "in"],
  ["bmi", "39156-5", "Body mass index", "kg/m2", "kg/m²"]
];
const BP = [["sbp", "8480-6", "Systolic blood pressure"], ["dbp", "8462-4", "Diastolic blood pressure"]];
const MED_STATUS = new Map([["Active", "active"], ["On hold", "on-hold"], ["Discontinued", "stopped"], ["Historical", "unknown"]]);

// No assertion of US Core conformance. Unknowns remain unknown rather than
// inferring coded allergy, drug, gender, timing or condition status data.
export function buildClinicalPreview(p, { orders = [], rxOrders = [], dispenses = [], appointments = [], notes = [], standards = false } = {}) {
  if (!p || typeof p !== "object" || !validId(p.id) || !validId(p.clinic)) deny(422, "Invalid chart identifier.");
  const patientId = previewPatientLogicalId(p.clinic, p.id);
  const subject = { reference: urn(patientId) };
  const warnings = new Set();
  const resources = [];
  const seen = new Set();
  const add = (type, key, fields) => {
    const id = type === "Patient" ? patientId : uuid(p.clinic, p.id, type, key);
    if (seen.has(id)) { warnings.add("DUPLICATE_SOURCE_ID"); return null; }
    seen.add(id);
    resources.push({ fullUrl: urn(id), resource: { resourceType: type, id, ...fields } });
    return urn(id);
  };

  const name = text(p.name), dob = date(p.dob);
  if (!name) warnings.add("MISSING_NAME");
  if (!dob) warnings.add("MISSING_OR_INVALID_BIRTH_DATE");
  const telecom = [["phone", p.phone, "mobile"], ["phone", p.phone2, ({ Home: "home", Work: "work", Mobile: "mobile" })[p.phone2Type]], ["email", p.email]]
    .filter(([, value]) => text(value))
    .map(([system, value, use]) => ({ system, value: text(value), ...(use ? { use } : {}) }));
  // Source gender is gender identity, and sexAtBirth is not administrative gender.
  // Do not conflate either with the FHIR Patient.gender field.
  if (text(p.gender) || text(p.sexAtBirth) || text(p.sex)) warnings.add("ADMINISTRATIVE_GENDER_NOT_MAPPED");
  const a = p.addr && typeof p.addr === "object" ? p.addr : { line1: p.address };
  const line = [text(a.line1), text(a.line2)].filter(Boolean);
  const address = { ...(line.length ? { line } : {}), ...(text(a.city) ? { city: text(a.city) } : {}), ...(text(a.state) ? { state: text(a.state) } : {}), ...(text(a.zip) ? { postalCode: text(a.zip) } : {}) };
  add("Patient", "", {
    identifier: [
      { system: "https://edgeclinicalehr.com/fhir/sid/clinic/" + encodeURIComponent(p.clinic) + "/patient-id", value: p.id },
      ...(text(p.mrn) ? [{ system: "https://edgeclinicalehr.com/fhir/sid/clinic/" + encodeURIComponent(p.clinic) + "/mrn", value: text(p.mrn) }] : [])
    ],
    ...(name ? { name: [{ text: name }] } : {}), ...(dob ? { birthDate: dob } : {}),
    ...(telecom.length ? { telecom } : {}), ...(Object.keys(address).length ? { address: [address] } : {})
  });

  for (const d of list(p.dx)) {
    if (!Array.isArray(d) || !text(d[0]) || !/^[A-Z][0-9][A-Z0-9](?:\.[A-Z0-9]{1,4})?$/i.test(d[0].trim())) {
      warnings.add("UNMAPPED_DIAGNOSIS"); continue;
    }
    const code = d[0].trim().toUpperCase(), display = text(d[1]);
    add("Condition", code, { subject, code: concept(FHIR + "/sid/icd-10-cm", code, display) });
    warnings.add("DIAGNOSIS_STATUS_AND_TERMINOLOGY_NOT_VALIDATED");
  }

  for (const m of list(p.medications)) {
    if (!m || !validId(m.id) || !text(m.name)) { warnings.add("UNMAPPED_MEDICATION"); continue; }
    // A prescribed drug is not evidence the patient takes it. Map actual order
    // records separately in a later phase; never fabricate a MedicationStatement.
    if (!["Patient reported", "Clinician documented", "Outside record"].includes(text(m.source))) { warnings.add("MEDICATION_USE_NOT_CONFIRMED"); continue; }
    const start = date(m.start), stop = date(m.stop);
    const dosage = [text(m.dose), text(m.route), text(m.frequency)].filter(Boolean).join(" · ");
    const effectivePeriod = start || stop ? { ...(start ? { start } : {}), ...(stop ? { end: stop } : {}) } : null;
    const validPeriod = !start || !stop || start <= stop;
    if (!validPeriod || (m.start && !start) || (m.stop && !stop)) warnings.add("INVALID_MEDICATION_DATE");
    add("MedicationStatement", m.id, {
      status: MED_STATUS.get(m.status) || "unknown", subject,
      medicationCodeableConcept: { text: [text(m.name), text(m.strength)].filter(Boolean).join(" ") },
      ...(dosage ? { dosage: [{ text: dosage }] } : {}),
      ...(effectivePeriod && validPeriod ? { effectivePeriod } : {})
    });
    warnings.add("MEDICATION_RXNORM_NOT_MAPPED");
  }

  // Actual order records, separate from chart medication reconciliation.
  const sourceScoped = r => r && r.patient === p.id && r.clinic === p.clinic && validId(r.id);
  const confirmedDispense = d => sourceScoped(d)&&!d.void&&text(d.name)&&date(d.date)&&instant(d.at)&&
    Number.isFinite(d.quantity)&&d.quantity>0&&text(d.unit)&&d.signIntent===true&&
    d.dispenseStaffConfirmed===true&&text(d.prescriberName)&&validId(d.dispensedById);
  const postedDispenses = new Map(list(dispenses).filter(confirmedDispense).map(d=>[d.id,d]));
  const rxReferences = new Map();
  for (const r of list(rxOrders)) {
    if (!sourceScoped(r) || !text(r.name)) { warnings.add("UNMAPPED_MEDICATION_ORDER"); continue; }
    const active = ["Signed • not sent", "Sent via eNavvi"].includes(r.status) && text(r.signedAt);
    const supplied = r.status === "Signed • dispensed onsite" && r.fulfillment === "stock" &&
      instant(r.signedAt) && r.signIntent === true && postedDispenses.get(r.dispenseId)?.rxOrder === r.id;
    const status = r.status === "Draft" ? "draft" : r.status === "Cancelled" ? "cancelled" : supplied ? "completed" : active ? "active" : "unknown";
    const authoredOn = date(r.date);
    const dosage = [text(r.dose), text(r.route), text(r.frequency)].filter(Boolean).join(" · ");
    const rxRef = add("MedicationRequest", r.id, { status, intent: "order", subject,
      medicationCodeableConcept: { text: [text(r.name), text(r.strength)].filter(Boolean).join(" ") },
      ...(authoredOn ? { authoredOn } : {}), ...(dosage ? { dosageInstruction: [{ text: dosage }] } : {}),
      ...(text(r.indication) ? { reasonCode: [{ text: text(r.indication) }] } : {}),
      ...(text(r.status) ? { note: [{ text: "Source order status: " + text(r.status) }] } : {})
    });
    if (rxRef && supplied) rxReferences.set(r.id, {ref:rxRef,dispenseId:r.dispenseId});
    warnings.add("MEDICATION_RXNORM_NOT_MAPPED");
    if (!authoredOn) warnings.add("MEDICATION_ORDER_DATE_NOT_MAPPED");
    if (r.status === "Sent via eNavvi") warnings.add("EXTERNAL_TRANSMISSION_NOT_VERIFIED");
    if ((r.fulfillment === "stock" || r.dispenseId) && !supplied) warnings.add("SEPARATE_DISPENSE_NOT_MAPPED");
  }

  // Only a posted, nonvoid dispense is mapped. A cancelled/voided record is
  // preserved in the EHI pilot, but cannot prove medication was handed over.
  for (const d of list(dispenses)) {
    if (!confirmedDispense(d)) {
      warnings.add("DISPENSE_REQUIRES_REVIEW"); continue;
    }
    const directions = [text(d.dose), text(d.route), text(d.frequency)].filter(Boolean).join(" · ");
    const linkedRx = rxReferences.get(d.rxOrder);
    const rx = linkedRx?.dispenseId === d.id ? linkedRx.ref : null;
    add("MedicationDispense", d.id, {
      status: "completed", subject, medicationCodeableConcept: { text: [text(d.name), text(d.strength)].filter(Boolean).join(" ") },
      quantity: { value: d.quantity, unit: text(d.unit) }, whenHandedOver: d.date,
      ...(rx ? { authorizingPrescription: [{ reference: rx }] } : {}),
      ...(directions ? { dosageInstruction: [{ text: directions }] } : {}),
      ...(text(d.notes) ? { note: [{ text: text(d.notes) }] } : {})
    });
    warnings.add("MEDICATION_RXNORM_NOT_MAPPED");
    if (d.rxOrder && !rx) warnings.add("DISPENSE_PRESCRIPTION_LINK_NOT_MAPPED");
  }

  // A scheduled visit is not a clinical encounter. Only explicitly completed
  // visits with a matching, dated, nonmasked signed note are used.
  const signed = list(notes).filter(n => {
    const ok = sourceScoped(n) && !n.masked && !n.providerSignature?.legacy &&
      instant(n.providerSignature?.at) && text(n.providerSignature?.name) &&
      n.signedBody?.id === n.id && n.signedBody?.identity?.patientId === p.id &&
      date(n.signedBody?.date) && n.signedBody.date === n.date && text(n.signedBody?.body) &&
      ["Signed", "Pending review", "Returned"].includes(n.status);
    if (!ok) warnings.add("NOTE_NOT_EXPORTED_REQUIRES_REVIEW");
    return ok;
  });
  const encounters = new Map();
  for (const a of list(appointments)) {
    const mode = ({ "In person": "AMB", Telehealth: "VR" })[a?.mode];
    if (!sourceScoped(a) || a.status !== "Completed" || !mode || !date(a.date) ||
        !signed.some(n => n.appointment === a.id && n.date === a.date)) {
      warnings.add("APPOINTMENT_NOT_CONFIRMED_AS_ENCOUNTER"); continue;
    }
    const ref = add("Encounter", a.id, { status: "finished", subject,
      class: { system: "http://terminology.hl7.org/CodeSystem/v3-ActCode", code: mode },
      period: { start: a.date }, ...(text(a.type) ? { type: [{ text: text(a.type) }] } : {}) });
    if (ref) encounters.set(a.id, { ref, date: a.date });
    if (text(a.time)) warnings.add("ENCOUNTER_TIME_ZONE_NOT_MAPPED");
  }
  for (const n of signed) {
    const frozen = n.signedBody;
    // Exact signed body, not regenerated text or current chart state. Signed
    // addenda and review history still require separate document mapping.
    const data = Buffer.from(frozen.body, "utf8");
    if (data.length > 256 * 1024) { warnings.add("NOTE_EXCEEDS_PREVIEW_LIMIT"); continue; }
    const e = encounters.get(n.appointment);
    add("DocumentReference", n.id, { status: "current", ...(n.status === "Signed" ? { docStatus: "final" } : {}),
      subject, date: n.providerSignature.at,
      ...(text(frozen.type) ? { type: { text: text(frozen.type) } } : {}),
      content: [{ attachment: { contentType: "text/plain", data: data.toString("base64"),
        size: data.length, title: "Recorded signed note body" } }],
      context: { period: { start: frozen.date }, ...(e?.date === frozen.date ? { encounter: [{ reference: e.ref }] } : {}) }
    });
    if (list(n.addenda).length || list(n.supervisorSignatures).length) warnings.add("NOTE_ADDENDA_AND_COSIGNATURES_NOT_MAPPED");
    warnings.add("NOTE_TYPE_AND_PROVENANCE_NOT_VALIDATED");
  }

  for (const o of list(orders)) {
    if (!sourceScoped(o) || !text(o.test)) { warnings.add("UNMAPPED_DIAGNOSTIC_ORDER"); continue; }
    const active = ["Signed • not sent", "In progress"].includes(o.status) && text(o.signedAt);
    // Result availability/review doesn't necessarily establish fulfillment.
    const status = o.status === "Draft" ? "draft" : o.status === "Cancelled" ? "revoked" : active ? "active" : "unknown";
    const orderRef = add("ServiceRequest", o.id, { status, intent: "order", subject, code: { text: text(o.test) },

      ...(text(o.indication) ? { reasonCode: [{ text: text(o.indication) }] } : {}),
      ...(text(o.status) ? { note: [{ text: "Source order status: " + text(o.status) }] } : {})
    });
    if (!orderRef) continue;
    warnings.add("DIAGNOSTIC_TERMINOLOGY_AND_REQUESTED_DATE_NOT_MAPPED");
    for (const r of list(o.results)) {
      if (!r || !validId(r.id) || ["Draft", "Cancelled"].includes(o.status)) { warnings.add("UNMAPPED_DIAGNOSTIC_REPORT"); continue; }
      const result = [];
      for (const [i, item] of list(r.items).entries()) {
        if (!item || !text(item.test) || !text(item.value)) { warnings.add("UNMAPPED_RESULT_VALUE"); continue; }
        const ref = add("Observation", JSON.stringify(["result", o.id, r.id, i]), { status: "unknown", subject,
          basedOn: [{ reference: orderRef }], code: { text: text(item.test) },
          // Keep original entered value and units together; they are free text.
          // Don't parse numbers or infer LOINC, UCUM or result flags.
          valueString: [text(item.value), text(item.units)].filter(Boolean).join(" "),
          ...(text(item.range) ? { referenceRange: [{ text: text(item.range) }] } : {}),
          ...(text(item.flag) ? { interpretation: [{ text: text(item.flag) }] } : {})
        });
        if (ref) result.push({ reference: ref });
      }
      if (!result.length && !text(r.report)) { warnings.add("UNMAPPED_DIAGNOSTIC_REPORT"); continue; }
      add("DiagnosticReport", JSON.stringify([o.id, r.id]), { status: "unknown", subject, basedOn: [{ reference: orderRef }],
        code: { text: text(o.test) }, ...(result.length ? { result } : {}),
        ...(text(r.report) ? { conclusion: text(r.report) } : {})
      });
      // reported is report date, not collection/effective time or a full instant.
      warnings.add("REPORT_TIMING_AND_STATUS_NOT_MAPPED");
      warnings.add("RESULT_TERMINOLOGY_AND_UNITS_NOT_VALIDATED");
    }
  }

  for (const v of list(p.vitalsLog)) {
    if (!v || !validId(v.id) || !date(v.date) || !v.values || typeof v.values !== "object") {
      warnings.add("INVALID_MEASUREMENT"); continue;
    }
    const values = v.values;
    // The chart stores local measurement time, not a UTC offset. Preserve the
    // recorded calendar date; don't relabel the time as UTC or recordedAt.
    if (text(v.time)) warnings.add("MEASUREMENT_TIME_ZONE_NOT_MAPPED");
    const base = {
      status: "unknown", // chart has no result-status field
      category: [concept("http://terminology.hl7.org/CodeSystem/observation-category", "vital-signs", "Vital signs")],
      subject, effectiveDateTime: v.date,
      ...((text(v.source) || text(v.context)) ? { note: [{ text: [text(v.source), text(v.context)].filter(Boolean).join(" · ") }] } : {})
    };
    const has = k => Object.hasOwn(values, k) && values[k] !== null && values[k] !== "";
    for (const [key, code, display, unit, label] of VITALS) {
      if (!has(key)) continue;
      const value = values[key];
      if (!isNumber(value) || (key === "spo2" && value > 100) || (["weight", "height", "bmi"].includes(key) && value <= 0)) { warnings.add("INVALID_MEASUREMENT_VALUE"); continue; }
      add("Observation", JSON.stringify(["vital", v.id, key]), { ...base, code: concept(LOINC, code, display), valueQuantity: quantity(value, unit, label) });
    }
    if (BP.some(([key]) => has(key))) {
      if (BP.every(([key]) => isNumber(values[key]))) {
        add("Observation", JSON.stringify(["vital", v.id, "bp"]), { ...base, code: concept(LOINC, "85354-9", "Blood pressure panel"),
          component: BP.map(([key, code, display]) => ({ code: concept(LOINC, code, display), valueQuantity: quantity(values[key], "mm[Hg]", "mm Hg") })) });
      } else warnings.add("INCOMPLETE_OR_INVALID_BLOOD_PRESSURE");
    }
    if (Object.keys(values).some(k => !["sbp", "dbp", ...VITALS.map(x => x[0])].includes(k))) warnings.add("ADDITIONAL_MEASUREMENT_NOT_MAPPED");
  }
  if (list(p.vitalsLog).length) warnings.add("MEASUREMENT_STATUS_NOT_MAPPED");
  // New backend-only structured mapping. Preserve only a current, matching
  // clinician-maintained checklist; never parse unreviewed free text as a
  // verified positive/negative allergy or reaction.
  if (standards && p.allergyList && Array.isArray(p.allergyList.items)) {
    const a=p.allergyList, items=a.items.filter(x=>typeof x==="string"&&x.trim()===x&&x.length>0&&x.length<=200);
    const exact=[...(a.nkda===true?["NKDA (no known drug allergies)"]:[]),...items,...(text(a.other)?[text(a.other)]:[])].join("; ")||"Not documented";
    if(exact===p.allergies && items.length===a.items.length && new Set(items).size===items.length && p.allergiesSource!=="Patient reported"){
      for(const label of items) add("AllergyIntolerance",label,{patient:subject,code:{text:label},
        clinicalStatus:concept("http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical","active","Active"),
        ...(instant(a.updatedAt)?{recordedDate:a.updatedAt}:{})});
      // NKDA is explicitly recorded; omit if any other allergy text is
      // present, avoiding an inconsistent assertion.
      if(a.nkda===true&&!items.length&&!text(a.other))add("AllergyIntolerance","nkda",{patient:subject,
        code:concept("http://snomed.info/sct","409137002","No known drug allergies"),
        clinicalStatus:concept("http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical","active","Active"),
        ...(instant(a.updatedAt)?{recordedDate:a.updatedAt}:{})});
      if(items.length)warnings.add("STRUCTURED_ALLERGY_TERMINOLOGY_REQUIRES_REVIEW");
    }else warnings.add("ALLERGY_CHECKLIST_NOT_CURRENT");
  }
  if (text(p.allergies)) warnings.add("FREE_TEXT_ALLERGIES_NOT_CODED");
  if (list(p.docs).length) warnings.add("ATTACHMENTS_NOT_EXPORTED");
  if (standards) {
    // Exact recognized vaccine labels, conservative CVX map. This shared
    // source also includes medication injections: never map by substring.
    const cvx=new Map([["tdap","115"],["mmr","03"],["varicella","21"],["shingrix","187"],["pcv13","133"],["pcv15","215"],["pcv20","216"],["pcv21","327"],["ppsv23","33"]]);
    let unmapped=false;
    for(const v of list(p.vaccines)){
      const label=text(v?.name),key=label.toLowerCase(),prior=["Historical / outside record","Patient reported"].includes(v?.status),onsite=v?.status==="Administered onsite",declined=v?.status==="Declined";
      const code=cvx.get(key)||(prior&&["influenza","influenza vaccine"].includes(key)?"88":null);
      if(!v||!validId(v.id)||!date(v.date)||!code||(!prior&&!onsite&&!declined)){unmapped=true;continue;}
      if(onsite&&(!text(v.manufacturer)||!text(v.lot)||!text(v.dose)||!text(v.route)||!text(v.site)||!text(v.provider))){unmapped=true;continue;}
      add("Immunization",v.id,{patient:subject,status:declined?"not-done":"completed",vaccineCode:concept("http://hl7.org/fhir/sid/cvx",code,label),
        occurrenceDateTime:v.date,primarySource:onsite,
        ...(instant(v.recordedAt)?{recorded:v.recordedAt}:{}),...(text(v.lot)?{lotNumber:text(v.lot)}:{}),
        ...(date(v.expiry)?{expirationDate:v.expiry}:{}),...(text(v.route)?{route:{text:text(v.route)}}:{}),
        ...(text(v.site)?{site:{text:text(v.site)}}:{}),...(text(v.notes)?{note:[{text:text(v.notes)}]}:{})});
    }
    if(unmapped) warnings.add("IMMUNIZATIONS_OR_INJECTIONS_REQUIRE_REVIEW");
  }else if (list(p.vaccines).length) warnings.add("IMMUNIZATIONS_NOT_EXPORTED");

  return {
    preview: true,
    complete: false,
    warnings: [...warnings].sort(),
    bundle: { resourceType: "Bundle", type: "collection", meta: { tag: [{ system: "urn:edgeclinical:engineering", code: "incomplete-test-preview" }] }, entry: resources }
  };
}

// Strictly memory/mock only. An environment flag by itself cannot expose a
// route backed by Firestore. Never enable mock authentication for live data.
export function interoperabilityPreviewEnabled(env = process.env) {
  return env.EDGE_INTEROP_PREVIEW === "true" && env.EDGE_STORE === "memory" && env.EDGE_AUTH === "mock";
}
// Shared tenant/patient scoped data adapter; only called with server-trusted
// context from the synthetic preview or the isolated grant service.
export async function readPreviewChart(clinic, pid, storage = store) {
  if (!validId(clinic) || !validId(pid)) deny(404, "Patient not found.");
  const row = await storage.get("records", "patients__" + pid);
  // Use both stored scope and embedded scope. Don't reveal cross-clinic existence.
  if (!row || row.coll !== "patients" || row.patient !== pid || row.clinic !== clinic || row._id !== "patients__"+pid) deny(404, "Patient not found.");
  let chart;
  try { chart = JSON.parse(row.data); } catch { deny(422, "Invalid chart record."); }
  if (!chart || chart.id !== pid || chart.clinic !== clinic) deny(404, "Patient not found.");
  return chart;
}


export async function readScopedClinicalPreview(clinic, pid, storage = store, expanded = false, standards = false) {
  const chart = await readPreviewChart(clinic, pid, storage);
  const linked = async coll => {
    const rows = await storage.query("records", [["clinic", clinic], ["patient", pid], ["coll", coll]]);
    return rows.map(d => {
      if (d.clinic !== clinic || d.patient !== pid || d.coll !== coll) deny(422, "Invalid linked record scope.");
      let record;
      try { record = JSON.parse(d.data); } catch { deny(422, "Invalid linked record."); }
      if (!record || record.clinic !== clinic || record.patient !== pid || !validId(record.id) || d._id !== coll + "__" + record.id) deny(422, "Invalid linked record scope.");
      return record;
    });
  };
  const [orders, rxOrders] = await Promise.all([linked("orders"), linked("rxOrders")]);
  if (!expanded) return buildClinicalPreview(chart, { orders, rxOrders });
  const [dispenses, appointments, notes] = await Promise.all([linked("dispenses"), linked("appointments"), linked("notes")]);
  return buildClinicalPreview(chart, { orders, rxOrders, dispenses, appointments, notes, standards });
}

// Only called with the server-authenticated session, never caller-supplied actor.
export async function interoperabilityPreviewApi(me, body, { env = process.env, storage = store } = {}) {
  if (!interoperabilityPreviewEnabled(env)) deny(404, "Not found.");
  if (me?.kind !== "staff" || !ROLES.has(me.role) || !validId(me.clinic) || !text(me.uid)) deny(403, "Clinical staff access required.");
  if (!body || Object.keys(body).length !== 1 || !Object.hasOwn(body, "patientId") || !validId(body.patientId)) deny(400, "A single patient identifier is required.");
  const pid = body.patientId;
  const result = await readScopedClinicalPreview(me.clinic, pid, storage);
  // A separate create-only server record; no client-editable audit collection.
  // Fail closed if audit persistence fails. Not a certified or WORM audit log.
  const id = randomUUID();
  await storage.commit([{ coll: "interoperabilityPreviewAudit", id, createOnly: true, fields: {
    actor: me.uid, clinic: me.clinic, patient: pid, action: "clinical-preview", at: new Date().toISOString(), outcome: "generated"
  } }]);
  return result;
}
