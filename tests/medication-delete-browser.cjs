const {chromium}=require("playwright"),assert=require("node:assert/strict"),{spawn}=require("node:child_process");
const port=18948,base="http://127.0.0.1:"+port,auth="Bearer mock:admin@example.invalid";
const server=spawn(process.execPath,["server.mjs"],{cwd:require("node:path").join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_AUTH:"mock",EDGE_STORE:"memory",OWNER_EMAIL:"admin@example.invalid"},stdio:["ignore","pipe","pipe"]});
let logs="";server.stdout.on("data",d=>logs+=d);server.stderr.on("data",d=>logs+=d);
const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:auth,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(r.status,200,await r.clone().text());return r.json()};
(async()=>{let browser;try{
 for(let i=0;i<100;i++){try{await fetch(base+"/api/config");break}catch{await new Promise(r=>setTimeout(r,100))}}
 const c=(await api("/api/session")).db.clinics[0],clinic=c.id,med=(id,name,status)=>({id,name,strength:"5 mg",dose:"1 tablet",route:"by mouth",frequency:"daily",status,source:"Clinician documented",history:[]});
 const rx=(id,x)=>({coll:"rxOrders",item:{id,clinic,patient:"d",encounter:"",name:"order-"+id,strength:"5 mg",dose:"1",route:"by mouth",frequency:"daily",quantity:"30",refills:0,indication:"T",pharmacy:"M",provider:"Ada",date:"2026-12-01",status:"Draft",createdAt:"2026-12-01T00:00:00Z",events:[],...x}});
 await api("/api/records",{upserts:[{coll:"staff",item:{id:"ada",clinic,name:"Ada",role:"Clinician",email:"ada@example.invalid",erx:true}},{coll:"clinics",item:{...c,integrations:{erx:{vendor:"eNavvi",connected:true}}}},{coll:"patients",item:{id:"d",name:"Fictional Patient",clinic,dob:"1980-01-01",ins:"Self pay",dx:[],medications:[med("m1","currentdrug","Active"),med("m2","pastdrug","Discontinued")],portalAccess:{status:"No access"}}},rx("one"),rx("sent",{status:"Sent via eNavvi",signedAt:"2026-12-01T00:00:00Z"})]});
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const page=await browser.newPage({viewport:{width:1360,height:1100}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
 await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");await page.evaluate(()=>{selectedPatient="d";chartTab="Medications / vaccines";nav("chart")});
 const form=page.locator('form[data-form="recordremove"]'),state=async()=>{await page.evaluate(()=>EdgeSync.flushConfirmed());const db=(await api("/api/session")).db;return {p:db.patients.find(x=>x.id==="d"),rx:db.rxOrders,audit:db.audit}};
 const del=async(action,reason)=>{await page.locator('[data-action="'+action+'"]').first().click();await form.waitFor();if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-delete.png"});await form.locator('[name="reason"]').fill(reason);await form.getByRole("button",{name:"Delete",exact:true}).click();await form.waitFor({state:"detached"})};
 await page.locator('[data-action="meddelete:d:m1"]').first().click();await form.waitFor();await form.getByRole("button",{name:"Delete",exact:true}).click();assert.equal(await form.count(),1,"a reason is required");await page.evaluate(()=>close());
 await del("meddelete:d:m1","Test entry");await del("meddelete:d:m2","Duplicate");await del("rxdelete:one","Test entry");
 await page.locator('[data-action="rxdelete:sent"]').first().click();await form.getByText(/does not cancel it in eNavvi/).waitFor();await page.evaluate(()=>close());
 let s=await state();assert.equal(s.p.medications.length,0);assert.equal(s.p.removedRecords.length,3);assert.deepEqual(s.rx.map(r=>r.id),["sent"]);assert.ok(s.audit.some(a=>/Deleted medication .currentdrug.*reason: Test entry/.test(a.msg)));
 await page.getByRole("button",{name:"Deleted (3)"}).click();if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-deleted.png"});await page.locator(".rxq-item",{hasText:"currentdrug"}).getByRole("button",{name:"Restore"}).click();
 s=await state();assert.deepEqual(s.p.medications.map(m=>m.id),["m1"]);assert.equal(s.p.removedRecords.length,2);
 // Dispensed stock keeps its record; clinician and subadministrator views have no Delete.
 assert.equal(await page.evaluate(()=>rxDeleteButton({id:"z",patient:"d",name:"z",fulfillment:"stock",dispenseId:"q",status:"Draft"})),"");
 for(const r of ["Clinician","Subadministrator"]){await page.evaluate(r=>{role=r;render()},r);assert.equal(await page.locator('[data-action^="meddelete:"],[data-action^="rxdelete:"],[data-action^="recordsremoved:"]').count(),0,r)}await page.evaluate(()=>{role="Administrator";render()});
 // Wrong site address: nothing is asked of eNavvi, and the main address is offered.
 await page.evaluate(()=>{db.rxOrders.push({...clone(db.rxOrders[0]),id:"dr",status:"Draft",signedAt:""});enavviServer={enabled:true,origin:"https://uat.enavvi.test",embedKey:"k",embedOrigin:"https://edgeclinicalehr.com",environment:"uat"};window.calls=0;enavviPost=async()=>{calls++;return {}};enavviModal("dr")});
 await page.getByText("Open EdgeClinical at its main address").waitFor();assert.equal(await page.getByRole("link",{name:"Go to edgeclinicalehr.com"}).getAttribute("href"),"https://edgeclinicalehr.com/app");assert.deepEqual(await page.evaluate(()=>[calls,getRx("dr").chartPrompt]),[0,undefined]);
 assert.deepEqual(errors,[]);console.log("Medication and prescription delete, restore, permissions and eNavvi address check passed.");
 }finally{await browser?.close();server.kill()}})().catch(e=>{console.error(e);console.error(logs);process.exitCode=1});
