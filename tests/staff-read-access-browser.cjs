// Front desk work with server-limited chart data: banner, registration, dispensing and checkout; fictional data only. Real workspace scripts plus in-memory API.
// Run: node tests/staff-read-access-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const dist=path.join(__dirname,"../dist"),base="http://localhost:18888";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb,saveRecords}=await import("../lib/api.mjs"),{clinicIdentifiersApi}=await import("../lib/clinic-identifiers.mjs"),{csmdSiteApi}=await import("../lib/csmd-site.mjs");
  let me={kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""};
  const initial=await loadDb(me),c=initial.clinics[0];const id=c.id;
  await saveRecords(me,{upserts:[{coll:"clinics",item:{...c,name:"Fictional Site",address:"123 Fake Street, Nashville, TN 37201",phone:"8663004213"}}]});
  await clinicIdentifiersApi(me,"POST",null,{clinic:id,npi:"0123456789",licenseNumber:"FICTIONAL-CLINIC-LICENSE",ein:"98-7654321"});
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  const today=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
  await saveRecords(me,{upserts:[{coll:"clinics",item:{...c,name:"MedWoRx Prescription Weight Loss",address:"123 Fake Street, Nashville, TN 37201"}}]});
  await store.commit([
    rec("patients",{id:"fp1",clinic:id,name:"Test Patient",dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],medications:[],vaccines:[]}),
    rec("notes",{id:"fn1",clinic:id,patient:"fp1",date:today,provider:"Test Provider",type:"Follow-up",specialty:"Primary care",status:"Draft",dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[],chief:"Test pain",a:"Fictional assessment",p:"Fictional plan"})
  ]);
  const html=fs.readFileSync(path.join(dist,"workspace.html"),"utf8"),i=html.lastIndexOf("<script>");
  const dashboard=fs.readFileSync(path.join(dist,"edge-claims-dashboard.js"),"utf8");
  const workspace=html.slice(0,i)+'<script src="/edge-auth.js"></script><script src="/edge-scan.js"></script><script src="/edge-csmd.js"></script><script src="/edge-bulk.js"></script><script src="/edge-inventory-audit.js"></script><script src="/edge-app.js" defer></script><script type="text/plain" id="edge-main">'+dashboard+"\n"+html.slice(i+"<script>".length).replace('function billing(){let bs=scoped("claims");return head(','function billing(){let bs=scoped("claims");return edgeClaimsDashboard(bs)+head(');
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
    const pageErrors=[];page.on("pageerror",e=>pageErrors.push(e.message));
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());if(u.origin!==base)return route.abort();
      try{
        if(u.pathname==="/app")return route.fulfill({contentType:"text/html",body:workspace});
        if(u.pathname.startsWith("/api/")){
          let result;const b=req.method()==="POST"?req.postDataJSON():null;
          if(u.pathname==="/api/session")result={me,db:await loadDb(me)};
          else if(u.pathname==="/api/insurance-billing/eligibility")result=await (await import("../lib/eligibility-api.mjs")).eligibilityApi(me,req.method(),b);
          else if(u.pathname==="/api/insurance-billing/settings")result=await (await import("../lib/insurance-settings.mjs")).insuranceSettingsApi(me,req.method(),u.searchParams,b);
          else if(u.pathname==="/api/records")result=await saveRecords(me,b);
          else if(u.pathname==="/api/clinic-identifiers")result=await clinicIdentifiersApi(me,req.method(),u.searchParams,b);
          else if(u.pathname.startsWith("/api/csmd-site/"))result=await csmdSiteApi(me,req.method(),u.pathname.split("/").at(-1),u.searchParams,b);
          else if(u.pathname==="/api/config")result={mock:true};
          else return route.fulfill({status:404,body:"{}"});
          return route.fulfill({contentType:"application/json",body:JSON.stringify(result)});
        }
        const f=path.join(dist,u.pathname);
        if(fs.existsSync(f)&&fs.statSync(f).isFile())return route.fulfill({path:f});
        return route.fulfill({status:404,body:"Not found"});
      }catch(e){return route.fulfill({status:e.status||500,contentType:"application/json",body:JSON.stringify({error:e.message})})}
    });
    await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
    await page.evaluate(()=>{buildDemoPractice()});await page.waitForTimeout(1200);await page.evaluate(()=>EdgeSync.flushConfirmed());
    const admin=me,db=()=>loadDb(admin),demo=(await db()).clinics.find(c=>/Demo Practice/.test(c.name)).id;
    const empty=v=>v==null||typeof v==="object"&&!Object.keys(v).length?null:v;
    const queue=()=>page.evaluate(()=>dispenseQueue().map(x=>x.kind+":"+(x.d||x.r||x.n).id+":"+(x.slot||"")).sort());
    await page.evaluate(id=>{clinicId=id;render()},demo);const adminQueue=await queue();assert.ok(adminQueue.length,"demo data has a dispense queue");
    const prefill=()=>page.evaluate(()=>dispenseQueue().filter(x=>x.kind==="tile").map(x=>JSON.stringify(dispensePrefill(x.n,x.i))).sort()),adminPrefill=await prefill();
    for(const role of ["Front desk","Nurse","General supervisor"]){
      await store.commit([rec("staff",{id:"vv",clinic:demo,name:"Fictional Desk",email:"v@example.invalid",role,access:{status:"Active",history:[],grants:[]}})]);
      me={kind:"staff",role,uid:"v",email:"v@example.invalid",clinic:demo,recordId:"vv",name:"Fictional Desk",clinics:[{clinic:demo,recordId:"vv"}]};
      await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");await page.waitForTimeout(300);
      assert.deepEqual(await queue(),adminQueue,role+" sees the whole dispense queue");assert.deepEqual(await prefill(),adminPrefill,role+" directions");
      const before=await db(),q=await page.evaluate(()=>{const x=dispenseQueue().find(x=>x.kind==="draft"&&lotsOf(stockItem(x.r.stockItem)).some(stockAvailable));return x&&{id:x.r.id,patient:x.r.patient}});
      if(!q)continue;
      const chart=before.patients.find(p=>p.id===q.patient);
      await page.evaluate(id=>chart(id),q.patient);if(role!=="Nurse")assert.equal(await page.evaluate(id=>JSON.stringify(P(id).clinicalHistory??null),q.patient).then(x=>/[a-z]{4}/i.test(x)&&x!=="null"),false,role+" history");
      if(chart.dx?.length)assert.match(await page.locator(".chart-pin .chart-safety").innerText(),new RegExp(chart.dx[0][0].replace(".","\\.")+"|"+(chart.primaryDx||"x").replace(".","\\.")));
      await page.evaluate(id=>overrideDispenseForm("order",id),q.id);
      const form=page.locator("#modal-root form");await form.waitFor();
      for(const k of ["dose","route","frequency","indication"])if(!await form.locator('[name="'+k+'"]').inputValue())await form.locator('[name="'+k+'"]').fill("Fictional "+k);
      await form.locator('[name="overrideReason"]').fill("Fictional: prescriber in a visit");
      for(const box of await form.locator('input[type="checkbox"]').all())await box.check();
      for(const s of await form.locator("select").all())if(!await s.inputValue()){const v=await s.locator("option").evaluateAll(o=>o.map(x=>x.value).filter(Boolean));if(v.length)await s.selectOption(v[0])}
      await form.locator('button[type="submit"]').click();await page.waitForTimeout(1500);
      const toastText=await page.evaluate(()=>document.body.innerText.slice(-300));await page.evaluate(()=>EdgeSync.flushConfirmed());
      const after=await db(),d=after.dispenses.find(x=>x.orderId===q.id&&!before.dispenses.some(y=>y.id===x.id));assert.ok(d,role+" dispense saved: "+toastText);
      const order=after.rxOrders.find(x=>x.id===q.id),was=before.rxOrders.find(x=>x.id===q.id);assert.equal(order.overrideDispense,d.id);assert.equal(order.events.length,(was.events||[]).length+1);
      for(const k of Object.keys(was))if(!["events","overrideDispense"].includes(k))assert.deepEqual(order[k],was[k],"order "+k);
      const p=after.patients.find(x=>x.id===q.patient);assert.equal(p.medications.filter(m=>String(m.notes).includes(d.id)).length,1,role+" medication list records the supply once");
      assert.ok(p.medications.length>=chart.medications.length);assert.ok(p.dispenseHandoffs[d.id]);
      for(const k of ["clinicalHistory","intakes","screenings","dx","allergies","vitalsLog"])assert.deepEqual(empty(p[k]),empty(chart[k]),role+" kept "+k);
      await store.commit([rec("rxOrders",was),rec("patients",chart),{coll:"records",id:"dispenses__"+d.id,delete:true}]);
    }
    // Registration and visit checkout by the front desk leave the chart intact.
    me={...me,role:"Front desk"};await store.commit([rec("staff",{id:"vv",clinic:demo,name:"Fictional Desk",email:"v@example.invalid",role:"Front desk",access:{status:"Active",history:[],grants:[]}})]);
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");await page.waitForTimeout(300);
    const before=await db(),pid=before.patients.find(p=>p.clinic===demo&&p.medications?.length&&p.dx?.length).id;
    await page.evaluate(id=>{P(id).phone="615-555-0123";audit("Fictional phone change")},pid);await page.evaluate(()=>EdgeSync.flushConfirmed());
    let after=await db(),a=before.patients.find(p=>p.id===pid),z=after.patients.find(p=>p.id===pid);assert.equal(z.phone,"615-555-0123");for(const k of Object.keys(a))if(k!=="phone")assert.deepEqual(z[k],a[k],"registration kept "+k);
    const charges=after.patientCharges.length,nid=await page.evaluate(()=>scoped("notes").find(n=>!n.masked&&locked(n)&&checkoutStatus(n)==="Ready for checkout"&&!checkoutCharges(n).length).id);
    await page.evaluate(id=>checkoutForm(id),nid);const f=page.locator("#modal-root form");await f.waitFor();await f.locator('[name="amount"]').fill("25");if(await f.locator('[name="reason"]').count())await f.locator('[name="reason"]').fill("Fictional fee");for(const b of await f.locator('input[type="checkbox"]').all())await b.check();
    await f.locator('button[type="submit"]').click();await page.waitForTimeout(400);await page.evaluate(()=>EdgeSync.flushConfirmed());after=await db();assert.equal(after.patientCharges.length,charges+1,"checkout charge posted");
    assert.deepEqual(after.notes.filter(n=>n.clinic===demo),before.notes.filter(n=>n.clinic===demo),"notes unchanged by checkout");
    // A patient's kiosk history submitted on a front desk sign-in reaches the chart and keeps earlier answers.
    const kioskDone=await page.evaluate(()=>{const used=new Set(),out=[];for(const ap of scoped("appointments")){const p=P(ap.patient);if(!p||["Cancelled","No show","Completed"].includes(ap.status)||used.has(p.id))continue;used.add(p.id);const M=intakeMod(p),f=document.createElement("form");document.body.append(f);f.innerHTML=intakeFormBody(p);const d={};for(const e of f.elements)if(e.name){if(e.type==="radio"||e.type==="checkbox"){if(!d[e.name]||/^No( |$)/.test(e.value))d[e.name]=e.value}else if(/_(med|alg|prior|surg)_/.test(e.name))d[e.name]="";else if(e.tagName==="SELECT")d[e.name]=[...e.options].map(o=>o.value).filter(Boolean)[0]||"";else d[e.name]=e.type==="date"?"2020-01-01":e.type==="number"?"1":"Fictional answer"}f.remove();const i=intakeData(d,p);if(i.error){out.push("error "+i.error);continue}i.source="Check-in kiosk";i.appointment=ap.id;applyIntake(p,i);out.push([p.id,i.id,i.kind||""]);if(out.length>3)break}save();return out});
    const sent=kioskDone.filter(Array.isArray);assert.ok(sent.length,"kiosk intake built: "+JSON.stringify(kioskDone));await page.evaluate(()=>EdgeSync.flushConfirmed());const kept=await db();
    for(const [p,i] of sent){const now=kept.patients.find(x=>x.id===p),old=after.patients.find(x=>x.id===p);assert.equal(now.intakes.filter(x=>x.id===i).length,1,"kiosk history saved");assert.equal(now.intakes.length,(old.intakes||[]).length+1);assert.deepEqual(now.dx,old.dx);for(const m of old.medications||[])assert.ok(now.medications.some(x=>x.id===m.id),"kept medication")}
    if(process.env.SHOW)console.log("kiosk kinds",JSON.stringify(kioskDone));
    assert.deepEqual(pageErrors,[]);console.log("front desk read-access browser checks passed");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
