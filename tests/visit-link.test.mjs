import test from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE = "memory"; process.env.EDGE_AUTH = "mock";
const { store } = await import("../lib/store.mjs"), { visitLinkApi, keepVisitLink } = await import("../lib/visit-link.mjs");
const D = "2026-12-28", me = (role, clinic = "c1") => ({ uid: "u-" + role.replace(/\W/g, ""), kind: "staff", role, clinic, recordId: "" });
const put = (coll, x) => ({ coll: "records", id: coll + "__" + x.id, fields: { coll, rid: x.id, clinic: x.clinic, patient: x.patient || "", data: JSON.stringify(x) } });
const get = async (coll, id) => JSON.parse((await store.get("records", coll + "__" + id)).data);
const reset = (extra = []) => store.commit([
  put("notes", { id: "n1", clinic: "c1", patient: "p1", date: D, type: "Follow-up", status: "Draft", s: "Private history", appointment: "" }),
  put("notes", { id: "n2", clinic: "c1", patient: "p1", date: D, status: "Signed", signedBody: { date: D, cpt: "99213", body: "Private" }, providerSignature: { name: "Dr A" }, cpt: "99213" }),
  put("appointments", { id: "a1", clinic: "c1", patient: "p1", date: D, time: "10:00", status: "Checked in" }),
  put("appointments", { id: "a2", clinic: "c1", patient: "p2", date: D, time: "11:00", status: "Scheduled" }),
  put("appointments", { id: "a3", clinic: "c1", patient: "p1", date: "2026-12-29", time: "10:00", status: "Scheduled" }),
  put("appointments", { id: "a4", clinic: "c1", patient: "p1", date: D, time: "12:00", status: "Cancelled" }), ...extra]);
const no = (p, status, text) => assert.rejects(p, e => e.status === status && (!text || text.test(e.message)));

test("front desk links a note without reading or changing its content", async () => {
  await reset();
  const r = await visitLinkApi(me("Front desk"), { note: "n1", appointment: "a1" }), n = await get("notes", "n1");
  assert.equal(n.appointment, "a1"); assert.equal(n.s, "Private history"); assert.equal(r.note.appointment, "a1"); assert.equal(r.note.s, undefined); assert.equal(r.note.visitLink.by, "Front desk");
  assert.ok((await store.query("records", [["coll", "audit"]])).some(x => /Note linked to appointment: n1/.test(x.data)));
  await no(visitLinkApi(me("Clinician"), { note: "n2", appointment: "a1" }), 409, /Another note/);
  await visitLinkApi(me("Front desk"), { note: "n1", action: "unlink" }); assert.equal((await get("notes", "n1")).appointment, "");
});
test("wrong patient, date, clinic, role or status is refused", async () => {
  await reset(); const f = me("Front desk");
  await no(visitLinkApi(f, { note: "n1", appointment: "a2" }), 409, /different patients/); await no(visitLinkApi(f, { note: "n1", appointment: "a3" }), 409, /different dates/); await no(visitLinkApi(f, { note: "n1", appointment: "a4" }), 409, /Cancelled/);
  await no(visitLinkApi(me("Front desk", "c2"), { note: "n1", appointment: "a1" }), 404); await no(visitLinkApi({ uid: "x", kind: "patient", clinic: "c1" }, { note: "n1", appointment: "a1" }), 403); await no(visitLinkApi(f, { note: "../x", appointment: "a1" }), 400);
  assert.equal((await get("notes", "n1")).appointment, "");
});
test("a signed note keeps its signed content, and an earlier checkout points to it", async () => {
  const charge = (id, x) => put("patientCharges", { id, clinic: "c1", patient: "p1", date: D, kind: "Copay", amount: 2500, source: "Visit checkout", appointment: "", encounter: "", ...x });
  await reset([put("appointments", { id: "a1", clinic: "c1", patient: "p1", date: D, time: "10:00", status: "Completed", checkout: { charge: "ch1", encounter: "", notePending: true } }), charge("ch1", { appointment: "a1", notePending: true }), charge("ch2", { encounter: "n2" })]);
  const before = await get("notes", "n2"), r = await visitLinkApi(me("Billing"), { note: "n2", appointment: "a1" }), after = await get("notes", "n2");
  assert.deepEqual(after.signedBody, before.signedBody); assert.deepEqual(after.providerSignature, before.providerSignature); assert.equal(after.status, "Signed");
  assert.equal((await get("appointments", "a1")).checkout.encounter, "n2"); const c = await get("patientCharges", "ch1"); assert.equal(c.encounter, "n2"); assert.equal(c.cpt, "99213"); assert.equal(c.amount, 2500);
  assert.match(r.warning, /2 visit charges/); await no(visitLinkApi(me("Billing"), { note: "n2", action: "unlink" }), 409, /checked out/);
});
test("notes started from their appointment can't be unlinked", async () => {
  await reset([put("notes", { id: "n1", clinic: "c1", patient: "p1", date: D, status: "Draft", appointment: "a1" })]); await no(visitLinkApi(me("Clinician"), { note: "n1", action: "unlink" }), 409, /started from/);
});
test("an open draft can't wipe out a newer link, or bring back a removed one", () => {
  const link = { appointment: "a1", at: "2026-12-28T10:00:00Z" }, d = { appointment: "" }; keepVisitLink(d, { appointment: "a1", visitLink: link }); assert.equal(d.appointment, "a1");
  const s = { appointment: "a1", visitLink: link }; keepVisitLink(s, { appointment: "", visitLink: { appointment: "", at: "2026-12-28T11:00:00Z" } }); assert.equal(s.appointment, "");
  const n = { appointment: "a1", visitLink: { ...link, at: "2026-12-28T12:00:00Z" } }; keepVisitLink(n, { appointment: "", visitLink: { appointment: "", at: "2026-12-28T11:00:00Z" } }); assert.equal(n.appointment, "a1");
  const plain = { appointment: "a9" }; keepVisitLink(plain, { appointment: "" }); assert.equal(plain.appointment, "a9");
});
