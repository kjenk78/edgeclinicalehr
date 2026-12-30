// Reminders page, Communications report and settings cards show what is really sent. Made-up patients only.
const assert=require("node:assert/strict"),{chromium}=require("playwright");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",EDGE_SMS:"mock",OWNER_EMAIL:"o@example.invalid",PORT:"18991"});const base="http://127.0.0.1:18991";
(async()=>{const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),clinic=(await loadDb({kind:"admin",uid:"o"})).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify({clinic,...x})}});
 const day=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10),pat=(id,x)=>rec("patients",{id,name:"Sample "+id,dob:"1990-12-23",ins:"Self pay",status:"Active",dx:[],medications:[],...x}),ap=(id,patient,n,x={})=>rec("appointments",{id,patient,date:day(n),time:"10:00",provider:"Fictional Clinician",type:"Follow-up",status:"Scheduled",mode:"In person",duration:30,...x});
 const c=JSON.parse((await store.get("records","clinics__"+clinic)).data);c.sms={reminders:true,hoursBefore:24};
 await store.commit([{coll:"records",id:"clinics__"+clinic,fields:{coll:"clinics",rid:clinic,clinic,data:JSON.stringify(c)}},
  rec("staff",{id:"d1",name:"Fictional Desk",role:"Front desk",email:"d1@example.invalid",access:{status:"Active",grants:[],history:[]}}),{coll:"invites",id:encodeURIComponent("d1@example.invalid"),fields:{kind:"staff",role:"Front desk",clinic,recordId:"d1"}},
  pat("texted",{phone:"6155550101",smsConsent:"Yes"}),pat("due",{phone:"6155550102",smsConsent:"Yes"}),pat("noconsent",{phone:"6155550103"}),pat("stopped",{phone:"6155550104",smsConsent:"Yes",smsOptOut:true}),
  ap("a1","texted",2),ap("a2","due",3,{mode:"Telehealth"}),ap("a3","noconsent",3),ap("a4","stopped",4),ap("a5","due",5,{status:"Cancelled"}),ap("a6","due",20),
  rec("smsLog",{id:"s1",patient:"texted",kind:"reminder",appointment:"a1",to:"0101",at:new Date().toISOString(),status:"sent"})]);
 await import("../server.mjs");await new Promise(r=>setTimeout(r,800));
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox"]});
 const open=async who=>{const p=await (await b.newContext({viewport:{width:1400,height:1000}})).newPage();p.errs=[];p.on("pageerror",e=>p.errs.push(e.message));await p.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),who+"@example.invalid");await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");await p.waitForTimeout(400);return p};
 for(const who of ["o","d1"]){const p=await open(who);await p.evaluate(()=>nav("reminders"));await p.waitForTimeout(300);const row=t=>p.locator("tbody tr",{hasText:"Sample "+t}).innerText(),text=await p.locator("main").innerText();
  assert.match(await row("texted"),/Texted /);assert.match(await row("due"),/Video visit[\s\S]*Text due about 24 hours before/);assert.match(await row("noconsent"),/not marked OK to text/);assert.match(await row("stopped"),/opted out/);
  assert.equal(await p.locator("tbody tr").count(),4,"cancelled and later visits are left out");assert.doesNotMatch(text,/not connected|imulat/i);
  assert.equal(await p.getByRole("button",{name:"Reminder text settings"}).count(),who==="o"?1:0,"only administrators change reminder texts");
  if(who==="o"){if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/reminders.png"});
   await p.getByRole("button",{name:"Reminder text settings"}).click();await p.waitForTimeout(200);assert.match(await p.locator("#modal-root").innerText(),/reminder/i);await p.evaluate(()=>close());
   await p.evaluate(()=>nav("settings"));await p.waitForTimeout(300);await p.evaluate(()=>document.querySelectorAll("details").forEach(d=>d.open=true));assert.doesNotMatch(await p.locator("main").innerText(),/DoseSpot|imulated|No external service/);
   await p.evaluate(()=>nav("reports"));if(process.env.SHOTS)await p.waitForTimeout(100);await p.waitForTimeout(300);await p.locator('[data-action="reporttype:communications"]').first().click();await p.waitForTimeout(400);const r=await p.locator("main").innerText();assert.match(r,/Texts sent to patients/);assert.match(r,/Texts sent to patients/);assert.match(r,/Text log[\s\S]*Main clinic\treminder\tsent/);assert.doesNotMatch(r,/imulated/);
   // Evening activity belongs to that day here, although it is already tomorrow in UTC.
   assert.deepEqual(await p.evaluate(()=>[localDate("2027-01-06T01:30:00.000Z"),localDate("2027-01-06T18:00:00.000Z"),localDate("2027-07-06T04:59:00.000Z"),localDate("2027-01-06"),localDate("")]),["2027-01-05","2027-01-06","2027-07-05","2027-01-06",""])}
  assert.deepEqual(p.errs,[])}
 await b.close();console.log("Reminders browser test passed");process.exit(0)})().catch(e=>{console.error(e);process.exit(1)});
