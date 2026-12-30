// Separate sign-in pages for staff (/login) and patients (/portal), old links, and website buttons. Made-up people.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"lp-owner@example.invalid",PORT:"18952"});const base="http://127.0.0.1:18952";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),c=(await loadDb({kind:"admin",uid:"o"})).clinics[0];
 Object.assign(c,{name:"Riverbend <b>Clinic</b>",login:{slug:"riverbend-1234-staff",enabled:true},booking:{slug:"riverbend-1234",enabled:true}});
 await store.commit([{coll:"records",id:"clinics__"+c.id,fields:{coll:"clinics",rid:c.id,clinic:c.id,patient:"",data:JSON.stringify(c)}}]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const r=await fetch(base+"/login");assert.equal(r.status,200);assert.equal(r.headers.get("x-frame-options"),"DENY","never inside another site");assert.equal((await fetch(base+"/portal/not_ok")).status,404);
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 try{
  const p=await browser.newPage({viewport:{width:1280,height:900}});p.on("pageerror",e=>errors.push(e.message));const go=async u=>{await p.goto("about:blank");await p.goto(base+u);await p.waitForFunction(()=>document.querySelector(".signin-form:not([hidden])"))},shot=async n=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/"+n+".png"})},forms=()=>p.locator(".signin-form:visible").evaluateAll(l=>l.map(x=>x.dataset.mode));
  // The home page has links, not popups.
  await p.goto(base+"/");assert.equal(await p.locator("[data-access],#staff-login-dialog").count(),0);await p.getByRole("link",{name:"Clinic sign in"}).first().click();await p.waitForURL(base+"/login");assert.deepEqual(await forms(),["staff"]);
  await go("/portal");assert.deepEqual(await forms(),["patient"]);assert.equal(await p.locator("#staff-email,#admin-email").count(),0,"no staff form on the patient page");
  // Every older link still arrives.
  for(const [from,to] of [["/#staff-login","/login"],["/#patient-login","/portal"],["/#admin-login","/login#admin"],["/?clinic=riverbend-1234-staff#staff-login","/login/riverbend-1234-staff"],["/patient-sign-in","/portal"],["/clinic-sign-in","/login"],["/admin-sign-in","/login#admin"]]){await go(from);assert.equal(p.url(),base+to,from)}
  // A clinic's own links name the clinic, as plain text.
  await go("/portal/riverbend-1234");await p.locator("#signin-place",{hasText:"Riverbend <b>Clinic</b>"}).waitFor();await shot("lp-portal");assert.equal(await p.locator("#signin-place b").count(),0);
  await go("/login/riverbend-1234-staff");await p.locator("#signin-place",{hasText:"Riverbend"}).waitFor();await shot("lp-staff");
  // Administrator form, and back.
  await p.getByRole("link",{name:"Administrator sign in"}).click();await p.locator("#admin-email").waitFor();assert.deepEqual(await forms(),["admin"]);await p.getByRole("link",{name:"Clinic staff sign in"}).click();await p.locator("#staff-email").waitFor();assert.deepEqual(await forms(),["staff"]);
  await p.locator("#staff-login").click();await p.getByText("Enter your email and password.").waitFor();
  // Signing in works, and an expired session returns to the page.
  await go("/login#admin");await p.locator("#admin-email").fill("lp-owner@example.invalid");await p.locator("#admin-password").fill("made-up");await p.locator("#admin-login").click();await p.waitForURL(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");
  await p.evaluate(()=>{window.copied="";Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>{window.copied=t}}});nav("settings");siteButtons(clinicId)});await p.getByText("Website button code").first().waitFor();await shot("lp-buttons");
  await p.getByRole("button",{name:"Copy button code"}).first().click();assert.match(await p.evaluate(()=>window.copied),/^<a href="http:\/\/127\.0\.0\.1:18952\/portal\/riverbend-1234" target="_blank" rel="noopener"/);
  await p.evaluate(async()=>{await EdgeSync.flushConfirmed();sessionStorage.clear()});await p.goto(base+"/app");await p.waitForURL(base+"/login");
  assert.deepEqual(errors,[]);console.log("login pages browser: ok");
 }finally{await browser.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
