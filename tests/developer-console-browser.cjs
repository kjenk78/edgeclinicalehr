// Browser UI smoke test: synthetic API/identity, no connection to production or GitHub.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,"../dist"),origin="http://localhost:18893",sha="a".repeat(40);
const initial={navigationDensity:"comfortable",showHelpShortcut:false,maintenanceNotice:""};
(async()=>{
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"],...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],posts=[];let allow=false;
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
      const send=(v,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(v)});
      if(u.pathname.startsWith("/api/developer/")){
        if(!allow)return send({error:"Owner access only"},403);
        switch(u.pathname.split("/").at(-1)){
          case "overview":return send({appearance:initial,connected:true,writes:true,fresh:true,repository:"https://github.com/kjenk78/edgeclinicalehr",cloud:{},revision:"revision-test",audit:[]});
          case "history":return send({main:sha,current:initial,history:[{sha,date:"2026-01-01T00:00:00Z"}]});
          case "pulls":return send({pulls:[{number:14,title:"Fictional change",branch:"developer-console/appearance-test",draft:false}]});
          case "pull":return send({number:14,title:"Fictional change",head:sha,url:"https://github.com/kjenk78/edgeclinicalehr/pull/14",eligible:false,reasons:["Required workflow not passed."],checks:[{name:"unit",status:"completed",conclusion:"failure"}],commitChecks:[]});
          case "propose":posts.push(route.request().postDataJSON());return send({number:14});
        }
      }
      const f=path.join(root,u.pathname==="/developer"?"developer-console.html":u.pathname);
      return fs.existsSync(f)&&fs.statSync(f).isFile()?route.fulfill({path:f}):route.fulfill({status:404,body:"Not found"});
    });
    await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"fictional",refreshToken:"",exp:Date.now()+3600000})));
    await page.goto(origin+"/developer");
    await page.getByText("Owner access only",{exact:true}).waitFor();
    assert.equal(await page.locator("#console").isVisible(),false);
    allow=true;await page.reload();
    await page.getByText("Connected by configuration",{exact:true}).waitFor();
    await page.getByText("Repository main loaded.",{exact:false}).waitFor();
    await page.locator("#density").selectOption("compact");await page.locator("#help").check();await page.locator("#notice").fill("Fictional maintenance");
    assert.equal(await page.locator("#previewNav").evaluate(e=>e.classList.contains("compact")),true);
    assert.equal(await page.locator("#previewNotice").innerText(),"Fictional maintenance");
    assert.equal(await page.locator("#previewHelp").isVisible(),true);
    await page.getByRole("button",{name:"Create reviewed change"}).click();
    await page.getByText("Required workflow not passed.",{exact:true}).waitFor();
    assert.equal(posts.length,1);assert.deepEqual(posts[0].appearance,{navigationDensity:"compact",showHelpShortcut:true,maintenanceNotice:"Fictional maintenance"});
    assert.equal(await page.locator("#releaseForm").isVisible(),false);
    assert.deepEqual(errors,[]);console.log("PASS: denied access, appearance preview, controlled PR creation, blocked release after failed checks.");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
