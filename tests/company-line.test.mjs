import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";delete process.env.EDGE_SMS;
for(const k of Object.keys(process.env))if(k.startsWith("TWILIO_"))delete process.env[k];
Object.assign(process.env,{SIGNALWIRE_CLINIC_ID:"org-admins",SIGNALWIRE_SPACE:"fictional.signalwire.com",SIGNALWIRE_PROJECT_ID:"12345678-abcd-1234-abcd-123456789abc",SIGNALWIRE_API_TOKEN:"fake",SIGNALWIRE_SIGNING_KEY:"fake-key",SIGNALWIRE_FROM:"+16155550100",SIGNALWIRE_MODE:"live",SIGNALWIRE_LIVE_APPROVED:"true",SIGNALWIRE_BRAND:"EdgeClinical EHR"});
const {sendSms,smsConfigured,signalwireInbound,signalwireConfig,COMPANY_LINE}=await import("../lib/sms.mjs");
const {textingClinic,ORG}=await import("../lib/mfa.mjs");
let sent=[];globalThis.fetch=async(u,o)=>{sent.push(o.body);return {ok:true,status:201,json:async()=>({sid:"SMfictional",status:"queued"})}};
const inbound=(text,n)=>{const f={AccountSid:process.env.SIGNALWIRE_PROJECT_ID,Body:text,From:"+16155550142",To:"+16155550100",MessageSid:"SM00000000000"+n},c=signalwireConfig(ORG);
 return signalwireInbound(createHmac("sha1",c.signingKey).update(c.url+Object.keys(f).sort().map(k=>k+f[k]).join("")).digest("base64"),new URLSearchParams(f).toString())};
test("the company number sends staff codes for every clinic and never a clinic's patient texts",async()=>{
 assert.equal(COMPANY_LINE,ORG);assert.equal(textingClinic("clinic-a"),ORG);assert.equal(textingClinic(ORG),ORG);
 assert.equal(smsConfigured("clinic-a"),false);await assert.rejects(sendSms("+16155550142","patient reminder",{clinic:"clinic-a"}),/isn't connected/);assert.equal(sent.length,0);
 await sendSms("+16155550142","code",{clinic:ORG});assert.equal(sent.length,1);
});
test("HELP names the business and contact; STOP ends every later text",async()=>{
 const help=await inbound("HELP",1);assert.match(help,/EdgeClinical EHR \(APRN Edge Inc\.\)/);assert.match(help,/support@edgeclinicalehr\.com/);
 await inbound("STOP",2);await assert.rejects(sendSms("+16155550142","code",{clinic:ORG}),{code:"opted_out"});assert.equal(sent.length,1);
});
