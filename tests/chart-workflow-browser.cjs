// Browser regression: patient chart open-items link filters to the patient's actionable inbox items.
const {chromium}=require("playwright");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const dist=path.join(__dirname,"../dist"),base="http://localhost:18889";
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
    page.on("pageerror",err=>errors.push(err.message));
    await page.route("**/*",async route=>{
      const u=new URL(route.request().url());if(u.origin!==base)return route.abort();
      const file=u.pathname==="/app"?path.join(dist,"workspace.html"):path.join(dist,u.pathname);
      return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:"Not found"});
    });
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof chart==="function"&&typeof inboxItems==="function");
    const fixture=await page.evaluate(()=>{
      const pts=scoped("patients"),p=pts[0],other=pts[1];if(!p||!other)throw Error("Two local sample patients required");
      const task=(id,patient,title,status)=>({id,clinic:clinicId,patient,title,status,category:"Patient follow-up",team:"Clinical team",assignee:"",due:today(),priority:"Routine",details:"Synthetic regression test",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),createdBy:"Administrator",events:[]});
      db.tasks.push(task("chart-workflow-one",p.id,"Workflow test: first patient","Open"),task("chart-workflow-other",other.id,"Workflow test: different patient","Open"),task("chart-workflow-done",p.id,"Workflow test: completed task","Completed"));
      chart(p.id);return {id:p.id,count:inboxItems().filter(x=>x.patient===p.id).length};
    });
    const link=page.locator('[data-action="chartworkflow:'+fixture.id+'"]').first();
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
