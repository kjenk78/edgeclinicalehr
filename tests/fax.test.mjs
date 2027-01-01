import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {createRequire} from "node:module";
const CALLBACK="https://edgeclinicalehr.com/api/fax/signalwire/status",PROJECT="12345678-abcd-1234-abcd-123456789abc";
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",SIGNALWIRE_CLINIC_ID:"c1",SIGNALWIRE_SPACE:"fictional.signalwire.com",SIGNALWIRE_PROJECT_ID:PROJECT,SIGNALWIRE_API_TOKEN:"FAKE_TOKEN",SIGNALWIRE_SIGNING_KEY:"FAKE_KEY",SIGNALWIRE_FROM:"+16155550100"});delete process.env.EDGE_SMS;
const {faxApi,faxMedia,faxStatusCallback,faxConfig,faxClinics}=await import("../lib/fax.mjs"),{faxText,buildFaxPdf,NOTICE}=await import("../lib/fax-pdf.mjs"),{store}=await import("../lib/store.mjs");
const {PDFDocument}=createRequire(import.meta.url)("../lib/vendor/pdf-lib.min.cjs");
const live=()=>Object.assign(process.env,{EDGE_FAX_MODE:"live",EDGE_FAX_BAA_CONFIRMED:"true",SIGNALWIRE_FAX_TEST_TO:"+16155550999"}),row=(coll,item,clinic=item.clinic,patient="")=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic,patient,data:JSON.stringify(item)}});
const doc={uid:"u1",kind:"staff",role:"Clinician",clinic:"c1",name:"Dr. Fictional"},owner={uid:"o",kind:"admin",role:"Administrator"};
const signed={providerSignature:{name:"Dr. Fictional",at:"2026-01-01"},signedBody:{body:"x"}};
await store.commit([row("clinics",{id:"c1",name:"Fictional Clinic",address:"1 Fake St",phone:"615-555-0100"},"c1"),row("clinics",{id:"c2",name:"Other"},"c2"),row("patients",{id:"p1",clinic:"c1",name:"Private Patient",dob:"1980-01-02"}),row("patients",{id:"p2",clinic:"c1",name:"Second"}),
 row("notes",{id:"n1",clinic:"c1",patient:"p1",status:"Signed",...signed}),row("notes",{id:"n2",clinic:"c1",patient:"p1",status:"Draft"}),row("notes",{id:"n3",clinic:"c1",patient:"p1",...signed,masked:{at:"x"}}),row("notes",{id:"n4",clinic:"c1",patient:"p2",...signed})]);
const base={clinic:"c1",patient:"p1",recipient:"Dr. Receiver",organization:"Fictional Partners",to:"(615) 555-0142",confirmTo:"6155550142",purpose:"Treatment / referral",verified:true,cover:true,sections:[{kind:"meds",blocks:[{t:"p",text:"Fictional medicine 5 mg"}]},{kind:"note",id:"n1",blocks:[{t:"h1",text:"Follow-up"},{t:"p",text:"Fictional finding"}]}]};
const calls=[];const net=(answer=()=>new Response(JSON.stringify({sid:"FXfictional-"+calls.length+"0000",status:"queued"}),{status:201}))=>({fetchImpl:async(url,o)=>{calls.push({url,o});return answer(url,o)}});
const post=(action,body,me=doc,n=net())=>faxApi(me,"POST",action,null,body,n),log=(me=doc,n=net(()=>new Response("{}",{status:404})))=>faxApi(me,"GET","log",new URLSearchParams({clinic:"c1",patient:"p1"}),null,n);
const media=o=>{const m=/\/api\/fax\/media\/([\w-]+)\/([\w-]{43})\.pdf$/.exec(o.body.get("MediaUrl"));return [m[1],m[2]]};
const signedForm=f=>[createHmac("sha1","FAKE_KEY").update(CALLBACK+Object.keys(f).sort().map(k=>k+f[k]).join("")).digest("base64"),new URLSearchParams(f).toString()];

test("off by default; live needs the BAA confirmation and the administrator's switch",async()=>{
  assert.equal(faxConfig("c1").mode,"off");await assert.rejects(post("preview",base),{status:409});
  process.env.EDGE_FAX_MODE="live";assert.equal(faxConfig("c1").live,false);await assert.rejects(post("preview",base),{status:409});
  live();assert.equal(faxConfig("c1",true).live,true);assert.equal(faxConfig("c1").live,false);await assert.rejects(post("preview",base),{status:409});assert.equal(calls.length,0);
  const site=(who,x)=>post("site",{clinic:"c1",...x},who);
  for(const who of [doc,{...doc,role:"Subadministrator",isProvider:true},{...doc,role:"Subadministrator"},{...doc,role:"Front desk"}]){await assert.rejects(site(who,{enabled:true,confirmed:true}),{status:403});await assert.rejects(faxApi(who,"GET","site",new URLSearchParams({clinic:"c1"})),{status:403})}
  await assert.rejects(site(owner,{enabled:true}),{status:400});await assert.rejects(site(owner,{enabled:"true",confirmed:true}),{status:400});assert.deepEqual(await faxClinics(doc),[]);
  assert.equal((await site(owner,{enabled:true,confirmed:true})).live,true);assert.deepEqual(await faxClinics(doc),["c1"]);assert.deepEqual(await faxClinics({...doc,clinic:"c2"}),[]);assert.deepEqual(await faxClinics(owner),["c1"]);
  const p=await post("preview",base);assert.equal((await site(owner,{enabled:false})).enabled,false);assert.deepEqual(await faxClinics(doc),[]);await assert.rejects(post("send",{clinic:"c1",id:p.id}),{status:409},"turning it off stops a prepared fax");await post("discard",{clinic:"c1",id:p.id});
  await site(owner,{enabled:true,confirmed:true});const log=(await store.query("records",[["coll","audit"]])).map(x=>JSON.parse(x.data).msg).filter(m=>/Outbound fax turned/.test(m));assert.equal(log.length,3);assert.equal(calls.length,0);
});
test("only people who can release records can fax, and only signed notes of that patient",async()=>{
  for(const role of ["Nurse","Front desk","Billing","General supervisor","Subadministrator"])await assert.rejects(post("preview",base,{...doc,role}),{status:403});
  await assert.rejects(post("preview",base,{...doc,clinic:"c2"}),{status:404});await assert.rejects(post("preview",base,{uid:"x",kind:"patient",clinic:"c1"}),{status:403});
  for(const n of ["n2","n3","n4","nope"])await assert.rejects(post("preview",{...base,sections:[{kind:"note",id:n,blocks:[{t:"p",text:"x"}]}]}),{status:409});
  for(const bad of [{to:"911"},{to:"+442071234567",confirmTo:"+442071234567"},{to:"9005550142",confirmTo:"9005550142"},{confirmTo:"6155550143"},{recipient:""},{purpose:"x"},{verified:false},{sections:[]},{sections:[{kind:"secret",blocks:[]}]},{sections:[{kind:"scan",id:"missing"}]}])await assert.rejects(post("preview",{...base,...bad}),e=>[400,404].includes(e.status),JSON.stringify(bad));
  assert.equal(calls.length,0);
});
test("cover page is on by default, can be removed, and preview is exactly what is sent once",async()=>{
  const withCover=await post("preview",base),plain=await post("preview",{...base,cover:false});
  assert.equal(withCover.pages,3);assert.equal(plain.pages,2);assert.deepEqual(withCover.records,["Medication list","Visit notes (1)"]);assert.equal((await log()).faxes.length,0);
  await assert.rejects(post("send",{clinic:"c1",id:withCover.id},{...doc,uid:"someone-else"}),{status:403});
  const results=await Promise.allSettled([post("send",{clinic:"c1",id:withCover.id}),post("send",{clinic:"c1",id:withCover.id})]);assert.deepEqual(results.map(r=>r.status).sort(),["fulfilled","rejected"]);
  assert.equal(calls.length,1);const {url,o}=calls[0];
  assert.equal(url,"https://fictional.signalwire.com/api/laml/2010-04-01/Accounts/"+PROJECT+"/Faxes");assert.equal(o.redirect,"error");assert.equal(o.body.get("From"),"+16155550100");assert.equal(o.body.get("To"),"+16155550142");assert.equal(o.body.get("StoreMedia"),"false");assert.equal(o.body.get("StatusCallback"),CALLBACK);
  assert.equal(/Private|Patient|medicine/.test(o.body.toString()),false,"no patient details in the request");
  const [fid,token]=media(o);assert.equal((await faxMedia(fid,token)).toString("base64"),withCover.pdf);assert.equal(await faxMedia(fid,"A".repeat(43)),null);assert.equal(await faxMedia(plain.id,token),null);
  const f=(await log()).faxes[0];assert.equal(f.status,"queued");assert.equal(f.to,"(615) 555-0142");assert.equal(JSON.stringify(f).includes(token),false);
  const audit=(await store.query("records",[["coll","audit"]])).map(x=>JSON.parse(x.data).msg).filter(m=>/^Faxed/.test(m));assert.equal(audit.length,1);assert.match(audit[0],/Faxed patient records \(Medication list, Visit notes \(1\)\)/);
  // Signed status updates finish the fax and remove the document; forged ones do nothing.
  const form={AccountSid:PROJECT,FaxSid:"FXfictional-10000",FaxStatus:"delivered",NumPages:"3"},[sig,raw]=signedForm(form);
  await assert.rejects(faxStatusCallback("bad",raw),{status:403});await assert.rejects(faxStatusCallback(sig,raw.replace("delivered","failed")),{status:403});assert.ok(await faxMedia(fid,token));
  await faxStatusCallback(sig,raw);assert.equal((await log()).faxes[0].status,"delivered");assert.equal(await faxMedia(fid,token),null);assert.equal(await store.get("faxParts",fid+"-0"),null);
  await faxStatusCallback(...signedForm({...form,FaxStatus:"sending"}));assert.equal((await log()).faxes[0].status,"delivered","a late update can't undo the result");
  await post("discard",{clinic:"c1",id:plain.id});await assert.rejects(post("send",{clinic:"c1",id:plain.id}),{status:404});
});
test("failures are clear, never retried, and an early callback is kept",async()=>{
  const send=async n=>{const p=await post("preview",base);return [p.id,await post("send",{clinic:"c1",id:p.id},doc,n)]};
  let [id,r]=await send(net(()=>new Response("{}",{status:403})));assert.equal(r.status,"failed");assert.match(r.error,/Fax permission/);assert.equal(await store.get("faxParts",id+"-0"),null);
  const before=calls.length;[id,r]=await send(net(()=>{throw Error("timeout")}));assert.equal(r.status,"unconfirmed");assert.equal(calls.length,before+1);await assert.rejects(post("send",{clinic:"c1",id}),{status:409});
  await faxStatusCallback(...signedForm({FaxStatus:"delivered",OriginalMediaUrl:calls.at(-1).o.body.get("MediaUrl")}));assert.equal((await log()).faxes.find(f=>f.id===id).status,"delivered");
  [id,r]=await send(net(async(u,o)=>{await faxStatusCallback(...signedForm({FaxSid:"FXearly-1234567",FaxStatus:"busy",OriginalMediaUrl:o.body.get("MediaUrl")}));return new Response(JSON.stringify({sid:"FXearly-1234567",status:"queued"}),{status:201})}));assert.equal(r.status,"busy");
  // The history also asks SignalWire directly when a callback never arrived.
  [id,r]=await send(net(()=>new Response(JSON.stringify({sid:"FXpolled-123456",status:"queued"}),{status:201})));
  const l=await log(doc,net(()=>new Response(JSON.stringify({sid:"FXpolled-123456",status:"no-answer",error_code:"123"}))));assert.equal(l.faxes.find(f=>f.id===id).status,"no-answer");
});
test("only signed orders of that patient can be faxed, and one cancelled after the preview isn't sent",async()=>{
  const o=(id,x={})=>row("orders",{id,clinic:"c1",patient:"p1",kind:"Laboratory",test:"CBC",status:"Signed \u2022 not sent",signedAt:"2026-12-01T00:00:00Z",...x}),pick=id=>({...base,sections:[{kind:"face",blocks:[{t:"p",text:"Face"}]},{kind:"order",id,blocks:[{t:"h1",text:"Diagnostic requisition"}]}]});
  await store.commit([o("o1"),o("o2",{status:"Draft",signedAt:null}),o("o3",{patient:"p2"}),o("o4",{clinic:"c2"}),o("o5",{status:"Cancelled"})]);
  for(const id of ["o2","o3","o4","o5","nope"])await assert.rejects(post("preview",pick(id)),{status:409},id);
  const p=await post("preview",pick("o1"));assert.deepEqual(p.records,["Face sheet","Orders and referrals (1)"]);await store.commit([o("o1",{status:"Cancelled"})]);await assert.rejects(post("send",{clinic:"c1",id:p.id}),{status:409});
});
test("the Fax documents permission lets other staff fax only what they can already open, and removing it stops them",async()=>{
  const who=(id,role,access)=>[store.commit([row("staff",{id,clinic:"c1",name:id,role,access})]),{uid:id,kind:"staff",role,clinic:"c1",recordId:id,name:id}][1],on={status:"Active",grants:["fax"]},txt=[{t:"p",text:"x"}],one=(kind,id)=>({...base,sections:[{kind,...(id?{id}:{}),blocks:txt}]});
  await store.commit([row("orders",{id:"o9",clinic:"c1",patient:"p1",kind:"Laboratory",test:"CBC",status:"Signed \u2022 not sent",signedAt:"2026-12-01T00:00:00Z",events:[]}),row("notes",{id:"n9",clinic:"c1",patient:"p1",status:"Signed",...signed})]);
  const desk=who("desk","Front desk",on),nurse=who("nurse","Nurse",on);await new Promise(r=>setTimeout(r,20));
  assert.ok((await post("preview",one("face"),desk)).id);for(const k of [["meds"],["history"],["order","o9"],["note","n9"]])await assert.rejects(post("preview",one(...k),desk),{status:403},k[0]);
  await assert.rejects(post("preview",one("note","n9"),nurse),{status:403});const p=await post("preview",one("order","o9"),nurse);await post("send",{clinic:"c1",id:p.id},nurse);
  const o=JSON.parse((await store.get("records","orders__o9")).data);assert.match(o.faxes[0].to,/Dr\. Receiver/);assert.equal(o.status,"Signed \u2022 not sent");
  await assert.rejects(post("preview",one("face"),{...desk,clinic:"c2"}),{status:403});
  const q=await post("preview",one("face"),desk);who("desk","Front desk",{status:"Active",grants:[]});await new Promise(r=>setTimeout(r,20));await assert.rejects(post("send",{clinic:"c1",id:q.id},desk),{status:403});
  who("desk","Front desk",{status:"Suspended",grants:["fax"]});await new Promise(r=>setTimeout(r,20));await assert.rejects(post("preview",one("face"),desk),{status:403});calls.length=0;
});
test("expired previews and links stop working; a note unlocked after preview isn't sent",async()=>{
  const p=await post("preview",base),j=await store.get("faxJobs",p.id),{_id,...f}=j;await store.commit([{coll:"faxJobs",id:p.id,fields:{...f,expires:"2020-01-01T00:00:00Z"}}]);await assert.rejects(post("send",{clinic:"c1",id:p.id}),{status:410});
  await post("preview",base);assert.equal(await store.get("faxJobs",p.id),null,"stale preview is deleted");
  const q=await post("preview",base);await store.commit([row("notes",{id:"n1",clinic:"c1",patient:"p1",status:"Draft"})]);await assert.rejects(post("send",{clinic:"c1",id:q.id}),{status:409});await store.commit([row("notes",{id:"n1",clinic:"c1",patient:"p1",status:"Signed",...signed})]);
});
test("test mode sends only a fixed page to the clinic's own fax",async()=>{
  process.env.EDGE_FAX_MODE="pilot";const n=calls.length;await assert.rejects(post("preview",base),{status:409});await assert.rejects(post("test",{clinic:"c1"}),{status:403});
  const r=await post("test",{clinic:"c1"},owner);assert.equal(r.recipient,"Test fax machine");assert.equal(calls.length,n+1);assert.equal(calls.at(-1).o.body.get("To"),"+16155550999");
  const s=await faxApi(doc,"GET","status",new URLSearchParams({clinic:"c1"}));assert.equal(s.live,false);assert.equal(s.test,false);assert.equal(JSON.stringify(s).includes("FAKE"),false);live();
});
test("scanned PDFs and unusual characters are handled; long faxes are refused",async()=>{
  assert.equal(faxText("BP \u2265 140 \u2192 5 \u03bcg \u2610 Ren\u00e9 \ud83d\ude00"),"BP >= 140 -> 5 \u00b5g [ ] Ren\u00e9 [?]");
  const src=await PDFDocument.create();src.addPage([300,400]).drawText("scan");src.addPage([400,300]).drawText("two");
  const out=await buildFaxPdf({cover:null,header:{clinic:"C",patient:"P"},sections:[{label:"Doc",file:{type:"application/pdf",bytes:Buffer.from(await src.save())}}]});assert.equal(out.pages,2);
  await assert.rejects(buildFaxPdf({cover:null,header:{clinic:"C",patient:"P"},sections:[{label:"Bad",file:{type:"application/pdf",bytes:Buffer.from("%PDF-nope")}}]}),{code:"bad_file"});
  await assert.rejects(buildFaxPdf({cover:null,header:{clinic:"C",patient:"P"},sections:[{label:"x",blocks:Array.from({length:6000},()=>({t:"p",text:"line"}))}]}),{code:"too_long"});
  assert.match(NOTICE,/HIPAA/);
});
