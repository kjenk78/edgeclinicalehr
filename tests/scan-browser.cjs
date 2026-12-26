// Run with local EDGE_STORE=memory EDGE_AUTH=mock OWNER_EMAIL=scan-test@example.invalid.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.TEST_URL||'http://127.0.0.1:18888';
const auth={Authorization:'Bearer mock:scan-test@example.invalid','Content-Type':'application/json'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAD0lEQVR4nGP4jwMwDC0JALoev0Ewkwr8AAAAAElFTkSuQmCC','base64');
(async()=>{
 const response=await fetch(base+'/api/session',{headers:auth});const {db}=await response.json();
 const clinic=db.clinics[0].id;
 const seed=await fetch(base+'/api/records',{method:"POST",headers:auth,body:JSON.stringify({upserts:[{coll:"patients",item:{id:"scan-patient",clinic,name:"Fictional Scan Patient",dob:"1980-01-01",sex:"Female",phone:"5550000000",email:"",ins:"Cash",dx:[],docs:[],medications:[],vaccines:[],intakes:[]}}],deletes:[]})});
 assert.ok(seed.ok,await seed.text());
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:950}});page.on("pageerror",e=>console.error("PAGE",e.message));
  await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:scan-test@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
  // Emulate only the local directory/protocol boundary with synthetic JPEGs;
  // the real EHR browser, document preview and API remain under test.
  await page.addInitScript(()=>{
    const files=new Map([
      ["edgeclinical-connector.json",new File([JSON.stringify({connector:"EdgeClinical Scan Connector",version:2,managerVersion:"2.0.0"})],"edgeclinical-connector.json",{type:"application/json"})],
      ["unrelated.txt",new File(["synthetic sentinel"],"unrelated.txt",{type:"text/plain"})]
    ]);
    function missing(){return new DOMException("Missing test file","NotFoundError")}
    window.showDirectoryPicker=async()=>({
      name:"ScanInbox",
      async getFileHandle(name,{create=false}={}){
        if(!files.has(name)&&!create)throw missing();
        return {
          async getFile(){if(!files.has(name))throw missing();return files.get(name)},
          async createWritable(){let value="";return {async write(v){value=v},async close(){files.set(name,new File([value],name,{type:"text/plain"}))}}}
        };
      },
      async removeEntry(name){if(!files.delete(name))throw missing()}
    });
    window.scanFixture={
      names:()=>Array.from(files.keys()),
      text:async(name)=>await files.get(name).text(),
      putText:(name,value)=>files.set(name,new File([value],name,{type:"application/json"})),
      async putPage(name,number){
        const canvas=document.createElement("canvas");canvas.width=480;canvas.height=320;
        const g=canvas.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,480,320);
        g.fillStyle="#174b65";g.font="22px sans-serif";g.fillText("FICTIONAL TEST PAGE "+number,15,80);
        const image=await new Promise(r=>canvas.toBlob(r,"image/jpeg",0.9));
        files.set(name,new File([image],name,{type:"image/jpeg"}));
      }
    };
  });
  await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
  await page.locator('[data-action="nav:patients"]').click();
  await page.locator('[data-action="openchart:scan-patient"]').first().click();
  // Chart group may be named Documents or Records; use known chart navigation state.
  await page.evaluate(()=>{chartTab="Documents";chartSub="";render()});
  await page.getByRole("button",{name:"Scan document",exact:true}).waitFor();
  await page.getByRole("button",{name:"Add scanned file",exact:true}).click();
  assert.ok(await page.getByRole("dialog",{name:"Add scanned file"}).isVisible());
  await page.locator("#edge-scan-category").waitFor();
  assert.equal(await page.locator("#edge-scan-category").inputValue(),"");
  await page.waitForFunction(()=>document.getElementById("edge-scan-message")?.textContent.includes("Choose the document type"));
  assert.ok(await page.locator("#edge-scan-pick").isDisabled());
  assert.ok(!(await page.locator("#edge-scan-connect").isVisible()));
  const categories=await page.locator("#edge-scan-category option").allTextContents();
  // The existing scanner category list includes eleven document types and the placeholder.
  assert.deepEqual(categories,["Select document type","Consents & signed forms","Intake & health history","Identification","Insurance Card","Social Security Card","Test Results","Referral Document","Medical Records","Wound Photo","Patient Photo","Miscellaneous"]);
  await page.locator("#edge-scan-category").selectOption("Referral Document");
  assert.equal(await page.locator("#edge-scan-pick").isDisabled(),false);
  await page.locator("#edge-scan-input").setInputFiles({name:"fictional.png",mimeType:"image/png",buffer:png});
  await page.getByAltText("Scanned page 1").waitFor();
  await page.locator("#edge-scan-confirm").check();
  await page.locator("#edge-scan-save").click();
  await page.getByText("Final file to save").waitFor();
  assert.ok(await page.locator("#edge-scan-save").isDisabled());
  await page.locator("#edge-scan-confirm").check();
  await page.locator("#edge-scan-save").click();
  await page.getByText(/Referral Document scan/).waitFor();
  const list=await (await fetch(base+"/api/scans/list?"+new URLSearchParams({clinic,patient:"scan-patient"}),{headers:auth})).json();
  assert.equal(list.docs[0].category,"Referral Document");
  // Use the Documents action; the chart also has a separate registration scan shortcut.
  await page.locator('[data-action="scanid:scan-patient"]').click();
  assert.equal(await page.locator("#edge-scan-category").inputValue(),"Identification");
  assert.ok(await page.locator("#edge-scan-category").isDisabled());
  // Use actual chart commands and the v2 request/manifest protocol for an ID batch.
  await page.locator("#edge-scan-connect").click();
  await page.waitForFunction(()=>!document.getElementById("edge-scan-start").disabled);
  async function request(){
    await page.locator("#edge-scan-start").click();
    const link=page.getByRole("link",{name:"Open scanner",exact:true});
    await link.waitFor();
    const href=await link.getAttribute("href");
    assert.match(href,/^edgeclinical-scan:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const prefix="scan-"+href.slice("edgeclinical-scan:".length);
    assert.deepEqual(JSON.parse(await page.evaluate(prefix=>window.scanFixture.text(prefix+".request"),prefix)),{v:2,remaining:6});
    return prefix;
  }
  async function cleaned(){
    await page.waitForFunction(()=>window.scanFixture.names().length===2);
    assert.deepEqual((await page.evaluate(()=>window.scanFixture.names())).sort(),["edgeclinical-connector.json","unrelated.txt"]);
  }
  let prefix=await request();
  // Simulated native output, published only after the full batch.
  await page.evaluate(async(prefix)=>{
    await window.scanFixture.putPage(prefix+"-1.jpg",1);
    await window.scanFixture.putPage(prefix+"-2.jpg",2);
    window.scanFixture.putText(prefix+".json",JSON.stringify({v:2,count:2}));
  },prefix);
  await page.getByAltText("Scanned page 2").waitFor();
  await cleaned();
  assert.ok(await page.locator("#edge-scan-save").isDisabled());
  await page.locator("#edge-scan-confirm").check();
  await page.locator("#edge-scan-save").click();
  await page.getByText("Final file to save").waitFor();
  assert.ok(await page.locator("#edge-scan-save").isDisabled());
  await page.locator("#edge-scan-confirm").check();
  await page.locator("#edge-scan-save").click();
  await page.getByText(/Identification scan/).waitFor();
  const docs=async()=> (await (await fetch(base+"/api/scans/list?"+new URLSearchParams({clinic,patient:"scan-patient"}),{headers:auth})).json()).docs;
  const saved=(await docs()).find(d=>d.category==="Identification");
  assert.ok(saved);assert.equal(saved.type,"application/pdf");assert.equal(saved.source,"Workstation scanner");assert.equal(saved.data,undefined);
  const downloaded=await (await fetch(base+"/api/scans/file?"+new URLSearchParams({clinic,patient:"scan-patient",id:saved.id}),{headers:auth})).json();
  assert.match(Buffer.from(downloaded.data,"base64").toString("latin1"),/\/Count 2\b/);
  // A canceled or incomplete batch never saves to a chart and cleans only job files.
  await page.locator('[data-action="scaninsurance:scan-patient"]').click();
  assert.equal(await page.locator("#edge-scan-category").inputValue(),"Insurance Card");
  assert.ok(await page.locator("#edge-scan-category").isDisabled());
  await page.waitForFunction(()=>!document.getElementById("edge-scan-start").disabled);
  prefix=await request();
  await page.evaluate(prefix=>window.scanFixture.putText(prefix+".cancel","Canceled"),prefix);
  await page.getByText(/Scanner canceled or unavailable/).waitFor();await cleaned();
  assert.ok(await page.locator("#edge-scan-save").isDisabled());
  prefix=await request();
  await page.evaluate(async(prefix)=>{
    await window.scanFixture.putPage(prefix+"-1.jpg",1);
    window.scanFixture.putText(prefix+".json",JSON.stringify({v:2,count:2}));
  },prefix);
  await page.getByText(/A scanner page is missing/).waitFor();await cleaned();
  assert.equal(await page.getByAltText("Scanned page 1").count(),0);
  assert.ok(await page.locator("#edge-scan-save").isDisabled());
  assert.equal((await docs()).length,2);
  console.log("PASS: labels, file upload, v2 request-bound two-page capture, final PDF confirmation, chart save, cancellation, incomplete-batch rollback and local cleanup. Hardware was simulated.");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
