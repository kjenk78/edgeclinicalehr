import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.EDGE_SMS="mock";
const {store}=await import("../lib/store.mjs"),{smsOutbox}=await import("../lib/sms.mjs");
const {mfaCheck,mfaSelfApi,mfaAdminApi,totpCode,ORG,_clearMfaCache}=await import("../lib/mfa.mjs");
const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:item.clinic||item.id,patient:"",data:JSON.stringify(item)}});
const user=(uid,email,kind,clinic="")=>({coll:"users",id:uid,fields:{email,kind,clinic,recordId:uid,status:"Active"}});
await store.commit([rec("clinics",{id:"c1",name:"One"}),rec("clinics",{id:"c2",name:"Two"}),
 ...[["ann","Clinician","c1"],["bob","Front desk","c1"],["sue","Subadministrator","c1"],["sam","Subadministrator","c1"],["eve","Clinician","c2"],["max","Clinician","c1"]].flatMap(([n,role,clinic])=>[rec("staff",{id:n,clinic,name:n,role,email:n+"@x.test"}),user(n,n+"@x.test","staff",clinic)]),
 user("own","own@x.test","admin"),user("ad2","ad2@x.test","admin"),{coll:"clinicAccess",id:"m",fields:{email:"max@x.test",clinic:"c2",recordId:"max2",status:"Active"}}]);
const now=()=>Math.floor(Date.now()/1000);
const staff=(uid,role,clinic="c1",x={})=>({uid,kind:"staff",role,clinic,recordId:uid,name:uid,email:uid+"@x.test",authTime:now(),clinics:[{clinic,recordId:uid}],...x});
const own={uid:"own",kind:"admin",role:"Administrator",email:"own@x.test",authTime:now()},ad2={...own,uid:"ad2",email:"ad2@x.test"};
const ann=staff("ann","Clinician"),bob=staff("bob","Front desk"),sue=staff("sue","Subadministrator");
const req=t=>({headers:t?{"x-edge-mfa":t}:{}}),self=(me,action,body={},t="")=>mfaSelfApi(req(t),me,"POST",action,body);
const get=(me,clinic)=>mfaAdminApi(me,"GET","settings",new URLSearchParams({clinic}));
const set=async(me,clinic,mode,app=true,sms=true)=>mfaAdminApi(me,"POST","settings",null,{clinic,mode,app,sms,expected:(await get(me.kind==="admin"?me:own,clinic)).updatedAt});
const step=()=>Math.floor(Date.now()/30e3),lastText=()=>/: (\d{6}) /.exec(smsOutbox.at(-1).body)[1];
async function app(me,t=""){const s=await self(me,"setup-start",{method:"app"},t);return {secret:s.secret,uri:s.uri,...await self(me,"setup-confirm",{code:totpCode(s.secret,step()-1)},t)}}
test("authenticator codes follow the published RFC 6238 values",()=>{
 const k="GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";for(const [t,c] of [[59,"287082"],[1111111109,"081804"],[1234567890,"005924"],[20000000000,"353130"]])assert.equal(totpCode(k,Math.floor(t/30)),c);
});
test("nothing changes until a clinic turns it on, and patients are never asked",async()=>{
 assert.equal(await mfaCheck(req(),ann),null);await assert.rejects(self(ann,"setup-start",{method:"app"}),{status:409});
 await set(own,"c1","required");assert.equal(await mfaCheck(req(),{uid:"p",kind:"patient",clinic:"c1"}),null);assert.equal(await mfaCheck(req(),staff("eve","Clinician","c2")),null);await set(own,"c1","off");
});
test("optional leaves a password sign-in working until the person sets it up; then a code is always needed",async()=>{
 await set(own,"c1","optional");assert.equal(await mfaCheck(req(),ann),null);
 await assert.rejects(self({...ann,authTime:now()-3600},"setup-start",{method:"app"}),{status:403},"an old sign-in can't attach a phone");
 const a=await app(ann);assert.equal(a.codes.length,10);assert.match(a.uri,/^otpauth:/);
 const err=await mfaCheck(req(),ann);assert.equal(err.status,403);assert.equal(err.mfa.state,"verify");assert.equal(await mfaCheck(req(a.session),ann),null);
 // The session value works only for the same person and the same password sign-in.
 assert.ok(await mfaCheck(req(a.session),{...ann,authTime:ann.authTime+1}));assert.ok(await mfaCheck(req("A".repeat(43)),ann));
 // A code works once, a wrong one never, and changing anything needs a passed step.
 const next={...ann,authTime:now()+5},code=totpCode(a.secret,step());await assert.rejects(self(next,"verify",{code:"000000"===code?"111111":"000000"}),{status:400});
 for(const x of ["setup-start","remove","codes"])await assert.rejects(self(next,x,{method:"app"}),{status:403});
 const v=await self(next,"verify",{code});assert.equal(await mfaCheck(req(v.session),next),null);await assert.rejects(self({...next,authTime:now()+6},"verify",{code}),{status:400});
 const rc=await self(next,"verify",{code:a.codes[0].toLowerCase()});assert.equal(rc.codesLeft,9);await assert.rejects(self(next,"verify",{code:a.codes[0]}),{status:400});
 const raw=await store.get("mfaFactors","ann");assert.ok(!JSON.stringify(raw).includes(a.secret)&&!JSON.stringify(raw).includes(a.codes[1]),"secret and recovery codes aren't stored readable");
});
test("texted codes: US mobiles only, one use, newest only, and sending is limited",async()=>{
 await assert.rejects(self(bob,"setup-start",{method:"sms",phone:"12"}),{status:400});
 await assert.rejects(self(bob,"setup-start",{method:"sms",phone:"6155550123"}),{status:400},"no text without the consent box");
 await self(bob,"setup-start",{method:"sms",phone:"(615) 555-0123",consent:true});const first=lastText();await self(bob,"setup-start",{method:"sms",phone:"6155550123",consent:true});const second=lastText();
 if(first!==second)await assert.rejects(self(bob,"setup-confirm",{code:first}),{status:400});const b=await self(bob,"setup-confirm",{code:second});assert.ok(b.session);
 const again={...bob,authTime:now()+9};assert.equal((await mfaCheck(req(),again)).mfa.phone.slice(-4),"0123");await self(again,"send");const c=lastText();
 const both=await Promise.allSettled([self(again,"verify",{code:c}),self(again,"verify",{code:c})]);assert.equal(both.filter(x=>x.status==="fulfilled").length,1,"the same code can't be used twice at once");
 await self(again,"send");await self(again,"send");await assert.rejects(self(again,"send"),{status:429});
});
test("guessing is stopped even when many guesses arrive together",async()=>{
 const m=staff("max","Clinician"),a=await app(m),bad={...m,authTime:now()+3};const r=await Promise.allSettled(Array.from({length:20},()=>self(bad,"verify",{code:"no-such-code"})));
 assert.ok(r.filter(x=>x.reason?.status===400).length<=7);assert.ok(r.some(x=>x.reason?.status===429));await assert.rejects(self(bad,"verify",{code:a.codes[0]}),{status:429});
});
test("subadministrators manage only their own clinic and can't touch each other or shared staff",async()=>{
 await assert.rejects(get(ann,"c1"),{status:403});await assert.rejects(get(sue,"c2"),{status:404});await assert.rejects(get(sue,ORG),{status:404});
 const v=await set(sue,"c1","optional",true,false);assert.equal(v.sms,false);const by=n=>v.people.find(p=>p.id===n);
 assert.equal(by("bob").mayReset,true);assert.equal(by("max").mayReset,false,"also works at another clinic");assert.ok(!JSON.stringify(v).includes("6155550123"));
 await assert.rejects(mfaAdminApi(sue,"POST","settings",null,{clinic:"c1",mode:"off",app:true,sms:true,expected:"old"}),{status:409});
 await assert.rejects(mfaAdminApi(sue,"POST","reset",null,{clinic:"c1",person:"bob",reason:""}),{status:400});await assert.rejects(mfaAdminApi(sue,"POST","reset",null,{clinic:"c1",person:"max",reason:"Lost phone"}),{status:403});await assert.rejects(mfaAdminApi(sue,"POST","reset",null,{clinic:"c1",person:"eve",reason:"Lost phone"}),{status:404});
 await mfaAdminApi(sue,"POST","reset",null,{clinic:"c1",person:"bob",reason:"Lost phone"});assert.equal(await mfaCheck(req(),bob),null);
 const log=(await store.query("records",[["coll","audit"],["clinic","c1"]])).map(r=>JSON.parse(r.data).msg);assert.ok(log.some(m=>/reset for bob by sue: Lost phone/.test(m)));
});
test("required: next sign-in must set it up, people mid-day finish, strictest clinic wins",async()=>{
 await set(own,"c1","required",true,false);const later={...bob,authTime:now()+30},err=await mfaCheck(req(),later);assert.equal(err.mfa.state,"setup");assert.deepEqual(err.mfa.methods,{app:true,sms:false});
 assert.equal(await mfaCheck(req(),{...bob,authTime:now()-3600}),null);const a=await app(later);assert.equal(await mfaCheck(req(a.session),later),null);await assert.rejects(self(later,"remove",{},a.session),{status:409});
 assert.equal((await mfaCheck(req(),staff("eve","Clinician","c2",{authTime:now()+30,clinics:[{clinic:"c2"},{clinic:"c1"}]}))).mfa.state,"setup");
});
test("an administrator can't require it before their own works, and can reset another administrator but not themselves",async()=>{
 await assert.rejects(set(own,ORG,"required"),{status:400});await set(own,ORG,"optional");const a=await app(own);await set(own,ORG,"required");assert.equal(await mfaCheck(req(a.session),own),null);
 await assert.rejects(mfaAdminApi(own,"POST","reset",null,{clinic:ORG,person:"own",reason:"Lost phone"}),{status:403});
 const b=await app({...ad2,authTime:now()+30});assert.ok(b.session);await mfaAdminApi(own,"POST","reset",null,{clinic:ORG,person:"ad2",reason:"Lost phone"});assert.equal((await mfaCheck(req(b.session),{...ad2,authTime:now()+30})).mfa.state,"setup");
 _clearMfaCache();
});
