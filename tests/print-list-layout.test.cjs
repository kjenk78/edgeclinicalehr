const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const src=fs.readFileSync(require("node:path").join(__dirname,"../dist/workspace.html"),"utf8");
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function runtime(){
  const h={esc};vm.createContext(h);
  const a=src.indexOf("const NOTE_SUBHEADS="),b=src.indexOf("\nfunction noteDocument",a);
  const r=src.indexOf("function docListRule("),re=src.indexOf("\n",r);
  vm.runInContext(src.slice(a,b)+"\nvar docListHeads=null;\n"+src.slice(r,re),h);return h;
}
const body="Past medical history:\nCardiovascular: Hypertension\n\nReview of systems:\nConstitutional: Denies fever.\n\nPhysical examination:\nGeneral: Alert\nSkin: Warm/dry\nWound #1: Pressure injury, left heel.";
test("initial evaluations print PMH, ROS and exam as lists, with wound lines under Skin",()=>{
  const h=runtime();h.docListHeads=h.docListRule({type:"Initial evaluation",specialty:"Weight management"});
  const html=h.noteBodyHtml(body,"SUBJECTIVE");
  assert.match(html,/<ul class="doc-clinical-list doc-system-list"><li><strong>Cardiovascular:<\/strong> Hypertension<\/li><\/ul>/);
  assert.match(html,/<li><strong>Constitutional:<\/strong> Denies fever\.<\/li>/);
  assert.match(html,/<li><strong>Skin:<\/strong> Warm\/dry<ul class="doc-clinical-list doc-wound-lines"><li>Wound #1: Pressure injury, left heel\.<\/li><\/ul><\/li>/);
});
test("primary care and psychiatric follow-ups list only the ROS",()=>{
  const h=runtime();
  for(const specialty of ["Primary care","Psychiatry","Psychotherapy"]){h.docListHeads=h.docListRule({type:"Follow-up",specialty});const html=h.noteBodyHtml(body,"SUBJECTIVE");
    assert.match(html,/<li><strong>Constitutional:<\/strong>/);assert.match(html,/<p class="doc-detail-line"><strong>Cardiovascular:<\/strong> Hypertension<\/p>/);assert.match(html,/<p class="doc-detail-line"><strong>General:<\/strong> Alert<\/p>/)}
});
test("weight management follow-ups keep the existing layout",()=>{
  const h=runtime();h.docListHeads=h.docListRule({type:"Follow-up",specialty:"Weight management"});
  assert.equal(h.docListHeads,null);assert.doesNotMatch(h.noteBodyHtml(body,"SUBJECTIVE"),/doc-system-list/);
});
