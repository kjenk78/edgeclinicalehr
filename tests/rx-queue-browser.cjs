const {chromium}=require("playwright"),assert=require("node:assert/strict"),{spawn}=require("node:child_process");
const port=18947,base="http://127.0.0.1:"+port,auth="Bearer mock:admin@example.invalid";
const server=spawn(process.execPath,["server.mjs"],{cwd:require("node:path").join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_AUTH:"mock",EDGE_STORE:"memory",OWNER_EMAIL:"admin@example.invalid"},stdio:["ignore","pipe","pipe"]});
let logs="";server.stdout.on("data",d=>logs+=d);server.stderr.on("data",d=>logs+=d);
const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:auth,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(r.status,200,await r.clone().text());return r.json()};
(async()=>{let browser;try{
 for(let i=0;i<100;i++){try{await fetch(base+"/api/config");break}catch{await new Promise(r=>setTimeout(r,100))}}
 const c=(await api("/api/session")).db.clinics[0],clinic=c.id,phen="phentermine hydrochloride 37.5 MG Oral Tablet",sert="sertraline 50 MG Oral Tablet";
 await api("/api/records",{upserts:[{coll:"staff",item:{id:"ada",clinic,name:"Ada Prescriber",role:"Clinician",email:"ada@example.invalid",erx:true,adminLink:"admin@example.invalid"}},
  {coll:"clinics",item:{...c,integrations:{erx:{vendor:"eNavvi",connected:true}}}},
  {coll:"patients",item:{id:"q",name:"Fictional Patient",clinic,dob:"1980-01-01",ins:"Self pay",dx:[["E66.9","Obesity, unspecified"]],medications:[],portalAccess:{status:"No access"}}}]});
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const page=await browser.newPage({viewport:{width:1360,height:1100}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
 await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");await page.evaluate(()=>{enavviServer={enabled:false};selectedPatient="q";chartTab="Overview";nav("chart");rxForm("q")});
 const form=page.locator('form[data-form="rxorder"]'),f=n=>form.locator('[name="'+n+'"]'),next=form.getByRole("button",{name:"Save & add another"});
 const fill=async(name,strength,freq)=>{await form.waitFor();await page.waitForTimeout(350);await f("name").fill(name);await f("strength").fill(strength);await f("dose").fill("1 tablet");await form.locator('select[data-erx="route"]').selectOption({label:"Oral"});await form.locator('select[data-erx="frequency"]').selectOption({label:{"every morning":"Every morning (QAM)","at bedtime":"At bedtime (QHS)","once daily":"Once daily (QD)"}[freq]});await f("daysSupply").fill("30");await f("quantity").fill("30 tablets")};
 // Incomplete orders aren't saved, and the button doesn't change what Save draft does afterwards.
 await next.click();assert.equal(await page.evaluate(()=>rxReady("q").length),0);assert.equal(await form.locator('[name="nextRx"]').count(),0);
 await fill(phen,"37.5 MG Oral Tablet","every morning");await f("pharmacy").fill("Manual Pharmacy");await form.getByText(/NDC 00000-353-01 matched · Schedule IV/).waitFor();
 // Editing the strength drops the code and explains why.
 await f("strength").fill("15 MG Oral Tablet");await form.getByText(/doesn’t match the medication name/).waitFor();assert.equal(await f("productCode").inputValue(),"");
 await f("strength").fill("37.5 MG Oral Tablet");await form.getByText(/NDC 00000-353-01 matched/).waitFor();
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-form.png"});
 await next.click();await form.getByText(/1 other draft prescription/).waitFor();await page.waitForTimeout(300);
 assert.deepEqual([await f("name").inputValue(),await f("pharmacy").inputValue(),await f("provider").inputValue(),await f("indication").inputValue()],["","Manual Pharmacy","Ada Prescriber","Obesity, unspecified (E66.9)"]);
 await fill(sert,"50 MG Oral Tablet","at bedtime");await form.getByText(/NDC 00000-941-01 matched/).waitFor();await next.click();await form.getByText(/2 other draft prescriptions/).waitFor();
 await fill("handwritten drug","5 mg","once daily");await form.getByText(/No exact product code/).waitFor();await form.getByRole("button",{name:"Save draft"}).click();
 const q=page.locator('form[data-form="rxqueue"]');await q.waitFor();assert.equal(await q.locator(".rxq-item").count(),3);assert.equal(await q.getByText("No product code: enter this drug in eNavvi by hand").count(),1);
 const send=q.getByRole("button",{name:"Send selected in eNavvi"});await send.click();await page.getByText("Choose whether each medication goes on the medication list.").waitFor();assert.equal(await q.count(),1);
 await q.getByRole("button",{name:"Yes to all"}).click();const item=n=>q.locator(".rxq-item",{hasText:n});await item(sert).locator("select").selectOption("no");await item("handwritten").locator('input[type="checkbox"]').uncheck();
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-queue.png"});
 await send.click();const rec=page.locator('form[data-form="enavvibatch"]');await rec.waitFor();assert.equal(await rec.locator(".rxq-result").count(),2);assert.equal(await rec.locator("details.rxq-copy").count(),2);
 const state=async()=>(await api("/api/session")).db;let db=await state();assert.deepEqual(db.patients.find(x=>x.id==="q").medications.map(m=>m.name),[phen]);
 assert.equal(db.rxOrders.find(r=>r.name===phen).productCode.packageNdc,"00000-353-01");assert.equal(db.rxOrders.find(r=>r.name==="handwritten drug").productCode,null);assert.equal(db.rxOrders.find(r=>r.name==="handwritten drug").chartPrompt,undefined);
 await rec.locator("select").nth(0).selectOption("sent");await rec.locator("select").nth(1).selectOption("draft");await rec.locator('[name="confirmed"]').check();
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-results.png",fullPage:true});
 await rec.getByRole("button",{name:"Save results"}).click();await q.waitFor();assert.equal(await q.locator(".rxq-item").count(),2);await page.evaluate(()=>EdgeSync.flushConfirmed());
 db=await state();assert.equal(db.rxOrders.find(r=>r.name===phen).status,"Sent via eNavvi");assert.equal(db.rxOrders.find(r=>r.name===sert).status,"Draft");
 const p=db.patients.find(x=>x.id==="q");assert.equal(p.medications.length,1);assert.equal(p.medications[0].lastPrescription.status,"Sent via eNavvi");assert.match(p.medications[0].source,/^Prescribed via eNavvi/);
 // Undo: a new entry is withdrawn, an updated entry is restored, and an entry edited since is left alone.
 const undo=await page.evaluate(()=>{const p=P("q"),now=()=>new Date().toISOString(),mk=(id,x)=>{const r={id,clinic:clinicId,patient:"q",encounter:"",name:"undodrug",strength:"5 mg",dose:"1 tablet",route:"by mouth",frequency:"once daily",quantity:"30",refills:0,indication:"T",pharmacy:"M",provider:"Ada Prescriber",date:today(),status:"Draft",createdAt:now(),events:[],...x};db.rxOrders.push(r);return r};
  let out={},r=mk("u1");applyChartAnswer("u1",true,now());let m=p.medications.at(-1);out.added=m.status;out.ok=undoChartAnswer(r,now());out.error=m.status;out.reset=[r.chartPrompt,r.chartMedication,p.erxChoices.some(c=>c.orderId==="u1")];
  p.medications.push({id:"keep",name:"olddrug",strength:"5 mg",dose:"2 tablets",route:"by mouth",frequency:"at bedtime",indication:"T",status:"Active",source:"Clinician recorded",history:[]});
  r=mk("u2",{name:"olddrug"});applyChartAnswer("u2",true,now());m=p.medications.find(x=>x.id==="keep");out.updated=m.dose;undoChartAnswer(r,now());out.restored=[m.dose,m.source,m.status,m.history.length,m.prescriptionHistory];
  applyChartAnswer("u2",true,now());m.dose="9 tablets";out.edited=undoChartAnswer(r,now());out.left=m.dose;m.dose=r.dose;
  close();enavviBatchModal(["u1","u2"]);return out});
 assert.deepEqual(undo,{added:"Active",ok:true,error:"Entered in error",reset:[undefined,undefined,false],updated:"1 tablet",restored:["2 tablets","Clinician recorded","Active",1,undefined],edited:false,left:"9 tablets"});
 // The same choice on the results screen.
 await page.evaluate(()=>{for(const id of ["u1","u2"])getRx(id).chartPrompt??="declined";close();enavviBatchModal(["u1","u2"])});await rec.waitFor();assert.equal(await rec.locator('select[name="result_u1"] option[value="undo"]').count(),0);
 await rec.locator('select[name="result_u1"]').selectOption("draft");await rec.locator('select[name="result_u2"]').selectOption("undo");await rec.locator('[name="confirmed"]').check();await rec.getByRole("button",{name:"Save results"}).click();await q.waitFor();
 assert.deepEqual(await page.evaluate(()=>[P("q").medications.find(x=>x.id==="keep").dose,getRx("u2").status]),["2 tablets","Draft"]);
 await page.evaluate(()=>{db.rxOrders=db.rxOrders.filter(r=>!["u1","u2"].includes(r.id));close()});
 // Editing an entry the form's lists don't cover keeps its status and source.
 const errId=await page.evaluate(()=>P("q").medications.find(m=>m.status==="Entered in error").id);await page.evaluate(id=>medForm("q",id),errId);const mf=page.locator('form[data-form="medication"]');await mf.waitFor();
 assert.deepEqual([await mf.locator('[name="status"]').inputValue(),await mf.locator('[name="source"]').inputValue()],["Entered in error","Prescribed in eNavvi (sending not confirmed)"]);
 await mf.locator('[name="notes"]').fill("Checked");await mf.getByRole("button",{name:"Save medication"}).click();await mf.waitFor({state:"detached"});assert.deepEqual(await page.evaluate(id=>{const m=P("q").medications.find(x=>x.id===id);return [m.status,m.notes]},errId),["Entered in error","Checked"]);
 // Embedded eNavvi: the page posts every matched order, and only after eNavvi's own window asks to sign in.
 await page.route("https://uat.enavvi.test/**",r=>r.fulfill({contentType:"text/html",body:'<script>window.got=[];addEventListener("message",e=>{got.push(e.data);document.title=JSON.stringify(got)});parent.postMessage({type:"enavvi-embed-ready",codeChallenge:"x".repeat(43)},"*")</script>'}));
 await page.evaluate(()=>{enavviServer={enabled:true,origin:"https://uat.enavvi.test",embedKey:"ek",environment:"uat"};window.sentOrders=[];enavviPost=async(action,b)=>action==="status"?{onRoster:true}:action==="sign-in-code"?{code:"C"}:(sentOrders.push(b.orders),{patient:{firstName:"F",lastName:"P",email:"f@example.invalid"},notSent:[],orders:b.orders.map((id,i)=>i?{orderId:id,reason:"product"}:{orderId:id,packageNdc:"00000-941-01",item:{ndc:"00000094101",rx:{directions:"d"}}})});
  let ids=rxReady("q").map(r=>r.id);for(let id of ids)getRx(id).chartPrompt="declined";enavviBatchModal(ids)});
 const inner=async()=>JSON.parse(await page.frames().find(f=>f.url().startsWith("https://uat.enavvi.test")).title()||"[]");
 await page.getByText("Prescriptions passed to eNavvi").waitFor();await page.waitForTimeout(400);let got=await inner();assert.deepEqual(got.map(x=>x.type),["enavvi-embed-code","enavvi-embed-prefill"]);assert.equal(got[1].payload.items.length,1);assert.equal((await page.evaluate(()=>sentOrders))[0].length,2);
 await page.getByText("Enter these in eNavvi by hand:").waitFor();await page.getByRole("button",{name:"reopen with patient details only"}).click();await page.waitForTimeout(500);got=await inner();assert.equal(got[1].payload.items,undefined);assert.equal(got[1].payload.patient.lastName,"P");
 assert.deepEqual(errors,[]);console.log("Save and add another, product codes, send-together list and results passed.");
 }finally{await browser?.close();server.kill()}})().catch(e=>{console.error(e);console.error(logs);process.exitCode=1});
