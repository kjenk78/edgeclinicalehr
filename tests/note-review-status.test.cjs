const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const src=fs.readFileSync(require("node:path").join(__dirname,"../dist/workspace.html"),"utf8");
function func(name){
  const start=src.indexOf("function "+name+"("),end=src.indexOf("\nfunction ",start+1);
  assert.ok(start>=0&&end>start,name);
  return src.slice(start,end);
}
function harness(role="Administrator"){
  const state={role,clinicId:"c1",subadminClinic:"c1",external:false,sessionBlocked:()=>false,canReview:()=>role==="Supervisor",orgAdmin:()=>role==="Administrator",previewAccount:()=>({id:"sup"}),staffPreviewId:"sup",scoped:()=>[],esc:x=>String(x??""),icon:()=>"",fmtDate:x=>x??"",printBody:f=>f.body,signatureCard:()=>"",stamp:x=>x??""};
  vm.createContext(state);
  vm.runInContext(["locked","canReviewEncounter","canSeeSupervision","hasReviewRoute","pendingSupervision","needsReviewRouting","canSeeRoutingIssue","visibleNoteState","noteStatus","reviewQueueNotes","noteDocument"].map(func).join("\n"),state);
  return state;
}
const fixture=(status,props={})=>({id:"fictional-note",clinic:"c1",status,providerSignature:{name:"Fictional clinician"},signedBody:{identity:{clinic:"Test clinic",patient:"Test patient"},type:"Follow-up",specialty:"Primary care",date:"2026-12-20",body:"SUBJECTIVE\nFictional test",dx:[],cpt:""},...props});
test("signed notes without cosign are locked and completed",()=>{
  let h=harness();
  for(const n of [fixture("Signed",{requiresSupervisor:false,reviewRoute:null}),fixture("Pending review",{requiresSupervisor:false,reviewRoute:null}),fixture("Pending review")]){
    assert.equal(h.noteStatus(n),"Locked · completed");
    assert.equal(h.visibleNoteState(n),"Signed");
    assert.equal(h.locked(n),true);
    assert.equal(h.pendingSupervision(n),false);
  }
});
test("only actually routed, pending notes appear to assigned supervisor and admins",()=>{
  const n=fixture("Pending review",{reviewRoute:{supervisorId:"sup",supervisorName:"Test physician",at:"2026-12-20"},requiresSupervisor:true});
  for(const role of ["Administrator","Subadministrator","Supervisor","Clinician","Nurse"]){
    const h=harness(role);h.scoped=()=>[n,fixture("Pending review",{requiresSupervisor:false})];
    if(["Administrator","Subadministrator","Supervisor"].includes(role)){
      assert.equal(h.noteStatus(n),"Locked · awaiting co-sign");assert.equal(h.visibleNoteState(n),"Pending review");
      assert.equal(h.reviewQueueNotes().length,1);
    } else {
      assert.equal(h.noteStatus(n),"Provider signed · locked");assert.equal(h.visibleNoteState(n),"Signed");
      assert.equal(h.reviewQueueNotes().length,0);
    }
  }
  const h=harness("Supervisor");h.previewAccount=()=>({id:"other"});assert.equal(h.visibleNoteState(n),"Signed");
});
test("legacy explicit co-sign requests missing route are flagged, not eligible for mass co-sign",()=>{
  const n=fixture("Pending review",{requiresSupervisor:true,reviewRoute:null});
  const h=harness();h.scoped=()=>[n];assert.equal(h.noteStatus(n),"Locked · routing needs attention");
  assert.equal(h.visibleNoteState(n),"Needs routing");assert.equal(h.reviewQueueNotes().length,0);assert.equal(h.locked(n),true);
  assert.equal(harness("Clinician").noteStatus(n),"Locked · completed");
});
test("cosigned, returned and draft statuses stay distinct",()=>{
  const h=harness();
  assert.equal(h.noteStatus(fixture("Signed",{supervisorSignatures:[{original:true}]})),"Co-signed · locked");
  assert.equal(h.noteStatus(fixture("Returned")),"Locked · addendum requested");
  assert.equal(h.noteStatus({status:"Draft"}),"Draft · editable");
});
test("document renderer restricts the internal pending message and preserves print suppression",()=>{
  // Test the actual rendering condition: no cosmetic replacement of signed content.
  assert.match(src,/!forPrint&&pendingSupervision\(n\)&&canSeeSupervision\(n\)\?'<p class="doc-unsigned doc-internal-review">Supervisory review pending\./);
  assert.match(src,/forPrint&&\(pendingSupervision\(n\)\|\|needsReviewRouting\(n\)\)\?"":/);
  assert.match(src,/n\.reviewRoute=routing;n\.status=requires\?"Pending review":"Signed";n\.requiresSupervisor=requires/);
  assert.match(src,/saveNote\(d\.route==="yes"\?"Pending review":"Signed"\)/);
});

test("automatic co-sign requires explicit opt-in",()=>{
 const h={db:{providerCredentials:[]},clinicId:"c1"};vm.createContext(h);vm.runInContext(func("providerRequiresCosign"),h);
 for(const value of [undefined,false,null,"true",true]){
 h.db.providerCredentials=[{clinic:"c1",rosterKey:"test",supervisionAssignment:{supervisorId:"sup",requireCosign:value}}];
 assert.equal(h.providerRequiresCosign({clinic:"c1",provider:"Test"}),value===true);
 }
 assert.match(src,/let requires=status==="Pending review"\|\|providerRequiresCosign\(n\)/);
});

test("signing dialog preserves the selected action",()=>{
 for(const [route,must,expected] of [[false,false,"no"],[true,false,"yes"],[false,true,"yes"]]){
 let result, calls=0;const h={canEdit:()=>true,noteDraft:{id:"n",provider:"Test"},captured:()=>{},scoped:()=>[],locked:()=>false,validateSign:()=>null,signWarnings:()=>[],providerRequiresCosign:()=>must,routeForNote:()=>{calls++;return {supervisorName:"Test supervisor"}},modal:(...args)=>result=args,callout:()=>"",esc:String,hid:(k,v)=>k+"="+v};vm.createContext(h);h.signPinBlock=()=>"";h.noteScrubFindings=()=>[];h.scrubBlock=()=>"";h.cardStops=()=>({go:[],skip:[]});vm.runInContext("var signScrub=[];",h);vm.runInContext(func("prepareSignModal"),h);h.prepareSignModal(route,null);assert.ok(result[1].includes("route="+expected));assert.equal(calls,expected==="yes"?1:0);assert.equal(result[3],expected==="yes"?"Sign, lock & route":"Sign & lock");
 }
});
