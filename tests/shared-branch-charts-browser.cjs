const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"shared-owner@example.invalid",PORT:"18995"});
const base="http://127.0.0.1:18995";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");
 const c=(await loadDb({kind:"admin",uid:"o"})).clinics[0],clinic=c.id,remote="fictional-branch-b";
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:coll==="clinics"?x.id:x.clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
 const staff=(id,clinic,role,grants)=>[rec("staff",{id,clinic,name:"Fictional "+id,role,email:id+"@example.invalid",access:{status:"Active",grants,history:[]}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic,recordId:id}}];
 c.scheduling.providers=[{id:"fictional-provider",name:"Fictional Provider",active:true,days:[1,2,3,4,5]}];
 await store.commit([rec("clinics",c),rec("clinics",{...c,id:remote,name:"Fictional branch B"}),{coll:"branchGroups",id:"fictional-group",fields:{name:"Fictional clinic group",primary:clinic}},...[clinic,remote].map(id=>({coll:"branchLinks",id,fields:{group:"fictional-group"}})),...staff("branchdesk",clinic,"Front desk",["branchsearch"]),...staff("branchdoc",remote,"Clinician",["branchrecords"]),rec("patients",{id:"branch-source",clinic:remote,name:"Fictional Cross Branch",dob:"1980-01-01",phone:"555-010-1234",status:"Active",allergies:"Penicillin",dx:[],medications:[{name:"Example medicine",status:"Active"}],docs:[],ins:"Self pay"}),rec("notes",{id:"branch-signed",clinic:remote,patient:"branch-source",status:"Signed",date:"2026-12-01",type:"Follow-up",providerSignature:{name:"Fictional clinician"},signedBody:{date:"2026-12-01",provider:"Fictional clinician",type:"Follow-up",body:"Fictional signed encounter from branch B"}})]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const login=async email=>{const page=await (await browser.newContext({viewport:{width:1280,height:950}})).newPage();page.setDefaultTimeout(12000);page.on("pageerror",e=>errors.push(e.message));await page.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");return page};
 try{
  const admin=await login("shared-owner@example.invalid");
  await admin.evaluate(()=>nav("settings"));
  await admin.getByRole("button",{name:"Manage group sharing",exact:true}).click();
  const modal=admin.locator("#modal-root");
  await modal.locator('[name="enabled"]').check();
  await modal.locator('[name="site"]').nth(0).check();await modal.locator('[name="site"]').nth(1).check();
  await modal.locator('[name="confirmed"]').check();await modal.getByRole("button",{name:"Save group sharing"}).click();
  await admin.getByText("Enabled at this clinic",{exact:true}).waitFor();
  await admin.evaluate(()=>staffAccessForm("branchdesk"));
  assert.ok(await modal.locator('[name="grant_branchsearch"]').isVisible());
  assert.ok(await modal.locator('[name="grant_branchrecords"]').isVisible());
  await admin.evaluate(()=>close());
  const desk=await login("branchdesk@example.invalid");
  await desk.evaluate(()=>{nav("schedule");appointmentForm(null)});
  const d=desk.locator("#modal-root");
  await d.getByRole("button",{name:"Search all participating branches"}).click();
  await d.locator('[name="query"]').fill("Fictional Cross");
  await d.getByRole("button",{name:"Search branches",exact:true}).click();
  await d.getByRole("button",{name:"Verify and link",exact:true}).click();
  await d.locator('[name="dob"]').fill("1980-01-01");
  await d.locator('[name="phoneLast"]').fill("1234");
  await d.locator('[data-shared-verify] [name="confirmed"]').check();
  await d.getByRole("button",{name:"Link patient",exact:true}).click();
  await d.getByText(/Existing patient selected/).waitFor();
  const pid=await d.locator("#staffPatient").inputValue();assert.ok(pid&&pid!=="branch-source");
  const local=JSON.parse((await store.get("records","patients__"+pid)).data);assert.equal(local.allergies,"Not documented");
  // Book at the local branch using the verified alias. Preserve the normal appointment workflow.
  await d.locator("#staffOverride").check();await d.locator("#staffOverrideTime").fill("10:00");
  await d.getByRole("button",{name:"Save appointment",exact:true}).click();
  await desk.waitForFunction(pid=>scoped("appointments").some(a=>a.patient===pid),pid);
  await desk.evaluate(()=>EdgeSync.flushConfirmed());
  const appts=await store.query("records",[["coll","appointments"],["patient",pid]]);assert.equal(appts.length,1);assert.equal(appts[0].clinic,clinic);
  // Remote clinician opens source; local desk receives presence but no medical record content.
  const other=await login("branchdoc@example.invalid");
  await other.evaluate(()=>chart("branch-source"));
  await other.getByText("Linked branch chart",{exact:true}).waitFor();
  await other.waitForTimeout(350);
  await desk.evaluate(pid=>{close();chart(pid)},pid);
  await desk.getByText(/Chart currently open at Fictional branch B/).waitFor();
  assert.equal(await desk.getByRole("button",{name:"Review linked clinical history"}).count(),0);
  // Org admin opens the local linked chart and sees the live source clinical history.
  await admin.reload();await admin.waitForFunction(()=>typeof window.db_ref==="function");
  await admin.evaluate(pid=>chart(pid),pid);
  await admin.getByRole("button",{name:"Review linked clinical history"}).click();
  await modal.getByText("Penicillin",{exact:true}).waitFor();
  await modal.getByRole("button",{name:"View signed note"}).click();
  await modal.getByText("Fictional signed encounter from branch B",{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log("PASS: group settings, staff grant controls, branch-search booking, local alias, live chart alert, read-only source history and signed note.");
 }finally{await browser.close()}
 process.exit(0)
})().catch(e=>{console.error(e);process.exit(1)});
