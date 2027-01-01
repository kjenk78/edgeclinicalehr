// Chart banner visibility and who can edit diagnoses and allergies; fictional data only. Real workspace scripts plus in-memory API.
// Run: node tests/chart-permissions-browser.cjs (requires Playwright and Chromium).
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
    const dx=[["E11.9","Type 2 diabetes without complications"],["I10","Essential hypertension"]];
    const reset=()=>store.commit([rec("patients",{id:"fp1",clinic:id,name:"Test Patient",dob:"1980-01-01",ins:"Self pay",dx,allergies:"Penicillin",meds:[],medications:[],vaccines:[],portalAccess:{status:"No access",history:[]}})]);
    const saved=async()=>JSON.parse((await store.get("records","patients__fp1")).data);
    for(const [role,extra,canDx,canAllergy] of [["Clinician",{},true,true],["Nurse",{},false,true],["Supervisor",{},false,true],["Front desk",{},false,false],["Billing",{},false,false],["Subadministrator",{},false,false],["Subadministrator",{isProvider:true},true,true]]){
      await reset();await store.commit([rec("staff",{id:"st1",clinic:id,name:"Fictional Staff",email:"staff@example.invalid",role,...extra,access:{status:"Active"}})]);
      me={kind:"staff",role,uid:"staff",email:"staff@example.invalid",clinic:id,recordId:"st1",name:"Fictional Staff",clinics:[{clinic:id,recordId:"st1"}],...extra};
      await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
      await page.evaluate(()=>chart("fp1"));
      const banner=page.locator(".chart-pin .chart-safety"),label=role+(extra.isProvider?" (provider)":"");
      await banner.waitFor({timeout:8000});
      const text=await banner.innerText();
      assert.match(text,/Penicillin/,label);assert.match(text,/E11\.9/,label);assert.doesNotMatch(text,/Clinician-documented|Patient reported|Clinician-selected|problem list/,label);
      assert.equal(await banner.getByText("Change",{exact:true}).count(),canDx?1:0,label+" change link");
      assert.equal(await page.locator('[data-action^="dxmodal:"]').count()>0,canDx,label+" add diagnosis");
      assert.equal(await banner.getByRole("button",{name:"Update allergies"}).count(),role==="Nurse"?1:0,label);
      // Calling the actions directly must not get around the hidden controls.
      await page.evaluate(()=>{primaryDxForm("fp1")});assert.equal(await page.locator('input[name="dx"]').count()>0,canDx,label+" form");
      await page.evaluate(()=>{close();savePrimaryDx({pid:"fp1",dx:"I10"})});assert.equal(await page.evaluate(()=>P("fp1").primaryDx||""),canDx?"I10":"",label+" primary");
      await page.evaluate(()=>{close();dxStatusForm("fp1","E11.9")});assert.equal(await page.locator('#modal-root input[name="status"]').count()>0,canDx,label+" status form");
      if(!canDx){await page.evaluate(()=>saveDxStatus({pid:"fp1",code:"E11.9",status:"Remove"}));assert.equal(await page.evaluate(()=>P("fp1").dx.length),2,label+" status")}
      await page.evaluate(()=>{close();allergyQuickForm("fp1")});assert.equal(await page.locator("#allergyQuick").count(),canAllergy?1:0,label+" allergy form");
      if(canAllergy){await page.locator('#allergyQuick [name="alg_other"]').fill("Fictional adhesive");await page.getByRole("button",{name:"Save allergies"}).click();await page.waitForFunction(()=>/Fictional adhesive/.test(P("fp1").allergies))}
      else await page.evaluate(()=>{const p=P("fp1");p.allergies="Tampered";p.dx=[];p.phone="555-0199";save()});
      await page.evaluate(()=>EdgeSync.flush());
      const r=await saved();
      assert.equal(r.dx.length,2,label+" stored diagnoses");assert.equal(r.primaryDx||"",canDx?"I10":"",label+" stored primary");
      assert.match(r.allergies,canAllergy?/Penicillin.*Fictional adhesive/:/^Penicillin$/,label+" stored allergies");
      if(process.env.OUT&&["Nurse","Front desk"].includes(role)){await reset();await page.reload();await page.waitForFunction(()=>typeof window.db_ref==="function");await page.evaluate(()=>chart("fp1"));await banner.waitFor();await page.waitForTimeout(300);await page.screenshot({path:process.env.OUT+"-"+role.replace(" ","")+".png"})}
      console.log("ok",label);
    }
    assert.deepEqual(pageErrors,[]);
    console.log("Chart banner and edit permission browser test passed");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
