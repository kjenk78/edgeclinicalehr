// Record injection from stock and void a dispense (fictional data only) with real workspace scripts and in-memory API handlers.
// Run: node tests/csmd-site-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const dist=path.join(__dirname,"../dist"),base="http://localhost:18888";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb,saveRecords}=await import("../lib/api.mjs"),{clinicIdentifiersApi}=await import("../lib/clinic-identifiers.mjs"),{csmdSiteApi}=await import("../lib/csmd-site.mjs");
  const me={kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""};
  const initial=await loadDb(me),c=initial.clinics[0];const id=c.id;
  await saveRecords(me,{upserts:[{coll:"clinics",item:{...c,name:"Fictional Site",address:"123 Fake Street, Nashville, TN 37201",phone:"8663004213"}}]});
  await clinicIdentifiersApi(me,"POST",null,{clinic:id,npi:"0123456789",licenseNumber:"FICTIONAL-CLINIC-LICENSE",ein:"98-7654321"});
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  const today=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
  await saveRecords(me,{upserts:[{coll:"clinics",item:{...c,name:"MedWoRx Prescription Weight Loss",address:"123 Fake Street, Nashville, TN 37201"}}]});
  await store.commit([
    rec("patients",{id:"fp1",clinic:id,name:"Test Patient",dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],medications:[],vaccines:[]}),
    rec("notes",{id:"fn1",clinic:id,patient:"fp1",date:today,provider:"Test Provider",type:"Follow-up",status:"Draft",dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[]}),
    rec("stockItems",{id:"fb12",clinic:id,name:"Cyanocobalamin",strength:"1000 mcg/mL",unit:"mL",labeler:"Test Labeler"}),
    rec("stockLots",{id:"fblot",clinic:id,item:"fb12",number:"TEST-B12",expiry:"2099-01-31"}),
    rec("stockMoves",{id:"fbr",clinic:id,lot:"fblot",kind:"Received",delta:10,reason:"Test invoice",at:new Date().toISOString()}),
    rec("stockItems",{id:"fglp",clinic:id,name:"Tirzepatide",strength:"Test",unit:"Package"}),
    rec("stockLots",{id:"fglot",clinic:id,item:"fglp",number:"TEST-G",expiry:"2099-01-31"}),
    rec("stockMoves",{id:"fgr",clinic:id,lot:"fglot",kind:"Received",delta:5,reason:"Test invoice",at:new Date().toISOString()}),
    rec("stockMoves",{id:"fgd",clinic:id,lot:"fglot",kind:"Visit dispense",delta:-1,reason:"Test",dispense:"fd1",at:new Date().toISOString()}),
    rec("dispenses",{id:"fd1",clinic:id,patient:"fp1",encounter:"",date:today,item:"fglp",lot:"fglot",name:"Tirzepatide",strength:"Test",lotNumber:"TEST-G",expiry:"2099-01-31",quantity:1,unit:"Package",dose:"7.5 mg",route:"SubQ",frequency:"weekly",indication:"Test",provider:"Test Provider",void:null,at:new Date().toISOString()}),
    rec("patientCharges",{id:"meddisp-fd1",clinic:id,patient:"fp1",kind:"Other patient charge",amount:21900,date:today,description:"Tirzepatide 7.5 mg — monthly packet",dispenseId:"fd1",selfPay:true,void:null})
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
          if(u.pathname==="/api/session")result={me:{...me,clinics:[{id,name:"Fictional Site"}]},db:await loadDb(me)};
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
    // Record injection from stock on the open visit
    await page.evaluate(()=>{openClinicalEncounter(scoped("notes").find(n=>n.id==="fn1"))});
    await page.waitForFunction(()=>document.body.innerHTML.includes("Injections &amp; vaccines this visit"));
    await page.evaluate(()=>{let b=document.querySelector('[data-action="injectionnew:fp1"]');b.closest("details")?.setAttribute("open","");b.click()});
    await page.locator("#injInfo").waitFor();
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/injection.png"});
    const info=await page.locator("#injInfo").innerText();
    assert.ok(/Cyanocobalamin/.test(info)&&/TEST-B12/.test(info),"product and lot shown");
    await page.locator("#modal-root [name=dose]").fill("1 mL (1,000 mcg)");
    await page.locator("#modal-root [name=route]").selectOption("Intramuscular (IM)");
    await page.locator("#modal-root [name=site]").selectOption("Left deltoid");
    await page.locator("#modal-root [name=confirmed]").check();
    await page.locator("#modal-root button[type=submit]").click();
    await page.getByText("Injection recorded on this visit. Inventory updated.").waitFor();
    const after=await page.evaluate(()=>({v:P("fp1").vaccines.at(-1),bal:lotBalance(stockLot("fblot")),charge:db.patientCharges.find(c=>c.administrationId===P("fp1").vaccines.at(-1).id),tile:document.body.innerHTML.includes("Lot TEST-B12")}));
    assert.equal(after.v.lot,"TEST-B12");assert.equal(after.v.expiry,"2099-01-31");assert.equal(after.v.site,"Left deltoid");assert.equal(after.v.dose,"1 mL (1,000 mcg)");
    assert.equal(after.bal,9);assert.equal(after.charge?.amount,1000);assert.equal(after.charge?.patient,"fp1");assert.ok(after.tile);
    await page.evaluate(()=>EdgeSync.flush());
    const savedV=JSON.parse((await store.get("records","patients__fp1")).data).vaccines.at(-1);
    assert.equal(savedV.stockLot,"fblot","injection saved on the server");
    const moves=(await store.query("records",[["clinic",id],["coll","stockMoves"]])).map(r=>JSON.parse(r.data)).filter(m=>m.lot==="fblot");
    assert.equal(moves.reduce((a,m)=>a+m.delta,0),9,"server inventory deducted");
    // Void a dispense: charge reverses, optional return to stock
    await page.evaluate(()=>{close();nav("inventory")});
    await page.locator('[data-action="dispensevoid:fd1"]').first().click();
    await page.locator("#modal-root [name=reason]").fill("Entered in error");
    await page.locator("#modal-root [name=restock]").check();
    await page.locator("#modal-root [name=confirmed]").check();
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/void.png"});
    await page.locator("#modal-root button[type=submit]").click();
    await page.getByText("Dispense voided. Its patient charge was reversed. Quantity returned to inventory.").waitFor();
    await page.evaluate(()=>EdgeSync.flush());
    const d=JSON.parse((await store.get("records","dispenses__fd1")).data),ch=JSON.parse((await store.get("records","patientCharges__meddisp-fd1")).data);
    assert.equal(d.void.reason,"Entered in error");assert.equal(d.void.returned,true);assert.ok(ch.void,"charge voided on server");
    const g=(await store.query("records",[["clinic",id],["coll","stockMoves"]])).map(r=>JSON.parse(r.data)).filter(m=>m.lot==="fglot");
    assert.equal(g.reduce((a,m)=>a+m.delta,0),5,"returned to stock");
    assert.deepEqual(pageErrors,[]);
    console.log("Injection and dispense void browser test passed");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
