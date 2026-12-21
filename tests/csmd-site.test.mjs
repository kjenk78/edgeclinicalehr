import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {loadDb,saveRecords}=await import("../lib/api.mjs");
const {clinicIdentifiersApi}=await import("../lib/clinic-identifiers.mjs");
const {csmdSiteApi,csmdSiteSummary}=await import("../lib/csmd-site.mjs");
const {csmdApi,buildTestFile}=await import("../lib/csmd.mjs");
const admin={uid:"owner",kind:"admin",role:"Administrator"};
const staff={uid:"staff",kind:"staff",role:"Subadministrator",clinic:"c1",recordId:"s1"};
const patient={uid:"patient",kind:"patient",role:"Patient",clinic:"c1",recordId:"p1"};
const clinic={id:"c1",name:"Example Fictional Clinic",address:"10 Fictional Street, Suite 2, Nashville, TN 37201",phone:"+1 (866) 300-4213"};
const row=(coll, item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:"",data:JSON.stringify(item)}});
await store.commit([row("clinics",clinic),row("clinics",{id:"c2",name:"Other Fictional Clinic",address:"Unstructured address"}),row("clinics",{id:"c3",access:{status:"Suspended"}}),row("staff",{id:"s1",clinic:"c1",role:"Subadministrator"}),row("patients",{id:"p1",clinic:"c1"})]);
const ids=(body)=>clinicIdentifiersApi(admin,"POST",null,{clinic:"c1",npi:"0123456789",licenseNumber:"FICTIONAL-LICENSE",...body});
const get=(action="setup",clinic="c1",me=admin,query={})=>csmdSiteApi(me,"GET",action,new URLSearchParams({clinic,...query}));
const post=(action,body,me=admin,clinic="c1")=>csmdSiteApi(me,"POST",action,null,{clinic,...body});
await ids({tin:"12-3456789"});
let version1="",version2="";
const secret="ZZ0000000";
const sample=(size=0)=>Buffer.concat([Buffer.from("%PDF-1.4\nFictional DEA certificate\n"),Buffer.alloc(size,65)]).toString("base64");
const cert=(content=sample(),filename="DEA-FICTIONAL.pdf",mime="application/pdf")=>({filename,mime,content});
test("clinic details prepopulate by site, excluding tax ID and unrelated provider DEA",async()=>{
  const a=await get(),b=await get("setup","c2");
  assert.equal(a.source.name,clinic.name);assert.equal(a.source.npi,"0123456789");assert.equal(a.source.licenseNumber,"FICTIONAL-LICENSE");
  assert.equal(a.profile.street,"10 Fictional Street");assert.equal(a.profile.street2,"Suite 2");assert.equal(a.profile.city,"Nashville");assert.equal(a.profile.locationState,"TN");assert.equal(a.profile.zip,"37201");assert.equal(a.profile.phone,"8663004213");
  assert.equal(a.profile.dea,"");assert.equal(a.profile.dispenserName,"");assert.equal(a.profile.contactName,"");assert.equal(a.profile.planned,false);assert.equal(a.liveTransmission,false);
  assert.equal(b.source.npi,"");assert.equal(b.profile.city,"");assert.equal(b.profile.locationState,"");
  assert.ok(!Object.hasOwn(a.source,"tin"));assert.ok(!Object.hasOwn(a.profile,"tin"));
});
test("TIN optional, formatted, private, backward compatible and validated",async()=>{
  const url=new URLSearchParams({clinic:"c1"});
  assert.equal((await clinicIdentifiersApi(admin,"GET",url)).tin,"123456789");
  await ids({});assert.equal((await clinicIdentifiersApi(admin,"GET",url)).tin,"123456789");
  for(const tin of ["1234","1234567890",123456789,"XX-1234567"])await assert.rejects(ids({tin}),{status:400});
  await assert.rejects(clinicIdentifiersApi(staff,"GET",url),{status:403});
  await ids({tin:"98-7654321"});
  assert.equal((await clinicIdentifiersApi(admin,"GET",url)).tin,"987654321");
  assert.ok(!JSON.stringify(await get()).includes("987654321"));
});
test("only organization admins can read or write setup and files; suspension enforced",async()=>{
  for(const me of [staff,patient,{...staff,role:"Administrator"},null]){
    await assert.rejects(get("setup","c1",me),{status:403});
    await assert.rejects(post("setup",{},me),{status:403});
    await assert.rejects(post("certificate",cert(),me),{status:403});
    await assert.rejects(get("certificate","c1",me,{version:"fake"}),{status:403});
  }
  await assert.rejects(get("setup","c3"),{status:403});
  await assert.rejects(post("certificate",cert(),admin,"c3"),{status:403});
  await assert.rejects(get("setup","missing"),{status:404});
});
test("local setup can be saved incomplete; no production switch, no automatic registration",async()=>{
  const a=await get(),base={...a.profile,sourceRevision:a.sourceRevision,planned:true};
  const pending=await post("setup",base);
  assert.equal(pending.summary.status,"Setup incomplete");
  assert.ok(pending.summary.missing.includes("Dispensing DEA number"));
  const p={...base,dispenserType:"prescribing-dispenser",dispenserName:"Fictional Prescriber NP",dea:secret,contactName:"Fictional Contact",contactEmail:"contact@example.invalid",method:"sftp"};
  const complete=await post("setup",p);
  assert.deepEqual(complete.summary.missing,[]);
  assert.equal(complete.summary.certificateOnFile,false);
  assert.equal(complete.summary.status,"Local setup recorded — state approval pending");
  await assert.rejects(post("setup",{...p,reportingState:"KY"}),{status:400});
  await assert.rejects(post("setup",{...p,dea:"INVALID"}),{status:400});
  await assert.rejects(post("setup",{...p,liveTransmission:true}),{status:400});
  await assert.rejects(post("send",{}),{status:404});
  assert.equal((await get()).profile.dea,secret);
  assert.equal((await get("setup","c2")).profile.dea,"");
});
test("certificate uploaded, private download integrity, preserved replacements and chunked file",async()=>{
  const one=await post("certificate",cert());version1=one.document.id;
  const large=sample(800000);
  const two=await post("certificate",cert(large,"DEA-NEW.pdf"));version2=two.document.id;
  const list=(await get()).certificates;
  assert.equal(list.length,2);
  assert.ok(list.every(x=>!Object.hasOwn(x,"content")));
  assert.equal((await get("certificate","c1",admin,{version:version1})).content,sample());
  assert.equal((await get("certificate","c1",admin,{version:version2})).content,large);
  await assert.rejects(get("certificate","c2",admin,{version:version1}),{status:404});
  await assert.rejects(get("certificate","c1",staff,{version:version1}),{status:403});
  await assert.rejects(post("certificate",cert(Buffer.from("<script>").toString("base64"))),{status:400});
  await assert.rejects(post("certificate",cert(sample(),"../bad.pdf")),{status:400});
  await assert.rejects(post("certificate",cert(sample(),"bad.svg","image/svg+xml")),{status:400});
  await assert.rejects(post("certificate",cert(sample(4*1024*1024))),{status:400});
  assert.equal((await get()).summary.status,"Local setup recorded — state approval pending");
  assert.equal((await get()).summary.liveTransmission,false);
});
test("site changes are flagged, stale updates rejected, inventory queue sees status only",async()=>{
  const old=await get();
  await store.commit([row("clinics",{...clinic,phone:"6155550100"})]);
  const fresh=await get();assert.equal(fresh.summary.needsReview,true);assert.equal(fresh.source.phone,"6155550100");
  await assert.rejects(post("setup",{...old.profile,sourceRevision:old.sourceRevision}),{status:409});
  assert.equal((await post("setup",{...fresh.profile,phone:fresh.source.phone,sourceRevision:fresh.sourceRevision})).summary.needsReview,false);
  const summary=await csmdSiteSummary("c1");assert.equal(summary.liveTransmission,false);assert.ok(!JSON.stringify(summary).includes(secret));
  const q=await csmdApi(staff,"GET","status",new URLSearchParams({clinic:"c1",date:"2026-12-20"}));
  assert.equal(q.siteSetup.status,"Local setup recorded — state approval pending");
  assert.ok(!JSON.stringify(q).includes(secret));
  assert.ok(!JSON.stringify(q).includes("DEA-FICTIONAL.pdf"));
  assert.ok(!buildTestFile("dispense").content.includes(secret));
});
test("private TIN, reporting and attachments absent from generic session and record exports",async()=>{
  for (const me of [admin,staff,patient]) {
    const json=JSON.stringify(await loadDb(me));
    for(const v of ["987654321",secret,"FICTIONAL-LICENSE","DEA-FICTIONAL.pdf","contact@example.invalid","csmdSiteSetup","csmdSiteCertificateParts"])assert.ok(!json.includes(v),v);
  }
  for(const coll of ["csmdSiteSetup","csmdSiteCertificates","csmdSiteCertificateParts"]){
    await assert.rejects(saveRecords(admin,{upserts:[{coll,item:{id:"bogus",clinic:"c1"}}]}),{status:400});
  }
  const html=readFileSync(new URL("../dist/workspace.html",import.meta.url),"utf8");
  assert.ok(html.includes('form[data-form="csmdsitesetup"]){display:none!important}'));
  assert.ok(html.includes('csmdSiteButton(c)'));
  assert.ok(html.includes('name="planned"'));
});
