// Generic illustrative HL7 v2.5.1 profile for synthetic certification fixtures.
// Not a Premier/Intelerad or RadNet/DeepHealth companion guide. No transport,
// patient-record reads, chart writes, automatic retry, or image URL construction.
import { createHash } from "node:crypto";

const fail=()=>{throw new Error("Invalid synthetic radiology interface fixture.")};
const id=v=>typeof v==="string"&&/^[A-Za-z0-9_.-]{1,80}$/.test(v);
const npi=v=>typeof v==="string"&&/^\d{10}$/.test(v);
const printable=(v,max=120)=>typeof v==="string"&&v.length>0&&v.length<=max&&/^[\x20-\x7e]+$/.test(v);
const escaped=v=>v.replace(/[\\|^~&]/g,x=>({"\\":"\\E\\","|":"\\F\\","^":"\\S\\","~":"\\R\\","&":"\\T\\"})[x]);
const unescape=v=>{
 if(!printable(v,16000))fail();
 const chunks=v.split("\\");
 if(chunks.length%2!==1)fail();
 return chunks.map((x,i)=>{
  if(i%2===0){if(/[|^~&]/.test(x))fail();return x}
  if(!/^[EFSRT]$/.test(x))fail();return {E:"\\",F:"|",S:"^",R:"~",T:"&"}[x];
 }).join("");
};
function dateOk(v,full=false){
 if(typeof v!=="string"||!(full?/^\d{14}$/:/^\d{8}$/).test(v))return false;
 const year=+v.slice(0,4),month=+v.slice(4,6),day=+v.slice(6,8);
 if(year<1900||month<1||month>12||day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate())return false;
 return !full||(+v.slice(8,10)<24&&+v.slice(10,12)<60&&+v.slice(12,14)<60);
}
function requireProfile(p){
 if(!p||![p.sendingApplication,p.sendingFacility,p.receivingApplication,p.receivingFacility].every(id))fail();
 if(p.sendingApplication===p.receivingApplication&&p.sendingFacility===p.receivingFacility)fail();
 return p;
}
const segment=(name,fields)=>[name,...fields].join("|");
const numbered=(name,fields)=>{
 const values=Array(Math.max(...Object.keys(fields).map(Number))).fill("");
 for(const [n,v] of Object.entries(fields))values[+n-1]=v;
 return segment(name,values);
};
function msh(profile,control,at,type,reverse=false){
 return segment("MSH",["^~\\&",...(reverse?[profile.receivingApplication,profile.receivingFacility,profile.sendingApplication,profile.sendingFacility]:[profile.sendingApplication,profile.sendingFacility,profile.receivingApplication,profile.receivingFacility]),at,"",type,control,"T","2.5.1"]);
}
function fixture(input){
 const {fictionalConfirmed,profile,control,orderId,patient,provider,exam,at}=input||{};
 if(fictionalConfirmed!==true||!id(control)||!id(orderId)||!id(patient?.id)||!printable(patient?.first,60)||!printable(patient?.last,60)||!dateOk(patient?.dob)||!["M","F","U","O"].includes(patient?.sex)||!npi(provider?.npi)||!id(exam?.code)||!printable(exam?.name,120)||!dateOk(at,true))fail();
 requireProfile(profile);
 return input;
}
const patientId=(patient,p)=>patient.id+"^^^"+p.sendingFacility+"^PI";
const patientSegment=(patient,profile)=>numbered("PID",{1:"1",3:patientId(patient,profile),5:escaped(patient.last)+"^"+escaped(patient.first),7:patient.dob,8:patient.sex});
const placer=(orderId,profile)=>orderId+"^"+profile.sendingFacility;
const examCode=exam=>exam.code+"^"+escaped(exam.name)+"^L";
export function buildRadiologyTestOrder(input){
 const {profile,control,orderId,patient,provider,exam,at}=fixture(input);
 return [
  msh(profile,control,at,"ORM^O01^ORM_O01"),
  patientSegment(patient,profile),
  numbered("ORC",{1:"NW",2:placer(orderId,profile),12:provider.npi}),
  numbered("OBR",{1:"1",2:placer(orderId,profile),4:examCode(exam),16:provider.npi})
 ].join("\r")+"\r";
}
function readMessage(body,profile,type){
 requireProfile(profile);
 if(typeof body!=="string"||body.length>256000||!body.length||/[^\x20-\x7e\r\n]/.test(body))fail();
 const rows=body.replace(/(?:\r\n|\r|\n)$/,"").split(/\r\n|\r|\n/).map(row=>row.split("|"));
 const h=rows[0];
 if(rows.length>300||rows.some(row=>!(/^[A-Z][A-Z0-9]{2}$/.test(row[0])))||rows.filter(row=>row[0]==="MSH").length!==1||h[0]!=="MSH"||h[1]!=="^~\\&"||h[2]!==profile.receivingApplication||h[3]!==profile.receivingFacility||h[4]!==profile.sendingApplication||h[5]!==profile.sendingFacility||!dateOk(h[6],true)||h[8]?.split("^")[0]!==type||!id(h[9])||h[10]!=="T"||h[11]!=="2.5.1")fail();
 return {h,rows};
}
function single(rows,name){const found=rows.filter(row=>row[0]===name);if(found.length!==1)fail();return found[0]}
export function parseRadiologyTestAck(body,expected){
 const {profile,control}=fixture(expected);
 const {rows}=readMessage(body,profile,"ACK");
 const a=single(rows,"MSA");
 if(!["AA","AE","AR"].includes(a[1])||!id(a[2]))fail();
 const correlated=a[2]===control,accepted=a[1]==="AA"&&correlated;
 return {code:a[1],correlated,accepted,needsReview:!accepted,orderState:accepted?"Acknowledged (not performed)":"Reconcile before retry"};
}
const uidOk=v=>typeof v==="string"&&v.length<=64&&/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))+$/.test(v);
// Review-only normalization of a single report with exact clinic/order/patient
// correlation. Unsupported syntax, ambiguity, and unknown versions fail closed.
// A persisted inbox and provider signoff are deliberately not part of this helper.
export function radiologyTestReportCandidate(body,expected,{seenMessageControls=[]}={}){
 const {profile,orderId,patient,provider,exam}=fixture(expected);
 if(!Array.isArray(seenMessageControls)||seenMessageControls.some(x=>!id(x)))fail();
 const quarantine=reason=>({matched:false,quarantined:true,reason,reviewRequired:true,attachedToChart:false});
 let msg;
 try{msg=readMessage(body,profile,"ORU")}catch{return quarantine("Unrecognized or wrong-site test message")}
 try{
  const {h,rows}=msg;
  if(h[8].split("^")[1]!=="R01"||!/^MSH,PID,(?:ORC,)?OBR(?:,OBX)+$/.test(rows.map(r=>r[0]).join(",")))return quarantine("Unsupported report structure");
  if(seenMessageControls.includes(h[9]))return quarantine("Duplicate message control");
  const p=single(rows,"PID"),o=single(rows,"OBR");
  const orderRows=rows.filter(r=>r[0]==="ORC");
  const expectedPlacer=placer(orderId,profile);
  if(p[3]!==patientId(patient,profile)||p[5]?.split("^").length!==2||unescape(p[5].split("^")[0])!==patient.last||unescape(p[5].split("^")[1])!==patient.first||p[7]!==patient.dob)return quarantine("Patient identity mismatch");
  if(o[2]!==expectedPlacer||orderRows.length>1||(orderRows.length===1&&(orderRows[0][2]!==expectedPlacer||(orderRows[0][3]&&orderRows[0][3]!==o[3]))))return quarantine("Order identity mismatch");
  if(o[4]?.split("^")[0]!==exam.code||o[16]?.split("^")[0]!==provider.npi)return quarantine("Exam or ordering provider mismatch");
  const accession=o[3]?.split("^");
  if(accession?.length!==2||!id(accession[0])||accession[1]!==profile.receivingFacility||!dateOk(o[22],true)||!["P","F","C"].includes(o[25]))return quarantine("Incomplete accession or report version");
  const report=[],flags=new Set(),obxIds=new Set();
  let studyUid="";
  for(const x of rows.filter(r=>r[0]==="OBX")){
   if(!id(x[1])||obxIds.has(x[1])||!["P","F","C"].includes(x[11])||(o[25]!=="P"&&x[11]==="P"))return quarantine("Incomplete or inconsistent observation status");
   obxIds.add(x[1]);
   const code=x[3]?.split("^")[0];
   if(!id(code))return quarantine("Observation identifier missing");
   // Illustrative local code only. Vendor must confirm DICOM UID location.
   if(code==="STUDY_UID"){
    if(studyUid||x[2]!=="ST"||!uidOk(x[5]))return quarantine("Invalid study reference");
    studyUid=x[5];
   }else{
    if(!["TX","FT","ST"].includes(x[2]))return quarantine("Unsupported report observation type");
    report.push({code,text:unescape(x[5]),status:x[11]});
   }
   if(x[8])for(const flag of x[8].split("~")){
    if(!/^[A-Z<>]{1,3}$/.test(flag))return quarantine("Unsupported interpretation flag");
    flags.add(flag);
   }
  }
  if(!report.length)return quarantine("Narrative report missing");
  const abnormal=[...flags].some(f=>["H","L","A","HH","LL","AA",">","<"].includes(f));
  const critical=[...flags].some(f=>["HH","LL","AA",">","<"].includes(f));
  const revisionKey=createHash("sha256").update(JSON.stringify([profile.receivingApplication,profile.receivingFacility,orderId,accession[0],o[22],o[25],report,studyUid,[...flags]])).digest("hex");
  return {matched:true,quarantined:false,accession:accession[0],messageControl:h[9],revisionKey,reportStatus:o[25],orderState:o[25]==="P"?"Preliminary report available":o[25]==="C"?"Corrected report available":"Final report available",reportedAt:o[22],report,studyUid,flags:[...flags],abnormal,critical,reviewRequired:true,attachedToChart:false};
 }catch{return quarantine("Malformed or unsupported report fields")}
}
// Deterministic fictional data only. No user-supplied clinical information.
export function fictionalRadiologyFixtures(){
 const profile={sendingApplication:"EDGE-TEST",sendingFacility:"CLINIC-TEST",receivingApplication:"RIS-TEST",receivingFacility:"VENDOR-TEST"};
 const input={fictionalConfirmed:true,profile,control:"TEST-MSG-1",orderId:"TEST-ORDER-1",patient:{id:"TEST-PATIENT",first:"Synthetic",last:"Example",dob:"19800101",sex:"U"},provider:{npi:"1111111112"},exam:{code:"TEST-XR",name:"Synthetic radiograph"},at:"20260101120000"};
 const ack=code=>msh(profile,"TEST-ACK-1",input.at,"ACK^O01^ACK",true)+"\r"+segment("MSA",[code,input.control])+"\r";
 const report=({status="F",flag="N",control="TEST-RESULT-1",accession="TEST-ACCESSION",patient:pt=input.patient,provider:dr=input.provider,exam:ex=input.exam,orderId:oid=input.orderId,studyUid="1.2.826.0.1.3680043.10.999.1",text="Synthetic report only; no clinical finding."}={})=>[
  msh(profile,control,input.at,"ORU^R01^ORU_R01",true),
  patientSegment(pt,profile),
  numbered("OBR",{1:"1",2:placer(oid,profile),3:accession+"^"+profile.receivingFacility,4:examCode(ex),16:dr.npi,22:input.at,25:status}),
  numbered("OBX",{1:"1",2:"TX",3:"REPORT^Narrative^L",5:escaped(text),8:flag,11:status}),
  numbered("OBX",{1:"2",2:"ST",3:"STUDY_UID^Study instance UID^L",5:studyUid,11:status})
 ].join("\r")+"\r";
 return {input,ack,report};
}
export function runRadiologySyntheticExchange(){
 const {input,ack,report}=fictionalRadiologyFixtures();
 const order=buildRadiologyTestOrder(input),accepted=parseRadiologyTestAck(ack("AA"),input);
 const final=radiologyTestReportCandidate(report(),input);
 const corrected=radiologyTestReportCandidate(report({status:"C",control:"TEST-RESULT-2",flag:"HH"}),input);
 const wrong=radiologyTestReportCandidate(report({patient:{...input.patient,id:"OTHER-TEST-PATIENT"}}),input);
 const duplicate=radiologyTestReportCandidate(report(),input,{seenMessageControls:[final.messageControl]});
 const checks=[
  {label:"Synthetic ORM imaging order",passed:order.includes("\rOBR|")},
  {label:"Correlated ACK (receipt, not completion)",passed:accepted.accepted},
  {label:"Final ORU report and study-reference candidate",passed:final.matched&&final.reviewRequired&&uidOk(final.studyUid)},
  {label:"Corrected report and critical flag preserved",passed:corrected.matched&&corrected.critical&&corrected.revisionKey!==final.revisionKey},
  {label:"Wrong patient quarantined",passed:wrong.quarantined},
  {label:"Duplicate message quarantined",passed:duplicate.quarantined}
 ];
 return {checks,passed:checks.every(x=>x.passed),liveConnectionAvailable:false,transmitted:false,attachedToChart:false};
}
