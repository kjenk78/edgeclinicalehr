// Browser regression: patient chart open-items link filters to the patient's actionable inbox items.
// Use the same authenticated mock browser boot as the CSMD site smoke test.
const {chromium}=require("playwright");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const dist=path.join(__dirname,"../dist"),base="http://localhost:18889";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
(async()=>{
  const {loadDb,saveRecords}=await import("../lib/api.mjs");
  const me={kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""};
  const initial=await loadDb(me),id=initial.clinics[0].id;
  const patient=(id,name)=>({id,name,clinic:initial.clinics[0].id,dob:"1980-01-01",sex:"Female",phone:"555-0100",email:"",dx:[],allergies:"Not documented",notes:[],docs:[],medications:[]});
  await saveRecords(me,{upserts:[{coll:"patients",item:patient("workflow-first","Fictional First Patient")},{coll:"patients",item:patient("workflow-other","Fictional Other Patient")}]});
  const html=fs.readFileSync(path.join(dist,"workspace.html"),"utf8"),i=html.lastIndexOf("<script>");
  const workspace=html.slice(0,i)+'<script src="/edge-auth.js"></script><script src="/edge-scan.js"></script><script src="/edge-csmd.js"></script><script src="/edge-bulk.js"></script><script src="/edge-inventory-audit.js"></script><script src="/edge-app.js" defer></script><script type="text/plain" id="edge-main">'+html.slice(i+"<script>".length);
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
    page.on("pageerror",err=>{errors.push(err.message);console.error("Browser error:",err.message)});
    await page.route("**/*",async route=>{
      const u=new URL(route.request().url());if(u.origin!==base)return route.abort();
      if(u.pathname==="/app")return route.fulfill({contentType:"text/html",body:workspace});
      if(u.pathname.startsWith("/api/")){
        const result=u.pathname==="/api/session"?{me,db:await loadDb(me)}:u.pathname==="/api/config"?{mock:true}:u.pathname==="/api/records"?await saveRecords(me,route.request().postDataJSON()):{};
        return route.fulfill({contentType:"application/json",body:JSON.stringify(result)});
      }
      const file=path.join(dist,u.pathname);
      return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:"Not found"});
    });
    await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
    const fixture=await page.evaluate(()=>{
      const p=P("workflow-first"),other=P("workflow-other");if(!p||!other)throw Error("Two local sample patients required");
      const task=(id,patient,title,status)=>({id,clinic:clinicId,patient,title,status,category:"Patient follow-up",team:"Clinical team",assignee:"",due:today(),priority:"Routine",details:"Synthetic regression test",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),createdBy:"Administrator",events:[]});
      db.tasks.push(task("chart-workflow-one",p.id,"Workflow test: first patient","Open"),task("chart-workflow-other",other.id,"Workflow test: different patient","Open"),task("chart-workflow-done",p.id,"Workflow test: completed task","Completed"));
      chart(p.id);return {id:p.id,count:inboxItems().filter(x=>x.patient===p.id).length};
    });
    const link=page.locator('.cs-grid [data-action="chartworkflow:'+fixture.id+'"]');
    await link.waitFor({state:"visible"});await link.click();
    const modal=page.locator("#modal-root");
    await modal.getByText("Open workflow items —",{exact:false}).waitFor({state:"visible"});
    const report=await modal.innerText();
    assert.ok(report.includes(fixture.count+" open item"));
    assert.ok(report.includes("Workflow test: first patient"));
    assert.ok(!report.includes("Workflow test: different patient"));
    assert.ok(!report.includes("Workflow test: completed task"));
    await modal.locator('[data-action="inboxopen:taskopen:chart-workflow-one"]').click();
    await modal.getByText("Task · Workflow test: first patient",{exact:true}).waitFor({state:"visible"});
    assert.ok((await modal.innerText()).includes("Synthetic regression test"));
    assert.deepEqual(errors,[]);console.log("PASS: chart open workflow items link, patient scope, completed exclusion, and source task click.");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
