// View-only access: what a viewer can open, and that nothing can be changed; fictional data only. Real workspace scripts plus in-memory API.
// Run: node tests/view-only-browser.cjs (requires Playwright and Chromium).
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
    const admin=me,demo=(await loadDb(admin)).clinics.find(c=>/Demo Practice/.test(c.name)).id;
    const setStaff=(role,access)=>store.commit([rec("staff",{id:"vv",clinic:demo,name:"Fictional Viewer",email:"v@example.invalid",role,access:{status:"Active",history:[],grants:[],...access}})]);
    const signIn=async role=>{me={kind:"staff",role,uid:"v",email:"v@example.invalid",clinic:demo,recordId:"vv",name:"Fictional Viewer",clinics:[{clinic:demo,recordId:"vv"}]};await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");await page.waitForTimeout(300)};
    // Administrator picks levels in the console form.
    await setStaff("Front desk",{});await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
    await page.evaluate(id=>{clinicId=id;render();staffAccessForm("vv")},demo);
    const pick=(k,v)=>page.locator('#modal-root [name="grant_'+k+'"]').selectOption(v);
    assert.equal(await page.locator('#modal-root [name="grant_schedule"]').isDisabled(),true);
    assert.deepEqual(await page.locator('#modal-root [name="grant_encounters"] option').allInnerTexts(),["Off","View only"]);
    assert.deepEqual(await page.locator('#modal-root [name="grant_inventory"] option').allInnerTexts(),["Off","View only","Full access"]);
    await pick("encounters","view");await pick("clinicalchart","view");await pick("inventory","view");await pick("telehealth","full");
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/form.png"});
    await page.locator('#modal-root [name="reason"]').fill("Fictional reason");await page.locator('#modal-root [name="confirmed"]').check();await page.locator('#modal-root button[type="submit"]').click();
    await page.evaluate(()=>EdgeSync.flushConfirmed());
    let u=JSON.parse((await store.get("records","staff__vv")).data);assert.deepEqual(u.access.grants,["telehealth"]);assert.deepEqual(u.access.viewGrants,["encounters","clinicalchart","inventory"]);
    // Everything except the audit trail must be identical after a viewer has clicked every control left on a view-only page.
    const snapshot=async()=>{const d=await loadDb(admin);delete d.audit;return JSON.stringify(d)};
    const unsafe=()=>page.evaluate(()=>[...document.querySelectorAll("[data-viewonly] button,[data-viewonly] a[href],[data-viewonly] [data-action],[data-viewonly] input,[data-viewonly] select,[data-viewonly] textarea")].filter(x=>!x.disabled&&!viewSafe(x)).map(x=>x.outerHTML.slice(0,120)));
    const actions=()=>page.evaluate(()=>[...new Map([...document.querySelectorAll("#app [data-viewonly] [data-action]")].map(b=>[b.dataset.action.split(":")[0],b.dataset.action])).values()]);
    const sweep=async(label,open)=>{
      await open();await page.waitForTimeout(80);assert.ok(await page.locator("#app [data-viewonly]").count(),label+" is not marked view only");assert.deepEqual(await unsafe(),[],label);
      const list=await actions();if(process.env.SHOW)console.log(label,list.map(x=>x.split(":")[0]).join(" "),"|",(await page.locator("#app [data-viewonly]").first().innerText()).replace(/\s+/g," ").slice(0,230));
      for(const a of list){await open();await page.waitForTimeout(30);const b=page.locator('#app [data-viewonly] [data-action="'+a+'"]').first();if(!await b.count())continue;await b.evaluate(x=>x.click());await page.waitForTimeout(60);
        // Where the click led must be locked too, unless the person's own role covers that page.
        assert.deepEqual(await page.evaluate(()=>[!!viewOnlyPage(page),viewActive]),[await page.evaluate(()=>!effectivePages().includes(page==="chart"?"patients":page)||page==="inventory"&&!stockView()),false],label+" > "+a);
        if(await page.evaluate(()=>viewOnlyPage(page)))assert.equal(await page.evaluate(()=>document.querySelectorAll("#app main.work .content > [data-viewonly]").length),1,label+" > "+a+" redrew an editable page");
        assert.deepEqual(await unsafe(),[],label+" > "+a);
        const inside=await page.evaluate(()=>!document.querySelector("#modal-root .modal")||!!document.querySelector("#modal-root .modal[data-viewonly]"));assert.ok(inside,label+" > "+a+" opened an editable window");await page.evaluate(()=>close())}
    };
    const base1=(await loadDb(admin)).notes.find(n=>n.clinic===demo),{signedBody,providerSignature,...open}=base1;
    await store.commit([rec("notes",{...open,id:"draft1",status:"Draft",supervisorSignatures:[],addenda:[]}),rec("notes",{...base1,id:"masked1",masked:{at:new Date().toISOString(),by:"Fictional",reason:"Entered in error"}})]);
    await signIn("Front desk");let before=await snapshot();
    const pid=await page.evaluate(()=>scoped("notes").find(n=>viewableNote(n)).patient);
    for(const p of ["encounters","orders","inventory"])await sweep("Front desk "+p,()=>page.evaluate(p=>nav(p),p));
    assert.equal(await page.evaluate(()=>[...document.querySelectorAll("#app [data-action^='opennote:']")].length),0);
    await page.evaluate(()=>nav("encounters"));const opens=await page.locator("#app [data-action^='opennote:']").count();assert.equal(opens,await page.evaluate(()=>scoped("notes").filter(viewableNote).length));
    await page.locator("#app [data-action^='opennote:']").first().click();assert.match(await page.locator("#modal-root").innerText(),/View only/);assert.doesNotMatch(await page.locator("#modal-root").innerText(),/Print|Fax|addendum|Unlock/);
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/note.png"});
    assert.deepEqual(await page.evaluate(()=>["draft1","masked1"].map(id=>{close();openNote(id);const n=scoped("notes").find(n=>n.id===id);return [n?Object.keys(n).some(k=>["s","o","a","p","history","chief","addenda"].includes(k)&&n[k]?.length):"absent",!document.querySelector("#modal-root .modal")]})),[[false,true],["absent",true]],"draft text and hidden notes never reach a viewer");
    assert.equal(await page.locator('#app [data-action="opennote:draft1"],#app [data-action="opennote:masked1"]').count(),0);
    for(const [T,re] of [["Encounters",/Encounter history/],["Diagnoses",/Diagnosis list/],["Medications / vaccines",/edication/],["Vitals",/ital/],["Screening tools",/Screening tools/],["History & intake",/Health history/],["Orders & results",/Diagnostic orders/]]){
      await sweep("Front desk chart "+T,()=>page.evaluate(([id,T])=>{selectedPatient=id;page="chart";chartTab=T;chartSub="";render()},[pid,T]));
      await page.evaluate(([id,T])=>{selectedPatient=id;page="chart";chartTab=T;chartSub="";render()},[pid,T]);assert.match(await page.locator("#app").innerText(),re)}
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/chart.png"});
    // Role work still functions: the chart header and registration stay editable for the front desk.
    assert.equal(await page.locator(".chart-pin [data-action^='editpatient:']").count(),1);
    await page.evaluate(()=>nav("encounters"));
    // Controls forced into a view-only area are stopped, and full-access checks stay off.
    assert.deepEqual(await page.evaluate(()=>{const r=document.querySelector("[data-viewonly]");r.insertAdjacentHTML("beforeend",'<button id="forced" data-action="stockitem">x</button>');document.querySelector("#forced").click();return [!!document.querySelector("#modal-root .modal"),isClinical(),canEdit(),stockManagers(),hasGrant("inventory"),viewActive]}),[false,false,false,false,false,false]);
    await page.waitForTimeout(400);await page.evaluate(()=>EdgeSync.flushConfirmed());assert.equal(await snapshot(),before,"a viewer changed a record");
    assert.ok((await loadDb(admin)).audit.some(a=>/view-only access/.test(a.msg)));
    // The server refuses the same changes when a browser sends them anyway.
    const note=(await loadDb(admin)).notes.find(n=>n.clinic===demo);
    await saveRecords(me,{upserts:[{coll:"notes",item:{...note,cpt:"99999"}}]});assert.equal(await snapshot(),before);
    await assert.rejects(()=>saveRecords(me,{upserts:[{coll:"notes",item:{...note,id:"new-note"}}]}),/view-only/);
    // Billing with every area set to view only.
    const all=await page.evaluate(()=>accessItems().map(x=>x[0]).filter(k=>!noViewLevel.includes(k)));
    await setStaff("Billing",{viewGrants:all});await signIn("Billing");before=await snapshot();
    const pages=await page.evaluate(()=>viewPageList());assert.deepEqual([...pages].sort(),["encounters","inventory","kiosk","orders","portalaccess","reminders","rooming","schedsettings","schedule","telehealth","templates"].sort());
    for(const p of pages){await sweep("Billing "+p,()=>page.evaluate(p=>nav(p),p));if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/b-"+p+".png"});await page.evaluate(p=>nav(p),p);assert.doesNotMatch(await page.locator("#app [data-viewonly]").innerText(),/access is required|unavailable for this role|not available for this role|Vitals workflow unavailable/i,p)}
    await page.waitForTimeout(400);await page.evaluate(()=>EdgeSync.flushConfirmed());assert.equal(await snapshot(),before,"a viewer changed a record");
    // Nurse: payments, billing and inbox-only roles.
    await setStaff("Nurse",{viewGrants:["payments","billing","reminders"]});await signIn("Nurse");before=await snapshot();
    for(const p of ["payments","checkout","billing"]){await sweep("Nurse "+p,()=>page.evaluate(p=>nav(p),p));if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/n-"+p+".png"})}
    await sweep("Nurse chart billing",()=>page.evaluate(id=>{selectedPatient=id;page="chart";chartTab="Billing & payments";chartSub="";render()},pid));
    await page.waitForTimeout(400);await page.evaluate(()=>EdgeSync.flushConfirmed());assert.equal(await snapshot(),before,"a viewer changed a record");
    await page.evaluate(()=>nav("checkout"));await page.locator('#app [data-viewonly] [data-action^="nav:payments"]').first().click();assert.equal(await page.evaluate(()=>page),"payments");assert.equal(await page.locator('#app [data-action^="chargechoose"],#app [data-action^="ledgercsv"]').count(),0);
    // No grants: nothing new appears.
    await setStaff("Front desk",{});await signIn("Front desk");assert.deepEqual(await page.evaluate(()=>[viewPageList(),effectivePages().includes("encounters")]),[[],false]);
    await page.evaluate(()=>{openNote(scoped("notes").find(n=>n.restrictedSummary)?.id||"draft1")});assert.equal(await page.locator("#modal-root .modal").count(),0);
    assert.deepEqual(pageErrors,[]);console.log("view-only browser checks passed");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
