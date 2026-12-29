import test from "node:test";
import assert from "node:assert/strict";
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock"});
const {store}=await import("../lib/store.mjs"),{saveRecords}=await import("../lib/api.mjs"),{sharedBranchApi,guardSharedEncounterWrite}=await import("../lib/shared-branch-charts.mjs");
const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:coll==="clinics"?x.id:x.clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
const c=(id,name)=>rec("clinics",{id,name,access:{status:"Active"}});
const p=(id,clinic,o={})=>rec("patients",{id,clinic,name:"Fictional Person",dob:"1980-01-01",phone:"555-010-1234",allergies:"Penicillin",medications:[{name:"Example medication",status:"Active"}],dx:[["Z00","Review"]],docs:[{name:"Private ID",data:"private"}],...o});
const staff=(id,clinic,role,grants=[])=>rec("staff",{id,clinic,role,access:{status:"Active",grants}});
await store.commit([
 c("a","Branch A"),c("b","Branch B"),c("c","Other practice"),c("d","Nonparticipating branch"),
 {coll:"branchGroups",id:"g1",fields:{name:"Fictional group",primary:"a"}},
 ...["a","b","d"].map(id=>({coll:"branchLinks",id,fields:{group:"g1"}})),
 p("pb","b"),p("pc","c"),p("pd","d"),p("pb2","b",{name:"Other Sample",phone:"555-010-8765"}),
 p("pa2","a",{name:"Other Sample",phone:"555-010-8765"}),
 staff("desk","a","Front desk",["branchsearch"]),staff("doctor","a","Clinician",["branchrecords"]),staff("denied","a","Clinician"),staff("docb","b","Clinician",["branchrecords"]),staff("doctor2","a","Clinician",["branchrecords"]),staff("bad","a","Front desk",["branchrecords"]),
 rec("notes",{id:"signed",clinic:"b",patient:"pb",date:"2026-12-20",type:"Follow-up",status:"Signed",providerSignature:{name:"Fictional clinician"},signedBody:{date:"2026-12-20",provider:"Fictional clinician",type:"Follow-up",body:"Fictional signed note"}}),
 rec("notes",{id:"masked",clinic:"b",patient:"pb",masked:{reason:"Restricted"},status:"Signed",providerSignature:{name:"X"},signedBody:{body:"Not shared"}}),
 rec("notes",{id:"therapy",clinic:"b",patient:"pb",specialty:"Psychotherapy",status:"Signed",providerSignature:{name:"X"},signedBody:{body:"Not shared"}}),
 rec("notes",{id:"draft",clinic:"b",patient:"pb",status:"Draft",s:"Not shared"}),
 rec("orders",{id:"lab",clinic:"b",patient:"pb",status:"Completed",test:"Synthetic lab",results:[{reported:"2026-12-21",report:"Example result",items:[{test:"Example",value:"5",units:"mg"}]}]})
]);
const admin={kind:"admin",uid:"owner",role:"Administrator"},me=(id,clinic,role)=>({kind:"staff",uid:id,recordId:id,clinic,role}),desk=me("desk","a","Front desk"),doc=me("doctor","a","Clinician"),doc2=me("doctor2","a","Clinician"),docb=me("docb","b","Clinician"),denied=me("denied","a","Clinician"),bad=me("bad","a","Front desk");
const run=(m,act,b={},now=Date.now())=>sharedBranchApi(m,act,{clinic:m.clinic||"a",...b},now);
let alias;
test("group sharing disabled by default, org admin opt-in, approved participating clinics only",async()=>{
 assert.equal((await run(desk,"status")).enabled,false);
 await assert.rejects(run(desk,"search",{query:"Fictional"}),{status:403});
 await assert.rejects(run(desk,"settings",{save:true,enabled:true,participants:["a","b"],confirmed:true}),{status:403});
 await assert.rejects(run(admin,"settings",{save:true,enabled:true,participants:["a","c"],confirmed:true}),{status:400});
 await run(admin,"settings",{save:true,enabled:true,participants:["a","b"],confirmed:true});
 assert.equal((await run(desk,"status")).search,true);
 assert.equal((await run(doc,"status")).clinical,true);
 assert.equal((await run(denied,"status")).clinical,false);
 assert.equal((await run(bad,"status")).clinical,false);
 assert.equal((await run(admin,"status",{clinic:"d"})).enabled,false);
 await assert.rejects(run(denied,"search",{query:"Fictional"}),{status:403});
 await assert.rejects(run(desk,"search",{clinic:"b",query:"Fictional"}),{status:403});
 await assert.rejects(run({kind:"patient",uid:"pb",clinic:"b"},"status"),{status:403});
 const r=await run(desk,"search",{query:"Fictional"});assert.deepEqual(r.results.map(x=>x.id),["pb"]);assert.equal(r.results[0].phoneLast,"1234");assert.equal(r.results[0].medications,undefined);
});
test("identity verification and concurrent registration create one linked local alias without clinical copies",async()=>{
 const b={sourceClinic:"b",source:"pb",dob:"1980-01-01",phoneLast:"1234",confirmed:true};
 await assert.rejects(run(desk,"link",{...b,dob:"1980-01-02"}),{status:400});
 await assert.rejects(run(desk,"link",{...b,sourceClinic:"c",source:"pc"}),{status:403});
 const rs=await Promise.allSettled([run(desk,"link",b),run(desk,"link",b)]);
 const created=rs.filter(x=>x.status==="fulfilled"&&x.value.created);assert.equal(created.length,1);
 const result=created[0].value;alias=result.patient.id;assert.deepEqual(result.patient.medications,[]);assert.equal(result.patient.allergies,"Not documented");assert.deepEqual(result.patient.docs,[]);
 assert.equal((await run(desk,"link",b)).patient.id,alias);
 const x=await run(desk,"search",{query:"Fictional"});assert.equal(x.results.length,1);assert.equal(x.results[0].localPatient,alias);
 const second={sourceClinic:"b",source:"pb2",dob:"1980-01-01",phoneLast:"8765",confirmed:true};
 assert.deepEqual((await run(desk,"link",second)).candidates.map(x=>x.id),["pa2"]);
 assert.equal((await run(desk,"link",{...second,local:"pa2"})).created,false);
});
test("clinical access independently restricted; source history live, signed and safe",async()=>{
 await assert.rejects(run(desk,"history",{patient:alias}),{status:403});
 await assert.rejects(run(denied,"history",{patient:alias}),{status:403});
 await assert.rejects(run(bad,"history",{patient:alias}),{status:403});
 const r=await run(doc,"history",{patient:alias});assert.equal(r.locations.length,1);const d=r.locations[0];
 assert.equal(d.allergies,"Penicillin");assert.deepEqual(d.notes.map(x=>x.id),["signed"]);assert.equal(d.medications[0].name,"Example medication");assert.equal(d.results[0].report,"Example result");
 assert.equal((await run(doc,"note",{patient:alias,sourceClinic:"b",note:"signed"})).body,"Fictional signed note");
 for(const note of ["masked","therapy","draft"])await assert.rejects(run(doc,"note",{patient:alias,sourceClinic:"b",note}),{status:404});
 await store.commit([p("pb","b",{allergies:"Updated allergy"})]);assert.equal((await run(doc,"history",{patient:alias})).locations[0].allergies,"Updated allergy");
 assert.ok((await store.query("privacyAudit")).some(r=>r.action==="shared-branch-clinical-history"));
});
const taba="11111111-1111-4111-8111-111111111111",tabb="22222222-2222-4222-8222-222222222222";
test("presence alert expires and source notes remain read-only; same encounter locked atomically",async()=>{
 const now=Date.now();
 await run(docb,"presence",{patient:"pb",tab:tabb},now);
 assert.deepEqual((await run(doc,"presence",{patient:alias,tab:taba},now)).locations,["Branch B"]);
 assert.deepEqual((await run(denied,"presence",{patient:alias,tab:taba},now)).locations,[]);
 assert.deepEqual((await run(doc,"presence",{patient:alias,tab:taba},now+100000)).locations,[]);
 const n={id:"new-encounter",clinic:"a",patient:alias,status:"Draft",s:"Fictional first edit"};
 await saveRecords({...doc,sharedTab:taba},{upserts:[{coll:"notes",item:n}],deletes:[]});
 await assert.rejects(guardSharedEncounterWrite({...doc2,sharedTab:tabb},n,n),{status:409});
 await assert.rejects(saveRecords({...doc2,sharedTab:tabb},{upserts:[{coll:"notes",item:{...n,s:"Conflicting edit"}}],deletes:[]}),{status:409});
 await run(doc,"presence",{patient:alias,tab:taba,note:n.id,close:true});
 await saveRecords({...doc2,sharedTab:tabb},{upserts:[{coll:"notes",item:{...n,s:"Second editor after release"}}],deletes:[]});
});
test("disable immediately denies cross-branch reads and search; ordinary local records preserved",async()=>{
 await run(admin,"settings",{save:true,enabled:false,participants:["a","b"],confirmed:true});
 assert.equal((await run(doc,"chart",{patient:alias})).enabled,false);
 await assert.rejects(run(doc,"history",{patient:alias}),{status:403});
 assert.ok(await store.get("records","patients__"+alias));
 assert.ok(await store.get("records","patients__pb"));
});
