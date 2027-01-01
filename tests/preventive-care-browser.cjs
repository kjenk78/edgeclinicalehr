const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"preventive-owner@example.invalid",PORT:"18991"});
const base="http://127.0.0.1:18991";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),owner={kind:"admin",uid:"owner"},c=(await loadDb(owner)).clinics[0],clinic=c.id,other="preventive-other",patient="prevention-demo";
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:coll==="clinics"?x.id:x.clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
 const PCI=require("../dist/pc-intake.js"),a=PCI.collect({pc_reasons__establish_care:"on",pc_medFlags__no_current_medications:"on",pc_allergyFlags__no_known_allergies:"on",pc_signerName:"Fictional patient",pc_prevx__hba1c_blood_sugar_test:"Completed",pc_prevdate__hba1c_blood_sugar_test:"2023",pc_prev__hba1c_blood_sugar_test:"Normal",pc_prevx__lipid_cholesterol_panel:"Completed",pc_prevdate__lipid_cholesterol_panel:"2026",pc_vaccines__influenza:"on",pc_vxdate__influenza:"Oct 2026",pc_tobacco__current_smoker:"on",pc_packsDay:"0.5",pc_yearsSmoked:"20"});assert.ok(a.answers,a.error);
 const p={id:patient,clinic,name:"Fictional Preventive Patient",dob:"1968-06-14",sexAtBirth:"Male",ins:"Self pay",dx:[["E66.9","Obesity"]],medications:[],allergies:"Not documented"};
 PCI.applyToPatient(p,PCI.toIntake(a.answers,{id:"intake-test",at:"2026-12-30T12:00:00Z",source:"Patient questionnaire"}),()=>"fictional-med");
 const n={id:"preventive-draft",clinic,patient,provider:"Fictional Provider",date:new Date().toISOString().slice(0,10),status:"Draft",specialty:"Primary care",type:"Follow-up",dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[]};
 await store.commit([rec("clinics",c),rec("clinics",{...c,id:other,name:"Fictional Clinic B"}),rec("patients",p),rec("notes",n),rec("notes",{...n,id:"preventive-initial",type:"Initial evaluation"})]);
 await import("../server.mjs");for(let i=0;i<50;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 try{
  const page=await browser.newPage({viewport:{width:1450,height:950}});page.setDefaultTimeout(10000);page.on("pageerror",e=>errors.push(e.message));await page.addInitScript(()=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:preventive-owner@example.invalid",refreshToken:"",exp:Date.now()+3600000})));await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
  await page.evaluate(id=>{chart(id);chartTab="Health record";render()},patient);
  // Off: staff don't see the tab; someone who can turn it on sees it with a Turn on button and every category chosen.
  assert.equal(await page.evaluate(()=>{const f=canManageTeam;canManageTeam=()=>false;const v=hcOffer();canManageTeam=f;return v}),false);
  await page.locator('[data-action="chartsub:Health maintenance"]').click();await page.locator('[data-action="hcturnon"]').click();
  const modal=page.locator("#modal-root");assert.equal(await modal.locator('[name="enabled"]').isChecked(),true);assert.equal(await modal.locator('[name^="cat_"]:checked').count(),await modal.locator('[name^="cat_"]').count());
  for(const name of ["cat_pediatric","cat_behavioral","cat_monitoring"])await modal.locator('[name="'+name+'"]').uncheck();
  for(const name of ["enabled","cat_adult","cat_lab","cat_vaccine","encounterReminder"])await modal.locator('[name="'+name+'"]').check();
  await modal.getByRole("button",{name:"Save settings"}).click();await modal.locator(".modal").waitFor({state:"detached"});await page.evaluate(()=>EdgeSync.flushConfirmed());
  assert.equal(JSON.parse((await store.get("records","clinics__"+clinic)).data).preventiveCare.enabled,true);
  assert.equal(JSON.parse((await store.get("records","clinics__"+other)).data).preventiveCare,undefined);
  await page.evaluate(id=>{chart(id);chartTab="Health record";render()},patient);
  await page.locator('[data-action="chartsub:Health maintenance"]').click();
  const a1cRow=page.locator("tr").filter({hasText:"HbA1c / fasting glucose"});assert.match(await a1cRow.innerText(),/Patient reported — awaiting verification/);assert.match(await a1cRow.innerText(),/2023/);assert.match(await a1cRow.innerText(),/Verify history/);
  await page.locator('[data-action="hcreview:'+patient+':a1c"]').click();
  await modal.locator('[name="eligibility"]').selectOption("Eligible");await modal.locator('[name="history"]').selectOption("Completed / series verified");await modal.locator('[name="completedOn"]').fill("2023-12-01");await modal.locator('[name="method"]').selectOption("HbA1c (normal)");await modal.locator('[name="details"]').fill("Fictional prior screening history verified");await modal.locator('[name="confirmed"]').check();await modal.getByRole("button",{name:"Save review"}).click();await modal.locator(".modal").waitFor({state:"detached"});await page.evaluate(()=>EdgeSync.flushConfirmed());
  assert.match(await page.locator("tr").filter({hasText:"HbA1c / fasting glucose"}).innerText(),/Due/);
  // Real initial SOAP composer: reported data fills existing history grids,
  // but the user's age/risk-specific prompts must not include lung (10 pack-years)
  // or sex/anatomy-specific blank breast/cervical rows.
  await page.evaluate(()=>openClinicalEncounter(scoped("notes").find(n=>n.id==="preventive-initial")));
  await page.locator("#preventiveCareEncounter").waitFor({state:"attached"});
  assert.equal(await page.locator("#preventiveCareEncounter").count(),1);
  assert.match(await page.locator('[name="psyg_prevT_6_2"]').inputValue(),/Patient reported.*2023/);
  assert.match(await page.locator('[name="psyg_immT_0_2"]').inputValue(),/Oct 2026/);
  assert.equal(await page.locator('[name="psyg_prevT_3_1"]').count(),0);
  assert.equal(await page.locator('[name="psyg_prevT_0_1"]').count(),0);
  assert.ok(!(await page.evaluate(()=>hcEncounterRows(P(noteDraft.patient),noteDraft).map(x=>x.id))).includes("lung"));
  assert.match(await page.evaluate(()=>buildText(noteDraft)),/Patient reported — awaiting verification.*2023/);
  await page.evaluate(()=>openClinicalEncounter(scoped("notes").find(n=>n.id==="preventive-draft")));
  await page.locator("#preventiveCareEncounter").waitFor({state:"attached"});
  await page.locator("#preventiveCareEncounter [data-hc-note=a1c]").evaluate(x=>{for(let e=x;e;e=e.parentElement){if(e.classList.contains("sect-collapsed"))toggleSect(e.querySelector(":scope > .composer-title"));if(e.tagName==="DETAILS")e.open=true}});
  await page.locator("#preventiveCareEncounter [data-hc-note=a1c]").selectOption("Deferred");
  await modal.locator('[name="details"]').fill("Fictional deferral until next visit");await modal.locator('[name="confirmed"]').check();await modal.getByRole("button",{name:"Document action"}).click();await modal.locator(".modal").waitFor({state:"detached"});
  assert.match(await page.evaluate(()=>buildText(noteDraft)),/HbA1c \/ fasting glucose: Deferred/);
  assert.doesNotMatch(await page.evaluate(()=>buildText(noteDraft)),/Lipid panel: Verify history/);
  await page.evaluate(()=>hcOrder(noteDraft.patient,"a1c"));await modal.locator('#orderTests').waitFor();assert.equal(await modal.locator('[name="tests"]').inputValue(),'["Hemoglobin A1c"]');await page.evaluate(()=>close());
  await page.evaluate(async()=>{saveNote("Draft");await EdgeSync.flushConfirmed()});
  const draft=JSON.parse((await store.get("records","notes__preventive-draft")).data);assert.equal(draft.preventiveCareActions.a1c.action,"Deferred");
  await page.evaluate(async()=>{saveNote("Signed");await EdgeSync.flushConfirmed()});
  const signed=JSON.parse((await store.get("records","notes__preventive-draft")).data);
  assert.match(signed.signedBody.body,/Fictional deferral until next visit/);assert.doesNotMatch(signed.signedBody.body,/Verify history|View full list/);
  assert.equal(signed.signedBody.preventiveCareActions.a1c.action,"Deferred");
  assert.deepEqual(errors,[]);console.log("PASS: clinic opt-in and isolation, chart subtab, real chart review, selected note action, order draft prefill, signed-note snapshot");
 }finally{await browser.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
