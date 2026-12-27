// Reviewing patient-completed questionnaires needs only the attestation box; the comment is optional. Made-up patient.
// Run: node tests/questionnaire-review-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"review-owner@example.invalid",PORT:"18989"});const base="http://127.0.0.1:18989";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),clinic=(await loadDb({kind:"admin",uid:"o"})).clinics[0].id,at=new Date().toISOString();
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
 const screen=(id,flag)=>({id,kind:"phq",date:at.slice(0,10),at,score:flag?9:4,severity:"Mild",flag,answers:[],itemScores:[],source:"Patient self-report",review:null}),s=[screen("s1",true),screen("s2",false),screen("s3",true)];
 await store.commit([rec("staff",{id:"doc1",clinic,name:"Fictional Provider",role:"Clinician",isProvider:true,email:"doc1@example.invalid",access:{status:"Active",grants:[],history:[]}}),{coll:"invites",id:encodeURIComponent("doc1@example.invalid"),fields:{kind:"staff",role:"Clinician",clinic,recordId:"doc1"}},
  rec("patients",{id:"p1",clinic,name:"Sample Patient",dob:"1990-12-23",ins:"Self pay",status:"Active",dx:[],medications:[],screenings:s,intakes:[{id:"i1",at,form:"Health history",source:"Patient portal",fields:{reason:"Fictional visit"},allergyStatus:"None known",allergies:"",medStatus:"None",meds:[],review:null}]}),
  ...s.map(r=>({coll:"screeningSubmissions",id:r.id,fields:{clinic,patient:"p1",data:JSON.stringify(r)}}))]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[],p=await (await browser.newContext({viewport:{width:1300,height:900}})).newPage();p.on("pageerror",e=>errors.push(e.message));
 const saved=async(coll,id)=>JSON.parse((await store.get("records",coll+"__"+id)).data),box=p.locator("#modal-root"),shot=n=>process.env.SHOTS?p.screenshot({path:process.env.SHOTS+"/"+n+".png"}):0,submit=()=>box.locator('button[type="submit"]').click();
 try{
  await p.addInitScript(()=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:doc1@example.invalid",refreshToken:"",exp:Date.now()+3600000})));await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");await p.evaluate(()=>chart("p1"));
  // The attestation box is still required, for a flagged response and an ordinary one.
  await p.evaluate(()=>screeningReviewForm("p1","s1"));await box.getByText("Assessment, action and disposition (optional)").waitFor();await submit();assert.equal(await p.evaluate(()=>P("p1").screenings.find(x=>x.id==="s1").review),null);await box.locator('[name="confirmed"]').check();await shot("questionnaire-review");await submit();await p.waitForFunction(()=>P("p1").screenings.find(x=>x.id==="s1").review);
  await p.evaluate(()=>screeningReviewForm("p1","s2"));await box.locator('[name="confirmed"]').check();await submit();await p.waitForFunction(()=>P("p1").screenings.find(x=>x.id==="s2").review);
  // A comment is still kept when one is written.
  await p.evaluate(()=>screeningReviewForm("p1","s3"));await box.locator('[name="note"]').fill("Safety plan reviewed.");await box.locator('[name="confirmed"]').check();await submit();await p.waitForFunction(()=>P("p1").screenings.find(x=>x.id==="s3").review);await p.evaluate(()=>EdgeSync.flushConfirmed());
  const l=(await saved("patients","p1")).screenings,r=id=>l.find(x=>x.id===id).review;assert.ok(r("s1")?.by&&r("s1").note==="","the server keeps a flagged review without a comment");assert.ok(r("s2")?.at);assert.equal(r("s3").note,"Safety plan reviewed.");
  // Patient intake works the same way.
  await p.evaluate(()=>historyReview("p1"));await box.getByText("follow-up (optional)",{exact:false}).waitFor();await submit();assert.equal(await p.evaluate(()=>P("p1").intakes[0].review),null);await box.locator('[name="confirmed"]').check();await shot("intake-review");await submit();await p.waitForFunction(()=>P("p1").intakes[0].review);await p.evaluate(()=>EdgeSync.flushConfirmed());const i=(await saved("patients","p1")).intakes[0];assert.ok(i.review.by);assert.equal(i.review.text,"");
  await p.reload();await p.waitForFunction(()=>typeof window.db_ref==="function");assert.ok(await p.evaluate(()=>P("p1").screenings.every(x=>x.review)));assert.deepEqual(errors,[]);console.log("Questionnaire review browser test passed");
 }finally{await browser.close()}
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
