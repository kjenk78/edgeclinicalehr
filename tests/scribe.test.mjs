// AI scribe rules; fictional people, Google is pretend. Run: node --test tests/scribe.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
Object.assign(process.env, { EDGE_STORE: "memory", EDGE_AUTH: "mock", GOOGLE_CLOUD_PROJECT: "fictional", EDGE_SCRIBE_MODE: "live", EDGE_SCRIBE_BAA_CONFIRMED: "true", EDGE_SCRIBE_MODEL: "gemini-fictional" });
const { store } = await import("../lib/store.mjs"), { scribeApi, scribeClinics, scribeConfig, scribeTidy } = await import("../lib/scribe.mjs"), { saveRecords } = await import("../lib/api.mjs"), { usageReport } = await import("../lib/billing.mjs");
const rec = (coll, x) => ({ coll: "records", id: coll + "__" + x.id, fields: { coll, rid: x.id, clinic: x.clinic || x.id, patient: coll === "patients" ? x.id : x.patient || "", data: JSON.stringify(x) } });
const doc = (id, clinic = "c1", role = "Clinician", o = {}) => ({ id, clinic, role, name: "Dr. " + id, access: { status: "Active", grants: [], history: [] }, ...o });
await store.commit([rec("clinics", { id: "c1", name: "North" }), rec("clinics", { id: "c2", name: "South" }), rec("staff", doc("d1")), rec("staff", doc("d2")), rec("staff", doc("n1", "c1", "Nurse")), rec("staff", doc("d3", "c2")), rec("patients", { id: "p1", clinic: "c1", name: "Zed Private", dx: [] }), rec("patients", { id: "p2", clinic: "c2", name: "Far Private", dx: [] }), rec("notes", { id: "locked1", clinic: "c1", patient: "p1", status: "Signed", signedBody: {} })]);
const admin = { kind: "admin", uid: "owner" }, me = (id, clinic = "c1", role = "Clinician", o = {}) => ({ kind: "staff", uid: "u-" + id, recordId: id, clinic, role, name: "Dr. " + id, ...o });
const AUDIO = Buffer.alloc(3000, 7).toString("base64"), GOOD = { chief: "Cough", history: "Cough for 3 days", symptoms: "", exam: "", assessment: "", plan: "Return if worse", check: ["Dose unclear"], mentioned: [{ kind: "Allergy", text: "Penicillin" }, { kind: "Order", text: "x" }], transcript: "Patient: I have a cough." };
let sent = [], answer = () => new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(GOOD) }] } }] }));
const deps = { token: async () => "T", fetchImpl: async (u, o) => { sent.push([u, JSON.parse(o.body)]); return answer(); } };
const post = (who, action, body) => scribeApi(who, "POST", action, null, body, deps), get = (who, action, q) => scribeApi(who, "GET", action, new URLSearchParams(q), null, deps);
const code = s => e => e.status === s;
const start = (who = me("d1"), o = {}) => post(who, "start", { clinic: "c1", patient: "p1", note: "note1", consent: true, ...o });
const draft = (who, session, o = {}) => post(who, "draft", { clinic: "c1", session, mime: "audio/webm;codecs=opus", seconds: 60, audio: AUDIO, ...o });

test("off until the administrator turns a clinic on and names providers", async () => {
  await assert.rejects(start(), code(403)); assert.deepEqual(await scribeClinics(me("d1")), []);
  const on = { clinic: "c1", enabled: true, staff: ["d1"], hours: 2 };
  await assert.rejects(post(me("s", "c1", "Subadministrator", { isProvider: true }), "site", { ...on, confirmed: true }), code(403));
  await assert.rejects(post(admin, "site", on), code(400), "needs the confirmation");
  await assert.rejects(post(admin, "site", { ...on, staff: ["n1"], confirmed: true }), code(400), "a nurse can't be chosen");
  await assert.rejects(post(admin, "site", { ...on, staff: ["d3"], confirmed: true }), code(400), "nor another clinic's provider");
  const s = await post(admin, "site", { ...on, confirmed: true }); assert.equal(s.enabled, true); assert.deepEqual(s.people.map(p => p.id), ["d1", "d2"]);
  assert.deepEqual(await scribeClinics(me("d1")), ["c1"]); assert.deepEqual(await scribeClinics(me("d2")), []); assert.deepEqual(await scribeClinics(admin), ["c1"]);
  await assert.rejects(start(me("d2")), code(403)); await assert.rejects(start(me("n1", "c1", "Nurse")), code(403)); await assert.rejects(start(me("d3", "c2")), code(404));
});

test("recording needs consent, a patient of this clinic and an open note", async () => {
  await assert.rejects(start(me("d1"), { consent: false }), code(400)); await assert.rejects(start(me("d1"), { patient: "p2" }), code(404)); await assert.rejects(start(me("d1"), { note: "locked1" }), code(409));
  const { session } = await start(), s = await store.get("scribeSessions", session); assert.ok(s.consentAt);
  assert.ok((await store.query("records", [["coll", "audit"]])).some(a => /Patient agreed to visit recording/.test(a.data) && !/Zed/.test(a.data)));
});

test("the draft comes back clean, and the audio is never stored", async () => {
  sent = []; const { session } = await start(), r = await draft(me("d1"), session);
  assert.equal(r.draft.plan, "Return if worse"); assert.deepEqual(r.draft.mentioned, [{ kind: "Allergy", text: "Penicillin" }]);
  assert.match(sent[0][0], /^https:\/\/aiplatform\.us\.rep\.googleapis\.com\/v1\/projects\/fictional\/locations\/us\/publishers\/google\/models\/gemini-fictional:generateContent$/);
  assert.equal(sent[0][1].contents[0].parts[0].inlineData.data, AUDIO); assert.equal(/Zed|p1/.test(JSON.stringify(sent[0][1])), false, "no patient name or id is sent");
  assert.equal(JSON.stringify(await store.query("scribeSessions")).includes(AUDIO.slice(0, 80)), false);
  await assert.rejects(post(me("d2"), "finish", { clinic: "c1", session }), code(404)); await assert.rejects(draft(admin, session), code(404), "even the administrator can't open another person's draft");
  assert.equal((await get(me("d1"), "pending", { clinic: "c1", note: "note1" })).pending.session, session);
  await draft(me("d1"), session); assert.equal(sent.length, 1, "a repeat request doesn't pay twice");
  await post(me("d1"), "finish", { clinic: "c1", session, used: true }); const s = await store.get("scribeSessions", session); assert.equal(s.draft, ""); assert.equal(s.status, "used");
  assert.equal((await get(me("d1"), "pending", { clinic: "c1", note: "note1" })).pending, null); await assert.rejects(draft(me("d1"), session), code(409));
});

test("a failed draft can be tried again; odd answers are refused", async () => {
  const good = answer, { session } = await start(), errors = [], log = console.error; console.error = (...a) => errors.push(a.join(" "));
  try {
    answer = () => new Response(JSON.stringify({ error: { message: "secret words" } }), { status: 500 }); await assert.rejects(draft(me("d1"), session), code(502));
    answer = () => new Response(JSON.stringify({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "{" }] } }] })); await assert.rejects(draft(me("d1"), session), code(502));
    answer = () => new Response("not json"); await assert.rejects(draft(me("d1"), session), code(502));
  } finally { console.error = log; answer = good; }
  assert.equal(/secret/.test(errors.join()), false, "Google's answer is never logged");
  assert.equal((await draft(me("d1"), session)).status, "ready");
  const b = (await start()).session; await assert.rejects(draft(me("d1"), b, { mime: "text/html" }), code(400)); await assert.rejects(draft(me("d1"), b, { audio: "<script>" }), code(400));
});

test("monthly limit, 24-hour erase and turning it off", async () => {
  const cfg = { clinic: "c1", enabled: true, staff: ["d1"], hours: 2 }, used = async () => (await get(admin, "site", { clinic: "c1" })).used;
  for (const s of await store.query("scribeSessions", [["status", "recording"]])) await post(me("d1"), "finish", { clinic: "c1", session: s._id });
  const { session, maxSeconds } = await start(); assert.equal(maxSeconds, 3600); const before = await used();
  const b = await start(); assert.equal(b.maxSeconds, 7200 - before - 3600, "a second recording gets only what is left"); assert.equal(b.short, true);
  await assert.rejects(start(), code(409), "nothing is left while both run");
  await draft(me("d1"), session, { seconds: 9999 }); await draft(me("d1"), b.session, { seconds: 9999 }); assert.equal(await used(), 7200, "never past the limit"); await assert.rejects(start(), code(409));
  // The administrator can raise the cap free of charge; no one else can, and a one-month raise lapses.
  await assert.rejects(post(me("d1"), "site", { ...cfg, extra: 1 }), code(403)); for (const extra of [-1, 501, 1.5, "9"]) await assert.rejects(post(admin, "site", { ...cfg, extra }), code(400));
  assert.equal((await post(admin, "site", { ...cfg, extra: 1, extraOnce: true })).extra, 1); const more = await start(); assert.equal(more.maxSeconds, 3600); await assert.rejects(start(), code(409)); await post(me("d1"), "finish", { clinic: "c1", session: more.session });
  assert.equal((await usageReport()).clinics.find(c => c.id === "c1").scribeAmount, 0, "no charge");
  const { _id, ...row } = await store.get("scribeSites", "c1"); await store.commit([{ coll: "scribeSites", id: "c1", fields: { ...row, extraMonth: "2020-01" } }]); await assert.rejects(start(), code(409)); assert.equal((await get(admin, "site", { clinic: "c1" })).extra, 0);
  const every = await post(admin, "site", { ...cfg, extra: 1, extraOnce: false }); assert.deepEqual([every.extra, every.extraOnce], [1, false]); await post(admin, "site", { ...cfg, extra: 0 });
  // Forty hours is the most without the add-on, and the add-on needs its current price confirmed.
  await assert.rejects(post(admin, "site", { ...cfg, hours: 41 }), code(400)); await assert.rejects(post(admin, "site", { ...cfg, unlimited: true }), code(409)); await assert.rejects(post(admin, "site", { ...cfg, unlimited: true, addOnConfirmed: true, price: 5 }), code(409));
  assert.equal((await post(admin, "site", { ...cfg, unlimited: true, addOnConfirmed: true, price: 19 })).unlimited, true);
  const free = await start(); assert.equal(free.maxSeconds, 3600); await post(me("d1"), "finish", { clinic: "c1", session: free.session });
  const bill = async m => (await usageReport(m)).clinics.find(c => c.id === "c1"), now = new Date().toISOString().slice(0, 7), next = new Date(Date.UTC(+now.slice(0, 4), +now.slice(5), 15)).toISOString().slice(0, 7);
  assert.equal((await bill(now)).scribeAmount, 19); assert.equal((await bill("2020-01")).scribeAmount, 0); assert.equal((await bill(next)).scribeAmount, 19, "it carries on each month");
  await post(admin, "site", { ...cfg, unlimited: false }); await assert.rejects(start(), code(409), "the limit is back at once"); assert.equal((await bill(now)).scribeAmount, 19, "still billed for the month it was on"); assert.equal((await bill(next)).scribeAmount, 0); assert.equal((await usageReport(now)).totals.scribeAmount, 19);
  await post(admin, "site", { ...cfg, unlimited: true, addOnConfirmed: true, price: 19 });
  await scribeTidy(Date.now() + 23 * 3600e3); assert.ok((await store.get("scribeSessions", session)).draft); await scribeTidy(Date.now() + 25 * 3600e3); assert.equal((await store.get("scribeSessions", session)).draft, "");
  await post(admin, "site", { ...cfg, enabled: false, unlimited: true }); assert.equal((await bill(next)).scribeAmount, 0, "turning the scribe off ends the add-on"); await assert.rejects(start(), code(403)); assert.deepEqual(await scribeClinics(me("d1")), []);
});

test("the server refuses to sign unreviewed AI text", async () => {
  const n = { id: "sn1", clinic: "c1", patient: "p1", status: "Draft", dx: [], s: "x", scribe: { sections: ["History"] } }, save = x => saveRecords(admin, { upserts: [{ coll: "notes", item: x }] });
  await save(n); const signed = { ...n, status: "Signed", signedBody: { a: 1 }, providerSignature: { name: "A", at: "2026-12-27T00:00:00Z" } };
  await assert.rejects(save(signed), e => e.status === 400 && /AI scribe/.test(e.message));
});

test("server setup: nothing works without the BAA, and demo answers can't run in production", () => {
  process.env.EDGE_SCRIBE_BAA_CONFIRMED = ""; assert.equal(scribeConfig().ready, false); process.env.EDGE_SCRIBE_BAA_CONFIRMED = "true";
  process.env.EDGE_SCRIBE_MODE = ""; assert.equal(scribeConfig().ready, false);
  process.env.EDGE_SCRIBE_MODE = "demo"; assert.equal(scribeConfig().ready, true); process.env.K_SERVICE = "x"; assert.equal(scribeConfig().ready, false); delete process.env.K_SERVICE; process.env.EDGE_SCRIBE_MODE = "live";
});
