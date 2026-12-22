// Local browser smoke test with real workspace scripts and in-memory API handlers.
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
    await page.getByRole("button",{name:"Clearinghouse setup",exact:true}).click();
    await page.locator("#ins-save").waitFor();
    await page.locator("#ins-close").click();
    await page.evaluate(()=>nav("integrations"));
    await page.getByText("Insurance billing setup",{exact:true}).first().waitFor();
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/integrations.png"});
    await page.getByRole("button",{name:"Insurance setup",exact:true}).click();
    await page.locator("#ins-save").waitFor();
    await page.waitForFunction(()=>!document.querySelector("#ins-save").disabled);
    await page.locator("#ins-vendor").selectOption("availity");
    await page.locator("#ins-save").click();
    await page.getByText("Preference saved. Insurance billing remains disabled.").waitFor();
    await page.locator("#ins-close").click();
    await page.evaluate(()=>nav("payments"));
    await page.getByRole("heading",{name:"Patient billing & payments",exact:true}).waitFor();
    await page.evaluate(()=>nav("checkout"));
    await page.getByRole("heading",{name:"Visit checkout",exact:true}).waitFor();
    assert.deepEqual(pageErrors,[]);
    console.log("Billing browser smoke passed");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
