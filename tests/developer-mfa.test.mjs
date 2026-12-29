// Verify the real console MFA guard, with fictional in-memory records only.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {developerMfaVerified,_clearMfaCache,ORG}=await import("../lib/mfa.mjs");
test("the developer gate does not accept optional/off MFA, grace windows, forged or expired tokens",async()=>{
  const uid="console-owner-test",token="a".repeat(43),authTime=Math.floor(Date.now()/1000);
  const actor={uid,kind:"admin",role:"Administrator",authTime};
  const req={headers:{"x-edge-mfa":token}},hash=crypto.createHash("sha256").update(JSON.stringify([token])).digest("hex");
  const factor={method:"app",enrolledAt:"2026-01-01T00:00:00.000Z"};
  const session={uid,auth:String(authTime),factor:factor.enrolledAt,expires:new Date(Date.now()+60000).toISOString()};
  const policy=async(mode,app=true)=>{await store.commit([{coll:"mfaPolicy",id:ORG,fields:{mode,app:String(app),sms:"true",since:new Date().toISOString()}}]);_clearMfaCache()};
  await store.commit([{coll:"mfaFactors",id:uid,fields:factor},{coll:"mfaSessions",id:hash,fields:session}]);
  await policy("off");assert.equal(await developerMfaVerified(req,actor),false);
  await policy("optional");assert.equal(await developerMfaVerified(req,actor),false);
  await policy("required",false);assert.equal(await developerMfaVerified(req,actor),false);
  await policy("required");assert.equal(await developerMfaVerified(req,actor),true);
  assert.equal(await developerMfaVerified({headers:{}},actor),false);
  assert.equal(await developerMfaVerified(req,{...actor,kind:"staff"}),false);
  assert.equal(await developerMfaVerified(req,{...actor,authTime:authTime-1}),false);
  await store.commit([{coll:"mfaSessions",id:hash,fields:{...session,expires:new Date(Date.now()-1000).toISOString()}}]);
  assert.equal(await developerMfaVerified(req,actor),false);
});
