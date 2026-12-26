// End-to-end browser download of synthetic data from the actual server.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),{spawn,spawnSync}=require("node:child_process"),fs=require("node:fs"),crypto=require("node:crypto");
const port=19017,base="http://127.0.0.1:"+port,owner="migration-owner@example.invalid";
(async()=>{
 const child=spawn(process.execPath,["server.mjs"],{env:{...process.env,EDGE_STORE:"memory",EDGE_AUTH:"mock",EDGE_SMS:"mock",OWNER_EMAIL:owner,PORT:String(port),SMTP_HOST:"",SMTP_USER:"",SMTP_PASS:"",SMTP_FROM:""},stdio:["ignore","pipe","pipe"]});
 let browser;
 try{
  for(let i=0;i<100;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,60))}
  const headers={Authorization:"Bearer mock:"+owner,"Content-Type":"application/json"};
  const session=await (await fetch(base+"/api/session",{headers})).json(),clinic=session.db.clinics[0].id;
  const p={id:"migration-test-patient",clinic,name:"Fictional Export Patient",dob:"1980-01-01",phone:"555-0100",dx:[["Z00.00","Encounter for general examination"]],allergies:"Not documented",medications:[]};
  const n={id:"migration-test-note",clinic,patient:p.id,status:"Signed",signedBody:{body:"Fictional immutable signed clinical text",date:"2026-12-01",type:"Follow-up"},providerSignature:{name:"Fictional Provider",legacy:true,at:"2026-12-01T10:00:00Z"}};
  const seed=await fetch(base+"/api/records",{headers,method:"POST",body:JSON.stringify({upserts:[{coll:"patients",item:p},{coll:"notes",item:n},{coll:"patientCharges",item:{id:"migration-charge",clinic,patient:p.id,amount:1000,date:"2026-12-01",kind:"Cash pay visit"}}]})});assert.equal(seed.status,200,await seed.text());
  const pdf=Buffer.from("%PDF-1.4\nFictional scan bytes\n%%EOF").toString("base64");
  const scan=await fetch(base+"/api/scans/save",{headers,method:"POST",body:JSON.stringify({id:crypto.randomUUID(),clinic,patient:p.id,category:"Medical Records",type:"application/pdf",data:pdf,confirmed:true,source:"File capture"})});assert.equal(scan.status,200,await scan.text());
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  const page=await browser.newPage({acceptDownloads:true}),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(email=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+email,refreshToken:"",exp:Date.now()+3600000})),owner);
  await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function"&&!!window.EdgeMigrationExport);
  await page.evaluate(()=>nav("records"));
  await page.getByRole("button",{name:"Export records",exact:true}).click();
  const picker=page.locator('#modal-root [name="format"]');assert.match((await picker.locator("option").allTextContents()).join(" " ),/Universal migration format — current clinic \(ZIP · recommended\)/);
  await picker.selectOption("universal");await page.locator('#modal-root input[name="confirmed"]').check();
  const pending=page.waitForEvent("download",{timeout:45000});await page.getByRole("button",{name:"Download export",exact:true}).click();const download=await pending;assert.match(download.suggestedFilename(),/^edge-universal-.*\.zip$/);const file=await download.path();assert.ok(fs.statSync(file).size>0);
  const z=spawnSync("python3",["-c","import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; m=json.loads(z.read('manifest.json')); assert m['sourceCounts']['patients']==1; assert m['signedNoteFiles']==1; assert m['scanInputCount']==1; assert 'fhir/Patient.ndjson' in z.namelist(); assert b'Fictional immutable signed clinical text' in z.read(next(p for p in z.namelist() if p.startswith('clinical/') and 'note-' in p)); assert b'Fictional scan bytes' in z.read(next(p for p in z.namelist() if p.endswith('.pdf')))",file]);
  assert.equal(z.status,0,z.stderr?.toString());assert.deepEqual(errors,[]);
  console.log("Universal migration ZIP downloaded through real workspace with verified fictional signed note and scanned bytes.");
 }finally{if(browser)await browser.close();child.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
