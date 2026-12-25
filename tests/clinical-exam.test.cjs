const {test}=require("node:test"),assert=require("node:assert/strict");
const E=require("../dist/clinical-exam.js");
const k=(g,t,s="")=>[g,t,s].join("|");
test("only allowlisted explicit results, omit blank, not assessed, not tested and unused sections",()=>{
 const entries={
  [k("sensory","Pinprick sensation")]:{result:"Diminished",side:"Left",note:"distal leg"},
  [k("sensory","Light touch (cotton wool)")]:{result:"Not assessed",note:"must not appear"},
  [k("cn","CN VII — Facial")]:{result:"Abnormal",side:"Left",details:["Lower facial weakness","unapproved"]},
  [k("cn","CN I — Olfactory")]:{result:"Not tested"},
  [k("knee","Anterior drawer","Right")]:{result:"Negative"},
  [k("shoulder","Empty can (Jobe)","Left")]:{result:"Positive"},
  [k("shoulder","Empty can (Jobe)","Right")]:{result:"Unable to assess",note:"pain"},
  invalid:{result:"Intact"}
 };
 const result=E.examText(entries);
 assert.match(result,/Pinprick sensation \(left\): Diminished — distal leg/);
 assert.match(result,/CN VII — Facial \(left\): Abnormal — Lower facial weakness/);
 assert.match(result,/Anterior drawer \(right\): Negative/);
 assert.match(result,/Empty can \(Jobe\) \(right\): Unable to assess/);
 assert.doesNotMatch(result,/Not assessed|Not tested|Olfactory|Light touch|unapproved|invalid|Abdominal/);
 assert.equal(E.examText({[k("sensory","Pinprick sensation")]:{note:"not a result"}}),"");
 assert.equal(E.examText({[k("cn","CN VII — Facial")]:{result:"Intact",details:["Lower facial weakness"]}}),"Cranial nerves:\nCN VII — Facial: Intact.");
});
test("pain normalization preserves explicit zero, separates sites and excludes blank details",()=>{
 const p=[{view:"figure",x:195,y:125,loc:"Lower lumbar region",score:"0",quality:["Aching","invalid"],radiation:["None","Right leg"],notes:"  ongoing  "},{view:"figure",x:50,y:90,loc:"Right chest",score:"",notes:""},{view:"body",x:1,y:1,loc:"invalid"}];
 const t=E.painText(p);assert.match(t,/Pain #1: Lower lumbar region; Severity 0\/10/);assert.match(t,/Pain #2: Right chest/);assert.doesNotMatch(t,/invalid|None|Pain #3/);assert.equal(E.normalizePain(p)[1].score,undefined);assert.equal(E.painText([]),"");
});
test("conflicting routine normal findings removed without mutating original or unrelated findings",()=>{
 const n={assessmentSelections:{pe_10_5:true,pe_10_2:true,pe_10_0:true,pe_10_6:true},psy:{v:{pNeuro:["CN grossly intact on exam","No focal deficits on exam","Alert/oriented","Sensation intact"]}},detailedExam:{[k("cn","CN VII — Facial")]:{result:"Abnormal"}}};
 const r=E.reconcile(n);assert.equal(r.assessmentSelections.pe_10_5,undefined);assert.equal(r.assessmentSelections.pe_10_2,undefined);assert.equal(r.assessmentSelections.pe_10_0,true);assert.equal(r.assessmentSelections.pe_10_6,true);assert.deepEqual(r.psy.v.pNeuro,["Alert/oriented","Sensation intact"]);assert.equal(n.assessmentSelections.pe_10_5,true);
});
