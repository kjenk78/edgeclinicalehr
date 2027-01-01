// Diagnosis status, common list, clinic-used codes and live ICD-10-CM search. Fictional patients; the NLM answers are mocked.
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),{spawn}=require("node:child_process");
const port=18973,base="http://127.0.0.1:"+port,auth="Bearer mock:admin@example.invalid";
const child=spawn(process.execPath,["server.mjs"],{cwd:require("node:path").join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_AUTH:"mock",EDGE_STORE:"memory",OWNER_EMAIL:"admin@example.invalid"},stdio:["ignore","pipe","pipe"]});
let logs="";child.stdout.on("data",d=>logs+=d);child.stderr.on("data",d=>logs+=d);
const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:auth,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!r.ok)throw Error("HTTP "+r.status+" "+await r.text());return r.json()};
(async()=>{
 let browser;
 try{
  for(let i=0;i<100;i++){try{await fetch(base+"/api/config");break}catch{await new Promise(r=>setTimeout(r,100))}}
  const {db}=await api("/api/session"),clinic=db.clinics[0].id;
  const p={id:"dx1",clinic,name:"Fictional Casey Sample",dob:"1980-05-05",ins:"Self pay",allergies:"NKDA",dx:[["E66.9","Obesity, unspecified"],["G40.909","Epilepsy, unspecified"],["J06.9","Acute upper respiratory infection, unspecified"]],primaryDx:"G40.909",meds:[],vaccines:[],medications:[]};
  await api("/api/records",{upserts:[{coll:"patients",item:p},{coll:"patients",item:{...p,id:"dx2",name:"Fictional Jordan Example",dx:[]}}]});
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  const page=await browser.newPage({viewport:{width:1300,height:1000}}),errors=[],asked=[];let down=false;
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("https://clinicaltables.nlm.nih.gov/**",r=>{const q=new URL(r.request().url()).searchParams.get("terms");asked.push(q);return down?r.abort():r.fulfill({contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:JSON.stringify([1,["X"],null,/brucell/i.test(q)?[["A23.9","Brucellosis, unspecified"]]:/strep/i.test(q)?[["J02.0","Streptococcal pharyngitis"],["A49.1","Streptococcal infection, unspecified site"]]:[]])})});
  await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
  await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
  const shot=async n=>{if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/"+n+".png"})};
  const top=q=>page.evaluate(q=>dxLocalMatches(q).map(x=>x[0]),q);
  // Everyday words find the right code first.
  for(const [q,code] of [["strep throat","J02.0"],["UTI","N39.0"],["sore throat","J02.9"],["pharyngitis","J02.9"],["pink eye","H10.9"],["ear infection","H66.90"],["J02.0","J02.0"],["j020","J02.0"],["back pain","M54.50"],["stomach flu","A09"],["athlete's foot","B35.3"],["allergies","J30.1"],["high blood pressure","I10"],["low back","M54.50"]])
    assert.ok((await top(q)).slice(0,3).includes(code),q+" => "+await top(q));
  assert.deepEqual(await top("brucellosis"),[]);
  assert.ok(await page.evaluate(()=>codes.length>400&&new Set(codes.map(c=>c[0])).size===codes.length&&Object.keys(DX_WORDS).every(k=>codes.some(c=>c[0]===k))));
  // The full list fills in as you type; picking a code adds it to the chart and to this clinic's common list.
  await page.evaluate(()=>{chart("dx1");dxModal(P("dx1"))});
  const box=page.locator("#dxSearch"),out=page.locator("#dxResults");
  await box.fill("strep throat");await out.getByText("Full ICD-10-CM list (NLM)").waitFor();
  assert.deepEqual(await out.locator("strong").allInnerTexts(),["J02.0","J03.00","A49.1"]);await shot("dx-search");
  await box.fill("brucellosis");await out.getByText("Brucellosis, unspecified").click();
  await page.waitForFunction(()=>P("dx1").dx.some(d=>d[0]==="A23.9"));assert.deepEqual(await top("brucellosis"),["A23.9"]);
  await page.evaluate(()=>{dxModal(P("dx2"))});await box.fill("brucellosis");await out.locator('[data-action="adddx:A23.9"]').click();await page.waitForFunction(()=>P("dx2").dx.some(d=>d[0]==="A23.9"));
  // Anything that looks like patient details is never sent, and an outage keeps the common list.
  const n=asked.length;await page.evaluate(()=>dxModal(P("dx2")));
  for(const t of ["615-555-0100","6155550100","a@b.com","05/05/1980","1980-05-05","123-45-6789"]){await box.fill(t);await page.waitForTimeout(600)}assert.equal(asked.length,n);
  down=true;await box.fill("strep throat");await out.getByText(/can.t be reached right now/).waitFor();assert.match(await out.innerText(),/J02\.0/);
  // Resolve, make inactive, restore and remove.
  const set=async(code,status,note="")=>{await page.evaluate(c=>{close();dxStatusForm("dx1",c)},code);await page.locator('#modal-root input[value="'+status+'"]').check();if(note)await page.locator('#modal-root [name="note"]').fill(note);if(status==="Resolved")await shot("dx-status");await page.locator('#modal-root button[type="submit"]').click();await page.waitForFunction(()=>!document.querySelector("#modal-root form"))};
  await set("J06.9","Resolved","Better in a week");await set("G40.909","Inactive");
  let s=await page.evaluate(()=>{const p=P("dx1");return {dx:p.dx.map(d=>d[0]),past:p.dxPast.map(d=>[d.code,d.status]),primary:p.primaryDx,face:cpFace(p)}});
  assert.deepEqual(s.dx,["E66.9","A23.9"]);assert.deepEqual(s.past,[["J06.9","Resolved"],["G40.909","Inactive"]]);assert.equal(s.primary,"");assert.match(s.face,/Resolved or inactive diagnoses/);
  await page.evaluate(()=>{chart("dx1")});await page.getByText("2 resolved or inactive").waitFor();await shot("dx-summary");
  await page.evaluate(()=>{chartTab="Diagnoses";render()});await page.locator(".dx-past summary").click();await page.getByText(/Better in a week/).waitFor();await shot("dx-list");
  await page.evaluate(()=>EdgeSync.flush());
  const saved=(await api("/api/session")).db.patients.find(x=>x.id==="dx1");assert.equal(saved.dxPast.length,2);assert.equal(saved.dx.length,2);
  // The medication check still sees the inactive seizure diagnosis.
  await page.evaluate(()=>rxForm("dx1"));await page.locator('form[data-form="rxorder"] input[name="name"]').fill("bupropion");await page.getByText(/G40\.909 Epilepsy, unspecified \(inactive diagnosis\)/).waitFor();
  await set("G40.909","Active");await set("J06.9","Remove");
  s=await page.evaluate(()=>({dx:P("dx1").dx.map(d=>d[0]),past:P("dx1").dxPast}));assert.deepEqual(s.dx,["E66.9","A23.9","G40.909"]);assert.deepEqual(s.past,[]);
  // A future date is refused.
  await page.evaluate(()=>saveDxStatus({pid:"dx1",code:"E66.9",status:"Resolved",date:"2999-01-01"}));assert.equal(await page.evaluate(()=>P("dx1").dx.length),3);
  assert.deepEqual(errors,[]);console.log("Diagnosis status, common list and live search passed.");
 }finally{await browser?.close();child.kill()}
})().catch(e=>{console.error(e);console.error(logs);process.exitCode=1});
