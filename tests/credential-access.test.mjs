// License, DEA and registration numbers reach only the people allowed to manage them, whatever a browser sends. Fictional data.
Object.assign(process.env, { EDGE_STORE: "memory", EDGE_AUTH: "mock", OWNER_EMAIL: "cred-owner@example.invalid" });
import test from "node:test"; import assert from "node:assert/strict";
const { store } = await import("../lib/store.mjs"), { loadDb, saveRecords } = await import("../lib/api.mjs");
const admin = { kind: "admin", uid: "o", email: "cred-owner@example.invalid" }, clinic = (await loadDb(admin)).clinics[0], c = clinic.id;
const rec = (coll, x) => ({ coll: "records", id: coll + "__" + x.id, fields: { coll, rid: x.id, clinic: coll === "clinics" ? x.id : x.clinic, patient: "", data: JSON.stringify(x) } });
const get = async (coll, id) => JSON.parse((await store.get("records", coll + "__" + id)).data), copy = x => JSON.parse(JSON.stringify(x));
const cred = { id: "cr", clinic: c, rosterKey: "riley", provider: "Riley", active: true, npi: "1234567893", controlled: "Yes", licenses: [{ id: "l", number: "FAKE-LIC", state: "TN", expiration: "2099-01-01" }], dea: [{ id: "d", number: "FAKE-DEA", state: "TN", expiration: "2099-01-01" }], stateCs: { number: "FAKE-CS", state: "TN" }, history: [] };
const who = (id, role) => ({ kind: "staff", uid: id, recordId: id, clinic: c, role, email: id + "@example.invalid", name: id });
const staff = (id, role) => rec("staff", { id, clinic: c, name: id, role, email: id + "@example.invalid", creds: { npi: "", license: { number: "STAFF-" + id, state: "TN" } }, access: { status: "Active", grants: [], history: [] } });
await store.commit([rec("providerCredentials", cred), staff("nurse", "Nurse"), staff("desk", "Front desk"), staff("riley", "Clinician"), staff("sub", "Subadministrator"), staff("boss", "Supervisor")]);
const put = (me, coll, item) => saveRecords(me, { upserts: [{ coll, item }], deletes: [] });
const SECRET = /FAKE-LIC|FAKE-DEA|FAKE-CS/;
test("other roles get the NPI and co-sign setup only, and see only their own license", async () => {
  for (const [id, role] of [["nurse", "Nurse"], ["desk", "Front desk"], ["riley", "Clinician"], ["sub", "Subadministrator"], ["boss", "Supervisor"]]) {
    const db = await loadDb(who(id, role)), text = JSON.stringify(db); assert.doesNotMatch(text, SECRET, role);
    assert.equal(db.providerCredentials[0].npi, cred.npi); assert.deepEqual([...text.matchAll(/STAFF-\w+/g)].map(m => m[0]), ["STAFF-" + id]);
  }
  assert.match(JSON.stringify(await loadDb(admin)), SECRET);
});
test("a save from another role cannot change, blank or delete the record", async () => {
  for (const me of [who("nurse", "Nurse"), who("riley", "Clinician"), who("sub", "Subadministrator")]) {
    await put(me, "providerCredentials", { ...copy(cred), npi: "1000000004", licenses: [] }); assert.deepEqual(await get("providerCredentials", "cr"), cred);
    await assert.rejects(saveRecords(me, { upserts: [], deletes: [{ coll: "providerCredentials", id: "cr" }] }), /can't be deleted/);
  }
  await put(who("nurse", "Nurse"), "providerCredentials", { id: "new", clinic: c, rosterKey: "x", provider: "X", dea: [{ number: "PLANTED" }] }); assert.deepEqual((await get("providerCredentials", "new")).dea, []);
});
test("a subadministrator can still set the supervising physician, and nothing else moves", async () => {
  const mine = (await loadDb(who("sub", "Subadministrator"))).providerCredentials.find(x => x.id === "cr");
  await put(who("sub", "Subadministrator"), "providerCredentials", { ...mine, supervisionAssignment: { type: "NP", supervisorId: "boss", requireCosign: true } });
  const now = await get("providerCredentials", "cr"); assert.equal(now.supervisionAssignment.supervisorId, "boss"); assert.equal(now.dea[0].number, "FAKE-DEA"); assert.equal(now.history.length, 1); assert.equal("limited" in now, false);
});
test("a subadministrator cannot turn on their own access; the administrator can", async () => {
  const sub = who("sub", "Subadministrator"), own = await get("clinics", c); await put(sub, "clinics", { ...own, credentialAccess: { subadmins: true, history: [] } });
  assert.notEqual((await get("clinics", c)).credentialAccess?.subadmins, true);
  const shortened = (await loadDb(sub)).providerCredentials.find(x => x.id === "cr");
  await put(admin, "clinics", { ...own, credentialAccess: { subadmins: true, history: [] } }); assert.match(JSON.stringify(await loadDb(sub)), SECRET);
  // A page opened before access was turned on still holds the shortened copy.
  await put(sub, "providerCredentials", { ...shortened, npi: "" }); assert.equal((await get("providerCredentials", "cr")).dea[0].number, "FAKE-DEA");
  await put(sub, "providerCredentials", { ...await get("providerCredentials", "cr"), npi: "1000000004" }); assert.equal((await get("providerCredentials", "cr")).npi, "1000000004");
});
test("only the administrator deletes entries; a subadministrator's save puts them back", async () => {
  const sub = who("sub", "Subadministrator"), full = await get("providerCredentials", "cr"); assert.equal(full.dea.length, 1);
  await put(sub, "providerCredentials", { ...full, dea: [], licenses: [{ id: "l2", number: "ADDED", state: "TN" }], stateCs: null, history: [], removedEntries: ["l"] });
  let now = await get("providerCredentials", "cr"); assert.equal(now.dea[0].number, "FAKE-DEA"); assert.deepEqual(now.licenses.map(x => x.id).sort(), ["l", "l2"]); assert.equal(now.stateCs.number, "FAKE-CS"); assert.equal(now.history.length, full.history.length); assert.equal("removedEntries" in now, false);
  await assert.rejects(saveRecords(sub, { upserts: [], deletes: [{ coll: "providerCredentials", id: "cr" }] }), /can't be deleted/);
  await put(admin, "providerCredentials", { ...now, dea: [], removedEntries: ["d"] }); await put(sub, "providerCredentials", { ...now, npi: "1234567893" });
  now = await get("providerCredentials", "cr"); assert.deepEqual(now.dea, []); assert.equal(now.npi, "1234567893");
});
test("someone else's saved staff license survives a save that never saw it", async () => {
  const seen = (await loadDb(who("nurse", "Nurse"))).staff.find(x => x.id === "desk"); assert.equal(seen.creds, undefined);
  await put(who("nurse", "Nurse"), "staff", seen); assert.equal((await get("staff", "desk")).creds.license.number, "STAFF-desk");
});
