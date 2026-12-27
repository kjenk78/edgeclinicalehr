// Test credentials are injected per clinic by the deployment operator. No
// user-supplied data, raw vendor results, credential or payer IDs in response.
import { createHash } from "node:crypto";
import { createClaimMdTestClient } from "./claimmd-client.mjs";
const token=clinic=>createHash("sha256").update(clinic).digest("hex").slice(0,24);
export const claimmdSecretStem=clinic=>"claimmd-"+token(clinic);
const suffix=clinic=>token(clinic).toUpperCase();
export const claimmdDemoScenarios=Object.freeze(["payer-list","eligibility","claim-status","era-list"]);
export function claimmdDemoConfig(clinic,env=process.env){
 const end=suffix(clinic),enabled=env["EDGE_CLAIMMD_TEST_CONFIRMED_"+end]==="1";
 const key=env["EDGE_CLAIMMD_TEST_ACCOUNT_KEY_"+end],payer=env["EDGE_CLAIMMD_TEST_PAYER_ID_"+end];
 const configured=typeof key==="string"&&key.length>0&&key.length<=200&&typeof payer==="string"&&/^[\w.-]{1,40}$/.test(payer);
 return {enabled,configured,available:enabled&&configured};
}
const rows=(v,k)=>Array.isArray(v?.[k])?v[k]:v?.[k]&&typeof v[k]==="object"?[v[k]]:[];
export function createClaimMdDemo({env=process.env,fetchImpl=fetch,now=Date.now}={}){
 // Keep one rate-limited client per account/configuration in this instance.
 // Only one call is permitted every five seconds per clinic; global
 // cross-instance coordination is a release gate, not a test guarantee.
 const clients=new Map(),last=new Map();
 return {
  config:clinic=>claimmdDemoConfig(clinic,env),
  async run(clinic,scenario){
   if(!claimmdDemoScenarios.includes(scenario))throw Error("Invalid Claim.MD scenario.");
   if(!claimmdDemoConfig(clinic,env).available)throw Error("Claim.MD test configuration is unavailable.");
   const time=now();if(last.has(clinic)&&time-last.get(clinic)<5000)throw Error("Wait five seconds between Claim.MD sandbox checks.");last.set(clinic,time);
   const end=suffix(clinic),key=env["EDGE_CLAIMMD_TEST_ACCOUNT_KEY_"+end],payerid=env["EDGE_CLAIMMD_TEST_PAYER_ID_"+end];
   if(clients.get(clinic)?.key!==key)clients.set(clinic,{key,client:createClaimMdTestClient({accountKey:key,testAccountConfirmed:true,fetchImpl,now})});
   const c=clients.get(clinic).client;let passed=false,count=0;
   if(scenario==="payer-list"){const r=await c.payerList(payerid);count=rows(r,"payer").filter(p=>String(p.payerid)===payerid).length;passed=count>0;}
   if(scenario==="eligibility"){const r=await c.eligibility({payerid,ins_name_l:"Fictional",ins_name_f:"Test",pat_rel:"18",fdos:new Date(time).toISOString().slice(0,10).replaceAll("-",""),prov_npi:"1111111112",prov_taxid:"741111111",ins_number:"EDGE-FICTIONAL",ins_dob:"19800101",service_code:"30"});const a=rows(r,"elig");count=a.length;passed=count>0&&a.every(e=>!e.error);}
   if(scenario==="claim-status"){const r=await c.responses("0");count=rows(r,"claim").length;passed=/^\d+$/.test(String(r.last_responseid??""));}
   if(scenario==="era-list"){const r=await c.eraList("0");count=rows(r,"era").length;passed=/^\d+$/.test(String(r.last_eraid??""));}
   return {scenario,passed,count,synthetic:true,actualClaimSent:false,actualPaymentPosted:false,message:passed?"Recognized response from configured test account. This does not verify live billing.":"Unrecognized or unsuccessful test response. Review the test portal."};
  }
 };
}
export const claimmdDemoClient=createClaimMdDemo();
