import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.EDGE_STORE = "memory";
process.env.EDGE_AUTH = "mock";
const { store } = await import("../lib/store.mjs");
const { loadDb, saveRecords } = await import("../lib/api.mjs");
const { clinicIdentifiersApi } = await import("../lib/clinic-identifiers.mjs");

const row = (coll, item) => ({ coll: "records", id: coll + "__" + item.id, fields: {
  coll, clinic: item.clinic || item.id, patient: coll === "patients" ? item.id : item.patient || "", data: JSON.stringify(item)
} });
await store.commit([
  row("clinics", { id: "c1", name: "Site one" }),
  row("clinics", { id: "c2", name: "Site two" }),
  row("clinics", { id: "c3", name: "Suspended site", access: { status: "Suspended" } }),
  row("patients", { id: "p1", clinic: "c1", name: "Fictional patient" }),
  row("staff", { id: "s1", clinic: "c1", role: "Clinician", name: "Fictional provider" })
]);
const admin = { uid: "admin-uid", kind: "admin", role: "Administrator" };
const clinician = { uid: "clinician", kind: "staff", role: "Clinician", clinic: "c1", recordId: "s1" };
const patient = { uid: "patient", kind: "patient", role: "Patient", clinic: "c1", recordId: "p1" };
const read = (id, me = admin) => clinicIdentifiersApi(me, "GET", new URLSearchParams({ clinic: id }));
const write = (id, npi, licenseNumber, me = admin) => clinicIdentifiersApi(me, "POST", null, { clinic: id, npi, licenseNumber });

test("optional identifiers, leading zero, separate locations and independent clearing", async () => {
  assert.deepEqual(await read("c1"), { npi: "", licenseNumber: "", tin: "" });
  assert.deepEqual(await write("c1", "0123456789", ""), { saved: true });
  assert.deepEqual(await write("c2", "", " TN-FICTIONAL-22 "), { saved: true });
  assert.deepEqual(await read("c1"), { npi: "0123456789", licenseNumber: "", tin: "" });
  assert.deepEqual(await read("c2"), { npi: "", licenseNumber: "TN-FICTIONAL-22", tin: "" });
  await write("c1", "0123456789", "SITE-FICTIONAL-PRIVATE");
  const stored = await store.get("clinicIdentifiers", "c1");
  assert.equal(stored.updatedBy, admin.uid);
  assert.ok(stored.updatedAt);
  await write("c2", "", "");
  assert.deepEqual(await read("c2"), { npi: "", licenseNumber: "", tin: "" });
});
test("only organization administrator can read or update, not even elevated staff", async () => {
  for (const me of [null, patient, clinician, { ...clinician, role: "Subadministrator", grants: ["credentialing", "reports"] }, { ...clinician, role: "Administrator" }, { ...admin, uid: "" }]) {
    await assert.rejects(read("c1", me), { status: 403 });
    await assert.rejects(write("c1", "", "", me), { status: 403 });
  }
  await assert.rejects(read("c3"), { status: 403 });
  await assert.rejects(write("c3", "", ""), { status: 403 });
  await assert.rejects(read("missing"), { status: 404 });
  await assert.rejects(write("missing", "", ""), { status: 404 });
});
test("rejects unsafe and invalid arguments without corrupting existing identifiers", async () => {
  for (const npi of ["123", "12345678901", "abcdefghij", 1234567890, null]) {
    await assert.rejects(write("c1", npi, ""), { status: 400 });
  }
  await assert.rejects(write("c1", "", "a\nb"), { status: 400 });
  await assert.rejects(write("c1", "", "x".repeat(121)), { status: 400 });
  await assert.rejects(clinicIdentifiersApi(admin, "POST", null, { clinic: "c1", npi: "" }), { status: 400 });
  await assert.rejects(clinicIdentifiersApi(admin, "POST", null, { clinic: "c1", npi: "", licenseNumber: "", actor: "spoof" }), { status: 400 });
  await assert.rejects(read("../c1"), { status: 400 });
  await assert.rejects(clinicIdentifiersApi(admin, "DELETE", new URLSearchParams({ clinic: "c1" })), { status: 405 });
  assert.deepEqual(await read("c1"), { npi: "0123456789", licenseNumber: "SITE-FICTIONAL-PRIVATE", tin: "" });
});
test("standard session data and record exports exclude identifiers irrespective of role", async () => {
  for (const me of [admin, clinician, patient]) {
    const json = JSON.stringify(await loadDb(me));
    assert.ok(!json.includes("0123456789"));
    assert.ok(!json.includes("SITE-FICTIONAL-PRIVATE"));
    assert.ok(!json.includes("clinicIdentifiers"));
  }
  const records = JSON.stringify(await store.query("records"));
  assert.ok(!records.includes("SITE-FICTIONAL-PRIVATE"));
  await assert.rejects(saveRecords(admin, { upserts: [{ coll: "clinicIdentifiers", item: { id: "c1", clinic: "c1", npi: "0000000000" } }] }), { status: 400 });
  assert.equal((await read("c1")).npi, "0123456789");
});
test("private modal is excluded from printing and uses dedicated authenticated route", () => {
  const html = readFileSync(new URL("../dist/workspace.html", import.meta.url), "utf8");
  const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
  assert.match(html, /#modal-root:has\(form\[data-form="clinicidentifiers"\]\)[^{]*\{display:none!important\}/);
  assert.match(html, /EdgeAuth\.api\("\/api\/clinic-identifiers\?clinic=/);
  assert.match(html, /EdgeAuth\.api\("\/api\/clinic-identifiers",\{method:"POST"/);
  assert.ok(server.indexOf("const me = await session(req);") < server.indexOf('if (path === "/api/clinic-identifiers")'));
  assert.match(server, /if \(path === "\/api\/clinic-identifiers"\) return clinicIdentifiersApi\(me,/);
  assert.match(server, /"Cache-Control": "no-store"/);
});
