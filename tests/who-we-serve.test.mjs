import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = f => readFileSync(new URL("../dist/" + f, import.meta.url), "utf8"), home = read("index.html"), features = read("features.html");
test("the home page names its specialties, welcomes others and keeps the demo video", () => {
  for (const [id, name] of [["psych", "Psychiatry"], ["weight", "Weight management"], ["primary", "Primary care"], ["aesthetics", "Aesthetics"], ["other", "Other specialties"]]) {
    assert.match(home, new RegExp('role="tab"[^>]*aria-controls="panel-' + id + '"[^>]*>' + name)); assert.ok(home.includes('role="tabpanel" id="panel-' + id + '"'));
  }
  for (const w of ["almost any outpatient practice", "Build your own note templates", "/media/visit-demo-2.mp4", "$39 per provider", "Contact us for group or practice pricing"]) assert.ok(home.includes(w), w);
});
test("links on the public pages resolve and nothing is left from the preview", () => {
  for (const f of ["index.html", "features.html", "pricing.html"]) { const s = read(f);
    assert.doesNotMatch(s, /\$49|_blob|\.dc\.html|\{\{|https?:\/\/fonts/); assert.match(s, /trust-badge hipaa[\s\S]*Designed to support HIPAA safeguards/); assert.doesNotMatch(s, /HIPAA[- ]certified/i);
    for (const [, id] of s.matchAll(/href="\/#([\w-]+)"/g)) assert.ok(home.includes('id="' + id + '"'), id);
    for (const [, id] of s.matchAll(/href="#([\w-]+)"/g)) assert.ok(s.includes('id="' + id + '"'), id); }
});
test("the clearinghouse answer doesn't promise electronic claims before they are live", () => {
  assert.match(home, /integrates with a variety of clearinghouse vendors[^<]*not available yet/);
});
test("the features page groups every area and says what isn't available yet", () => {
  for (const a of ["clinical", "specialty", "patients", "medications", "billing", "revenue", "practice", "records", "security"]) { assert.ok(features.includes('data-area="' + a + '"')); assert.ok(features.includes('data-group="' + a + '"')); }
  assert.match(features, /Eligibility and electronic claims<\/h3><span[^>]*>In progress/); assert.match(features, /does not send reports to the DEA/);
});
