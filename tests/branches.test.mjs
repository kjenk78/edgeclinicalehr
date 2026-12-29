// Clinic branches: requests and approval, copying setup, staff access per branch, and special billing. Made-up clinics.
process.env.EDGE_STORE = "memory"; process.env.EDGE_AUTH = "mock"; process.env.OWNER_EMAIL = "o@example.invalid";
import test from "node:test"; import assert from "node:assert/strict";
const { mockMail } = await import("../lib/mailer.mjs"), { store } = await import("../lib/store.mjs"), { loadDb, saveRecords, session } = await import("../lib/api.mjs"), { branchesApi, cleanDetails } = await import("../lib/branches.mjs"), { billingPlansApi, planFor, thisMonth } = await import("../lib/billing-plans.mjs"), { usageReport } = await import("../lib/billing.mjs"), { memberships } = await import("../lib/clinic-access.mjs");
const admin = { kind: "admin", uid: "o", role: "Administrator", email: "o@example.invalid" }, main = (await loadDb(admin)).clinics[0].id;
const put = (coll, x, c = main) => store.commit([{ coll: "records", id: coll + "__" + x.id, fields: { coll, rid: x.id, clinic: c, patient: "", data: JSON.stringify({ clinic: c, ...x }) } }]);
const get = async (coll, id) => { const d = await store.get("records", coll + "__" + id); return d && JSON.parse(d.data); }, all = async (coll, c) => (await store.query("records", [["coll", coll], ["clinic", c]])).map(d => JSON.parse(d.data));
const login = id => store.commit([{ coll: "users", id: "uid-" + id, fields: { email: id + "@example.invalid", kind: "staff", role: "", clinic: main, recordId: id, status: "Active" } }]);
const person = async (id, role, x = {}, c = main) => { await put("staff", { id, name: "Fictional " + id, role, email: id + "@example.invalid", access: { status: "Active", grants: [], history: [] }, ...x }, c); await login(id); };
await person("sam", "Subadministrator", { access: { status: "Active", grants: [], history: [], consoleGranted: true } }); await person("nora", "Nurse"); await person("cal", "Clinician", { erx: true }); await person("desk", "Front desk"); await put("clinics", { id: "other", name: "Unrelated clinic", scheduling: { types: [] } }, "other");
const save = (upserts, who) => saveRecords(who, { upserts }), me = async (id, clinic) => { const u = await store.get("users", "uid-" + id), extra = (await memberships(u.email)).filter(m => m.clinic !== u.clinic), l = [{ clinic: u.clinic, recordId: u.recordId }, ...extra], at = l.find(x => x.clinic === clinic) || l[0], r = await get("staff", at.recordId); return { kind: "staff", uid: "uid-" + id, email: u.email, role: r.role, name: r.name, clinic: at.clinic, recordId: at.recordId, clinics: l }; };
const call = async (who, b) => { const m = who === "admin" ? admin : await me(who); return branchesApi(m, b ? "POST" : "GET", null, b, { save, reach: new Set((m.clinics || []).map(x => x.clinic)) }); }, denied = (p, s) => assert.rejects(p, e => (assert.equal(e.status, s, e.message), true));
const details = { name: "North branch", legalName: "North LLC", specialty: "Psychiatry", address: "8 Test Pkwy, Clarksville, TN 37040", phone: "(615) 555-0142", timezone: "America/New_York", npi: "1234567893", ein: "12-3456789", dea: "AB1234563", license: "L-1" };
let north;

test("branch numbers are checked", () => {
  for (const [k, v] of [["name", ""], ["npi", "1234567890"], ["ein", "123"], ["dea", "AB1234567"], ["phone", "555"]]) assert.throws(() => cleanDetails({ ...details, [k]: v }), { status: 400 }, k);
  assert.equal(cleanDetails(details).ein, "12-3456789");
});

test("a subadministrator asks with one click, and only the administrator opens the branch, with the copied setup", async () => {
  const c = await get("clinics", main); c.name = "Main site"; c.signForms = ["form-a"]; c.builtinTplOff = ["soap:x"]; c.sms = { reminders: true, hoursBefore: 48, formLinks: true }; c.booking = { slug: "main-slug", enabled: true }; c.scheduling.providers = [{ name: "Fictional cal", active: true }]; c.scheduling.step = 20; c.scheduling.types = [{ id: "t1", name: "Therapy hour", duration: 60, active: true, online: true, modes: ["In person"], cashFee: 12000, screeners: ["scrabc1"] }]; await put("clinics", c);
  await put("formTemplates", { id: "form-a", title: "Consent A", category: "Consent", kind: "text", body: "Fictional" }); await put("templates", { id: "scrabc1", kind: "screen", name: "Mood check", items: ["a"] }); await put("payers", { id: "pay1", name: "Fictional Health", active: true, payerId: "X1" }); await put("billingProfiles", { id: "bp-" + main, legalName: "Main LLC", npi: "1234567893", taxId: "987654321", taxIdType: "EIN" }); await put("patients", { id: "p1", name: "Sample Person" }); await put("stockItems", { id: "si1", name: "Stock" });
  await denied(call("nora", { action: "request", from: main, details }), 403); await denied(call("desk"), 403); await denied(call("sam", { action: "request", from: main, details }), 403); await denied(call("sam", { action: "ask", clinic: "other" }), 403); await denied(call("cal", { action: "ask", clinic: main }), 403);
  mockMail.length = 0; assert.equal((await call("sam", { action: "ask", clinic: main })).emailed, 2); assert.deepEqual(mockMail.map(m => m.to), ["o@example.invalid", "support@edgeclinicalehr.com"]); assert.equal(mockMail[0].subject, "New branch request from Main site"); assert.match(mockMail[0].text, /Fictional sam \(Subadministrator\) at Main site asked for a new branch/); assert.equal(mockMail[0].replyTo, "sam@example.invalid"); assert.equal((await call("sam", { action: "ask", clinic: main })).already, true); assert.equal(mockMail.length, 2, "one email a day"); assert.equal((await call("admin")).requests[0].kind, "ask"); await denied(call("admin", { action: "approve", id: "ask-" + main }), 404);
  await denied(call("admin", { action: "request", from: main, manager: "cal", details }), 400);
  const ok = await call("admin", { action: "request", from: main, manager: "sam", groupName: "Fictional Group", copyFrom: main, copy: ["types", "hours", "forms", "templates", "reminders", "billing"], billing: "site", details }); 
  north = ok.clinic; assert.equal(ok.access, true); assert.equal((await call("admin")).requests.length, 0, "the request is answered");
  const n = await get("clinics", north); assert.equal(n.name, "North branch"); assert.equal(n.scheduling.timezone, "America/New_York"); assert.equal(n.scheduling.online, false); assert.deepEqual(n.scheduling.providers, []); assert.equal(n.scheduling.step, 20); assert.equal(n.sms.reminders, false, "texts are not switched on by a copy"); assert.equal(n.sms.hoursBefore, 48); assert.notEqual(n.booking.slug, "main-slug");
  const [form] = await all("formTemplates", north), [tool] = await all("templates", north); assert.notEqual(form.id, "form-a"); assert.deepEqual(n.signForms, [form.id]); assert.deepEqual(n.scheduling.types.map(t => t.name), ["Therapy hour"]); assert.deepEqual(n.scheduling.types[0].screeners, [tool.id]); assert.match(tool.id, /^scr/);
  assert.equal((await all("payers", north))[0].payerId, "X1"); const [bp] = await all("billingProfiles", north); assert.equal(bp.legalName, "North LLC"); assert.equal(bp.taxId, "123456789", "its own numbers win");
  for (const k of ["patients", "stockItems"]) assert.equal((await all(k, north)).length, 0, k); const [mgr] = await all("staff", north); assert.equal(mgr.role, "Subadministrator"); assert.equal(mgr.access.consoleGranted, true);
  assert.equal((await store.get("clinicIdentifiers", north)).npi, "1234567893"); assert.equal((await billingPlansApi(admin, "GET")).requests[0].clinic, north);
  const v = await call("sam"); assert.equal(v.groups[0].name, "Fictional Group"); assert.equal(v.groups[0].primary, main); assert.deepEqual(v.branches.map(b => b.name), ["Main site", "North branch"]); assert.equal(v.branches.some(b => b.id === "other"), false); assert.equal(v.branches[1].dea, "AB1234563");
});

test("staff access is given branch by branch", async () => {
  const set = (who, person, clinic, role) => call(who, { action: "access", person, clinic, role }), row = async id => (await call("sam")).groups[0].people.find(p => p.id === id);
  await set("sam", "cal", north, "Clinician"); const at = (await row("cal")).at[north], rec = await get("staff", at.record); assert.equal(rec.role, "Clinician"); assert.equal(rec.erx, false, "paid add-ons aren't carried over"); assert.deepEqual((await me("cal")).clinics.map(x => x.clinic), [main, north]); assert.ok((await get("clinics", north)).scheduling.providers.some(p => p.name === "Fictional cal"));
  await set("sam", "desk", north, "Billing"); assert.equal((await get("staff", "desk")).role, "Front desk", "the role at the other branch stays"); await set("sam", "desk", north, "Front desk"); assert.equal((await row("desk")).at[north].role, "Front desk");
  await denied(set("sam", "desk", north, "Subadministrator"), 403); await denied(set("sam", "desk", north, "Administrator"), 400); await denied(set("sam", "sam", north, ""), 403); await denied(set("sam", "desk", "other", "Nurse"), 403); await denied(set("nora", "desk", north, "Nurse"), 403); await denied(set("cal", "desk", north, "Nurse"), 403);
  await set("sam", "desk", north, ""); assert.deepEqual((await me("desk")).clinics.map(x => x.clinic), [main]); assert.equal((await row("desk")).at[north].active, false); await set("sam", "desk", north, "Nurse"); assert.equal((await all("staff", north)).filter(s => s.email === "desk@example.invalid").length, 1, "the same record is used again");
  // Leaving the branch where the sign-in began moves the sign-in to the branch that is left.
  await set("sam", "cal", main, ""); const u = await store.get("users", "uid-cal"); assert.equal(u.clinic, north); assert.equal(u.recordId, at.record); assert.equal((await get("staff", "cal")).access.status, "Suspended"); assert.equal((await get("staff", at.record)).linkedLogin, undefined); assert.deepEqual((await me("cal")).clinics.map(x => x.clinic), [north]);
  const s = await session({ headers: { authorization: "Bearer mock:cal@example.invalid" } }).catch(e => e); assert.ok(s);
  await set("sam", at.record, main, "Clinician"); assert.deepEqual((await me("cal")).clinics.map(x => x.clinic).sort(), [main, north].sort()); assert.equal((await get("staff", "cal")).access.status, "Active");
  await set("sam", "nora", main, ""); assert.equal((await get("staff", "nora")).access.status, "Suspended", "no branch left");
  await set("admin", "desk", north, "Subadministrator"); assert.equal((await row("desk")).at[north].role, "Subadministrator"); await denied(set("sam", "desk", north, ""), 403);
});

test("a branch can't be reached from a place or sign-in it doesn't allow", async () => {
  const m = await me("sam"), v = await branchesApi(m, "GET", null, null, { save, reach: new Set([main]) }); assert.deepEqual(v.branches.map(b => b.id), [main]);
  await denied(branchesApi(m, "POST", null, { action: "details", clinic: north, details }, { save, reach: new Set([main]) }), 403);
});

test("an existing branch can be matched to another without losing its own", async () => {
  const n = await get("clinics", north); n.scheduling.types = [{ ...n.scheduling.types[0], id: "keepme", duration: 30 }, { id: "own", name: "Only here", duration: 15, active: true }]; await put("clinics", n, north); const before = (await all("payers", north)).length;
  await call("sam", { action: "copy", source: main, clinic: north, copy: ["types", "billing", "forms"] }); const after = await get("clinics", north); assert.deepEqual(after.scheduling.types.map(t => [t.id, t.name, t.duration]), [["keepme", "Therapy hour", 60], ["own", "Only here", 15]]); assert.equal((await all("payers", north)).length, before); assert.equal((await all("formTemplates", north)).length, 1); assert.equal(after.name, "North branch"); assert.equal(after.scheduling.providers.length > 0, true);
  await denied(call("sam", { action: "copy", source: main, clinic: north, copy: ["patients"] }), 400); await denied(call("sam", { action: "group", name: "x", clinics: [main], primary: main }), 403);
  await call("sam", { action: "details", clinic: north, details: { ...details, name: "North renamed" } }); assert.equal((await get("clinics", north)).name, "North renamed");
  await denied(call("admin", { action: "group", name: "Two", clinics: ["other", north], primary: "other" }), 409);
});

test("special billing: per site, per clinician, and never for months gone by", async () => {
  const now = thisMonth(), post = (b, who = admin) => billingPlansApi(who, "POST", { action: "save", clinic: north, erx: "included", scribe: "standard", starts: now, ...b });
  await denied(post({ mode: "site", price: 199 }, await me("sam")), 403); await denied(post({ mode: "site", price: 199, starts: "2026-01" }), 400); await denied(post({ mode: "site", price: "" }), 400); await denied(post({ mode: "site", price: 199, erx: "special" }), 400);
  const find = async m => (await usageReport(m)).clinics.find(c => c.id === north); const std = await find(now); assert.equal(std.licenseAmount, std.peak * 49);
  await post({ mode: "site", price: 199 }); let r = await find(now); assert.equal(r.licenseAmount, 199); assert.equal(r.erxAmount, 0); assert.equal(r.plan.mode, "site"); assert.equal((await billingPlansApi(admin, "GET")).requests.length, 0, "the request is closed");
  const branchView = await call("sam"); assert.equal(branchView.branches.find(b => b.id === north).billedBy, "site");
  // Inspect actual values/fields, not random IDs or timestamp substrings (e.g. .199Z).
  const leaksPrice = v => v !== null && typeof v === "object" ? Object.entries(v).some(([k,x]) => /^(?:price|sitePrice|clinicianPrice|licenseAmount|erxAmount|scribeAmount)$/i.test(k) || leaksPrice(x)) : v === 199 || (typeof v === "string" && /^\s*\$?199(?:\.00)?\s*$/.test(v));
  assert.equal(leaksPrice(branchView), false, "subadministrators don't see prices");
  await post({ mode: "clinician", price: 30, erx: "standard" }); r = await find(now); assert.equal(r.licenseAmount, r.peak * 30); await post({ mode: "standard" }); assert.equal((await find(now)).plan, null);
  const P = [{ clinic: "a", mode: "site", starts: "2027-02", ends: "2027-04", at: "1" }, { clinic: "a", mode: "clinician", starts: "2027-03", ends: "", at: "2" }]; assert.equal(planFor(P, "a", "2027-01"), null); assert.equal(planFor(P, "a", "2027-02").mode, "site"); assert.equal(planFor(P, "a", "2027-03").mode, "clinician"); assert.equal(planFor(P.slice(0, 1), "a", "2027-05"), null);
  await call("sam", { action: "billing", clinic: north, note: "Bill as one site" }); const q = (await billingPlansApi(admin, "GET")).requests; assert.equal(q.length, 1); await billingPlansApi(admin, "POST", { action: "decline", clinic: north }); assert.equal((await billingPlansApi(admin, "GET")).requests.length, 0);
});

test("the administrator's own branch opens at once, and can copy the billing plan of the one it matches", async () => {
  await billingPlansApi(admin, "POST", { action: "save", clinic: main, mode: "site", price: 250, erx: "included", scribe: "included", starts: thisMonth() });
  const r = await call("admin", { action: "request", from: main, copyFrom: main, copy: ["types", "billing"], billing: "match", details: { ...details, name: "South branch", npi: "", ein: "", dea: "", legalName: "" } }); const [bp] = await all("billingProfiles", r.clinic); assert.equal(bp.legalName, "Main LLC"); assert.equal(bp.taxId, "987654321"); assert.equal((await store.get("branchDetails", r.clinic)).dea, "");
  assert.equal((await usageReport()).clinics.find(c => c.id === r.clinic).licenseAmount, 250); const v = await call("admin"); assert.equal(v.groups.length, 1); assert.equal(v.branches.filter(b => b.group === v.groups[0].id).length, 3);
  // A detailed request made before only administrators could add branches can still be approved.
  await store.commit([{ coll: "branchRequests", id: "br-00aa", fields: { status: "pending", from: main, group: v.groups[0].id, uid: "uid-sam", record: "sam", email: "", by: "Fictional sam", at: "2026-12-27T00:00:00Z", copyFrom: "", copy: "[]", billing: "standard", note: "", details: JSON.stringify(cleanDetails({ ...details, name: "West" })) } }]); await denied(call("sam", { action: "approve", id: "br-00aa" }), 403); assert.equal((await call("admin", { action: "approve", id: "br-00aa" })).access, true); await denied(call("admin", { action: "approve", id: "br-00aa" }), 404);
});
