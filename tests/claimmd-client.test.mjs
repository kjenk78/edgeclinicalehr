import {test} from "node:test";
import assert from "node:assert/strict";
import {createClaimMdTestClient,ClaimMdError} from "../lib/claimmd-client.mjs";
const sample={ins_name_l:"Fictional",ins_name_f:"Test",payerid:"TEST",pat_rel:"18",fdos:"20261227",prov_npi:"1111111112",prov_taxid:"741111111"};
const json=data=>new Response(JSON.stringify(data),{headers:{"Content-Type":"application/json"}});
test("test account gate and no arbitrary endpoints or real-EHR entry point",()=>{
 assert.throws(()=>createClaimMdTestClient({accountKey:"test"}),{code:"disabled"});
 assert.throws(()=>createClaimMdTestClient({testAccountConfirmed:true}),{code:"disabled"});
 const c=createClaimMdTestClient({testAccountConfirmed:true,accountKey:"test",fetchImpl:()=>{throw Error("must not run")}});
 assert.throws(()=>c.eligibility({...sample,AccountKey:"wrong"}),{code:"input"});
 assert.throws(()=>c.eligibility({...sample,pat_rel:"G8"}),{code:"input"});
 assert.throws(()=>c.payerList("https://evil.invalid"),{code:"input"});
 assert.throws(()=>c.uploadFixture({filename:"actual.837",bytes:new Uint8Array([1]),fictionalConfirmed:true}),{code:"input"});
 assert.throws(()=>c.uploadFixture({filename:"fictional-test.837",bytes:new Uint8Array([1])}),{code:"input"});
});
test("official API paths, encodings, account isolation, status/ERA cursors, and synthetic upload",async()=>{
 const requests=[];
 const mock=async(url,r)=>{requests.push({url,r});assert.equal(r.redirect,"error");assert.equal(r.method,"POST");assert.equal(r.headers.Accept,"application/json");return json({ok:true});};
 const c=createClaimMdTestClient({testAccountConfirmed:true,accountKey:"TEST-A",fetchImpl:mock});
 await c.payerList("TEST");
 await c.eligibility(sample);
 await c.uploadFixture({filename:"fictional-test.837",bytes:new TextEncoder().encode("SYNTHETIC FIXTURE"),fictionalConfirmed:true});
 await c.responses("90071992547409931234");await c.eraList("42",2);await c.era835("12");await c.eraData("13");
 assert.deepEqual(requests.map(x=>x.url),["payerlist","eligdata","upload","response","eralist","era835","eradata"].map(x=>"https://svc.claim.md/services/"+x+"/"));
 for(const {r} of requests)assert.equal(r.body.get("AccountKey"),"TEST-A");
 assert.equal(requests[2].r.body.get("Filename"),"fictional-test.837");assert.equal(await requests[2].r.body.get("File").text(),"SYNTHETIC FIXTURE");
 assert.equal(requests[3].r.body.get("ResponseID"),"90071992547409931234");
 assert.equal(requests[4].r.body.get("ERAID"),"42");assert.equal(requests[4].r.body.get("Page"),"2");assert.equal(requests[4].r.body.get("NewOnly"),"0");
 const b=createClaimMdTestClient({testAccountConfirmed:true,accountKey:"TEST-B",fetchImpl:mock});await b.responses();
 assert.equal(requests.at(-1).r.body.get("AccountKey"),"TEST-B");assert.equal(requests.at(-1).r.body.get("ResponseID"),"0");
});
test("upstream error, malformed response, redirect or timeout cannot disclose keys or auto-retry",async()=>{
 for(const [result,code] of [[()=>json({error:"secret test PHI"}),"vendor"],[()=>new Response("private upstream text"),"response"],[()=>new Response("private",{status:429}),"rate-limit"],[()=>{throw new Error("test key");},"network"]]){
 let n=0;const c=createClaimMdTestClient({testAccountConfirmed:true,accountKey:"test key",fetchImpl:async()=>{n++;return result();}});
 await assert.rejects(c.uploadFixture({filename:"fictional-test.837",bytes:new Uint8Array([1]),fictionalConfirmed:true}),e=>e instanceof ClaimMdError&&e.code===code&&!/secret|private|test key/.test(e.message));assert.equal(n,1);
 }
});

test("clinic-specific external smoke configuration and summaries cannot leak test account data",async()=>{
 const {createClaimMdDemo,claimmdSecretStem}=await import("../lib/claimmd-demo.mjs");
 const end=claimmdSecretStem("clinic-A").slice(8).toUpperCase(),env={};
 const key="EDGE_CLAIMMD_TEST_ACCOUNT_KEY_"+end,confirm="EDGE_CLAIMMD_TEST_CONFIRMED_"+end,payer="EDGE_CLAIMMD_TEST_PAYER_ID_"+end;
 env[key]="FICTIONAL-SECRET";env[confirm]="1";env[payer]="TEST";
 let clock=Date.UTC(2026,11,27),calls=0;
 const demo=createClaimMdDemo({env,now:()=>clock,fetchImpl:async(url,r)=>{calls++;assert.equal(r.body.get("AccountKey"),"FICTIONAL-SECRET");assert.equal(r.body.get("payerid"),"TEST");return json(url.endsWith("/payerlist/")?{payer:[{payerid:"TEST",payer_name:"PRIVATE"}]}:{elig:{name:"PRIVATE",benefit:[{}]}});}});
 assert.equal(demo.config("clinic-A").available,true);assert.equal(demo.config("clinic-B").available,false);
 await assert.rejects(demo.run("clinic-B","payer-list"),/unavailable/);
 const a=await demo.run("clinic-A","payer-list");assert.equal(a.passed,true);assert.equal(a.count,1);assert.ok(!JSON.stringify(a).includes("PRIVATE"));assert.ok(!JSON.stringify(a).includes("SECRET"));
 await assert.rejects(demo.run("clinic-A","eligibility"),/Wait five seconds/);clock+=6000;
 const b=await demo.run("clinic-A","eligibility");assert.equal(b.passed,true);assert.equal(calls,2);assert.equal(b.actualClaimSent,false);
});
