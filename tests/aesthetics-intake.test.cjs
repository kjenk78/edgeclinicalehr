const test=require("node:test"),assert=require("node:assert/strict"),Q=require("../dist/aesthetics-intake.cjs");
function complete(){return {treatment:Q.treatments[0],...Object.fromEntries(Q.items.map(([k])=>[k,"No"])),...Object.fromEntries(Q.fields.map(([k])=>[k,"None reported"]))}}
test("unscored aesthetics questionnaire requires explicit responses and preserves unknown or declined",()=>{
 const all=complete(),result=Q.score(all);assert.equal(result.score,null);assert.equal(result.flag,false);assert.equal(result.aestheticReviewRequired,false);assert.match(result.resultDetails,/not clearance/);
 assert.equal(Q.validReview(result),false);
 delete all.coldBlood;assert.equal(Q.score(all),null);all.coldBlood="Not sure";all.swallow="Prefer not to answer";all.goals="";assert.match(Q.score(all).resultDetails,/Clarify:.*Not sure/);assert.match(Q.score(all).resultDetails,/Prefer not to answer/);assert.match(Q.score(all).resultDetails,/Not provided:/);assert.equal(Q.score(all).aestheticReviewRequired,true);
 assert.equal(Q.score({...all,coldBlood:""}),null);assert.equal(Q.score({...all,coldBlood:"999"}),null);assert.equal(Q.score({...all,goals:"x".repeat(1001)}),null);
});
test("reported product-specific contraindications and warnings are distinct; no automatic clearance or suicide flag",()=>{
 const r=Q.score({...complete(),toxinAllergy:"Yes",coldBlood:"Yes",infection:"Yes",swallow:"Yes",fillerAllergy:"Yes",bleeding:"Yes"});
 assert.match(r.resultDetails,/possible labeled contraindication: Botox Cosmetic/);assert.match(r.resultDetails,/possible labeled contraindication: CoolSculpting/);assert.match(r.resultDetails,/warning.*Kybella/);assert.match(r.resultDetails,/precaution.*Bleeding/);assert.equal(r.urgent,false);
 assert.equal(Q.validReview({...r,review:{by:"Clinician",at:"today",note:" "}}),false);assert.equal(Q.validReview({...r,review:{by:"Clinician",at:"today",note:"Clarified; no procedure today."}}),true);
 const catalogHtml=Q.html();assert.doesNotMatch(catalogHtml,/value="No" selected/);assert.match(catalogHtml,/Prefer not to answer/);assert.match(catalogHtml,/does not provide medical clearance/);
});
test("server questionnaire catalog matches the shared form and recomputes responses",async()=>{
 const {createQuestionnaireCatalog}=await import("../lib/screening-questionnaires.mjs"),c=createQuestionnaireCatalog([],"test");
 assert.ok(c.keys.includes(Q.KIND));assert.equal(c.get(Q.KIND).html,Q.html());
 const a=complete();assert.deepEqual(c.score(Q.KIND,a),Q.score(a));assert.equal(c.score(Q.KIND,{...a,toxinAllergy:""}),null);
 const r=c.score(Q.KIND,{...a,toxinAllergy:"Yes",score:"0",flag:"false",review:"true"});
 assert.equal(r.aestheticReviewRequired,true);assert.equal(r.review,undefined);
});
