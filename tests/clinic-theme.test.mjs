import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
process.env.EDGE_STORE = "memory"; process.env.EDGE_AUTH = "mock";
const { store } = await import("../lib/store.mjs"), { saveRecords, setHighContrast } = await import("../lib/api.mjs"), { THEMES, clinicThemeApi } = await import("../lib/clinic-theme.mjs");
const row = (coll, x) => ({ coll: "records", id: coll + "__" + x.id, fields: { coll, rid: x.id, clinic: coll === "clinics" ? x.id : x.clinic, patient: "", data: JSON.stringify(x) } });
await store.commit([row("clinics", { id: "a", name: "Fictional A" }), row("clinics", { id: "b", name: "Fictional B" })]);
const owner = { uid: "o", kind: "admin", role: "Administrator", clinic: "", recordId: "" }, sub = { uid: "s", kind: "staff", role: "Subadministrator", clinic: "a", recordId: "s" };
const at = async id => JSON.parse((await store.get("records", "clinics__" + id)).data), audits = async () => (await store.query("records", [["coll", "audit"]])).map(r => JSON.parse(r.data)).filter(x => /Color theme/.test(x.msg));
let css = ""; const ctx = vm.createContext({ window: {}, document: { head: { insertAdjacentHTML: (_, h) => { css = h; } }, addEventListener() {} } });
vm.runInContext(readFileSync(new URL("../dist/edge-themes.js", import.meta.url), "utf8"), ctx); const looks = ctx.window.EdgeThemes.themes;

test("administrators set their own clinic's theme; everyone else is refused", async () => {
  assert.equal((await clinicThemeApi(sub, { clinic: "a", theme: "plum" })).clinic.colorTheme, "plum");
  assert.equal((await clinicThemeApi(owner, { clinic: "b", theme: "teal" })).clinic.colorTheme, "teal");
  await assert.rejects(clinicThemeApi(sub, { clinic: "b", theme: "plum" }), { status: 403 });
  for (const role of ["Clinician", "Front desk", "Billing"]) await assert.rejects(clinicThemeApi({ ...sub, role }, { clinic: "a", theme: "teal" }), { status: 403 });
  await assert.rejects(clinicThemeApi({ ...sub, kind: "patient", role: "Patient" }, { clinic: "a", theme: "teal" }), { status: 403 });
  for (const theme of ["neon", "constructor", "", null, ["plum"], undefined]) await assert.rejects(clinicThemeApi(owner, { clinic: "a", theme }), { status: 400 });
  await assert.rejects(clinicThemeApi(owner, { clinic: "missing", theme: "plum" }), { status: 404 });
  assert.equal((await at("a")).colorTheme, "plum"); assert.equal((await at("b")).colorTheme, "teal");
});
test("each change is logged once, and Classic Blue clears the setting", async () => {
  const before = (await audits()).length; await clinicThemeApi(sub, { clinic: "a", theme: "plum" }); assert.equal((await audits()).length, before);
  await clinicThemeApi(sub, { clinic: "a", theme: "blue" }); assert.equal(Object.hasOwn(await at("a"), "colorTheme"), false);
  assert.ok((await audits()).some(x => x.clinic === "a" && x.msg === "Color theme changed from Plum to Classic Blue"));
});
test("an ordinary clinic save can't change, add or clear the theme", async () => {
  await clinicThemeApi(owner, { clinic: "a", theme: "indigo" });
  const c = await at("a"); await saveRecords(owner, { upserts: [{ coll: "clinics", item: { ...c, phone: "(615) 555-0100", colorTheme: "teal" } }], deletes: [] });
  assert.equal((await at("a")).colorTheme, "indigo"); assert.equal((await at("a")).phone, "(615) 555-0100");
  const { colorTheme, ...stale } = c; await saveRecords(owner, { upserts: [{ coll: "clinics", item: stale }], deletes: [] }); assert.equal((await at("a")).colorTheme, "indigo");
});
test("the picker and the server list the same themes, and every theme is readable", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(looks).map(([k, v]) => [k, v.name])), THEMES);
  const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
  for (const [id, t] of Object.entries(looks)) {
    const ok = (a, b, what) => assert.ok(ratio(a, b) >= 4.5, id + " " + what + " " + ratio(a, b).toFixed(2));
    ok("#ffffff", t.primary, "button text"); ok("#ffffff", t.dark, "top bar text");
    for (const k of ["bg", "tint", "pale"]) { ok(t.primary, t[k], "link on " + k); ok("#18252e", t[k], "text on " + k); ok("#536470", t[k], "muted text on " + k); ok("#b42318", t[k], "allergy text on " + k); }
    // Tile outlines need 3 to 1 against both the white tile and the page behind it.
    for (const k of ["#ffffff", t.bg, t.tint2]) assert.ok(ratio(t.tile, k) >= 3, id + " tile outline " + ratio(t.tile, k).toFixed(2));
    if (id === "blue") continue;
    ok(t.barMuted, t.dark, "top bar label"); ok("#ffffff", t.barAvatar, "initials"); ok("#ffffff", t.barHover, "top bar hover"); ok(t.dark, t.pale, "chart banner label");
  }
});
test("themes never reach printed pages, and Classic Blue has no rules of its own", () => {
  const rules = css.split('"]{--dark:').length - 1; assert.equal(rules, Object.keys(THEMES).length - 1); assert.ok(css.includes("<style id=\"edge-themes\">@media screen{:root{--tile:")); assert.doesNotMatch(css, /data-clinic-theme="blue"/);
  const page = readFileSync(new URL("../dist/workspace.html", import.meta.url), "utf8"); for (const m of page.matchAll(/var\(--t-[a-z-]+([,)])/g)) assert.equal(m[1], ",", "every theme color needs its standard fallback");
});
test("High contrast is saved on the person's own login and nothing else", async () => {
  const user = { email: "s@example.invalid", kind: "staff", role: "Front desk", clinic: "a", recordId: "s", status: "Active", defaultClinic: "a" }, me = { uid: "hc", kind: "staff", role: "Front desk", clinic: "a" }, clinic = await at("a");
  await store.commit([{ coll: "users", id: "hc", fields: user }, { coll: "users", id: "other", fields: { ...user, email: "x@example.invalid" } }]);
  assert.deepEqual(await setHighContrast(me, { on: true }), { highContrast: true }); const { _id, ...on } = await store.get("users", "hc"); assert.deepEqual(on, { ...user, highContrast: "on" });
  assert.equal((await store.get("users", "other")).highContrast, undefined); assert.deepEqual(await at("a"), clinic);
  await setHighContrast(me, { on: false }); const { _id: id, ...off } = await store.get("users", "hc"); assert.deepEqual(off, user);
  for (const on of ["true", 1, null, undefined]) await assert.rejects(setHighContrast(me, { on }), { status: 400 });
  await assert.rejects(setHighContrast({ uid: "hc", kind: "patient" }, { on: true }), { status: 403 });
});
