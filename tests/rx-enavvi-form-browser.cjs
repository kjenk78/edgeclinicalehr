const {chromium}=require("playwright"),assert=require("node:assert/strict"),{spawn}=require("node:child_process");
const port=18967,base="http://127.0.0.1:"+port,auth="Bearer mock:admin@example.invalid";
const server=spawn(process.execPath,["server.mjs"],{cwd:require("node:path").join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_AUTH:"mock",EDGE_STORE:"memory",OWNER_EMAIL:"admin@example.invalid"},stdio:["ignore","pipe","pipe"]});
let logs="";server.stdout.on("data",d=>logs+=d);server.stderr.on("data",d=>logs+=d);
const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:auth,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(r.status,200,await r.clone().text());return r.json()};
(async()=>{let browser;try{
 for(let i=0;i<100;i++){try{await fetch(base+"/api/config");break}catch{await new Promise(r=>setTimeout(r,100))}}
 const clinic=(await api("/api/session")).db.clinics[0].id;
 await api("/api/records",{upserts:[{coll:"patients",item:{id:"ev",name:"Fictional Patient",clinic,dob:"1980-01-01",ins:"Self pay",medications:[],dx:[["G62.9","Polyneuropathy, unspecified"]],portalAccess:{status:"No access"}}},{coll:"staff",item:{id:"ada",clinic,name:"Ada Prescriber",role:"Clinician",email:"ada@example.invalid",adminLink:"admin@example.invalid"}}]});
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const page=await browser.newPage({viewport:{width:1360,height:1150}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
 await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
 const form=page.locator('form[data-form="rxorder"]'),f=n=>form.locator('[name="'+n+'"]'),v=n=>f(n).inputValue(),pick=n=>form.locator('select[data-erx="'+n+'"]');
 const open=async()=>{await page.evaluate(()=>{close();enavviServer={enabled:false};rxForm("ev")});await form.waitFor();await page.waitForTimeout(250)};
 const search=async(text,name)=>{await f("name").pressSequentially(text,{delay:20});await page.getByRole("option",{name}).first().click();await page.waitForTimeout(600)};
 // Nothing on file: the product fills dose, route and method. Frequency is never guessed.
 await open();await search("pregabalin 150",/^pregabalin 150 MG Oral Capsule/i);
 assert.deepEqual([await v("method"),await v("dose"),await v("route"),await v("frequency"),await v("daysSupply"),await v("quantity")],["Take","1 capsule","by mouth","","",""]);
 await form.getByText(/No saved standard for this medication/).waitFor();
 await form.getByRole("button",{name:"Save draft"}).click();assert.equal(await form.count(),1);// Frequency and days supply are still required.
 await pick("frequency").selectOption({label:"3× daily (TID)"});await form.getByRole("button",{name:"30 days",exact:true}).click();assert.equal(await v("quantity"),"90 capsules");
 await pick("frequency").selectOption({label:"Twice daily (BID)"});assert.equal(await v("quantity"),"60 capsules");await pick("frequency").selectOption({label:"3× daily (TID)"});
 await form.getByText("Patient directions: Take 1 capsule by mouth three times daily").waitFor();
 if(process.env.SHOT){await f("method").scrollIntoViewIfNeeded();await f("name").evaluate(x=>x.scrollIntoView({block:"start"}));await page.screenshot({path:process.env.SHOT+"-form.png"})}
 await f("pharmacy").fill("Manual Pharmacy");await f("rxStandard").check();await form.getByRole("button",{name:"Save draft"}).click();await page.evaluate(()=>EdgeSync.flushConfirmed());
 const order=async()=>(await api("/api/session")).db.rxOrders;let o=(await order())[0];
 assert.deepEqual([o.method,o.dose,o.route,o.frequency,o.daysSupply,o.quantity,o.rxStandard],["Take","1 capsule","by mouth","three times daily",30,"90 capsules",true]);
 await page.getByText("Days supply",{exact:true}).waitFor();assert.match(await page.evaluate(id=>enavviSummary(getRx(id)),o.id),/Sig: Take 1 capsule by mouth three times daily\nQuantity: 90 capsules · Days supply: 30/);
 // An unsigned draft sets no standard. Once signed, picking the drug fills everything, and every field can change.
 await open();await search("pregabalin 150",/^pregabalin 150 MG Oral Capsule/i);assert.equal(await v("frequency"),"");
 await page.evaluate(id=>{const r=getRx(id);r.status="Signed • not sent";r.signedAt=new Date().toISOString()},o.id);
 await open();await search("pregabalin 150",/^pregabalin 150 MG Oral Capsule/i);
 assert.deepEqual([await v("method"),await v("dose"),await v("route"),await v("frequency"),await v("daysSupply"),await v("quantity"),await v("refills")],["Take","1 capsule","by mouth","three times daily","30","90 capsules","0"]);
 await form.getByText(/clinic’s saved standard.*Check every field/).waitFor();
 await pick("frequency").selectOption({label:"Twice daily (BID)"});assert.equal(await v("dose"),"1 capsule");await f("quantity").fill("45 capsules");await f("daysSupply").fill("14");assert.equal(await v("quantity"),"45 capsules");
 // The first click after picking a drug counts, even though it also moves focus off the drug field.
 await page.evaluate(()=>{for(const r of db.rxOrders)r.rxStandard=false});await open();await search("pregabalin 150",/^pregabalin 150 MG Oral Capsule/i);await pick("frequency").selectOption({label:"3× daily (TID)"});
 await form.getByRole("button",{name:"30 days",exact:true}).click();assert.deepEqual([await v("daysSupply"),await v("quantity")],["30","90 capsules"]);await page.evaluate(()=>{for(const r of db.rxOrders)r.rxStandard=true});
 // Changing the drug takes back the last drug's values.
 await open();await search("pregabalin 150",/^pregabalin 150 MG Oral Capsule/i);await f("name").fill("");await f("strength").fill("");await page.waitForTimeout(500);
 assert.deepEqual([await v("dose"),await v("route"),await v("frequency"),await v("daysSupply"),await v("quantity")],["","","","",""]);
 // Editing never refills blanks or changes saved directions.
 await page.evaluate(()=>{close();db.rxOrders.push({id:"legacy",clinic:clinicId,patient:"ev",encounter:"",name:"pregabalin 150 MG Oral Capsule",strength:"150 MG Oral Capsule",dose:"1 cap",route:"PO",frequency:"every 3 days at supper",quantity:"10",refills:0,indication:"x",pharmacy:"x",provider:"Ada Prescriber",date:today(),status:"Draft",events:[]});rxForm("ev","legacy")});await page.waitForTimeout(500);
 assert.deepEqual([await v("method"),await v("dose"),await v("route"),await v("frequency"),await v("daysSupply"),await v("quantity")],["","1 cap","PO","every 3 days at supper","","10"]);
 assert.equal(await pick("frequency").inputValue(),"other");assert.equal(await f("frequency").isVisible(),true);assert.equal(await f("route").isVisible(),false);
 // A narrow screen doesn't scroll sideways.
 await page.setViewportSize({width:390,height:844});assert.ok(await form.evaluate(x=>x.scrollWidth<=x.clientWidth+1));if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-phone.png"});
 assert.deepEqual(errors,[]);console.log("eNavvi lists, days supply, clinic standards and editable starting values passed.");
 }finally{await browser?.close();server.kill()}})().catch(e=>{console.error(e);console.error(logs);process.exitCode=1});
