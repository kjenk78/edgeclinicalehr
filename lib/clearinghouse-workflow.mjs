// Vendor-neutral, local preparation only. No network, X12 serializer, or production posting.
import { createHash } from "node:crypto";
import { validateClaim, paperFormData, electronicClaimDraft } from "./claim-formats.mjs";
import { profiles, routingPreflight } from "./clearinghouse-preflight.mjs";
import { splitName } from "./eligibility.mjs";
import { billingDefaults, remittancePlan, transmissionPlan } from "./billing-automation-policy.mjs";

export const transactions = Object.freeze(["837P","837I","270/271","276/277","835"]);
export const enrollmentStages = Object.freeze(["Not started","Pending","Approved","Not required"]);
export const accountStages = Object.freeze(["Not started","Contacted vendor","Account requested","Sandbox access received"]);
export const vendors = Object.freeze(Object.keys(profiles));
export const scenarios = Object.freeze(["paid","rejected","denied","duplicate","timeout","adjustment"]);
const str = v => typeof v === "string" ? v.trim() : "";
const digits = v => str(v).replace(/[-\s]/g,"");
const list = v => str(v).split(/[;,\s]+/).filter(Boolean);
const cleanAddr = a => ({address:[str(a?.line1),str(a?.line2)].filter(Boolean).join(" "),city:str(a?.city),state:str(a?.state),zip:str(a?.zip)});
const payerMatches = (a,b) => str(a).toLowerCase() === str(b).toLowerCase();
export const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const heldKey = (clinic,note) => hash(["local-hold",clinic,note]);

// The source values are read server-side from existing worksheet, chart, billing
// profile and credentialing records. The draft never leaves the EHR in this phase.
export function prepareWorksheet({ clinic, worksheet:w, patient:p, note:n, billing:b, payer, credential, route, config, kind, patientStatus }) {
  const issues=[];
  const need=(ok,msg)=>{if(!ok)issues.push(msg)};
  const primary=p?.registration?.primary||{}, secondary=p?.registration?.secondary||{};
  need(w?.clinic===clinic && p?.clinic===clinic && w?.patient===p?.id,"Worksheet/patient clinic mismatch");
  need(w?.status==="Ready","Mark the worksheet Ready after review");
  need(str(w?.ins)&&w.ins!=="Self pay"&&p?.ins!=="Self pay"&&primary.coverage!=="Self pay","Insurance coverage required; self-pay is excluded");
  need(primary.coverage==="Insurance" || !!str(primary.payer),"Primary insurance details required");
  need(!!str(w?.note)&&n?.id===w.note&&n.clinic===clinic&&n.patient===w.patient&&n.status==="Signed"&&n.providerSignature?.at&&n.signedBody&&!n.masked&&!n.providerSignature?.legacy,"A completed, signed encounter is required");
  need(!n?.signedBody?.date||n.signedBody.date===w?.date,"Worksheet service date differs from signed encounter");
  need(!!payer&&payer.clinic===clinic&&payer.active!==false&&payerMatches(w?.ins,payer?.name)&&(!w?.payerRef||w.payerRef===payer.id),"Select an active, matching clinic payer");
  need(!primary.payer||payerMatches(primary.payer,payer?.name),"Worksheet payer differs from primary coverage");
  need(!!str(primary.member)&&str(w?.member)===str(primary.member),"Worksheet member ID must match current primary coverage");
  need(!str(secondary.payer)&&secondary.coverage!=="Insurance","Secondary coverage requires separate COB review");
  need(primary.relationship==="Self" || (!!str(primary.subscriber)&&!!str(primary.subscriberDob)&&!!str(primary.subscriberSex)&&!!str(primary.subscriberAddress)),"Dependent subscriber details required");
  need(!!str(p?.sexAtBirth||p?.sex),"Patient sex required");
  need(!!b&&b.clinic===clinic,"Clinic billing profile required");
  need(!b?.taxIdType||b.taxIdType==="EIN","Individual SSN billing is outside this preparation pilot");
  need(!!str(b?.taxonomy),"Billing taxonomy required");
  need(!!str(b?.receiverId),"EDI receiver ID required");
  need(!!credential&&credential.clinic===clinic&&credential.active!==false&&payerMatches(credential.provider,w?.provider),"Active matching rendering provider credentials required");
  need(b?.entity==="Individual"||!!str(b?.providers?.[credential?.id]?.taxonomy),"Rendering provider taxonomy required");
  need(!!str(payer?.filing),"Payer claim filing indicator required");
  need(!str(payer?.clearinghouse)||payerMatches(payer.clearinghouse,config?.vendor)||(config?.vendor==="claimmd"&&payerMatches(payer.clearinghouse,"Claim.MD")),"Payer override differs from selected clearinghouse");
  need(payer?.submit!=="Paper","Payer is configured for paper only");
  need(!str(w?.resubCode)&&!str(w?.origRef),"Corrected/void claims require separate review");
  const dx=list(w?.dx).map(s=>s.toUpperCase());
  need(dx.length>0&&dx.length<=12&&dx.every(s=>/^[A-Z][0-9][0-9A-Z](?:\.[A-Z0-9]{1,4})?$/.test(s)),"Review diagnosis codes (format only)");
  const ptr=str(w?.dxPointer).toUpperCase();
  const pointers=ptr ? [...ptr].map(s=>"ABCDEFGHIJKL".indexOf(s)+1) : dx.length===1?[1]:[];
  if(kind==="professional")need(pointers.length>0&&pointers.length<=4&&new Set(pointers).size===pointers.length&&pointers.every(i=>i>=1&&i<=dx.length),"Explicit diagnosis pointers required for multiple diagnoses");
  const money=typeof w?.charge==="number"||typeof w?.charge==="string" ? String(w.charge) : "";
  const cents=/^\d{1,9}(?:\.\d{1,2})?$/.test(money)?Math.round(Number(money)*100):NaN;
  need(Number.isSafeInteger(cents)&&cents>0,"Positive charge with at most two decimal places required");
  const units=Number(w?.units||1);
  need(Number.isInteger(units)&&units>=1&&units<=999,"Review service units");
  const modifiers=list(w?.modifier).map(s=>s.toUpperCase());
  need(modifiers.length<=4&&modifiers.every(s=>/^[A-Z0-9]{2}$/.test(s)),"Review modifier codes");
  const transaction=kind==="professional"?"837P":"837I";
  need(route?.clinic===clinic&&route.vendor===config?.vendor&&route.payer===payer?.id&&route.transaction===transaction,"Configure a transaction-specific payer route");
  need(enrollmentStages.slice(2).includes(route?.enrollment),"Record payer enrollment approval or not-required status");
  const fallbackName=splitName(p?.name), warnings=[];
  if(!str(p?.firstName)||!str(p?.lastName))warnings.push("Patient name derived from display name; confirm the legal name before any future submission.");
  const draft={
    id:w?.id,clinicId:clinic,kind,
    patient:{firstName:str(p?.firstName)||fallbackName.first,lastName:str(p?.lastName)||fallbackName.last,dob:str(p?.dob),sex:str(p?.sexAtBirth||p?.sex),...cleanAddr(p?.addr)},
    coverage:{payerId:str(route?.externalPayerId),memberId:str(w?.member),relationship:str(primary.relationship),subscriber:primary.relationship==="Self"?null:{name:str(primary.subscriber),dob:str(primary.subscriberDob),sex:str(primary.subscriberSex),address:str(primary.subscriberAddress)}},
    billingProvider:{name:str(b?.legalName),npi:digits(b?.npi),tin:digits(b?.taxId),taxonomy:str(b?.taxonomy),...cleanAddr(b?.addr)},
    renderingProvider:{npi:digits(credential?.npi),taxonomy:str(b?.providers?.[credential?.id]?.taxonomy)},
    diagnoses:dx,lines:[{id:"1",from:str(w?.date),to:str(w?.dateTo||w?.date),procedure:str(w?.cpt).toUpperCase(),pos:str(w?.pos),diagnosisPointers:pointers,units,modifiers,chargeCents:cents,revenueCode:str(w?.revCode)}],
    ...(kind==="institutional"?{facility:{typeOfBill:str(w?.tob||b?.tob),statementFrom:str(w?.date),statementTo:str(w?.dateTo||w?.date),patientStatus:str(patientStatus)}}:{})
  };
  // Split name is provisional local review only, never used to transmit.
  need(!!draft.patient.firstName&&!!draft.patient.lastName,"Patient first and last name required");
  if(kind==="institutional")need(/^\d{2}$/.test(str(patientStatus)),"Institutional patient status code required");
  const routing = routingPreflight({...draft,coverage:{payerId:payer?.id}}, {
    clinicId:clinic,vendor:config?.vendor,transport:config?.transport,environment:"test",submitterId:b?.submitterId,
    routes:route?[{internalPayerId:route.payer,externalPayerId:route.externalPayerId,transaction:route.transaction,enrollmentVerified:enrollmentStages.slice(2).includes(route.enrollment)}]:[]
  });
  issues.push(...routing.errors.map(x=>"Routing: "+x),...validateClaim(draft).map(x=>"Claim field: "+x));
  const missing=[...new Set(issues)];
  // Do not expose the PHI-containing canonical payload or generate an actual EDI file.
  const summary = {worksheet:w?.id||null,format:transaction,paperFormat:kind==="professional"?"CMS-1500":"UB-04",chargeCents:Number.isSafeInteger(cents)?cents:null,missing,warnings,preparationReady:missing.length===0,transmittable:false};
  if(missing.length)return {summary,draft:null,fingerprint:null};
  const electronic=electronicClaimDraft(draft);
  paperFormData(draft); // field review roundtrip, not an official printed form
  return {summary,draft:electronic.claim,fingerprint:hash([draft,route,config.vendor,config.transport,n.providerSignature])};
}

// Connector boundary: all external operations are deliberately unavailable.
// Sandbox exercise is based solely on internal fictional fixtures; no API
// endpoints, credentials or real patient data can be passed in.
export function clearinghouseCapabilities(vendor) {
  return { vendor:vendors.includes(vendor)?vendor:null, transports:profiles[vendor]?.transport||[], externalConnection:false, canTransmit:false, canPost:false };
}
export function simulateWorkflow(vendor,scenario) {
  if(!vendors.includes(vendor)||!scenarios.includes(scenario))throw new Error("Unknown synthetic scenario");
  const settings={...billingDefaults,clinicId:"SYNTHETIC",vendor,insuranceEnabled:true,autoTransmit:true,autoPost:true};
  const claim={id:"TEST-CLAIM",clinicId:"SYNTHETIC",payerId:"TEST-PAYER",status:"Approved",validationPassed:true,coverageType:"insurance",revision:1,lines:[{id:"1",chargeCents:10000}]};
  const plan=transmissionPlan(settings,claim);
  const events=["Approved fictional claim","Simulated submission"];
  const flags={...clearinghouseCapabilities(vendor),synthetic:true,scenario,actualPaymentPosted:false,actualClaimSent:false};
  if(scenario==="timeout")return {...flags,events:[...events,"Timeout — status unknown; manual reconciliation before retry"],paymentCandidate:false,reviewRequired:true};
  events.push("Simulated syntax acceptance (999)");
  if(scenario==="rejected")return {...flags,events:[...events,"Simulated claim rejection (277CA)","Correct claim data and review before retry"],paymentCandidate:false,reviewRequired:true};
  events.push("Simulated claim acceptance (277CA)");
  if(scenario==="denied")return {...flags,events:[...events,"Simulated payer denial","Review denial; no automatic resubmission"],paymentCandidate:false,reviewRequired:true};
  const era={clinicId:"SYNTHETIC",claimId:"TEST-CLAIM",payerId:"TEST-PAYER",traceId:"TEST-TRACE",transactionId:"TEST-835",reversal:false,corrected:false,paidCents:7000,lines:[{lineId:"1",paidCents:7000,adjustmentCents:scenario==="adjustment"?1000:0,patientCents:scenario==="adjustment"?2000:3000}]};
  const result=remittancePlan(settings,claim,era);
  const key=hash([era.clinicId,era.payerId,era.traceId,era.transactionId,era.claimId]);
  const processed=new Set();
  if(scenario==="duplicate")processed.add(key);
  const duplicate=processed.has(key);
  return {...flags,events:[...events,"Simulated normalized 835 remittance",duplicate?"Duplicate — held for review":result.candidate?"Balanced — eligible for manual posting review":"Adjustment — manual classification required"],paymentCandidate:plan.candidate&&result.candidate&&!duplicate,reviewRequired:duplicate||!result.candidate,duplicate,amounts:{chargeCents:10000,paidCents:era.paidCents,patientCents:era.lines[0].patientCents,adjustmentCents:era.lines[0].adjustmentCents},reasons:duplicate?["Duplicate synthetic remittance"]:result.reasons};
}
