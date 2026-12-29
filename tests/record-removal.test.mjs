// Removing test patients and test sites: everything tied to them goes, everything else stays. Fictional data only.
Object.assign(process.env, { EDGE_STORE: "memory", EDGE_AUTH: "mock", OWNER_EMAIL: "rm-owner@example.invalid" });
import test from "node:test"; import assert from "node:assert/strict"; import { readFileSync, readdirSync } from "node:fs";
const { store } = await import("../lib/store.mjs"), { loadDb } = await import("../lib/api.mjs"), { removalApi, BY_CLINIC } = await import("../lib/record-removal.mjs");
const admin = { kind: "admin", uid: "o", email: "rm-owner@example.invalid" }, keep = (await loadDb(admin)).clinics[0], K = keep.id, T = "test-site";
const rec = (coll, x) => ({ coll: "records", id: coll + "__" + x.id, fields: { coll, rid: x.id, clinic: coll === "clinics" ? x.id : x.clinic, patient: coll === "patients" ? x.id : x.patient || "", data: JSON.stringify(x) } });
const has = async (coll, id) => !!await store.get(coll, id), get = (a, p) => removalApi(admin, "GET", a, new URLSearchParams(p)), post = (a, b, me = admin) => removalApi(me, "POST", a, null, b);
const patient = (id, clinic, name) => [rec("patients", { id, clinic, name }), rec("appointments", { id: "a-" + id, clinic, patient: id }), rec("notes", { id: "n-" + id, clinic, patient: id }), rec("dispenses", { id: "d-" + id, clinic, patient: id }), rec("stockMoves", { id: "m-" + id, clinic, lot: "l", kind: "Dispensed", delta: -30, dispense: "d-" + id }),
  { coll: "users", id: "u-" + id, fields: { kind: "patient", clinic, recordId: id } }, { coll: "scanIndex", id: "s-" + id, fields: { clinic, patient: id } }, { coll: "scanFiles", id: "s-" + id, fields: { data: "x" } }, { coll: "payRequests", id: "p-" + id, fields: { clinic, patient: id } }, { coll: "screeningLinks", id: "q-" + id, fields: { clinic, patient: id } }, { coll: "screeningLinkAttempts", id: "q-" + id + "-1", fields: { link: "q-" + id } },
  { coll: "csmdReview", id: "r-" + id, fields: { clinic, dispense: "d-" + id } }, { coll: "membershipEnrollments", id: "e-" + id, fields: { clinic, data: JSON.stringify({ patient: id }) } }, { coll: "privacyAudit", id: "v-" + id, fields: { clinic, patient: id } }];
const ids = id => [["records", "patients__" + id], ["records", "appointments__a-" + id], ["records", "notes__n-" + id], ["records", "dispenses__d-" + id], ["records", "stockMoves__m-" + id], ["users", "u-" + id], ["scanIndex", "s-" + id], ["scanFiles", "s-" + id], ["payRequests", "p-" + id], ["screeningLinks", "q-" + id], ["screeningLinkAttempts", "q-" + id + "-1"], ["csmdReview", "r-" + id], ["membershipEnrollments", "e-" + id]];
const all = async (list, yes) => { for (const [c, i] of list) assert.equal(await has(c, i), yes, c + "/" + i); };
await store.commit([rec("clinics", { ...keep, id: K, name: "Real Clinic" }), rec("clinics", { id: T, name: "Test Site", access: { status: "Active", history: [] } }), rec("stockMoves", { id: "recv", clinic: K, lot: "l", kind: "Received", delta: 300 }), ...patient("p1", K, "Test One"), ...patient("p2", K, "Real Person"), ...patient("p3", T, "Test Three"),
  rec("staff", { id: "st", clinic: T, name: "Test Staff", role: "Nurse", access: { status: "Active" } }), { coll: "users", id: "us", fields: { kind: "staff", clinic: T, recordId: "st" } }, { coll: "mfaFactors", id: "us", fields: { method: "app" } }, { coll: "users", id: "o", fields: { kind: "admin", email: admin.email, defaultClinic: T } },
  ...BY_CLINIC.map(c => ({ coll: c, id: "x-" + c, fields: { clinic: T } })), { coll: "mfaPolicy", id: T, fields: { mode: "off" } }, { coll: "csmdSubmissions", id: "sub", fields: { clinic: T, mode: "live", status: "Sent" } }, { coll: "paySettings", id: K, fields: { data: "{}" } }]);
test("only the organization administrator", async () => { for (const me of [{ kind: "staff", role: "Subadministrator", clinic: T }, { kind: "patient", clinic: T }]) { await assert.rejects(post("clinic", { clinic: T }, me), /organization administrator/); await assert.rejects(post("patient", { patientId: "p1" }, me), /organization administrator/); await assert.rejects(removalApi(me, "GET", "patients", new URLSearchParams({ clinic: T })), /organization administrator/); } });
test("a test patient with dispensing records goes completely; the other patient is untouched", async () => {
  const b = { patientId: "p1", confirmName: "Test One", reason: "Test patient" };
  await assert.rejects(post("patient", b), /dispensing records/); await assert.rejects(post("patient", { ...b, testPatient: true, confirmName: "Someone" }), /full name/); await assert.rejects(post("patient", { ...b, testPatient: true, reason: "" }), /reason/); await all(ids("p1"), true);
  await post("patient", { ...b, testPatient: true }); await all(ids("p1"), false); await all(ids("p2"), true); assert.ok(await has("privacyAudit", "v-p1"));
  const stock = (await store.query("records", [["coll", "stockMoves"], ["clinic", K]])).map(r => JSON.parse(r.data).delta).reduce((a, n) => a + n, 0); assert.equal(stock, 270, "only the deleted dispense goes back in stock");
});
test("a clinic needs to be suspended, named exactly and confirmed as test only", async () => {
  const b = { clinic: T, confirmName: "Test Site", reason: "Test site", testClinic: true }; await assert.rejects(post("clinic", b), /Suspend/);
  await store.commit([rec("clinics", { id: T, name: "Test Site", access: { status: "Suspended", history: [] } })]); assert.deepEqual((await get("clinic", { clinic: T })).holds, []); assert.equal((await get("clinic", { clinic: T })).reported, true);
  await store.commit([{ coll: "payKeys", id: T, fields: { clinic: T, key: "sealed" } }]); await assert.rejects(post("clinic", b), /Stripe/); await store.commit([{ coll: "payKeys", id: T, fields: { clinic: T, key: "" } }]);
  await store.commit([rec("staff", { id: "away", clinic: K, name: "Dana Both", linkedLogin: { clinic: T, recordId: "st" }, access: { status: "Active" } })]); await assert.rejects(post("clinic", b), /Dana Both/); await store.commit([{ coll: "records", id: "staff__away", delete: true }]);
  await assert.rejects(post("clinic", { ...b, confirmName: "Test" }), /name exactly/); await assert.rejects(post("clinic", { ...b, testClinic: false }), /only test information/); await all(ids("p3"), true);
});
test("deleting the site clears every store and leaves the other clinic alone", async () => {
  const seen = await get("clinic", { clinic: T }); assert.equal(seen.counts.patients, 1); assert.equal(seen.counts.dispenses, 1);
  await post("clinic", { clinic: T, confirmName: "test site", reason: "Test site", testClinic: true });
  await all([...ids("p3"), ["records", "clinics__" + T], ["records", "staff__st"], ["users", "us"], ["mfaFactors", "us"], ["mfaPolicy", T], ["payKeys", T], ...BY_CLINIC.map(c => [c, "x-" + c])], false); assert.equal((await store.query("records", [["clinic", T]])).length, 0);
  await all([...ids("p2"), ["records", "clinics__" + K], ["paySettings", K], ["privacyAudit", "v-p3"], ["csmdSubmissions", "sub"]], true); assert.equal((await store.get("users", "o")).defaultClinic, undefined);
  const { log } = await get("log"); assert.deepEqual(log.map(x => x.kind).sort(), ["Clinic site", "Test patient"]);
  await assert.rejects(post("clinic", { clinic: K, confirmName: "Real Clinic", reason: "Mistake", testClinic: true }), /Suspend/); assert.ok((await get("clinic", { clinic: K })).holds.some(h => /only clinic/.test(h)));
});
test("a new store must be added to the removal list or to the list kept on purpose", () => {
  const kept = "records users audit removalLog privacyAudit csmdSubmissions csmdAudit csmdQueryAudit smsSuppressions billing billingEvents billingScribe org setupLinks branchGroups branchRequests branchApprovals clinicAgreementSignatures clinicAgreementExecutions clinicAgreementApprovals agreementRequests securityEvents securityFlags securityDays securitySeen securitySettings securityReports mfaCodes mfaSessions mfaClaims enavviEvents sharedBranchSettings smsLog patients appointments staff clinics billingProfiles signRequests".split(" ");
  const src = readFileSync(new URL("../lib/record-removal.mjs", import.meta.url), "utf8"), found = new Set();
  for (const f of readdirSync(new URL("../lib/", import.meta.url)).filter(f => f.endsWith(".mjs"))) { const s = readFileSync(new URL("../lib/" + f, import.meta.url), "utf8"); for (const m of s.matchAll(/store\.(?:query|get|getVersioned)\(\s*"(\w+)"|\{\s*coll:\s*"(\w+)",\s*id/g)) found.add(m[1] || m[2]); }
  assert.deepEqual([...found].filter(c => !kept.includes(c) && !src.includes('"' + c + '"')), []);
});
