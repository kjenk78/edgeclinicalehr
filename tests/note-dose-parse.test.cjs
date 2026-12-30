// A typed "new dose / directions" becomes medication list fields only when it is one clear regimen.
const {test}=require("node:test"),assert=require("node:assert/strict"),PN=require("../dist/psych-note.js");
const m={strength:"50 mg",dose:"",route:"Oral",frequency:"Daily"},tab={...m,dose:"1 tablet"},f=(t,x=m)=>{const r=PN.parseRegimen(t,x);return r&&!r.same?[r.strength,r.dose,r.route,r.frequency].join("|"):r&&"same"};
test("clear new doses are read into fields",()=>{for(const [t,want,x] of [
 ["100 mg","100 mg||Oral|Daily"],["100 mg Oral Daily","100 mg||Oral|Daily"],["100mg twice daily","100mg||Oral|twice daily"],["Increase to 100 mg daily","100 mg||Oral|Daily"],["100 mg by mouth at bedtime.","100 mg||by mouth|at bedtime"],
 ["100 mg PO BID","100 mg||PO|BID"],["100 mg po q12h","100 mg||po|q12h"],["100 mg, take in the morning","100 mg||Oral|in the morning"],["75 mg ER daily","75 mg ER||Oral|Daily"],["twice daily","50 mg||Oral|twice daily"],
 ["100 mg 1 tablet Oral Daily","100 mg|1 tablet|Oral|Daily",tab],["2 tablets daily","50 mg|2 tablets|Oral|Daily",tab],["1/2 tablet daily","50 mg|1/2 tablet|Oral|Daily",tab],["100 mg daily","100 mg||Oral|Daily",tab],["50 mg 2 tablets Oral Daily","50 mg|2 tablets|Oral|Daily",tab],
 ["1,000 mg daily","1,000 mg||Oral|Daily"],["10-325 mg every 6 hours as needed","10-325 mg||Oral|every 6 hours as needed"],["10 mg/5 mL 10 mL daily","10 mg/5 mL|10 mL|Oral|Daily"],["0.5 mg weekly","0.5 mg||Subcutaneous|weekly",{strength:"0.25 mg",dose:"",route:"Subcutaneous",frequency:"Weekly"}],
 ["100 mg daily","|100 mg|Oral|Daily",{strength:"",dose:"50 mg",route:"Oral",frequency:"Daily"}],["100 mg Oral Daily","100 mg||Oral|Daily",{strength:"Not recorded",dose:"",route:"Oral",frequency:"Daily"}],["40 mg daily","40 mg||Oral|Daily",{strength:"20 mg",dose:"20 mg",route:"Oral",frequency:"Daily"}]
])assert.equal(f(t,x)?.toLowerCase(),want.toLowerCase(),t)});
test("an untouched or repeated dose is not a change",()=>{for(const t of ["","50 mg Oral Daily","50 mg daily","50 MG","daily"])assert.equal(f(t),"same",t)});
test("anything unclear is left for the clinician",()=>{for(const t of ["25 mg for 1 week then 50 mg daily","increase by 25 mg weekly","taper over 2 weeks","25 mg daily until seen","100 mg if tolerated","25 mg daily, 50 mg nightly","higher dose","see plan","100","two"])assert.equal(f(t),null,t);
 assert.equal(f("40 mg 20 mg Oral Daily",{strength:"20 mg",dose:"20 mg",route:"Oral",frequency:"Daily"}),null)});
