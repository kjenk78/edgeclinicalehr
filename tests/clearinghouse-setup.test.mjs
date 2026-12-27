import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {validNpi,parseAddress,cleanSetup,setupReadiness,payerRoutes}=await import("../lib/clearinghouse-setup.mjs");
const {clearinghouseWorkspaceApi:api}=await import("../lib/clearinghouse-workspace-api.mjs");
const {store}=await import("../lib/store.mjs");
const row=(coll,item,clinic=item.clinic)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic,patient:"",data:JSON.stringify(item)}});
const owner={kind:"admin",role:"Administrator",uid:"owner",email:"owner@example.invalid"},billing={kind:"staff",role:"Billing",uid:"bill",clinic:"c1",name:"Fictional Biller"};
const get=(me=owner,clinic="c1")=>api(me,"GET","setup",new URLSearchParams({clinic}));
const post=(me,body)=>api(me,"POST","setup",null,{clinic:"c1",...body});
const full={entity:"Organization",taxIdType:"EIN",legalName:"Fictional Clinic LLC",dba:"",npi:"1234567893",taxonomy:"363lf0000x",taxId:"123456789",phone:"(615) 555-0100",line1:"123 Fake Street",line2:"",city:"Nashville",state:"TN",zip:"372011234",contactName:"Pat Fictional",contactPhone:"615-555-0101",contactEmail:"billing@example.invalid",signerName:"Kim Fictional",signerTitle:"Owner",signerEmail:"",customerId:"",submitterId:"",receiverId:""};
const routes=async()=>(await store.query("clearinghouseRoutes",[["clinic","c1"]])).sort((a,b)=>a.transaction.localeCompare(b.transaction));
await store.commit([
  row("clinics",{id:"c1",name:"Fictional Clinic",address:"123 Fake Street, Suite 4, Nashville, TN 37201",phone:"6155550100"},"c1"),row("clinics",{id:"c2",name:"Other"},"c2"),
  row("providerCredentials",{id:"pc1",clinic:"c1",provider:"Test Provider",npi:"1234567893",active:true}),row("providerCredentials",{id:"pc2",clinic:"c1",provider:"Past Provider",npi:"",active:false}),
  row("payers",{id:"py1",clinic:"c1",name:"Test Payer",active:true,payerIdP:"TEST1",submit:"Electronic",forms:"CMS-1500",edi:"Pending",era:"Not started"}),
  {coll:"clinicIdentifiers",id:"c1",fields:{clinic:"c1",npi:"1234567893",ein:"12-3456789",licenseNumber:"KEEP"}}]);

test("NPI check digit, address splitting and field checks",()=>{
  assert.equal(validNpi("1234567893"),true);for(const bad of ["1234567890","123456789","",null])assert.equal(validNpi(bad),false);
  assert.deepEqual(parseAddress("9 Oak Ave, Franklin, tn 37064-1234"),{line1:"9 Oak Ave",line2:"",city:"Franklin",state:"TN",zip:"37064-1234"});
  for(const bad of ["","Nashville","1 A St, Nashville, ZZ 37201"])assert.equal(parseAddress(bad),null);
  const {values,errors}=cleanSetup(full);assert.deepEqual(errors,{});assert.equal(values.taxId,"12-3456789");assert.equal(values.zip,"37201-1234");assert.equal(values.taxonomy,"363LF0000X");
  const e=cleanSetup({...full,npi:"1234567890",taxId:"12",line1:"PO Box 9",contactEmail:"nope",phone:"1",state:"ZZ",zip:"1",taxonomy:"x"}).errors;
  assert.deepEqual(Object.keys(e).sort(),["contactEmail","line1","npi","phone","state","taxId","taxonomy","zip"]);
  assert.ok(cleanSetup({...full,apiSecret:"x"}).errors.form);assert.deepEqual(cleanSetup({}).errors,{});
});
test("a new clinic is filled in from existing settings, but nothing counts until it is saved",async()=>{
  const s=await get();
  assert.equal(s.values.legalName,"Fictional Clinic");assert.equal(s.values.line2,"Suite 4");assert.equal(s.values.npi,"1234567893");assert.equal(s.values.taxId,"12-3456789");
  assert.equal(s.sources.npi,"Clinic identifiers");assert.equal(s.sources.city,"Clinic settings");assert.deepEqual(s.providers.map(p=>p.id),["pc1"]);
  assert.equal(s.readiness.steps[0].complete,false);assert.ok(s.readiness.steps[0].missing.includes("billing NPI"));
  const b=await get(billing);assert.equal(b.values.npi,"");assert.equal(b.values.taxId,"");assert.equal(b.identifiersOnFile,true);assert.equal(JSON.stringify(b).includes("12-3456789"),false);
});
test("only billing staff and administrators of that clinic can open or save it",async()=>{
  for(const role of ["Nurse","Front desk","Clinician","Supervisor"])await assert.rejects(get({...billing,role}),{status:403});
  await assert.rejects(get(billing,"c2"),{status:404});
  await assert.rejects(post(billing,{rev:"",vendor:"availity",values:full,providers:{}}),{status:403});
  await assert.rejects(post(owner,{rev:"",vendor:"other",values:full,providers:{}}),{status:400});
  await assert.rejects(post(owner,{rev:"",vendor:null,values:full,providers:{nope:""}}),{status:400});
  const bad=await post(owner,{rev:"",vendor:"availity",values:{...full,npi:"1111111111"},providers:{pc1:"bad"}});
  assert.equal(bad.saved,false);assert.deepEqual(Object.keys(bad.errors).sort(),["npi","provider_pc1"]);assert.equal((await get()).rev,"");assert.equal((await routes()).length,0);
});
test("saving completes the clinic's part, creates payer connections and keeps other billing details",async()=>{
  await store.commit([row("billingProfiles",{id:"bp-c1",clinic:"c1",ptan:"KEEP-PTAN",providers:{pc1:{ptan:"P1"}},updatedAt:"r1"})]);
  await assert.rejects(post(owner,{rev:"",vendor:"availity",values:full,providers:{}}),{status:409});
  let r=await post(owner,{rev:"r1",vendor:"availity",values:full,providers:{pc1:"363lf0000x"}});
  assert.equal(r.saved,true);assert.equal(r.billingProfile.ptan,"KEEP-PTAN");assert.deepEqual(r.billingProfile.providers.pc1,{ptan:"P1",taxonomy:"363LF0000X"});
  assert.equal(r.setup.readiness.detailsReady,true);assert.equal(r.setup.readiness.clinicReady,false);assert.equal(r.setup.readiness.liveConnectionAvailable,false);assert.equal(r.setup.vendor,"availity");assert.deepEqual(r.setup.sources,{});
  assert.deepEqual((await routes()).map(x=>[x.transaction,x.enrollment]),[["270/271","Not started"],["276/277","Not started"],["835","Not started"],["837P","Pending"]]);
  assert.equal((await store.get("clinicIdentifiers","c1")).licenseNumber,"KEEP");
  // A manual connection stays as entered; the others follow the payer list.
  await api(owner,"POST","route",null,{clinic:"c1",payer:"py1",transaction:"270/271",externalPayerId:"MANUAL",enrollment:"Approved"});
  await store.commit([row("payers",{id:"py1",clinic:"c1",name:"Test Payer",active:true,payerIdP:"TEST1",submit:"Electronic",forms:"CMS-1500",edi:"Approved",era:"Pending"})]);
  r=await post(owner,{rev:r.setup.rev,vendor:"availity",values:{...full,customerId:"111",submitterId:"222",receiverId:"333"},providers:{}});
  assert.equal(r.setup.readiness.clinicReady,true);assert.equal(r.setup.readiness.liveConnectionAvailable,false);
  assert.deepEqual((await routes()).map(x=>[x.transaction,x.externalPayerId,x.enrollment]),[["270/271","MANUAL","Approved"],["276/277","TEST1","Not started"],["835","TEST1","Pending"],["837P","TEST1","Approved"]]);
  const staff=await post(billing,{rev:r.setup.rev,vendor:"availity",values:{...r.setup.values,contactName:"New Contact"},providers:{}});assert.equal(staff.billingProfile.ediContact,"New Contact");
});
test("blank clinic identifiers are filled once; SSNs are never copied there",async()=>{
  await store.commit([{coll:"clinicIdentifiers",id:"c2",fields:{clinic:"c2",npi:"",ein:"",licenseNumber:""}}]);
  await api(owner,"POST","setup",null,{clinic:"c2",rev:"",vendor:null,values:{...full,taxIdType:"SSN"},providers:{}});
  const ids=await store.get("clinicIdentifiers","c2");assert.equal(ids.npi,"1234567893");assert.equal(ids.ein,"");
});
test("paper and inactive payers get no electronic connection",()=>{
  assert.deepEqual(payerRoutes({payerIdP:"A",submit:"Paper"}),[]);assert.deepEqual(payerRoutes({payerIdP:"A",active:false}),[]);assert.deepEqual(payerRoutes({payerIdP:""}),[]);
  assert.ok(payerRoutes({payerIdP:"A",forms:"CMS-1500 and UB-04"}).some(x=>x.transaction==="837I"));
  assert.equal(setupReadiness({values:cleanSetup(full).values,vendor:null,providers:[],payers:[]}).detailsReady,false);
});

test("Claim.MD vendor setup never copies existing Availity payer IDs or approvals",async()=>{
 let prior=await get();const existing=await routes();
 const r=await post(owner,{rev:prior.rev,vendor:"claimmd",values:prior.values,providers:{}});
 assert.equal(r.saved,true);assert.equal(r.billingProfile.clearinghouse,"Claim.MD");
 assert.equal(r.setup.vendor,"claimmd");assert.equal(r.setup.payers[0].payerId,"");
 assert.equal(r.setup.readiness.steps.find(s=>s.id==="payers").complete,false);
 assert.deepEqual(await routes(),existing);
 await api(owner,"POST","route",null,{clinic:"c1",payer:"py1",transaction:"837P",externalPayerId:"CMD-TEST",enrollment:"Approved"});
 prior=await get();assert.equal(prior.payers[0].payerId,"CMD-TEST");
 assert.equal(prior.readiness.liveConnectionAvailable,false);
});
