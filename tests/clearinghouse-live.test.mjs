// Per-clinic clearinghouse keys and live eligibility, with pretend clearinghouses and made-up people.
import { test } from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE = "memory"; process.env.EDGE_AUTH = "mock";
const { store } = await import("../lib/store.mjs"), { eligibilityApi } = await import("../lib/eligibility-api.mjs"), { clearinghouseKeysApi, eligibilityClinics } = await import("../lib/clearinghouse-live.mjs");
const row = (coll, x) => ({ coll: "records", id: coll + "__" + x.id, fields: { coll, clinic: x.clinic || x.id, patient: coll === "patients" ? x.id : "", data: JSON.stringify(x) } });
const cover = { payer: "Fictional Health Plan", payerId: "99999", member: "FHP000111", relationship: "Self" };
await store.commit([...["c1", "c2"].map(id => row("clinics", { id, name: "Fictional Clinic " + id })), ...["c1", "c2"].map(id => ({ coll: "clinicIdentifiers", id, fields: { clinic: id, npi: "0123456789", ein: "12-3456789" } })),
  row("patients", { id: "p1", clinic: "c1", name: "Test Patient", dob: "1980-01-02", sex: "Female", addr: { state: "TN" }, registration: { primary: cover, secondary: { ...cover, relationship: "Child", subscriber: "Pretend Parent", subscriberDob: "1955-03-04" } } }), row("patients", { id: "p2", clinic: "c2", name: "Other Patient", dob: "1980-01-02", registration: { primary: cover } }),
  row("staff", { id: "s1", clinic: "c1", role: "Front desk", access: { status: "Active" } }), row("staff", { id: "s2", clinic: "c1", role: "Nurse", access: { status: "Active" } }), row("payers", { id: "pay1", clinic: "c1", name: "Fictional Health Plan" })]);
const admin = { uid: "a", kind: "admin", role: "Administrator" }, desk = { uid: "d", kind: "staff", role: "Front desk", clinic: "c1", recordId: "s1" }, nurse = { uid: "n", kind: "staff", role: "Nurse", clinic: "c1", recordId: "s2" };
let calls = [], answers = []; const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
const fetchImpl = async (url, o) => { calls.push({ url, body: o.body ? Object.fromEntries(o.body) : null, auth: o.headers.Authorization, redirect: o.redirect }); if (url.endsWith("/token")) return o.body.get("client_secret") === "good-secret" ? json({ access_token: "tok-" + o.body.get("client_id"), expires_in: 300, scope: "healthcare-hipaa-transactions" }) : json({ error: "invalid_client", error_description: "SECRET ECHO" }, 401); return answers.shift()(); };
const set = (action, body, me = admin) => clearinghouseKeysApi(me, "POST", action, null, body, { fetchImpl }), check = (patient = "p1", me = desk, extra = {}) => eligibilityApi(me, "POST", { patient, serviceDate: "2026-12-30", ...extra }, { fetchImpl, pauseMs: 0, tries: 2 });
const good = { clinic: "c1", vendor: "availity", clientId: "client-c1-AB12", secret: "good-secret", confirmed: true };
const done = { id: "77", statusCode: "4", plans: [{ statusCode: "1", groupName: "Fictional PPO", insuranceType: "PPO", eligibilityStartDate: "2026-01-01T00:00:00Z", benefits: [{ name: "Health Benefit Plan Coverage", amounts: { coPayment: { inNetwork: [{ amount: "25.00", units: "USD" }] }, coInsurance: { inNetwork: [{ amount: "0.2", units: "Percent" }] }, deductibles: { inNetwork: [{ total: "500", remaining: "120.5", level: "Individual", amountTimePeriod: "Calendar Year" }] } } }] }] };

test("only the organization administrator can enter keys, and a bad key is never stored or echoed", async () => {
  await assert.rejects(set("save", good, desk), { status: 403 }); await assert.rejects(clearinghouseKeysApi(desk, "GET", "settings", new URLSearchParams("clinic=c1")), { status: 403 });
  await assert.rejects(set("save", { ...good, confirmed: false }), /own Availity account/); await assert.rejects(set("save", { ...good, secret: "has space" }), /space/);
  await assert.rejects(set("save", { ...good, secret: "wrong-secret" }), e => e.status === 400 && !/ECHO|wrong-secret/.test(e.message)); assert.equal(await store.get("clearinghouseKeys", "c1__availity"), null);
  await assert.rejects(set("save", { clinic: "c1", vendor: "inovalon", secret: "abcdef", confirmed: true }), /approved partners/); await assert.rejects(set("save", { ...good, vendor: "constructor" }), /Choose a clearinghouse/);
});
test("a saved key is encrypted, never returned, and nothing is sent until the clinic is turned on", async () => {
  const v = await set("save", good); assert.equal(v.vendors.availity.saved, true); assert.equal(v.vendors.availity.on, false); assert.equal(v.vendors.availity.last4, "AB12"); assert.doesNotMatch(JSON.stringify(v), /good-secret|client-c1/);
  const all = JSON.stringify([await store.get("clearinghouseKeys", "c1__availity"), await store.query("records", [["coll", "audit"]])]); assert.doesNotMatch(all, /good-secret|client-c1/);
  calls = []; const r = await check(); assert.equal(r.connected, false); assert.equal(calls.length, 0); await assert.rejects(set("switch", { clinic: "c1", vendor: "availity", on: true }), /business associate/);
  await set("switch", { clinic: "c1", vendor: "availity", on: true, agreement: true }); assert.deepEqual(await eligibilityClinics(desk), ["c1"]); assert.deepEqual(await eligibilityClinics({ ...desk, clinic: "c2" }), []);
});
test("Availity: waits for the payer, then reads the benefits", async () => {
  calls = []; answers = [() => json({ id: "77", statusCode: "0" }, 202), () => json(done)]; const r = await check(), x = r.result;
  assert.equal(x.status, "active"); assert.equal(x.plan, "Fictional PPO"); assert.equal(x.begins, "2026-01-01"); assert.deepEqual(x.lines.map(l => [l.type, l.amount ?? l.percent ?? l.total, l.remaining ?? null]), [["Copay", 25, null], ["Co-insurance", 20, null], ["Deductible", 500, 120.5]]);
  const post = calls.find(c => c.url.endsWith("/coverages")); assert.deepEqual([post.body.payerId, post.body.memberId, post.body.patientLastName, post.body.patientBirthDate, post.body.patientGender, post.body.patientState, post.body.subscriberRelationship], ["99999", "FHP000111", "Patient", "1980-01-02", "F", "TN", "18"]);
  assert.ok(calls.every(c => c.url.startsWith("https://api.availity.com/v1/") && c.redirect === "error")); assert.ok(calls.at(-1).url.endsWith("/coverages/77"));
});
test("a slow payer can be checked again later without sending a second request", async () => {
  const slow = () => json({ id: "88", statusCode: "R1" }, 202); answers = [slow, slow, slow]; const first = (await check()).result; assert.equal(first.status, "pending"); calls = []; answers = [() => json(done)];
  await assert.rejects(check("p1", admin, { kind: "secondary", check: first.check }), { status: 404 }); const r = (await check("p1", desk, { check: first.check })).result; assert.equal(r.status, "active"); assert.ok(!calls.some(c => c.url.endsWith("/coverages"))); await assert.rejects(check("p1", desk, { check: first.check }), { status: 404 });
});
test("rejections and mixed answers are never shown as active coverage", async () => {
  answers = [() => json({ statusCode: "19", validationMessages: [{ field: "memberId", errorMessage: "Member ID <b>is invalid" }] }, 400)]; let x = (await check()).result; assert.equal(x.status, "problem"); assert.deepEqual(x.notes, ["memberId: Member ID b is invalid"]);
  answers = [() => json({ ...done, plans: [{ statusCode: "6" }] })]; assert.equal((await check()).result.status, "inactive"); answers = [() => json({ ...done, plans: [{ statusCode: "1" }, { statusCode: "6" }] })]; assert.equal((await check()).result.status, "unclear"); answers = [() => json({ ...done, plans: [] })]; assert.equal((await check()).result.status, "unclear");
  answers = [() => new Response("<html>", { status: 502 })]; await assert.rejects(check(), { status: 502 });
});
test("staff who don't handle insurance, and other clinics, can't send a request", async () => {
  calls = []; await assert.rejects(check("p1", nurse), { status: 403 }); await assert.rejects(check("p2", desk), { status: 404 }); assert.equal((await check("p2", admin)).connected, false); assert.equal(calls.length, 0);
});
test("each clinic uses its own key, and Claim.MD works the same way", async () => {
  answers = [() => json({ error: { error_code: "x", error_mesg: "KEY ECHO" } })]; await assert.rejects(set("save", { clinic: "c2", vendor: "claimmd", secret: "account-key-c2", confirmed: true }), e => e.status === 400 && !/ECHO/.test(e.message));
  answers = [() => json({ payer: [] })]; await set("save", { clinic: "c2", vendor: "claimmd", secret: "account-key-c2", confirmed: true }); await set("switch", { clinic: "c2", vendor: "claimmd", on: true, agreement: true });
  calls = []; answers = [() => json({ elig: { plan_begin_date: "20260101-20261231", group_number: "G1", benefit: [{ benefit_code: "1", benefit_coverage_code: "30", insurance_plan: "Fictional HMO" }, { benefit_code: "B", benefit_amount: "30", inplan_network: "Y", benefit_coverage_description: "Office visit" }, { benefit_code: "A", benefit_percent: ".2", inplan_network: "N" }, { benefit_code: "C", benefit_amount: "75", benefit_period_code: "29" }] } })];
  const x = (await check("p2", admin)).result; assert.equal(x.status, "active"); assert.equal(x.ends, "2026-12-31"); assert.deepEqual(x.lines.map(l => [l.type, l.amount ?? l.percent ?? l.remaining, l.network]), [["Copay", 30, "In network"], ["Co-insurance", 20, "Out of network"], ["Deductible", 75, ""]]);
  assert.equal(calls.length, 1); assert.equal(calls[0].body.AccountKey, "account-key-c2"); assert.equal(calls[0].body.prov_taxid, "123456789"); assert.equal(calls[0].body.fdos, "20261230");
});
test("dependents, the clinic's own payer ID, switching clearinghouses and removal", async () => {
  await store.commit([{ coll: "clearinghouseRoutes", id: "r1", fields: { clinic: "c1", vendor: "availity", payer: "pay1", transaction: "270/271", externalPayerId: "AVFHP" } }]); calls = []; answers = [() => json(done)]; await check("p1", desk, { kind: "secondary" }); assert.deepEqual([calls.at(-1).body.payerId, calls.at(-1).body.subscriberRelationship], ["AVFHP", "19"]);
  answers = [() => json({ payer: [] })]; const v = await set("save", { clinic: "c1", vendor: "claimmd", secret: "account-key-c1", confirmed: true }); assert.equal(v.vendor, "claimmd"); assert.equal(v.vendors.availity.on, false); assert.equal((await check()).connected, false);
  await set("switch", { clinic: "c1", vendor: "claimmd", on: true, agreement: true }); calls = []; answers = [() => json({ elig: { benefit: [{ benefit_code: "6" }] } })]; assert.equal((await check("p1", desk, { kind: "secondary" })).result.status, "inactive"); assert.deepEqual([calls[0].body.pat_rel, calls[0].body.ins_name_l, calls[0].body.ins_dob, calls[0].body.pat_name_l], ["G8", "Parent", "19550304", "Patient"]);
  await assert.rejects(set("remove", { clinic: "c1", vendor: "claimmd" }), /Confirm/); await set("remove", { clinic: "c1", vendor: "claimmd", confirmed: true }); assert.equal((await check()).connected, false);
});
