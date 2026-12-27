// Non-secret admin attestations; never establish actual vendor readiness.
import { claimmdSecretStem } from "./claimmd-demo.mjs";
export const claimmdAttestations=Object.freeze({
  practiceAccount:"Practice-owned Claim.MD account and authorized portal administrator",
  agreement:"Claim.MD agreement and HIPAA BAA covering the practice",
  providers:"Billing and rendering providers registered (TIN, NPI, taxonomy, address, payer-specific IDs)",
  payerDirectory:"Claim.MD payer IDs and supported transactions verified against current directory",
  claimsEnrollment:"Professional/institutional claims enrollment approved or not required for each billing provider and payer",
  eraEnrollment:"ERA enrollment approved; EFT arrangements verified separately with payers",
  eligibilityEnrollment:"Eligibility and status services verified for intended payers",
  testAccount:"Separate vendor-issued test account (fictional data only)",
  testKey:"Test AccountKey stored securely, never shared with browser or chart",
  liveKey:"Separate live AccountKey stored securely; never place it in the test environment",
  transportTests:"Vendor test acknowledgments, rejections, denials, status, eligibility and ERA validated",
  reconciliation:"Stable claim/charge IDs, duplicate controls, cursor persistence and remittance reconciliation tested",
  permission:"Practice and vendor approve production activation; staff trained and rollback plan verified"
});
export function claimmdChecklist({clinic,record,routes,payers,transport,stage}){
 let confirmed=[];try{const v=JSON.parse(record?.confirmed||"[]");if(Array.isArray(v))confirmed=v;}catch{}
 const items=Object.entries(claimmdAttestations).map(([id,label])=>({id,label,confirmed:confirmed.includes(id)}));
 const active=payers.filter(p=>p.submit!=="Paper");
 const approved=r=>["Approved","Not required"].includes(r.enrollment);
 const routed=active.filter(p=>routes.some(r=>r.payer===p.id&&r.transaction==="837P"&&approved(r)));
 return {items,confirmedCount:items.filter(x=>x.confirmed).length,secretRef:claimmdSecretStem(clinic),transport,accountStage:stage,routingMessage:routed.length+" electronic payers with recorded professional claim approval; verify each required transaction separately.",liveActivationAvailable:false};
}
