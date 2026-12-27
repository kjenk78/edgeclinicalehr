// Labcorp documented HL7 v2.3 ORM/ACK and Order Results v2 API preparation.
// These helpers only accept explicitly supplied staging fixtures. No patient
// data is collected by the EHR integration setup and no transport is active.
const required=(v,max=100)=>typeof v==="string"&&v.length>0&&v.length<=max&&!/[^\x20-\x7e]/.test(v);
const exactId=(v,max=80)=>required(v,max)&&/^[\w.-]+$/.test(v);
const escape=v=>String(v??"").replace(/\\/g,"\\E\\").replace(/\|/g,"\\F\\").replace(/\^/g,"\\S\\").replace(/~/g,"\\R\\").replace(/&/g,"\\T\\");
const ascii=(x,max)=>{if(!required(x,max))throw Error("Invalid fictional HL7 field.");return escape(x)};
export function buildLabcorpTestOrder({fictionalConfirmed,profile,control,patient,provider,test,date}={}){
 if(fictionalConfirmed!==true||!profile||![profile.sendingApplication,profile.sendingFacility,profile.receivingApplication,profile.receivingFacility,control].every(x=>exactId(x)))throw Error("Complete the vendor-approved staging profile and fictional control number.");
 if(typeof date!=="string"||!/^\d{14}$/.test(date)||!exactId(patient?.id)||!/^\d{8}$/.test(patient?.dob||"")||!["M","F","U"].includes(patient?.sex)||!/^\d{10}$/.test(provider?.npi||"")||!exactId(test?.code))throw Error("Complete the fictional patient, provider and test fields.");
 const fields=(name,parts)=>[name,...parts].join("|");
 // Minimal public profile, not an approved full interface: account/billing,
 // specimen, diagnosis, ABN and other segments require vendor specifications.
 return [
 fields("MSH",["^~\\&",profile.sendingApplication,profile.sendingFacility,profile.receivingApplication,profile.receivingFacility,date,"","ORM",control,"T","2.3"]),
 fields("PID",["",patient.id,"","",ascii(patient.last,60)+"^"+ascii(patient.first,60),"",patient.dob,patient.sex]),
 fields("PV1",["","O","","","","",provider.npi]),
 fields("ORC",["NW",control]),
 fields("OBR",["1",control,"",test.code+"^"+ascii(test.name,100)+"^L","","",date])
 ].join("\r")+"\r";
}
export function parseLabcorpAck(body,expectedControl){
 if(typeof body!=="string"||body.length>32768||!exactId(expectedControl))throw Error("Invalid HL7 acknowledgment.");
 const segments=body.trim().split(/\r\n|\r|\n/),msh=segments[0]?.split("|"),msas=segments.filter(x=>x.startsWith("MSA|"));
 if(msh?.[0]!=="MSH"||msh[8]?.split("^")[0]!=="ACK"||msas.length!==1)throw Error("Unrecognized HL7 acknowledgment.");
 const [,code,control]=msas[0].split("|");
 if(!["AA","AE","AR"].includes(code))throw Error("Unrecognized acknowledgment status.");
 // HTTP success without the expected MSA-2 correlation is not approval.
 return {code,correlated:control===expectedControl,accepted:code==="AA"&&control===expectedControl,needsReview:code!=="AA"||control!==expectedControl};
}
const norm=v=>String(v??"").trim().toLowerCase().replace(/\s+/g," ");
const text=(v,max)=>typeof v==="string"?v.slice(0,max):typeof v==="number"&&Number.isFinite(v)?String(v):"";
const critical=new Set(["HH","LL",">","<","AA"]),abnormal=new Set(["H","L","A",...critical]);
export function labcorpResultCandidates(payload,expected){
 // Results API v2 returns one result header per accession. Match against the
 // local immutable order, independently of transport success. A missing or
 // mismatched identity is quarantined, never automatically filed.
 if(!Array.isArray(payload?.data)||!expected||!exactId(expected.control)||!required(expected.account,8)||expected.account.length!==8||!required(expected.first,60)||!required(expected.last,60)||!/^\d{4}-\d{2}-\d{2}$/.test(expected.dob||"")||!/^\d{10}$/.test(expected.npi||"")||!Array.isArray(expected.testCodes)||!expected.testCodes.length)throw Error("Incomplete test order correlation.");
 const seen=new Set(),matched=[],quarantined=[];
 for(const a of payload.data){
  const accession=text(a?.number,80),key=text(a?.key,160),status=text(a?.reportStatus,20);
  const reasons=[];
  if(!accession||!key||!status||!a?.reportDateTime||!Number.isFinite(Date.parse(a.reportDateTime)))reasons.push("Incomplete accession/report identity");
  if(a?.orderingAccount?.number!==expected.account)reasons.push("Ordering account mismatch");
  if(norm(a?.patient?.firstName)!==norm(expected.first)||norm(a?.patient?.lastName)!==norm(expected.last)||a?.patient?.dob!==expected.dob)reasons.push("Patient identity mismatch");
  if(a?.provider?.npi!==expected.npi)reasons.push("Provider mismatch");
  if(!Array.isArray(a?.orderedItems)||!a.orderedItems.length||a.orderedItems.some(t=>!expected.testCodes.includes(t?.testCode)||!Array.isArray(t?.performedItems)))reasons.push("Unexpected or missing test codes");
  if(seen.has(key))reasons.push("Duplicate accession version");
  seen.add(key);
  if(reasons.length){quarantined.push({reasons});continue;}
  const observations=a.orderedItems.flatMap(t=>t.performedItems.map(r=>({testCode:t.testCode,resultCode:text(r.resultCode,80),name:text(r.resultName,160),value:text(r.resultValue,4096),units:text(r.displayUnits||r.units,80),low:text(r.referenceRangeLo,80),high:text(r.referenceRangeHi,80),interpretation:text(r.interpretationCode,12),status:text(r.resultStatus,20),observedAt:text(r.observationDateTime,80)})));
  matched.push({accession,key,reportStatus:status,reportedAt:a.reportDateTime,observations,critical:observations.some(r=>critical.has(r.interpretation)),abnormal:observations.some(r=>abnormal.has(r.interpretation)),final:status==="F",reviewRequired:true});
 }
 return {matched,quarantined,reviewRequired:true,attachedToChart:false};
}
