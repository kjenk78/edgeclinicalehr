// Public site: specialty tabs, demo video, feature filters, contact form and phone layout.
const {chromium}=require("playwright"),{spawn}=require("node:child_process"),assert=require("node:assert/strict"),path=require("node:path");
const port=18994,base="http://127.0.0.1:"+port,shots=process.env.SHOTS;
(async()=>{
 const child=spawn(process.execPath,["server.mjs"],{cwd:path.join(__dirname,".."),env:{...process.env,PORT:String(port),EDGE_STORE:"memory",EDGE_AUTH:"mock"},stdio:"ignore"});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
 try{
  for(let i=0;;i++)try{await fetch(base);break}catch(e){if(i>60)throw e;await new Promise(r=>setTimeout(r,150))}
  const errors=[],page=await browser.newPage({viewport:{width:1280,height:900}});page.on("pageerror",e=>errors.push(e.message));page.on("response",r=>{if(r.status()>=400)errors.push(r.status()+" "+r.url())});
  await page.goto(base);
  for(const id of ["psych","weight","primary","aesthetics","other"]){await page.click("#tab-"+id);assert.deepEqual(await page.$$eval("[role=tabpanel]:not([hidden])",x=>x.map(e=>e.id)),["panel-"+id]);if(shots)await page.screenshot({path:shots+"/tab-"+id+".png"})}
  await page.keyboard.press("Home");assert.equal(await page.getAttribute("#tab-psych","aria-selected"),"true");
  if(shots)await page.screenshot({path:shots+"/home.png",fullPage:true});
  const video=await page.evaluate(async()=>{const v=document.querySelector(".demo-video"),r=await fetch(v.currentSrc||v.querySelector("source").src,{headers:{Range:"bytes=0-99"}});return [r.status,r.headers.get("content-type")]});assert.deepEqual(video,[206,"video/mp4"]);
  let sent;await page.route("**/api/contact",r=>{sent=r.request().postDataJSON();r.fulfill({json:{ok:true}})});
  await page.click("#contact-send");assert.match(await page.textContent("#contact-status"),/Enter your name/);
  await page.fill("#contact-name","Test Visitor");await page.fill("[name=email]","visitor@example.invalid");await page.selectOption("[name=practice]","Aesthetics");await page.selectOption("[name=providers]","2 to 5");await page.click("#contact-send");
  await page.waitForFunction(()=>/Thanks/.test(document.getElementById("contact-status").textContent));assert.match(sent.message,/Practice type: Aesthetics\nNumber of providers: 2 to 5/);assert.equal(sent.website,"");
  await page.click("#top-navigation a[href='/features']");await page.waitForURL("**/features");assert.equal(await page.locator("[data-group]:visible").count(),9);
  if(shots)await page.screenshot({path:shots+"/features.png",fullPage:true});
  await page.click("[data-area=revenue]");assert.deepEqual(await page.$$eval("[data-group]:not([hidden])",x=>x.map(e=>e.dataset.group)),["revenue"]);
  await page.goto(base+"/features#billing");await page.reload();assert.equal(await page.locator("[data-group]:visible").count(),1);
  await page.goto(base+"/pricing");if(shots)await page.screenshot({path:shots+"/pricing.png",fullPage:true});
  await page.setViewportSize({width:390,height:844});
  for(const p of ["/","/features","/pricing"]){await page.goto(base+p);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),p+" fits a phone");await page.click(".mobile-menu");assert.ok(await page.isVisible("#top-navigation a[href='/pricing']"));if(shots)await page.screenshot({path:shots+"/m"+p.replace("/","-")+".png"})}
  assert.deepEqual(errors,[]);console.log("public site browser test passed");
 }finally{await browser.close();child.kill()}
})().catch(e=>{console.error(e);process.exit(1)});
