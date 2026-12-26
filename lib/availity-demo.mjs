// Availity's APPROVED Demo product only. Fixed, synthetic requests; never
// accepts a patient, payer route, claim, URL, scope or payload from a caller.
// The product reference uses api.availity.com/v1 (not a configurable host).
const BASE = "https://api.availity.com/v1";
const SCOPE = "healthcare-hipaa-transactions-demo healthcare-hipaa-transactions-demo-demo";
const SCOPE_WORDS = new Set(SCOPE.split(" "));
const MAX_BYTES = 512 * 1024;
const COVERAGE_BODY = Object.freeze({
  payerId:"DEMO-PAYER", providerUserId:"EDGE-DEMO", providerNpi:"1234567893",
  providerLastName:"DEMO", asOfDate:"2025-01-01", serviceType:"30",
  memberId:"DEMO-MEMBER", patientBirthDate:"1990-01-01",
  patientLastName:"DEMO", patientFirstName:"TEST", patientGender:"M",
  patientState:"FL", subscriberRelationship:"18"
});
const CLAIM_BODY = Object.freeze({
  "payer.id":"DEMO-PAYER", "submitter.id":"EDGE-DEMO", "submitter.lastName":"DEMO",
  "providers.npi":"1234567893","providers.lastName":"DEMO",
  "subscriber.memberId":"DEMO-MEMBER","subscriber.lastName":"DEMO","subscriber.firstName":"TEST",
  "patient.lastName":"DEMO","patient.firstName":"TEST","patient.birthDate":"1990-01-01",
  "patient.genderCode":"M","patient.subscriberRelationshipCode":"18",
  "fromDate":"2025-01-01","toDate":"2025-01-01","claimNumber":"DEMO-CLAIM","claimAmount":"100.00"
});
const coverage = (label, mock, expected) => ({
  label, path:"/coverages", method:"POST", body:COVERAGE_BODY, mock, expected, kind:"coverage"
});
const definitions = Object.freeze({
  "coverage-complete":coverage("Eligibility — completed","Coverages-Complete-i",200),
  "coverage-provider-error":coverage("Eligibility — provider rejected","Coverages-PayerError1-i",200),
  "coverage-member-error":coverage("Eligibility — invalid subscriber","Coverages-PayerError2-i",200),
  "coverage-pending":coverage("Eligibility — pending","Coverages-InProgress-i",202),
  "coverage-retry":coverage("Eligibility — retrying","Coverages-Retrying-i",202),
  "coverage-validation":coverage("Eligibility — request validation error","Coverages-RequestError1-i",400),
  "coverage-validation-2":coverage("Eligibility — alternate validation error","Coverages-RequestError2-i",400),
  "cost-estimate":{label:"Professional cost estimate — completed",path:"/professional-claims/123",method:"GET",mock:"CCEP-Success-i",expected:200,kind:"estimate"},
  // The product lists these two APIs, but the current public reference does
  // not publish scenario IDs. These are explicit mock-header probes only.
  "claim-status":{label:"Claim status — demo availability probe",path:"/claim-statuses",method:"POST",body:CLAIM_BODY,methodOverride:true,expected:200,kind:"claim"},
  "payer-list":{label:"Payer directory — demo availability probe",path:"/availity-payer-list?payerId=591209257&transactionType=276",method:"GET",expected:200,kind:"payer"}
});
export const demoScenarios = Object.freeze(Object.keys(definitions));
export const demoOptions = Object.freeze(demoScenarios.map(id=>Object.freeze({id,label:definitions[id].label,documented:!!definitions[id].mock})));
const owns=(obj,key)=>typeof key==="string"&&Object.hasOwn(obj,key);
const object=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
const count=v=>Array.isArray(v)?v.length:0;
const limitArray=v=>Array.isArray(v)?v.slice(0,30):[];
const statusCode=v=>typeof v==="string"&&/^[A-Z0-9]{1,3}$/i.test(v)?v:null;
const money=v=>(typeof v==="number"||typeof v==="string"&&/^\d{1,9}(\.\d{1,2})?$/.test(v))&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=999999999?Number(v):null;
const fail=(code,message)=>{throw new DemoError(code,message);};
export class DemoError extends Error {
  constructor(code,message){super(message);this.name="DemoError";this.code=code;}
}
export function demoConfiguration(env=process.env){
  const enabled=env.EDGE_AVAILITY_DEMO_ENABLED==="1";
  const configured=typeof env.EDGE_AVAILITY_DEMO_CLIENT_ID==="string"&&!!env.EDGE_AVAILITY_DEMO_CLIENT_ID.trim()
    &&typeof env.EDGE_AVAILITY_DEMO_CLIENT_SECRET==="string"&&!!env.EDGE_AVAILITY_DEMO_CLIENT_SECRET.trim();
  return {enabled,configured,available:enabled&&configured};
}
async function readJson(response){
  // Do not expose upstream text or arbitrary headers (even on error).
  if(!response.body)return null;
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let bytes=0,body="";
  try {
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>MAX_BYTES)fail("response-size","Availity response exceeded the sandbox size limit.");
      body+=decoder.decode(value,{stream:true});
    }
    body+=decoder.decode();
    if(!body.trim())return null;
    try{return JSON.parse(body);}catch{fail("invalid-json","Availity did not return valid JSON.");}
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
// Availity returns eligibility as a list: {totalCount,coverages:[{statusCode,plans,...}]}.
// The fixed demo requests describe one synthetic member, so exactly one entry is expected.
const coverageRecord=data=>{
  if(!object(data)||!Object.hasOwn(data,"coverages"))return data;
  return Array.isArray(data.coverages)&&data.coverages.length===1&&object(data.coverages[0])?data.coverages[0]:null;
};
const safeSummary=(kind,data)=>{
  // Only explicitly allowlisted aggregate fields and numeric benefit values.
  // Never return payer/vendor IDs, names, member data, record IDs or raw text.
  if(kind==="coverage"){
    if(!object(data))return null;
    const plans=limitArray(data.plans),benefits=[];
    for(const plan of plans){
      for(const benefit of limitArray(plan?.benefits)){
        for(const [field,type] of [["coPayment","Copayment"],["deductibles","Deductible"],["outOfPocket","Out of pocket"],["coInsurance","Coinsurance"]]){
          for(const [net,network] of [["inNetwork","In network"],["outOfNetwork","Out of network"],["noNetwork","Not specified"],["notApplicableNetwork","Not applicable"]]){
            for(const b of limitArray(benefit?.amounts?.[field]?.[net])){
              if(benefits.length>=30)break;
              const amount=money(b?.amount),total=money(b?.total),remaining=money(b?.remaining);
              if(amount!==null||total!==null||remaining!==null)benefits.push({type,network,amount,total,remaining,units:["USD","Dollars","Percent","%"].includes(b?.units)?b.units:null});
            }
          }
        }
      }
    }
    return {statusCode:statusCode(data.statusCode),planCount:count(data.plans),planStatusCodes:plans.map(p=>statusCode(p?.statusCode)).filter(Boolean),validationCount:count(data.validationMessages),benefits};
  }
  if(kind==="claim"&&object(data)&&Array.isArray(data.claimStatuses)){
    return {claimCount:count(data.claimStatuses),statusCode:statusCode(data.statusCode),validationCount:count(data.validationMessages)};
  }
  if(kind==="payer"&&Array.isArray(data))return {payerCount:data.length};
  if(kind==="estimate"&&object(data)){
    return {statusCode:statusCode(data.statusCode),serviceLineCount:count(data.claimInformation?.serviceLines),validationCount:count(data.validationMessages)};
  }
  return null;
};
const validShape=(kind,data,summary,status)=>{
  if(!summary)return false;
  if(status!==200)return true;
  if(kind==="coverage"||kind==="estimate")return !!summary.statusCode||Array.isArray(data.plans)||object(data.claimInformation);
  return true;
};
export function createAvailityDemoClient({env=process.env,fetchImpl=(...args)=>globalThis.fetch(...args),now=()=>Date.now()}={}){
  // One in-flight run per process; bounded per-process cap, not a distributed
  // quota. Availity's 500/day and 5/sec subscription limits still apply.
  let cached=null,inFlight=false,lastStart=-Infinity,day="",runs=0;
  const config=()=>demoConfiguration(env);
  async function request(path,{method="GET",headers={},body}={}){
    try{
      return await fetchImpl(BASE+path,{method,headers,body,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
    }catch{fail("network","Availity is unreachable or the sandbox request timed out.");}
  }
  async function getToken(){
    if(cached&&cached.until>now())return cached.token;
    const form=new URLSearchParams({grant_type:"client_credentials",client_id:env.EDGE_AVAILITY_DEMO_CLIENT_ID,client_secret:env.EDGE_AVAILITY_DEMO_CLIENT_SECRET,scope:SCOPE});
    const r=await request("/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"},body:form});
    if(!r.ok){
      await r.body?.cancel().catch(()=>{});
      fail(r.status===429?"rate-limit":"authentication",r.status===429?"Availity throttled the token request. Try later.":"Availity rejected demo authentication. Verify the demo subscription and credentials.");
    }
    const data=await readJson(r);
    if(!object(data)||typeof data.access_token!=="string"||!/^[\x21-\x7e]{1,8192}$/.test(data.access_token)||typeof data.token_type!=="string"||data.token_type.toLowerCase()!=="bearer"){
      fail("authentication","Availity did not return a usable bearer token.");
    }
    if(data.scope!==undefined){
      const scopes=typeof data.scope==="string"?data.scope.trim().split(/\s+/):[];
      if(!scopes.includes("healthcare-hipaa-transactions-demo")||scopes.some(s=>!SCOPE_WORDS.has(s)))fail("scope","Token scope is not limited to the approved Demo product.");
    }
    const ttl=Number(data.expires_in);
    if(Number.isFinite(ttl)&&ttl>20)cached={token:data.access_token,until:now()+Math.min(ttl-15,285)*1000};
    return data.access_token;
  }
  async function run(scenario){
    if(!owns(definitions,scenario))fail("scenario","Choose an allowlisted Availity demo scenario.");
    if(!config().available)fail("disabled","Availity demo is disabled or its server-side credentials are missing.");
    const start=now(),today=new Date(start).toISOString().slice(0,10);
    if(today!==day){day=today;runs=0;}
    if(inFlight||start-lastStart<1500||runs>=100)fail("local-limit","Sandbox test limit reached. Wait before running another test.");
    inFlight=true;lastStart=start;runs++;
    try{
      const def=definitions[scenario],token=await getToken();
      const headers={Authorization:"Bearer "+token,Accept:"application/json","X-Api-Mock-Response":"true"};
      if(def.mock)headers["X-Api-Mock-Scenario-ID"]=def.mock;
      if(def.body)headers["Content-Type"]="application/x-www-form-urlencoded";
      if(def.methodOverride)headers["X-HTTP-Method-Override"]="GET";
      const r=await request(def.path,{method:def.method,headers,body:def.body?new URLSearchParams(def.body):undefined});
      if(r.status===401)cached=null;
      const mockConfirmed=r.headers.get("X-Api-Mock-Response")?.trim().toLowerCase()==="true";
      const result={scenario,documentedScenario:!!def.mock,expectedHttpStatus:def.expected,httpStatus:r.status,mockConfirmed,passed:false,summary:null,actualClaimSent:false,actualPaymentPosted:false};
      if(!mockConfirmed){
        await r.body?.cancel().catch(()=>{});
        return {...result,outcome:"unconfirmed",message:"No confirmed Availity mock response. The response was discarded; do not consider this a passed sandbox test."};
      }
      const body=await readJson(r),data=def.kind==="coverage"?coverageRecord(body):body;
      const summary=safeSummary(def.kind,data);
      const expected=r.status===def.expected;
      // Pending/validation scenarios verify protocol response, not a final
      // coverage outcome. They intentionally never poll or retry the vendor.
      const shape=r.status!==200||validShape(def.kind,data,summary,r.status);
      return {...result,passed:expected&&shape,summary, outcome:expected&&shape?"verified":r.status===202?"pending":"unexpected",
        message:expected&&shape?"Confirmed mock response with expected HTTP status. This is synthetic, not payer verification.":"Confirmed mock response did not match the expected status or response structure."};
    }finally{inFlight=false;}
  }
  return {config,run};
}
export const availityDemoClient=createAvailityDemoClient();
