// Entering a package NDC fills in the medication when adding or receiving stock (fictional data, FDA answers stubbed).
// Run: node tests/shipment-ndc-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18897";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18897";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""})).clinics[0],id=c.id;
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:id,patient:"",data:JSON.stringify(item)}});
  await store.commit([rec("clinics",c),rec("stockItems",{id:"fother",clinic:id,name:"Other product",strength:"1 mg tablet",ndc:"11111-222-33",unit:"Tablet",reorder:0}),rec("stockItems",{id:"fown",clinic:id,name:"Stocked product",strength:"5 mg tablet",ndc:"12345-678-90",unit:"Tablet",reorder:0})]);
  const A={ndc:"54321-876-01",name:"Fictional phentermine",brand:"",strength:"37.5 mg tablet",form:"TABLET",labeler:"Fictional Labs",packaging:"100 TABLET in 1 BOTTLE",schedule:"CIV",source:"FDA NDC Directory"},B={...A,ndc:"54321-877-01",name:"Fictional second",strength:"10 mg capsule"};
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:1000}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
    const shot=n=>process.env.SHOTS?page.screenshot({path:path.join(process.env.SHOTS,n+".png")}):null;
    await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
    const asked=[];
    await page.route("**/api/inventory-audit/ndc?*",async r=>{const n=new URL(r.request().url()).searchParams.get("ndc");asked.push(n);const m={"54321087601":A,"54321-876-01":A,"54321-877-01":B}[n];if(m===A&&n===A.ndc)await new Promise(z=>setTimeout(z,700));
      return n==="99999-999-99"?r.fulfill({status:503,json:{error:"FDA lookup unavailable. Enter the label details manually."}}):r.fulfill({json:{matches:m?[m]:[],message:m?"":"No exact package match. Verify label and enter manually."}})});
    const searched=[];await page.route("**/api/inventory-audit/products?*",async r=>{const q=new URL(r.request().url()).searchParams.get("q");searched.push(q);if(q==="Fict")await new Promise(z=>setTimeout(z,900));
      const m=/^zzz/i.test(q)?[]:/^phen/i.test(q)?[]:q==="Fict"?[{...A,name:"Stale answer"}]:[A,B,{...A,ndc:"12345-678-90",name:"Fictional stocked"}];return r.fulfill({json:{matches:m,total:m.length&&q==="Fictional"?57:m.length}})});
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
    await page.evaluate(cid=>{clinicId=cid;nav("inventory")},id);
    const el=n=>page.locator('#modal-root [name="'+n+'"]'),status=page.locator("#modal-root [data-ndc-status]"),says=t=>page.waitForFunction(t=>document.querySelector("#modal-root [data-ndc-status]")?.textContent.includes(t),t);
    // Add stock item: 11 digits without hyphens fill everything and are saved in FDA's printed form.
    await page.getByRole("button",{name:"Add stock item"}).click();await el("ndc").fill("54321087601");await says("Fictional phentermine");
    assert.equal(await el("name").inputValue(),A.name);assert.equal(await el("strength").inputValue(),A.strength);assert.equal(await el("labeler").inputValue(),A.labeler);assert.equal(await el("ndc").inputValue(),A.ndc);
    assert.equal(await el("unit").inputValue(),"","the counted unit is still chosen by a person");assert.equal(await el("verified").isChecked(),false);await shot("add");
    // A different NDC never keeps the earlier medication, even while it is looking or finds nothing.
    await el("verified").check();await el("ndc").fill("54321-000-00");assert.equal(await el("name").inputValue(),"");assert.equal(await el("verified").isChecked(),false);await says("No exact package match");
    // A slow earlier answer cannot overwrite a newer one.
    await el("ndc").fill(A.ndc);await page.waitForTimeout(750);await el("ndc").fill(B.ndc);await says("Fictional second");await page.waitForTimeout(800);assert.equal(await el("name").inputValue(),B.name);
    // Typed text is kept, and compounded products are not looked up.
    await el("ndc").fill("");await el("name").fill("Typed name");await el("ndc").fill(B.ndc);await says("What you typed was kept");assert.equal(await el("name").inputValue(),"Typed name");
    const before=asked.length;await el("productType").selectOption("Compounded");await el("ndc").fill(A.ndc);await page.waitForTimeout(800);assert.equal(asked.length,before);
    await el("productType").selectOption("Commercial / other non-compounded");await el("ndc").fill("99999-999-99");await says("unavailable");
    // An item already in stock is offered instead of a duplicate, without asking FDA.
    const n2=asked.length;await el("ndc").fill("12345067890");await says("already in your stock list");assert.equal(asked.length,n2);
    await page.getByRole("button",{name:"Receive this item"}).click();assert.equal(await el("item").inputValue(),"fown");
    // Typing the medication name lists matching packages; choosing one fills in the rest, NDC included.
    await page.evaluate(()=>{close();stockItemForm()});const picks=page.locator("#modal-root [data-ndcpick]");searched.length=0;await el("name").fill("Fi");await page.waitForTimeout(600);assert.equal(searched.length,0,"too short to search");
    await el("name").fill("Fict");await page.waitForTimeout(500);await el("name").fill("Fictional");await picks.first().waitFor();await page.waitForTimeout(700);assert.equal(await picks.count(),3,"the slower earlier answer is dropped");await page.getByText("Showing 3 of 57",{exact:false}).waitFor();await shot("add-search");
    const n3=asked.length;await el("verified").check();await picks.nth(1).click();assert.equal(await picks.count(),0);for(const [k,v] of Object.entries({name:B.name,ndc:B.ndc,strength:B.strength,labeler:B.labeler,packaging:B.packaging,lotSchedule:"IV",unit:""}))assert.equal(await el(k).inputValue(),v,k);assert.equal(await el("verified").isChecked(),false);await page.waitForTimeout(800);assert.equal(asked.length,n3,"not looked up twice");await shot("add-picked");
    // Picking another package replaces everything; one already in stock is offered instead of a duplicate; no match and compounded products stay manual.
    await el("name").fill("Fictional p");await picks.first().click();assert.equal(await el("strength").inputValue(),A.strength);await el("name").fill("Fictional s");await picks.nth(2).click();await says("already in your stock list");
    await el("name").fill("Zzzz");await page.getByText("No match in the FDA list",{exact:false}).waitFor();const n4=searched.length;await el("productType").selectOption("Compounded");await el("name").fill("Fictional compound");await page.waitForTimeout(600);assert.equal(searched.length,n4);assert.equal(await picks.count(),0);await page.evaluate(()=>close());
    // Receive stock starts with nothing chosen; the NDC picks the item, and changing it clears the pick.
    await page.evaluate(()=>{close();stockReceiveForm()});assert.equal(await el("item").inputValue(),"");
    await el("ndcFind").fill("1234567890");await says("Stocked product");assert.equal(await el("item").inputValue(),"fown");await shot("receive");
    for(const [k,v] of Object.entries({number:"T-1",expiry:"2099-01-31",quantity:"30",supplier:"Test supplier",invoice:"Test PO"}))await el(k).fill(v);await el("schedule").selectOption("Noncontrolled");await el("confirmed").check();
    // Choosing an item that contradicts the NDC is refused.
    await el("item").selectOption("fother");assert.equal(await el("confirmed").isChecked(),false,"a different item must be confirmed again");await el("schedule").selectOption("Noncontrolled");await el("confirmed").check();await page.locator("#modal-root button[type=submit]").click();assert.equal(await page.evaluate(()=>db_ref().stockLots.filter(l=>l.number==="T-1").length),0);
    await el("item").selectOption("fown");await el("schedule").selectOption("Noncontrolled");await el("confirmed").check();await page.locator("#modal-root button[type=submit]").click();await page.evaluate(()=>EdgeSync.flush());
    assert.equal((await store.query("records",[["coll","stockLots"],["clinic",id]])).map(r=>JSON.parse(r.data)).find(l=>l.number==="T-1").item,"fown");
    // Not in the catalog: add it with the details filled in, then receive it.
    await page.evaluate(()=>{close();stockReceiveForm()});await el("ndcFind").fill(B.ndc);await says("Not in your stock list yet");assert.equal(await el("item").inputValue(),"");await shot("receive-new");
    await page.getByRole("button",{name:"Add it and receive"}).click();assert.equal(await el("name").inputValue(),B.name);assert.equal(await el("ndc").inputValue(),B.ndc);
    await el("unit").selectOption("Capsule");await el("verified").check();await page.locator("#modal-root button[type=submit]").click();
    await page.waitForFunction(()=>document.querySelector('#modal-root [name="ndcFind"]'));assert.match(await el("item").locator("option:checked").innerText(),/Fictional second · 10 mg capsule/);
    await page.evaluate(()=>EdgeSync.flush());assert.equal((await store.query("records",[["coll","stockItems"],["clinic",id]])).map(r=>JSON.parse(r.data)).find(i=>i.ndc===B.ndc).name,B.name);
    // The FDA schedule carries into the receipt, and is saved with supplier and invoice.
    assert.equal(await el("schedule").inputValue(),"IV");assert.match(await page.locator("#modal-root [data-schedule-hint]").innerText(),/FDA listing/);await shot("receive-schedule");
    for(const [k,v] of Object.entries({number:"T-2",expiry:"2099-01-31",quantity:"100",supplier:"Test wholesaler",invoice:"INV-77"}))await el(k).fill(v);await el("confirmed").check();
    const moves=async()=>(await store.query("records",[["coll","stockMoves"],["clinic",id]])).map(r=>JSON.parse(r.data));
    await page.locator("#modal-root button[type=submit]").click();await page.evaluate(()=>EdgeSync.flush());
    let m=(await moves()).find(x=>x.invoice==="INV-77");assert.equal(m.schedule,"IV");assert.equal(m.supplier,"Test wholesaler");assert.match(m.reason,/Supplier Test wholesaler .* Invoice INV-77/);
    // The next shipment remembers it; a known controlled medication can't be received as not controlled.
    const own=await page.evaluate(n=>db_ref().stockItems.find(i=>i.ndc===n).id,B.ndc);
    await page.evaluate(i=>{close();stockReceiveForm(i)},own);assert.equal(await el("schedule").inputValue(),"IV");
    await page.evaluate(()=>{close();stockItemForm()});await el("name").fill("Phentermine");await el("name").blur();assert.equal(await el("lotSchedule").inputValue(),"IV");
    for(const [k,v] of Object.entries({strength:"37.5 mg tablet",lotNumber:"T-3",lotExpiry:"2099-01-31",lotQty:"5"}))await el(k).fill(v);
    await el("unit").selectOption("Tablet");await el("lotSchedule").selectOption("Noncontrolled");await el("verified").check();
    const count=(await moves()).length;await page.locator("#modal-root button[type=submit]").click();await page.getByText("is a controlled substance").waitFor();
    await el("lotSchedule").selectOption("IV");await page.locator("#modal-root button[type=submit]").click();await page.evaluate(()=>EdgeSync.flush());
    assert.equal((await moves()).length,count+1);assert.equal((await moves()).find(x=>x.delta===5).schedule,"IV");
    // Counts record when they were taken, and the report shows all of it.
    await page.evaluate(()=>{close();countStartForm()});await page.locator("#modal-root button[type=submit]").click();assert.equal(await page.evaluate(()=>(db_ref().stockCounts||[]).length),0);
    await el("timing").selectOption("Close of business");await page.locator("#modal-root button[type=submit]").click();await page.evaluate(()=>EdgeSync.flush());
    assert.match(await page.locator("#modal-root h2").first().innerText(),/Close of business/);await shot("count");
    await page.evaluate(()=>close());await page.getByRole("button",{name:"Inventory & dispensing reports"}).click();await page.locator("#inv-audit-view").selectOption("movements");
    await page.locator("#inv-audit-data").getByText("Test wholesaler",{exact:true}).waitFor();await shot("report");await page.locator("#inv-audit-view").selectOption("counts");await page.locator("#inv-audit-data").getByText("Close of business").first().waitFor();
    assert.deepEqual(errors,[]);console.log("Shipment NDC autofill, stock match, stale answers, mismatch check, schedule, supplier, invoice and count timing passed.");
  }finally{await browser.close()}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
