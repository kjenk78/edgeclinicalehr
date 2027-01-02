// Exercise the actual authenticated HTTP routing with only in-memory fixtures.
import {test} from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {createServer} from "node:net";
const server=createServer();server.listen(0,"127.0.0.1");await once(server,"listening");const port=server.address().port;await new Promise(r=>server.close(r));
const base="http://127.0.0.1:"+port;
test("real server exposes private setup, rejects unauthorized writes, verifies fixture without chart changes",async t=>{
 const email="radiology-http@example.invalid";
 const child=spawn(process.execPath,["server.mjs"],{env:{...process.env,EDGE_AUTH:"mock",EDGE_STORE:"memory",OWNER_EMAIL:email,PORT:String(port)},stdio:["ignore","pipe","pipe"]});
 let logs="";child.stdout.on("data",x=>logs+=x);child.stderr.on("data",x=>logs+=x);
 t.after(async()=>{if(child.exitCode===null){child.kill();await once(child,"exit")}});
 let ready=false;for(let i=0;i<80;i++){
  if(child.exitCode!==null)break;
  try{if((await fetch(base+"/health")).ok){ready=true;break}}catch{}
  await new Promise(r=>setTimeout(r,100));
 }
 assert.ok(ready,logs);
 const headers={Authorization:"Bearer mock:"+email,"Content-Type":"application/json"};
 const call=(path,body,auth=headers)=>fetch(base+path,{headers:auth,...(body?{method:"POST",body:JSON.stringify(body)}:{})});
 const unauth=await call("/api/radiology-setup?clinic=fake",undefined,{});assert.equal(unauth.ok,false);
 const app=await fetch(base+"/app");assert.ok(app.ok);const html=await app.text();assert.ok(html.includes("data-radiology-setup"));assert.ok(html.includes('/edge-radiology.js'));
 const asset=await fetch(base+"/edge-radiology.js");assert.ok(asset.ok);assert.ok((await asset.text()).includes("Run synthetic interface test"));
 const dbRes=await call("/api/session");assert.ok(dbRes.ok,await dbRes.clone().text());const db=await dbRes.json();const clinic=db.clinics?.[0]?.id||db.db?.clinics?.[0]?.id;assert.ok(clinic);
 const route="/api/radiology-setup?clinic="+encodeURIComponent(clinic);
 const initial=await call(route);assert.equal(initial.status,200);const before=await initial.json();assert.equal(before.enabled,false);assert.equal(before.liveConnectionAvailable,false);
 const config={clinic,expected:before.version,vendor:"radnet-deephealth",enabled:true,accountId:"SYNTHETIC-ACCOUNT",vendorId:"",sendingApplication:"",sendingFacility:"",receivingApplication:"",receivingFacility:"",stage:"Request submitted",otherName:""};
 const unauthorized=await call("/api/radiology-setup",config,{Authorization:"Bearer mock:unknown@example.invalid","Content-Type":"application/json"});assert.equal(unauthorized.ok,false);
 const extra=await call("/api/radiology-setup",{...config,secret:"never"});assert.equal(extra.status,400);
 const result=await call("/api/radiology-setup",config);assert.equal(result.status,200);const saved=await result.json();assert.equal(saved.enabled,true);assert.equal(saved.liveConnectionAvailable,false);
 const testRes=await call("/api/radiology-setup/test",{clinic});assert.equal(testRes.status,200);assert.equal((await testRes.json()).passed,true);
 const after=await call("/api/session");assert.ok(after.ok);assert.ok(!(await after.text()).includes("SYNTHETIC-ACCOUNT"));
 const off=await call("/api/radiology-setup",{...config,enabled:false,expected:saved.version});assert.equal(off.status,200);
 assert.equal((await call("/api/radiology-setup/test",{clinic})).status,409);
 const lab=await call("/api/labcorp-setup?clinic="+encodeURIComponent(clinic));assert.equal(lab.status,200);assert.equal((await lab.json()).liveConnectionAvailable,false);
});
