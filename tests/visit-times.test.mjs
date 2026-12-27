// Check-in, room and check-out times come from the server and can't be changed by a browser. Made-up visits only.
process.env.EDGE_STORE = "memory"; process.env.EDGE_AUTH = "mock";
import test from "node:test"; import assert from "node:assert/strict";
const { stampVisitTimes } = await import("../lib/visit-times.mjs"), { store } = await import("../lib/store.mjs"), { loadDb, saveRecords } = await import("../lib/api.mjs");
test("each step keeps its first time, and moving a visit back clears later ones", () => {
  let v = { status: "Scheduled" }; const to = (status, at, x = {}) => { const n = { ...v, ...x, status }; stampVisitTimes(n, v, at); v = n; return n.visitTimes; };
  assert.deepEqual(to("Checked in", "1"), { checkedIn: "1" }); assert.deepEqual(to("In room", "2"), { checkedIn: "1", roomed: "2" }); assert.deepEqual(to("In room", "3", { visitTimes: { checkedIn: "9" } }), { checkedIn: "1", roomed: "2" }, "a browser's times are ignored");
  assert.deepEqual(to("Completed", "4"), { checkedIn: "1", roomed: "2", checkedOut: "4" }); assert.deepEqual(to("In room", "5"), { checkedIn: "1", roomed: "2" }); assert.deepEqual(to("Checked in", "6"), { checkedIn: "1" }); assert.equal(to("Scheduled", "7"), undefined); assert.deepEqual(to("In room", "8"), { roomed: "8" });
});
test("saving a visit stamps it for administrators and staff, and returns the time", async () => {
  const admin = { kind: "admin", uid: "o", role: "Administrator" }, clinic = (await loadDb(admin)).clinics[0].id, desk = { kind: "staff", uid: "u", role: "Front desk", clinic, recordId: "d" }; await store.commit([{ coll: "records", id: "staff__d", fields: { coll: "staff", rid: "d", clinic, patient: "", data: JSON.stringify({ id: "d", clinic, role: "Front desk", access: { status: "Active", grants: [] } }) } }]);
  const a = { id: "a1", clinic, patient: "p", date: "2026-12-27", time: "09:00", status: "Scheduled" }, save = async (who, x) => (await saveRecords(who, { upserts: [{ coll: "appointments", item: { ...a, ...x } }] })).visitRecords, now = async () => JSON.parse((await store.get("records", "appointments__a1")).data).visitTimes;
  assert.deepEqual(await save(desk, {}), []); const r = await save(desk, { status: "Checked in" }); assert.ok(r[0].item.visitTimes.checkedIn); const t = (await now()).checkedIn; await save(admin, { status: "Completed", visitTimes: { checkedIn: "2000-01-01" } }); assert.equal((await now()).checkedIn, t); assert.ok((await now()).checkedOut);
});
