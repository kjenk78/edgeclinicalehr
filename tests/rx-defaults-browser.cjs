const {chromium}=require("playwright"),assert=require("node:assert/strict"),{spawn}=require("node:child_process");
const port=18945,base="http://127.0.0.1:"+port,auth="Bearer mock:admin@example.invalid";
const server=spawn(process.execPath,["server.mjs"],{cwd:require("node:path").join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_AUTH:"mock",EDGE_STORE:"memory",OWNER_EMAIL:"admin@example.invalid"},stdio:["ignore","pipe","pipe"]});
let logs="";server.stdout.on("data",d=>logs+=d);server.stderr.on("data",d=>logs+=d);
const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:auth,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(r.status,200,await r.clone().text());return r.json()};
(async()=>{let browser;try{
 for(let i=0;i<100;i++){try{await fetch(base+"/api/config");break}catch{await new Promise(r=>setTimeout(r,100))}}
 const clinic=(await api("/api/session")).db.clinics[0].id,at="2026-12-01T10:00:00Z";
 const rx=(id,x)=>({coll:"rxOrders",item:{id,clinic,patient:"rx-p",name:"phentermine hydrochloride 37.5 MG Oral Tablet",strength:"37.5 MG Oral Tablet",dose:"1/2 tablet",route:"by mouth",frequency:"every morning with food",quantity:"30",refills:0,indication:"x",pharmacy:"x",provider:"Ada Prescriber",date:"2026-12-01",status:"Signed • not sent",signedAt:at,createdAt:at,events:[],...x}});
 await api("/api/records",{upserts:[
  {coll:"patients",item:{id:"rx-p",name:"Fictional Patient",clinic,dob:"1980-01-01",ins:"Self pay",medications:[],dx:[["E66.9","Obesity, unspecified"],["F41.1","Generalized anxiety disorder"]],portalAccess:{status:"No access"}}},
  {coll:"staff",item:{id:"ada",clinic,name:"Ada Prescriber",role:"Clinician",email:"ada@example.invalid"}},
  {coll:"staff",item:{id:"bob",clinic,name:"Bob Prescriber",role:"Clinician",email:"bob@example.invalid"}},
  rx("rx1"),rx("rx2"),
  {coll:"stockItems",item:{id:"itm",clinic,name:"Fictional tablets",strength:"10 mg",unit:"Tablet",reorder:0}},
  {coll:"stockLots",item:{id:"lot",clinic,item:"itm",number:"L1",expiry:"2099-01-01"}}]});
 await api("/api/records",{upserts:[{coll:"stockMoves",item:{id:"mv",clinic,lot:"lot",delta:100,kind:"Received",reason:"Fictional receipt",date:"2026-12-01",at,by:"Test"}}]});
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const page=await browser.newPage({viewport:{width:1360,height:1000}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
 await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
 await page.evaluate(()=>rxForm("rx-p"));const form=page.locator('form[data-form="rxorder"]'),f=n=>form.locator('[name="'+n+'"]');
 await page.waitForFunction(()=>document.querySelector('form[data-form="rxorder"] [name="indication"]')?.value);
 assert.equal(await f("indication").inputValue(),"Obesity, unspecified (E66.9); Generalized anxiety disorder (F41.1)");
 assert.equal(await f("provider").inputValue(),"Ada Prescriber");
 await form.getByRole("button",{name:"Remove Generalized anxiety disorder (F41.1)"}).click();assert.equal(await f("indication").inputValue(),"Obesity, unspecified (E66.9)");
 await f("indication").click();await form.getByRole("option",{name:/Generalized anxiety/}).click();assert.match(await f("indication").inputValue(),/E66\.9\); Generalized/);
 await f("indication").fill("Typed reason");assert.equal(await form.locator(".erx-chip").count(),1);
 await f("name").fill("phentermine hydrochloride 37.5 MG Oral Tablet");await f("strength").fill("37.5 MG Oral Tablet");await f("strength").press("Tab");
 await page.waitForFunction(()=>document.querySelector('form[data-form="rxorder"] [name="dose"]').value==="1/2 tablet");
 await f("dose").fill("2 tablets");await f("strength").fill("15 MG Oral Tablet");await f("strength").press("Tab");await page.waitForTimeout(100);assert.equal(await f("dose").inputValue(),"2 tablets");
 await f("route").click();await form.getByRole("option",{name:"by mouth",exact:true}).click();assert.equal(await f("route").inputValue(),"by mouth");
 await f("frequency").click();await form.getByRole("option",{name:/every morning with food/}).click();await f("frequency").click();await form.getByRole("option",{name:"for 14 days"}).click();
 assert.equal(await f("frequency").inputValue(),"every morning with food for 14 days");await f("frequency").fill("my own directions");assert.equal(await f("frequency").inputValue(),"my own directions");
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-rx.png"});
 await page.evaluate(()=>{close();stockDetail("itm")});await page.getByRole("button",{name:"Set up instructions"}).click();const setup=page.locator('form[data-form="stockinstructions"]');
 for(const [i,v] of [["1 tablet","by mouth","once daily","30"],["1 tablet","by mouth","twice daily",""]].entries()){for(const [k,x] of ["dose","route","frequency","quantity"].map((k,j)=>[k,v[j]]))await setup.locator('[name="'+k+"_"+i+'"]').fill(x)}
 await setup.locator('[name="defaultChoice"][value="0"]').check();assert.equal(await setup.locator(".erx-list:visible").count(),0);
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-setup.png"});
 await setup.getByRole("button",{name:"Save instructions"}).click();
 await page.evaluate(()=>EdgeSync.flushConfirmed());assert.equal((await api("/api/session")).db.stockItems.find(x=>x.id==="itm").rxInstructions.length,2);
 await page.evaluate(()=>{close();stockRxOrderForm({patient:"rx-p",lot:"lot",id:"",encounter:""})});const so=page.locator('form[data-form="stockrxorder"]');
 await page.waitForFunction(()=>document.querySelector('form[data-form="stockrxorder"] [name="frequency"]')?.value==="once daily");
 assert.equal(await so.locator('[name="quantity"]').inputValue(),"30");await so.locator(".erx-instructions").selectOption("1");assert.equal(await so.locator('[name="frequency"]').inputValue(),"twice daily");
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-stock.png"});
 // The existing "prescribe from clinic stock" action must still open its own form.
 await page.evaluate(()=>{close();document.body.insertAdjacentHTML("beforeend",'<button id="stock-probe" data-action="stockrx:rx-p">probe</button>')});await page.evaluate(()=>document.querySelector("#stock-probe").click());await page.locator('form[data-form="stockrxlot"]').waitFor();await page.evaluate(()=>{document.querySelector("#stock-probe").remove();close()});
 const html=await page.evaluate(()=>enavviHandoffHtml([{id:"a",name:"DrugA",strength:"1",indication:"Obesity (E66.9)"},{id:"b",name:"DrugB",strength:"2",indication:"Pain"}],{patient:{firstName:"A",lastName:"B"},notSent:["phone number"],orders:[{orderId:"a",packageNdc:"00000-353-01",item:{ndc:"1",rx:{quantity:30,diagnosisCode:"E66.9"}}},{orderId:"b",reason:"product"}]}));assert.match(html,/Not sent: phone number/);assert.match(html,/DrugA · NDC 00000-353-01 · Diagnosis E66\.9/);assert.match(html,/by hand:<\/strong>.*DrugB/s);
 assert.deepEqual(errors,[]);console.log("Prescriber, dose, route, frequency memory, inventory instructions, indication and eNavvi hand-off passed.");
 }finally{await browser?.close();server.kill()}})().catch(e=>{console.error(e);console.error(logs);process.exitCode=1});
