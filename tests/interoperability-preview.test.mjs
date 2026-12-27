import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
process.env.EDGE_STORE = "memory";
process.env.EDGE_AUTH = "mock";
const { store } = await import("../lib/store.mjs");
const { buildClinicalPreview, interoperabilityPreviewApi, interoperabilityPreviewEnabled } = await import("../lib/interoperability-preview.mjs");

const chart = {
  clinic: "clinic-a", id: "test-p1", name: "Fictional Patient",
  dob: "1980-02-29", sexAtBirth: "Female", gender: "Woman",
  phone: "5550100", email: "fictional@example.invalid",
  addr: { line1: "100 Example Street", city: "Example", state: "TN", zip: "00000" },
  allergies: "No allergy history documented",
  dx: [["I10", "Hypertension"], ["invalid code", "Free-text diagnosis"]],
  medications: [
    { id: "m1", name: "Example medication", strength: "10 mg", status: "Active", source: "Patient reported", dose: "1 tablet", start: "2025-01-01" },
    { id: "m2", name: "Unconfirmed order", status: "Active", source: "Prescribed (use not confirmed)" }
  ],
  vitalsLog: [{ id: "v1", date: "2026-12-01", time: "09:30", source: "Nurse measured",
    values: { sbp: 126, dbp: 78, pulse: 72, resp: 16, spo2: 98, temp: 98.6, weight: 160, height: 66, bmi: 25.8, waist: 32 } }],
  docs: [{ id: "doc", data: "NOT_FOR_PREVIEW" }], vaccines: [{ id: "vax" }],
  internalSecret: "DO_NOT_EXPORT_ARBITRARY_CHART_FIELDS"
};
const rows = r => r.bundle.entry.map(x => x.resource);
const getObs = (r, code) => rows(r).find(x => x.resourceType === "Observation" && x.code.coding[0].code === code);
const storeChart = async p => store.commit([{ coll: "records", id: "patients__" + p.id, fields: { coll: "patients", clinic: p.clinic, patient: p.id, data: JSON.stringify(p) } }]);
const enabledEnv = { EDGE_STORE: "memory", EDGE_AUTH: "mock", EDGE_INTEROP_PREVIEW: "true" };
const opts = { env: enabledEnv };
const clinician = { kind: "staff", role: "Clinician", uid: "synthetic-staff", clinic: chart.clinic };
await storeChart(chart);
await storeChart({ ...chart, clinic: "clinic-b", id: "test-p2" });

test("collection preview is deterministic, non-mutating and explicitly incomplete", () => {
  const before = JSON.stringify(chart), a = buildClinicalPreview(chart);
  assert.deepEqual(a, buildClinicalPreview(chart));
  assert.equal(JSON.stringify(chart), before);
  assert.equal(a.complete, false);
  assert.equal(a.bundle.type, "collection");
  assert.equal(rows(a).find(x => x.resourceType === "Patient").gender, undefined);
  assert.equal(rows(a).find(x => x.resourceType === "Patient").birthDate, chart.dob);
  const patientEntry = a.bundle.entry.find(x => x.resource.resourceType === "Patient");
  for (const { fullUrl, resource } of a.bundle.entry) {
    assert.equal(fullUrl, "urn:uuid:" + resource.id);
    if (resource.subject) assert.equal(resource.subject.reference, patientEntry.fullUrl);
  }
  assert.notEqual(buildClinicalPreview({ ...chart, clinic: "other" }).bundle.entry[0].fullUrl, patientEntry.fullUrl);
  assert.ok(a.warnings.includes("FREE_TEXT_ALLERGIES_NOT_CODED"));
  assert.ok(a.warnings.includes("MEDICATION_RXNORM_NOT_MAPPED"));
  assert.ok(a.warnings.includes("MEDICATION_USE_NOT_CONFIRMED"));
  assert.ok(a.warnings.includes("IMMUNIZATIONS_NOT_EXPORTED"));
  assert.ok(a.warnings.includes("ATTACHMENTS_NOT_EXPORTED"));
  assert.doesNotMatch(JSON.stringify(a), /NOT_FOR_PREVIEW|DO_NOT_EXPORT/);
});

test("FHIR codes, original units, BP components and calendar date are retained", () => {
  const r = buildClinicalPreview(chart);
  const bp = getObs(r, "85354-9");
  assert.equal(bp.valueQuantity, undefined);
  assert.deepEqual(bp.component.map(c => [c.code.coding[0].code, c.valueQuantity.value, c.valueQuantity.code]), [["8480-6", 126, "mm[Hg]"], ["8462-4", 78, "mm[Hg]"]]);
  const expected = { "8310-5": [98.6, "[degF]"], "29463-7": [160, "[lb_av]"], "8302-2": [66, "[in_i]"], "39156-5": [25.8, "kg/m2"], "8867-4": [72, "/min"], "9279-1": [16, "/min"], "2708-6": [98, "%"] };
  for (const [code, [value, unit]] of Object.entries(expected)) {
    const o = getObs(r, code);
    assert.equal(o.valueQuantity.value, value);
    assert.equal(o.valueQuantity.code, unit);
    assert.equal(o.valueQuantity.system, "http://unitsofmeasure.org");
    assert.equal(o.category[0].coding[0].system, "http://terminology.hl7.org/CodeSystem/observation-category");
    assert.equal(o.effectiveDateTime, "2026-12-01");
    assert.equal(o.status, "unknown");
  }
  assert.ok(r.warnings.includes("MEASUREMENT_TIME_ZONE_NOT_MAPPED"));
  assert.ok(r.warnings.includes("ADDITIONAL_MEASUREMENT_NOT_MAPPED"));
  assert.equal(rows(r).filter(x => x.resourceType === "Condition").length, 1);
  assert.equal(rows(r).filter(x => x.resourceType === "MedicationStatement").length, 1);
  assert.equal(rows(r).find(x => x.resourceType === "MedicationStatement").status, "active");
});

test("invalid dates, partial BP and ambiguous data are not converted to plausible readings", () => {
  const r = buildClinicalPreview({ ...chart, dob: "1980-02-30", vitalsLog: [
    { id: "bad", date: "2026-02-30", values: { pulse: 72 } },
    { id: "partial", date: "2026-01-01", values: { sbp: 120, pulse: "72", spo2: 101, temp: null, weight: 0 } }
  ] });
  assert.equal(rows(r)[0].birthDate, undefined);
  assert.equal(rows(r).filter(x => x.resourceType === "Observation").length, 0);
  assert.ok(r.warnings.includes("INVALID_MEASUREMENT"));
  assert.ok(r.warnings.includes("INVALID_MEASUREMENT_VALUE"));
  assert.ok(r.warnings.includes("INCOMPLETE_OR_INVALID_BLOOD_PRESSURE"));
});

test("duplicate source IDs do not yield duplicate FHIR logical IDs", () => {
  const r = buildClinicalPreview({ ...chart, vitalsLog: [chart.vitalsLog[0], chart.vitalsLog[0]] });
  assert.equal(new Set(r.bundle.entry.map(x => x.fullUrl)).size, r.bundle.entry.length);
  assert.ok(r.warnings.includes("DUPLICATE_SOURCE_ID"));
});

test("preview defaults off and cannot be enabled against Firestore or real authentication", async () => {
  for (const env of [{}, { ...enabledEnv, EDGE_STORE: "firestore" }, { ...enabledEnv, EDGE_AUTH: "real" }, { ...enabledEnv, EDGE_INTEROP_PREVIEW: "false" }]) {
    assert.equal(interoperabilityPreviewEnabled(env), false);
    await assert.rejects(interoperabilityPreviewApi(clinician, { patientId: chart.id }, { env }), {status:404});
  }
  assert.equal(interoperabilityPreviewEnabled(enabledEnv), true);
});
test("role and existing clinic boundaries reject access without revealing other patients", async () => {
  for (const me of [undefined, { ...clinician, kind: "patient" }, { ...clinician, role: "Billing" }, { ...clinician, role: "Front desk" }, { ...clinician, kind: "admin" }]) {
    await assert.rejects(interoperabilityPreviewApi(me, { patientId: chart.id }, opts), {status:403});
  }
  await assert.rejects(interoperabilityPreviewApi(clinician, { patientId: "test-p2" }, opts), {status:404});
  await assert.rejects(interoperabilityPreviewApi(clinician, { patientId: "nonexistent" }, opts), {status:404});
  await assert.rejects(interoperabilityPreviewApi(clinician, { patientId: chart.id, clinic: "clinic-b" }, opts), {status:400});
  await assert.rejects(interoperabilityPreviewApi(clinician, { patientId: [chart.id] }, opts), {status:400});
  const mismatch = { ...chart, id: "mismatch", clinic: "clinic-b" };
  await store.commit([{coll:"records", id:"patients__mismatch", fields:{coll:"patients",clinic:"clinic-a",patient:"mismatch",data:JSON.stringify(mismatch)}}]);
  await assert.rejects(interoperabilityPreviewApi(clinician, { patientId: "mismatch" }, opts), {status:404});
});

test("successful preview records a separate create-only audit without changing the chart", async () => {
  const before = await store.get("records", "patients__" + chart.id);
  const start = (await store.query("interoperabilityPreviewAudit")).length;
  const result = await interoperabilityPreviewApi(clinician, { patientId: chart.id }, opts);
  const events = await store.query("interoperabilityPreviewAudit");
  assert.equal(events.length, start + 1);
  assert.equal(events.at(-1).actor, clinician.uid);
  assert.equal(events.at(-1).clinic, chart.clinic);
  assert.equal(events.at(-1).patient, chart.id);
  assert.equal(events.at(-1).action, "clinical-preview");
  assert.equal(events.at(-1).outcome, "generated");
  assert.equal(result.preview, true);
  assert.deepEqual(await store.get("records", "patients__" + chart.id), before);
  assert.equal(Object.hasOwn(events.at(-1), "data"), false);
  const storage = { get: (...a) => store.get(...a), query: (...a) => store.query(...a), commit: async writes => { assert.equal(writes[0].createOnly, true); throw Error("audit unavailable"); } };
  await assert.rejects(interoperabilityPreviewApi(clinician, { patientId: chart.id }, { ...opts, storage }), /audit unavailable/);
});

test("server routes preview only after existing session validation and checks flag before session", () => {
  const src = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
  const guard = src.indexOf('path === "/api/interoperability/preview" && !interoperabilityPreviewEnabled()');
  const session = src.indexOf("me = await session(req, (clinic, staff) => networkAllows(clinic, address, staff))");
  const network = src.indexOf("await requireNetwork(me, address, opening); await requireCountry(me, address);");
  const handler = src.indexOf('path === "/api/interoperability/preview" && req.method === "POST"');
  assert.ok(guard >= 0 && session > guard && network > session && handler > network);
});

test("prescribed, external and dispensed-only records do not imply confirmed use", () => {
  const p = { ...chart, medications: [
    { id: "localrx", name: "Example A", status: "Active", source: "Prescribed (use not confirmed)" },
    { id: "externalrx", name: "Example B", status: "Active", source: "Prescribed via eNavvi (use not confirmed)" },
    { id: "stock", name: "Example C", status: "Active", source: "Onsite dispense" },
    { id: "pharmacy", name: "Example D", status: "Active", source: "Pharmacy record" }
  ] };
  const r = buildClinicalPreview(p);
  assert.equal(rows(r).filter(x => x.resourceType === "MedicationStatement").length, 0);
  assert.ok(r.warnings.includes("MEDICATION_USE_NOT_CONFIRMED"));
});

test("actual prescriptions are distinct from medication-use statements; result links preserve entered text", () => {
  const scope = { clinic: chart.clinic, patient: chart.id };
  const rxOrders = [
    { ...scope, id: "rx1", name: "Example A", status: "Signed • not sent", signedAt: "2026-12-01T15:30:00Z", date: "2026-12-01" },
    { ...scope, id: "rx2", name: "Example B", status: "Sent via eNavvi", signedAt: "2026-12-01T15:30:00Z" },
    { ...scope, id: "rx3", name: "Example C", status: "Draft" },
    { ...scope, id: "rx4", name: "Example D", status: "Cancelled" },
    { ...scope, id: "rx5", name: "Example E", status: "Signed • dispensed onsite", fulfillment: "stock" },
    { ...scope, id: "other", clinic:"clinic-b", name: "NOT_THIS_CLINIC", status: "Draft" }
  ];
  const orders = [{ ...scope, id: "o1", test: "Fictional laboratory test", status: "Reviewed", results: [
    { id: "r1", reported: "2026-12-02", report: "Source report", items: [{ test: "Example analyte", value: "<5", units: "source units", range: "source range", flag: "Low" }] }
  ] }];
  const r = buildClinicalPreview(chart, { orders, rxOrders });
  const rx=rows(r).filter(x=>x.resourceType==="MedicationRequest");
  assert.deepEqual(rx.map(x=>x.status), ["active","active","draft","cancelled","unknown"]);
  assert.equal(rx[0].note[0].text, "Source order status: Signed • not sent");
  assert.ok(r.warnings.includes("EXTERNAL_TRANSMISSION_NOT_VERIFIED"));
  assert.ok(r.warnings.includes("SEPARATE_DISPENSE_NOT_MAPPED"));
  const lab = rows(r).find(x => x.resourceType==="Observation" && x.code.text === "Example analyte");
  const report = rows(r).find(x => x.resourceType==="DiagnosticReport");
  const order = r.bundle.entry.find(x => x.resource.resourceType === "ServiceRequest");
  assert.equal(lab.valueString, "<5 source units");
  assert.equal(lab.valueQuantity, undefined);
  assert.equal(lab.referenceRange[0].text, "source range");
  assert.equal(lab.interpretation[0].text, "Low");
  assert.equal(lab.status, "unknown");
  assert.equal(report.issued, undefined);
  assert.equal(report.result[0].reference, "urn:uuid:" + lab.id);
  assert.equal(report.basedOn[0].reference, order.fullUrl);
  assert.equal(lab.basedOn[0].reference, order.fullUrl);
  assert.doesNotMatch(JSON.stringify(r), /NOT_THIS_CLINIC/);
});

test("associated order reads are clinic and patient scoped and don't include other records", async () => {
  const make = (id, clinic, patient) => {
    const item = { id, clinic, patient, name: id, status: "Draft" };
    return { coll:"records", id:"rxOrders__"+id, fields:{coll:"rxOrders", clinic, patient, data:JSON.stringify(item)} };
  };
  await store.commit([make("my-rx",chart.clinic,chart.id), make("other-clinic-rx","clinic-b",chart.id), make("other-patient-rx",chart.clinic,"other-patient")]);
  const r = await interoperabilityPreviewApi(clinician,{patientId:chart.id},opts);
  assert.match(JSON.stringify(r), /my-rx/);
  assert.doesNotMatch(JSON.stringify(r), /other-clinic-rx|other-patient-rx/);
  const data = { id:"mismatched-rx", clinic:"clinic-b", patient:chart.id, name:"DENIED",status:"Draft" };
  await store.commit([{coll:"records",id:"rxOrders__mismatched-rx",fields:{coll:"rxOrders",clinic:chart.clinic,patient:chart.id,data:JSON.stringify(data)}}]);
  await assert.rejects(interoperabilityPreviewApi(clinician,{patientId:chart.id},opts), {status:422});
});
