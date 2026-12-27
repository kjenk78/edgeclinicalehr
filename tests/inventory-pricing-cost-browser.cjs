// Stock add/remove, medication prices, unmatched charge notice and receipt costs (fictional data only) against the real server.
// Run: node tests/inventory-pricing-cost-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18891";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18891";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");
  await import("../server.mjs");
  const me={kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""};
  const c=(await loadDb(me)).clinics[0],id=c.id,at=new Date().toISOString();
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  await store.commit([
    rec("clinics",{...c,name:"MedWoRx Test Clinic"}),
    rec("patients",{id:"fp1",clinic:id,name:"Test Patient",dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],medications:[],vaccines:[]}),
    rec("stockItems",{id:"fsem",clinic:id,name:"Semaglutide injection",strength:"Test",unit:"Packet",reorder:0}),
    rec("stockLots",{id:"flot",clinic:id,item:"fsem",number:"TEST-S",expiry:"2099-01-31"}),
    rec("stockMoves",{id:"frec",clinic:id,lot:"flot",kind:"Received",delta:40,reason:"Test invoice",at})
  ]);
  const read=async(coll,rid)=>JSON.parse((await store.get("records",coll+"__"+rid)).data);
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[];page.on("response",async r=>{if(r.status()>=400&&r.url().includes("/api/"))errors.push(r.status()+" "+(await r.text()).slice(0,200))});page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
    // Name on patient messages: preview, save, and full name when cleared.
    await page.evaluate(cid=>{clinicId=cid;nav("settings")},id);
    // Settings panels are collapsed by default in the redesigned workspace.
    const smsPanel=page.locator('[data-action="fold:sms"]');
    if(await smsPanel.getAttribute("aria-expanded")!=="true")await smsPanel.click();
    await page.getByRole("button",{name:"Change name"}).click();await page.locator("#msgName").fill("Test Site Nashville");
    assert.match(await page.locator("#msgNamePreview").innerText(),/^Test Site Nashville: reminder/);if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,"msgname.png")});
    await page.locator("#modal-root button[type=submit]").click();await page.evaluate(()=>EdgeSync.flush());assert.equal((await read("clinics",id)).messageName,"Test Site Nashville");
    await page.evaluate(()=>msgNameForm());await page.locator("#msgName").fill("");await page.locator("#modal-root button[type=submit]").click();await page.evaluate(()=>EdgeSync.flush());assert.equal((await read("clinics",id)).messageName,undefined);
    // Work inbox: every kind of work belongs to one tab, and all tabs are visible at any width.
    await page.evaluate(cid=>{clinicId=cid;inboxTab="all";nav("inbox")},id);
    const kinds=await page.evaluate(()=>[inboxTabs.flatMap(t=>t[2]).sort(),inboxSections.map(x=>x[0]).filter(k=>k!=="all").sort()]);
    assert.deepEqual(kinds[0],kinds[1]);
    const tabs=page.locator(".inbox-tabs");
    for(const width of [1440,1180,900,390]){await page.setViewportSize({width,height:1000});assert.ok(await tabs.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&[...e.children].every(b=>b.getBoundingClientRect().right<=innerWidth)),"inbox tabs fit at "+width);if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,"inbox-"+width+".png")})}
    await page.setViewportSize({width:1440,height:1000});
    for(const label of ["Results","Patient forms","Notes & orders","Messages","Tasks","All open"]){const b=tabs.getByRole("button",{name:label});await b.click();assert.ok(/active/.test(await b.getAttribute("class")),label)}
    await page.evaluate(cid=>{if(clinicId!==cid){clinicId=cid}nav("inventory")},id);
    const shot=async n=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,n+".png")})};
    await shot("inventory");
    assert.equal(await page.getByRole("button",{name:/DEA audit pilot/}).count(),0,"practice ledger is not offered on real inventory");
    // Pricing and expenses sit in the header actions right after the reports button, with nothing above the page title.
    const actions=await page.locator(".heading-actions").first().locator("button").allInnerTexts();
    assert.deepEqual(actions.slice(-3).map(t=>t.trim()),["Inventory & dispensing reports","Manage medication prices","Inventory expenses"]);
    assert.equal(await page.getByText("Clinic-specific self-pay rates").count(),0);
    const tiles=(await page.locator(".panel-head h2").allInnerTexts()).map(t=>t.trim());
    assert.deepEqual(tiles,["Stock catalog","Recent dispensing","Inventory counts","Inventory documents","Recent stock movements"]);
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,"tiles.png"),fullPage:true});
    // Add and remove start empty; a correction keeps the prefilled count.
    const adjust=async(mode,qty)=>{
      await page.evaluate(()=>{close();stockAdjustForm("flot")});
      const box=page.locator("#modal-root [name=quantity]");const bal=await page.evaluate(()=>lotBalance(stockLot("flot")));
      assert.equal(await box.inputValue(),String(bal));
      await page.locator("#modal-root [name=adjustMode]").selectOption(mode);
      assert.equal(await box.inputValue(),mode==="Correct physical count"?String(bal):"");
      if(qty)await box.fill(qty);
      await page.locator("#modal-root [name=reason]").fill("Test reason");await page.locator("#modal-root [name=confirmed]").check();
      await shot("adjust-"+mode.split(" ")[0]);
      await page.locator("#modal-root button[type=submit]").click();
      return page.evaluate(async()=>{await EdgeSync.flush();return lotBalance(stockLot("flot"))});
    };
    assert.equal(await adjust("Add stock",""),40,"empty quantity is not saved");
    assert.equal(await adjust("Add stock","5"),45);
    assert.equal(await adjust("Remove stock","10"),35);
    assert.equal(await adjust("Correct physical count","34"),34);
    await page.evaluate(async()=>{close();await EdgeSync.flush()});
    const total=async()=>(await store.query("records",[["clinic",id],["coll","stockMoves"]])).map(r=>JSON.parse(r.data)).filter(m=>m.lot==="flot").reduce((a,m)=>a+m.delta,0);
    assert.equal(await total(),34,"server balance matches");
    // Delete from the catalog: blocked with stock on hand, erased when never received, kept for records after use, and restorable.
    await page.evaluate(cid=>{const at=new Date().toISOString();db.stockItems.push({id:"fdup",clinic:cid,name:"Duplicate entry",strength:"5 mg",unit:"Tablet",reorder:0},{id:"fold",clinic:cid,name:"No longer stocked",strength:"10 mg",unit:"Tablet",reorder:0});db.stockLots.push({id:"foldl",clinic:cid,item:"fold",number:"OLD-1",expiry:"2099-01-31"});db.stockMoves.push({id:"fold1",clinic:cid,lot:"foldl",kind:"Received",delta:5,reason:"Test",at});EdgeSync.schedule()},id);await page.evaluate(()=>EdgeSync.flushConfirmed());
    await page.evaluate(cid=>{db.stockMoves.push({id:"fold2",clinic:cid,lot:"foldl",kind:"Count adjustment",delta:-5,before:5,after:0,reason:"Test used",at:new Date().toISOString()});EdgeSync.schedule()},id);await page.evaluate(()=>EdgeSync.flushConfirmed());
    const row=t=>page.locator("tr",{has:page.locator(".stock-name",{hasText:t})}),remove=async t=>{await row(t).getByRole("button",{name:"Delete"}).click();await page.locator("#modal-root [name=reason]").fill("Entered by mistake");await page.locator("#modal-root [name=confirmed]").check();await shot("stock-delete");await page.locator("#modal-root button[type=submit]").click();await row(t).waitFor({state:"detached"})};
    await page.evaluate(()=>{stockShowEmpty=true;render()});assert.equal(await row("Semaglutide injection").getByRole("button",{name:"Delete"}).count(),0);
    await row("Semaglutide injection").locator(".stock-name button").click();await page.getByRole("button",{name:"Delete item"}).click();await page.getByText("still has stock on hand",{exact:false}).waitFor();assert.equal(await page.locator("#modal-root button[type=submit]").count(),0);await shot("stock-delete-blocked");await page.evaluate(()=>close());
    await shot("stock-delete-list");await remove("Duplicate entry");assert.equal(await store.get("records","stockItems__fdup"),null);
    await remove("No longer stocked");assert.equal((await read("stockItems","fold")).removed.reason,"Entered by mistake");
    assert.equal(await page.evaluate(()=>{stockReceiveForm();const t=document.querySelector("#modal-root").innerText;close();return /No longer stocked|Duplicate entry/.test(t)}),false);
    await page.getByRole("button",{name:"View or restore"}).click();await shot("stock-deleted");await page.locator("#modal-root").getByRole("button",{name:"Restore"}).click();await row("No longer stocked").waitFor();assert.equal((await read("stockItems","fold")).removed,undefined);
    await page.evaluate(async()=>{stockShowEmpty=false;render();await EdgeSync.flushConfirmed()});assert.equal(await store.get("records","stockItems__fdup"),null);
    // Save prices unchanged, then bill a name variation and an unmatched dose.
    await page.getByRole("button",{name:"Manage medication prices"}).click();await shot("prices");
    await page.locator("dialog [data-save]").click();await page.evaluate(()=>EdgeSync.flush());
    assert.ok((await read("clinics",id)).medicationRates.length>10,"prices saved on server");
    const bill=(rid,dose)=>page.evaluate(([rid,dose,cid])=>{postMedworxDispenseCharge({id:rid,clinic:cid,patient:"fp1",name:"Semaglutide injection",dose,unit:"Packet",quantity:1,date:today()});return db.patientCharges.find(c=>c.dispenseId===rid)?.amount},[rid,dose,id]);
    assert.equal(await bill("t1","0.25 mg"),9900);
    assert.equal(await page.locator("#no-charge-notice").count(),0);
    assert.equal(await bill("t2","9 mg"),undefined);
    assert.ok((await page.locator("#no-charge-notice").innerText()).includes("No charge was added for Semaglutide injection"));
    await shot("notice");await page.locator("#no-charge-notice button").click();assert.equal(await page.locator("#no-charge-notice").count(),0);
    // Receive stock with an optional cost.
    await page.evaluate(()=>stockReceiveForm("fsem"));
    for(const [k,v] of Object.entries({number:"TEST-N",expiry:"2099-02-28",quantity:"10",supplier:"Test supplier",invoice:"INV-1",purchaseCost:"125.50",shippingCost:"10"}))await page.locator("#modal-root [name="+k+"]").fill(v);
    await page.locator("#modal-root [name=schedule]").selectOption("Noncontrolled");
    await page.locator("#modal-root [name=confirmed]").check();await shot("receive");
    await page.locator("#modal-root button[type=submit]").click();
    await page.getByText("Inventory cost saved.").waitFor();
    await page.evaluate(()=>close());await page.getByRole("button",{name:"Inventory expenses"}).click();
    await page.getByText("Recorded purchases: $135.50 · Uncosted receipts: 2").waitFor();await shot("expenses");
    const dump=JSON.stringify((await store.query("records",[["clinic",id]])).map(r=>r.data));
    assert.ok(!/purchaseCents|shippingCents|12550/.test(dump),"costs stay out of ordinary stock records");
    assert.deepEqual(errors,[]);
    console.log("Inventory adjustment, pricing and cost browser test passed");
  }finally{await browser.close()}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
