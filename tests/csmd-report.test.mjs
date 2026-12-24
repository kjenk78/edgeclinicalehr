import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {csmdReportApi,daysSupply,splitName}=await import("../lib/csmd-report.mjs");
const C="csmd-clinic";
const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
const clinic={id:C,name:"Fictional Dispensing Clinic",address:"1 Main St, Mt Juliet, TN 37122",phone:"6155550100"};
const pat={id:"cp1",clinic:C,name:"Jane Q Doe",dob:"1980-01-02",sexAtBirth:"Female",phone:"6155550111",ins:"Self pay",addr:{line1:"2 Oak Ave",line2:"",city:"Lebanon",state:"TN",zip:"37087"}};
const disp=(id,extra={})=>({id,clinic:C,patient:"cp1",item:"phen",date:"2026-12-20",quantity:30,unit:"tablet",dose:"1 tab",route:"PO",frequency:"once daily",provider:"Keith Jenkins, DNP",name:"Phentermine",strength:"37.5 mg",void:null,...extra});
await store.commit([row("clinics",clinic),row("patients",pat),row("dispenses",disp("d1")),row("dispenses",disp("d2",{item:"sema"})),row("dispenses",disp("d3",{frequency:"as directed"})),
  row("providerCredentials",{id:"pc1",clinic:C,provider:"Keith Jenkins, DNP",npi:"1111111111",dea:[{number:"BJ1234567",state:"TN"}]}),
  {coll:"csmdCatalog",id:C+"_phen",fields:{clinic:C,item:"phen",schedule:"IV",ndc:"00591079401"}},
  {coll:"csmdCatalog",id:C+"_sema",fields:{clinic:C,item:"sema",schedule:"Noncontrolled",ndc:""}},
  {coll:"csmdSiteSetup",id:C,fields:{clinic:C,planned:"true",reportingState:"TN",dispenserType:"prescribing-dispenser",method:"sftp",dispenserName:"Fictional Dispensing Clinic",dea:"AB1234567",street:"1 Main St",street2:"",city:"Mt Juliet",locationState:"TN",zip:"37122",phone:"6155550100",contactName:"Pat Contact",contactEmail:"pat@example.invalid",contactPhone:"6155550100",ncpdp:"",chainSiteId:""}}]);
const admin={uid:"admin1",kind:"admin",role:"Administrator"};
test("helpers",()=>{assert.equal(daysSupply(30,"1 tab","once daily"),30);assert.equal(daysSupply(30,"2 tablets","daily"),15);assert.equal(daysSupply(4,"0.5 mL","weekly"),28);assert.equal(daysSupply(10,"1","as directed"),0);assert.deepEqual(splitName("Keith Jenkins, DNP, FNP-C"),{first:"Keith",middle:"",last:"Jenkins"})});
test("preview reports controlled dispenses only and flags missing days' supply",async()=>{
  const r=await csmdReportApi(admin,"POST","preview",{clinic:C,to:"2026-12-21"});
  assert.equal(r.records,1);assert.equal(r.zero,false);
  assert.equal(r.problems.length,1);assert.equal(r.problems[0].dispense,"d3");assert.ok(r.problems[0].missing.includes("Days' supply"));
  assert.match(r.file,/^TH\*4\.2A\*\d+\*01\*\*\d{8}\*\d{6}\*T\*\*~~IS\*/);
  assert.match(r.file,/DSP\*00\*D1\*20261220\*0\*20261220\*0\*01\*00591079401\*30\*30\*01/);
  assert.ok(!r.file.includes("D2"),"noncontrolled excluded");
  const segs=r.file.split("~").filter(Boolean);assert.equal(segs.at(-1).split("*")[2],String(segs.length));
  await csmdReportApi(admin,"POST","dayssupply",{clinic:C,dispense:"d3",days:10});
  const r2=await csmdReportApi(admin,"POST","preview",{clinic:C,to:"2026-12-21"});assert.equal(r2.records,2);assert.equal(r2.problems.length,0);
});
test("send without SFTP setup is logged as failed; test files don't count as reported",async()=>{
  await assert.rejects(csmdReportApi(admin,"POST","send",{clinic:C,to:"2026-12-21"}),{status:409});
  process.env.CSMD_REPORT_CLINIC=C;
  const r=await csmdReportApi(admin,"POST","send",{clinic:C,to:"2026-12-21"});
  assert.equal(r.status,"Failed");assert.match(r.error,/SFTP/);
  const st=await csmdReportApi(admin,"GET","status",null,new URLSearchParams({clinic:C}));
  assert.equal(st.logs[0].status,"Failed");assert.ok(st.pending.ready>=2);
  await assert.rejects(csmdReportApi(admin,"POST","send",{clinic:C,to:"2026-12-21",mode:"live"}),{status:409});
});
test("only clinic administrators",async()=>{
  await assert.rejects(csmdReportApi({uid:"n",kind:"staff",role:"Nurse",clinic:C},"GET","status",null,new URLSearchParams({clinic:C})),{status:403});
  await assert.rejects(csmdReportApi({uid:"s",kind:"staff",role:"Subadministrator",clinic:"other"},"GET","status",null,new URLSearchParams({clinic:C})),{status:403});
});
test("connection changes need the organization administrator and encryption",async()=>{
  await assert.rejects(csmdReportApi({uid:"s",kind:"staff",role:"Subadministrator",clinic:C},"POST","serverkey",{clinic:C,host:"sftp.example.invalid"}),{status:403});
  delete process.env.CSMD_CRED_KEY;
  await assert.rejects(csmdReportApi(admin,"POST","connect",{clinic:C,state:"TN",host:"sftp.example.invalid",port:22,user:"u1",password:"x",fingerprint:"0".repeat(32),dir:"/"}),/encryption/i);
  await assert.rejects(csmdReportApi(admin,"POST","connect",{clinic:C,state:"ZZ",host:"h.example",user:"u",password:"x",fingerprint:"0".repeat(32)}),{status:400});
  await assert.rejects(csmdReportApi(admin,"POST","golive",{clinic:C,confirm:"LIVE",start:"2026-12-01"}),{status:404});
});
