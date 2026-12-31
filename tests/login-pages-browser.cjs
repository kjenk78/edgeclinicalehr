// Separate sign-in pages for staff (/login) and patients (/portal), old links, and website buttons. Made-up people.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"lp-owner@example.invalid",PORT:"18952"});const base="http://127.0.0.1:18952";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),c=(await loadDb({kind:"admin",uid:"o"})).clinics[0];
 Object.assign(c,{name:"Riverbend <b>Clinic</b>",login:{slug:"riverbend-1234-staff",enabled:true},booking:{slug:"riverbend-1234",enabled:true}});
 const clinic2={...structuredClone(c),id:"fictional-second",name:"Lakeview Family Clinic & Wellness Center",login:{slug:"lakeview-1234-staff",enabled:true},booking:{slug:"lakeview-1234",enabled:true}};
 const disabled={...structuredClone(c),id:"fictional-disabled",name:"Do not disclose",login:{slug:"disabled-1234-staff",enabled:false},booking:{slug:"disabled-1234",enabled:true}};
 const rec=x=>({coll:"records",id:"clinics__"+x.id,fields:{coll:"clinics",rid:x.id,clinic:x.id,patient:"",data:JSON.stringify(x)}});
 await store.commit([rec(c),rec(clinic2),rec(disabled)]);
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
  await go("/login/riverbend-1234-staff");await p.locator("#signin-place",{hasText:"Riverbend"}).waitFor();await p.locator("#staff-clinic-name",{hasText:"Riverbend <b>Clinic</b>"}).waitFor();assert.equal(await p.locator("#staff-clinic-name b").count(),0);await shot("lp-staff");
  assert.equal(await p.evaluate(()=>sessionStorage.getItem("edge.clinicSlug")),"riverbend-1234-staff");
  await p.setViewportSize({width:390,height:844});assert.ok(await p.locator("#staff-clinic-name").isVisible());assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"branded card fits phone");await shot("lp-staff-mobile");
  await go("/login/lakeview-1234-staff");await p.locator("#staff-clinic-name",{hasText:"Lakeview Family Clinic & Wellness Center"}).waitFor();assert.match(await p.title(),/Lakeview/);assert.ok(!await p.locator("#staff-clinic-name",{hasText:"Riverbend"}).count());
  await go("/login?clinic=riverbend-1234-staff");await p.locator("#staff-clinic-name",{hasText:"Riverbend"}).waitFor();
  await go("/login");assert.equal(await p.locator("#staff-clinic-name").isVisible(),false);assert.equal(await p.evaluate(()=>sessionStorage.getItem("edge.clinicSlug")),null);
  await go("/login/disabled-1234-staff");await p.locator("#staff-clinic-status",{hasText:"could not be verified"}).waitFor();assert.equal(await p.locator("#staff-clinic-name").isVisible(),false);assert.ok(!(await p.locator("body").innerText()).includes("Do not disclose"));assert.equal(await p.evaluate(()=>sessionStorage.getItem("edge.clinicSlug")),null);
  await go("/login/not-a-real-1234-staff");await p.locator("#staff-clinic-status",{hasText:"could not be verified"}).waitFor();assert.equal(await p.locator("#staff-clinic-name").isVisible(),false);assert.equal(await p.evaluate(()=>sessionStorage.getItem("edge.clinicSlug")),null);
  await p.setViewportSize({width:1280,height:900});await go("/login/riverbend-1234-staff");await p.locator("#staff-clinic-name",{hasText:"Riverbend"}).waitFor();
  // Administrator form, and back.
  await p.getByRole("link",{name:"Administrator sign in"}).click();await p.locator("#admin-email").waitFor();assert.deepEqual(await forms(),["admin"]);await p.getByRole("link",{name:"Clinic staff sign in"}).click();await p.locator("#staff-email").waitFor();assert.deepEqual(await forms(),["staff"]);
  await p.locator("#staff-login").click();await p.getByText("Enter your email and password.").waitFor();
  // Signing in works, and an expired session returns to the page.
  await go("/login#admin");await p.locator("#admin-email").fill("lp-owner@example.invalid");await p.locator("#admin-password").fill("made-up");await p.locator("#admin-login").click();await p.waitForURL(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");
  await p.evaluate(()=>{window.copied="";Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>{window.copied=t}}});nav("settings");siteButtons(clinicId)});await p.getByText("Website button code").first().waitFor();await shot("lp-buttons");
  await p.locator('[data-action="sitebuttoncopy:patient"]').click();assert.match(await p.evaluate(()=>window.copied),/^<a href="http:\/\/127\.0\.0\.1:18952\/portal\/riverbend-1234" target="_blank" rel="noopener"/);
  await p.evaluate(()=>{close();nav("settings")});const links=p.locator('[data-action="fold:links"]');if(await links.getAttribute("aria-expanded")!=="true")await links.click();
  const staffRow=p.locator(".bl-clinic",{hasText:"Riverbend <b>Clinic</b>"}).locator(".bl-row",{hasText:"Staff sign-in"});assert.match(await staffRow.locator("code").innerText(),/\/login\/riverbend-1234-staff$/);const [opened]=await Promise.all([p.waitForEvent("popup"),staffRow.getByRole("link",{name:"Open"}).click()]);await opened.locator("#staff-clinic-name",{hasText:"Riverbend"}).waitFor();await opened.close();
  await p.evaluate(async()=>{await EdgeSync.flushConfirmed();sessionStorage.clear()});await p.goto(base+"/app");await p.waitForURL(base+"/login");
  assert.deepEqual(errors,[]);console.log("login pages browser: ok");
 }finally{await browser.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
