import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",EDGE_SMS:"",TELNYX_CLINIC_ID:"c1",TELNYX_MODE:"live",TELNYX_LIVE_APPROVED:"true",TELNYX_BRAND:"EdgeClinical EHR",TELNYX_HELP_PHONE:"+16155550100",
 TELNYX_PUBLIC_KEY:generateKeyPairSync("ed25519").publicKey.export({format:"jwk"}).x,TELNYX_MESSAGING_PROFILE_ID:randomUUID(),TELNYX_API_KEY:"dummy",TELNYX_FROM:"+16155550123"});
const sent=[];globalThis.fetch=async(url,o)=>{assert.equal(url,"https://api.telnyx.com/v2/messages");sent.push(JSON.parse(o.body));return Response.json({data:{id:randomUUID(),to:[{status:"queued"}]}})};
const {store}=await import("../lib/store.mjs"),api=await import("../lib/api.mjs"),{mfaSelfApi,mfaAdminApi,ORG}=await import("../lib/mfa.mjs"),{mockOutbox}=await import("../lib/identity.mjs");
const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:item.clinic||item.id,patient:"",data:JSON.stringify(item)}});
const pt=(id,x={})=>({id,clinic:"c1",name:"Pat "+id,phone:"615555020"+id.slice(-1),smsConsent:"Yes",...x});
await store.commit([rec("clinics",{id:"c1",name:"MedWoRx Clinic",messageName:"MedWoRx"}),rec("clinics",{id:"c2",name:"Two"}),rec("patients",pt("p1")),rec("patients",pt("p2",{smsConsentFrom:"EdgeClinical EHR"})),
 {coll:"users",id:"bob",fields:{email:"bob@x.test",kind:"staff",clinic:"c2",role:"Front desk",recordId:"bob",status:"Active"}},{coll:"users",id:"own",fields:{email:"own@x.test",kind:"admin",clinic:"",status:"Active"}},
 rec("staff",{id:"bob",clinic:"c2",name:"Bob",role:"Front desk",email:"bob@x.test"})]);
test("patient texts name EdgeClinical EHR and the clinic, and need permission that names EdgeClinical EHR",async()=>{
 const p1=await api.readRecord("patients","p1"),p2=await api.readRecord("patients","p2");
 assert.equal(api.canText(p1.item),false);assert.equal(api.canText(p2.item),true);
 await assert.rejects(api.textPatient(p1,"reminder",c=>c+": hi",{}),/agreed to texts from EdgeClinical EHR/);assert.equal(sent.length,0);
 await api.textPatient(p2,"reminder",c=>c+": reminder of your appointment.",{});assert.equal(sent.at(-1).text,"EdgeClinical EHR for MedWoRx: reminder of your appointment.");
 await api.textPatient(p2,"questionnaire",()=>"Please complete your forms.",{});assert.equal(sent.at(-1).text,"EdgeClinical EHR for MedWoRx: Please complete your forms.");
 process.env.TELNYX_BRAND="MedWoRx";assert.equal(api.canText(p1.item),true,"a clinic's own number keeps the clinic's permission");await api.textPatient(p1,"reminder",c=>c+": hi",{});assert.equal(sent.at(-1).text,"MedWoRx: hi");process.env.TELNYX_BRAND="EdgeClinical EHR";
});
const now=()=>Math.floor(Date.now()/1000),bob=()=>({uid:"bob",kind:"staff",role:"Front desk",clinic:"c2",recordId:"bob",name:"Bob",email:"bob@x.test",authTime:now(),clinics:[{clinic:"c2",recordId:"bob"}]}),own={uid:"own",kind:"admin",role:"Administrator",email:"own@x.test",authTime:now()};
const self=(action,body)=>mfaSelfApi({headers:{}},bob(),"POST",action,body),digits=()=>/: (\d{6}) is/.exec(sent.at(-1).text)[1];
const enroll=async use=>{await self("setup-start",{method:"sms",phone:"6155550177",consent:true,...(use?{textUse:use}:{})});return self("setup-confirm",{code:digits()})};
test("staff codes use the Telnyx number only when it is switched on",async()=>{
 const g=()=>mfaAdminApi(own,"GET","settings",new URLSearchParams({clinic:"c2"}));assert.equal((await g()).ready.sms,false);
 process.env.TELNYX_STAFF_CODES="true";const v=await g();assert.equal(v.ready.sms,true);
 await mfaAdminApi(own,"POST","settings",null,{clinic:"c2",mode:"optional",app:true,sms:true,expected:v.updatedAt});
 await enroll("");assert.match(sent.at(-1).text,/^EdgeClinical EHR: \d{6} is your sign-in code\./);assert.equal(sent.at(-1).to,"+16155550177");
});
const mocked=mockOutbox.length,links=async()=>store.query("resetLinks",[["email","bob@x.test"]]);
test("older texted-code users keep the plain emailed reset link",async()=>{await api.passwordReset({email:"bob@x.test",mode:"staff"});assert.equal((await links()).length,0)});
test("password reset needs the emailed link and then the texted code, once",async t=>{
 await mfaAdminApi(own,"POST","reset",null,{clinic:"c2",person:"bob",reason:"test"});const e=await enroll("sign-in and password reset");
 const clock=Date.now()+130e3;t.mock.method(Date,"now",()=>clock);
 const {createHash}=await import("node:crypto"),token="t".repeat(43);
 await api.passwordReset({email:"bob@x.test",mode:"staff"});const l=await links();assert.equal(l.length,1);assert.ok(!JSON.stringify(l).includes("oobCode"));
 const make=x=>store.commit([{coll:"resetLinks",id:createHash("sha256").update(x).digest("hex"),fields:{email:"bob@x.test",uid:"bob",exp:String(Date.now()+60e3)}}]);await make(token);
 assert.equal((await api.resetLink({token},"9")).phone.slice(-4),"0177");assert.ok(!("oobCode" in await api.resetLink({token},"9")));
 await assert.rejects(api.resetLink({token:"x".repeat(43)},"9"),{status:410});await assert.rejects(api.resetLink({token,action:"verify",code:""},"9"),{status:400});
 await api.resetLink({token,action:"send"},"9");assert.match(sent.at(-1).text,/is your password reset code\./);const c=digits();
 await assert.rejects(self("verify",{code:c}),{status:400},"a reset code can't sign in");
 await assert.rejects(api.resetLink({token,action:"verify",code:c==="000000"?"111111":"000000"},"9"),{status:400});
 assert.ok((await api.resetLink({token,action:"verify",code:c},"9")).oobCode);await assert.rejects(api.resetLink({token,action:"verify",code:c},"9"),{status:410});
 const two="u".repeat(43);await make(two);assert.ok((await api.resetLink({token:two,action:"verify",code:e.codes[0]},"9")).oobCode,"a recovery code works for a lost phone");
 const three="v".repeat(43);await make(three);const r=[];for(let i=0;i<9;i++)r.push(await api.resetLink({token:three,action:"verify",code:"999999"},"9").catch(x=>x.status));assert.ok(r.includes(429));
});
test("website, consent boxes and campaign say the same thing",()=>{
 const r=f=>readFileSync(new URL("../dist/"+f,import.meta.url),"utf8");
 assert.match(r("terms.html"),/EdgeClinical EHR Patient Texts/);assert.match(r("terms.html"),/resetting a password/);assert.match(r("privacy.html"),/password reset code/);
 assert.match(r("edge-mfa.js"),/sign-in and password reset codes by text from EdgeClinical EHR/);assert.equal(r("book.html").split("by text from EdgeClinical EHR for this clinic").length,3);
 assert.match(r("workspace.html"),/\[\[check:sms_opt_in\|[^\]]*from EdgeClinical EHR/);
});
