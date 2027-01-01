// Color themes on the real screens: preview, cancel, save, what other staff see, and what must not change.
// Made-up clinic, staff and patient only.
const assert=require("node:assert/strict"),{chromium}=require("playwright");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"o@example.invalid",PORT:process.env.PORT||"18997"});const base="http://127.0.0.1:"+process.env.PORT;
(async()=>{const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),main=(await loadDb({kind:"admin",uid:"o"})).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:main,patient:x.patient||(coll==="patients"?x.id:""),data:JSON.stringify({clinic:main,...x})}});
 const st=(id,role,name)=>[rec("staff",{id,name,role,email:id+"@example.invalid",access:{status:"Active",grants:[],history:[],...(role==="Subadministrator"?{consoleGranted:true}:{})}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic:main,recordId:id}}];
 const c=JSON.parse((await store.get("records","clinics__"+main)).data);Object.assign(c,{name:"Harbor Primary Care",address:"12 Example Ave, Nashville, TN 37201",phone:"(615) 555-0100"});const day=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
 await store.commit([{coll:"records",id:"clinics__"+main,fields:{coll:"clinics",rid:main,clinic:main,data:JSON.stringify(c)}},...st("sam","Subadministrator","Jamie Example"),...st("alex","Clinician","Alex Example, NP"),rec("patients",{id:"p1",name:"Sample Patient",dob:"1990-01-01",sex:"Female",status:"Active",dx:[],docs:[],medications:[],allergies:"Penicillin"}),rec("appointments",{id:"v1",patient:"p1",date:day,time:"09:00",provider:"Alex Example, NP",type:"Follow-up",mode:"In person",status:"Scheduled",duration:30})]);
 await import("../server.mjs");await new Promise(r=>setTimeout(r,800));
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox"]}),shot=async(p,n)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/"+n+".png"})};
 const ready=async p=>{await p.waitForFunction(()=>typeof window.db_ref==="function"&&!!window.EDGE_REAL);await p.waitForTimeout(600)};
 const open=async who=>{const p=await (await b.newContext({viewport:{width:1360,height:900}})).newPage();p.errs=[];p.on("pageerror",e=>p.errs.push(e.message));await p.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),who+"@example.invalid");await p.goto(base+"/app");await ready(p);return p};
 const go=async(p,n)=>{await p.evaluate(n=>nav(n),n);await p.waitForTimeout(350)},chart=async p=>{await p.evaluate(()=>{selectedPatient="p1";nav("chart")});await p.waitForTimeout(500)};
 const bar=p=>p.evaluate(()=>getComputedStyle(document.querySelector(".topbar")).backgroundColor),theme=p=>p.evaluate(()=>document.documentElement.dataset.clinicTheme||"blue"),NAVY="rgb(14, 58, 91)";
 if(process.env.BASELINE){const p=await open("sam");for(const n of ["dashboard","schedule","patients","inbox"]){await go(p,n);await shot(p,"base-"+n)}await chart(p);await shot(p,"base-chart");await b.close();process.exit(0)}
 // ---- Preview is private and Cancel or leaving puts the clinic's theme back ----
 const s=await open("sam");assert.equal(await bar(s),NAVY);await go(s,"settings");const order=p=>p.locator("main .panel h2").allInnerTexts().then(l=>l.map(x=>x.trim()).slice(-2));assert.deepEqual(await order(s),["Color theme","Activity log"]);const pick=n=>s.locator('.theme-card',{hasText:n});await pick("Plum").click();assert.equal(await theme(s),"plum");assert.equal(await bar(s),"rgb(71, 42, 82)");assert.match(await s.locator("[data-theme-foot]").innerText(),/Previewing Plum/);
 await s.getByRole("button",{name:"Cancel",exact:true}).click();assert.equal(await bar(s),NAVY);assert.equal(await s.locator('[name="clinicTheme"]:checked').inputValue(),"blue");
 await pick("Lagoon").click();await go(s,"dashboard");assert.equal(await theme(s),"blue","leaving Settings ends the preview");assert.equal(JSON.parse((await store.get("records","clinics__"+main)).data).colorTheme,undefined,"a preview is never saved");
 // ---- Save: the clinician sees it on their next refresh, and can't change it ----
 const a=await open("alex");await go(s,"settings");await pick("Evergreen").click();await s.getByRole("button",{name:"Use for this clinic"}).click();await s.getByText("Evergreen is now this clinic").waitFor();assert.match(await pick("Evergreen").innerText(),/In use/);await go(s,"dashboard");assert.equal(await theme(s),"evergreen");
 assert.equal(await theme(a),"blue");await a.reload();await ready(a);assert.equal(await theme(a),"evergreen");await go(a,"settings");assert.equal(await a.locator(".theme-card").count(),0);
 assert.equal((await a.request.post(base+"/api/clinic-theme",{headers:{authorization:"Bearer mock:alex@example.invalid"},data:{clinic:main,theme:"plum"}})).status(),403);
 // ---- An ordinary clinic edit leaves it alone ----
 const o=await open("o");await go(o,"settings");await o.waitForTimeout(900);assert.deepEqual(await order(o),["Color theme","Activity log"],"just above the activity log for the administrator too");assert.equal(await theme(o),"evergreen");await o.evaluate(()=>{C().phone="(615) 555-0188";persistDb()});await o.waitForTimeout(1300);const kept=JSON.parse((await store.get("records","clinics__"+main)).data);assert.equal(kept.phone,"(615) 555-0188");assert.equal(kept.colorTheme,"evergreen");
 // ---- Allergy red stays red in every theme; printing goes back to the standard colors ----
 await chart(a);const red=()=>a.evaluate(()=>getComputedStyle(document.querySelector(".chart-pin .safety-allergy")).color);
 for(const id of ["blue","teal","evergreen","indigo","plum","graphite","sandstone","ocean","olive","rosewood","midnight","contrast"]){await a.evaluate(t=>{C().colorTheme=t;render()},id);await a.waitForTimeout(150);assert.equal(await red(),"rgb(180, 35, 24)",id);await shot(a,"chart-"+id)}
 await a.emulateMedia({media:"print"});assert.equal(await a.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue("--dark").trim()),"#0e3a5b");await a.emulateMedia({media:"screen"});
 // ---- Tiles never touch on the rooming screen ----
 await go(o,"rooming");const gap=await o.evaluate(()=>{const [x,y]=[...document.querySelectorAll(".content>.panel")].map(e=>e.getBoundingClientRect());return y.top-x.bottom});assert.ok(gap>=14,"space between tiles: "+gap);
 // ---- Keyboard, phone ----
 await go(s,"settings");await s.locator('[name="clinicTheme"]:checked').focus();await s.keyboard.press("ArrowRight");assert.equal(await theme(s),"indigo");await s.locator(".theme-grid").scrollIntoViewIfNeeded();await shot(s,"picker");
 await s.setViewportSize({width:390,height:844});await s.waitForTimeout(300);assert.ok(await s.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,"fits a phone");await s.locator(".theme-grid").scrollIntoViewIfNeeded();await shot(s,"picker-phone");
 // ---- Back to the standard look ----
 await s.setViewportSize({width:1360,height:900});await pick("Classic Blue").click();await s.getByRole("button",{name:"Use for this clinic"}).click();await s.getByText("Classic Blue is now this clinic").waitFor();for(const n of ["dashboard","schedule","patients","inbox"]){await go(s,n);await shot(s,"base-"+n)}await chart(s);await shot(s,"base-chart");assert.equal(await bar(s),NAVY);
 for(const p of [s,a,o])assert.deepEqual(p.errs,[]);
 await b.close();console.log("Clinic theme browser test passed");process.exit(0)})().catch(e=>{console.error(e);process.exit(1)});
