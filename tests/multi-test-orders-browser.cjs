// Several tests on one signed order, tests that aren't listed, and results that come back separately. Fictional data only.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"o@example.invalid",PORT:"18977"});const base="http://127.0.0.1:18977";
(async()=>{const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");await import("../server.mjs");const c=(await loadDb({kind:"admin",role:"Administrator",uid:"o",email:"o@example.invalid",clinic:"",recordId:""})).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:c,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify({clinic:c,...x})}});
 await store.commit([rec("staff",{id:"doc",name:"Alex Example, NP",role:"Clinician",email:"doc@example.invalid",access:{status:"Active",grants:[],history:[]}}),{coll:"invites",id:encodeURIComponent("doc@example.invalid"),fields:{kind:"staff",role:"Clinician",clinic:c,recordId:"doc"}},
  rec("patients",{id:"p1",name:"Sample Patient",dob:"1970-01-01",status:"Active",dx:[["E11.9","Type 2 diabetes"]],docs:[],medications:[],vitalsLog:[]}),
  rec("orders",{id:"old",patient:"p1",encounter:"",kind:"Laboratory",test:"TSH",priority:"Routine",requested:"2026-12-01",destination:"Lab",provider:"Alex",diagnoses:"",indication:"x",details:"",status:"Result available",results:[{id:"r0",at:"2026-12-02T00:00:00Z",reported:"2026-12-02",source:"Lab",report:"ok",items:[],review:null,releaseHistory:[]}],events:[]})]);
 const b=await chromium.launch({args:["--no-sandbox"],...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})}),errs=[],p=await (await b.newContext({viewport:{width:1200,height:1000}})).newPage();p.setDefaultTimeout(8000);p.on("pageerror",e=>errs.push(e.message));p.on("response",r=>{if(r.status()>=400&&r.url().includes("/api/records"))errs.push(r.status()+" save")});
 await p.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:doc@example.invalid",refreshToken:"",exp:Date.now()+3600000})));await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function"&&!!window.EDGE_REAL);await p.waitForTimeout(400);
 const m=p.locator(".modal"),shot=n=>process.env.SHOTS&&m.screenshot({path:process.env.SHOTS+"/"+n+".png"}),order=()=>p.evaluate(()=>clone(db.orders.find(o=>o.id!=="old"))),btn=n=>m.getByRole("button",{name:n,exact:true});
 // Names typed short, several at once, unlisted, and with commas inside.
 assert.deepEqual(await p.evaluate(()=>["cmp, cbc","CMP and A1c","Vitamin D, 25-hydroxy","Zinc, serum","zinc; copper","Comprehensive metabolic panel"].map(orderTyped)),[["Comprehensive metabolic panel","CBC with differential"],["Comprehensive metabolic panel","Hemoglobin A1c"],["Vitamin D, 25-hydroxy"],["Zinc, serum"],["zinc","copper"],["Comprehensive metabolic panel"]]);
 await p.evaluate(()=>{chart("p1");orderForm("p1")});
 await btn("Save draft").click();assert.equal(await p.evaluate(()=>db.orders.length),1,"an order needs a test");
 await m.getByLabel("CBC with differential",{exact:true}).check();await m.locator("#orderOther").fill("a1c");await m.locator("#orderOther").press("Enter");await m.locator("#orderOther").fill("Zinc, serum");await btn("Add test").click();
 // Switching to imaging hides the lab choices without losing them.
 await m.locator("#orderKind").selectOption("Imaging");assert.equal(await m.getByLabel("CBC with differential",{exact:true}).count(),0);await m.locator("#orderKind").selectOption("Laboratory");assert.equal(await m.getByLabel("CBC with differential",{exact:true}).isChecked(),true);
 await m.locator("#orderOther").fill("cmp");await m.getByLabel("TSH",{exact:true}).check();await m.getByLabel("TSH",{exact:true}).uncheck();assert.equal(await m.locator("#orderOther").inputValue(),"cmp");
 await m.locator('[name="destination"]').fill("Example lab");await m.locator('[name="indication"]').fill("Annual labs");await shot("order-form");await btn("Save draft").click();
 let o=await order();assert.deepEqual(o.tests,["CBC with differential","Comprehensive metabolic panel","Hemoglobin A1c","Zinc, serum"]);assert.equal(o.test,o.tests.join("; "));
 // Editing the draft keeps them; signing once covers all.
 await btn("Edit draft").click();await m.getByLabel("Zinc, serum",{exact:true}).click();assert.equal(await m.getByLabel("Zinc, serum",{exact:true}).count(),0);await btn("Save draft").click();assert.equal((await order()).tests.length,3);
 await btn("Sign order").click();assert.equal(await m.locator(".order-test-list li").count(),3);await m.locator('[name="confirmed"]').check();await btn("Sign & lock").click();o=await order();assert.equal(o.status,"Signed • not sent");assert.ok(o.signedAt);
 assert.match(await p.evaluate(id=>{let h="",f=printContent;printContent=x=>h=x;printOrder(id);printContent=f;return h},o.id),/<li>CBC with differential<\/li><li>Comprehensive metabolic panel<\/li><li>Hemoglobin A1c<\/li>/);
 // CBC comes back first.
 const result=async(names,rows,more)=>{await btn(await btn("Record result").count()?"Record result":"Append corrected/new result").click();await m.locator('[name="source"]').fill("Example lab");for(const n of names)await m.getByLabel(n).check();if(more){assert.equal(await m.locator('[name="test6"]').isVisible(),false);await btn("Add more rows").click();assert.equal(await m.locator('[name="test6"]').isVisible(),true)}for(let i=0;i<rows.length;i++){const [t,v,u]=rows[i];await m.locator('[name="test'+i+'"]').fill(t);await m.locator('[name="value'+i+'"]').fill(v);if(u)await m.locator('[name="units'+i+'"]').fill(u)}await btn("Save result").click()};
 await btn("Record result").click();await m.locator('[name="source"]').fill("Lab");await m.locator('[name="test0"]').fill("WBC");await m.locator('[name="value0"]').fill("6");await btn("Save result").click();assert.equal((await order()).results.length,0,"must say which tests it covers");await p.evaluate(id=>orderDetail(id),o.id);
 await result(["CBC"],[["WBC","6.1","K/uL"]],true);assert.equal((await order()).status,"Result available");await shot("order-partial");
 const review=async n=>{await btn(n).click();await m.locator('[name="text"]').fill("Reviewed, no change");await m.locator('[name="confirmed"]').check();await btn("Record review").click()};
 // A second report before the first is reviewed: both still need review.
 await result(["Hemoglobin A1c"],[["Hemoglobin A1c","5.4","%"]]);assert.equal(await p.evaluate(()=>resultsToReview(db.orders.find(o=>o.id!=="old")).length),2);
 await review("Review result: CBC with differential");assert.equal((await order()).status,"Result available");await review("Review result: Hemoglobin A1c");
 o=await order();assert.equal(o.status,"In progress","CMP is still out");assert.match(await p.evaluate(()=>orderTable(db.orders)),/Still awaiting: Comprehensive metabolic panel/);
 assert.equal(await p.evaluate(()=>EdgePreventiveCore.rows({enabled:true,categories:{lab:true}},{...P("p1"),dx:[["E66.9","Obesity"]]},today(),{orders:db.orders,bmi:31}).find(r=>r.id==="a1c").completed),await p.evaluate(()=>today()));
 // Each report is released on its own, named for the tests it covers.
 await btn("Release reviewed result: CBC with differential").click();assert.match(await m.innerText(),/CBC with differential · Sample Patient/);await m.locator('[name="comment"]').fill("Normal");await m.locator('[name="confirmed"]').check();await btn("Release to patient portal").click();
 o=await order();assert.ok(o.results[0].release&&!o.results[1].release);
 const {patientPortalDb}=await import("../lib/patient-portal-policy.mjs").then(x=>({patientPortalDb:Object.values(x).find(f=>typeof f==="function"&&/orders/.test(f.toString()))}));assert.ok(patientPortalDb);
 // The corrected CBC replaces only the CBC report.
 await result(["CBC"],[["WBC","6.3","K/uL"]]);assert.deepEqual(await p.evaluate(()=>resultsCurrent(db.orders.find(o=>o.id!=="old")).map(r=>r.tests.join())),["Hemoglobin A1c","CBC with differential"]);await review("Review result: CBC with differential");
 // The rest can be cancelled without losing the results.
 await btn("Cancel remaining tests").click();await m.locator('[name="reason"]').fill("Specimen not collected");await m.locator('[name="confirmed"]').check();await btn("Cancel locally").click();o=await order();assert.equal(o.status,"Reviewed");assert.deepEqual(o.cancelledTests,["Comprehensive metabolic panel"]);assert.equal(o.results.length,3);await shot("order-done");
 // An order from before this change works as it did.
 await p.evaluate(()=>orderDetail("old"));await review("Review result");assert.equal(await p.evaluate(()=>db.orders.find(o=>o.id==="old").status),"Reviewed");assert.equal(await btn("Release reviewed result").count(),1);
 // Reviewed data in a note: each report listed on its own.
 await p.evaluate(()=>{close();newNote("p1",undefined,true)});assert.deepEqual(await p.evaluate(()=>reviewableResults("p1").map(x=>resultName(x.o,x.r)).sort()),["CBC with differential","Hemoglobin A1c","TSH"]);
 await p.evaluate(()=>EdgeSync.flush());const saved=JSON.parse((await store.query("records",[["coll","orders"]])).map(r=>r.data).find(d=>!/"id":"old"/.test(d)));assert.equal(saved.tests.length,3);assert.equal(saved.status,"Reviewed");
 assert.deepEqual(errs,[]);await b.close();console.log("Multi-test orders browser test passed");process.exit(0)})().catch(e=>{console.error(e);process.exit(1)});
