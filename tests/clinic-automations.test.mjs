import test from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs"),{automationApi,automationConfig,clinicAutomationConfig,runClinicAutomations,stampAutomationStatus,buildBrief}=await import("../lib/clinic-automations.mjs");
const c="auto-a",b="auto-b",owner={kind:"admin",uid:"owner"},t=Date.parse("2027-01-04T15:00:00Z"),start=t-864e5;
const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:coll==="clinics"?x.id:x.clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
const q=(clinic,id)=>new URLSearchParams({clinic,...(id?{id}:{})});
const cfg={enabled:true,categories:{adult:true,lab:true,vaccine:true}};
const clinic={id:c,name:"Fictional Clinic",scheduling:{timezone:"America/Chicago",types:[{id:"new",active:true}]},preventiveCare:cfg};
const p={id:"p",clinic:c,name:"Synthetic Patient",dob:"1960-05-15",medications:[{name:"Synthetic medication",status:"Active"}],preventiveCareHistory:{crc:{eligibility:"Eligible",history:"No prior completion verified",reviewedOn:"2027-01-01"}}};
const appointment=(id,patient,date,time,status,extra={})=>({id,clinic:c,patient,date,time,status,mode:"In person",provider:"Demo provider",typeId:"new",type:"Initial evaluation",...extra});
const staff=(recordId,role,clinic=c)=>({kind:"staff",uid:recordId,recordId,role,clinic});
const front=staff("front","Front desk"),clinical=staff("clinical","Clinician"),sub=staff("sub","Subadministrator");
const load=async()=>automationApi(owner,"GET","list",q(c),null,t);
const config=()=>({clinic:c,enabled:true,revision:0,rules:Object.fromEntries(["intake","noshow","waitlist","brief","maintenance"].map(k=>[k,{enabled:true,hours:k==="noshow"?2:48,channel:"email"}]))});
test("all five workflows run with clinic-specific opt-in, create-only claims and role-scoped review",async()=>{
 await store.commit([rec("clinics",clinic),rec("clinics",{...clinic,id:b}),rec("patients",p),rec("patients",{...p,id:"w",preventiveCareHistory:{}}),rec("patients",{...p,id:"no",preventiveCareHistory:{}}),rec("patients",{...p,id:"cancel",preventiveCareHistory:{}}),rec("patients",{...p,id:"other",clinic:b}),...[[front,"Front desk"],[clinical,"Clinician"],[sub,"Subadministrator"]].map(([m,role])=>rec("staff",{id:m.recordId,clinic:c,name:role,role})),
 rec("appointments",appointment("upcoming",p.id,"2027-01-04","11:00","Scheduled")),
 rec("appointments",appointment("intake",p.id,"2027-01-05","11:00","Scheduled")),
 rec("appointments",appointment("missed","no","2027-01-03","09:00","No show",{automationStatusAt:"2027-01-03T16:00:00Z"})),
 rec("appointments",appointment("old","no","2027-01-01","09:00","No show")),
 rec("appointments",appointment("cancelled","cancel","2027-01-05","08:00","Cancelled",{automationStatusAt:"2027-01-03T20:00:00Z"}))]);
 assert.equal((await clinicAutomationConfig(c)).enabled,false);
 const send=[];const deps={intakeDue:async(c,p,a)=>a.id==="intake",slotAvailable:async()=>true,deliver:async(kind,c,p,a,channel)=>{send.push([kind,p.id,channel]);return {sent:true}}};
 assert.equal((await runClinicAutomations(deps,t)).created,0);
 await assert.rejects(automationApi(front,"POST","settings",null,config(),start),e=>e.status===403);
 await assert.rejects(automationApi(sub,"GET","list",q(b),null,t),e=>e.status===403);
 await automationApi(sub,"POST","settings",null,config(),start);
 assert.equal((await clinicAutomationConfig(b)).enabled,false);
 await assert.rejects(automationApi(sub,"POST","settings",null,config(),start),e=>e.status===409);
 await automationApi(front,"POST","waitlist",null,{clinic:c,patient:"w",typeId:"new",mode:"In person",from:"2027-01-04",until:"2027-01-06",confirmed:true},t);
 await Promise.all([runClinicAutomations(deps,t),runClinicAutomations(deps,t)]);
 assert.deepEqual(send.sort(),[["intake","p","email"],["noshow","no","email"]]);
 const first=await load();assert.ok(first.runs.some(x=>x.kind==="brief"));assert.ok(first.runs.some(x=>x.kind==="maintenance"));assert.ok(first.runs.some(x=>x.kind==="waitlist"));assert.ok(first.runs.some(x=>x.kind==="noshow"||x.kind==="intake")===false);
 const fr=await automationApi(front,"GET","list",q(c),null,t);assert.ok(!fr.runs.some(r=>["brief","maintenance"].includes(r.kind)));
 const brief=first.runs.find(x=>x.kind==="brief");
 await assert.rejects(automationApi(front,"GET","detail",q(c,brief.id),null,t),e=>e.status===403);
 const bv=await automationApi(clinical,"GET","detail",q(c,brief.id),null,t, deps);assert.equal(bv.brief.name,p.name);assert.match(bv.brief.medications.join(" "),/Synthetic medication/);
 const w=first.runs.find(x=>x.kind==="waitlist");
 const detail=await automationApi(front,"GET","detail",q(c,w.id),null,t,deps);assert.equal(detail.candidates[0].patient,"w");
 await assert.rejects(automationApi(front,"POST","outreach",null,{clinic:c,id:w.id,patient:"w",confirmed:true,channel:"email"},t,{...deps,slotAvailable:async()=>false}),e=>e.status===409);
 await automationApi(front,"POST","outreach",null,{clinic:c,id:w.id,patient:"w",confirmed:true,channel:"email"},t,deps);
 assert.deepEqual(send.at(-1),["waitlist","w","email"]);
 await assert.rejects(automationApi(front,"POST","outreach",null,{clinic:c,id:w.id,patient:"w",confirmed:true,channel:"email"},t,deps),e=>e.status===409);
 assert.equal(JSON.parse((await store.get("records","appointments__cancelled")).data).status,"Cancelled");
 const maintenance=first.runs.find(x=>x.kind==="maintenance");
 await assert.rejects(automationApi(front,"POST","outreach",null,{clinic:c,id:maintenance.id,confirmed:true,channel:"email"},t,deps),e=>e.status===403);
 await automationApi(clinical,"POST","outreach",null,{clinic:c,id:maintenance.id,confirmed:true,channel:"email"},t,deps);
 assert.deepEqual(send.at(-1),["maintenance","p","email"]);
 await automationApi(clinical,"POST","resolve",null,{clinic:c,id:brief.id,confirmed:true},t);
 assert.ok(!(await load()).runs.some(x=>x.id===brief.id));
 await runClinicAutomations(deps,t+25*3600e3);
 assert.ok((await load()).runs.some(x=>x.kind==="noshow"&&x.status==="Follow-up"));
 await automationApi(sub,"POST","settings",null,{...config(),revision:1,enabled:false},t+26*3600e3);
 assert.equal((await load()).runs.length,0);assert.equal(await runClinicAutomations(deps,t+27*3600e3).then(x=>x.created),0);
});
test("status timestamps are server owned and do not backfill historical cancellations",()=>{
 const n={status:"No show",automationStatusAt:"spoofed"};stampAutomationStatus(n,{status:"Scheduled"},"2027-01-04T15:00:00Z");assert.equal(n.automationStatusAt,"2027-01-04T15:00:00Z");
 const old={status:"Cancelled",automationStatusAt:"spoofed"};stampAutomationStatus(old,{status:"Cancelled"},"2027-01-04T15:00:00Z");assert.equal(old.automationStatusAt,undefined);
});
