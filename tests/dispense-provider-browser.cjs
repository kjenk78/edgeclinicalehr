// Choosing the prescriber for onsite supply when a visit has no appointment (fictional data only), against the real server.
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18897";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18897",DANA="Dana Rivers, NP",OTHER="Dr Other Clinician";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),{verifyIdToken}=await import("../lib/identity.mjs");await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""})).clinics[0],id=c.id,at=new Date().toISOString(),today=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  const wl={meds:{phen:{drug:"phentermine",decision:"Continue",dose:"37.5 mg",qty:"30"}}},note=(nid,patient,extra)=>rec("notes",{id:nid,clinic:id,patient,date:today,provider:"",type:"Follow-up",status:"Draft",dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[],...extra});
  const staff=(sid,name,role,email)=>rec("staff",{id:sid,clinic:id,name,role,email,access:{status:"Active",grants:[]}}),login=async(email,role,sid)=>({coll:"users",id:(await verifyIdToken("mock:"+email)).uid,fields:{email,kind:"staff",role,clinic:id,recordId:sid,status:"Active"}});
  const pt=(pid,name)=>rec("patients",{id:pid,clinic:id,name,dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],medications:[],vaccines:[]});
  await store.commit([
    rec("clinics",{...c,name:"Riverbend Test Clinic"}),staff("dana",DANA,"Clinician","dana@example.invalid"),staff("other",OTHER,"Clinician","other@example.invalid"),staff("desk","Fictional Desk","Front desk","desk@example.invalid"),
    await login("dana@example.invalid","Clinician","dana"),await login("desk@example.invalid","Front desk","desk"),
    pt("p1","Maya Ellison"),pt("p2","Jordan Sample"),
    rec("appointments",{id:"a2",clinic:id,patient:"p2",provider:OTHER,date:today,time:"09:00",duration:30,type:"Follow-up",status:"Checked in"}),
    note("walkin","p1",{wl}),note("walkin2","p1",{wl}),note("walkin3","p1",{wl}),note("booked","p2",{wl,appointment:"a2"}),
    rec("stockItems",{id:"it",clinic:id,name:"Phentermine hydrochloride",strength:"37.5 mg tablet",unit:"Tablet",reorder:0}),
    rec("stockLots",{id:"lt",clinic:id,item:"it",number:"TEST-1",expiry:"2099-01-31",quarantine:false}),
    rec("stockMoves",{id:"mv",clinic:id,lot:"lt",kind:"Received",delta:300,reason:"Test invoice",at})
  ]);
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
  const open=async email=>{const p=await (await browser.newContext({viewport:{width:1280,height:950}})).newPage();p.on("pageerror",e=>errors.push(e.message));p.on("response",async r=>{if(r.status()>=400&&r.url().includes("/api/records"))errors.push(r.status()+" "+(await r.text()).slice(0,200))});await p.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");await p.evaluate(cid=>{if(clinicId!==cid){clinicId=cid;render()}},id);return p};
  const shot=(p,n)=>process.env.SHOTS?p.screenshot({path:path.join(process.env.SHOTS,"dispprov-"+n+".png")}):null,form=(p,t)=>p.locator('#modal-root form[data-form="'+t+'"]');
  const all=async(coll,f)=>(await store.query("records",[["coll",coll],["clinic",id]])).map(r=>JSON.parse(r.data)).filter(f||(()=>true)),until=async(f,w)=>{for(let i=0;i<60;i++){const v=await f();if(v)return v;await new Promise(r=>setTimeout(r,250))}throw new Error("Timed out: "+w)};
  const visit=(p,n)=>p.evaluate(n=>{close();noteDraft=JSON.parse(JSON.stringify(db.notes.find(x=>x.id===n)));page="composer";render();dispenseForm("lt")},n);
  const choices=f=>f.locator('[name="provider"] option').evaluateAll(o=>o.map(x=>x.value).filter(Boolean));
  const finish=async(f,provider)=>{if(provider)await f.locator('[name="provider"]').selectOption(provider);await f.evaluate(form=>{for(const [k,v] of Object.entries({quantity:"30",dose:"37.5 mg",route:"Oral",frequency:"Take 1 tablet by mouth every morning",indication:"Weight management",overrideReason:"Fictional: patient waiting"})){const e=form.querySelector('[name="'+k+'"]');if(e&&!e.value)e.value=v}form.querySelectorAll("input[type=checkbox][required]").forEach(x=>x.checked=true)});await f.locator('button[type="submit"]').click()};
  // Front desk at checkout: no appointment means choosing; an appointment fills in its provider.
  const desk=await open("desk@example.invalid");
  await desk.evaluate(()=>overrideDispenseForm("tile","booked","phen"));assert.equal(await form(desk,"overridedispense").locator('[name="provider"]').inputValue(),OTHER);
  await desk.evaluate(()=>overrideDispenseForm("tile","walkin","phen"));let f=form(desk,"overridedispense");assert.deepEqual(await choices(f),[DANA,OTHER]);assert.equal(await f.locator('[name="provider"]').inputValue(),"");
  await finish(f);assert.equal((await all("dispenses")).length,0,"a prescriber is required");await finish(f,OTHER);
  let d=await until(async()=>(await all("dispenses",x=>x.encounter==="walkin"))[0],"front desk supply");assert.equal(d.provider,OTHER);assert.equal(d.attestation.status,"Pending prescriber attestation");
  // Administrator inside a new visit with no appointment: the box used to be blank and locked.
  const admin=await open("admin@example.invalid");
  await visit(admin,"walkin2");f=form(admin,"overridedispense");await f.waitFor();assert.deepEqual(await choices(f),[DANA,OTHER]);await f.locator('[name="provider"]').scrollIntoViewIfNeeded();await shot(admin,"choose");await finish(f,DANA);
  d=await until(async()=>(await all("dispenses",x=>x.encounter==="walkin2"))[0],"administrator supply");assert.equal(d.provider,DANA);assert.equal(d.override,true);
  await admin.getByText("Print patient label").first().waitFor(); // the label window opens once the supply is saved
  assert.equal((await until(async()=>(await all("notes",n=>n.id==="walkin2"&&n.provider))[0],"visit provider")).provider,DANA,"the visit is assigned to the chosen prescriber");
  await visit(admin,"booked");f=form(admin,"overridedispense");await f.waitFor();assert.equal(await f.locator('[name="provider"]').inputValue(),OTHER,"defaults to the appointment provider");
  // The clinician still signs directly; choosing a colleague instead sends it to that colleague.
  const dana=await open("dana@example.invalid");
  await visit(dana,"walkin3");f=form(dana,"stockdispense");await f.waitFor();assert.equal(await f.locator('[name="provider"]').inputValue(),DANA);await f.locator('[name="quantity"]').fill("15");
  await f.locator('[name="provider"]').selectOption(OTHER);f=form(dana,"overridedispense");await f.waitFor();assert.equal(await f.locator('[name="provider"]').inputValue(),OTHER);assert.equal(await f.locator('[name="quantity"]').inputValue(),"15");
  await visit(dana,"walkin3");f=form(dana,"stockdispense");await finish(f,DANA);
  d=await until(async()=>(await all("dispenses",x=>x.encounter==="walkin3"))[0],"clinician supply");assert.equal(d.provider,DANA);assert.ok(!d.override);assert.equal((await all("rxOrders",o=>o.id===d.rxOrder))[0].signedBy,DANA);
  assert.deepEqual(errors,[]);await browser.close();console.log("Dispense prescriber choice browser test passed");process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
