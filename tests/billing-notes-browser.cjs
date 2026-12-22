// Billing items drafted from signed notes (fictional data only) with real workspace scripts and in-memory API handlers.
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
    const setup=await page.evaluate(()=>{
      const pid="fict-p1",nid="fict-n1",aid="fict-a1",t=sc().types[0];
      db.patients.push({id:pid,clinic:clinicId,name:"Test Patient",dob:"1980-01-01",ins:"Fictional Health Plan",dx:[],meds:[],registration:{emergency:{},primary:{payer:"Fictional Health Plan",member:"FHP000111",payerId:"99999",status:"Not verified"},secondary:{},guarantor:{type:"Self"},history:[]}});
      t.insuredFee=150;t.cashFee=95;
      db.appointments.push({id:aid,clinic:clinicId,patient:pid,date:today(),time:"09:00",type:t.name,typeId:t.id,mode:"Telehealth",status:"Checked out",provider:"Test Provider"});
      db.notes.push({id:nid,clinic:clinicId,patient:pid,appointment:aid,date:today(),provider:"Test Provider",type:t.name,status:"Signed",cpt:"99999",dx:[["Z00.00","Test"]],providerSignature:{name:"Test Provider",at:new Date().toISOString()},signedBody:{date:today(),provider:"Test Provider",type:t.name,cpt:"99214",dx:[["F41.1","Generalized anxiety disorder"],["Z68.30","BMI"]]},addenda:[],supervisorSignatures:[],reviewRequests:[]});
      save();nav("billing");return {nid,unbilled:unbilledNotes().map(n=>n.id)};
    });
    assert.ok(setup.unbilled.includes(setup.nid),"signed note listed as unbilled");
    await page.getByText("Signed notes not yet billed").first().waitFor();
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/billing.png",fullPage:true});
    await page.locator('[data-action="claimnote:'+setup.nid+'"]').click();
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/claimform.png"});
    const v=await page.evaluate(()=>Object.fromEntries(["date","cpt","dx","charge","pos","modifier","ins","member","payerId","provider","note"].map(k=>[k,document.querySelector("#modal-root [name="+k+"]")?.value])));
    assert.equal(v.cpt,"99214","CPT comes from the frozen signed note");
    assert.equal(v.dx,"F41.1;Z68.30");
    assert.equal(v.charge,"150","insured visit fee");
    assert.equal(v.pos,"10");assert.equal(v.modifier,"95");
    assert.equal(v.member,"FHP000111");assert.equal(v.payerId,"99999");assert.equal(v.note,setup.nid);
    await page.locator("#modal-root button[type=submit]").click();
    await page.getByText("Billing item saved.").waitFor();
    const saved=await page.evaluate(n=>({c:scoped("claims").filter(c=>c.note===n),unbilled:unbilledNotes().some(x=>x.id===n)}),setup.nid);
    assert.equal(saved.c.length,1);assert.equal(saved.c[0].charge,150);assert.equal(saved.c[0].status,"Draft");assert.equal(saved.unbilled,false);
    await page.evaluate(n=>{let b=document.createElement("button");b.dataset.action="claimnote:"+n;document.body.append(b);b.click();b.remove()},setup.nid);
    await page.getByText("A billing item already exists for this note.").waitFor();
    assert.equal(await page.evaluate(n=>scoped("claims").filter(c=>c.note===n).length,setup.nid),1,"no duplicate");
    await page.evaluate(()=>{chart("fict-p1");chartTab="Registration";render()});
    await page.getByRole("button",{name:"Check eligibility"}).first().click();
    await page.getByText("No information was sent to the payer.",{exact:false}).waitFor();
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/elig.png"});
    const elig=await page.evaluate(()=>document.querySelector("#modal-root").innerText);
    assert.ok(/Coverage details are complete/.test(elig)&&/Record verification result/.test(elig),"ready result shown");
    await page.evaluate(()=>close());
    assert.deepEqual(pageErrors,[]);
    console.log("Billing from signed notes browser test passed");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
