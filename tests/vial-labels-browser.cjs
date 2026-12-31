// Stock vial labels, barcodes and the optional scan when dispensing (fictional data only) against the real server.
// Run: node tests/vial-labels-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18893";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18893";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),{verifyIdToken}=await import("../lib/identity.mjs");
  await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""})).clinics[0],id=c.id,at=new Date().toISOString();
  const today=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  const clin=await verifyIdToken("mock:clinician@example.invalid");
  const lot=(k,number,size)=>[rec("stockLots",{id:"fv"+k,clinic:id,item:"fph",number,expiry:"2099-01-31",quarantine:false,prep:{source:"fbot",size}}),rec("stockMoves",{id:"fvm"+k,clinic:id,lot:"fv"+k,kind:"Vial preparation",delta:size*4,reason:"Test",at,prep:"t"+k})];
  await store.commit([
    rec("clinics",{...c,name:"MedWoRx Test Clinic Weight Loss",address:"1234 Example Road, Sampletown, TN 37000",phone:"555-010-0000"}),
    rec("staff",{id:"fclin",clinic:id,name:"Dr Test Clinician",role:"Clinician",email:"clinician@example.invalid",access:{status:"Active",grants:[]}}),
    {coll:"users",id:clin.uid,fields:{email:clin.email,kind:"staff",role:"Clinician",clinic:id,recordId:"fclin",status:"Active"}},
    rec("patients",{id:"fp1",clinic:id,name:"Test Patient",dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],medications:[],vaccines:[]}),
    rec("notes",{id:"fn1",clinic:id,patient:"fp1",date:today,provider:"Dr Test Clinician",type:"Follow-up",status:"Draft",dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[]}),
    rec("stockItems",{id:"fph",clinic:id,name:"Phentermine hydrochloride",strength:"37.5 mg tablet",ndc:"54321-876-01",labeler:"Fictional Labs Inc.",unit:"Tablet",bulk:true,reorder:0}),
    rec("stockLots",{id:"fbot",clinic:id,item:"fph",number:"TEST-BULK",expiry:"2099-01-31",quarantine:false}),
    rec("stockMoves",{id:"frec",clinic:id,lot:"fbot",kind:"Received",delta:3000,schedule:"IV",reason:"Test invoice",at}),
    ...lot("30","TEST-BULK",30),
    rec("stockItems",{id:"fother",clinic:id,name:"Fictional other medication",strength:"10 mg tablet",unit:"Tablet",bulk:true,reorder:0}),
    rec("stockLots",{id:"foth",clinic:id,item:"fother",number:"OTHER-1",expiry:"2099-01-31",quarantine:false,prep:{source:"fbot2",size:30}}),
    rec("stockLots",{id:"fbot2",clinic:id,item:"fother",number:"OTHER-1",expiry:"2099-01-31",quarantine:false}),
    rec("stockMoves",{id:"fom",clinic:id,lot:"foth",kind:"Vial preparation",delta:60,reason:"Test",at,prep:"o"})
  ]);
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  const errors=[];
  const open=async email=>{
    const ctx=await browser.newContext({viewport:{width:1440,height:1000}}),page=await ctx.newPage();
    page.on("pageerror",e=>errors.push(e.message));
    page.on("response",async r=>{if(r.status()>=400&&r.url().includes("/api/"))errors.push(r.status()+" "+r.url()+" "+(await r.text().catch(()=>"response unavailable")).slice(0,200))});
    await page.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
    await page.evaluate(cid=>{if(clinicId!==cid)clinicId=cid},id);return page;
  };
  const shot=async(p,n)=>{if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,n+".png")})};
  try{
    let page=await open("admin@example.invalid");const el=n=>page.locator('#modal-root [name="'+n+'"]'),submit=()=>page.locator("#modal-root button[type=submit]").click();
    // Filling vials offers their labels, one for each vial.
    await page.evaluate(()=>{nav("inventory");vialPrepForm("fph")});await el("size").fill("45");await el("vials").fill("6");await el("staff").selectOption({index:1});await el("confirmed").check();await submit();
    await page.getByText("Print labels for these vials?").waitFor();assert.equal(await el("copies").inputValue(),"6");assert.equal(await el("schedule").inputValue(),"IV","from the bottle's receipt");await page.waitForTimeout(300);await shot(page,"vial-label-prompt");
    const text=(await page.locator("[data-vl-preview]").innerText()).replace(/\s+/g," ");for(const t of ["MedWoRx Test Clinic","C-IV","Phentermine hydrochloride 37.5 mg tablet","QTY 45","Lot TEST-BULK","Exp 01/31/2099","Mfr Fictional Labs Inc.","NDC 54321-876-01"])assert.ok(text.includes(t),t+" in "+text);
    // A sheet already started: six labels from position 38 use the last three places, then a second sheet.
    await page.evaluate(()=>{window.printed=0;const o=document.body.append.bind(document.body);document.body.append=(...a)=>{o(...a);for(const f of a)if(f.tagName==="IFRAME")f.contentWindow.print=()=>{window.printed++}}});
    await el("start").fill("38");await page.getByRole("button",{name:"Print labels"}).click();await page.waitForTimeout(400);
    const sheet=()=>page.evaluate(()=>{const d=document.querySelector("iframe[data-vial-sheet]").contentDocument;return {html:d.documentElement.outerHTML,pages:[...d.querySelectorAll("section")].map(s=>[...s.querySelectorAll(".cell")].map(c=>[c.style.left,c.style.top]))}});
    let s=await sheet();assert.deepEqual(s.pages.map(p=>p.length),[3,3]);assert.deepEqual(s.pages[0],[["2.25in","9.5in"],["4.25in","9.5in"],["6.25in","9.5in"]]);assert.deepEqual(s.pages[1][0],["0.25in","0.5in"]);
    // Nothing on a label is cut off, even with long names, and a full sheet is exactly one page.
    await page.evaluate(()=>{stockItem("fother").name="Fictional extended release amphetamine and dextroamphetamine mixed salts";stockItem("fother").strength="Fictional 12.5 mg; Other fictional 12.5 mg capsule, extended release"});
    const view=await browser.newPage({viewport:{width:816,height:1056}});for(const l of ["fv30","foth"]){const html=await page.evaluate(l=>EdgeVial.label(stockLot(l),"IV"),l),css=/<style>[\s\S]*<\/style>/.exec(s.html)[0];await view.setContent(css+html);
      assert.equal(await view.evaluate(()=>{const v=document.querySelector(".vl"),r=v.getBoundingClientRect();return v.scrollHeight<=v.clientHeight&&[...v.children].every(e=>{const b=e.getBoundingClientRect();return b.top>=r.top&&b.bottom<=r.bottom+.5})&&[...v.querySelectorAll(".vl-drug,.vl-facts,.vl-note")].every(e=>e.scrollWidth<=e.clientWidth+1)}),true,l+" fits");if(process.env.SHOTS)await view.locator(".vl").screenshot({path:path.join(process.env.SHOTS,"vl-"+l+".png")})}
    await el("start").fill("1");await el("copies").fill("40");await page.getByRole("button",{name:"Print labels"}).click();await page.waitForTimeout(400);s=await sheet();assert.deepEqual(s.pages.map(p=>p.length),[40]);await view.setContent(s.html);if(process.env.SHOTS){await view.screenshot({path:path.join(process.env.SHOTS,"vial-label-sheet.png")});}
    const pdf=await view.pdf({preferCSSPageSize:true});assert.equal((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)||[]).length,1,"one page");if(process.env.SHOTS)require("node:fs").writeFileSync(path.join(process.env.SHOTS,"vial-label-sheet.pdf"),pdf);
    // Wrong entries are refused, and a controlled medication can't be labeled as not controlled.
    const n=await page.evaluate(()=>window.printed);await el("copies").fill("0");await page.getByRole("button",{name:"Print labels"}).click();await page.getByText("Enter 1 to 400 labels.").waitFor();await el("copies").fill("1");await el("schedule").selectOption("Noncontrolled");await page.getByRole("button",{name:"Print labels"}).click();await page.getByText("is a controlled substance",{exact:false}).waitFor();assert.equal(await page.evaluate(()=>window.printed),n);
    // The barcode is a valid Code 128 number: every symbol is 11 wide, plus the stop bar.
    assert.equal(await page.evaluate(()=>{const c=EdgeVial.code(stockLot("fv30")),d=new DOMParser().parseFromString(EdgeVial.barcode(c),"image/svg+xml"),r=[...d.querySelectorAll("g rect")],last=r.at(-1);return /^\d{10}$/.test(c)&&+last.getAttribute("x")+ +last.getAttribute("width")-10===11*7+13}),true);
    await page.evaluate(()=>{close();return EdgeSync.flushConfirmed()});assert.ok((await store.query("records",[["coll","audit"]])).some(r=>/Stock vial labels printed: 40/.test(r.data)));
    await page.evaluate(()=>stockDetail("fph"));await page.locator("#modal-root").getByRole("button",{name:"Vial labels"}).first().waitFor();
    const codes=await page.evaluate(()=>Object.fromEntries(scoped("stockLots").filter(l=>l.prep).map(l=>[l.item+l.prep.size,EdgeVial.code(l)])));assert.equal(new Set(Object.values(codes)).size,3);await page.context().close();
    // Dispensing: the scan picks the vial, and a 30-count vial scanned for a 45-count supply stops the form.
    page=await open("clinician@example.invalid");await page.evaluate(()=>openClinicalEncounter(scoped("notes").find(n=>n.id==="fn1")));const box=page.locator("[data-vial-scan]"),scan=async v=>{await page.locator("[data-vial-input]").click();await page.keyboard.type(v);await page.keyboard.press("Enter")};
    // Scanning straight after the form opens, without clicking anything, reaches the scan box and never closes the form.
    await page.evaluate(()=>dispenseSelect("","fph"));await page.waitForTimeout(250);await page.keyboard.type(codes.fph30);await page.keyboard.press("Enter");await box.getByText("Selected: Phentermine",{exact:false}).waitFor();
    await page.evaluate(()=>dispenseSelect("","fph"));await page.waitForTimeout(250);await scan("0000000000");await page.getByText("isn\u2019t one of this clinic",{exact:false}).waitFor();await scan(codes.fother30);await page.getByText("isn\u2019t one of the choices",{exact:false}).waitFor();
    await scan(codes.fph45);await box.getByText("Selected: Phentermine hydrochloride 37.5 mg tablet, 45 tablets",{exact:false}).waitFor();assert.match(await el("lot").locator("option:checked").innerText(),/45-count/);await shot(page,"vial-scan-pick");await submit();
    await box.getByText("Vial scanned",{exact:false}).waitFor();await page.waitForTimeout(250);await scan(codes.fph30);await box.getByText("Wrong vial.",{exact:false}).waitFor();await shot(page,"vial-scan-wrong");
    for(const [k,v] of Object.entries({quantity:"45",dose:"37.5 mg",route:"Oral",frequency:"Take 1 tablet by mouth every morning",indication:"Weight management"}))await el(k).fill(v);await el("dispensedById").selectOption("fclin");for(const b of await page.locator("#modal-root input[type=checkbox]").all())await b.check();
    await submit();await page.getByText("The scanned vial doesn\u2019t match",{exact:false}).waitFor();assert.equal(await page.evaluate(()=>scoped("dispenses").length),0);
    await scan(codes.fph45);await box.getByText("Right vial",{exact:false}).waitFor();await submit();await page.waitForFunction(()=>scoped("dispenses").length===1);await page.evaluate(()=>EdgeSync.flushConfirmed());
    const d=JSON.parse((await store.query("records",[["clinic",id],["coll","dispenses"]]))[0].data);assert.equal(d.vialScan.code,codes.fph45);assert.equal(d.quantity,45);
    // The actual checkout page displays a compact queue with safe, independently expandable details.
    const queuePage=await open("admin@example.invalid");await queuePage.evaluate(()=>nav("checkout"));const queue=queuePage.locator(".dispq-table").first();await queue.waitFor();const row=queue.locator(".dispq-summary").first(),detail=queue.locator(".dispq-detail").first(),toggle=row.getByRole("button",{name:"View directions & prescriber",exact:false});
    assert.equal(await detail.isVisible(),false);assert.ok(await row.getByRole("button",{name:"Print label"}).isVisible());assert.ok(await row.getByRole("button",{name:"Hand to patient"}).isVisible());assert.equal(await row.getByText("Take 1 tablet by mouth every morning").count(),0);
    await toggle.click();assert.equal(await detail.isVisible(),true);assert.equal(await row.locator("[data-dispq-toggle]").getAttribute("aria-expanded"),"true");assert.match(await detail.innerText(),/Take 1 tablet by mouth every morning/);assert.match(await detail.innerText(),/Dr Test Clinician/);if(process.env.SHOTS)await queue.screenshot({path:path.join(process.env.SHOTS,"approved-dispense-queue.png")});await row.getByRole("button",{name:"Hide details",exact:false}).click();assert.equal(await detail.isVisible(),false);
    for(const width of [1440,1024,720]){await queuePage.setViewportSize({width,height:900});assert.equal(await queue.evaluate(x=>x.scrollWidth<=x.clientWidth+1),true,"no horizontal queue overflow at "+width);assert.ok(await row.getByRole("button",{name:"Print label"}).isVisible())}
    assert.equal(await queuePage.evaluate(()=>labelPrescriber("Dr Test Clinician, DNP, PMHNP-BC, FNP-C, AGNP-C")),"Dr Test Clinician, PMHNP-BC");assert.equal(await queuePage.evaluate(()=>labelPrescriber("Example, Taylor, Jr., MD")),"Example, Taylor, Jr., MD");assert.equal(await queuePage.evaluate(()=>prescriberDisplayParts("Example, Taylor, NP-C").name),"Example, Taylor");
    await queuePage.context().close();
    // The patient label can compensate for a DYMO driver feeding the label sideways.
    await page.evaluate(()=>{window.patientPrints=0;const append=document.body.appendChild.bind(document.body);document.body.appendChild=f=>{const r=append(f);if(f.dataset?.patientLabel!==undefined)f.contentWindow.print=()=>{window.patientPrints++};return r}});
    const patientPrint=async(size,rotation,copies)=>{
      await page.evaluate(id=>dispenseLabelForm(id),d.id);
      await el("size").selectOption(size);await el("rotation").selectOption(rotation);await el("copies").fill(String(copies));
      const n=await page.evaluate(()=>window.patientPrints);await submit();await page.waitForFunction(n=>window.patientPrints===n+1||document.querySelector("#toast")?.textContent.includes("does not fit"),n);assert.equal(await page.evaluate(()=>window.patientPrints),n+1, size+" "+rotation+": "+await page.locator("#toast").textContent());
      return page.evaluate(()=>[...document.querySelectorAll("iframe[data-patient-label]")].at(-1).contentDocument.documentElement.outerHTML);
    };
    // Reproduce the physical 450 Turbo failure with long clinic, prescription and provider text.
    await page.evaluate(id=>{let original=labelSource;labelSource=key=>{let dr=original(key);return key===id&&dr?{...dr,provider:"Dr Test Clinician, DNP, PMHNP-BC, FNP-C, AGNP-C",frequency:window.labelTestLong?"Take as directed. ".repeat(80):"Take 1 tablet (37.5 mg) by mouth in the morning and 1/2 tablet in the afternoon"}:dr}},d.id);
    const viewLabels=await browser.newPage({viewport:{width:500,height:500}});
    for(const [size,rotation,w,h,rxW,rxH,copies] of [
      ["225x125","normal",162,90,216,120,1],["225x125","right",90,162,120,216,2],["225x125","left",90,162,120,216,1],["3x2","right",216,144,288,192,1],["4x2","left",288,144,384,192,1]
    ]){
      const html=await patientPrint(size,rotation,copies);await viewLabels.setContent(html);
      for(const label of await viewLabels.locator(".rx-label").all()){const weights=await label.evaluate(e=>Object.fromEntries([".rx-l-prescriber",".rx-l-dir",".rx-l-patient strong",".rx-l-product strong"].map(q=>[q,getComputedStyle(e.querySelector(q)).fontWeight])));assert.deepEqual(Object.values(weights),["400","700","700","700"],"prescriber regular; directions, patient and medication bold in "+size+" "+rotation);}
      if(size==="225x125"){const font=await viewLabels.locator(".rx-label").first().evaluate(e=>({directions:parseFloat(getComputedStyle(e.querySelector(".rx-l-dir")).fontSize)*.75,warning:parseFloat(getComputedStyle(e.querySelector(".rx-l-foot")).fontSize)*.75,bold:getComputedStyle(e.querySelector(".rx-l-dir")).fontWeight}));assert.ok(Math.abs(font.directions-7)<.01,"directions 7 pt");assert.ok(Math.abs(font.warning-4.3)<.01,"previous warning font 4.3 pt");assert.equal(font.bold,"700");const layout=await viewLabels.locator(".rx-label").first().evaluate(e=>({header:e.querySelector(".rx-l-rx").innerText,product:e.querySelector(".rx-l-product").innerText,prescriber:e.querySelector(".rx-l-prescriber").innerText,prev:e.querySelector(".rx-l-prescriber").previousElementSibling.className,providerFont:parseFloat(getComputedStyle(e.querySelector(".rx-l-prescriber")).fontSize)*.75,clinicWeight:getComputedStyle(e.querySelector(".rx-l-clinic")).fontWeight}));assert.match(layout.header,/No\. .*Filled/s);assert.match(layout.product,/Phentermine hydrochloride 37\.5 mg tablet/);assert.match(layout.prescriber,/Prescriber: Dr Test Clinician, PMHNP-BC/);assert.equal(layout.prev,"rx-l-dir");assert.ok(Math.abs(layout.providerFont-6)<.01);assert.equal(layout.clinicWeight,"400");}
      const info=await viewLabels.evaluate(()=>[...document.querySelectorAll(".rx-label")].map(e=>{let r=e.getBoundingClientRect(),foot=e.querySelector(".rx-l-foot"),f=foot.getBoundingClientRect(),safe=f.top>=r.top&&f.left>=r.left&&f.bottom<=r.bottom&&f.right<=r.right&&e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth+1;return {w:r.width,h:r.height,safe,within:!e.parentElement.matches(".dymo-page")||(()=>{let p=e.parentElement.getBoundingClientRect();return Math.abs(p.left-r.left)<.5&&Math.abs(p.top-r.top)<.5&&Math.abs(p.width-r.width)<.5&&Math.abs(p.height-r.height)<.5})(),text:e.innerText}}));
      assert.equal(info.length,copies);for(const r of info){assert.equal(r.w,rxW);assert.equal(r.h,rxH);assert.ok(r.within);assert.ok(r.safe,size+" "+rotation+" footer and label content entirely in bounds");assert.ok(!r.text.includes("FNP-C"),"compact verified provider designation");assert.doesNotMatch(r.text,/DOB|1980|Keep out of reach of children|Store as directed/,"omit only generic footer and DOB");for(const t of ["Test Patient","Phentermine","45","TEST-BULK","Dr Test Clinician, PMHNP-BC","Take 1 tablet (37.5 mg) by mouth in the morning and 1/2 tablet in the afternoon","MedWoRx Test Clinic Weight Loss","555-010-0000","1234 Example Road","37.5 mg tablet","Filled","Exp","No.","Caution: Federal law prohibits the transfer of this drug to any person other than the patient for whom it was prescribed."])assert.ok(r.text.includes(t),t+" in "+r.text)}
      if(process.env.SHOTS&&size==="225x125"&&rotation==="normal")await viewLabels.locator(".rx-label").screenshot({path:path.join(process.env.SHOTS,"approved-30334-label.png"),scale:"css"});const pdf=await viewLabels.pdf({preferCSSPageSize:true});const pdfText=pdf.toString("latin1");assert.equal((pdfText.match(/\/Type\s*\/Page[^s]/g)||[]).length,copies);
      const box=/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdfText);assert.ok(box);assert.ok(Math.abs(Number(box[1])-w)<1);assert.ok(Math.abs(Number(box[2])-h)<1);
    }
    await page.evaluate(()=>{window.originalLabelTestPatientName=P("fp1").name;P("fp1").name="Alexandria Catherine Montgomery-Wellington"});
    const longHtml=await patientPrint("225x125","normal",1);await viewLabels.setContent(longHtml);
    assert.equal(await viewLabels.locator(".rx-l-patient").innerText(),"Alexandria Catherine Montgomery-Wellington");
    assert.ok(await viewLabels.locator(".rx-label").evaluate(e=>e.scrollHeight<=e.clientHeight+1&&e.lastElementChild.getBoundingClientRect().bottom<=e.getBoundingClientRect().bottom),"long patient name fits intact");
    await page.evaluate(()=>{P("fp1").name=window.originalLabelTestPatientName});
    const sheetLabels=await patientPrint("sheet","normal",2);await viewLabels.setContent(sheetLabels);const sheetPdf=await viewLabels.pdf({preferCSSPageSize:true});assert.equal((sheetPdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)||[]).length,1);assert.equal(await viewLabels.locator(".rx-label").count(),2);for(const label of await viewLabels.locator(".rx-label").all()){assert.equal(await label.locator(".rx-l-prescriber").evaluate(e=>getComputedStyle(e).fontWeight),"400");assert.equal(await label.locator(".rx-l-dir").evaluate(e=>getComputedStyle(e).fontWeight),"700");}
    assert.equal(await page.evaluate(()=>patientLabelNeedsTransferWarning({name:"acetaminophen"})),false);assert.equal(await page.evaluate(()=>patientLabelNeedsTransferWarning({name:"pregabalin",schedule:"V"})),false);assert.equal(await page.evaluate(()=>patientLabelNeedsTransferWarning({name:"Example Rx",schedule:"II"})),true);
    // Medication-specific directions remain printed even when the generic footer
    // is absent. No Schedule II-IV warning on an ordinary prescription.
    await page.evaluate(id=>{const controlled=labelSource;window.controlledLabelSource=controlled;labelSource=key=>{const dr=controlled(key);return key===id&&dr?{...dr,name:"Fictional Rx",strength:"10 mg tablet",schedule:"",lot:"",frequency:"Take 1 tablet by mouth daily. Store at room temperature. Do not crush."}:dr}},d.id);
    const ordinary=await patientPrint("225x125","left",1);await viewLabels.setContent(ordinary);
    const normal=await viewLabels.locator(".rx-label").innerText();assert.match(normal,/Fictional Rx/);assert.match(normal,/Store at room temperature\. Do not crush\./);assert.doesNotMatch(normal,/Federal law|DOB|1980|Keep out of reach of children|Store as directed/);
    assert.equal(await viewLabels.locator(".rx-l-foot").count(),0);
    assert.ok(await viewLabels.locator(".rx-label").evaluate(e=>{let r=e.getBoundingClientRect(),last=e.lastElementChild.getBoundingClientRect();return e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth+1&&last.bottom<=r.bottom&&last.right<=r.right}));
    assert.match(await page.evaluate(id=>dispenseLabelHtml({...labelSource(id),frequency:"Take 1 tablet daily. Keep out of reach of children. Store as directed."},P(labelSource(id).patient)),d.id),/Keep out of reach of children\. Store as directed\./,"explicit prescribed caution remains even though default footer is omitted");
    const ordinaryPdf=await viewLabels.pdf({preferCSSPageSize:true});assert.equal((ordinaryPdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)||[]).length,1);
    await page.evaluate(()=>{labelSource=window.controlledLabelSource});
    // An impossibly long instruction is never silently clipped or printed. No audit/print issued.
    await page.evaluate(()=>{window.labelTestLong=true});
    await page.evaluate(id=>dispenseLabelForm(id),d.id);await el("size").selectOption("225x125");await el("rotation").selectOption("normal");const before=await page.evaluate(()=>window.patientPrints);await submit();await page.getByText("This complete label does not fit the DYMO 30334 safely.",{exact:false}).waitFor();assert.equal(await page.evaluate(()=>window.patientPrints),before);await page.evaluate(()=>{window.labelTestLong=false;close()});
    // Non-DYMO output does not modify the saved device rotation.
    await page.evaluate(id=>dispenseLabelForm(id),d.id);assert.equal(await el("rotation").inputValue(),"left");await page.evaluate(()=>close());
    await viewLabels.close();
    // Scanning is optional: a form with no scan, or a cleared one, isn't blocked.
    await page.evaluate(()=>dispenseSelect("","fph"));await submit();await page.locator("#modal-root [name=quantity]").waitFor();await page.waitForTimeout(250);assert.equal(await el("vialScan").inputValue(),"");await scan(codes.fother30);await box.locator('[data-vial="clear"]').click();assert.equal(await page.locator("[data-vial-scan].bad").count(),0);
    assert.deepEqual(errors,[]);console.log("Vial label and scan browser test passed");
  }finally{await browser.close()}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
