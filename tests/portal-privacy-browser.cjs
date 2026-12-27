// Real application browser regression with fictional patient records, local memory only.
const assert=require("node:assert/strict"),{chromium}=require("playwright");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.EDGE_SMS="mock";process.env.PORT="18982";process.env.OWNER_EMAIL="portal-owner@example.invalid";
const base="http://localhost:18982",owner="portal-owner@example.invalid",patient="portal-reader@example.invalid";
const headers=e=>({Authorization:"Bearer mock:"+e,"Content-Type":"application/json"});
const api=async(path,body,email=owner)=>{const r=await fetch(base+path,{headers:headers(email),...(body?{method:"POST",body:JSON.stringify(body)}:{})});assert.ok(r.ok,await r.clone().text());return r.json()};
(async()=>{
  await import("../server.mjs");
  let d=(await api("/api/session")).db,c=d.clinics[0],clinic=c.id,pid="portal-demo",date=new Date(Date.now()+2*864e5).toISOString().slice(0,10);
  const hours=Array.from({length:7},()=>({open:true,periods:[{start:"08:00",end:"17:00"}]})),p={id:pid,clinic,name:"Example Portal",dob:"1980-01-01",email:patient,portalAccess:{status:"Enabled"},portalVisibility:{overrides:{medications:"hide"}},medications:[{id:"med",name:"HIDDEN MEDICATION",status:"Active"}],clinicalHistory:{reason:"PRIVATE CLINICAL HISTORY"},intakes:[],screenings:[]};
  const baseRows=[{coll:"clinics",item:{...c,specialty:"Primary care",scheduling:{...c.scheduling,online:true,timezone:"America/Chicago",lead:0,horizon:60,hours,providers:[{name:"Provider A",active:true,days:[0,1,2,3,4,5,6]}],types:[{id:"fu",name:"Follow-up",duration:30,active:true,online:true,modes:["In person"],screeners:["phq2"]}]}}},{coll:"patients",item:p},{coll:"notes",item:{id:"signed",clinic,patient:pid,status:"Signed",signedBody:{body:"PRIVATE SOAP BODY"}}},{coll:"portalSummaries",item:{id:"public",clinic,patient:pid,note:"signed",active:true,text:"Public friendly care summary",at:new Date().toISOString()}},{coll:"appointments",item:{id:"future",clinic,patient:pid,date,time:"09:00",provider:"Provider A",typeId:"fu",type:"Follow-up",duration:30,mode:"In person",status:"Scheduled",screeners:["phq2"]}}];
  await api("/api/records",{upserts:baseRows});await api("/api/invite",{kind:"patient",email:patient,recordId:pid});
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
    page.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});page.on("console",m=>{if(m.type()==="error")console.error("console",m.text())});
    await page.addInitScript(email=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+email,refreshToken:"",exp:Date.now()+3600000})),patient);
    await page.goto(base+"/app");try{await page.waitForFunction(()=>typeof window.db_ref==="function",{},{timeout:6000})}catch(e){console.error(await page.locator("body").innerText().catch(()=>"no body"));throw e;}
    assert.doesNotMatch(JSON.stringify(await page.evaluate(()=>window.db_ref())),/PRIVATE SOAP BODY|HIDDEN MEDICATION|PRIVATE CLINICAL HISTORY/);
    await page.getByRole("button",{name:"View summary"}).click();await page.getByText("Public friendly care summary").waitFor();await page.evaluate(()=>close());
    await page.getByRole("button",{name:"Message clinic",exact:true}).click();
    await page.locator("#modal-root [name=subject]").fill("Appointment question");
    await page.locator("#modal-root [name=text]").fill("Can I ask a scheduling question?");
    await page.locator("#modal-root [name=confirmed]").check();await page.locator("#modal-root button[type=submit]").click();await page.evaluate(()=>EdgeSync.flushConfirmed());
    let d=(await api("/api/session")).db;assert.ok(d.threads.some(x=>x.patient===pid&&x.subject==="Appointment question"));
    // Actual booking UI invokes server validation before displaying confirmation.
    await page.evaluate(()=>{close();nav("booking");});
    await page.getByRole("heading",{name:"Book an appointment",exact:true}).waitFor();
    const d2=new Date(Date.now()+864e5).toISOString().slice(0,10);
    await page.evaluate(date=>{bookingStateFor().date=date;bookingStateFor().week=date;render()},d2);
    const slot=await page.evaluate(()=>slotsFor(bookingState.date,typeById(bookingState.type),"",{online:true,patient:portalPatient})[0]);
    assert.ok(slot);await page.evaluate(slot=>{bookingStateFor().time=slot.time;reviewBooking()},slot);
    await page.locator("#modal-root [name=confirmBooking]").check();
    await page.locator("#modal-root button[type=submit]").click();
    await page.waitForFunction(()=>window.db_ref().appointments.some(a=>a.patient==="portal-demo"&&a.id!=="future"));
    d=(await api("/api/session")).db;assert.ok(d.appointments.some(a=>a.patient===pid&&a.id!=="future"&&a.status==="Scheduled"));
    assert.deepEqual(errors,[]);
    console.log("Patient portal privacy, real messaging and confirmed booking browser regression passed.");
  }finally{await browser.close();}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
