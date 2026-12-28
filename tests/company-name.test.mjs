import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// The texting carriers match the registered company against the website.
for (const page of ["index", "pricing", "privacy", "terms"]) test(page + " names the company behind the EHR", () => {
  assert.match(readFileSync(new URL("../dist/" + page + ".html", import.meta.url), "utf8"), /EdgeClinical EHR is a product of APRN Edge Inc\./);
});
