// This is an evidence-maintenance guard, not a legal DRS classification test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const inventory = JSON.parse(read("docs/ehi-source-inventory.json"));
const catalog = JSON.parse(read("lib/real-template.json")).collections;

test("every workspace data collection is explicitly classified for EHI review", () => {
  assert.equal(inventory.status,"engineering-inventory-not-an-export-policy");
  assert.deepEqual(Object.keys(inventory.records).sort(),[...catalog].sort());
  for (const entry of Object.values(inventory.records)) {
    assert.ok(["candidate","relationship-review","security-review"].includes(entry.classification));
    assert.ok(entry.review.length > 10);
  }
});
test("additional directly referenced server stores cannot be silently added without review", () => {
  const explicit = new Set(["telehealthPilotRooms","telehealthClinicSettings","clinicAccess","clinicIdentifiers","securityEvents","securityFlags","securityDays","securitySeen","securitySettings","securityReports"]);
  const lib = readdirSync(new URL("../lib/",import.meta.url)).filter(x=>x.endsWith(".mjs"));
  for (const file of lib) {
    const src = read("lib/"+file);
    for (const match of src.matchAll(/\b(?:store|storage)\.(?:get|query)\(\s*["']([^"']+)["']|\bcoll:\s*["']([^"']+)["']/g)) explicit.add(match[1] || match[2]);
  }
  const missing = [...explicit].filter(x=>x !== "records" && !inventory.records[x] && !inventory.serverStores[x]);
  assert.deepEqual(missing,[]);
  for (const entry of Object.values(inventory.serverStores)) {
    assert.ok(["candidate","relationship-review","security-review"].includes(entry.classification));
    assert.ok(entry.review.length > 10);
  }
  for (const name of ["setupLinks","signPins","signGrants","signLinks","telehealthVisitLinks"]) {
    assert.equal(inventory.serverStores[name].classification,"security-review");
  }
});
