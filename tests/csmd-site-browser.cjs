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
  const workspace=html.slice(0,i)+'<script src="/edge-auth.js"></script><script src="/edge-scan.js"></script><script src="/edge-csmd.js"></script><script src="/edge-bulk.js"></script><script src="/edge-inventory-audit.js"></script><script src="/edge-app.js" defer></script><script type="text/plain" id="edge-main">'+html.slice(i+"<script>".length);
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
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
    await page.evaluate(()=>{nav("accessconsole")});
    await page.locator('[data-action="csmdsitesetup:'+id+'"]').click();
    const form=page.locator('form[data-form="csmdsitesetup"]');await form.waitFor();
    assert.equal(await form.locator('[name="street"]').inputValue(),"123 Fake Street");
    assert.equal(await form.locator('[name="phone"]').inputValue(),"8663004213");
    assert.ok((await form.innerText()).includes("FICTIONAL-CLINIC-LICENSE"));
    assert.ok(!(await form.innerText()).includes("987654321"));
    assert.equal(await form.locator('[name="dea"]').inputValue(),"");
    await form.locator('[name="planned"]').selectOption("yes");
    await form.locator('[name="dispenserType"]').selectOption("prescribing-dispenser");
    await form.locator('[name="dispenserName"]').fill("Fictional Prescriber NP");
    await form.locator('[name="dea"]').fill("ZZ0000000");
    await form.locator('[name="contactName"]').fill("Fictional Contact");
    await form.locator('[name="contactEmail"]').fill("contact@example.invalid");
    await form.locator('[name="method"]').selectOption("sftp");
    await form.getByRole("button",{name:"Save reporting setup",exact:true}).click();
    await page.waitForFunction(()=>document.querySelector("#csmdSiteSaveStatus")?.textContent.includes("Setup saved locally"));
    assert.match(await form.locator("#csmdSiteReadiness").innerText(),/Local setup recorded/);
    await form.locator("#csmdCertificateFile").setInputFiles({name:"fictional-dea.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4\nFictional mock document\n")});
    await form.locator("#csmdCertificateUpload").click();
    await page.waitForFunction(()=>document.querySelector("#csmdCertificateStatus")?.textContent.includes("Certificate attached"));
    const [download]=await Promise.all([page.waitForEvent("download"),form.getByRole("button",{name:"Download",exact:true}).click()]);assert.equal(download.suggestedFilename(),"fictional-dea.pdf");
    await page.emulateMedia({media:"print"});assert.equal(await page.locator("#modal-root").evaluate(e=>getComputedStyle(e).display),"none");await page.emulateMedia({media:"screen"});
    await form.getByRole("button",{name:"Close",exact:true}).click();
    await page.locator('[data-action="clinicidentifiers:'+id+'"]').click();
    const identifiers=page.locator('form[data-form="clinicidentifiers"]');await identifiers.waitFor();
    assert.equal(await identifiers.locator("[name=ein]").inputValue(),"98-7654321");
    await identifiers.locator("[name=ein]").fill("11-2233445");
    await identifiers.getByRole("button",{name:"Save identifiers"}).click();
    await identifiers.waitFor({state:"detached"});
    assert.equal((await clinicIdentifiersApi(me,"GET",new URLSearchParams({clinic:id}))).ein,"11-2233445");
    assert.deepEqual(pageErrors,[]);
    console.log("PASS: Admin Console setup, clinic prefill, certificate attach/download, save, print exclusion, optional TIN.");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
