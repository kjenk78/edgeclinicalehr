// Pure planning helpers; no scheduler, network, database or ledger writes.
export const billingDefaults=Object.freeze({insuranceEnabled:false,autoGenerate:false,autoTransmit:false,autoPost:false,autoAdjust:false,vendor:null});
export function transmissionPlan(settings,claim){
 const reasons=[];
 if(settings?.insuranceEnabled!==true||settings?.autoTransmit!==true)reasons.push("disabled");
 if(!["availity","inovalon","claimmd"].includes(settings?.vendor))reasons.push("vendor");
 if(!claim?.clinicId||claim.clinicId!==settings?.clinicId)reasons.push("clinic scope");
 if(claim?.status!=="Approved"||claim?.validationPassed!==true)reasons.push("approval and validation");
 if(claim?.coverageType!=="insurance")reasons.push("insurance coverage required");
 if(!claim?.id||!Number.isSafeInteger(claim?.revision)||claim.revision<1)reasons.push("claim identity");
 return {candidate:reasons.length===0,reasons,transmittable:false};
}
export function remittancePlan(settings,claim,era){
 const reasons=[];
 if(settings?.insuranceEnabled!==true||settings?.autoPost!==true)reasons.push("disabled");
 if(!claim?.clinicId||claim.clinicId!==settings?.clinicId||era?.clinicId!==claim.clinicId)reasons.push("clinic scope");
 if(!claim?.id||era?.claimId!==claim.id||!claim?.payerId||era?.payerId!==claim.payerId)reasons.push("claim match");
 if(!era?.traceId||!era?.transactionId)reasons.push("remittance identity");
 if(era?.reversal!==false||era?.corrected!==false)reasons.push("reversal or correction review");
 const cents=v=>Number.isSafeInteger(v)&&v>=0;
 const lines=Array.isArray(era?.lines)?era.lines:[];
 const original=Array.isArray(claim?.lines)?claim.lines:[];
 const ids=new Set();
 if(!lines.length||lines.length!==original.length)reasons.push("line coverage");
 for(const l of lines){
 const matches=original.filter(x=>x?.id===l?.lineId);
 if(!l?.lineId||ids.has(l.lineId)||matches.length!==1){reasons.push("line match");continue;}
 ids.add(l.lineId);
 if(![l.paidCents,l.adjustmentCents,l.patientCents,matches[0].chargeCents].every(cents)||l.paidCents+l.adjustmentCents+l.patientCents!==matches[0].chargeCents)reasons.push("line balance");
 if(l.adjustmentCents>0)reasons.push("adjustment classification review");
 }
 const total=lines.reduce((s,l)=>s+(l?.paidCents??0),0);
 if(!cents(total)||!cents(era?.paidCents)||total!==era.paidCents)reasons.push("payment balance");
 return {candidate:reasons.length===0,reasons,postable:false};
}
