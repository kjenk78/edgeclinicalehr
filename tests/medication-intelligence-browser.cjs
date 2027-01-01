// Actual server, mock identity and memory store; fictional medication list only.
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),{spawn}=require("node:child_process");
const port=18943,base="http://127.0.0.1:"+port,auth="Bearer mock:admin@example.invalid";
const child=spawn(process.execPath,["server.mjs"],{cwd:require("node:path").join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_AUTH:"mock",EDGE_STORE:"memory",OWNER_EMAIL:"admin@example.invalid"},stdio:["ignore","pipe","pipe"]});
let logs="";child.stdout.on("data",d=>logs+=d);child.stderr.on("data",d=>logs+=d);
const api=async(path,body,token=auth)=>{
 const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:token,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!r.ok)throw Error("HTTP "+r.status+" "+await r.text());return r.json()
};
(async()=>{
 let browser;
 try{
  for(let i=0;i<100;i++){try{await fetch(base+"/api/config");break}catch{await new Promise(r=>setTimeout(r,100))}}
  const {db}=await api("/api/session"),clinic=db.clinics[0].id;
  const p={id:"rx-test-patient",clinic,name:"Fictional Test Patient",dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],vaccines:[],medications:[{id:"m1",name:"Prozac",strength:"20 mg",dose:"20 mg",status:"Active",source:"Patient reported"}]};
  const n={id:"rx-test-note",clinic,patient:p.id,date:"2026-12-25",provider:"Fictional Provider",type:"Follow-up",specialty:"Primary care",status:"Draft",dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[],chief:"Fictional medication review",a:"Fictional assessment",p:"Fictional plan",psy:{tpl:"pcfu",v:{}}};
  await api("/api/records",{upserts:[{coll:"patients",item:p},{coll:"notes",item:n}]});
  const unauth=await fetch(base+"/api/medication-intelligence/search",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({query:"met"})});assert.equal(unauth.status,401);
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  const page=await browser.newPage({viewport:{width:1360,height:1000}});
  const errors=[],external=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>{const u=new URL(route.request().url());if(u.origin!==base){external.push({origin:u.origin,path:u.pathname,method:route.request().method(),hasBody:!!route.request().postData()});return route.abort()}return route.continue()});
  await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
  await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
  await page.evaluate(()=>rxForm("rx-test-patient"));
  const name=page.locator('form[data-form="rxorder"] input[name="name"]');
  await name.fill("tramadol");await page.locator(".edge-med-option").first().waitFor();
  await name.press("ArrowDown");await name.press("Enter");assert.equal((await name.inputValue()).toLowerCase(),"tramadol");
  await page.getByText("Potentially life-threatening serotonin syndrome.",{exact:true}).waitFor();
  assert.match(await page.locator(".edge-med-review").innerText(),/Limited check/);
  // Rapid query changes must not display stale results; manually entered drugs are accepted.
  await name.fill("metformin");await name.fill("Fictional compound X");
  await page.getByText("No catalog match. Manual medication entry is available.",{exact:true}).waitFor();
  assert.equal(await name.inputValue(),"Fictional compound X");
  await page.getByText(/Not automatically mapped — review manually/).waitFor();
  await page.evaluate(()=>{close();medForm("rx-test-patient","")});
  await page.locator("#modal-root button[aria-label=Close]").evaluate(e=>new Promise(resolve=>{const timer=setInterval(()=>{if(document.activeElement===e){clearInterval(timer);resolve()}},10);setTimeout(()=>{clearInterval(timer);resolve()},300)}));
  const medName=page.locator('form[data-form="medication"] input[name="name"]');
  await medName.fill("metformin 500");await page.getByRole("option").filter({hasText:"metformin hydrochloride 500 MG Oral Tablet"}).first().click();
  assert.match(await medName.inputValue(),/metformin hydrochloride 500 MG Oral Tablet/);
  assert.match(await page.locator('form[data-form="medication"] input[name="strength"]').inputValue(),/500 MG/);
  assert.equal(await page.locator('form[data-form="medication"] input[name="dose"]').inputValue(),"");
  await page.locator('form[data-form="medication"] button[type="submit"]').click();
  await page.waitForFunction(()=>P("rx-test-patient").medications.some(m=>m.name==="metformin hydrochloride 500 MG Oral Tablet"));
  await page.evaluate(()=>{close();medReviewForm("rx-test-patient")});
  await page.getByText(/2 of 2 medication entries matched RxNorm/).waitFor();
  assert.match(await page.locator(".edge-med-review").innerText(),/does NOT mean/);
  await page.evaluate(()=>{close();openClinicalEncounter(scoped("notes").find(n=>n.id==="rx-test-note"))});
  await page.locator('[data-action="psyaddmedrow"]').first().evaluate(e=>{for(let p=e.parentElement;p;p=p.parentElement){if(p.tagName==="DETAILS")p.open=true;if(p.classList.contains("sect-collapsed")){const h=p.querySelector(":scope > .composer-title");if(h)toggleSect(h)}}e.click()});
  const row=page.locator('#noteForm tr:not(.med-empty) input[name^="psyg_rxT_"][name$="_0"]:not([readonly])').first();
  await row.waitFor({state:"attached"});
  // Some template sections are collapsed; ensure the ordinary editable row is visible.
  await row.evaluate(e=>{for(let p=e.parentElement;p;p=p.parentElement){if(p.tagName==="DETAILS")p.open=true}});
  await row.fill("tramadol",{timeout:5000});
  await page.locator(".edge-med-option").first().waitFor();
  await row.press("ArrowDown");await row.press("Enter");
  assert.match(await row.inputValue(),/tramadol/i);
  await page.getByText("Potentially life-threatening serotonin syndrome.",{exact:true}).waitFor();
  assert.doesNotMatch(await page.evaluate(()=>buildText(noteDraft)),/draft, incomplete interaction library|Potentially life-threatening serotonin syndrome/);
  assert.deepEqual(errors,[]);
  // The existing workspace requests a static Google Fonts stylesheet; no medication or patient request may leave the origin.
  assert.ok(external.every(x=>x.origin==="https://fonts.googleapis.com"&&x.method==="GET"&&!x.hasBody&&["/css","/css2"].includes(x.path)),JSON.stringify(external));
  console.log("Medication autocomplete and limited safety review passed in actual mock server/browser.");
 }finally{await browser?.close();child.kill()}
})().catch(e=>{console.error(e);console.error(logs);process.exitCode=1});
