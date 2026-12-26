import {test} from "node:test";
import assert from "node:assert/strict";
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"net-owner@example.invalid"});
const {store}=await import("../lib/store.mjs"),api=await import("../lib/api.mjs"),{clientAddress,cleanRule,matches,suggested,networkAllows,requireNetwork,clinicNetworkApi}=await import("../lib/clinic-network.mjs");
const row=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:x.clinic||x.id,patient:"",data:JSON.stringify(x)}});
await store.commit([row("clinics",{id:"n1",name:"One"}),row("clinics",{id:"n2",name:"Two"}),row("staff",{id:"s1",clinic:"n1",name:"Fictional Nurse",role:"Nurse",access:{status:"Active"}}),row("staff",{id:"s2",clinic:"n2",name:"Fictional Nurse",role:"Nurse",access:{status:"Active"}})]);
const owner={kind:"admin",role:"Administrator",uid:"o"},sub={kind:"staff",role:"Subadministrator",uid:"sa",clinic:"n1",name:"Sub"},nurse={kind:"staff",role:"Nurse",uid:"nu",clinic:"n1",name:"Fictional Nurse"};
const OFFICE="203.0.113.25",HOME="198.51.100.7";
const get=(me,clinic="n1",ip=OFFICE)=>clinicNetworkApi(me,"GET",new URLSearchParams({clinic}),null,ip),post=async(me,body,ip=OFFICE,clinic="n1")=>clinicNetworkApi(me,"POST",null,{clinic,expected:(await get(owner,clinic)).updatedAt,...body},ip);
test("the address comes from Google's entry, never from what a caller writes",()=>{
  const at=(h,r="")=>clientAddress({headers:h?{"x-forwarded-for":h}:{},socket:{remoteAddress:r}});
  assert.equal(at("203.0.113.25, 198.51.100.7"),HOME);assert.equal(at("203.0.113.25,198.51.100.7, 2001:DB8::1"),"2001:DB8::1");assert.equal(at("::ffff:203.0.113.25"),OFFICE);assert.equal(at("203.0.113.25, junk"),"");assert.equal(at("","::ffff:127.0.0.1"),"127.0.0.1");
  process.env.K_SERVICE="x";assert.equal(at("","203.0.113.25"),"");delete process.env.K_SERVICE;
});
test("addresses and ranges are checked",()=>{
  assert.deepEqual(cleanRule({address:" 203.0.113.25 ",label:"Front\n office"}),{address:OFFICE,label:"Front office"});assert.equal(cleanRule({address:"203.0.113.0/24"}).address,"203.0.113.0/24");assert.equal(cleanRule({address:"2001:DB8:1:2::/64"}).address,"2001:db8:1:2::/64");
  for(const a of ["","office","203.0.113","203.0.113.256","203.0.113.25/33","203.0.113.25/x","203.0.113.0/24/1","0.0.0.0/0","203.0.0.0/8","::/0","2001::/16","192.168.1.5","10.0.0.1","172.20.1.1","127.0.0.1","fe80::1","fd00::1","::1"])assert.throws(()=>cleanRule({address:a}),{status:400},a);
  const r=[{address:"203.0.113.0/24"},{address:"2001:db8:1:2::/64"},{address:HOME}];
  for(const ip of [OFFICE,HOME,"2001:db8:1:2:aaaa::9"])assert.equal(matches(r,ip),true,ip);for(const ip of ["203.0.114.1","198.51.100.8","2001:db8:1:3::1","","unknown"])assert.equal(matches(r,ip),false,ip);
  assert.equal(suggested("2001:db8:1:2:3:4:5:6"),"2001:db8:1:2::/64");assert.equal(suggested("2001:db8::5"),"2001:db8:0:0::/64");assert.equal(matches([cleanRule({address:suggested("2001:db8::5")})],"2001:db8::9"),true);assert.equal(suggested(OFFICE),OFFICE);
});
test("only administrators and the clinic's own subadministrator manage it, and nobody locks themselves out",async()=>{
  for(const r of ["Nurse","Front desk","Clinician","Supervisor","Billing","General supervisor"]){await assert.rejects(get({...nurse,role:r}),{status:403});await assert.rejects(post({...nurse,role:r},{enabled:false,rules:[]}),{status:403})}
  await assert.rejects(get({kind:"patient",clinic:"n1",uid:"p"}),{status:403});await assert.rejects(get(sub,"n2"),{status:404});await assert.rejects(post(sub,{enabled:false,rules:[]},OFFICE,"n2"),{status:404});
  await assert.rejects(post(owner,{enabled:true,rules:[]}),{status:400});await assert.rejects(post(sub,{enabled:true,rules:[{address:HOME}]}),/lock you out/);await assert.rejects(post(owner,{enabled:true,rules:[{address:OFFICE},{address:OFFICE}]}),/twice/);
  assert.equal(await networkAllows("n1",HOME),true,"off by default");
  const s=await post(sub,{enabled:true,rules:[{address:OFFICE,label:"Office"}]});assert.equal(s.enabled,true);assert.equal(s.currentAllowed,true);
  await assert.rejects(clinicNetworkApi(owner,"POST",null,{clinic:"n1",enabled:false,rules:[],expected:"old"},OFFICE),{status:409});
  await requireNetwork(nurse,OFFICE);await assert.rejects(requireNetwork(nurse,HOME,true),e=>e.status===403&&e.message.includes(HOME));await assert.rejects(requireNetwork(nurse,HOME,true),{status:403});await assert.rejects(requireNetwork(sub,HOME),{status:403});await assert.rejects(requireNetwork(nurse,""),{status:403});
  await requireNetwork({...nurse,clinic:"n2"},HOME);await requireNetwork(owner,HOME);await requireNetwork({kind:"patient",clinic:"n1"},HOME);
  const log=(await store.query("records",[["coll","audit"]])).map(x=>JSON.parse(x.data).msg);assert.equal(log.filter(m=>/Sign-in blocked/.test(m)).length,1,"one entry an hour");assert.ok(log.some(m=>/Login location limits on \(changed\); added 203\.0\.113\.25/.test(m)));
});
test("ordinary saves can't change the list, and a second clinic opens when home is blocked",async()=>{
  await assert.rejects(api.saveRecords(owner,{upserts:[{coll:"clinicNetworks",item:{id:"n1",clinic:"n1",enabled:"false"}}]}));
  await store.commit([{coll:"users",id:"mock-x",fields:{}}]).catch(()=>{});
  const req=(h={})=>({headers:{authorization:"Bearer mock:two@example.invalid",...h}});
  await store.commit([{coll:"invites",id:encodeURIComponent("two@example.invalid"),fields:{kind:"staff",role:"Nurse",clinic:"n1",recordId:"s1"}},{coll:"clinicAccess",id:"x1",fields:{email:"two@example.invalid",clinic:"n2",recordId:"s2",status:"Active"}}]);
  const allow=ip=>(c,s)=>networkAllows(c,ip,s);
  assert.equal((await api.session(req(),allow(OFFICE))).clinic,"n1");assert.equal((await api.session(req(),allow(HOME))).clinic,"n2");
  const asked=await api.session(req({"x-edge-clinic":"n1"}),allow(HOME));assert.equal(asked.clinic,"n1");await assert.rejects(requireNetwork(asked,HOME),{status:403});
});
test("one person can have their own list, which replaces the clinic's",async()=>{
  const CAFE="192.0.2.44",me={...nurse,recordId:"s1"},other={...nurse,recordId:"s9",uid:"o9"},exp=async()=>(await clinicNetworkApi(owner,"GET",new URLSearchParams({clinic:"n1",staff:"s1"}),null,OFFICE)).updatedAt;
  const set=async(who,x)=>clinicNetworkApi(who,"POST",null,{clinic:"n1",staff:"s1",expected:await exp(),...x},OFFICE);
  await assert.rejects(clinicNetworkApi(owner,"GET",new URLSearchParams({clinic:"n1",staff:"s2"}),null,OFFICE),{status:404},"staff of another clinic");await assert.rejects(set(nurse,{enabled:false,rules:[]}),{status:403});
  await store.commit([row("staff",{id:"sb",clinic:"n1",name:"Other Sub",role:"Subadministrator",access:{status:"Active"}})]);await assert.rejects(clinicNetworkApi(sub,"GET",new URLSearchParams({clinic:"n1",staff:"sb"}),null,OFFICE),{status:403});
  assert.equal((await set(sub,{enabled:true,rules:[{address:HOME,label:"Home"}]})).staff,"s1");
  await requireNetwork(me,HOME);await assert.rejects(requireNetwork(me,OFFICE),{status:403},"the clinic's list no longer applies to this person");await requireNetwork(other,OFFICE);await assert.rejects(requireNetwork(other,HOME),{status:403});
  assert.deepEqual((await get(owner)).people,[{staff:"s1",count:1}]);
  // Still limited after the clinic turns its own limits off; back to the clinic's rule when removed.
  await post(owner,{enabled:false,rules:[]});await requireNetwork(other,CAFE);await assert.rejects(requireNetwork(me,CAFE),{status:403});await requireNetwork(me,HOME);
  await set(owner,{enabled:false,rules:[]});await requireNetwork(me,CAFE);assert.deepEqual((await get(owner)).people,[]);
  assert.ok((await store.query("records",[["coll","audit"]])).some(x=>/limits for Fictional Nurse on/.test(x.data)));
});
