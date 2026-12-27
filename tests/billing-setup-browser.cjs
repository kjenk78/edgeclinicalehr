// Guided billing connection setup; fictional data and in-memory API only.
// Run: node tests/billing-setup-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const dist=path.join(__dirname,"../dist"),base="http://localhost:18888";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb,saveRecords}=await import("../lib/api.mjs"),{clinicIdentifiersApi}=await import("../lib/clinic-identifiers.mjs"),{csmdSiteApi}=await import("../lib/csmd-site.mjs");
  const me={kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""};
  const initial=await loadDb(me),c=initial.clinics[0];const id=c.id;
  await saveRecords(me,{upserts:[{coll:"clinics",item:{...c,name:"Fictional Site",address:"123 Fake Street, Nashville, TN 37201",phone:"8663004213"}}]});
  await clinicIdentifiersApi(me,"POST",null,{clinic:id,npi:"1234567893",licenseNumber:"FICTIONAL-CLINIC-LICENSE",ein:"98-7654321"});
  const {clearinghouseWorkspaceApi}=await import("../lib/clearinghouse-workspace-api.mjs");
  const {createAvailityDemoClient}=await import("../lib/availity-demo.mjs");
  const env={};
  const vendorCalls=[];
  const demo=createAvailityDemoClient({env,fetchImpl:async(url,req)=>{
    vendorCalls.push(url);
    assert.equal(req.redirect,"error");
    const body=url.endsWith("/token")?{access_token:"browser-mock-token",token_type:"bearer",expires_in:300,scope:"healthcare-hipaa-transactions-demo healthcare-hipaa-transactions-demo-demo"}:
      {totalCount:1,coverages:[{statusCode:"4",patient:{firstName:"SHOULD-NOT-RENDER"},plans:[{statusCode:"1",benefits:[{amounts:{coPayment:{inNetwork:[{amount:25,units:"USD"}]}}}]}]}]};
    return new Response(JSON.stringify(body),{headers:{"Content-Type":"application/json","X-Api-Mock-Response":"true"}});
  }});
  const addr={line1:"123 Fake Street",city:"Nashville",state:"TN",zip:"37201-0000"};
  const rec=(coll,item)=>({coll,id:coll+"__"+item.id,fields:{coll,clinic:item.clinic,patient:item.patient||"",data:JSON.stringify(item)}});
  // Store flat record documents directly; the normal API reads the same data.
  const fictional=[
    rec("payers",{id:"py-paper",clinic:id,name:"Paper Payer",active:true,submit:"Paper",edi:"Not required"}),
    rec("providerCredentials",{id:"pv1",clinic:id,provider:"Jordan Fictional, FNP-C",npi:"1234567893",active:true})
  ];
  const {store:st}=await import("../lib/store.mjs");await st.commit([{coll:"clinicIdentifiers",id,fields:{clinic:id,npi:"1234567893",ein:"98-7654321",licenseNumber:"FICTIONAL"}}]);
  await store.commit(fictional.map(x=>({...x,coll:"records"})));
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
          else if(u.pathname.startsWith("/api/clearinghouse/"))result=await clearinghouseWorkspaceApi(me,req.method(),u.pathname.split("/").at(-1),u.searchParams,b,demo);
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
    const shot=async n=>{if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/"+n+".png"})};
    const open=()=>page.getByRole("button",{name:"Billing connection setup",exact:true}).click(),setup=page.locator("#billing-setup"),f=n=>setup.locator('[name="'+n+'"]');
    await page.evaluate(()=>nav("billing"));await open();await f("npi").waitFor();
    // Known details arrive filled in and labeled with where they came from.
    assert.deepEqual(await Promise.all(["legalName","npi","taxId","line1","city","state","zip"].map(n=>f(n).inputValue())),["Fictional Site","1234567893","98-7654321","123 Fake Street","Nashville","TN","37201"]);
    assert.equal(await setup.getByText("From Clinic identifiers. Save to keep it.").count(),2);assert.equal(await setup.locator(".bs-steps li.ok").count(),0);
    await shot("setup-new");
    // Bad entries are explained next to the field and nothing is stored.
    await f("npi").fill("1234567890");await f("taxonomy").fill("bad");await setup.getByRole("button",{name:"Save",exact:true}).click();
    await setup.getByText("This isn\u2019t a valid NPI",{exact:false}).or(setup.getByText("This isn't a valid NPI",{exact:false})).waitFor();
    assert.equal(await f("npi").getAttribute("aria-invalid"),"true");assert.equal((await loadDb(me)).billingProfiles?.length||0,0);await shot("setup-errors");
    for(const [k,v] of Object.entries({npi:"1234567893",taxonomy:"363lf0000x",zip:"37201-1234",phone:"615-555-0100",contactName:"Pat Fictional",contactPhone:"615-555-0101",contactEmail:"billing@example.invalid",signerName:"Kim Fictional",signerTitle:"Owner",provider_pv1:"363LF0000X"}))await f(k).fill(v);
    await f("vendor").selectOption("availity");
    // Adding a payer saves first, then returns to this screen.
    await setup.getByRole("button",{name:"Add payer",exact:true}).click();
    const payer=page.locator('#modal-root input[name="payerIdP"]');await payer.waitFor();await page.locator('#modal-root input[name="name"]').fill("Test Payer");await payer.fill("TEST1");
    await page.locator("#modal-root button[type=submit]").click();
    await setup.getByText("Test Payer").first().waitFor();await setup.getByText("Practice details are complete.",{exact:false}).waitFor();
    assert.equal(await setup.locator(".bs-steps li.ok").count(),4);await shot("setup-ready");
    await page.evaluate(()=>EdgeSync.flush());
    const saved=(await loadDb(me));assert.equal(saved.billingProfiles.length,1);assert.equal(saved.billingProfiles[0].signerName,"Kim Fictional");assert.equal(saved.billingProfiles[0].taxonomy,"363LF0000X");
    for(const [k,v] of Object.entries({customerId:"1001",submitterId:"SUB1",receiverId:"REC1"}))await f(k).fill(v);
    // Unsaved changes are not lost silently.
    page.once("dialog",x=>x.dismiss());await setup.getByRole("button",{name:"Close",exact:true}).click();assert.equal(await setup.count(),1);
    await setup.getByRole("button",{name:"Save",exact:true}).click();await setup.getByText(/^Saved\./).waitFor();assert.equal(await setup.locator(".bs-steps li.ok").count(),5);
    assert.equal(await setup.getByText("Not available yet",{exact:false}).count(),1);
    await page.context().grantPermissions(["clipboard-read","clipboard-write"],{origin:base}).catch(()=>{});
    await setup.getByRole("button",{name:"Close",exact:true}).click();
    // The older billing identifiers form keeps the new details, and the connection record exists.
    await page.evaluate(()=>billingProfileForm());assert.equal(await page.locator('#modal-root input[name="submitterId"]').inputValue(),"SUB1");await page.locator("#modal-root button[type=submit]").click();await page.evaluate(()=>EdgeSync.flush());
    {const bp=(await loadDb(me)).billingProfiles[0];assert.equal(bp.signerName,"Kim Fictional");assert.equal(bp.providers.pv1.taxonomy,"363LF0000X","provider details survive the older form");}
    await page.getByRole("button",{name:"Clearinghouse workspace",exact:true}).click();await page.locator("#clearinghouse-workspace").getByText("837P",{exact:true}).last().waitFor();await page.locator("#clearinghouse-workspace [data-close]").click();
    await open();await f("vendor").waitFor();await f("vendor").selectOption("claimmd");
    await setup.getByRole("button",{name:"Save",exact:true}).click();await setup.getByText(/^Saved\./).waitFor();await setup.getByRole("button",{name:"Close",exact:true}).click();
    await page.getByRole("button",{name:"Clearinghouse workspace",exact:true}).click();
    const cmd=page.locator("#clearinghouse-workspace");await cmd.getByRole("heading",{name:"Fictional Site · Claim.MD"}).waitFor();
    await cmd.getByRole("heading",{name:"Claim.MD onboarding checklist"}).waitFor();
    assert.equal(await cmd.locator('[name="externalPayerId"]').inputValue(),"");
    await cmd.locator('[name="confirmed"][value="practiceAccount"]').check();
    await cmd.getByRole("button",{name:"Save Claim.MD checklist"}).click();
    await cmd.getByText("1 of 13 confirmations recorded.",{exact:true}).waitFor();
    assert.equal(await cmd.locator('[name="confirmed"][value="practiceAccount"]').isChecked(),true);
    await cmd.locator('[name="transport"]').selectOption("api");await cmd.locator('[name="accountStage"]').selectOption("Account requested");
    await cmd.getByRole("button",{name:"Save onboarding"}).click();await cmd.getByText("Saved. Live activation remains disabled.").waitFor();
    await cmd.locator("[data-close]").click();
    await page.setViewportSize({width:420,height:900});await page.evaluate(id=>edgeOpenBillingSetup(id),id);await f("npi").waitFor();
    assert.equal(await setup.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,"no sideways scrolling on a phone");await shot("setup-phone");
    assert.deepEqual(vendorCalls,[]);assert.deepEqual(pageErrors,[]);
    console.log("Guided billing setup browser test passed");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
