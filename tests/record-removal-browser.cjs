// Removing test patients and a test site through the real pages (fictional data).
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"rm-owner@example.invalid",PORT:"18993"});
const base="http://127.0.0.1:18993",shots=process.env.SHOTS;
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),c=(await loadDb({kind:"admin",uid:"o",email:"rm-owner@example.invalid"})).clinics[0];
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:coll==="clinics"?x.id:x.clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
 const pt=(id,clinic,name,given)=>[rec("patients",{id,clinic,name,dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],medications:[],vaccines:[]}),...(given?[rec("stockMoves",{id:"m"+id,clinic,lot:"lt",kind:"Dispensed",delta:-30,dispense:"d"+id,at:new Date().toISOString()}),rec("dispenses",{id:"d"+id,clinic,patient:id,item:"it",lot:"lt",quantity:30,date:"2026-12-01",at:new Date().toISOString()})]:[])];
 await store.commit([rec("clinics",{...c,name:"Riverbend Family Clinic"}),rec("clinics",{...c,id:"demo",name:"Demo Practice",access:{status:"Suspended",history:[]}}),rec("staff",{id:"sb",clinic:c.id,name:"Pat Reyes",role:"Subadministrator",email:"pat@example.invalid",access:{status:"Active",grants:[],history:[],consoleGranted:true}}),{coll:"invites",id:encodeURIComponent("pat@example.invalid"),fields:{kind:"staff",role:"Subadministrator",clinic:c.id,recordId:"sb"}},
  rec("stockItems",{id:"it",clinic:c.id,name:"Fictional medication",strength:"10 mg",unit:"Tablet",reorder:0}),rec("stockLots",{id:"lt",clinic:c.id,item:"it",number:"T1",expiry:"2099-01-31",quarantine:false}),rec("stockMoves",{id:"mv",clinic:c.id,lot:"lt",kind:"Received",delta:300,at:new Date().toISOString()}),
  ...pt("t1",c.id,"Avery Sample",true),...pt("t2",c.id,"Blake Sample"),...pt("t3",c.id,"Morgan Keeps",true),...pt("t4","demo","Casey Sample",true)]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const b=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const ready=p=>p.waitForFunction(()=>window.EDGE_REAL?.me&&typeof nav==="function"),login=async email=>{const p=await(await b.newContext({viewport:{width:1280,height:950}})).newPage();p.setDefaultTimeout(12000);p.on("pageerror",e=>errors.push(e.message));await p.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await p.goto(base+"/app");await ready(p);return p};
 const has=async id=>!!await store.get("records",id),gone=async id=>{for(let i=0;i<60&&await has(id);i++)await new Promise(r=>setTimeout(r,150));assert.equal(await has(id),false,id)};
 try{
  const p=await login("rm-owner@example.invalid"),m=p.locator("#modal-root"),out=m.locator("[data-removal-status]"),manage=async id=>{await p.evaluate(i=>siteManageForm(i),id)};
  await manage(c.id);await m.getByRole("button",{name:"Delete site"}).waitFor();if(shots){await m.getByRole("button",{name:"Delete site"}).scrollIntoViewIfNeeded();await p.screenshot({path:shots+"/rm0.png"})}
  assert.deepEqual((await m.locator(".site-row strong").allInnerTexts()).slice(-4),["Test patients","Clinic access","Delete clinic site","History"]);
  if(shots){await m.locator(".site-row").first().scrollIntoViewIfNeeded();await p.screenshot({path:shots+"/rm00.png"})}
  await m.getByRole("button",{name:"Open staff"}).click();await m.locator("[data-clinic-staff]").getByText("Pat Reyes").waitFor();await m.getByRole("button",{name:"Add person"}).waitFor();await manage(c.id);
  await m.getByRole("button",{name:"Delete site"}).click();await m.getByText("Suspend this clinic first",{exact:false}).waitFor();assert.equal(await m.locator("[data-removal-form]").count(),0);
  await manage(c.id);await m.getByRole("button",{name:"Remove test patients"}).click();await m.getByLabel("Avery Sample").check();await m.getByLabel("Blake Sample").check();await m.locator('[name="reason"]').fill("Test patients, going live");
  await m.getByRole("button",{name:"Delete 2 patients permanently"}).click();await out.getByText("Type DELETE 2 to confirm.").waitFor();await m.locator('[name="phrase"]').fill("DELETE 2");await m.locator("[data-removal-go]").click();await out.getByText("Confirm that every chosen patient is made up.").waitFor();assert.ok(await has("patients__t1"));
  if(shots)await m.locator(".modal").screenshot({path:shots+"/rm1.png"});
  await m.locator('[name="test"]').check();await m.locator("[data-removal-go]").click();for(const x of ["patients__t1","dispenses__dt1","stockMoves__mt1","patients__t2"])await gone(x);assert.ok(await has("patients__t3")&&await has("dispenses__dt3"));
  await p.waitForTimeout(2200);await ready(p);assert.equal(await p.evaluate(()=>db.patients.some(x=>x.id==="t1")),false);
  // One patient, from the chart: dispensing records need the extra confirmation.
  await p.evaluate(()=>deletePatientForm("t3"));await m.getByText("This is a test patient, not a real person.").waitFor();if(shots)await m.locator(".modal").screenshot({path:shots+"/rm2.png"});await p.evaluate(()=>close());
  await manage("demo");await m.getByRole("button",{name:"Delete site"}).click();const f=m.locator('[data-removal-form="clinic"]');await f.getByText("1 patient,",{exact:false}).waitFor();if(shots)await m.locator(".modal").screenshot({path:shots+"/rm3.png"});
  await f.locator('[name="reason"]').fill("Test site, going live");await f.locator('[name="confirmName"]').fill("Demo");await f.getByRole("button",{name:"Delete site permanently"}).click();await out.getByText("exactly",{exact:false}).waitFor();await f.locator('[name="confirmName"]').fill("Demo Practice");await f.locator('[name="test"]').check();await f.getByRole("button",{name:"Delete site permanently"}).click();
  for(const x of ["clinics__demo","patients__t4","dispenses__dt4"])await gone(x);assert.ok(await has("clinics__"+c.id)&&await has("patients__t3"));
  const s=await login("pat@example.invalid");await s.evaluate(i=>siteManageForm(i),c.id);assert.equal(await s.locator("[data-removal]").count(),0);assert.equal(await s.evaluate(()=>EdgeAuth.api("/api/removal/patients?clinic="+clinicId).then(()=>"open",()=>"refused")),"refused");
  assert.deepEqual(errors,[]);console.log("PASS: test patients and a test site removed; safeguards and administrator-only access held.");
 }finally{await b.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
