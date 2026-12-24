const test=require("node:test"),assert=require("node:assert/strict");
const NS=require("../dist/note-scrub.js"),PN=require("../dist/psych-note.js");
const S=PN.TEMPLATES.pcinit.sections;
const run=(v,extra={})=>NS.scrub({v,sections:S,note:{},patient:{sex:"Female"},...extra}).map(x=>x.msg).join("\n");
test("a clean note has no findings",()=>{assert.equal(run({pCv:["Regular rate/rhythm","No murmur"],algT:["NKDA reported"],tob:["Never tobacco"]}),"")});
test("contradictory selections in one field",()=>{
 const t=run({pExt:["No edema","Edema"],cv:["None reported","Hypertension"],pSkin:["Not assessed","Rash"]});
 assert.match(t,/No edema.*Edema/);assert.match(t,/None reported.*Hypertension/);assert.match(t,/Not assessed.*Rash/);
});
test("allergies, tobacco, alcohol and chart conflicts",()=>{
 const t=run({algT:["NKDA reported","Medication"],tob:["Never tobacco","Current"],alc:"Alcohol denied",drinks:"6"},{patient:{sex:"Female",allergies:"Penicillin (hives)"}});
 assert.match(t,/NKDA is selected, but a medication allergy/);assert.match(t,/chart lists allergies/);assert.match(t,/Never tobacco/);assert.match(t,/drinks per week/);
});
test("sex-specific documentation and pregnancy with weight-loss medication",()=>{
 assert.match(run({preg:["Pregnant"]},{patient:{sex:"Male"},note:{dx:[["O09.90","Supervision"]]}}),/sex at birth is male[\s\S]*O09\.90/);
 assert.match(run({preg:["Possible pregnancy"]},{planText:"Phentermine 37.5 mg daily"}),/weight-loss medication/);
});
test("diagnosis vs PMH none, ROS denied vs HPI, wound map vs skin, BMI code, telehealth exam, CPT new vs established",()=>{
 assert.match(run({cv:["None reported"]},{note:{dx:[["I10","Essential hypertension"]]}}),/hypertension \(I10\)/);
 assert.match(run({wmRos:{cv_chest_pain:"denied"}},{note:{chief:"Chest pain with exertion for 2 weeks"}}),/chest pain.*denied/);
 assert.equal(run({wmRos:{cv_chest_pain:"denied"}},{note:{chief:"Weight loss. Denies chest pain."}}),"");
 assert.match(run({pSkin:["Warm/dry","Intact examined areas"]},{note:{wounds:[{loc:"Left heel"}]}}),/wound map/);
 assert.match(run({},{note:{dx:[["Z68.30","BMI 30"]]},bmi:27.4}),/Z68\.30 doesn.t match/);
 assert.match(run({modality:"Telehealth",pResp:["Clear bilaterally"]}),/hands-on exam/);
 assert.equal(run({modality:"Telehealth",pResp:["Clear bilaterally"],pLim:["Telehealth limitation"]}),"");
 assert.match(run({},{note:{cpt:"99204"},priorVisits:2}),/new-patient code/);
 assert.match(run({medRev:["None reported"]},{chartMeds:3}),/chart lists 3 active/);
});
