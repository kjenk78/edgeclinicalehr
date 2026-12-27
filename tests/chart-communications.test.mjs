// Communication notes and chart flags; fictional people. Run: node --test tests/chart-communications.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
Object.assign(process.env, { EDGE_STORE: "memory", EDGE_AUTH: "mock" });
const { store } = await import("../lib/store.mjs"), { saveRecords, loadDb } = await import("../lib/api.mjs");
const rec = (coll, x) => ({ coll: "records", id: coll + "__" + x.id, fields: { coll, rid: x.id, clinic: x.clinic || x.id, patient: coll === "patients" ? x.id : "", data: JSON.stringify(x) } });
const roles = ["Front desk", "Billing", "Nurse", "Clinician", "General supervisor", "Subadministrator", "Supervisor"];
await store.commit([rec("clinics", { id: "c1", name: "North" }), rec("clinics", { id: "c2", name: "South" }), rec("patients", { id: "p1", clinic: "c1", name: "Zed Private", portalAccess: { status: "Enabled" } }), rec("patients", { id: "p2", clinic: "c2", name: "Far" }), ...roles.map((role, i) => rec("staff", { id: "s" + i, clinic: "c1", role, name: role + " Person", access: { status: "Active", grants: [], history: [] } }))]);
const me = i => ({ kind: "staff", uid: "u" + i, recordId: "s" + i, clinic: "c1", role: roles[i], name: roles[i] + " Person" }), admin = { kind: "admin", uid: "o" };
const put = (who, coll, item) => saveRecords(who, { upserts: [{ coll, item }] }), got = async (coll, id) => JSON.parse((await store.get("records", coll + "__" + id)).data);
const comm = (id, o = {}) => ({ id, clinic: "c1", patient: "p1", date: "2026-12-27", time: "09:05", contact: "Phone call", direction: "Incoming", details: "Asked about refill", by: "Forged Name", at: "2001-01-01", ...o }), flag = (id, o = {}) => ({ id, clinic: "c1", patient: "p1", text: "Hard of hearing", ...o });

test("every staff role can write a communication note and a flag, stamped with their real name", async () => {
  for (let i = 0; i < roles.length; i++) { await put(me(i), "commNotes", comm("cn" + i)); await put(me(i), "chartFlags", flag("cf" + i)); const n = await got("commNotes", "cn" + i); assert.equal(n.by, roles[i] + " Person"); assert.notEqual(n.at, "2001-01-01"); const db = await loadDb(me(i)); assert.equal(db.commNotes.length, i + 1); assert.equal(db.chartFlags.length, i + 1); }
  await put(admin, "commNotes", comm("cna")); assert.equal((await got("commNotes", "cna")).by, "Organization administrator");
});
test("a saved note can be added to but not rewritten or deleted, even by the administrator", async () => {
  for (const who of [me(0), admin]) {
    const n = await got("commNotes", "cn0"), before = n.addenda.length; await put(who, "commNotes", { ...n, details: "changed", by: "x", addenda: [...n.addenda, { id: "a" + before, text: "Called back", by: "Forged" }] });
    const after = await got("commNotes", "cn0"); assert.equal(after.details, "Asked about refill"); assert.equal(after.addenda.length, before + 1); assert.notEqual(after.addenda.at(-1).by, "Forged");
    await put(who, "commNotes", { ...after, addenda: [] }); assert.equal((await got("commNotes", "cn0")).addenda.length, before + 1);
    for (const [coll, id] of [["commNotes", "cn0"], ["chartFlags", "cf0"]]) await assert.rejects(saveRecords(who, { deletes: [{ coll, id }] }), e => e.status === 403);
  }
});
test("only administrators, subadministrators and staff given the permission clear a flag; who did it stays, and it can't be reopened or reworded", async () => {
  const clear = async (who, id) => { await put(who, "chartFlags", { ...(await got("chartFlags", id)), cleared: { by: "Forged" }, canClearFlags: true }); return (await got("chartFlags", id)).cleared?.by; };
  for (const i of [0, 1, 2, 3, 4, 6]) assert.equal(await clear({ ...me(i), canClearFlags: true }, "cf2"), undefined, roles[i]);
  assert.equal(await clear(me(5), "cf2"), "Subadministrator Person"); assert.equal(await clear(admin, "cf3"), "Organization administrator");
  const grant = grants => store.commit([rec("staff", { id: "s1", clinic: "c1", role: roles[1], name: roles[1] + " Person", access: { status: "Active", grants, history: [] } })]);
  await grant(["clearflags"]);
  await put(me(1), "chartFlags", { ...(await got("chartFlags", "cf0")), text: "reworded", cleared: { by: "Forged" } }); let f = await got("chartFlags", "cf0"); assert.equal(f.text, "Hard of hearing"); assert.equal(f.cleared.by, "Billing Person"); await grant([]);
  await put(me(2), "chartFlags", { ...f, cleared: undefined }); assert.ok((await got("chartFlags", "cf0")).cleared);
});
test("notes by non-providers wait for a provider's review", async () => {
  assert.deepEqual(await Promise.all(roles.map(async (r, i) => (await got("commNotes", "cn" + i)).needsReview)), [true, true, true, false, true, true, false]); assert.equal((await got("commNotes", "cna")).needsReview, false);
  let n = await got("commNotes", "cn1"); await put(me(2), "commNotes", { ...n, reviewed: { by: "Forged" } }); assert.equal((await got("commNotes", "cn1")).reviewed, undefined, "a nurse can't review");
  await put(me(3), "commNotes", { ...n, reviewed: { by: "Forged" } }); n = await got("commNotes", "cn1"); assert.equal(n.reviewed.by, "Clinician Person");
  await put(me(0), "commNotes", { ...n, addenda: [...n.addenda, { id: "late", text: "Called again" }] }); assert.equal((await got("commNotes", "cn1")).reviewed, null, "new information asks for another look");
});
test("other clinics, patients and bad entries are refused", async () => {
  await assert.rejects(put(me(0), "commNotes", comm("x1", { patient: "p2" })), e => e.status === 404); await assert.rejects(put(me(0), "commNotes", comm("x2", { clinic: "c2", patient: "p2" })), e => e.status === 403);
  await assert.rejects(put(me(0), "commNotes", comm("x3", { details: " " })), e => e.status === 400); await assert.rejects(put(me(0), "commNotes", comm("x4", { contact: "Bogus" })), e => e.status === 400); await assert.rejects(put(me(0), "chartFlags", flag("x5", { text: "" })), e => e.status === 400);
  const patient = { kind: "patient", uid: "pt", recordId: "p1", clinic: "c1" }, db = await loadDb(patient); assert.equal(JSON.stringify(db).includes("Hard of hearing"), false); assert.equal(JSON.stringify(db).includes("Asked about refill"), false); await assert.rejects(put(patient, "chartFlags", flag("x6")), e => e.status === 403);
});
test("only licensed providers can save a brief clinical note", async () => {
  const n = { id: "bn1", clinic: "c1", patient: "p1", brief: true, status: "Draft", s: "x", dx: [] }; for (const i of [0, 1, 2, 4, 5]) await assert.rejects(put(me(i), "notes", n), e => e.status === 403, roles[i]); await put(me(3), "notes", n); assert.equal((await got("notes", "bn1")).brief, true);
});

test("a flag cleared, or a note added to, before its first save keeps both steps", async () => {
  const { stampChartRecord } = await import("../lib/chart-communications.mjs"), me = { kind: "staff", role: "Clinician", name: "Fictional Provider", recordId: "doc1", canClearFlags: true }, at = "2026-12-27T15:00:00.000Z";
  const f = stampChartRecord("chartFlags", { id: "cf-1", clinic: "c1", patient: "p1", text: "Call first", cleared: { by: "Someone else", reason: "" } }, null, me, at);
  assert.equal(f.cleared.by, "Fictional Provider"); assert.equal(f.cleared.at, at);
  const n = stampChartRecord("commNotes", { id: "n1", clinic: "c1", patient: "p1", date: "2026-12-27", contact: "Phone call", details: "Talked.", addenda: [{ id: "a1", text: "Also this.", by: "Someone else" }] }, null, me, at);
  assert.deepEqual(n.addenda.map(a => [a.text, a.by]), [["Also this.", "Fictional Provider"]]); assert.equal(n.needsReview, false);
});
