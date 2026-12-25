const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const src=fs.readFileSync(__dirname+"/../dist/workspace.html","utf8");
const h={};vm.createContext(h);
vm.runInContext(src.match(/const DRAFT_PROMPT_RE=[^\n]*\n/)[0].replace("const ","var ")+src.match(/function stripDraftPrompts\(t\)\{[^\n]*\}/)[0],h);
test("the autopopulate prompt never reaches the note text",()=>{
  const draft="Initial evaluation for weight management. Presenting concern: weight loss. BMI 36.7 (obesity class II). [Add your clinical impression and reasoning.]";
  assert.equal(h.stripDraftPrompts(draft),"Initial evaluation for weight management. Presenting concern: weight loss. BMI 36.7 (obesity class II).");
  assert.equal(h.stripDraftPrompts(draft.replace("[Add","Good candidate for phentermine. [Add")),"Initial evaluation for weight management. Presenting concern: weight loss. BMI 36.7 (obesity class II). Good candidate for phentermine.");
  assert.equal(h.stripDraftPrompts("Line one [Add your clinical impression and reasoning.]\nObesity improving."),"Line one\nObesity improving.");
  assert.equal(h.stripDraftPrompts("[Add your clinical impression and reasoning.]"),"");
  assert.equal(h.stripDraftPrompts("Clinician wrote [brackets] on purpose."),"Clinician wrote [brackets] on purpose.");
});
test("signing and note text both strip it",()=>{
  const head=src.slice(src.indexOf("function buildText(n,includeMeds=true,skipMedicationGrid=false){"));const body=head.slice(head.indexOf("n={...n,a:")+10,head.indexOf("};let pt="));assert.ok(body.startsWith("n.a.replace"),"buildText strips the prompt");
  const strip=new Function("n","return "+body);assert.equal(strip({a:"BMI 31. [Add your clinical impression and reasoning.]"}),"BMI 31.");
  assert.match(src,/if\(status!=="Draft"\)\{n\.a=stripDraftPrompts\(n\.a\);/);
});
