// Work inbox: finished and removed work leaves everyone's list; unsaved and genuine work stays. Made-up people.
// Run: node tests/inbox-clear-browser.cjs
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"ic-owner@example.invalid",PORT:"18961"});const base="http://127.0.0.1:18961";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),clinic=(await loadDb({kind:"admin",uid:"o"})).clinics[0].id,day="2026-12-28";
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify({clinic,...x})}});
 const staff=(id,name,role)=>[rec("staff",{id,name,role,email:id+"@example.invalid",access:{status:"Active",grants:[],history:[]}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic,recordId:id}}];
 const pat=(id,name)=>rec("patients",{id,name,dob:"1980-01-01",ins:"Self pay",status:"Active",dx:[],medications:[]});
 const note=(id,patient,type)=>rec("notes",{id,patient,date:day,type,provider:"Fictional Provider",specialty:"Primary care",status:"Draft",s:"Sample",o:"",a:"",p:"",dx:[]});
 const rx=(id,patient,name,encounter)=>rec("rxOrders",{id,patient,name,encounter,strength:"500 MG",dose:"1 tablet",route:"by mouth",frequency:"daily",quantity:"30",refills:0,provider:"Fictional Provider",date:day,status:"Draft",events:[]});
 const disp=(id,name,encounter)=>rec("dispenses",{id,patient:"p1",encounter,name,date:day,at:day+"T15:00:00.000Z",quantity:30,unit:"tablet",dispensedByName:"Fictional Nurse",override:true,overrideReason:"Provider in a visit",void:null});
 await store.commit([...staff("doc1","Fictional Provider","Clinician"),...staff("doc2","Second Provider","Clinician"),pat("p1","Sample Patient"),pat("p2","Removed Patient"),
  note("n1","p1","Deleted visit"),note("n2","p1","Kept visit"),rx("r1","p1","metformin","n1"),rx("r2","p1","lisinopril","n2"),rx("r3","p1","sertraline","never-saved"),rx("r4","p2","losartan",""),
  disp("d1","phentermine","n1"),disp("d2","ondansetron","n2"),
  ...["t1","t2"].map(id=>rec("tasks",{id,patient:"p1",title:"Task "+id,team:"Clinical team",category:"General",priority:"Routine",assignee:"",details:"x",due:day,status:"Open",createdAt:day+"T10:00:00Z",updatedAt:day+"T10:00:00Z",events:[]}))]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const as=async email=>{const p=await (await browser.newContext({viewport:{width:1400,height:900}})).newPage();p.on("pageerror",e=>errors.push(e.message));await p.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");await p.evaluate(c=>{clinicId=c;nav("inbox")},clinic);return p};
 const list=p=>p.evaluate(()=>inboxItems().map(x=>x.title).sort()),flush=p=>p.evaluate(()=>EdgeSync.flushConfirmed()),shot=async(p,n)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/"+n+".png"})};
 // Coming back to the tab is what brings the list up to date.
 const back=async(p,titles)=>{await p.evaluate(()=>{schedRefreshAt=0;document.dispatchEvent(new Event("visibilitychange"))});for(let i=0;i<50;i++){if(JSON.stringify(await list(p))===JSON.stringify(titles))break;await p.waitForTimeout(100)}assert.deepEqual(await list(p),titles)};
 try{
  const doc=await as("doc1@example.invalid"),two=await as("doc2@example.invalid"),own=await as("ic-owner@example.invalid");
  const all=["Deleted visit","Kept visit","Task t1","Task t2","lisinopril","losartan","metformin","ondansetron dispensed before your signature","phentermine dispensed before your signature","sertraline"];
  assert.deepEqual(await list(doc),all);assert.deepEqual(await list(two),all);await shot(doc,"inbox-1-before");
  // The administrator deletes a visit note: the warning names the unsigned dispense.
  await own.evaluate(()=>adminDeleteForm("n1"));const f=own.locator('form[data-form="admindelete"]');await own.getByText("phentermine was dispensed on this visit",{exact:false}).waitFor();await shot(own,"inbox-2-delete-warning");
  await f.locator('[name="reason"]').fill("Test note");await f.locator('[name="confirmed"]').check();await f.getByRole("button",{name:"Delete note"}).click();await flush(own);
  const after=all.filter(t=>!/^(Deleted visit|metformin|phentermine)/.test(t));assert.deepEqual(await list(own),after);
  // It leaves the others' lists too. An order whose note simply was not saved yet stays.
  await back(doc,after);await back(two,after);
  assert.equal(await doc.locator(".inbox-table",{hasText:"metformin"}).count(),0,"the page itself was redrawn");
  // The dispensing record is untouched, and staff receive only which note is gone.
  const seen=await doc.evaluate(()=>[db.dispenses.some(d=>d.id==="d1"&&!d.void),db.rxOrders.find(r=>r.id==="r1").status,Object.keys(db.deletedNotes),db.noteArchive.length]);assert.deepEqual(seen,[true,"Cancelled",["n1"],0],"an unsent prescription from the deleted note is cancelled; the dispense stays");
  // One provider cancels an order and finishes a task; the other's list drops both.
  await two.evaluate(()=>{const r=getRx("r2");r.status="Cancelled";db.tasks.find(t=>t.id==="t1").status="Completed";save()});await flush(two);
  let left=after.filter(t=>!["lisinopril","Task t1"].includes(t));
  // Opening an item someone just handled says so instead of doing nothing.
  await back(doc,left);await doc.evaluate(()=>inboxOpen("rxdetail:r2"));await doc.getByText("no longer waiting",{exact:false}).waitFor();
  // Removed on the server: a task and a whole patient.
  await store.commit([{coll:"records",id:"tasks__t2",delete:true},{coll:"records",id:"patients__p2",delete:true}]);left=left.filter(t=>!["Task t2","losartan"].includes(t));await back(doc,left);
  // Dropping them here sends no deletions or changes back.
  await doc.evaluate(()=>{save()});await flush(doc);assert.ok(await store.get("records","rxOrders__r4"));
  // Something being edited here is never dropped, even if it was removed elsewhere.
  await two.evaluate(()=>{window.held=db.rxOrders.find(r=>r.id==="r3");held.dose="2 tablets"});await store.commit([{coll:"records",id:"rxOrders__r3",delete:true}]);await two.evaluate(()=>EdgeSync.refresh(["rxOrders"]));assert.equal(await two.evaluate(()=>db.rxOrders.includes(held)&&held.dose),"2 tablets");
  await back(doc,left=left.filter(t=>t!=="sertraline"));
  // Restoring the deleted note brings its unfinished work back.
  await own.evaluate(()=>restoreDeletedNote("del-n1"));await flush(own);await back(doc,[...left,"Deleted visit","metformin","phentermine dispensed before your signature"].sort());
  assert.equal(await doc.evaluate(()=>inboxCount()),+(await doc.locator('[data-action="nav:inbox"] .count').first().innerText()));await shot(doc,"inbox-3-after");
  assert.deepEqual(errors,[]);console.log("inbox clear browser: ok");
 }finally{await browser.close()}
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
