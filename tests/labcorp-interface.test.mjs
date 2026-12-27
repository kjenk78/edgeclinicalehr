import {test} from "node:test";
import assert from "node:assert/strict";
import {buildLabcorpTestOrder,parseLabcorpAck,labcorpResultCandidates} from "../lib/labcorp-interface.mjs";
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock"});
const {store}=await import("../lib/store.mjs"),{labcorpSetupApi}=await import("../lib/labcorp-setup.mjs"),{loadDb}=await import("../lib/api.mjs");
const admin={uid:"admin",kind:"admin",role:"Administrator"},sub={uid:"sub",kind:"staff",role:"Subadministrator",clinic:"clinic-a"};
const doc=(id,status)=>({coll:"records",id:"clinics__"+id,fields:{coll:"clinics",clinic:id,rid:id,patient:"",data:JSON.stringify({id,name:"Fictional",access:{status}})}});
await store.commit([doc("clinic-a","Active"),doc("clinic-b","Active"),doc("clinic-s","Suspended")]);
const get=(me=admin,clinic="clinic-a")=>labcorpSetupApi(me,"GET",new URLSearchParams({clinic}),null);
const fixture={clinic:"clinic-a",expected:"",accountNumber:"TEST0001",vendorId:"TEST",sendingApplication:"EDGE",sendingFacility:"SITE",receivingApplication:"LAB",receivingFacility:"TESTLAB",stage:"Request submitted"};
const post=(body,me=admin)=>labcorpSetupApi(me,"POST",null,body);
test("clinic-specific nonsecret Labcorp setup; credentials and unauthorized access rejected",async()=>{
 assert.equal((await get()).liveConnectionAvailable,false);assert.equal((await get()).accountNumber,"");
 await assert.rejects(get(sub),{status:403});await assert.rejects(get(admin,"clinic-s"),{status:403});await assert.rejects(post({...fixture,clientSecret:"never"}),{status:400});
 await assert.rejects(post({...fixture,accountNumber:"BAD"}),{status:400});await assert.rejects(post(fixture,sub),{status:403});
 const saved=await post(fixture);assert.equal(saved.accountNumber,"TEST0001");assert.equal(saved.stage,"Request submitted");
 assert.equal((await get(admin,"clinic-b")).accountNumber,"");assert.notEqual(saved.secretRef,(await get(admin,"clinic-b")).secretRef);
 assert.equal(JSON.stringify(await loadDb(admin)).includes("TEST0001"),false);
 await assert.rejects(post(fixture),{status:409});assert.equal((await get()).accountNumber,"TEST0001");
});
test("fictional HL7 ORM carries control ID; escaping and correlation are strict",()=>{
 const input={fictionalConfirmed:true,profile:fixture,control:"TEST-ID",patient:{id:"SYNTH-P",first:"Fake|Patient",last:"Example",dob:"19800101",sex:"F"},provider:{npi:"1111111112"},test:{code:"TEST",name:"Fictional panel"},date:"20261227140000"};
 const orm=buildLabcorpTestOrder(input);
 assert.match(orm,/^MSH\|\^~\\&\|EDGE\|SITE\|LAB\|TESTLAB\|20261227140000\|\|ORM\|TEST-ID\|T\|2\.3\r/);
 assert.match(orm,/Fake\\F\\Patient/);assert.match(orm,/ORC\|NW\|TEST-ID/);assert.ok(orm.includes("\rOBR|1|TEST-ID"));
 assert.throws(()=>buildLabcorpTestOrder({...input,fictionalConfirmed:false}));assert.throws(()=>buildLabcorpTestOrder({...input,patient:{...input.patient,first:"malformed\rMSH"}}));
 const ack=code=>"MSH|^~\\&|LAB|TESTLAB|EDGE|SITE|20261227140100||ACK|ACK1|T|2.3\rMSA|"+code+"|TEST-ID\r";
 assert.deepEqual(parseLabcorpAck(ack("AA"),"TEST-ID"),{code:"AA",correlated:true,accepted:true,needsReview:false});
 assert.equal(parseLabcorpAck(ack("AE"),"TEST-ID").accepted,false);assert.equal(parseLabcorpAck(ack("AR"),"TEST-ID").needsReview,true);assert.equal(parseLabcorpAck(ack("AA"),"OTHER").accepted,false);
});
test("result identity, multiple accessions, critical flag, corrected and duplicate review",()=>{
 const expected={control:"TEST-ID",account:"TEST0001",first:"Fake",last:"Example",dob:"1980-01-01",npi:"1111111112",testCodes:["TEST"]};
 const header={number:"ACC1",key:"ACC1.v1",reportStatus:"F",reportDateTime:"2026-12-27T14:00:00Z",orderingAccount:{number:"TEST0001"},patient:{firstName:"Fake",lastName:"Example",dob:expected.dob},provider:{npi:expected.npi},orderedItems:[{testCode:"TEST",performedItems:[{resultCode:"R1",resultName:"Fictional result",resultValue:"30",units:"mg/dL",referenceRangeLo:"65",referenceRangeHi:"99",interpretationCode:"LL",resultStatus:"F"}]}]};
 const r=labcorpResultCandidates({data:[header,{...header,number:"ACC2",key:"ACC2.v1",reportStatus:"P"},{...header,key:"ACC1.v2",reportStatus:"C"},{...header,key:"wrong",orderingAccount:{number:"TEST0002"}},header]},expected);
 assert.equal(r.matched.length,3);assert.equal(r.quarantined.length,2);assert.ok(r.matched[0].critical);assert.ok(r.matched[0].final);assert.equal(r.matched[1].final,false);assert.equal(r.matched[2].reportStatus,"C");assert.equal(r.attachedToChart,false);
 assert.equal(labcorpResultCandidates({data:[{...header,patient:{...header.patient,dob:"1990-01-01"}}]},expected).matched.length,0);
 assert.throws(()=>labcorpResultCandidates({data:{}},expected));
});
