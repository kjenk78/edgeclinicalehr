const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"template-owner@example.invalid",PORT:"18996"});
const base="http://127.0.0.1:18996";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb,saveRecords}=await import("../lib/api.mjs");
 const owner={kind:"admin",uid:"owner"},c=(await loadDb(owner)).clinics[0],clinic=c.id,other="template-other";
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:coll==="clinics"?x.id:x.clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
 const patient=(id,clinic)=>rec("patients",{id,clinic,name:"Fictional Patient "+id,dob:"1980-01-01",ins:"Self pay",dx:[],medications:[]});
 const note=(id,clinic,patient,type)=>rec("notes",{id,clinic,patient,provider:"Fictional Provider",date:"2026-12-30",status:"Draft",specialty:"Weight management",type,dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[]});
 const staff=(id,clinic,role,access)=>[rec("staff",{id,clinic,role,name:"Fictional "+id,email:id+"@example.invalid",access:{status:"Active",grants:[],history:[],...access}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic,recordId:id}}];
 await store.commit([rec("clinics",c),rec("clinics",{...c,id:other,name:"Fictional Clinic B"}),patient("pt1",clinic),patient("pt2",other),note("initial",clinic,"pt1","Initial evaluation"),note("follow",clinic,"pt1","Follow-up"),note("initial2",other,"pt2","Initial evaluation"),...staff("templateviewer",clinic,"Front desk",{viewGrants:["templates"]}),...staff("templatesub",clinic,"Subadministrator",{}),...staff("otheradmin",other,"Subadministrator",{})]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const login=async email=>{const p=await (await browser.newContext({viewport:{width:1450,height:950}})).newPage();p.setDefaultTimeout(10000);p.on("pageerror",e=>errors.push(e.message));p.on("dialog",d=>d.accept());await p.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");return p};
 const open=async(p,id)=>{await p.evaluate(id=>openClinicalEncounter(scoped("notes").find(n=>n.id===id)),id);await p.locator("#wlPanel").waitFor({state:"attached"})};
 try{
  const p=await login("template-owner@example.invalid"),modal=p.locator("#modal-root");
  await open(p,"initial");assert.equal(await p.locator("#wlPanel [name^=wl_adh_]").count(),0);assert.match(await p.locator("#wlPanel").innerText(),/Initial visit/);
  await open(p,"follow");assert.equal(await p.locator("#wlPanel [name^=wl_adh_]").count(),4);
  await p.evaluate(()=>nav("templates"));
  await p.locator('[data-action="tplstructuredview:wminit"]').click();assert.match(await modal.innerText(),/Read-only master template/);assert.match(await modal.innerText(),/adherence and habits are not included/);
  await modal.getByRole("button",{name:"Copy & edit"}).click();
  await modal.locator('[name="name"]').fill("Fictional weight initial clinic template");
  await modal.locator('[name="show_soc:employ"]').uncheck();
  await modal.locator('[name="extra_S"]').fill("Individual barriers review");
  await modal.locator('[name="extra_P"]').fill("Clinic follow-through");
  await modal.getByRole("button",{name:"Save clinic copy"}).click();await p.evaluate(()=>EdgeSync.flushConfirmed());
  let templates=(await loadDb(owner)).templates.filter(x=>x.kind==="structured-note");assert.equal(templates.length,1);let t=templates[0];assert.equal(t.clinic,clinic);assert.deepEqual(t.config.hidden,["soc:employ"]);assert.equal(t.config.prompts.length,2);
  await open(p,"initial");await p.evaluate(()=>templatePicker());await modal.locator('[data-action="clinicsoaptpl:'+t.id+'"]').click();await modal.locator(".modal").waitFor({state:"detached"});
  assert.equal(await p.locator('[name="psy_employ"]').count(),0);
  const custom=p.locator('[name="psy_clinic_'+t.config.prompts[0].id+'"]');await custom.evaluate(e=>{for(let x=e.parentElement;x;x=x.parentElement){if(x.classList.contains("sect-collapsed"))toggleSect(x.querySelector(":scope > .composer-title"));if(x.tagName==="DETAILS")x.open=true}});await custom.fill("Fictional narrative response");
  assert.match(await p.evaluate(()=>{captured();return buildText(noteDraft)}),/Individual barriers review: Fictional narrative response/);
  assert.doesNotMatch(await p.evaluate(()=>buildText(noteDraft)),/Clinic follow-through:/);
  await p.evaluate(async()=>{saveNote("Draft");await EdgeSync.flushConfirmed()});
  let saved=JSON.parse((await store.get("records","notes__initial")).data);assert.equal(saved.psy.clinicTemplate.name,t.name);
  await p.evaluate(()=>nav("templates"));await p.locator('[data-action="tplstructurededit:'+t.id+'"]').click();
  await modal.locator('[name="name"]').fill("Renamed clinic evaluation");
  await modal.locator('[name="extra_S"]').fill("New barriers prompt");await modal.getByRole("button",{name:"Save clinic copy"}).click();await p.evaluate(()=>EdgeSync.flushConfirmed());
  let viewer=await login("templateviewer@example.invalid");await viewer.evaluate(()=>nav("templates"));await viewer.locator('[data-action="tplstructuredviewcopy:'+t.id+'"]').click();assert.match(await viewer.locator("#modal-root").innerText(),/Renamed clinic evaluation/);assert.equal(await viewer.locator('#modal-root [data-action^="tplstructurededit"]').count(),0);
  const old=await login("template-owner@example.invalid");await open(old,"initial");assert.equal(await old.evaluate(()=>noteDraft.psy.clinicTemplate.name),t.name);assert.match(await old.evaluate(()=>buildText(noteDraft)),/Individual barriers review: Fictional narrative response/);
  await old.evaluate(async()=>{saveNote("Signed");await EdgeSync.flushConfirmed()});let signed=JSON.parse((await store.get("records","notes__initial")).data);assert.match(JSON.stringify(signed.signedBody),/Individual barriers review: Fictional narrative response/);
  let b=await login("otheradmin@example.invalid");await b.evaluate(()=>nav("templates"));assert.equal(await b.locator('[data-action="tplstructuredviewcopy:'+t.id+'"]').count(),0);assert.equal(await b.locator('[data-action="tplstructuredview:wminit"]').count(),1);
  const v={kind:"staff",role:"Front desk",clinic,uid:"viewer",recordId:"templateviewer"},sub={kind:"staff",role:"Subadministrator",clinic:other,uid:"other",recordId:"otheradmin"};
  await assert.rejects(saveRecords(v,{upserts:[{coll:"templates",item:{...t,name:"Forbidden"}}]}),e=>e.status===403);
  await assert.rejects(saveRecords(sub,{upserts:[{coll:"templates",item:{...t,clinic:other,name:"Forbidden"}}]}),e=>e.status===403);
  await assert.rejects(saveRecords(owner,{upserts:[{coll:"templates",item:{...t,id:"bad",config:{hidden:["enc:idConf"],prompts:[]}}}]}),e=>e.status===400);
  assert.deepEqual(errors,[]);console.log("PASS: initial vs follow-up adherence, read-only master, clinic copy, editor, prompt capture, draft snapshot, view-only and cross-clinic isolation.");
 }finally{await browser.close()}
 process.exit(0)
})().catch(e=>{console.error(e);process.exit(1)});
