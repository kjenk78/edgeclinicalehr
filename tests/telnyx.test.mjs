import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign,randomUUID} from "node:crypto";

test("Telnyx clinic routing, pilot, privacy, signatures, holds and delivery",async t=>{
  const {privateKey,publicKey}=generateKeyPairSync("ed25519");
  const from="+16155550123",to="+16155550124",clinic="demo",profile=randomUUID();
  Object.assign(process.env,{EDGE_STORE:"memory",EDGE_SMS:"",TELNYX_CLINIC_ID:clinic,
    TELNYX_MODE:"pilot",TELNYX_PUBLIC_KEY:publicKey.export({format:"jwk"}).x,
    TELNYX_MESSAGING_PROFILE_ID:profile,TELNYX_API_KEY:"dummy",TELNYX_FROM:from,TELNYX_TEST_TO:to});
  const sms=await import("../lib/sms.mjs"),{store}=await import("../lib/store.mjs");
  const id=randomUUID();
  let requests=0;
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    assert.equal(url,"https://api.telnyx.com/v2/messages");
    const req=JSON.parse(opts.body);
    assert.equal(req.from,from);assert.equal(req.to,to);
    assert.equal(req.messaging_profile_id,profile);
    if(!requests)assert.match(req.text,/connection test only/);
    requests++;
    return Response.json({data:{id,to:[{status:"queued"}]}});
  });
  assert.equal(sms.smsConfigured(clinic),false);
  assert.equal(sms.smsSender(clinic).provider,"Telnyx");
  assert.notEqual(sms.smsSender("other").provider,"Telnyx");
  await assert.rejects(sms.sendSms(to,"blocked",{clinic}));
  await assert.rejects(sms.sendSms("+16155550125","blocked",{clinic,test:true}));
  await sms.sendSms(to,"never send this",{clinic,test:true});
  Object.assign(process.env,{TELNYX_MODE:"live",TELNYX_BRAND:"Demo",TELNYX_HELP_PHONE:from});
  await assert.rejects(sms.sendSms(to,"blocked",{clinic}));
  process.env.TELNYX_LIVE_APPROVED="true";
  assert.equal((await sms.sendSms(to,"demo",{clinic})).sid,id);
  const p={id,messaging_profile_id:profile,direction:"outbound",from:{phone_number:from},to:[{phone_number:to,status:"delivery_failed"}]};
  function fire(event_type,payload,age=0,bad=false){
    const ts=String(Math.floor(Date.now()/1000)-age),raw=Buffer.from(JSON.stringify({data:{event_type,payload}}));
    const signature=sign(null,Buffer.from(ts+"|"+raw),privateKey).toString("base64");
    return sms.telnyxCallback({"telnyx-timestamp":ts,"telnyx-signature-ed25519":signature},bad?Buffer.concat([raw,Buffer.from(" ")]):raw);
  }
  await assert.rejects(fire("message.finalized",p,360),{status:403});
  await assert.rejects(fire("message.finalized",p,0,true),{status:403});
  await assert.rejects(fire("message.finalized",{...p,messaging_profile_id:randomUUID()}),{status:403});
  await fire("message.finalized",p);
  p.to[0].status="sent";await fire("message.sent",p);
  assert.equal((await sms.signalwireStatusFor(clinic,id)).status,"undelivered");
  const reply={...p,id:randomUUID(),direction:"inbound",from:{phone_number:to},to:[{phone_number:from}],text:"STOP"};
  await assert.rejects(fire("message.received",{...reply,to:[{phone_number:to}]}),{status:403});
  await fire("message.received",reply);await fire("message.received",reply);
  const rows=await store.query("smsInboundEvents",[["clinic",clinic]]);
  assert.equal(rows.length,1);assert.equal(rows[0].body,"");assert.equal(rows[0].kind,"opt-out");
  await assert.rejects(sms.sendSms(to,"blocked",{clinic}),{code:"opted_out"});
  assert.equal(requests,2);
  const other="staff-demo";
  delete process.env.TELNYX_CLINIC_ID;
  Object.assign(process.env,{TELNYX_STAFF_CLINIC_ID:other,SIGNALWIRE_CLINIC_ID:other,
    SIGNALWIRE_MODE:"live",SIGNALWIRE_LIVE_APPROVED:"true",SIGNALWIRE_FROM:"+16155550130",
    SIGNALWIRE_BRAND:"Demo",SIGNALWIRE_HELP_PHONE:from,SIGNALWIRE_PROJECT_ID:randomUUID(),
    SIGNALWIRE_SPACE:"demo.signalwire.com",SIGNALWIRE_SIGNING_KEY:"dummy",SIGNALWIRE_API_TOKEN:"dummy"});
  assert.equal(sms.smsSender(other).provider,"SignalWire");
  assert.equal(sms.smsSender(other).telnyxStaffOnly,true);
  assert.equal(sms.messagingConfig(other).from,"+16155550130");
  assert.equal(sms.smsConfigured(other),true);
  await assert.rejects(sms.sendSms(from,"no",{clinic:other,test:true}),{code:"test_recipient"});
  assert.equal((await sms.sendSms(to,"no",{clinic:other,test:true})).provider,"Telnyx");
  assert.equal(requests,3);
  await assert.rejects(fire("message.received",{...reply,from:{phone_number:"+16155550129"}}),{status:403});
  await fire("message.received",{...reply,id:randomUUID()});
  assert.equal(await sms.smsSuppressed(other,to),true);
});
