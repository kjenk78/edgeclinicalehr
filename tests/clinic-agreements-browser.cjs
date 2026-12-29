// Browser and HTTP integration test with fictional site and mock accounts.
const assert=require("node:assert/strict"),{chromium}=require("playwright"),{spawn}=require("node:child_process");
const port=18928,base="http://127.0.0.1:"+port,owner="agreement-owner@example.invalid",client="agreement-client@example.invalid",front="agreement-front@example.invalid";
const server=spawn(process.execPath,["server.mjs"],{cwd:require("node:path").join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:owner},stdio:["ignore","pipe","pipe"]});
let logs="",browser;server.stdout.on("data",d=>logs+=d);server.stderr.on("data",d=>logs+=d);
async function api(path,data,email=owner,expected=200){
 const r=await fetch(base+path,{headers:{Authorization:"Bearer mock:"+email,"Content-Type":"application/json"},...(data?{method:"POST",body:JSON.stringify(data)}:{})});
 const j=await r.json();assert.equal(r.status,expected,JSON.stringify(j));return j;
}
(async()=>{
 for(let i=0;i<100;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const {db}=await api("/api/session"),c=db.clinics[0],clinic=c.id;
 const record=(coll,item)=>({coll,item});
 const staff=(id,name,role,email)=>record("staff",{id,clinic,name,role,email,access:{status:"Active",consoleGranted:role==="Subadministrator",grants:[],viewGrants:[]}});
 await api("/api/records",{upserts:[record("clinics",{...c,name:"Fictional Subscriber LLC"}),staff("agreement-rep","Sample Clinic Officer","Subadministrator",client),staff("agreement-front","Sample Receptionist","Front desk",front)],deletes:[]});
 for(const [email,id] of [[client,"agreement-rep"],[front,"agreement-front"]])await api("/api/invite",{kind:"staff",email,recordId:id});
 await api("/api/clinic-agreements/list?clinic="+clinic,null,front,403);
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const errors=[];
 async function pageFor(email){
  const p=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
  p.on("pageerror",e=>errors.push(e.message));
  await p.route("**/*",r=>new URL(r.request().url()).origin===base||r.request().url().startsWith("blob:")?r.continue():r.abort());
  await p.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);
  await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");return p;
 }
 const org=await pageFor(owner);
 // The in-app review, approve, sign and countersign screens; clinic settings themselves list only fully signed copies.
 const openManage=async p=>{await p.evaluate(id=>window.EdgeClinicAgreements.manage({clinic:id,valid:()=>true,modal,toast}),clinic);await p.getByRole("dialog",{name:"Clinic agreements"}).getByRole("heading",{name:"Fictional Subscriber LLC",exact:true}).waitFor()};
 const orgOpen=()=>openManage(org);
 async function choose(page){await page.getByRole("dialog",{name:"Clinic agreements"}).getByRole("button",{name:"Review agreement",exact:true}).nth(1).click();await page.getByRole("dialog",{name:"Master Subscription Agreement"}).locator("iframe").waitFor();}
 await orgOpen();await choose(org);
 const approve=org.getByRole("button",{name:"Approve template",exact:true});assert.equal(await approve.isDisabled(),true);
 await org.getByLabel(/I have authority and confirm/).check();await approve.click();
 await org.getByText("Ready to sign",{exact:true}).waitFor();
 const subscriber=await pageFor(client);
 await subscriber.evaluate(()=>nav("settings"));
 await subscriber.getByRole("button",{name:"Clinic agreements",exact:true}).click();await subscriber.getByText("No fully signed agreements yet").waitFor();await openManage(subscriber);await choose(subscriber);
 const signed=subscriber.getByRole("button",{name:"Electronically sign agreement",exact:true});assert.equal(await signed.isDisabled(),true);
 await subscriber.getByLabel("Full legal name (typed electronic signature)").fill("Sample Clinic Officer");await subscriber.getByLabel("Title / authority").fill("Owner");
 await subscriber.getByLabel(/I confirm that the Subscriber name/).check();assert.equal(await signed.isDisabled(),true);
 await subscriber.getByLabel(/I have reviewed this Agreement and its Billing Schedule/).check();assert.equal(await signed.isDisabled(),false);
 await signed.click();await subscriber.getByText("Pending countersignature",{exact:true}).waitFor();
 await orgOpen();await choose(org);await org.getByLabel("Full legal name (typed electronic signature)").fill("Example EdgeClinical Officer");await org.getByLabel("Title / authority").fill("Authorized officer");
 await org.getByLabel(/I confirm I am authorized to execute/).check();await org.getByLabel(/I have reviewed this Agreement and its Billing Schedule/).check();
 await org.getByRole("button",{name:"Countersign agreement",exact:true}).click();await org.getByText("Executed",{exact:true}).waitFor();
 const dl=org.waitForEvent("download");await org.getByRole("link",{name:"Download / print PDF"}).click();assert.match((await dl).suggestedFilename(),/EdgeClinical-MSA-executed\.pdf/);
 const states=await api("/api/clinic-agreements/list?clinic="+clinic,null,client);assert.equal(states.agreements.find(a=>a.type==="msa").status,"Executed");assert.equal(states.agreements.find(a=>a.type==="baa").status,"Awaiting template approval");
 assert.deepEqual(errors,[]);console.log("Clinic agreement approval, clinic e-signature, EdgeClinical countersignature and signed PDF download passed in browser.");
})().catch(e=>{console.error(e);console.error(logs);process.exitCode=1}).finally(async()=>{await browser?.close();server.kill()});
