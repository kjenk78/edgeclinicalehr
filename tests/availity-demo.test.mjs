import { test } from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";
process.env.EDGE_AUTH="mock";
const {createAvailityDemoClient,demoConfiguration,demoScenarios}=await import("../lib/availity-demo.mjs");
const {clearinghouseWorkspaceApi:api}=await import("../lib/clearinghouse-workspace-api.mjs");
const {insuranceSettingsApi}=await import("../lib/insurance-settings.mjs");
const {store}=await import("../lib/store.mjs");
const env={EDGE_AVAILITY_DEMO_ENABLED:"1",EDGE_AVAILITY_DEMO_CLIENT_ID:"FAKE_CLIENT",EDGE_AVAILITY_DEMO_CLIENT_SECRET:"FAKE_SECRET"};
const scopes="healthcare-hipaa-transactions-demo healthcare-hipaa-transactions-demo-demo";
const json=(body,status=200,confirmed=true)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json",...(confirmed?{"X-Api-Mock-Response":"true"}:{})}});
const fakeToken=()=>json({access_token:"fake-token",token_type:"bearer",expires_in:300,scope:scopes});
const coverage={statusCode:"4",patient:{firstName:"DO_NOT_RETURN",ssn:"FAKE_SSN"},id:"PRIVATE_RECORD",plans:[{statusCode:"1",benefits:[{amounts:{coPayment:{inNetwork:[{amount:"25.00",units:"USD",memberIdentificationNumber:"DO_NOT_RETURN"}]},deductibles:{inNetwork:[{total:500,remaining:0,units:"USD"}]}}}]}]};
function harness(response=()=>json(coverage),overrides={}){
 let time=Date.UTC(2026,0,1),calls=[];
 const client=createAvailityDemoClient({env,now:()=>time,fetchImpl:async(url,req)=>{
  calls.push({url,req});
  if(url.endsWith("/token"))return fakeToken();
  return response(url,req);
 },...overrides});
 return {client,calls,advance:(ms=2000)=>{time+=ms;}};
}
test("disabled by default and rejects unknown or prototype scenarios with no network",async()=>{
 assert.deepEqual(demoConfiguration({}),{enabled:false,configured:false,available:false});
 const h=harness(undefined,{env:{...env,EDGE_AVAILITY_DEMO_ENABLED:"0"}});
 await assert.rejects(h.client.run("coverage-complete"),/disabled/);
 await assert.rejects(h.client.run("__proto__"),/allowlisted/);
 await assert.rejects(h.client.run({patient:"test"}),/allowlisted/);
 assert.equal(h.calls.length,0);
});
test("exact approved scopes, pinned URLs, no redirects; fixed synthetic payload and no secret/identifier returned",async()=>{
 const h=harness();
 const r=await h.client.run("coverage-complete");
 assert.equal(r.passed,true);assert.equal(r.mockConfirmed,true);assert.equal(r.summary.planCount,1);
 assert.deepEqual(r.summary.benefits.map(x=>[x.type,x.amount,x.total,x.remaining]),[["Copayment",25,null,null],["Deductible",null,500,0]]);
 assert.equal(r.actualClaimSent,false);assert.equal(r.actualPaymentPosted,false);
 assert.equal(h.calls.length,2);
 const [token,vendor]=h.calls;
 assert.equal(token.url,"https://api.availity.com/v1/token");
 assert.equal(token.req.body.get("scope"),scopes);
 assert.equal(token.req.body.get("grant_type"),"client_credentials");
 assert.equal(token.req.body.get("client_secret"),"FAKE_SECRET");
 assert.equal(vendor.url,"https://api.availity.com/v1/coverages");
 assert.equal(vendor.req.method,"POST");
 assert.equal(vendor.req.headers["X-Api-Mock-Scenario-ID"],"Coverages-Complete-i");
 assert.equal(vendor.req.headers["X-Api-Mock-Response"],"true");
 assert.equal(vendor.req.headers.Authorization,"Bearer fake-token");
 assert.equal(vendor.req.body.get("memberId"),"DEMO-MEMBER");
 assert.ok(h.calls.every(c=>c.req.redirect==="error"&&c.req.signal instanceof AbortSignal));
 for(const secret of ["FAKE_SECRET","FAKE_CLIENT","fake-token","DO_NOT_RETURN","FAKE_SSN","PRIVATE_RECORD"])assert.equal(JSON.stringify(r).includes(secret),false);
 h.advance();
 await h.client.run("coverage-complete");
 assert.equal(h.calls.filter(c=>c.url.endsWith("/token")).length,1);
 h.advance(300000);
 await h.client.run("coverage-complete");
 assert.equal(h.calls.filter(c=>c.url.endsWith("/token")).length,2);
});
test("all documented eligibility mock scenarios and response codes",async()=>{
 const cases=[["coverage-provider-error","Coverages-PayerError1-i",200],["coverage-member-error","Coverages-PayerError2-i",200],["coverage-pending","Coverages-InProgress-i",202],["coverage-retry","Coverages-Retrying-i",202],["coverage-validation","Coverages-RequestError1-i",400],["coverage-validation-2","Coverages-RequestError2-i",400]];
 for(const [key,mock,status] of cases){
  const h=harness(()=>json({statusCode:status===200?"2":"1",validationMessages:[{errorMessage:"PRIVATE"}]},status));
  const r=await h.client.run(key);
  assert.equal(r.passed,true);assert.equal(r.expectedHttpStatus,status);assert.equal(r.httpStatus,status);
  assert.equal(h.calls[1].req.headers["X-Api-Mock-Scenario-ID"],mock);
  assert.equal(JSON.stringify(r).includes("PRIVATE"),false);
  assert.equal(h.calls.length,2,"no automatic retry or polling");
 }
});
test("non-mock response discarded; HTTP mismatch and malformed success rejected",async()=>{
 let h=harness(()=>json(coverage,200,false));
 const r=await h.client.run("coverage-complete");
 assert.equal(r.passed,false);assert.equal(r.mockConfirmed,false);assert.equal(r.summary,null);
 h=harness(()=>json({statusCode:"4"},202));
 assert.equal((await h.client.run("coverage-complete")).passed,false);
 h=harness(()=>json({unrelated:"value"}));
 assert.equal((await h.client.run("coverage-complete")).passed,false);
 h=harness(()=>new Response("not json",{status:200,headers:{"X-Api-Mock-Response":"true"}}));
 await assert.rejects(h.client.run("coverage-complete"),/valid JSON/);
 h=harness(()=>new Response("x".repeat(600000),{status:200,headers:{"X-Api-Mock-Response":"true"}}));
 await assert.rejects(h.client.run("coverage-complete"),/size limit/);
});
test("token error, scope rejection, network failure are safe; no vendor call on auth failure",async()=>{
 for(const res of [
  ()=>json({error:"PRIVATE_SECRET"},401),
  ()=>json({access_token:"bad-token",token_type:"bearer",scope:"hipaa"}),
  ()=>json({access_token:"bad-token",token_type:"bearer",scope:scopes+" extra"}),
  ()=>json({access_token:"bad\r\nvalue",token_type:"bearer",scope:scopes})
 ]){
  let calls=0;
  const h=harness(undefined,{fetchImpl:async()=>{calls++;return res();}});
  await assert.rejects(h.client.run("coverage-complete"),e=>!e.message.includes("PRIVATE_SECRET")&&/authentication|bearer|scope/i.test(e.message));
  assert.equal(calls,1);
 }
 const h=harness(undefined,{fetchImpl:async()=>{throw Error("PRIVATE_SECRET");}});
 await assert.rejects(h.client.run("coverage-complete"),e=>!e.message.includes("PRIVATE_SECRET")&&/unreachable/.test(e.message));
});
test("claim-status and payer probes and cost-estimate use fixed documented paths without submitting claims",async()=>{
 const h=harness((url,req)=>url.includes("claim-statuses")?json({claimStatuses:[{claimControlNumber:"PRIVATE"}]}):url.includes("availity-payer-list")?json([{payerId:"PRIVATE"}]):json({statusCode:"4",claimInformation:{serviceLines:[{}]} }));
 let r=await h.client.run("claim-status");assert.equal(r.passed,true);assert.equal(r.documentedScenario,false);assert.equal(r.summary.claimCount,1);assert.equal(h.calls[1].req.headers["X-HTTP-Method-Override"],"GET");
 h.advance();r=await h.client.run("payer-list");assert.equal(r.passed,true);assert.equal(r.summary.payerCount,1);assert.equal(h.calls.at(-1).req.method,"GET");
 h.advance();r=await h.client.run("cost-estimate");assert.equal(r.passed,true);assert.equal(r.documentedScenario,true);assert.equal(h.calls.at(-1).url,"https://api.availity.com/v1/professional-claims/123");assert.equal(h.calls.at(-1).req.method,"GET");assert.equal(h.calls.at(-1).req.headers["X-Api-Mock-Scenario-ID"],"CCEP-Success-i");
 assert.equal(JSON.stringify(r).includes("PRIVATE"),false);
 assert.ok(demoScenarios.length>=10);
});
test("local throttling and in-flight prevention",async()=>{
 let release;
 const h=harness(()=>new Promise(resolve=>{release=()=>resolve(json(coverage));}));
 const first=h.client.run("coverage-complete");
 await assert.rejects(h.client.run("coverage-complete"),/limit/);
 while(!release)await new Promise(r=>setImmediate(r));
 release();await first;
 await assert.rejects(h.client.run("coverage-complete"),/limit/);
 assert.equal(h.calls.length,2);
});
test("workspace authorizes org admin, selected Availity clinic, strict fields; audits without patient, claim or ledger writes",async()=>{
 const c="DEMO-CLINIC",other="OTHER",owner={kind:"admin",role:"Administrator",uid:"owner"},billing={kind:"staff",role:"Billing",uid:"staff",clinic:c};
 const rec=(id,access)=>({coll:"records",id:"clinics__"+id,fields:{coll:"clinics",clinic:id,data:JSON.stringify({id,name:id,access})}});
 await store.commit([rec(c),rec(other,{status:"Suspended"})]);
 const h=harness();
 const post=(body,me=owner,client=h.client)=>api(me,"POST","availity-demo",null,{clinic:c,...body},client);
 const get=(me=owner)=>api(me,"GET","overview",new URLSearchParams({clinic:c}),null,h.client);
 await assert.rejects(post({scenario:"coverage-complete"}),/select availity/i);
 await insuranceSettingsApi(owner,"POST",null,{clinic:c,vendor:"availity"});
 assert.equal((await get()).availityDemo.available,true);
 assert.equal((await get(billing)).availityDemo.canRun,false);
 await assert.rejects(post({scenario:"coverage-complete"},billing),/administrator/);
 await assert.rejects(post({scenario:"coverage-complete",patient:"P"}),/fields/);
 await assert.rejects(post({scenario:"coverage-complete",clinic:other}),/suspended/);
 await assert.rejects(post({scenario:"coverage-complete"},owner,harness(undefined,{env:{}}).client),/disabled/);
 assert.equal(h.calls.length,0);
 const before=await store.query("records",[]);
 const result=await post({scenario:"coverage-complete"});assert.equal(result.passed,true);
 assert.deepEqual(await store.query("records",[]),before);
 assert.deepEqual(await store.query("clearinghouseLocalHolds",[]),[]);
 const audits=await store.query("clearinghouseLocalAudit",[["clinic",c]]);
 assert.equal(audits.filter(a=>a.event.startsWith("Availity")).length,2);
 assert.ok(audits.every(a=>!JSON.stringify(a).includes("FAKE_SECRET")));
 assert.equal((await get()).liveActivationAvailable,false);
});
test("eligibility replies arrive in a coverages list; only one well-formed entry passes and identifiers stay out",async()=>{
 // Field layout observed from the approved Demo product on 2026-12-26; all values here are invented.
 const list=(...coverages)=>({totalCount:coverages.length,count:coverages.length,offset:0,limit:50,links:{self:{href:"PRIVATE_LINK"}},coverages});
 const entry=(statusCode,extra={})=>({id:"PRIVATE_ID",customerId:"PRIVATE_CUSTOMER",controlNumber:"PRIVATE_CONTROL",status:"PRIVATE_STATUS",statusCode,validationMessages:[],subscriber:{memberId:"PRIVATE_MEMBER"},patient:{firstName:"PRIVATE_NAME",birthDate:"PRIVATE_DOB"},payer:{name:"PRIVATE_PAYER"},...extra});
 let h=harness(()=>json(list(entry("4",{plans:[{status:"PRIVATE",statusCode:"1"}]}))));
 let r=await h.client.run("coverage-complete");
 assert.equal(r.passed,true);assert.equal(r.summary.statusCode,"4");assert.equal(r.summary.planCount,1);assert.deepEqual(r.summary.planStatusCodes,["1"]);
 assert.equal(JSON.stringify(r).includes("PRIVATE"),false);
 for(const scenario of ["coverage-provider-error","coverage-member-error"]){
  h=harness(()=>json(list(entry("19",{validationMessages:[{code:"43",errorMessage:"PRIVATE_ERROR"}]}))));
  r=await h.client.run(scenario);
  assert.equal(r.passed,true);assert.equal(r.summary.validationCount,1);assert.equal(r.summary.planCount,0);assert.equal(JSON.stringify(r).includes("PRIVATE"),false);
 }
 for(const body of [list(),list(entry("4"),entry("4")),{coverages:"text"},{coverages:[null]},list({unrelated:true})]){
  h=harness(()=>json(body));assert.equal((await h.client.run("coverage-complete")).passed,false);
 }
 // A 200 is still not the documented 202 for the retry scenario, and an unconfirmed reply never passes.
 h=harness(()=>json(list(entry("R1"))));r=await h.client.run("coverage-retry");assert.equal(r.passed,false);assert.equal(r.summary.statusCode,"R1");
 h=harness(()=>json(list(entry("4")),200,false));assert.equal((await h.client.run("coverage-complete")).passed,false);
});
