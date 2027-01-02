const {chromium}=require("playwright"),assert=require("node:assert/strict"),{spawn}=require("node:child_process");
const port=18946,base="http://127.0.0.1:"+port,auth="Bearer mock:admin@example.invalid";
const server=spawn(process.execPath,["server.mjs"],{cwd:require("node:path").join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_AUTH:"mock",EDGE_STORE:"memory",OWNER_EMAIL:"admin@example.invalid"},stdio:["ignore","pipe","pipe"]});
let logs="";server.stdout.on("data",d=>logs+=d);server.stderr.on("data",d=>logs+=d);
const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:auth,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(r.status,200,await r.clone().text());return r.json()};
(async()=>{let browser;try{
 for(let i=0;i<100;i++){try{await fetch(base+"/api/config");break}catch{await new Promise(r=>setTimeout(r,100))}}
 const c=(await api("/api/session")).db.clinics[0],clinic=c.id,at="2026-12-01T10:00:00Z",name="fictionalol 10 MG Oral Tablet",strength="10 MG Oral Tablet";
 const pharm={source:"NPPES",npi:"1234567893",name:"Fictional Pharmacy",address1:"1 Main St",address2:"",city:"Nashville",state:"TN",zip:"37201"},pharmLabel="Fictional Pharmacy · 1 Main St · Nashville, TN 37201";
 const med={name,strength,dose:"1 tablet",route:"by mouth",frequency:"twice daily",indication:"Fictional (Z00.0)",status:"Active",source:"Clinician recorded",history:[]};
 const staff=x=>({coll:"staff",item:{id:"ada",clinic,name:"Ada Prescriber",role:"Clinician",email:"ada@example.invalid",erx:true,...x}});
 await api("/api/records",{upserts:[staff(),
  {coll:"clinics",item:{...c,integrations:{...(c.integrations||{}),erx:{vendor:"eNavvi",connected:true}}}},
  {coll:"patients",item:{id:"rf",name:"Fictional Patient",clinic,dob:"1980-01-01",ins:"Self pay",dx:[],medications:[{id:"m1",...med},{id:"m2",...med,name:"stoppedine 5 MG Oral Tablet",status:"Discontinued"}],portalAccess:{status:"No access"}}},
  {coll:"rxOrders",item:{id:"old",clinic,patient:"rf",...med,status:"Signed • not sent",signedAt:at,createdAt:at,date:"2026-12-01",quantity:"60 tablets",refills:3,pharmacy:pharmLabel,pharmacyDirectory:pharm,provider:"Ada Prescriber",chartMedication:"m1",events:[]}}]});
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const page=await browser.newPage({viewport:{width:1360,height:1000}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
 const load=async()=>{await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");await page.evaluate(()=>{enavviServer={enabled:false};selectedPatient="rf";chartTab="Overview";nav("chart")})};
 const refills=()=>page.locator('[data-action^="medrefill:"]');
 // An administrator who isn't linked to a prescriber sees no Refill button and can't open it.
 await load();await page.getByText(name).first().waitFor();assert.equal(await refills().count(),0);
 await page.evaluate(()=>refillMed("rf","m1"));assert.equal(await page.locator('form[data-form="rxorder"]').count(),0);
 await api("/api/records",{upserts:[staff({adminLink:"admin@example.invalid"})]});await load();await refills().first().waitFor();
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-chart.png"});
 await page.evaluate(()=>{chartTab="Medications / vaccines";render()});assert.equal(await page.locator('.med-table [data-action="medrefill:rf:m1"]').count(),1);assert.equal(await page.locator('[data-action="medrefill:rf:m2"]').count(),0);
 await page.locator('.med-table [data-action="medrefill:rf:m1"]').click();
 const form=page.locator('form[data-form="rxorder"]'),v=n=>form.locator('[name="'+n+'"]').inputValue();await form.waitFor();await page.waitForTimeout(300);
 assert.deepEqual([await v("name"),await v("strength"),await v("dose"),await v("route"),await v("frequency"),await v("quantity"),await v("refills"),await v("pharmacy"),await v("provider"),await v("indication")],[name,strength,"1 tablet","by mouth","twice daily","60 tablets","0",pharmLabel,"Ada Prescriber","Fictional (Z00.0)"]);
 assert.equal(JSON.parse(await v("pharmacyDirectory")).npi,pharm.npi);
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-refill.png"});
 await form.locator('select[data-erx="frequency"]').selectOption({label:"Once daily (QD)"});await form.locator('[name="daysSupply"]').fill("60");await form.getByRole("button",{name:"Save draft"}).click();
 await page.getByRole("button",{name:"Prescribe in eNavvi"}).click();await page.getByRole("button",{name:"Yes, update and continue"}).waitFor();
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-prompt.png"});
 await page.getByRole("button",{name:"Yes, update and continue"}).click();const rec=page.locator('form[data-form="enavvirecord"]');await rec.waitFor();
 const state=async()=>(await api("/api/session")).db;let db=await state(),p=db.patients.find(x=>x.id==="rf");
 assert.equal(p.medications.length,2);assert.equal(p.medications[0].frequency,"once daily");assert.match(p.medications[0].source,/sending not confirmed/);assert.equal(p.medications[0].history.length,1);
 // Not asked twice, and recording it as sent afterwards doesn't duplicate or fail.
 await rec.locator('[name="confirmed"]').check();await rec.getByRole("button",{name:"Record as sent via eNavvi"}).click();await page.evaluate(()=>EdgeSync.flushConfirmed());
 db=await state();p=db.patients.find(x=>x.id==="rf");let o=db.rxOrders.find(x=>x.id!=="old");assert.equal(o.status,"Sent via eNavvi");assert.equal(p.medications.length,2);assert.equal(p.medications[0].prescriptionHistory.length,1);assert.equal(p.medications[0].lastPrescription.status,"Sent via eNavvi");
 // A new medication: No leaves the chart alone; Yes adds it once and follows a later draft edit.
 const draft=async(id,n)=>{await page.evaluate(([id,n,strength])=>{db.rxOrders.push({id,clinic:clinicId,patient:"rf",encounter:"",name:n,strength,dose:"1 tablet",route:"by mouth",frequency:"at bedtime",quantity:"30",refills:0,indication:"Test",pharmacy:"Manual",provider:"Ada Prescriber",date:today(),status:"Draft",createdAt:new Date().toISOString(),events:[]});save();enavviModal(id)},[id,n,strength])};
 await draft("n1","newdrugone 10 MG Oral Tablet");await page.getByRole("button",{name:"No, continue to eNavvi"}).click();await rec.waitFor();assert.equal((await state()).patients.find(x=>x.id==="rf").medications.length,2);
 await draft("n2","newdrugtwo 10 MG Oral Tablet");await page.getByRole("button",{name:"Yes, add and continue"}).click();await rec.waitFor();p=(await state()).patients.find(x=>x.id==="rf");assert.equal(p.medications.length,3);assert.equal(p.erxChoices.length,3);
 await page.evaluate(()=>{close();rxForm("rf","n2")});await form.waitFor();await form.locator('[name="dose"]').fill("2 tablets");await form.locator('[name="daysSupply"]').fill("30");await form.getByRole("button",{name:"Save draft"}).click();await page.evaluate(()=>EdgeSync.flushConfirmed());
 p=(await state()).patients.find(x=>x.id==="rf");assert.equal(p.medications.length,3);assert.equal(p.medications[2].dose,"2 tablets");
 await page.evaluate(()=>enavviModal("n2"));await rec.waitFor();assert.equal(await page.getByRole("button",{name:"Yes, add and continue"}).count(),0);
 // Starting a visit shows Refill in the chart panel beside the note.
 await page.evaluate(()=>{close();newNote("rf")});await page.waitForTimeout(500);assert.ok(await page.locator('.note-context [data-action="medrefill:rf:m1"]').count()>=1);
 assert.deepEqual(errors,[]);console.log("Refill visibility, prefill, eNavvi medication-list prompt and recording passed.");
 }finally{await browser?.close();server.kill()}})().catch(e=>{console.error(e);console.error(logs);process.exitCode=1});
