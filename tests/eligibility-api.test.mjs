import { test } from "node:test";
import assert from "node:assert/strict";

process.env.EDGE_STORE = "memory";
process.env.EDGE_AUTH = "mock";
const { store } = await import("../lib/store.mjs");
const { eligibilityApi } = await import("../lib/eligibility-api.mjs");

// Fictional data only.
const row = (coll, item) => ({ coll: "records", id: coll + "__" + item.id, fields: {
  coll, clinic: item.clinic || item.id, patient: coll === "patients" ? item.id : item.patient || "", data: JSON.stringify(item)
} });
const covered = { payer: "Fictional Health Plan", payerId: "99999", member: "FHP000111", relationship: "Self" };
await store.commit([
  row("clinics", { id: "c1", name: "Fictional Clinic" }),
  row("clinics", { id: "c2", name: "Other Clinic" }),
  row("clinics", { id: "c3", name: "Suspended Clinic", access: { status: "Suspended" } }),
  row("patients", { id: "p1", clinic: "c1", name: "Test Patient", dob: "1980-01-01", ins: "Fictional Health Plan", registration: { primary: covered, secondary: {} } }),
  row("patients", { id: "p2", clinic: "c1", name: "Cash Patient", dob: "1980-01-01", ins: "Self pay" }),
  row("patients", { id: "p3", clinic: "c2", name: "Elsewhere Patient", dob: "1980-01-01", registration: { primary: covered } }),
  row("patients", { id: "p4", clinic: "c3", name: "Suspended Patient", dob: "1980-01-01", registration: { primary: covered } }),
  row("patients", { id: "p5", clinic: "c1", name: "Gaps", ins: "Fictional Health Plan", registration: { primary: { payer: "Fictional Health Plan" } } })
]);
const admin = { uid: "a", kind: "admin", role: "Administrator" };
const front = { uid: "f", kind: "staff", role: "Front desk", clinic: "c1", recordId: "s1" };
const check = (patient, me = admin, extra = {}) => eligibilityApi(me, "POST", { patient, ...extra });

test("missing clinic NPI is reported; nothing is sent", async () => {
  const r = await check("p1");
  assert.equal(r.connected, false); assert.equal(r.ready, false);
  assert.deepEqual(r.missing, ["Clinic or provider NPI"]);
  assert.equal(JSON.stringify(r).includes("ISA"), false, "no X12 returned");
});

test("complete coverage is ready once the clinic NPI is on file", async () => {
  await store.commit([{ coll: "clinicIdentifiers", id: "c1", fields: { clinic: "c1", npi: "0123456789" } }]);
  const r = await check("p1", front, { kind: "primary", serviceDate: "2026-12-21" });
  assert.equal(r.ready, true); assert.equal(r.connected, false); assert.deepEqual(r.missing, []);
});

test("missing coverage fields are listed for staff", async () => {
  const r = await check("p5");
  for (const m of ["Payer ID", "Member ID", "Patient date of birth"]) assert.ok(r.missing.includes(m), m);
});

test("self-pay patients have nothing to check", async () => {
  const r = await check("p2");
  assert.equal(r.selfPay, true);
});

test("clinic scope, suspended clinics, patients and bad input are refused", async () => {
  await assert.rejects(check("p3", front), /not found/);
  await assert.rejects(check("p4"), /not found/);
  await assert.rejects(check("p1", { uid: "p", kind: "patient", role: "Patient", clinic: "c1" }), /limited to clinic staff/);
  await assert.rejects(eligibilityApi(admin, "GET", null), /Method/);
  await assert.rejects(check("p1", admin, { kind: "tertiary" }), /primary or secondary/);
  await assert.rejects(check("p1", admin, { extra: 1 }), /only/);
});
