// Labels for compounded inventory: receiving, printing and the optional scan when dispensing (fictional data only) against the real server.
// Run: node tests/compounded-labels-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18898";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18898";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),{verifyIdToken}=await import("../lib/identity.mjs");
  await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""})).clinics[0],id=c.id,at=new Date().toISOString();
  const today=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  const clin=await verifyIdToken("mock:clinician@example.invalid");
  await store.commit([
    rec("clinics",{...c,name:"MedWoRx Test Clinic"}),
    rec("staff",{id:"fclin",clinic:id,name:"Dr Test Clinician",role:"Clinician",email:"clinician@example.invalid",access:{status:"Active",grants:[]}}),
    {coll:"users",id:clin.uid,fields:{email:clin.email,kind:"staff",role:"Clinician",clinic:id,recordId:"fclin",status:"Active"}},
    rec("patients",{id:"fp1",clinic:id,name:"Test Patient",dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],medications:[],vaccines:[]}),
    rec("notes",{id:"fn1",clinic:id,patient:"fp1",date:today,provider:"Dr Test Clinician",type:"Follow-up",status:"Draft",dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[]}),
    rec("stockItems",{id:"fcomp",clinic:id,name:"Fictional semaglutide / cyanocobalamin",strength:"2.5 mg/mL, 0.5 mL syringe",compounded:true,unit:"Syringe",reorder:0}),
    rec("stockItems",{id:"fcom2",clinic:id,name:"Fictional compounded injection",strength:"10 mg/mL",compounded:true,labeler:"Fictional Outsourcing Facility With A Long Name LLC",unit:"mL",reorder:0}),
    rec("stockItems",{id:"fcomm",clinic:id,name:"Fictional commercial pen",strength:"1 mg",unit:"Pen",reorder:0}),
    ...[["fl2","fcom2","COMP-2","2099-01-31",50],["flold","fcom2","COMP-OLD","2020-01-31",10],["flpen","fcomm","PEN-1","2099-01-31",5]].flatMap(([k,item,number,expiry,delta])=>[rec("stockLots",{id:k,clinic:id,item,number,expiry,quarantine:false}),rec("stockMoves",{id:"m"+k,clinic:id,lot:k,kind:"Received",delta,schedule:"Noncontrolled",supplier:"Fictional Supplier",reason:"Test",at})])
  ]);
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  const errors=[];
  const open=async email=>{
    const ctx=await browser.newContext({viewport:{width:1440,height:1000}}),page=await ctx.newPage();
    page.on("pageerror",e=>errors.push(e.message));
    page.on("response",async r=>{if(r.status()>=400&&r.url().includes("/api/"))errors.push(r.status()+" "+r.url()+" "+(await r.text()).slice(0,200))});
    await page.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
    await page.evaluate(cid=>{if(clinicId!==cid)clinicId=cid},id);return page;
  };
  const shot=async(p,n)=>{if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,n+".png")})};
  try{
    let page=await open("admin@example.invalid");const el=n=>page.locator('#modal-root [name="'+n+'"]'),submit=()=>page.locator("#modal-root button[type=submit]").click(),print=()=>page.getByRole("button",{name:"Print labels"}).last().click();
    await page.evaluate(()=>{window.printed=0;const o=document.body.append.bind(document.body);document.body.append=(...a)=>{o(...a);for(const f of a)if(f.tagName==="IFRAME")f.contentWindow.print=()=>{window.printed++}}});
    // Receiving a compounded lot offers one label for each syringe, with the pharmacy from the receipt.
    await page.evaluate(()=>{nav("inventory");stockReceiveForm("fcomp")});
    await el("number").fill("RX-12345");await el("expiry").fill("2098-06-30");await el("quantity").fill("12");await el("schedule").selectOption("Noncontrolled");await el("supplier").fill("Fictional Compounding Pharmacy");await el("invoice").fill("INV-1");await el("confirmed").check();await submit();
    await page.getByText("Print labels for this compounded stock?").waitFor();assert.equal(await el("copies").inputValue(),"12");
    await el("storage").selectOption({index:1});await page.waitForTimeout(300);await shot(page,"compounded-prompt");
    const text=(await page.locator("[data-vl-preview]").innerText()).replace(/\s+/g," ");for(const t of ["MedWoRx Test Clinic","Fictional semaglutide / cyanocobalamin 2.5 mg/mL","QTY 1 syringe","Lot RX-12345","Use by 06/30/2098","COMPOUNDED DRUG by Fictional Compounding Pharmacy","Refrigerate","Clinic stock"])assert.ok(text.includes(t),t+" in "+text);
    await print();await page.waitForFunction(()=>window.printed===1);
    assert.equal(await page.evaluate(()=>document.querySelector("iframe[data-vial-sheet]").contentDocument.querySelectorAll(".cell").length),12);
    // Never more labels than stock on hand.
    await el("copies").fill("13");await print();await page.getByText("Only 12 syringes of this lot are on hand.").waitFor();
    // The labels fit, long names included.
    const view=await browser.newPage({viewport:{width:816,height:1056}}),lot=await page.evaluate(()=>scoped("stockLots").find(l=>l.item==="fcomp").id);
    await page.evaluate(()=>{db.stockLots.push({...stockLot("fl2"),id:"flong",item:"fcomp",number:"20261201-SEMAB12-0045@17"})});
    for(const l of [lot,"fl2","flong"]){await view.setContent(await page.evaluate(l=>[...document.querySelectorAll("style")].filter(s=>s.textContent.includes(".vl{")).map(s=>s.outerHTML.replace("zoom:1.7","")).join("")+EdgeVial.label(stockLot(l),"IV",{each:l==="fl2"?5:1,storage:"Refrigerate 36\u201346\u00b0F"}),l));
      const wide=await view.evaluate(()=>[...document.querySelectorAll(".vl,.vl *")].filter(e=>!e.closest("svg")&&(e.scrollWidth>e.clientWidth+1&&e.clientWidth)).map(e=>e.className+"|"+e.textContent+"|"+e.scrollWidth+">"+e.clientWidth));if(wide.length)console.log(l,wide);
      assert.equal(await view.evaluate(()=>{const v=document.querySelector(".vl"),r=v.getBoundingClientRect();return v.scrollHeight<=v.clientHeight&&[...v.children].every(e=>e.getBoundingClientRect().bottom<=r.bottom+.5)&&[...v.querySelectorAll(".vl-drug,.vl-facts,.vl-facts>*,.vl-note")].every(e=>e.scrollWidth<=e.clientWidth+1)}),true,l+" fits");if(process.env.SHOTS)await (async()=>{await view.evaluate(()=>{document.querySelector(".vl").style.zoom=4});await view.locator(".vl").screenshot({path:path.join(process.env.SHOTS,"label-"+l+".png")})})()}
    await page.evaluate(()=>{db.stockLots=db.stockLots.filter(l=>l.id!=="flong")});
    // Printing again from the inventory table. Multi-dose containers: 50 mL as ten 5 mL vials. Commercial items have no such button.
    await page.evaluate(()=>close());const row=t=>page.locator("tr",{hasText:t}).first();assert.equal(await row("Fictional commercial pen").getByRole("button",{name:"Print labels"}).count(),0);await shot(page,"compounded-table");
    await row("Fictional compounded injection").getByRole("button",{name:"Print labels"}).click();await page.getByText("Compounded inventory labels").waitFor();await el("each").fill("5");assert.equal(await el("copies").inputValue(),"10");assert.match(await page.locator("[data-vl-preview]").innerText(),/QTY 5 mL/);
    // Expired and quarantined lots are refused.
    await el("lot").selectOption("flold");await el("copies").fill("1");await print();await page.getByText("passed its use-by date",{exact:false}).waitFor();
    await page.evaluate(()=>{stockLot("fl2").quarantine=true});await el("lot").selectOption("fl2");await print();await page.getByText("This lot is quarantined.",{exact:false}).waitFor();await page.evaluate(()=>{stockLot("fl2").quarantine=false});assert.equal(await page.evaluate(()=>window.printed),1);
    await page.evaluate(()=>{close();return EdgeSync.flushConfirmed()});assert.ok((await store.query("records",[["coll","audit"]])).some(r=>/Compounded inventory labels printed: 12/.test(r.data)));
    const codes=await page.evaluate(l=>({good:EdgeVial.code(stockLot(l)),other:EdgeVial.code(stockLot("fl2"))}),lot);await page.context().close();
    // Dispensing: the scan picks the lot, and the wrong item stops the form.
    page=await open("clinician@example.invalid");await page.evaluate(()=>openClinicalEncounter(scoped("notes").find(n=>n.id==="fn1")));const box=page.locator("[data-vial-scan]"),scan=async v=>{await page.locator("[data-vial-input]").click();await page.keyboard.type(v);await page.keyboard.press("Enter")};
    await page.evaluate(()=>dispenseSelect("","fcomp"));await scan(codes.good);await box.getByText("Selected: Fictional semaglutide",{exact:false}).waitFor();await submit();await box.getByText("Label scanned",{exact:false}).waitFor();
    await scan(codes.other);await box.getByText("Wrong item.",{exact:false}).waitFor();
    for(const [k,v] of Object.entries({quantity:"1",dose:"0.5 mL",route:"Subcutaneous",frequency:"Inject once a week",indication:"Test"}))await el(k).fill(v);await el("dispensedById").selectOption("fclin");for(const b of await page.locator("#modal-root input[type=checkbox]").all())await b.check();
    await submit();await page.getByText("doesn\u2019t match",{exact:false}).waitFor();assert.equal(await page.evaluate(()=>scoped("dispenses").length),0);
    await scan(codes.good);await box.getByText("Right syringe",{exact:false}).waitFor();await submit();await page.waitForFunction(()=>scoped("dispenses").length===1);await page.evaluate(()=>EdgeSync.flushConfirmed());
    assert.equal(JSON.parse((await store.query("records",[["clinic",id],["coll","dispenses"]]))[0].data).vialScan.code,codes.good);
    assert.deepEqual(errors,[]);console.log("Compounded label browser test passed");
  }finally{await browser.close()}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
