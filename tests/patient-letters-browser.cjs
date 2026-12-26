// Uses the real HTTP server and browser. Only mock accounts and fictional
// records are used; no live messages, patients, or production deployment.
const { chromium }=require("playwright"), assert=require("node:assert/strict");
const { spawn }=require("node:child_process");
const port=18918,base="http://127.0.0.1:"+port,owner="letter-owner@example.invalid",desk="letter-desk@example.invalid",billing="letter-billing@example.invalid",patientAccount="letter-patient@example.invalid";
const server=spawn(process.execPath,["server.mjs"],{cwd:require("node:path").join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:owner},stdio:["ignore","pipe","pipe"]});
let logs="";server.stdout.on("data",d=>logs+=d);server.stderr.on("data",d=>logs+=d);
const api=async(path,data,email=owner)=>{
 const res=await fetch(base+path,{headers:{Authorization:"Bearer mock:"+email,"Content-Type":"application/json"},...(data?{method:"POST",body:JSON.stringify(data)}:{})});
 const j=await res.json();assert.ok(res.ok,JSON.stringify(j));return j;
};
let browser;
(async()=>{
 for(let i=0;i<100;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const {db}=await api("/api/session"),c=db.clinics[0],clinic=c.id,other="letter-other";
 const record=(coll,item)=>({coll,item});
 const patients=(id,name,extra={})=>record("patients",{id,clinic,name,dob:"1980-01-01",ins:"Self pay",dx:[],medications:[],vaccines:[],docs:[],intakes:[],...extra});
 const staff=(id,name,role,email)=>record("staff",{id,clinic,name,role,email,access:{status:"Active",grants:[],viewGrants:[]}});
 await api("/api/records",{upserts:[
  record("clinics",{...c,name:"MedWoRx Prescription Weight Loss",address:"123 Example Street, TN",phone:"555-0100"}),
  record("clinics",{...c,id:other,name:"Other Medical Clinic"}),
  patients("letter-patient","Fictional Letter Patient",{email:patientAccount,portalAccess:{status:"Enabled",history:[]}}),
  patients("letter-other-patient","Second Fictional Patient",{clinic:other}),
  staff("letter-np","Avery Example, DNP, FNP-C","Clinician","np@example.invalid"),staff("letter-md","Blake Sample, MD","Supervisor","md@example.invalid"),
  staff("letter-desk","Fictional Front Desk","Front desk",desk),staff("letter-billing","Fictional Billing Staff","Billing",billing)
 ],deletes:[]});
 for(const [email,id,kind] of [[desk,"letter-desk","staff"],[billing,"letter-billing","staff"],[patientAccount,"letter-patient","patient"]])await api("/api/invite",{kind,email,recordId:id});
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const errors=[];
 async function pageFor(email){
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>new URL(r.request().url()).origin===base||r.request().url().startsWith("blob:")?r.continue():r.abort());
  await page.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);
  await page.goto(base+"/app"); await page.waitForFunction(()=>typeof window.db_ref==="function");
  return page;
 }
 const front=await pageFor(desk);
 await front.evaluate(()=>{selectedPatient="letter-patient";chartTab="Documents";chartSub="";nav("chart");chartTab="Documents";chartSub="";render()});
 const generate=front.getByRole("button",{name:"Generate letter",exact:true});
 await generate.waitFor();await generate.click();
 const dialog=front.getByRole("dialog",{name:"Generate letter — Phentermine"});
 await dialog.getByText("Fictional Letter Patient",{exact:true}).waitFor();
 const issue=dialog.getByRole("button",{name:"Generate letter (PDF)"});
 await issue.waitFor();assert.equal(await issue.isDisabled(),true);
 await dialog.getByLabel("No / unable to verify.").check();assert.equal(await issue.isDisabled(),true);
 await dialog.getByLabel("Yes — I verified the prescription.").check();assert.equal(await issue.isDisabled(),true,"a provider must be chosen");
 const signer=dialog.getByLabel("Provider signature on the letter");assert.ok((await signer.locator("option").allInnerTexts()).includes("Avery Example, DNP, FNP-C"));await signer.selectOption("Blake Sample, MD");assert.equal(await issue.isDisabled(),false);if(process.env.SHOTS)await front.screenshot({path:process.env.SHOTS+"/letter-form.png"});
 await dialog.getByLabel("Also release this letter to the patient’s portal at their request.").check();
 await issue.click();
 await front.getByRole("dialog",{name:"Prescription Medication Verification - Phentermine"}).waitFor();
 assert.equal(await front.locator('iframe[title="Medication verification letter PDF"]').count(),1);
 const downloadPromise=front.waitForEvent("download");
 await front.getByRole("link",{name:"Download PDF"}).click();
 const download=await downloadPromise;assert.match(download.suggestedFilename(),/Prescription Medication Verification - Phentermine/);
 const q=new URLSearchParams({clinic,patient:"letter-patient"});
 const list=await api("/api/patient-letters/list?"+q,null,desk);
 assert.equal(list.docs.length,1);assert.equal(list.docs[0].by,"Fictional Front Desk");assert.equal(list.docs[0].released,true);
 await front.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).last().click();
 await front.getByRole("button",{name:"View / print PDF",exact:true}).waitFor();
 assert.equal(await front.getByRole("button",{name:"View / print PDF",exact:true}).count(),1);
 // A billing employee gains only the fixed letter workflow; scanning and
 // uploading clinical documents stay unavailable for this role.
 const bill=await pageFor(billing);
 await bill.evaluate(()=>{selectedPatient="letter-patient";chartTab="Documents";chartSub="";nav("chart");chartTab="Documents";chartSub="";render()});
 await bill.getByRole("button",{name:"Generate letter",exact:true}).waitFor();
 assert.equal(await bill.getByRole("button",{name:"Upload file",exact:true}).count(),0);
 assert.equal(await bill.getByRole("button",{name:"Scan document",exact:true}).count(),0);
 await bill.getByRole("button",{name:"View / print PDF",exact:true}).waitFor();
 const portal=await pageFor(patientAccount);
 await portal.getByText("Released medication letters",{exact:true}).waitFor();
 await portal.getByRole("button",{name:"View / print PDF",exact:true}).click();
 await portal.getByRole("dialog",{name:"Prescription Medication Verification - Phentermine"}).waitFor();
 assert.equal(await portal.getByRole("button",{name:"Generate letter",exact:true}).count(),0);
 const admin=await pageFor(owner);
 await admin.evaluate(id=>{clinicId=id;selectedPatient="letter-other-patient";chartTab="Documents";chartSub="";nav("chart");chartTab="Documents";chartSub="";render()},other);
 assert.equal(await admin.getByRole("button",{name:"Generate letter",exact:true}).count(),0);
 assert.deepEqual(errors,[]);
 console.log("Real browser: front-desk Yes/No gate, PDF download, chart filing, billing role, patient release and non-Medworx isolation passed.");
})().catch(e=>{console.error(e);console.error(logs);process.exitCode=1}).finally(async()=>{await browser?.close();server.kill()});
