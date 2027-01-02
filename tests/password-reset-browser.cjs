const {chromium}=require("playwright-core"),http=require("node:http"),fs=require("node:fs"),path=require("node:path"),assert=require("node:assert");
(async()=>{
 const dist=path.join(__dirname,"../dist"),calls=[];
 const srv=http.createServer((q,r)=>{const u=new URL(q.url,"http://x");if(u.pathname==="/api/reset-link"){let b="";q.on("data",d=>b+=d).on("end",()=>{b=JSON.parse(b);calls.push(b.action||"open");const out=(s,j)=>{r.writeHead(s,{"Content-Type":"application/json"});r.end(JSON.stringify(j))};
   if(b.token!=="good")return out(410,{error:"gone"});if(b.action==="send")return out(200,{sent:true,phone:"•••0177"});if(b.action==="verify")return b.code==="123456"?out(200,{oobCode:"abc"}):out(400,{error:"That code didn't match or has expired. Try the newest code."});out(200,{phone:"•••0177"})});return}
  if(u.pathname==="/edge-auth.js"){r.end('window.EdgeAuth={checkCode:async c=>{if(c!=="abc")throw Error("INVALID_OOB_CODE");return {email:"bob@x.test"}}}');return}
  const f=path.join(dist,u.pathname==="/activate"?"activate.html":path.basename(u.pathname));if(!fs.existsSync(f)){r.writeHead(404);return r.end()}r.writeHead(200,{"Content-Type":f.endsWith(".css")?"text/css":"text/html"});r.end(fs.readFileSync(f))});
 await new Promise(k=>srv.listen(0,"127.0.0.1",k));const base="http://127.0.0.1:"+srv.address().port,b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox"]});
 try{const p=await b.newPage({viewport:{width:500,height:720}});
  await p.goto(base+"/activate?mode=reset&as=staff&reset=good");await p.locator("#send-code").waitFor();assert.ok(!calls.includes("send"),"opening the link sends nothing");assert.equal(await p.locator("#set-form").isVisible(),false);
  await p.click("#send-code");await p.locator("#reset-code").waitFor();if(process.env.OUT)await p.screenshot({path:process.env.OUT+"/reset.png"});
  await p.fill("#reset-code","000000");await p.click("#check-code");await p.getByText("didn't match").waitFor();assert.equal(await p.locator("#set-form").isVisible(),false);
  await p.fill("#reset-code","123456");await p.click("#check-code");await p.locator("#pw1").waitFor();assert.equal(await p.locator("#code-form").isVisible(),false);
  await p.goto(base+"/activate?mode=reset&as=staff&reset=old");await p.getByText("expired or was already used").waitFor();
  await p.goto(base+"/activate?mode=reset&as=staff&oobCode=abc");await p.locator("#pw1").waitFor();
  if(process.env.OUT){await p.setViewportSize({width:820,height:900});await p.goto(base+"/terms.html");await p.screenshot({path:process.env.OUT+"/terms.png",fullPage:true})}
  console.log("password reset browser checks passed");
 }finally{await b.close();srv.close()}
})().catch(e=>{console.error(e);process.exit(1)});
