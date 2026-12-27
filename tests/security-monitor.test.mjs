import {test} from "node:test";
import assert from "node:assert/strict";
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"owner@example.invalid"});
for(const k of ["SMTP_HOST","SMTP_USER","SMTP_PASS"])delete process.env[k];
const {store}=await import("../lib/store.mjs"),{mockMail}=await import("../lib/mailer.mjs"),{countryOf,isForeign,countryListDate,parse,useCountryData}=await import("../lib/country.mjs"),{build}=await import("../scripts/update-country-data.mjs");
const M=await import("../lib/security-monitor.mjs"),{noteSignIn,noteFailure,noteChart,noteActivity,noteBlocked,requireCountry,reviewDay,runDaily,securityApi,mayView}=M;
const row=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:x.clinic||x.id,patient:coll==="patients"?x.id:"",data:JSON.stringify(x)}});
const st=(id,name,role,clinic="c1")=>row("staff",{id,clinic,name,role,access:{status:"Active"}}),pt=(id,name,clinic="c1")=>row("patients",{id,clinic,name});
await store.commit([row("clinics",{id:"c1",name:"North Clinic"}),row("clinics",{id:"c2",name:"South Clinic"}),st("s1","Nora Fieldstone, RN","Nurse"),st("s2","Dana Marsh","Subadministrator"),st("s3","Omar Vance","Front desk","c2"),st("s4","Sue Otherly","Subadministrator","c2"),pt("p1","Private Patient"),pt("p2","Lee Fieldstone"),pt("p3","Dana Q Marsh"),pt("p9","Other Clinicperson","c2"),
 {coll:"users",id:"u1",fields:{email:"nora@example.invalid",kind:"staff",clinic:"c1",recordId:"s1"}},{coll:"users",id:"u3",fields:{email:"omar@example.invalid",kind:"staff",clinic:"c2",recordId:"s3"}},{coll:"users",id:"up",fields:{email:"pat@example.invalid",kind:"patient",clinic:"c1",recordId:"p1"}}]);
const owner={kind:"admin",role:"Administrator",uid:"o",email:"owner@example.invalid"},nora={kind:"staff",role:"Nurse",uid:"u1",email:"nora@example.invalid",clinic:"c1",recordId:"s1",name:"Nora Fieldstone, RN",authTime:1},sub={kind:"staff",role:"Subadministrator",uid:"u2",clinic:"c1",recordId:"s2",name:"Dana Marsh"},omar={kind:"staff",role:"Front desk",uid:"u3",email:"omar@example.invalid",clinic:"c2",recordId:"s3",name:"Omar Vance",authTime:1};
const US="18.9.22.69",US2="17.0.0.1",JP="133.11.0.1",DE="141.30.0.1",T=Date.parse("2026-12-28T18:00:00Z"),MIN=60000,DAY="2026-12-28"; // noon Central
const flags=async r=>(await store.query("securityFlags",[])).filter(f=>!r||f.rule===r),get=(me,clinic="all")=>securityApi(me,"GET","status",new URLSearchParams({clinic}),null),save=async(b,me=owner)=>securityApi(me,"POST","settings",null,{clinic:"all",expected:(await get(owner)).settings.updatedAt,...b});
const mail=()=>mockMail.splice(0);
test("the stored country list places well-known addresses and handles gaps",()=>{
  for(const [ip,c] of [[US,"US"],["8.8.8.8","US"],[JP,"JP"],[DE,"DE"],["2001:200::1","JP"],["10.0.0.1",""],["127.0.0.1",""],["",""],["junk",""]])assert.equal(countryOf(ip),c,ip);
  assert.equal(isForeign("PR"),false);assert.equal(isForeign(""),false);assert.equal(isForeign("DE"),true);assert.match(countryListDate(),/^20\d\d-\d\d-\d\d$/);
  const d=parse(build([["16777216","16777471","AU"],["16777728","16777983","US"]],[["42540488320432167789079031612388147200","42540488320433376714898646241562853375","JP"]],"2026-01-01"));useCountryData(d);assert.deepEqual(["0.0.0.1","1.0.0.9","1.0.1.9","1.0.2.9","1.0.3.0"].map(countryOf),["","AU","","US",""]);useCountryData(undefined);assert.equal(countryOf(US),"US");
});
test("foreign sign-ins alert once right away, unless travel is approved; new places wait for the report",async()=>{
  await noteSignIn(nora,US,T);assert.equal((await flags()).length,0,"the first place is the starting point");
  await noteSignIn(nora,US,T+MIN);assert.equal((await store.query("securityEvents",[["kind","signin"]])).length,1,"page reloads aren't new sign-ins");
  await noteSignIn({...nora,authTime:2},US2,T+2*MIN);assert.equal((await flags("place"))[0].level,"review");assert.equal(mail().length,0);
  await noteSignIn({...nora,authTime:3},DE,T+3*MIN);await noteSignIn({...nora,authTime:4},DE,T+4*MIN);const f=await flags("foreign");assert.equal(f.length,1);assert.match(f[0].detail,/Nora Fieldstone, RN \(Nurse\).*Germany/);
  let m=mail();assert.deepEqual(m.map(x=>x.to),["owner@example.invalid"]);assert.match(m[0].subject,/^Urgent/);
  await save({travel:[{staff:"s3",from:DAY,to:DAY}]});await noteSignIn(omar,JP,T);assert.equal((await flags("foreign")).length,1);await noteSignIn(owner,JP,T);assert.equal((await flags("foreign")).length,2,"the administrator is flagged too");mail();
  await noteSignIn({kind:"patient",uid:"up"},JP,T);assert.equal((await store.query("securityEvents",[["uid","up"]])).length,0,"patients aren't tracked");
});
test("back-to-back failures, several accounts, and a success after failures",async()=>{
  const ip="18.1.1.1";for(let i=0;i<4;i++)await noteFailure({email:"nora@example.invalid"},ip,T+i*1000);assert.equal((await flags("rapid")).length,0);
  await noteFailure({email:"NORA@example.invalid ",password:"never"},ip,T+5000);const r=await flags("rapid");assert.equal(r.length,1);assert.equal(r[0].level,"urgent");assert.match(r[0].detail,/5 failed attempts within 10 minutes from 18\.1\.1\.1/);assert.deepEqual(JSON.parse(r[0].clinics),["c1"]);
  assert.equal(JSON.stringify(await store.query("securityEvents",[["kind","failed"]])).includes("nora@"),false,"typed emails aren't stored");assert.equal(JSON.stringify(await store.query("securityEvents",[])).includes("never"),false);
  await noteSignIn({...nora,authTime:9},ip,T+60000);assert.equal((await flags("guessed"))[0].level,"urgent");
  const other="18.2.2.2";for(const e of ["omar@example.invalid","owner@example.invalid","x@example.invalid","pat@example.invalid"])await noteFailure({email:e},other,T);assert.equal((await flags("many")).length,1);
  const show=async s=>(await get(owner,s)).flags.find(f=>/several accounts/.test(f.title)).detail,all=await show("all");assert.match(all,/4 different accounts/);assert.match(all,/Omar Vance/);assert.match(all,/a patient portal account/);assert.equal(/pat@|x@example/.test(all),false);assert.equal(/Omar|administrator/.test(await show("c1")),false,"a clinic sees only its own people");assert.match(await show("c2"),/at this clinic: Omar Vance\./);
  for(let i=0;i<5;i++)await noteFailure({email:"pat@example.invalid"},"18.3.3.3",T);assert.equal((await flags("rapid")).find(f=>/18\.3\.3\.3/.test(f.detail)).level,"review","one patient mistyping isn't urgent");
  for(let i=0;i<5;i++)await noteFailure({email:"omar@example.invalid"},"18.4."+i+".4",T);assert.equal((await flags("spread")).length,1);
  const n=(await store.query("securityEvents",[["kind","failed"]])).length;for(let i=0;i<80;i++)await noteFailure({email:"z"+i+"@example.invalid"},"18.9.9.9",T);assert.equal((await store.query("securityEvents",[["kind","failed"]])).length,n+60,"capped per address");await noteFailure({email:"bad"},ip,T);await noteFailure(null,ip,T);mail();
});
test("charts are logged once a day; coworkers and relatives are pointed out without naming the patient",async()=>{
  await noteChart(nora,{patient:"p1"},US,T);await noteChart(nora,{patient:"p1"},US,T);assert.equal((await store.query("securityEvents",[["kind","chart"]])).length,1);assert.equal((await flags("related")).length,0);
  await noteChart(nora,{patient:"p2"},US,T);await noteChart(nora,{patient:"p3"},US,T);const f=await flags("related");assert.deepEqual(f.map(x=>x.title).sort(),["Opened a chart with the same last name","Opened a coworker\u2019s chart"].sort());assert.equal(f.some(x=>/Lee|Dana/.test(x.detail)),false);
  await assert.rejects(noteChart(nora,{patient:"p9"},US,T),{status:404});await assert.rejects(noteChart({kind:"patient",uid:"x"},{patient:"p1"},US,T),{status:403});
});
test("a full export alerts right away; ordinary entries are only counted",async()=>{
  await noteActivity(owner,"c1","Authorized migration export: universal (3 patients, 2 documents/files)",US,"a1",T);await noteActivity(nora,"c1","Chart printed (Face sheet)",US,"a2",T);await noteActivity(nora,"c1","Encounter saved",US,"a3",T);
  assert.equal((await flags("bulk")).length,1);assert.equal(mail().length,1);assert.equal((await store.query("securityEvents",[["kind","print"]])).length,1);
});
test("daily review finds volume, late activity and repeated blocks, and reports go to the right people",async()=>{
  for(let i=0;i<25;i++)await store.commit([pt("q"+i,"Fict Person"+i)]);await save({rules:{chartLimit:20},recipients:[{email:"Manager@Example.invalid",name:"Manager",scope:"all",urgent:false},{email:"north@example.invalid",name:"North",scope:"c1",urgent:true},{email:"south@example.invalid",name:"South",scope:"c2",urgent:true}]});
  for(let i=0;i<25;i++)await noteChart(nora,{patient:"q"+i},US,T);await noteSignIn({...omar,authTime:7},US,Date.parse("2026-12-29T05:30:00Z"));for(let i=0;i<3;i++)await noteBlocked(omar,US,"location",T+i*11*MIN);mail();
  await store.commit([{coll:"securityReports",id:"start",fields:{day:DAY}}]);assert.deepEqual(await runDaily(true,Date.parse("2026-12-29T12:30:00Z")),{waiting:true},"not before 7 Central");assert.deepEqual((await runDaily(true,Date.parse("2026-12-29T14:00:00Z"))).done,[DAY]);
  for(const r of ["charts","late","blocked"])assert.equal((await flags(r)).length,1,r);
  const m=mail().filter(x=>/^Daily/.test(x.subject)),to=e=>m.find(x=>x.to===e);assert.deepEqual(m.map(x=>x.to).sort(),["manager@example.invalid","north@example.invalid","owner@example.invalid","south@example.invalid"]);
  assert.match(to("north@example.invalid").text,/North Clinic/);assert.equal(/Omar|South/.test(to("north@example.invalid").text),false);assert.equal(/Omar Vance/.test(to("south@example.invalid").text),false);
  assert.match(to("owner@example.invalid").text,/Omar Vance/);
  assert.match(to("owner@example.invalid").text,/Sign-ins:/);
  for(const address of ["manager@example.invalid","north@example.invalid","south@example.invalid"]){const out=to(address);assert.doesNotMatch(out.text,/Sign-ins:|Failed sign-ins:|Blocked sign-ins:|Access and permission changes:|outside the US|Back-to-back failed|Repeated blocked|Activity outside usual hours|different accounts were tried/);assert.doesNotMatch(out.html,/Sign-ins|Failed sign-ins|Access and permission changes|Back-to-back failed|Repeated blocked/);assert.match(out.text,/Charts opened:/);}assert.equal(/Nora/.test(to("south@example.invalid").text),false);
  for(const x of m)for(const n of ["Private Patient","Lee Fieldstone","Fict Person","pat@example"])assert.equal((x.text+x.html).includes(n),false,n+" must not be emailed");
  assert.deepEqual((await runDaily(true,Date.parse("2026-12-29T15:00:00Z"))).done,[]);assert.equal(mail().length,0,"sent once");
  await noteSignIn({...omar,authTime:20,recordId:"s9"},DE,Date.parse("2026-12-29T18:00:00Z"));assert.deepEqual(mail().map(x=>x.to).sort(),["owner@example.invalid"],"login alerts remain organization-admin only");
});
test("clinic view: administrator only, until a subadministrator is approved by name",async()=>{
  for(const me of [sub,nora,{...nora,role:"Clinician"},{kind:"patient",uid:"p",clinic:"c1"}]){await assert.rejects(get(me,"c1"),{status:403});await assert.rejects(get(me),{status:403})}assert.equal(await mayView(sub),false);
  await assert.rejects(save({clinic:"c1",viewers:["s1"]}),{status:400},"a nurse can't be approved");await assert.rejects(save({clinic:"c1",viewers:["s4"]}),{status:400},"another clinic's subadministrator");
  await save({clinic:"c1",viewers:["s2"],rules:{chartLimit:300}});assert.equal(await mayView(sub),true);
  await noteSignIn({...sub,authTime:1},DE,T);mail();const v=await get(sub,"c1");assert.equal(v.admin,false);assert.equal(v.settings,undefined);assert.equal(v.owner,undefined);assert.ok(v.flags.length);assert.ok(v.flags.every(f=>f.clinics.includes("c1")));assert.deepEqual(v.signins,[]);assert.ok(v.today.every(([name])=>!/sign-ins|access and permission/i.test(name)));assert.ok(v.week.every(([name])=>!/sign-ins|access and permission/i.test(name)));assert.ok(v.flags.every(f=>/chart|records/i.test(f.title)));assert.equal(v.flags.some(f=>/Dana Marsh \(/.test(f.detail)),false,"items about themselves go to the administrator");assert.ok((await get(owner,"c1")).flags.some(f=>/Dana Marsh \(/.test(f.detail)));
  await assert.rejects(get(sub),{status:403});await assert.rejects(get(sub,"c2"),{status:403});for(const a of ["settings","review","sample"])await assert.rejects(securityApi(sub,"POST",a,null,{clinic:"c1",viewers:["s2"],id:v.flags[0].id,status:"reviewed"}),{status:403});
  await assert.rejects(get({...sub,role:"Nurse"},"c1"),{status:403},"approval ends with the role");await save({clinic:"c1",viewers:[],rules:{}});await assert.rejects(get(sub,"c1"),{status:403});
});
test("review notes, setting checks and the foreign block",async()=>{
  const id=(await get(owner)).flags[0].id;await securityApi(owner,"POST","review",null,{id,status:"reviewed",note:"Spoke with them"});const f=(await get(owner)).flags.find(x=>x.id===id);assert.equal(f.status,"reviewed");assert.equal(f.note,"Spoke with them");
  for(const b of [{recipients:[{email:"nope"}]},{recipients:[{email:"a@b.co\r\nBcc: x@y.co"}]},{recipients:[{email:"a@b.co",scope:"zz"}]},{recipients:[{email:"a@b.co"},{email:"A@b.co"}]},{rules:{failedLimit:1}},{rules:{hoursStart:20,hoursEnd:8}},{travel:[{staff:"zz",from:DAY,to:DAY}]},{travel:[{staff:"s1",from:DAY,to:"2026-12-01"}]}])await assert.rejects(save(b),{status:400},JSON.stringify(b));
  await assert.rejects(securityApi(owner,"POST","settings",null,{clinic:"all",expected:"old",rules:{}}),{status:409});
  await requireCountry(nora,DE);await save({clinic:"c1",viewers:[],rules:{blockForeign:true}});await assert.rejects(requireCountry(nora,DE),{status:403});await requireCountry(nora,US);await requireCountry(nora,"10.0.0.1");await requireCountry(omar,DE);await requireCountry(owner,DE);
});
test("even whole-system email preferences do not give a subadministrator login alerts",async()=>{
  await store.commit([{coll:"users",id:"u2",fields:{email:"sub@example.invalid",kind:"staff",role:"Subadministrator",clinic:"c1",recordId:"s2",status:"Active"}},{coll:"users",id:"secondary-owner",fields:{email:"secondary@example.invalid",kind:"admin",role:"Administrator",status:"Active"}}]);
  await save({recipients:[{email:"sub@example.invalid",scope:"all",urgent:true},{email:"secondary@example.invalid",scope:"all",urgent:true}]});
  mail();
  const now=Date.parse("2026-12-30T18:00:00Z");
  await noteSignIn({...sub,email:"sub@example.invalid",authTime:987},JP,now);
  const messages=mail();
  assert.deepEqual(messages.map(x=>x.to).sort(),["owner@example.invalid","secondary@example.invalid"]);
  assert.ok(messages.every(x=>x.subject.includes("Sign-in from outside the US")));
  await M.flag("fictional-records-alert",{rule:"bulk",level:"urgent",clinics:["c1"],uid:"u1",title:"Clinic records exported",detail:"Fictional export"},now);
  assert.deepEqual(mail().map(x=>x.to).sort(),["owner@example.invalid","secondary@example.invalid","sub@example.invalid"],"operational alerts are unchanged");
});
