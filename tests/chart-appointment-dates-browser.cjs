// The chart and telehealth lists show each appointment's date, newest first; the daily schedule stays time only. Made-up people.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"ad-owner@example.invalid",PORT:"18955"});const base="http://127.0.0.1:18955";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),clinic=(await loadDb({kind:"admin",uid:"o"})).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify({clinic,...x})}});
 const appt=(id,date,time,mode,status)=>rec("appointments",{id,patient:"p1",date,time,type:"Follow-up",mode,status,provider:"Fictional Provider",duration:30});
 await store.commit([rec("patients",{id:"p1",name:"Sample Patient",dob:"1990-01-02",ins:"Self pay",status:"Active",dx:[],medications:[]}),appt("a1","2026-11-03","15:00","In person","Cancelled"),appt("a2","2027-02-09","08:30","Telehealth","Scheduled"),appt("a3","2026-12-01","09:00","Telehealth","Completed")]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 try{
  const p=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.addInitScript(()=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:ad-owner@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
  await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");
  await p.waitForTimeout(400); // the first screen finishes drawing before the chart opens
  const dates=()=>p.locator(".appt-date").allInnerTexts();
  await p.evaluate(c=>{clinicId=c;chart("p1");chartTab="Appointments";render()},clinic);
  assert.deepEqual(await dates(),["Feb 9, 2027","Dec 1, 2026","Nov 3, 2026"]);await p.getByRole("columnheader",{name:"Date & time"}).waitFor();if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/chart-appointments.png"});
  await p.evaluate(()=>nav("telehealth"));assert.deepEqual(await dates(),["Feb 9, 2027","Dec 1, 2026"]);
  await p.evaluate(()=>nav("dashboard"));assert.deepEqual(await dates(),[]);
  assert.deepEqual(errors,[]);console.log("chart appointment dates browser: ok");
 }finally{await browser.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
