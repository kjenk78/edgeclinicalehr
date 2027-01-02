const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"automations-owner@example.invalid",PORT:"18993"});
const base="http://127.0.0.1:18993";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),owner={kind:"admin",uid:"owner"},clinic=(await loadDb(owner)).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:coll==="clinics"?x.id:x.clinic,patient:x.patient||"",data:JSON.stringify(x)}});
 const p={id:"auto-demo",clinic,name:"Synthetic Patient",dob:"1960-05-15",medications:[],allergies:"Not documented"},at=new Date().toISOString();
 await store.commit([rec("patients",p),rec("tasks",{id:"staff-task",clinic,patient:p.id,title:"Synthetic staff task",team:"Clinical team",priority:"Routine",status:"Open",due:at.slice(0,10),events:[]})]);
 await import("../server.mjs");for(let i=0;i<50;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 try{
  const page=await browser.newPage({viewport:{width:1450,height:950}});page.setDefaultTimeout(15000);page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(()=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:automations-owner@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
  await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
  await page.evaluate(()=>nav("settings"));
  await page.locator('[data-automation="settings"]').waitFor();
  await page.locator('[data-automation="settings"]').click();
  const modal=page.locator("#modal-root");assert.equal(await modal.locator('[name="enabled"]').isChecked(),false);
  await modal.locator('[name="enabled"]').check();await modal.locator('[name="noshow"]').check();await modal.locator('[name="noshowHours"]').selectOption("4");
  await modal.locator('[data-automation="save-settings"]').click();await modal.locator(".modal").waitFor({state:"detached"});
  const s=JSON.parse((await store.get("clinicAutomationSettings",clinic)).data);assert.equal(s.enabled,true);assert.equal(s.rules.noshow.enabled,true);assert.equal(s.rules.noshow.hours,4);assert.equal(s.rules.brief.enabled,false);
  const a={id:"no-show-test",clinic,patient:p.id,date:at.slice(0,10),time:"09:00",provider:"Synthetic Provider",typeId:"test",mode:"In person",status:"No show"};await store.commit([rec("appointments",a)]);
  const r={id:"test-run",clinic,patient:p.id,appointment:a.id,occurrence:[a.id,a.date,a.time,a.provider,a.typeId,a.mode].join("|"),kind:"noshow",title:"No-show follow-up",status:"Follow-up",date:at.slice(0,10),at,outcome:"Needs staff review"};
  await store.commit([{coll:"clinicAutomationRuns",id:r.id,fields:{clinic,patient:p.id,data:JSON.stringify(r)}}]);
  await page.reload();await page.waitForFunction(()=>typeof window.db_ref==="function");await page.evaluate(()=>nav("inbox"));await page.getByText("No-show follow-up",{exact:true}).first().waitFor();
  assert.equal(await page.locator(".inbox-tabs button").count(),4);assert.deepEqual(await page.evaluate(()=>inboxTabs.map(x=>x[1])),["All open","Clinical review","Messages","Tasks"]);
  await page.locator('[data-action="inboxtab:tasks"]').click();await page.locator("#inboxType").selectOption("automations");
  assert.equal(await page.locator(".inbox-table tbody tr").count(),1);
  await page.locator('[data-action="inboxopen:automation:test-run"]').click();await modal.getByText("Needs staff review").waitFor();await modal.locator('[data-automation="resolve"]').click();await modal.locator(".modal").waitFor({state:"detached"});
  assert.equal(JSON.parse((await store.get("clinicAutomationRuns",r.id)).data).status,"Completed");
  assert.deepEqual(errors,[]);console.log("PASS: approved four-tab inbox, clinic rule selection, persistence, automation filtering and review completion.");
 }finally{await browser.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
