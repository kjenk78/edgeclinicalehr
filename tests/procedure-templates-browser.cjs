// Medical aesthetics and IV therapy listed as built-in templates: Settings rows, on/off, Visit template. Fictional data only.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"o@example.invalid",PORT:"18994"});const base="http://127.0.0.1:18994";
(async()=>{const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");await import("../server.mjs");const c=(await loadDb({kind:"admin",role:"Administrator",uid:"o",email:"o@example.invalid",clinic:"",recordId:""})).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:c,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify({clinic:c,...x})}});
 const staff=(id,role)=>[rec("staff",{id,name:"Sample "+role,role,email:id+"@example.invalid",access:{status:"Active",grants:[],history:[]}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic:c,recordId:id}}];
 const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago"}).format(new Date());
 await store.commit([...staff("doc","Clinician"),rec("patients",{id:"p1",name:"Sample Patient",dob:"1990-01-01",status:"Active",dx:[],docs:[],medications:[],vitalsLog:[]}),rec("appointments",{id:"a1",patient:"p1",date:day,time:"09:00",type:"Follow-up",status:"In room",provider:"Sample Clinician"})]);
 const b=await chromium.launch({args:["--no-sandbox"],...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})}),errs=[];
 const as=async who=>{const p=await (await b.newContext({viewport:{width:1300,height:1000}})).newPage();p.on("pageerror",e=>errs.push(e.message));p.on("response",r=>{if(r.status()>=400&&r.url().includes("/api/records"))errs.push(r.status()+" "+r.url())});p.on("dialog",d=>d.accept());await p.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e+"@example.invalid",refreshToken:"",exp:Date.now()+3600000})),who);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function"&&!!window.EDGE_REAL);await p.waitForTimeout(400);return p};
 const shot=async(l,n)=>process.env.SHOTS&&l.screenshot({path:process.env.SHOTS+"/"+n+".png"});
 // Settings: listed with the other built-in templates, can be viewed, not copied, and switched off per clinic.
 const own=await as("o");await own.evaluate(()=>{nav("templates")});
 for(const k of ["aesthetics","iv"]){const row=own.locator("tr",{has:own.locator('[data-builtin-tpl="procedure:'+k+'"]')});assert.equal(await row.count(),1);assert.equal(await row.locator("input").isChecked(),true);assert.equal(await row.getByRole("button",{name:"Copy & edit"}).count(),0);await row.getByRole("button",{name:"View"}).click();assert.match(await own.locator(".modal").innerText(),k==="iv"?/Additives and medications/:/Facial injection map/);await own.evaluate(()=>close())}
 await shot(own.locator(".tpl-page"),"proc-settings");
 // Visit template from an appointment's note: aesthetics replaces the sections and keeps the visit; IV opens its own record.
 const doc=await as("doc");await doc.evaluate(()=>{chart("p1");newNote("p1",db.appointments.find(a=>a.id==="a1"),true);noteDraft.s="Old text";noteDraft.dx=[["L98.8","Other specified disorders of skin"]];render();templatePicker()});
 assert.equal(await doc.locator('[data-action^="procedurenote:"]').count(),2);await shot(doc.locator(".modal"),"proc-picker");
 await doc.locator('[data-action="procedurenote:iv"]').click();await doc.locator("[data-iv-root]").waitFor();assert.equal(await doc.evaluate(()=>!noteDraft.aesthetics&&noteDraft.s),"Old text");
 await doc.evaluate(()=>{close();templatePicker()});await doc.locator('[data-action="procedurenote:aesthetics"]').click();await doc.locator('#noteForm [data-aes-field="visit"]').waitFor();
 assert.deepEqual(await doc.evaluate(()=>[noteDraft.appointment,noteDraft.type,noteDraft.brief,noteDraft.s,noteDraft.psy===undefined,noteDraft.dx[0][0],noteDraft.provider]),["a1","Medical aesthetics",true,"",true,"L98.8","Sample Clinician"]);
 await doc.locator('[data-aes-field="concerns"]').fill("Synthetic concern");await doc.locator('.note-actionbar [data-action="savedraft"]').click();await doc.evaluate(()=>EdgeSync.flushConfirmed());
 let n=JSON.parse((await store.query("records",[["coll","notes"]]))[0].data);assert.equal(n.appointment,"a1");assert.equal(n.aesthetics.concerns,"Synthetic concern");
 // Off for the clinic: gone from the chart and the picker; the draft already started still opens.
 for(const k of ["aesthetics","iv"])await own.locator('[data-builtin-tpl="procedure:'+k+'"]').uncheck();await own.evaluate(()=>EdgeSync.flushConfirmed());
 const doc2=await as("doc");await doc2.evaluate(()=>chart("p1"));assert.equal(await doc2.locator('[data-aes-action="new"],[data-iv-action="new"]').count(),0);
 await doc2.evaluate(id=>openNote(id),n.id);await doc2.locator('#noteForm [data-aes-field="concerns"]').waitFor();assert.equal(await doc2.locator('[data-aes-field="concerns"]').inputValue(),"Synthetic concern");
 await doc2.evaluate(()=>{newNote("p1",undefined,true);templatePicker()});assert.equal(await doc2.locator('[data-action^="procedurenote:"]').count(),0);
 // The owner's own sign-in can't write IV records, so the card says why.
 await own.locator('[data-builtin-tpl="procedure:iv"]').check();await own.evaluate(()=>{chart("p1");newNote("p1",undefined,true);if(noteDraft)templatePicker()});
 if(await own.locator('[data-action="procedurenote:iv"]').count()){assert.equal(await own.locator('[data-action="procedurenote:iv"]').isDisabled(),true);assert.match(await own.locator('[data-action="procedurenote:iv"]').innerText(),/Needs a nurse/)}
 assert.deepEqual(errs,[]);await b.close();console.log("Procedure templates browser test passed");process.exit(0)})().catch(e=>{console.error(e);process.exit(1)});
