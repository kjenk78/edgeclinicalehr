// Providers see only their own credentials and ask for changes; reviewers approve. Fictional data.
Object.assign(process.env, { EDGE_STORE: "memory", EDGE_AUTH: "mock", OWNER_EMAIL: "cr-owner@example.invalid" });
import test from "node:test"; import assert from "node:assert/strict";
const { store } = await import("../lib/store.mjs"), { loadDb, saveRecords } = await import("../lib/api.mjs"), { credentialRequestsApi } = await import("../lib/credential-requests.mjs"), { mockMail } = await import("../lib/mailer.mjs");
const admin = { kind: "admin", uid: "o", email: "cr-owner@example.invalid" }, c = (await loadDb(admin)).clinics[0].id;
const rec = (coll, x) => ({ coll: "records", id: coll + "__" + x.id, fields: { coll, rid: x.id, clinic: coll === "clinics" ? x.id : x.clinic, patient: "", data: JSON.stringify(x) } }), get = async (coll, id) => JSON.parse((await store.get("records", coll + "__" + id)).data);
const staff = (id, role, more = {}) => rec("staff", { id, clinic: c, name: "Name " + id, role, email: id + "@example.invalid", access: { status: "Active", grants: [], history: [] }, ...more }), who = (id, role) => ({ kind: "staff", uid: "u-" + id, recordId: id, clinic: c, role, email: id + "@example.invalid", name: "Name " + id });
const cred = (id, n) => rec("providerCredentials", { id: "c-" + id, clinic: c, rosterKey: "name " + id, provider: "Name " + id, active: true, npi: "", licenses: [{ id: "l", type: "APRN", number: "SECRET-" + n, state: "TN", expiration: "2027-01-31" }], dea: [], history: [], supervisionAssignment: { supervisorId: "sup" } });
await store.commit([staff("ann", "Clinician"), staff("ben", "Clinician"), staff("sub1", "Subadministrator"), staff("sub2", "Subadministrator", { isProvider: true }), staff("off", "Subadministrator", { access: { status: "Suspended" } }), staff("sup", "Supervisor"), staff("hr", "Front desk"), staff("nurse", "Nurse"), cred("ann", "ANN"), cred("ben", "BEN")]);
const [ann, ben, sub1, sub2, hr, nurse] = [who("ann", "Clinician"), who("ben", "Clinician"), who("sub1", "Subadministrator"), who("sub2", "Subadministrator"), who("hr", "Front desk"), who("nurse", "Nurse")];
const G = (me, a) => credentialRequestsApi(me, "GET", a, new URLSearchParams({ clinic: c })), P = (me, a, b) => credentialRequestsApi(me, "POST", a, null, b), put = (me, coll, item) => saveRecords(me, { upserts: [{ coll, item }], deletes: [] });
const renew = { kind: "licenses", entry: "l", number: "", type: "APRN", state: "TN", expiration: "2029-01-31", note: "Renewed" };
test("a provider sees only their own, view only", async () => {
  const m = JSON.stringify(await G(ann, "mine")); assert.match(m, /SECRET-ANN/); assert.doesNotMatch(m, /SECRET-BEN/); assert.match(m, /Name sup/);
  assert.doesNotMatch(JSON.stringify(await loadDb(ann)), /SECRET/, "nothing extra in the ordinary download"); for (const x of [nurse, hr, sub1, admin]) await assert.rejects(G(x, "mine"), /for providers/);
  await put(ann, "providerCredentials", { ...await get("providerCredentials", "c-ann"), npi: "1234567893" }); assert.equal((await get("providerCredentials", "c-ann")).npi, "");
});
test("taking another provider's name does not open their record", async () => {
  await put(ann, "staff", { ...await get("staff", "ann"), name: "Name ben" }); assert.equal((await get("staff", "ann")).name, "Name ann");
  await store.commit([staff("twin", "Clinician", { name: "Name Ben" })]); await assert.rejects(G(who("twin", "Clinician"), "mine"), /Two people/); await assert.rejects(G(ben, "mine"), /Two people/); await store.commit([{ coll: "records", id: "staff__twin", delete: true }]);
});
test("a request changes nothing, prompts every active subadministrator, and holds no number in the email", async () => {
  for (const [b, e] of [[{ ...renew, expiration: "2027-01-31" }, /Nothing is different/], [{ kind: "dea", number: "AB1234560", state: "TN", expiration: "2029-01-01" }, /DEA number/], [{ kind: "npi", number: "123" }, /NPI/], [{ ...renew, entry: "nope" }, /Reload/], [{ kind: "history" }, /Choose what/]]) await assert.rejects(P(ann, "request", b), e);
  mockMail.length = 0; const m = await P(ann, "request", renew); assert.equal(m.requests[0].status, "pending"); assert.equal((await get("providerCredentials", "c-ann")).licenses[0].expiration, "2027-01-31"); await assert.rejects(P(ann, "request", renew), /already asked/);
  assert.deepEqual(mockMail.map(x => x.to).sort(), ["sub1@example.invalid", "sub2@example.invalid"]); assert.doesNotMatch(JSON.stringify(mockMail), /SECRET|2029/);
  for (const x of [sub1, sub2, admin]) assert.equal((await G(x, "waiting")).requests.length, 1); for (const x of [ann, ben, nurse, hr]) await assert.rejects(G(x, "waiting"), /subadministrator/); await assert.rejects(G({ ...sub1, clinic: "elsewhere" }, "waiting"), /Not allowed/);
  assert.equal((await G(sub1, "waiting")).requests[0].was.number, "\u2022\u2022\u2022\u2022-ANN");
});
test("one approval updates the record once; the requester cannot approve", async () => {
  const id = (await G(sub1, "waiting")).requests[0].id; await assert.rejects(P(ann, "decide", { id, approve: true }), /subadministrator/); await assert.rejects(P(sub1, "decide", { id, approve: false }), /why/);
  const r = await P(sub1, "decide", { id, approve: true }), now = await get("providerCredentials", "c-ann"); assert.equal(now.licenses.length, 1); assert.equal(now.licenses[0].expiration, "2029-01-31"); assert.equal(now.licenses[0].number, "SECRET-ANN"); assert.equal(now.licenses[0].review, "Not verified"); assert.match(now.history.at(-1).reason, /Requested by Name ann/);
  assert.equal(r.record.limited, true, "no credential access, no numbers back"); await assert.rejects(P(sub2, "decide", { id, approve: true }), /already/); assert.equal((await G(ann, "mine")).requests[0].status, "approved");
  await P(sub2, "request", { kind: "npi", number: "1234567893" }); const own = (await G(admin, "waiting")).requests[0].id; assert.equal((await G(sub2, "waiting")).requests.length, 0); await assert.rejects(P(sub2, "decide", { id: own, approve: true }), /Someone else/); await P(sub1, "decide", { id: own, approve: true });
  assert.equal(JSON.parse((await store.query("records", [["coll", "providerCredentials"]])).map(x => x.data).find(x => /name sub2/.test(x))).npi, "1234567893");
  const w = (await P(ben, "request", { ...renew, number: "SECRET-NEW" })).requests[0].id; await assert.rejects(P(ann, "withdraw", { id: w }), /no longer/); assert.equal((await P(ben, "withdraw", { id: w })).requests[0].status, "withdrawn"); assert.doesNotMatch(JSON.stringify(await store.query("credentialRequests")), /SECRET-NEW/);
});
test("HR access: only the administrator gives it; it opens credentials, not supervision or deletion", async () => {
  const h = await get("staff", "hr"), on = { ...h, access: { ...h.access, grants: ["credentials"] } }; await assert.rejects(put(sub1, "staff", on), /organization administrator/); await assert.rejects(put(hr, "staff", on), /organization administrator/); await assert.rejects(put(sub1, "staff", { ...on, id: "new", name: "New", email: "n@example.invalid" }), /organization administrator/);
  assert.doesNotMatch(JSON.stringify(await loadDb(hr)), /SECRET/); await put(admin, "staff", on); assert.match(JSON.stringify(await loadDb(hr)), /SECRET-BEN/); await assert.rejects(put(sub1, "staff", h), /organization administrator/);
  const b = await get("providerCredentials", "c-ben"); await put(hr, "providerCredentials", { ...b, npi: "1234567893", licenses: [], supervisionAssignment: { supervisorId: "x" } }); const now = await get("providerCredentials", "c-ben"); assert.equal(now.npi, "1234567893"); assert.equal(now.licenses.length, 1); assert.equal(now.supervisionAssignment.supervisorId, "sup"); assert.deepEqual((await G(hr, "waiting")).requests, []);
});
