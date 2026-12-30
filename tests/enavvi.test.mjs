import {test} from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const E=await import("../lib/enavvi.mjs");
const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:"",data:JSON.stringify(item)}});
const get=async(coll,id)=>JSON.parse((await store.get("records",coll+"__"+id)).data);

// A stand-in for eNavvi: records calls, answers like the documented API, serves a JWKS.
const {publicKey,privateKey}=crypto.generateKeyPairSync("rsa",{modulusLength:2048});
const jwk={...publicKey.export({format:"jwk"}),kid:"k1",alg:"RS256",use:"sig"};
const calls=[];
const srv=http.createServer((req,res)=>{let b="";req.on("data",c=>b+=c);req.on("end",()=>{
  const body=b?JSON.parse(b):{};calls.push({path:req.url,headers:req.headers,body});
  const send=(s,j)=>{res.writeHead(s,{"Content-Type":"application/json"});res.end(JSON.stringify(j))};
  if(req.url==="/api/embed/webhook-keys")return send(200,{keys:[jwk]});
  if(req.headers["x-embed-secret"]&&req.headers["x-embed-secret"]!=="api-secret")return send(401,{error:"Unauthorized."});
  if(req.url==="/api/embed/prescriber/status")return send(200,{onRoster:body.email==="ada@clinic.example"||!!body.firebaseUserId,canPrescribe:true,missingRequirements:[],firebaseUserId:"fb-ada"});
  if(req.url==="/api/embed/auth/token")return send(200,{code:"C".repeat(43),customToken:null,refreshToken:null,firebaseUserId:"fb-ada",expiresInSeconds:60,error:null});
  if(req.url==="/api/embed/patient/upsert")return send(200,{success:true,results:[{index:0,success:true,created:true,patientId:"4821-AAAABBBBCCCCDDDD"}]});
  if(req.url==="/api/embed/prescriptions/details")return send(200,{prescriptionId:"rx_a",status:"received",prescription:{type:"medication",medication:{name:"Phentermine 37.5 mg oral tablet",ndc:"00000000000",strength:"37.5 mg",doseForm:"Tablet",route:"Oral",controlledSchedule:"4"},quantity:30.0,quantityText:null,daysSupply:30,refills:0,directions:"Take 1 tablet by mouth every morning",diagnosisCodes:["E66.9"],pharmacy:{name:"Example Pharmacy"},prescriber:{name:"Ada Prescriber"}}});
  send(404,{});
})});
await new Promise(r=>srv.listen(0,"127.0.0.1",r));
const base="http://127.0.0.1:"+srv.address().port;
const WH="whsec_"+crypto.randomBytes(24).toString("base64");
const env={ENAVVI_HOST:"uat.enavvi.test",ENAVVI_BASE_URL:base,ENAVVI_EMBED_KEY:"ek_test",ENAVVI_API_SECRET:"api-secret",ENAVVI_LOOKUP_KEY:"lk_test",ENAVVI_LOOKUP_SECRET:"ls_"+"a".repeat(48),ENAVVI_WEBHOOK_SECRET:WH,ENAVVI_DETAILS:"1"};

await store.commit([row("clinics",{id:"c1",name:"Clinic",integrations:{erx:{vendor:"eNavvi",medList:"review"}}}),
  row("staff",{id:"ada",clinic:"c1",name:"Ada Prescriber",role:"Clinician",email:"ada@clinic.example",erx:true}),
  row("staff",{id:"noerx",clinic:"c1",name:"No Erx",role:"Clinician",email:"no@clinic.example"}),
  row("staff",{id:"desk",clinic:"c1",name:"Desk",role:"Front desk",email:"desk@clinic.example"}),
  row("providerCredentials",{id:"cr1",clinic:"c1",rosterKey:"ada prescriber",provider:"Ada Prescriber",npi:"1508096736"}),
  row("patients",{id:"p1",clinic:"c1",name:"Pat Q Example",dob:"1980-02-02",sex:"Female",email:"pat@example.com",phone:"(615) 555-0100",addr:{line1:"1 Main St",line2:"",city:"Nashville",state:"TN",zip:"37000"}}),
  row("patients",{id:"p2",clinic:"c1",name:"No Email",dob:"1980-02-02"})]);
const ada={kind:"staff",uid:"u-ada",clinic:"c1",recordId:"ada",role:"Clinician",email:"ada@clinic.example"};

test("config is off until credentials are set, and never exposes the secret",async()=>{
  assert.deepEqual((await E.enavviApi(ada,"GET","config",null,{})).enabled,false);
  const c=await E.enavviApi(ada,"GET","config",null,env);
  assert.equal(c.enabled,true);assert.equal(c.embedKey,"ek_test");assert.ok(!JSON.stringify(c).includes("api-secret"));
});
test("only prescribers with the e-prescribing add-on can sign in",async()=>{
  await assert.rejects(E.enavviApi({...ada,recordId:"desk",role:"Front desk"},"POST","status",{clinic:"c1"},env),{status:403});
  await assert.rejects(E.enavviApi({...ada,recordId:"noerx"},"POST","status",{clinic:"c1"},env),/add-on/);
});
test("sign-in code: identity from the session, challenge passed through verbatim",async()=>{
  await assert.rejects(E.enavviApi(ada,"POST","sign-in-code",{clinic:"c1",codeChallenge:"short"},env),{status:400});
  const ch="E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
  const r=await E.enavviApi(ada,"POST","sign-in-code",{clinic:"c1",codeChallenge:ch,email:"attacker@evil.example"},env);
  assert.equal(r.code,"C".repeat(43));
  const c=calls.findLast(x=>x.path==="/api/embed/auth/token");
  assert.deepEqual(c.body,{email:"ada@clinic.example",codeChallenge:ch,codeChallengeMethod:"S256"});
  assert.equal(c.headers["x-embed-key"],"ek_test");assert.equal(c.headers["x-embed-secret"],"api-secret");
});
test("status stores the eNavvi user id; registration prefill uses the credentialed NPI",async()=>{
  const st=await E.enavviApi(ada,"POST","status",{clinic:"c1"},env);
  assert.equal(st.onRoster,true);assert.equal((await get("staff","ada")).enavviUserId,"fb-ada");
  assert.deepEqual((await E.enavviApi(ada,"POST","registration",{clinic:"c1"},env)).payload,{email:"ada@clinic.example",npi:"1508096736"});
});
test("patient is built from the chart, upserted, and linked for prescription updates",async()=>{
  await assert.rejects(E.enavviApi(ada,"POST","patient",{clinic:"c1",patient:"p2"},env),/email address/);
  const r=await E.enavviApi(ada,"POST","patient",{clinic:"c1",patient:"p1"},env);
  assert.deepEqual(r.patient,{email:"pat@example.com",firstName:"Pat",lastName:"Example",dateOfBirth:"1980-02-02",middleName:"Q",gender:"F",phoneNumber:"6155550100",address:"1 Main St",apt:null,city:"Nashville",stateShortName:"TN",zipCode:"37000"});
  assert.equal(r.linked,true);
  const up=calls.findLast(x=>x.path==="/api/embed/patient/upsert");assert.equal(up.body.prescriberNpi,"1508096736");assert.equal(up.body.prescriberUserId,"fb-ada");
  assert.equal((await get("patients","p1")).enavviPatientIds["fb-ada"],"4821-AAAABBBBCCCCDDDD");
  assert.equal((await store.get("enavviPatients","4821-AAAABBBBCCCCDDDD")).patient,"p1");
});

test("hand-off reads one-line addresses, keeps suffixes, and names what is missing",()=>{
  const pp=E.patientPayload({name:"John Q Smith Jr",dob:"1980-02-02",email:"j@example.com",phone:"1-615-555-0100",sex:"Male",address:"1 Main St, Apt 2, Nashville, TN 37000"});
  assert.deepEqual([pp.firstName,pp.middleName,pp.lastName,pp.phoneNumber],["John","Q","Smith Jr","6155550100"]);
  assert.deepEqual([pp.address,pp.apt,pp.city,pp.stateShortName,pp.zipCode],["1 Main St","Apt 2","Nashville","TN","37000"]);
  assert.deepEqual(E.notSent(pp),[]);
  assert.equal(E.patientPayload({name:"A B",address:"1 Main St, Nashville, TN 37000"}).city,"Nashville");
  assert.deepEqual(E.notSent(E.patientPayload({name:"A B",dob:"1980-02-02",email:"a@example.com",phone:"555"})),["phone number","complete address","sex"]);
});
test("the prescriber's medication-list answer links or suppresses the returned prescription",()=>{
  const at="2026-12-24T14:50:00Z",rx=()=>({prescriptionId:"rx_c",state:"pending",sentAt:"2026-12-24T14:59:00Z",statusLabel:"Sent to pharmacy",med:{name:"Phentermine 37.5 mg oral tablet",strength:"37.5 mg"}});
  const choice=x=>({orderId:"o1",name:"phentermine hydrochloride 37.5 MG Oral Tablet",strength:"37.5 MG Oral Tablet",add:true,medicationId:"m1",at,...x});
  let p={medications:[{id:"m1",name:"phentermine"}],erxChoices:[choice()]},r=rx();
  assert.equal(E.applyChartChoice(p,r),true);assert.equal(r.state,"added");assert.equal(p.medications.length,1);assert.equal(p.medications[0].erxPrescriptionId,"rx_c");
  assert.equal(E.applyChartChoice(p,rx()),false,"one answer covers one prescription");
  p={medications:[],erxChoices:[choice({add:false,medicationId:""})]};r=rx();E.applyChartChoice(p,r);assert.equal(r.state,"not tracked");assert.equal(p.medications.length,0);
  for(const erxChoices of [[choice({name:"phentermine 15 MG Oral Capsule",strength:"15 MG"})],[choice({at:"2026-12-20T00:00:00Z"})],[choice(),choice({orderId:"o2"})],undefined]){r=rx();assert.equal(E.applyChartChoice({medications:[{id:"m1"}],erxChoices},r),false);assert.equal(r.state,"pending")}
});
test("several drafts go together, read from the chart, each only with an exact product code",async()=>{
  const {_clearNdcCache,mockNdcFetch}=await import("../lib/rx-ndc.mjs");_clearNdcCache();
  const o=(id,x)=>row("rxOrders",{id,clinic:"c1",patient:"p1",status:"Draft",name:"phentermine hydrochloride 37.5 MG Oral Tablet",strength:"37.5 MG Oral Tablet",dose:"1 tablet",route:"by mouth",frequency:"every morning",quantity:"30 tabs",refills:0,indication:"Obesity (E66.9)",...x});
  await store.commit([o("o1"),o("o2",{name:"handwritten drug",strength:"5 mg"}),o("o3",{strength:"15 mg"}),o("o4",{patient:"p2"}),o("o5",{status:"Sent via eNavvi"})]);
  const call=orders=>E.enavviApi(ada,"POST","patient",{clinic:"c1",patient:"p1",orders},env,{fetchImpl:mockNdcFetch});
  const r=await call(["o1","o2","o3"]);
  assert.deepEqual(r.orders[0].item,{ndc:"00000035301",rx:{quantity:30,refills:0,directions:"1 tablet by mouth every morning",diagnosisCode:"E66.9",daw:false}});
  assert.deepEqual(r.orders.slice(1).map(x=>[x.item,x.reason]),[[undefined,"product"],[undefined,"strength"]]);
  for(const bad of [["o4"],["o5"],["nope"]])await assert.rejects(call(bad),{status:409});
  await assert.rejects(call(["a/b"]),{status:400});assert.deepEqual((await call(undefined)).orders,[]);
});
test("webhook HMAC matches the Standard Webhooks reference vector",()=>{
  assert.equal(E.webhookSignatureOk("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw","msg_p5jXN8AQM9LWM0D4loKWxJek","1614265330",Buffer.from('{"test": 2432232314}'),"v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="),true);
  assert.equal(E.webhookSignatureOk("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw","msg_p5jXN8AQM9LWM0D4loKWxJek","1614265330",Buffer.from('{"test": 2432232315}'),"v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="),false);
});

const b64u=x=>Buffer.from(x).toString("base64url");
function notification(id,data,{type="prescription.status_changed",key=privateKey,alg="RS256",aud="ek_test",secret=WH}={}){
  const now=Math.floor(Date.now()/1000),h={alg,kid:"k1",typ:"enavvi-webhook+jwt"},cl={iss:"uat.enavvi.test",aud,iat:now,exp:now+300,jti:id,type,data:{eventId:id,...data}};
  const si=b64u(JSON.stringify(h))+"."+b64u(JSON.stringify(cl));
  const jws=si+"."+crypto.sign("RSA-SHA256",Buffer.from(si),key).toString("base64url");
  const raw=Buffer.from(JSON.stringify({id,type,signedPayload:jws})),ts=String(now);
  const sig="v1,"+crypto.createHmac("sha256",Buffer.from(secret.slice(6),"base64")).update(id+"."+ts+".").update(raw).digest("base64");
  return {headers:{"webhook-id":id,"webhook-timestamp":ts,"webhook-signature":sig},raw};
}
const rxData=(seq,status)=>({prescriptionId:"rx_a",parentPrescriptionId:null,prescriptionKey:"rxk_x",prescriberUserId:"fb-ada",prescriberNpi:"1508096736",patientId:"4821-AAAABBBBCCCCDDDD",status,reasonCode:null,sequence:seq,occurredAtUtc:"2026-12-24T15:00:00Z",createdAtUtc:"2026-12-24T15:00:00Z",sentAtUtc:"2026-12-24T14:59:00Z"});
const run=async n=>{let done;const p=new Promise(r=>done=r);const r=await E.receiveWebhook(n.headers,n.raw,env,{process:async(c,e)=>{const out=await E.processEvent(c,e);done(out);return out}});return {r,out:r.why==="ok"?await p:null}};

test("webhook: both signatures are required; forged, tampered and replayed requests are refused",async()=>{
  E._resetJwks();
  const other=crypto.generateKeyPairSync("rsa",{modulusLength:2048}).privateKey;
  // Built once: two copies made on either side of a clock second wouldn't match each other.
  const forged=notification("evt_bad1",rxData(1,"queued"),{key:other});
  assert.equal((await E.receiveWebhook(forged.headers,forged.raw,env)).why,"jws");
  const n=notification("evt_bad2",rxData(1,"queued"));
  assert.equal((await E.receiveWebhook({...n.headers,"webhook-signature":"v1,AAAA"},n.raw,env)).why,"hmac");
  assert.equal((await E.receiveWebhook(n.headers,Buffer.concat([n.raw,Buffer.from(" ")]),env)).why,"hmac");
  assert.equal((await E.receiveWebhook({...n.headers,"webhook-timestamp":"1614265330"},n.raw,env)).why,"timestamp");
  const wa=notification("evt_bad3",rxData(1,"queued"),{aud:"someone_else"});
  assert.equal((await E.receiveWebhook(wa.headers,wa.raw,env)).why,"jws");
});
test("webhook: prescription waits for clinician review, status advances in order, duplicates ignored",async()=>{
  E._resetJwks();
  const a=await run(notification("evt_000000000000000000000000a1",rxData(2,"sent")));
  assert.equal(a.r.status,200);assert.equal(a.out.updated,true);
  let p=await get("patients","p1"),rx=p.erxRx[0];
  assert.equal(rx.state,"pending");assert.equal(rx.med.name,"Phentermine 37.5 mg oral tablet");assert.equal(rx.statusLabel,"Sent to pharmacy");
  assert.equal((p.medications||[]).length,0);
  assert.equal((await run(notification("evt_000000000000000000000000a1",rxData(2,"sent")))).r.why,"duplicate");
  assert.equal((await run(notification("evt_000000000000000000000000a0",rxData(1,"queued")))).out.skipped,"older status");
  await run(notification("evt_000000000000000000000000a2",rxData(3,"received")));
  rx=(await get("patients","p1")).erxRx[0];assert.equal(rx.statusLabel,"Received by pharmacy");
  const lk=calls.findLast(x=>x.path==="/api/embed/prescriptions/details");assert.equal(lk.headers["x-lookup-key"],"lk_test");assert.equal(lk.body.prescriberUserId,"fb-ada");
});
test("webhook: clinic set to automatic adds the medication, and a cancellation discontinues it",async()=>{
  E._resetJwks();
  await store.commit([row("clinics",{id:"c1",name:"Clinic",integrations:{erx:{vendor:"eNavvi",medList:"auto"}}})]);
  const d=s=>({...rxData(s.seq,s.status),prescriptionId:"rx_b"});
  await run(notification("evt_000000000000000000000000b1",d({seq:1,status:"sent"})));
  let p=await get("patients","p1"),rx=p.erxRx.find(x=>x.prescriptionId==="rx_b"),med=p.medications.find(m=>m.erxPrescriptionId==="rx_b");
  assert.equal(rx.state,"added");assert.equal(med.source,"Prescribed via eNavvi");assert.equal(med.status,"Active");assert.match(med.notes,/Example Pharmacy/);
  await run(notification("evt_000000000000000000000000b2",d({seq:2,status:"cancelled"})));
  med=(await get("patients","p1")).medications.find(m=>m.erxPrescriptionId==="rx_b");
  assert.equal(med.status,"Discontinued");assert.match(med.stopReason,/cancelled/);
});
test("webhook: unknown patients and test notifications change nothing",async()=>{
  E._resetJwks();
  assert.equal((await run(notification("evt_000000000000000000000000c1",{...rxData(1,"sent"),patientId:null}))).out.skipped,"no chart link");
  assert.equal((await run(notification("evt_000000000000000000000000c2",{message:"test"},{type:"prescription.test"}))).out.skipped,"no chart link");
  srv.close();
});
