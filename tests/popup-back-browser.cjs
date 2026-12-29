// Closing or saving a popup goes back to the popup it was opened from, one step at a time (fictional data).
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"pb-owner@example.invalid",PORT:"18991"});
const base="http://127.0.0.1:18991";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),c=(await loadDb({kind:"admin",uid:"o",email:"pb-owner@example.invalid"})).clinics[0].id;
 const x={id:"riley",clinic:c,name:"Riley Brooks, NP",role:"Clinician",email:"riley@example.invalid",access:{status:"Active",grants:[],history:[]}};await store.commit([{coll:"records",id:"staff__riley",fields:{coll:"staff",rid:"riley",clinic:c,patient:"",data:JSON.stringify(x)}}]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const b=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[],p=await(await b.newContext({viewport:{width:1360,height:800}})).newPage();p.setDefaultTimeout(9000);p.on("pageerror",e=>errors.push(e.message));
 await p.addInitScript(()=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:pb-owner@example.invalid",refreshToken:"",exp:Date.now()+3600000})));await p.goto(base+"/app");await p.waitForFunction(()=>window.EDGE_REAL?.me&&typeof nav==="function");
 const m=p.locator("#modal-root"),at=t=>m.locator(".modal-head h2",{hasText:t}).waitFor(),x_=()=>m.locator(".modal-head").getByRole("button",{name:"Close"}).click(),foot=()=>m.locator(".modal-foot").getByRole("button",{name:"Close"}).click(),none=async()=>{await p.waitForTimeout(250);assert.equal(await m.locator(".modal").count(),0)};
 try{
  for(const pg of ["settings","accessconsole"]){
   await p.evaluate(([g,i])=>{nav(g);siteManageForm(i)},[pg,c]);await at("Manage site");await m.getByRole("button",{name:"Open staff"}).click();await at("Staff ·");
   const row=m.locator(".team-item",{hasText:"Riley Brooks"});if(await row.locator(".team-name").getAttribute("aria-expanded")!=="true")await row.locator(".team-name").click();await row.getByRole("button",{name:"Manage credentials"}).click();await at("Provider credentials");
   await m.getByRole("button",{name:"Add license"}).click();await at("Add state license");await foot();await at("Provider credentials");await x_();await at("Staff ·");assert.equal(await row.locator(".team-name").getAttribute("aria-expanded"),"true","the same person is still open");
   await row.getByRole("button",{name:"Manage",exact:true}).click();await at("Manage staff");await foot();await at("Staff ·");await foot();await at("Manage site");await x_();await none();
  }
  // Saving goes back too, with the new information; popups with their own code and the scroll position as well.
  await p.evaluate(i=>siteManageForm(i),c);await m.locator(".site-row",{hasText:"Exam rooms"}).getByRole("button").click();await at("room");await foot();await at("Manage site");
  await m.getByRole("button",{name:"Manage MFA"}).scrollIntoViewIfNeeded();const top=await m.locator(".modal").evaluate(e=>e.scrollTop);assert.ok(top>50);await m.getByRole("button",{name:"Manage MFA"}).click();await m.locator("[data-mfa-admin]").waitFor();await foot();await at("Manage site");await p.waitForTimeout(200);assert.ok(Math.abs(await m.locator(".modal").evaluate(e=>e.scrollTop)-top)<60,"same place");
  await m.getByRole("button",{name:"Open staff"}).click();await at("Staff ·");await m.getByRole("button",{name:/^More/}).first().click().catch(()=>{});await m.locator(".team-item",{hasText:"Riley"}).getByRole("button",{name:"Credentials",exact:true}).click();await at("Provider credentials");await m.getByRole("button",{name:"Edit identification"}).click();await m.locator('[name="npi"]').fill("1234567893");await m.locator('button[type="submit"]').click();await at("Provider credentials");await m.getByText("1234567893").waitFor();
  await foot();await at("Staff ·");await m.getByText("NPI on file",{exact:false}).waitFor();
  // Leaving the page drops the trail; an ordinary popup just closes.
  await p.evaluate(()=>{close();nav("patients")});await none();await p.evaluate(()=>about());await foot();await none();
  assert.deepEqual(errors,[]);console.log("PASS: popups go back one step on both pages, after closing and after saving.");
 }finally{await b.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
