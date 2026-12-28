import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("the home page says who the EHR is for", () => {
  const s = readFileSync(new URL("../dist/index.html", import.meta.url), "utf8"), t = s.slice(s.indexOf('id="who-we-serve"'), s.indexOf('id="demo"'));
  for (const w of ["solo, small and medium-sized", "primary care", "psychiatry", "medical weight loss", "encounter documentation"]) assert.ok(t.includes(w), w);
});
