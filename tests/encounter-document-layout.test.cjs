const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),PN=require("../dist/psych-note.js");
const src=fs.readFileSync(require("node:path").join(__dirname,"../dist/workspace.html"),"utf8");
function func(name){
  const start=src.indexOf("function "+name+"("),end=src.indexOf("\nfunction ",start+1);
  assert.ok(start>=0&&end>start,name);
  // The note formatter is followed by noteDocument. Other functions may have
  // intervening top-level constants, so extract a function using a lexical scan
  // only where the declaration ends at the next line.
  return src.slice(start,end);
}
const escapeHtml=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function runtime(){
  const h={PN,window:{PN},C:()=>({name:"Test clinic"}),rmObjectivePsy:(n,pt)=>pt,rmText:()=>"",esc:escapeHtml,icon:()=>"",fmtDate:x=>x??"",printBody:f=>f.body,
    printMedSection:()=>'<section class="doc-section">Medication snapshot</section>',printVaccineSection:()=>"",printRxSection:()=>"",printDispenseSection:()=>"",printOrderSection:()=>"",
    signatureCard:s=>'<div class="signature-card">'+escapeHtml(s.name)+'</div>',pendingSupervision:()=>false,needsReviewRouting:()=>false,canSeeSupervision:()=>false,noteStatus:()=>"Locked · completed",
    freezeBody:()=>{throw Error("A frozen note must not be rebuilt")},psyFam:n=>PN.TEMPLATES[n.psy.tpl].family,
    rosNarrative:()=>"",medReviewText:()=>"",historyText:()=>"Clinician-documented allergies: Test allergy record",
    noteVitalsText:()=>"",historicalVitalsText:()=>"",physicalText:()=>"",mseText:()=>"",screeningText:()=>"",dataReviewedText:()=>"",wlText:()=>"",problemPlanText:()=>"",noteTpl:()=>null,notePlanOrdersText:()=>"",followUpText:()=>""};
  vm.createContext(h);
  const a=src.indexOf("const NOTE_SUBHEADS="),b=src.indexOf("\nfunction noteDocument",a);
  vm.runInContext(src.slice(a,b)+"\n"+func("docLogo")+"\n"+func("noteDocument")+"\n"+src.slice(src.indexOf("function buildText("),src.indexOf("\n// ---- Guided documentation",src.indexOf("function buildText("))),h);
  return h;
}
const visit=t=>PN.TEMPLATES[t].sections.find(s=>s.id==="enc").items.find(i=>i[1]==="visit")[3];
test("both weight management templates have follow up, not primary-care-only choices",()=>{
  for(const tpl of ["wminit","wmfu"]){
    assert.ok(visit(tpl).includes("Follow up"));
    assert.ok(visit(tpl).every(x=>!/annual physical|chronic disease|discharge/i.test(x)));
    const html=PN.render({tpl,v:{}},{enc:true},{part:"S",only:["enc"]});
    assert.match(html,/value="Follow up"/);assert.doesNotMatch(html,/annual physical|chronic disease management|post-discharge|hospital discharge/i);
  }
  assert.ok(visit("pcinit").includes("Annual physical"));
  assert.ok(visit("pcinit").includes("Chronic disease management"));
  assert.ok(visit("pcfu").includes("Post-discharge"));
});
test("older drafts keep previously selected retired visit types until explicitly deselected",()=>{
  const n={tpl:"wminit",v:{visit:["Annual physical"]}};
  const html=PN.render(n,{enc:true},{only:["enc"]});
  assert.match(html,/value="Annual physical" checked/);assert.match(html,/previous selection/);
  assert.match(PN.text(n,"S"),/Visit type: Annual physical/);
  assert.match(PN.render({tpl:"wminit",v:{visit:["Follow up"]}},{enc:true},{only:["enc"]}),/value="Follow up" checked/);
});
test("new text across all six templates adds HPI and separated encounter details",()=>{
  const h=runtime();
  for(const [tpl,def] of Object.entries(PN.TEMPLATES)){
    const enc=def.sections.find(x=>x.id==="enc"),mod=enc.items.find(i=>i[1]==="modality");
    const n={psy:{tpl,fam:def.family,v:{modality:mod[0]==="c"?[mod[3][0]]:mod[3][0]}},chief:"Fictional chief concern",history:"Fictional history\nSecond paragraph.",s:"Fictional free text.",historySnapshot:{}};
    const result=h.buildText(n,false);
    assert.match(result,/Chief concern: Fictional chief concern\n\nHistory of Present Illness: Fictional history/);
    assert.match(result,/Encounter details:\n/);
    assert.match(result,/Chart history and allergies:\nClinician-documented allergies:/);
    assert.doesNotMatch(result,/\nHistory: Fictional history/);
  }
});
test("legacy frozen text displays HPI, clinical subheadings, narrative and lists without mutation",()=>{
  const h=runtime();
  const body="SUBJECTIVE\nVisit type: Follow up\nChief concern: Test concern\nHistory: Fictional HPI text.\nSecond line.\nFamily history:\nExample family history.\nReview of systems:\nConstitutional: Fictional ROS.\n- First detail\n- Second detail\nClinician-documented allergies: Test record\n\nOBJECTIVE\nPhysical examination:\nExample finding.\n\nASSESSMENT\nExample assessment.\n\nPLAN\nPharmacological management:\n- Example plan entry";
  const n={status:"Signed",providerSignature:{name:"Fictional clinician"},signedBody:{body,identity:{clinic:"Test clinic",patient:"Fictional patient",patientId:"test"},date:"2026-12-20",provider:"Fictional clinician",id:"fictional",type:"Follow-up",specialty:"Weight management",dx:[],cpt:""}};
  const snapshot=JSON.stringify(n);
  for(const print of [false,true]){
    const html=h.noteDocument(n,print);
    assert.match(html,/<h3 class="doc-content-heading">History of Present Illness<\/h3><p class="doc-narrative">Fictional HPI text\.\nSecond line\.<\/p>/);
    assert.match(html,/<h3 class="doc-content-heading">Family history<\/h3>/);
    assert.match(html,/<h3 class="doc-content-heading">Review of systems<\/h3>/);
    assert.match(html,/<ul class="doc-clinical-list"><li>First detail<\/li><li>Second detail<\/li><\/ul>/);
    assert.match(html,/Chart history and allergies/);
    assert.match(html,/Medication snapshot/);
    assert.match(html,/Physical examination/);assert.match(html,/Example assessment/);assert.match(html,/Example plan entry/);
    assert.doesNotMatch(html,/<p><div class="doc-clinical-text">/);
    assert.equal(JSON.stringify(n),snapshot);
  }
});
test("formatter preserves text safety, distinct history labels and repeat HPI headings",()=>{
  const h=runtime(),html=h.noteBodyHtml("History: Text <script>alert(1)</script>\nHistory of present illness:\nCourse: unchanged\nPast medical history:\nFamily history: Example","SUBJECTIVE");
  assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);assert.doesNotMatch(html,/<script>/);
  assert.match(html,/History of Present Illness — additional details/);
  assert.match(html,/Past medical history/);assert.match(html,/<strong>Family history:<\/strong> Example/);
  assert.match(h.noteBodyHtml("History: objective reference","OBJECTIVE"),/<strong>History:<\/strong>/);
});

test("structured print uses the frozen management rows in Plan and does not repeat the captured chart list",()=>{
  const h=runtime();
  h.stamp=x=>x;h.stockSupplyLabel=()=>"";
  vm.runInContext(func("printManagedMedSection"),h);
  const body="SUBJECTIVE\nHistory of Present Illness: Test history\n\nOBJECTIVE\n[Not entered]\n\nASSESSMENT\n[Not entered]\n\nPLAN\nMedication plan:\n- Legacy medication text";
  const documentBody=body.replace("Medication plan:\n- Legacy medication text","[Not entered]");
  h.printBody=f=>f.documentBody;
  const note={status:"Signed",providerSignature:{name:"Fictional clinician"},signedBody:{body,documentBody,medManagementVersion:1,medManagementRows:[{name:"Synthetic medication",chartId:"a",chart:{id:"a",name:"Synthetic medication",dose:"Existing dose",status:"Active"},reconciliation:"Confirmed",action:"Dose change",dose:"New directions",indication:"Example",response:"Test response"}],medSnapshot:[{id:"a",name:"Synthetic medication",dose:"Existing dose",status:"Active"}],medImported:true,medCapturedAt:"2026-12-20",medReview:"Reviewed",identity:{clinic:"Test clinic",patient:"Fictional patient",patientId:"test"},date:"2026-12-20",provider:"Fictional clinician",id:"fictional",type:"Follow-up",specialty:"Weight management",dx:[],cpt:""}};
  const original=JSON.stringify(note);
  for(const printing of [false,true]){
    const html=h.noteDocument(note,printing);
    assert.match(html,/finalized-soap/);assert.match(html,/Medication management &amp; reconciliation/);
    assert.equal((html.match(/Synthetic medication/g)||[]).length,1);
    assert.match(html,/Existing dose/);assert.match(html,/New directions/);assert.match(html,/Dose change/);assert.match(html,/Test response/);
    assert.doesNotMatch(html,/Legacy medication text|Medication snapshot/);
    assert.ok(html.indexOf("Medication management &amp; reconciliation")>html.indexOf(">Plan</h2>"));
    assert.equal(JSON.stringify(note),original);
  }
});

test("pain image sits under its generated heading; older text without it keeps the image at the section end",()=>{
  const h=runtime();h.cePainDoc=()=>'<div class="ce-pain-doc">$& image</div>';
  const note=text=>({status:"Signed",providerSignature:{name:"Fictional clinician"},signedBody:{body:"SUBJECTIVE\n"+text+"\n\nPLAN\nExample",painAssessment:[{}],identity:{clinic:"Test clinic",patient:"Fictional patient",patientId:"test"},date:"2026-12-20",provider:"Fictional clinician",id:"fictional",type:"Follow-up",specialty:"Primary care",dx:[],cpt:""}});
  const n=note("Pain assessment:\nTyped comment\n\nPain assessment:\nPain #1: Lower back; Severity 3/10\n\nChart history and allergies:\nClinician-documented allergies: None"),saved=JSON.stringify(n);
  for(const print of [false,true]){
    const html=h.noteDocument(n,print);
    assert.ok(html.includes('Pain assessment</h3><div class="ce-pain-doc">$& image</div><p class="doc-narrative">Pain #1'));
    assert.equal(html.split("ce-pain-doc").length,2);
    assert.ok(html.indexOf("ce-pain-doc")<html.indexOf("Chart history and allergies"));
    const old=h.noteDocument(note("Chief concern: Test"),print);
    assert.match(old,/doc-nested-blocks"><div class="ce-pain-doc">/);assert.equal(old.split("ce-pain-doc").length,2);
  }
  assert.equal(JSON.stringify(n),saved);
});
