// Merging duplicate charts: nothing is lost, only permitted staff at the same clinic can do it, a stopped merge
// can be finished, and a browser left open can't undo it. Made-up patients only.
process.env.EDGE_STORE = "memory"; process.env.EDGE_AUTH = "mock";
import test from "node:test"; import assert from "node:assert/strict";
const { store } = await import("../lib/store.mjs"), { loadDb, saveRecords } = await import("../lib/api.mjs"), { mergeCharts, mergePreview, mergePatients } = await import("../lib/chart-merge.mjs");
const admin = { kind: "admin", uid: "o", role: "Administrator" }, clinic = (await loadDb(admin)).clinics[0].id, sub = { kind: "staff", uid: "u-sub", role: "Subadministrator", clinic, recordId: "sub", name: "Fictional Sub" }, desk = { kind: "staff", uid: "u-desk", role: "Front desk", clinic, recordId: "desk", name: "Fictional Desk" }, doc = { kind: "staff", uid: "u-doc", role: "Clinician", clinic, recordId: "doc", name: "Fictional Provider" };
const put = (coll, x, c = clinic) => store.commit([{ coll: "records", id: coll + "__" + x.id, fields: { coll, rid: x.id, clinic: c, patient: coll === "patients" ? x.id : x.patient || "", data: JSON.stringify({ clinic: c, ...x }) } }]);
const get = async (coll, id) => { const d = await store.get("records", coll + "__" + id); return d && { ...JSON.parse(d.data), _patient: d.patient }; };
const pat = (id, x = {}) => ({ id, name: "Sample Person", dob: "1990-02-03", phone: "6155550101", email: id + "@example.invalid", status: "Active", dx: [], docs: [], medications: [], intakes: [], vitalsLog: [], allergies: "Not documented", portalAccess: { status: "No access" }, ...x });
const staff = (id, role, grants = []) => put("staff", { id, name: id, role, access: { status: "Active", grants, history: [] } });
const denied = (p, status) => assert.rejects(p, e => e.status === status);
await staff("sub", "Subadministrator"); await staff("desk", "Front desk"); await staff("doc", "Clinician");

test("who can merge, and only within one clinic", async () => {
  await put("patients", pat("w1")); await put("patients", pat("w2")); await put("patients", pat("w3"), "elsewhere"); const b = { keep: "w1", other: "w2", confirmed: true };
  await denied(mergeCharts(desk, b), 403); await denied(mergePreview(doc, b), 403); await denied(mergeCharts({ kind: "patient", recordId: "w1", clinic }, b), 403);
  await denied(mergeCharts(sub, { ...b, confirmed: false }), 400); await denied(mergeCharts(sub, { ...b, other: "w1" }), 400); await denied(mergeCharts(sub, { ...b, other: "w3" }), 403); await denied(mergeCharts(admin, { ...b, other: "w3" }), 403);
  await denied(mergeCharts({ ...sub, clinic: "elsewhere" }, b), 403); await denied(mergeCharts(sub, { ...b, other: "gone" }), 404);
  await staff("desk", "Front desk", ["mergecharts"]); assert.equal((await mergeCharts(desk, b)).merged, true); await staff("desk", "Front desk");
});

test("everything moves, signed records keep their wording, and both originals are saved", async () => {
  const signed = { id: "n1", patient: "m2", status: "Signed", s: "Fictional history", providerSignature: { name: "Fictional Provider", at: "2026-01-02T00:00:00Z" }, signedBody: { body: "Exact signed text", identity: { name: "Sampel Person" } } };
  await put("patients", pat("m1", { allergies: "NKDA (no known drug allergies)", dx: [["I10", "Hypertension"]], medications: [{ id: "a", name: "Med A" }], clinicalHistory: { tobacco: "Never", surgeries: "" }, vitalsLog: [{ id: "v2", date: "2026-03-01", time: "09:00" }], status: "Inactive", inactiveReason: "x" }));
  await put("patients", pat("m2", { name: "Sampel Person", dob: "1990-03-02", phone: "6155550199", smsOptOut: true, allergies: "Penicillin", dx: [["I10", "Hypertension"], ["E11.9", "Type 2 diabetes"]], medications: [{ id: "a", name: "Med A" }, { id: "b", name: "Med B" }], clinicalHistory: { tobacco: "Former", surgeries: "Appendix" }, vitalsLog: [{ id: "v1", date: "2026-01-01", time: "09:00" }], docs: [{ id: "d1", name: "id.png", category: "Identification", data: "data:image/png;base64,AAAA" }], portalAccess: { status: "Enabled" } }));
  await put("notes", signed); await put("dispenses", { id: "dis1", patient: "m2", name: "Med B" }); await put("signedForms", { id: "sf1", patient: "m2", formId: "f1", signedAt: "2026-01-01", hash: "abc" }); await put("signRequests", { id: "sr1", patient: "m1", formId: "f2", status: "Pending" }); await put("signRequests", { id: "sr2", patient: "m2", formId: "f2", status: "Pending" });
  await store.commit([{ coll: "scanIndex", id: "sc1", fields: { clinic, patient: "m2", name: "scan" } }, { coll: "screeningSubmissions", id: "ss1", fields: { clinic, patient: "m2", data: JSON.stringify({ id: "ss1", patient: "m2", kind: "phq", score: 5 }) } }, { coll: "users", id: "pu", fields: { kind: "patient", recordId: "m2", clinic, email: "p@example.invalid" } }, { coll: "invites", id: "p%40example.invalid", fields: { kind: "patient", recordId: "m2", clinic } }]);
  const pre = await mergePreview(sub, { keep: "m1", other: "m2" }); assert.equal(pre.counts["Encounter notes"], 1); assert.equal(pre.counts["Scanned documents"], 1); assert.equal(pre.portal, "move"); assert.equal((await get("notes", "n1")).patient, "m2", "a preview changes nothing");
  const before = await store.get("records", "patients__m2"), out = await mergeCharts(sub, { keep: "m1", other: "m2", confirmed: true, choices: { phone: "other", bogus: "other" } }); assert.equal(out.formsDropped, 1);
  const p = await get("patients", "m1"); assert.equal(await get("patients", "m2"), null);
  assert.equal(p.name, "Sample Person"); assert.equal(p.dob, "1990-02-03"); assert.equal(p.phone, "6155550199"); assert.equal(p.smsOptOut, true); assert.equal(p.status, "Active");
  assert.equal(p.allergies, "Penicillin", "a recorded allergy outranks none known"); assert.deepEqual(p.dx.map(x => x[0]), ["I10", "E11.9"]); assert.deepEqual(p.medications.map(x => x.name), ["Med A", "Med B"]); assert.deepEqual(p.vitalsLog.map(x => x.id), ["v1", "v2"]); assert.equal(p.docs.length, 1); assert.equal(p.clinicalHistory.tobacco, "Never"); assert.equal(p.clinicalHistory.surgeries, "Appendix"); assert.equal(p.portalAccess.status, "Enabled");
  const diff = Object.fromEntries(p.mergedCharts[0].differences.map(d => [d.field, d.other])); assert.equal(diff["clinicalHistory.tobacco"], "Former"); assert.equal(diff.name, "Sampel Person"); assert.equal(diff.phone, "6155550101");
  const n = await get("notes", "n1"); assert.equal(n.patient, "m1"); assert.equal(n._patient, "m1"); assert.deepEqual(n.signedBody, signed.signedBody); assert.deepEqual(n.providerSignature, signed.providerSignature); assert.equal(n.mergedFrom, "m2");
  assert.equal((await get("dispenses", "dis1")).patient, "m1"); assert.equal((await get("signedForms", "sf1")).hash, "abc"); assert.equal(await get("signRequests", "sr2"), null); assert.equal((await store.get("scanIndex", "sc1")).patient, "m1"); assert.equal(JSON.parse((await store.get("screeningSubmissions", "ss1")).data).patient, "m1"); assert.equal((await store.get("users", "pu")).recordId, "m1"); assert.equal((await store.get("invites", "p@example.invalid")).recordId, "m1"); assert.equal(await store.get("invites", "p%40example.invalid"), null);
  assert.equal((await store.get("mergedChartParts", "m2-other")).data, before.data); assert.ok((await store.get("mergedChartParts", "m2-kept")).data); assert.equal((await store.get("mergedCharts", "m2")).status, "done");
  assert.match((await get("chartFlags", "merge-m2")).text, /review allergies/); assert.doesNotMatch((await get("audit", "merge-m2")).msg, /Sample|Sampel|Penicillin/);
  assert.equal((await store.query("records", [["patient", "m2"]])).length, 0);
  // Front desk staff aren't sent the clinical details that differed.
  assert.equal((await loadDb(desk)).patients.find(x => x.id === "m1").mergedCharts, undefined); assert.ok((await loadDb(doc)).patients.find(x => x.id === "m1").mergedCharts);
});

test("a browser left open can't undo a merge", async () => {
  await put("patients", pat("s1", { medications: [{ id: "k", name: "Kept" }] })); await put("patients", pat("s2", { medications: [{ id: "m", name: "Moved" }] })); const oldKept = await get("patients", "s1"), oldOther = await get("patients", "s2"); delete oldKept._patient; delete oldOther._patient;
  await mergeCharts(sub, { keep: "s1", other: "s2", confirmed: true });
  await denied(saveRecords(doc, { upserts: [{ coll: "patients", item: oldKept }] }), 409); await denied(saveRecords(admin, { upserts: [{ coll: "patients", item: oldOther }] }), 409);
  assert.equal((await get("patients", "s1")).medications.length, 2); assert.equal(await get("patients", "s2"), null);
  await saveRecords(doc, { upserts: [{ coll: "appointments", item: { id: "late", clinic, patient: "s2", date: "2026-05-05", time: "09:00", status: "Scheduled" } }] }); assert.equal((await get("appointments", "late")).patient, "s1");
  const now = await get("patients", "s1"); delete now._patient; now.phone = "6155550123"; now.mergedCharts[0].by = "Someone else"; await saveRecords(doc, { upserts: [{ coll: "patients", item: now }] }); const kept = await get("patients", "s1"); assert.equal(kept.phone, "6155550123"); assert.equal(kept.mergedCharts[0].by, "Fictional Sub");
  // Merging again later follows the whole chain.
  await put("patients", pat("s0")); await mergeCharts(sub, { keep: "s0", other: "s1", confirmed: true }); await saveRecords(doc, { upserts: [{ coll: "appointments", item: { id: "later", clinic, patient: "s2", date: "2026-05-06", time: "09:00", status: "Scheduled" } }] }); assert.equal((await get("appointments", "later")).patient, "s0");
});

test("a merge that stops partway is finished by running it again", async () => {
  await put("patients", pat("i1")); await put("patients", pat("i2", { medications: [{ id: "x", name: "Med X" }] })); for (let n = 0; n < 5; n++) await put("appointments", { id: "ia" + n, patient: "i2", date: "2026-01-0" + (n + 1) });
  const real = store.commit; let calls = 0; store.commit = async w => { if (++calls === 4) throw new Error("connection lost"); return real(w); };
  try { await assert.rejects(mergeCharts(sub, { keep: "i1", other: "i2", confirmed: true })); } finally { store.commit = real; }
  assert.ok(await get("patients", "i2"), "the duplicate is still there"); assert.equal((await mergePreview(sub, { keep: "i1", other: "i2" })).unfinished, true);
  await put("patients", pat("i3")); await denied(mergeCharts(sub, { keep: "i3", other: "i2", confirmed: true }), 409);
  await mergeCharts(sub, { keep: "i1", other: "i2", confirmed: true }); const p = await get("patients", "i1"); assert.equal(p.medications.length, 1); assert.equal(p.mergedCharts.length, 1); for (let n = 0; n < 5; n++) assert.equal((await get("appointments", "ia" + n)).patient, "i1");
});

test("large attached files move to scanned documents, and two portal sign-ins leave one", async () => {
  const file = "data:image/png;base64," + Buffer.alloc(330_000, 1).toString("base64"); await put("patients", pat("l1", { docs: [{ id: "k1", name: "k", category: "Insurance Card", data: file }] })); await put("patients", pat("l2", { docs: [{ id: "k2", name: "Other card", date: "2026-02-02", category: "Insurance Card", data: file }] }));
  await store.commit([{ coll: "users", id: "l-a", fields: { kind: "patient", recordId: "l1" } }, { coll: "users", id: "l-b", fields: { kind: "patient", recordId: "l2" } }]);
  await mergeCharts(sub, { keep: "l1", other: "l2", confirmed: true }); assert.deepEqual((await get("patients", "l1")).docs.map(d => d.id), ["k1"]);
  const [s] = await store.query("scanIndex", [["patient", "l1"]]); assert.equal(s.name, "Other card"); assert.equal(s.date, "2026-02-02"); assert.equal((await store.get("scanFiles", s._id)).data, file.split(",")[1]); assert.ok(await store.get("users", "l-a")); assert.equal(await store.get("users", "l-b"), null);
  const notMovable = "data:text/plain;base64," + Buffer.alloc(330_000, 1).toString("base64"); await put("patients", pat("t1", { docs: [{ id: "a", data: notMovable }] })); await put("patients", pat("t2", { docs: [{ id: "b", data: notMovable }] })); await put("notes", { id: "tn", patient: "t2" });
  await denied(mergeCharts(sub, { keep: "t1", other: "t2", confirmed: true }), 413); assert.equal((await get("notes", "tn")).patient, "t2", "nothing moved");
});

test("choices apply only to registration details", () => {
  const { patient } = mergePatients(pat("a", { email: "", allergies: "Latex" }), pat("b", { name: "Other", allergies: "Sulfa; Latex" }), { name: "other", allergies: "other" }); assert.equal(patient.name, "Other"); assert.equal(patient.email, "b@example.invalid"); assert.equal(patient.allergies, "Latex; Sulfa"); assert.equal(patient.id, "a");
});
