// Allergy, diagnosis and history checks in the prescription window. Fictional patient only.
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),{spawn}=require("node:child_process");
const port=18971,base="http://127.0.0.1:"+port,auth="Bearer mock:admin@example.invalid";
const child=spawn(process.execPath,["server.mjs"],{cwd:require("node:path").join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_AUTH:"mock",EDGE_STORE:"memory",OWNER_EMAIL:"admin@example.invalid"},stdio:["ignore","pipe","pipe"]});
let logs="";child.stdout.on("data",d=>logs+=d);child.stderr.on("data",d=>logs+=d);
const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:auth,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!r.ok)throw Error("HTTP "+r.status+" "+await r.text());return r.json()};
(async()=>{
 let browser;
 try{
  for(let i=0;i<100;i++){try{await fetch(base+"/api/config");break}catch{await new Promise(r=>setTimeout(r,100))}}
  const {db}=await api("/api/session"),clinic=db.clinics[0].id;
  const p={id:"hx1",clinic,name:"Fictional Casey Sample",dob:"1990-05-05",sex:"Female",ins:"Self pay",allergies:"Penicillin (rash); peanuts",dx:[["F50.2","Bulimia nervosa"]],meds:[],vaccines:[],medications:[{id:"m1",name:"sertraline",strength:"50 mg",status:"Active"}],intakes:[{id:"i1",kind:"",at:"2026-12-01T00:00:00Z",hh:{heart:["High blood pressure"],medical:["Seizures / epilepsy","Unsure"],mental:[],medicalOther:"mother had asthma",pregnancy:"No",drugs:"No"}}]};
  const q={...p,id:"hx2",name:"Fictional Jordan Example",allergies:"",dx:[],intakes:[],medications:[]};
  await api("/api/records",{upserts:[{coll:"patients",item:p},{coll:"patients",item:q}]});
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  const page=await browser.newPage({viewport:{width:1200,height:1000}}),errors=[],sent=[];
  page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(r.url().includes("/medication-intelligence/"))sent.push(r.postData()||"")});
  await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
  await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
  const box=page.locator(".edge-med-review"),shot=async n=>{if(process.env.SHOTS){await box.scrollIntoViewIfNeeded();await box.screenshot({path:process.env.SHOTS+"/"+n+".png"})}};
  const order=async(id,drug)=>{await page.evaluate(x=>{close();rxForm(x)},id);await page.locator('form[data-form="rxorder"] input[name="name"]').fill(drug)};
  await order("hx1","bupropion");
  await box.getByText(/Contraindicated · bupropion with seizures or epilepsy/).waitFor();
  const t=await box.innerText();
  assert.match(t,/Contraindicated · bupropion with bulimia or anorexia nervosa/);assert.match(t,/Seizures \/ epilepsy.*patient's history form/);assert.match(t,/F50\.2 Bulimia nervosa \(diagnosis\)/);
  assert.match(t,/Monitor · bupropion with high blood pressure/);assert.match(t,/peanuts/);assert.match(t,/not yet reviewed by a pharmacist/);assert.doesNotMatch(t,/asthma/i);
  assert.match(await box.locator(".edge-med-label").getAttribute("href"),/^https:\/\/dailymed\.nlm\.nih\.gov\/dailymed\/search\.cfm\?labeltype=human&query=bupropion$/);
  await shot("bupropion");
  await order("hx1","amoxicillin");await box.getByText("Allergy · amoxicillin",{exact:true}).waitFor();await shot("amoxicillin");
  await order("hx1","phentermine");await box.getByText("Other contraindications NLM lists for phentermine").waitFor();await shot("phentermine");
  await order("hx2","metformin");await box.getByText(/No allergies are documented on this chart/).waitFor();assert.match(await box.innerText(),/nothing to compare/);assert.match(await box.innerText(),/does NOT mean/);
  await order("hx2","Fictional compound X");await box.getByText(/was NOT checked/).waitFor();
  // Reviewing the whole list checks each current medication.
  await page.evaluate(()=>{close();medReviewForm("hx1")});await box.getByText(/matched RxNorm/).waitFor();
  // Each medication order shows its order date, or the day it was entered when none was saved.
  await page.evaluate(()=>{close();const base={clinic:clinicId,patient:"hx1",name:"metformin",strength:"500 mg",dose:"500 mg",route:"by mouth",frequency:"daily",quantity:"30",refills:0,status:"Draft",events:[]};
    db.rxOrders.push({...base,id:"o1",date:"2026-12-30"},{...base,id:"o2",date:"",createdAt:"2026-12-16T02:00:00Z"});document.body.insertAdjacentHTML("beforeend",'<div id="rxt" style="position:fixed;inset:0;z-index:999;background:#fff;padding:20px">'+rxTable(rxFor("hx1"))+"</div>")});
  assert.deepEqual(await page.locator("#rxt .rx-date").allInnerTexts(),["Dec 30, 2026","Dec 15, 2026"]);assert.match(await page.locator("#rxt th").nth(1).innerText(),/order date/i);
  if(process.env.SHOTS)await page.locator("#rxt").screenshot({path:process.env.SHOTS+"/orders.png"});
  // The checks never carry the patient's name, date of birth or record number.
  assert.ok(sent.length>5&&sent.every(x=>!/Casey|Jordan|1990-05-05|hx1|hx2/.test(x)));
  assert.deepEqual(errors,[]);
  console.log("Allergy, diagnosis and history checks passed in the browser.");
 }finally{await browser?.close();child.kill()}
})().catch(e=>{console.error(e);console.error(logs);process.exitCode=1});
