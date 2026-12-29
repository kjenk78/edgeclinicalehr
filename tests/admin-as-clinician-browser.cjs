// The organization administrator signing as their own linked clinician record (fictional data only), against the real server.
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18896";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18896";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""})).clinics[0],id=c.id,at=new Date().toISOString(),today=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  const note=(nid,provider)=>rec("notes",{id:nid,clinic:id,patient:"fp1",date:today,provider,type:"Follow-up",status:"Draft",dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[]});
  await store.commit([
    rec("clinics",{...c,name:"Riverbend Test Clinic"}),
    rec("staff",{id:"mine",clinic:id,name:"Dana Rivers, NP",role:"Clinician",email:"dana@example.invalid",access:{status:"Active",grants:[]}}),
    rec("staff",{id:"other",clinic:id,name:"Dr Other Clinician",role:"Clinician",email:"other@example.invalid",access:{status:"Active",grants:[]}}),
    rec("patients",{id:"fp1",clinic:id,name:"Maya Ellison",dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],medications:[],vaccines:[]}),
    note("n1","Dana Rivers, NP"),note("n2","Dr Other Clinician"),
    rec("stockItems",{id:"it",clinic:id,name:"Fictional medication",strength:"10 mg tablet",unit:"Tablet",reorder:0}),
    rec("stockLots",{id:"lt",clinic:id,item:"it",number:"TEST-1",expiry:"2099-01-31",quarantine:false}),
    rec("stockMoves",{id:"mv",clinic:id,lot:"lt",kind:"Received",delta:300,reason:"Test invoice",at})
  ]);
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
  const p=await (await browser.newContext({viewport:{width:1280,height:950}})).newPage();p.on("pageerror",e=>errors.push(e.message));
  await p.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
  await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");await p.evaluate(cid=>{clinicId=cid;render()},id);
  const shot=n=>process.env.SHOTS?p.screenshot({path:path.join(process.env.SHOTS,"adminclin-"+n+".png")}):null;
  const row=async(coll,f)=>(await store.query("records",[["coll",coll],["clinic",id]])).map(r=>JSON.parse(r.data)).filter(f);
  const until=async(f,what)=>{for(let i=0;i<60;i++){const v=await f();if(v)return v;await new Promise(r=>setTimeout(r,250))}throw new Error("Timed out: "+what)};
  // Not linked: the clinician's signature is refused.
  assert.equal(await p.evaluate(()=>ownStockPrescriber("Dana Rivers, NP")),false);
  // Tick "This clinician is me" on the credentials form.
  await p.evaluate(()=>staffCredForm("mine"));await p.getByRole("button",{name:"This clinician is me"}).click();await p.locator("[name=isme]").check();await p.locator("[name=isme]").scrollIntoViewIfNeeded();await shot("box");
  await p.locator('form[data-form="credlogin"] button[type="submit"]').click();
  await until(async()=>(await row("staff",s=>s.id==="mine"&&s.adminLink==="admin@example.invalid"))[0],"link saved");
  assert.equal(await p.evaluate(()=>ownStockPrescriber("Dana Rivers, NP")),true);assert.equal(await p.evaluate(()=>ownStockPrescriber("Dr Other Clinician")),false);
  await p.evaluate(async cid=>EdgeAuth.api("/api/sign-pin/set",{method:"POST",body:JSON.stringify({clinic:cid,pin:"4827"})}),id);
  const fill=async nid=>{
    await p.evaluate(n=>{close();noteDraft=JSON.parse(JSON.stringify(db.notes.find(x=>x.id===n)));page="composer";render();dispenseForm("lt")},nid);
    const f=p.locator('form[data-form="stockdispense"]');await f.waitFor();
    await f.evaluate(form=>{const set=(n,v)=>{const e=form.querySelector('[name="'+n+'"]');if(e&&!e.value)e.value=v};set("quantity","30");set("dose","10 mg");set("route","Oral");set("frequency","Take 1 tablet by mouth every morning");set("indication","Test indication");form.querySelectorAll('input[type=checkbox][required]').forEach(x=>x.checked=true)});return f};
  let f=await fill("n1");
  assert.equal(await f.locator('[name="dispensedById"]').inputValue(),"mine");
  await f.locator("[name=pin]").fill("1111");await f.locator("[name=pin]").scrollIntoViewIfNeeded();await shot("sign");
  await f.locator('button[type="submit"]').click();await p.getByText("That PIN isn't right").first().waitFor();assert.equal((await row("dispenses",()=>true)).length,0);
  await f.locator("[name=pin]").fill("4827");await f.locator('button[type="submit"]').click();
  const d=await until(async()=>(await row("dispenses",x=>x.encounter==="n1"))[0],"dispense saved"),o=(await row("rxOrders",x=>x.id===d.rxOrder))[0];
  assert.equal(o.signedBy,"Dana Rivers, NP");assert.equal(o.stockAttestation.staffId,"mine");assert.equal(o.stockAttestation.via,"Administrator login");assert.equal(d.dispensedByName,"Dana Rivers, NP");
  assert.ok(!JSON.stringify([d,o]).includes("4827"));
  // Another clinician's visit can't be signed: it opens the form that sends the supply to that clinician, with no PIN.
  await p.evaluate(()=>{close();noteDraft=JSON.parse(JSON.stringify(db.notes.find(x=>x.id==="n2")));page="composer";render();dispenseForm("lt")});
  const other=p.locator('form[data-form="overridedispense"]');await other.waitFor();assert.equal(await other.locator('[name="provider"]').inputValue(),"Dr Other Clinician");assert.equal(await other.locator("[name=pin]").count(),0);
  assert.equal((await row("dispenses",()=>true)).length,1);
  assert.doesNotMatch(await p.locator("#edge-save-status").innerText().catch(()=>""),/not saved/);assert.deepEqual(errors,[]);
  await browser.close();console.log("Administrator as linked clinician browser test passed");process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
