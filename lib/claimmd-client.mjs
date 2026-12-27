// Claim.MD API v1.19: sandbox protocol client, not connected to live EHR records.
// Request encodings and field names: https://api.claim.md/
// Explicit test-account confirmation is mandatory. No configurable URL, no
// retries (especially for upload), no logging or surfacing upstream data/errors.
const BASE="https://svc.claim.md/services/";
const MAX=16*1024*1024;
export class ClaimMdError extends Error{
 constructor(code,message){super(message);this.name="ClaimMdError";this.code=code;}
}
const fail=(code,msg)=>{throw new ClaimMdError(code,msg)};
const object=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const scalar=x=>typeof x==="string"&&x.length>0&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x);
const cursor=x=>{if(!/^\d{1,30}$/.test(String(x)))fail("input","Invalid Claim.MD cursor or identifier.");return String(x)};
const payer=x=>{if(!scalar(x)||!/^[\w.-]{1,40}$/.test(x))fail("input","Invalid Claim.MD payer ID.");return x};
const fields=(data,required,optional)=>{
 if(!object(data)||Object.keys(data).some(k=>![...required,...optional].includes(k))||required.some(k=>!scalar(data[k]))||Object.values(data).some(v=>!scalar(v)))fail("input","Invalid Claim.MD request fields.");
 return data;
};
async function limitedJson(r){
 if(!r.body)fail("response","Claim.MD returned no response.");
 const reader=r.body.getReader(),decoder=new TextDecoder();let bytes=0,raw="";
 try{for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX)fail("size","Claim.MD response exceeded the limit.");raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 let value;try{value=JSON.parse(raw)}catch{fail("response","Claim.MD did not return JSON.");}
 if(!object(value)||value.error||value.result?.error||value.success==="0"||value.success===false)fail("vendor","Claim.MD rejected the request. Review the test account directly.");
 return value;
}
// Configured by a test operator only; no API endpoint accepts a key, fixture,
// arbitrary request or vendor data. All results remain server/CLI-side.
export function createClaimMdTestClient({accountKey,testAccountConfirmed,fetchImpl=fetch,now=Date.now}={}){
 if(testAccountConfirmed!==true||!scalar(accountKey))fail("disabled","A confirmed separate Claim.MD test account and test AccountKey are required.");
 let calls=[];
 async function request(endpoint,data={},file){
  const time=now();calls=calls.filter(t=>time-t<60000);if(calls.length>=90)fail("rate-limit","Claim.MD test rate limit reached.");
  calls.push(time);
  let body;
  if(file){body=new FormData();body.set("AccountKey",accountKey);body.set("Filename",file.name);body.set("File",new Blob([file.bytes]),file.name);}
  else body=new URLSearchParams({AccountKey:accountKey,...data});
  let r;try{r=await fetchImpl(BASE+endpoint+"/",{method:"POST",headers:{Accept:"application/json"},body,redirect:"error",signal:AbortSignal.timeout(100000)});}
  catch{fail("network","Claim.MD request failed or timed out. Do not automatically repeat an upload. Reconcile in the vendor portal first.");}
  if(!r.ok)fail(r.status===429?"rate-limit":"http","Claim.MD test request failed (HTTP "+r.status+").");
  return limitedJson(r);
 }
 return Object.freeze({
  payerList:id=>request("payerlist",{payerid:payer(id)}),
  // Documented provider/patient input for fictional self or dependent.
  eligibility:data=>{
   const d=fields(data,["ins_name_l","ins_name_f","payerid","pat_rel","fdos","prov_npi","prov_taxid"],["ins_number","ins_dob","ins_sex","service_code","prov_taxid_type","prov_name_l","prov_name_f","prov_taxonomy","prov_addr_1","prov_city","prov_state","prov_zip","pat_name_l","pat_name_f","pat_dob","pat_sex"]);
   if(!["18","G8"].includes(d.pat_rel)||!/^\d{8}$/.test(d.fdos)||!/^\d{10}$/.test(d.prov_npi)||!/^\d{9}$/.test(d.prov_taxid)||d.pat_rel==="G8"&&!["pat_name_l","pat_name_f","pat_dob"].every(k=>scalar(d[k])))fail("input","Invalid fictional eligibility details.");
   payer(d.payerid);return request("eligdata",d);
  },
  // A vendor-approved fictional 837P/837I or JSON/XML/CSV fixture must be
  // supplied by the test operator; this does not serialize real EHR claims.
  uploadFixture:({filename,bytes,fictionalConfirmed}={})=>{
   if(fictionalConfirmed!==true||typeof filename!=="string"||!/^fictional[-\w]{1,80}\.(?:837|txt|json|xml|csv)$/i.test(filename)||!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>2*1024*1024)fail("input","Provide a vendor-approved fictional test fixture only.");
   return request("upload",{}, {name:filename,bytes});
  },
  responses:(last="0")=>request("response",{ResponseID:cursor(last)}),
  eraList:(last="0",page=1)=>request("eralist",{ERAID:cursor(last),Page:cursor(page),NewOnly:"0"}),
  era835:id=>request("era835",{eraid:cursor(id)}),
  eraData:id=>request("eradata",{eraid:cursor(id)})
 });
}
