// Home page demo video: the large play button starts it, by mouse, touch and keyboard. Run: node tests/home-video-browser.cjs
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",PORT:"18958"});const base="http://127.0.0.1:18958";
(async()=>{
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const poster=await fetch(base+"/media/visit-demo-poster-3.jpg");assert.equal(poster.status,200);assert.equal(poster.headers.get("content-type"),"image/jpeg");
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 try{for(const [name,width,start] of [["desktop",1280,b=>b.click()],["phone",390,b=>b.tap()],["keyboard",1280,b=>b.press("Enter")]]){
  const page=await (await browser.newContext({viewport:{width,height:860},hasTouch:name==="phone"})).newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  // Whether this browser can decode the file isn't the point, so playback itself is simulated.
  await page.addInitScript(()=>{window.plays=0;HTMLMediaElement.prototype.play=function(){window.plays++;this.dispatchEvent(new Event("play"));return Promise.resolve()}});
  await page.goto(base+"/");const b=page.getByRole("button",{name:"Play the demo video"});await b.scrollIntoViewIfNeeded();await page.waitForTimeout(500);
  if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/home-video-"+name+".png"});
  const [v,p]=[await page.locator(".demo-video").boundingBox(),await b.boundingBox()];assert.ok(Math.abs(v.x+v.width/2-p.x-p.width/2)<2&&Math.abs(v.y+v.height/2-p.y-p.height/2)<2,"centered");
  await start(b);assert.equal(await page.evaluate(()=>window.plays),1);assert.equal(await b.isHidden(),true);
  await page.evaluate(()=>document.querySelector(".demo-video").dispatchEvent(new Event("ended")));assert.equal(await b.isVisible(),true);assert.deepEqual(errors,[]);
 }console.log("home video browser: ok")}finally{await browser.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
