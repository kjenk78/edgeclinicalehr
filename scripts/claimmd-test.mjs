// Run only in an isolated development environment with a vendor-issued test AccountKey.
import { createClaimMdTestClient } from "../lib/claimmd-client.mjs";
import {readFile} from "node:fs/promises";
import {basename} from "node:path";
const args=process.argv.slice(2);
const usage="Usage: EDGE_CLAIMMD_TEST_CONFIRMED=1 EDGE_CLAIMMD_TEST_ACCOUNT_KEY=<test secret> node scripts/claimmd-test.mjs --payer TEST_ID [--upload-fictional /path/fictional-sample.837]";
const opt=k=>{const i=args.indexOf(k);return i<0?null:args[i+1]};
const rows=(x,k)=>Array.isArray(x[k])?x[k]:x[k]&&typeof x[k]==="object"?[x[k]]:[];
try{
 const id=opt("--payer"),fixture=opt("--upload-fictional");
 if(!id||args.length!==(fixture?4:2)||args.includes("--upload-fictional")&&!fixture)throw Error(usage);
 const client=createClaimMdTestClient({accountKey:process.env.EDGE_CLAIMMD_TEST_ACCOUNT_KEY,testAccountConfirmed:process.env.EDGE_CLAIMMD_TEST_CONFIRMED==="1"});
 const result=await client.payerList(id);
 if(!rows(result,"payer").length)throw Error("Payer list contains no matching results; check the test payer ID.");
 console.log("Test payer lookup returned a matching directory response.");
 const elig=await client.eligibility({payerid:id,ins_name_l:"Fictional",ins_name_f:"Test",pat_rel:"18",fdos:new Date().toISOString().slice(0,10).replaceAll("-",""),prov_npi:"1111111112",prov_taxid:"741111111",ins_number:"EDGE-FICTIONAL",ins_dob:"19800101",ins_sex:"F",service_code:"30"});
 if(!rows(elig,"elig").length||rows(elig,"elig").some(e=>e.error))throw Error("Test returned no recognized eligibility result.");
 console.log("Test eligibility response recognized (not proof of active real coverage).");
 if(fixture){
  const up=await client.uploadFixture({filename:basename(fixture),bytes:await readFile(fixture),fictionalConfirmed:true});
  const claims=rows(up,"claim");if(!claims.length)throw Error("No claim-level acknowledgement; reconcile in portal before retry.");
  console.log("Test upload returned",claims.length,"claim-level responses. Review acceptance/rejection in test portal; no live claim was intended.");
 }
 const response=await client.responses("0");
 if(!/^\d+$/.test(String(response.last_responseid??"")))throw Error("Unrecognized status cursor; check test portal.");
 console.log("Test status polling recognized:",rows(response,"claim").length,"claim responses.");
 const eras=await client.eraList("0");
 if(!/^\d+$/.test(String(eras.last_eraid??"")))throw Error("Unrecognized ERA cursor; check test portal.");
 const items=rows(eras,"era");console.log("Test ERA list recognized:",items.length,"entries.");
 if(items.length){const data=await client.era835(items[0].eraid);if(typeof data.data!=="string"||!data.data.startsWith("ISA"))throw Error("Unrecognized 835 result; verify response shape.");console.log("Test 835 envelope recognized; no posting or data export.");}
 else console.log("No test ERA available yet. Run again after test claims process.");
 console.log("Connectivity check only; no ledger posting, certification or live activation.");
}catch(e){console.error(e.name==="ClaimMdError"?e.message:e.message===usage?usage:"Claim.MD check incomplete. Review the fictional test account and runbook; no raw response or key is displayed.");process.exitCode=1;}
