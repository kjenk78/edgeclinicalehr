process.env.EDGE_STORE = "memory";
import test from "node:test";
import assert from "node:assert/strict";
const { store } = await import("../lib/store.mjs");
const { clinicAccessApi, memberships } = await import("../lib/clinic-access.mjs");
const rec = (coll, item) => ({ coll: "records", id: coll + "__" + item.id, fields: { coll, rid: item.id, clinic: item.clinic || item.id, data: JSON.stringify(item) } });
const admin = { kind: "admin", uid: "owner", email: "owner@example.invalid" };
const saved = [];
const write = async ups => { for (const u of ups) { saved.push(u.item); await store.commit([rec(u.coll, u.item)]); } };

test("org admin links a staff login to another clinic, then revokes it", async () => {
  await store.commit([rec("clinics", { id: "cA", name: "A" }), rec("clinics", { id: "cB", name: "B" }),
    rec("staff", { id: "s1", clinic: "cA", name: "Pat", role: "Nurse", access: { status: "Active", grants: ["x"] } }),
    { coll: "users", id: "u1", fields: { email: "pat@example.invalid", kind: "staff", clinic: "cA", recordId: "s1" } }]);
  await assert.rejects(clinicAccessApi({ kind: "staff", role: "Subadministrator" }, "POST", { action: "grant", staffId: "s1", clinic: "cB", role: "Nurse" }, write), { status: 403 });
  await assert.rejects(clinicAccessApi(admin, "POST", { action: "grant", staffId: "s1", clinic: "cB", role: "Administrator" }, write), { status: 400 });
  await assert.rejects(clinicAccessApi(admin, "POST", { action: "grant", staffId: "s1", clinic: "cA", role: "Nurse" }, write), { status: 400 });
  const r = await clinicAccessApi(admin, "POST", { action: "grant", staffId: "s1", clinic: "cB", role: "Front desk" }, write);
  assert.equal(r.record.clinic, "cB"); assert.equal(r.record.role, "Front desk"); assert.deepEqual(r.record.access.grants, []);
  assert.deepEqual(r.record.linkedLogin, { clinic: "cA", recordId: "s1" });
  assert.deepEqual(await memberships("pat@example.invalid"), [{ clinic: "cB", recordId: r.record.id }]);
  await assert.rejects(clinicAccessApi(admin, "POST", { action: "grant", staffId: "s1", clinic: "cB", role: "Nurse" }, write), { status: 409 });
  const v = await clinicAccessApi(admin, "POST", { action: "revoke", recordId: r.record.id }, write);
  assert.equal(v.record.access.status, "Suspended");
  assert.deepEqual(await memberships("pat@example.invalid"), []);
});

test("a login without an account invitation can't be linked", async () => {
  await store.commit([rec("staff", { id: "s2", clinic: "cA", name: "No Login", role: "Nurse", access: { status: "Active" } })]);
  await assert.rejects(clinicAccessApi(admin, "POST", { action: "grant", staffId: "s2", clinic: "cB", role: "Nurse" }, write), { status: 400 });
});
