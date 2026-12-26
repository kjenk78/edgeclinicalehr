// Clearinghouse workspace browser smoke test; fictional data and in-memory API only.
// Run: node tests/clearinghouse-workspace-browser.cjs (requires Playwright and Chromium).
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
    rec("patients",{id:"test-p",clinic:id,name:"Test Patient",firstName:"Test",lastName:"Patient",addr,dob:"1980-01-01",sexAtBirth:"Female",ins:"Test Payer",registration:{primary:{coverage:"Insurance",payer:"Test Payer",member:"TEST-MEMBER",relationship:"Self"}},dx:[],meds:[]}),
    rec("notes",{id:"test-n",clinic:id,patient:"test-p",date:"2026-01-01",provider:"Test Provider",status:"Signed",providerSignature:{name:"Test Provider",at:"2026-01-01T12:00:00Z"},signedBody:{date:"2026-01-01",provider:"Test Provider",dx:[["F41.1","Test"]],cpt:"99213"},dx:[["F41.1","Test"]],cpt:"99213",addenda:[]}),
    rec("payers",{id:"test-payer",clinic:id,name:"Test Payer",active:true,payerIdP:"TEST",filing:"CI",edi:"Approved"}),
    rec("providerCredentials",{id:"test-provider",clinic:id,provider:"Test Provider",npi:"1234567893",active:true}),
    rec("billingProfiles",{id:"test-bp",clinic:id,legalName:"Test Clinic",npi:"1234567893",taxId:"12-3456789",taxIdType:"EIN",taxonomy:"363LF0000X",addr,submitterId:"TEST-S",receiverId:"TEST-R",entity:"Organization",providers:{"test-provider":{taxonomy:"363LF0000X"}}}),
    rec("claims",{id:"test-w",clinic:id,patient:"test-p",note:"test-n",date:"2026-01-01",provider:"Test Provider",cpt:"99213",dx:"F41.1",pos:"11",charge:100,units:1,status:"Ready",ins:"Test Payer",member:"TEST-MEMBER",payerRef:"test-payer",payerId:"TEST"})
  ];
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
    await page.evaluate(()=>nav("billing"));
    await page.getByRole("heading",{name:"Claims management",exact:true}).waitFor();
    await page.getByText("Insurance transmission and posting are disabled.",{exact:false}).first().waitFor();
    assert.equal(await page.evaluate(()=>[...document.querySelectorAll("body > button")].some(b=>b.textContent==="Insurance setup")),false,"no floating button");
    await page.getByRole("button",{name:"Billing connection setup",exact:true}).click();
    const setup=page.locator("#billing-setup");await setup.locator('[name="vendor"]').waitFor();
    assert.equal(await setup.locator('[name="legalName"]').inputValue(),"Test Clinic");
    await setup.locator('[name="vendor"]').selectOption("availity");
    await setup.getByRole("button",{name:"Save",exact:true}).click();
    await setup.getByText(/^Saved\./).waitFor();
    await setup.getByRole("button",{name:"Close",exact:true}).click();
    await page.getByRole("button",{name:"Clearinghouse workspace",exact:true}).click();
    const dialog=page.locator("#clearinghouse-workspace");
    await dialog.getByRole("heading",{name:"Fictional Site · Availity"}).waitFor();
    await dialog.locator('[name="transport"]').selectOption("sftp");
    await dialog.locator('[name="accountStage"]').selectOption("Contacted vendor");
    await dialog.getByRole("button",{name:"Save onboarding"}).click();
    await dialog.getByText("Saved. Live activation remains disabled.").waitFor();
    await dialog.locator('[name="externalPayerId"]').fill("TEST");
    await dialog.locator('[name="enrollment"]').selectOption("Approved");
    await dialog.getByRole("button",{name:"Save payer route"}).click();
    await dialog.getByRole("cell",{name:"TEST",exact:true}).first().waitFor();
    await dialog.getByRole("button",{name:"Check worksheet"}).click();
    await dialog.getByText("Local data checks passed.",{exact:false}).waitFor();
    await dialog.getByRole("button",{name:"Hold locally (no transmission)"}).click();
    await dialog.getByText("Claim held locally. No transmission or payment posting occurred.").waitFor();
    await dialog.getByRole("cell",{name:"Held locally — not transmitted"}).waitFor();
    await dialog.getByRole("button",{name:"Check worksheet"}).click();
    await dialog.getByText("This encounter is already held locally.").waitFor();
    await dialog.locator('[data-form-local="simulate"] [name="scenario"]').selectOption("duplicate");
    await dialog.getByRole("button",{name:"Run fictional test"}).click();
    await dialog.getByText("Duplicate — held for review").waitFor();
    await dialog.getByText("Server demo disabled",{exact:true}).waitFor();
    assert.equal(vendorCalls.length,0);
    assert.equal(await dialog.getByRole("button",{name:"Run Availity demo test"}).count(),0);
    Object.assign(env,{EDGE_AVAILITY_DEMO_ENABLED:"1",EDGE_AVAILITY_DEMO_CLIENT_ID:"fake-id",EDGE_AVAILITY_DEMO_CLIENT_SECRET:"fake-secret"});
    await dialog.getByRole("button",{name:"Close",exact:true}).click();
    await page.getByRole("button",{name:"Clearinghouse workspace",exact:true}).click();
    await dialog.getByRole("heading",{name:"Availity external demo"}).waitFor();
    await dialog.getByRole("button",{name:"Run Availity demo test"}).click();
    await dialog.getByText("Verified Availity mock response",{exact:true}).waitFor();
    await dialog.getByRole("cell",{name:"Copayment",exact:true}).waitFor();
    assert.equal(await dialog.getByText("SHOULD-NOT-RENDER").count(),0);
    assert.equal(vendorCalls.length,2);
    await dialog.getByText("Test data only. Live eligibility and billing remain disabled.").waitFor();
    assert.equal((await store.query("clearinghouseLocalHolds",[])).length,1);
    await dialog.getByRole("button",{name:"Close",exact:true}).click();
    await page.evaluate(()=>nav("payments"));
    await page.getByRole("heading",{name:"Patient billing & payments",exact:true}).waitFor();
    await page.evaluate(()=>nav("checkout"));
    await page.getByRole("heading",{name:"Visit checkout",exact:true}).waitFor();
    assert.deepEqual(pageErrors,[]);
    console.log("Clearinghouse workspace browser smoke passed");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
