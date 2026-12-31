// Two-step sign-in through the real pages: console controls, setup, sign-in codes, recovery and reset (fictional data).
// Run: node tests/mfa-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.EDGE_SMS="mock";process.env.PORT="18899";process.env.OWNER_EMAIL="owner@example.invalid";
const base="http://localhost:18899";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),{totpCode}=await import("../lib/mfa.mjs"),{smsOutbox}=await import("../lib/sms.mjs");await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"o",email:"owner@example.invalid",clinic:"",recordId:""})).clinics[0],id=c.id;
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:item.clinic||item.id,patient:"",data:JSON.stringify(item)}});
  const person=(n,role)=>[rec("staff",{id:"s-"+n,clinic:id,name:"Test "+n,role,email:n+"@example.invalid",access:{status:"Active",grants:[],history:[],reportAccess:{view:[],export:[]}}}),{coll:"users",id:"uid-"+n+"@example.invalid",fields:{email:n+"@example.invalid",kind:"staff",role,clinic:id,recordId:"s-"+n,status:"Active"}}];
  await store.commit([rec("clinics",c),...person("sub","Subadministrator"),...person("desk","Front desk")]);
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
  const shot=(p,n)=>process.env.SHOTS?p.screenshot({path:path.join(process.env.SHOTS,"mfa-"+n+".png")}):null;
  const login=async who=>{const x=await browser.newContext({viewport:{width:1280,height:950}}),p=await x.newPage();p.on("pageerror",e=>errors.push(who+": "+e.message));p.on("dialog",d=>d.accept("Lost phone"));await p.goto(base+"/login");await p.evaluate(e=>EdgeAuth.signIn(e,"x"),who+"@example.invalid");await p.goto(base+"/app");return p};
  const ready=p=>p.waitForFunction(()=>typeof window.db_ref==="function"&&!document.getElementById("mfa-cover"));
  const text=()=>/: (\d{6}) /.exec(smsOutbox.at(-1).body)[1],step=()=>Math.floor(Date.now()/30e3);
  const finish=async p=>{await p.locator(".mfa-codes li").first().waitFor();const codes=await p.locator(".mfa-codes li").allInnerTexts();assert.equal(codes.length,10);await p.getByRole("button",{name:"Continue"}).click();assert.match(await p.locator(".mfa-note").innerText(),/Save the codes/);await p.locator("[name=saved]").check();await p.getByRole("button",{name:"Continue"}).click();return codes};
  try{
    // Off by default: nobody is asked anything. The administrator turns it on from the console.
    const own=await login("owner");await ready(own);assert.equal(await own.locator("[data-mfa-self]").count(),0);
    await own.evaluate(()=>nav("accessconsole"));await own.locator('[data-mfa-line="org-admins"]').getByText("Off").waitFor();await own.locator('[data-mfa-chip="'+id+'"]').getByText("MFA ✕").waitFor();await shot(own,"tile");assert.equal(await own.locator('[data-mfa-line="'+id+'"]').count(),0);await own.evaluate(i=>siteManageForm(i),id);
    await own.locator('[data-mfa-open="'+id+'"]').first().click();await own.locator("[data-mfa-admin]").waitFor();await own.locator('[name=mode][value=required]').check();await shot(own,"console");
    await own.getByRole("button",{name:"Save MFA settings"}).click();await own.getByText("Saved. Two-step sign-in is required.").waitFor();await own.evaluate(()=>close());/* back to Manage site, with the new setting */await own.locator('#modal-root [data-mfa-chip="'+id+'"]').getByText("MFA required").waitFor();await own.evaluate(()=>close());await own.waitForFunction(()=>!document.querySelector("#modal-root .modal"));assert.match(await own.locator('[data-mfa-chip="'+id+'"]').innerText(),/MFA required/);assert.match(await own.locator('[data-mfa-chip="'+id+'"]').getAttribute("title"),/Required · 0 of 2/);await shot(own,"tile2");
    await own.waitForTimeout(1100); // sign-in times are whole seconds
    // Front desk: password alone opens nothing and loads no records; sets up a texted code.
    const desk=await login("desk");await desk.locator("#mfa-cover").waitFor();assert.equal(await desk.evaluate(()=>typeof window.db_ref+"|"+!!window.EDGE_REAL),"undefined|false");
    for(const p of ["/api/session","/api/session-status"])assert.equal(await desk.evaluate(async p=>{try{await EdgeAuth.api(p);return 200}catch(e){return e.status}},p),403);await shot(desk,"choose");
    await desk.getByRole("button",{name:/Text me a code/}).click();await desk.locator("[name=phone]").fill("(615) 555-0177");assert.equal(await desk.locator("[name=consent]").isChecked(),false);await shot(desk,"optin");await desk.getByRole("button",{name:"Send code"}).click();await desk.getByText("Check the box to agree").waitFor();await desk.locator("[name=consent]").check();await desk.getByRole("button",{name:"Send code"}).click();
    await desk.locator("[name=code]").fill("000000"===text()?"111111":"000000");await desk.getByRole("button",{name:"Confirm"}).click();await desk.getByText("didn't match").waitFor();
    await desk.locator("[name=code]").fill(text());await desk.getByRole("button",{name:"Confirm"}).click();await shot(desk,"codes");const codes=await finish(desk);await ready(desk);
    // A reload keeps working; the next sign-in asks for a code, and a recovery code also works.
    await desk.reload();await ready(desk);
    const d2=await login("desk");await d2.getByRole("button",{name:"Text me a code"}).click();await d2.getByText("Code sent to the number ending in 0177").waitFor();await d2.locator("[name=code]").fill(text());await d2.getByRole("button",{name:"Continue"}).click();await ready(d2);
    const d3=await login("desk");await d3.getByRole("button",{name:/can.t get a code/}).click();await d3.locator("[name=code]").fill(codes[2]);await d3.getByRole("button",{name:"Continue"}).click();await ready(d3);
    // Subadministrator: authenticator app with a QR picture made in the browser, then manages this clinic only.
    const outside=[];const sub=await login("sub");sub.on("request",r=>{if(!r.url().startsWith(base)&&!/^(data|blob):/.test(r.url()))outside.push(r.url())});await sub.getByRole("button",{name:/Authenticator app/}).click();await sub.locator(".mfa-qr svg").waitFor();await shot(sub,"app");
    const secret=(await sub.locator(".mfa-key").innerText()).replace(/\s/g,"");await sub.locator("[name=code]").fill(totpCode(secret,step()));await sub.getByRole("button",{name:"Confirm"}).click();await finish(sub);await ready(sub);
    assert.deepEqual(outside.filter(u=>u.includes(secret)),[]);
    await sub.evaluate(()=>nav("settings"));await sub.locator('[data-mfa-open="'+id+'"]').first().click();await sub.locator("[data-mfa-admin]").waitFor();assert.equal(await sub.locator("[data-mfa-reset]").count(),1);await shot(sub,"sub");
    assert.equal(await sub.evaluate(async()=>{try{await EdgeAuth.api("/api/mfa-admin/settings?clinic=org-admins");return 200}catch(e){return e.status}}),404);
    await sub.locator('[data-mfa-reset="s-desk"]').click();await sub.getByText("Reset for Test desk.").waitFor();assert.equal(await sub.locator("[data-mfa-reset]").count(),0);
    assert.equal(await d2.evaluate(async()=>{try{await EdgeAuth.api("/api/session");return 200}catch(e){return e.status+e.mfa.state}}),"403setup","a reset ends open sessions");
    // A person's own window: change to texts, and see what is on.
    await sub.evaluate(()=>close());await sub.getByRole("button",{name:"Sign-in security"}).click();await sub.getByText("10 recovery codes left").waitFor();await shot(sub,"self");await sub.getByRole("button",{name:"Change method"}).click();await sub.getByRole("button",{name:/Text me a code/}).click();await sub.locator("[name=phone]").fill("6155550188");await sub.locator("[name=consent]").check();await sub.getByRole("button",{name:"Send code"}).click();await sub.locator("[name=code]").waitFor();await sub.locator("[name=code]").fill(text());await sub.getByRole("button",{name:"Confirm"}).click();await finish(sub);
    assert.equal(await sub.evaluate(async()=>(await EdgeAuth.api("/api/session")).me.mfa.method),"sms");
    // Administrators: can't require it for themselves before their own works.
    await own.locator('[data-mfa-open="org-admins"]').click();await own.locator("[data-mfa-admin]").waitFor();await own.locator('[name=mode][value=required]').check();await own.getByRole("button",{name:"Save MFA settings"}).click();await own.getByText("so you can't be locked out").waitFor();
    await own.locator('[name=mode][value=optional]').check();await own.getByRole("button",{name:"Save MFA settings"}).click();await own.getByText("Saved. Two-step sign-in is optional.").waitFor();await own.evaluate(()=>close());await own.getByRole("button",{name:"Set up two-step sign-in"}).click();await own.getByText("is off for your account").waitFor();
    // Phone width.
    const small=await login("desk");await small.setViewportSize({width:375,height:800});await small.locator("#mfa-cover").waitFor();assert.ok(await small.locator("#mfa-cover").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    assert.deepEqual(errors,[]);console.log("Two-step sign-in console, setup, codes, recovery and reset passed.");
  }finally{await browser.close()}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
