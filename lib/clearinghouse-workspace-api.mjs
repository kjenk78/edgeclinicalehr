// Dedicated server-only collections. Never included in /api/session or /api/records.
import { HttpError } from "./api.mjs";
import { store } from "./store.mjs";
import { claimmdDemoClient, claimmdDemoScenarios } from "./claimmd-demo.mjs";
import { claimmdChecklist, claimmdAttestations } from "./claimmd-setup.mjs";
import { profiles } from "./clearinghouse-preflight.mjs";
import { availityDemoClient, demoOptions, demoScenarios, DemoError } from "./availity-demo.mjs";
import { cleanSetup, payerRoutes, setupReadiness, setupValues, validNpi } from "./clearinghouse-setup.mjs";
import { transactions, enrollmentStages, accountStages, vendors, scenarios, hash, heldKey, prepareWorksheet, simulateWorkflow, clearinghouseCapabilities } from "./clearinghouse-workflow.mjs";

const fail=(status,message)=>{throw new HttpError(status,message)};
const admin=me=>me?.kind==="admin"&&me.role==="Administrator";
const allowed=me=>!!me?.uid&&(admin(me)||me.kind==="staff"&&["Billing","Subadministrator"].includes(me.role));
const id=v=>typeof v==="string"&&/^[\w-]{1,120}$/.test(v);
const str=v=>typeof v==="string"?v.trim():"";
const key=(...parts)=>hash(parts);
const CLAIMMD="claimmdOnboarding";
const CONFIG="clearinghouseOnboarding",ROUTES="clearinghouseRoutes",QUEUE="clearinghouseLocalHolds",AUDIT="clearinghouseLocalAudit";
function requireKeys(body,keys){
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!keys.includes(k)))fail(400,"Invalid request fields.");
}
async function record(coll,rid,clinic){
  if(!id(rid))return null;
  const row=await store.get("records",coll+"__"+rid);
  if(!row||row.coll!==coll||row.clinic!==clinic)return null;
  const data=JSON.parse(row.data);
  return data?.id===rid&&(coll==="clinics"?rid===clinic:data.clinic===clinic)?data:null;
}
async function records(coll,clinic){
  const rows=await store.query("records",[["coll",coll],["clinic",clinic]]);
  return rows.map(r=>JSON.parse(r.data)).filter(r=>r.clinic===clinic&&id(r.id));
}
async function clinicConfig(clinic){
  const pref=await store.get("insuranceBillingSettings",clinic);
  const vendor=vendors.includes(pref?.vendor)?pref.vendor:null;
  const persisted=vendor?await store.get(CONFIG,key(clinic,vendor)):null;
  return {vendor,transport:vendor&&profiles[vendor].transport.includes(persisted?.transport)?persisted.transport:null,accountStage:accountStages.includes(persisted?.accountStage)?persisted.accountStage:"Not started"};
}
function audit(clinic,me,event,reference){
  return {coll:AUDIT,id:crypto.randomUUID(),fields:{clinic,at:new Date().toISOString(),actor:me.uid,event,reference}};
}
async function context(clinic,worksheet,kind,patientStatus){
  const w=await record("claims",worksheet,clinic);
  if(!w)fail(404,"Worksheet not found.");
  const [p,n,billing,payers,creds,config]=await Promise.all([
    record("patients",w.patient,clinic),record("notes",w.note,clinic),records("billingProfiles",clinic),
    records("payers",clinic),records("providerCredentials",clinic),clinicConfig(clinic)
  ]);
  const b=billing.length===1?billing[0]:null;
  const nameMatch=(a,b)=>str(a).toLowerCase()===str(b).toLowerCase();
  const matches=payers.filter(x=>x.active!==false&&(w.payerRef?x.id===w.payerRef:nameMatch(x.name,w.ins)));
  const payer=matches.length===1?matches[0]:null;
  const credentials=creds.filter(x=>x.active!==false&&nameMatch(x.provider,w.provider));
  const credential=credentials.length===1?credentials[0]:null;
  const route=config.vendor&&payer?await store.get(ROUTES,key(clinic,config.vendor,payer.id,kind==="professional"?"837P":"837I")):null;
  return {w,config,result:prepareWorksheet({clinic,worksheet:w,patient:p,note:n,billing:b,payer,credential,route,config,kind,patientStatus})};
}
// One screen for everything a clinic must supply before its clearinghouse connection can be requested.
async function setupState(me,clinic,c){
  const [config,bps,creds,ps,identifiers]=await Promise.all([clinicConfig(clinic),records("billingProfiles",clinic),records("providerCredentials",clinic),records("payers",clinic),store.get("clinicIdentifiers",clinic)]);
  if(bps.length>1)fail(409,"This clinic has more than one billing profile. Contact support before changing billing setup.");
  const billing=bps[0]||null,{values,sources}=setupValues({clinic:c,billing,identifiers,admin:admin(me)});
  const providers=creds.filter(x=>x.active!==false).map(x=>({id:x.id,name:str(x.provider),npi:str(x.npi),npiValid:validNpi(x.npi),taxonomy:str(billing?.providers?.[x.id]?.taxonomy)})).sort((a,b)=>a.name.localeCompare(b.name));
  const claimmdRoutes=config.vendor==="claimmd"?await store.query(ROUTES,[["clinic",clinic],["vendor","claimmd"]]):[];
  const vendorRoute=(payer,transaction)=>claimmdRoutes.find(r=>r.payer===payer&&r.transaction===transaction);
  const payers=ps.filter(x=>x.active!==false).map(x=>({id:x.id,name:str(x.name),payerId:config.vendor==="claimmd"?str(vendorRoute(x.id,"837P")?.externalPayerId):str(x.payerIdP)||str(x.payerIdI),submit:str(x.submit)||"Electronic",claims:config.vendor==="claimmd"?str(vendorRoute(x.id,"837P")?.enrollment)||"Not started":str(x.edi)||"Not started",remittance:config.vendor==="claimmd"?str(vendorRoute(x.id,"835")?.enrollment)||"Not started":str(x.era)||"Not started"})).sort((a,b)=>a.name.localeCompare(b.name));
  // Readiness reflects saved values only; offered values count after Save.
  const saved=setupValues({clinic:null,billing,identifiers:null,admin:false}).values;
  return {config,billing,identifiers,ps,creds,view:{clinic,clinicName:str(c.name),practiceAddress:str(c.address),vendor:config.vendor,vendors,canChooseVendor:admin(me),
    rev:str(billing?.updatedAt),values,sources,identifiersOnFile:!admin(me)&&!!(identifiers?.npi&&!values.npi||identifiers?.ein&&!values.taxId),providers,payers,readiness:setupReadiness({values:saved,vendor:config.vendor,providers,payers,claimmdRoutes})}};
}
async function saveSetup(me,clinic,c,body){
  requireKeys(body,["clinic","rev","vendor","values","providers"]);
  const state=await setupState(me,clinic,c),{billing,creds,ps,identifiers}=state;
  if(body.rev!==state.view.rev)fail(409,"Someone else updated this billing setup. Reopen it to see their changes.");
  if(body.vendor!==null&&!vendors.includes(body.vendor))fail(400,"Choose a clearinghouse from the list.");
  if(!admin(me)&&body.vendor!==state.config.vendor)fail(403,"Only an organization administrator can choose the clearinghouse.");
  const {values:v,errors}=cleanSetup(body.values);
  if(!body.providers||typeof body.providers!=="object"||Array.isArray(body.providers))fail(400,"Invalid provider details.");
  const providers={...(billing?.providers||{})};
  for(const [pid,tax] of Object.entries(body.providers)){
    if(!creds.some(x=>x.id===pid)||typeof tax!=="string")fail(400,"Invalid provider details.");
    const t=tax.trim().toUpperCase();
    if(t&&!/^[0-9A-Z]{9}X$/.test(t))errors["provider_"+pid]="Taxonomy codes have 10 characters and end in X.";
    else if(t||providers[pid])providers[pid]={...(providers[pid]||{}),taxonomy:t};
  }
  if(Object.keys(errors).length)return {saved:false,errors};
  const now=new Date().toISOString(),item={...(billing||{id:"bp-"+clinic}),clinic,entity:v.entity,legalName:v.legalName,dba:v.dba,npi:v.npi,taxonomy:v.taxonomy,taxIdType:v.taxIdType,taxId:v.taxId,phone:v.phone,
    addr:{line1:v.line1,line2:v.line2,city:v.city,state:v.state,zip:v.zip},ediContact:v.contactName,ediContactPhone:v.contactPhone,ediContactEmail:v.contactEmail,ediContactInfo:v.contactPhone||v.contactEmail,
    signerName:v.signerName,signerTitle:v.signerTitle,signerEmail:v.signerEmail,clearinghouseCustomerId:v.customerId,submitterId:v.submitterId,receiverId:v.receiverId,providers,updatedAt:now,updatedBy:me.name||me.email||me.role};
  if(body.vendor)item.clearinghouse=({availity:"Availity",inovalon:"Inovalon",claimmd:"Claim.MD"})[body.vendor];
  const writes=[{coll:"records",id:"billingProfiles__"+item.id,fields:{coll:"billingProfiles",rid:item.id,clinic,patient:"",data:JSON.stringify(item),updatedAt:now,updatedBy:me.uid}},audit(clinic,me,"Billing connection details saved",item.id)];
  if(admin(me)){
    if(body.vendor!==state.config.vendor)writes.push({coll:"insuranceBillingSettings",id:clinic,fields:{clinic,vendor:body.vendor||"",updatedAt:now,updatedBy:me.uid}});
    // Fill blank clinic identifiers so the same NPI and EIN aren't typed twice. Existing values stay.
    const npi=identifiers?.npi||(v.entity==="Organization"?v.npi:""),ein=identifiers?.ein||(v.taxIdType==="EIN"?v.taxId:"");
    if(npi!==(identifiers?.npi||"")||ein!==(identifiers?.ein||""))writes.push({coll:"clinicIdentifiers",id:clinic,fields:{clinic,npi,ein,licenseNumber:identifiers?.licenseNumber||"",updatedAt:now,updatedBy:me.uid}});
    if(body.vendor&&body.vendor!=="claimmd")for(const p of ps)for(const route of payerRoutes(p)){
      const rid=key(clinic,body.vendor,p.id,route.transaction),old=await store.get(ROUTES,rid);
      if(old&&(old.source!=="payer list"||old.externalPayerId===route.externalPayerId&&old.enrollment===route.enrollment))continue;
      writes.push({coll:ROUTES,id:rid,fields:{clinic,vendor:body.vendor,payer:p.id,...route,source:"payer list",updatedAt:now,updatedBy:me.uid}});
    }
  }
  await store.commit(writes);
  return {saved:true,billingProfile:item,setup:(await setupState(me,clinic,c)).view};
}
export async function clearinghouseWorkspaceApi(me,method,action,params,body,demo=availityDemoClient,claimmdDemo=claimmdDemoClient){
  if(!allowed(me))fail(403,"Clearinghouse workspace requires billing staff or administrator access.");
  if(method!=="GET"&&method!=="POST")fail(405,"Method not allowed.");
  const clinic=method==="GET"?params?.get("clinic"):body?.clinic;
  if(!id(clinic))fail(400,"Select a clinic.");
  if(!admin(me)&&clinic!==me.clinic)fail(404,"Clinic not found.");
  const c=await record("clinics",clinic,clinic);
  if(!c)fail(404,"Clinic not found.");
  if(c.access?.status==="Suspended")fail(403,"Clinic suspended.");
  if(action==="setup")return method==="GET"?(await setupState(me,clinic,c)).view:saveSetup(me,clinic,c,body);
  if(method==="GET"&&action==="overview"){
    const [config,ps,creds,bps,identifiers,holds]=await Promise.all([
      clinicConfig(clinic),records("payers",clinic),records("providerCredentials",clinic),records("billingProfiles",clinic),store.get("clinicIdentifiers",clinic),store.query(QUEUE,[["clinic",clinic]])
    ]);
    const routes=config.vendor?await store.query(ROUTES,[["clinic",clinic],["vendor",config.vendor]]):[];
    const b=bps.length===1?bps[0]:null;
    const payers=ps.filter(x=>x.active!==false).map(x=>({id:x.id,name:str(x.name),professionalId:str(x.payerIdP),institutionalId:str(x.payerIdI),submit:str(x.submit)||"Electronic",edi:str(x.edi),era:str(x.era),eft:str(x.eft)})).sort((a,b)=>a.name.localeCompare(b.name));
    const activeRoutes=routes.filter(r=>payers.some(p=>p.id===r.payer)).map(r=>({payer:r.payer,transaction:r.transaction,externalPayerId:r.externalPayerId,enrollment:r.enrollment,updatedAt:r.updatedAt}));
    const entries=holds.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    return {clinic,clinicName:c.name,config,canConfigure:admin(me),...clearinghouseCapabilities(config.vendor),
      claimmdSetup:config.vendor==="claimmd"?claimmdChecklist({clinic,record:await store.get(CLAIMMD,clinic),routes:activeRoutes,payers,transport:config.transport,stage:config.accountStage}):null,
      claimmdDemo:config.vendor==="claimmd"?{...claimmdDemo.config(clinic),canRun:admin(me),scenarios:claimmdDemoScenarios}:null,
      availityDemo:config.vendor==="availity"?{...demo.config(),canRun:admin(me),scenarios:demoOptions}:null,
      checklist:{billingProfile:!!b,billingNpi:/^\d{10}$/.test(str(b?.npi)),billingTin:/^\d{9}$/.test(str(b?.taxId).replace(/[-\s]/g,"")),clinicNpiOnFile:/^\d{10}$/.test(str(identifiers?.npi)),clinicEinOnFile:/^\d{9}$/.test(str(identifiers?.ein).replace(/[-\s]/g,"")),submitterId:!!str(b?.submitterId),receiverId:!!str(b?.receiverId),renderingProviders:creds.filter(x=>x.active!==false&&/^\d{10}$/.test(str(x.npi))).length},
      payers,routes:activeRoutes,holds:entries.slice(0,100).map(r=>({id:r._id,worksheet:r.worksheet,format:r.format,vendor:r.vendor,createdAt:r.createdAt,chargeCents:Number(r.chargeCents),status:"Held locally — not transmitted"})),holdCount:entries.length,
      heldChargeCents:entries.reduce((s,r)=>s+Number(r.chargeCents),0),actualInsuranceReceivables:null,liveActivationAvailable:false};
  }
  if(method!=="POST")fail(405,"Method not allowed.");
  if(action==="claimmd-setup"){
    requireKeys(body,["clinic","confirmed"]);
    if(!admin(me))fail(403,"Only an organization administrator can configure Claim.MD onboarding.");
    if((await clinicConfig(clinic)).vendor!=="claimmd")fail(409,"Choose Claim.MD first.");
    if(!Array.isArray(body.confirmed)||new Set(body.confirmed).size!==body.confirmed.length||body.confirmed.some(x=>!Object.hasOwn(claimmdAttestations,x)))fail(400,"Invalid Claim.MD checklist.");
    await store.commit([{coll:CLAIMMD,id:clinic,fields:{clinic,confirmed:JSON.stringify(body.confirmed),updatedAt:new Date().toISOString(),updatedBy:me.uid}},audit(clinic,me,"Claim.MD onboarding checklist updated",clinic)]);
    return {saved:true,liveActivationAvailable:false};
  }
  if(action==="onboarding"){
    requireKeys(body,["clinic","transport","accountStage"]);
    if(!admin(me))fail(403,"Only an organization administrator can configure onboarding.");
    const config=await clinicConfig(clinic);
    if(!config.vendor)fail(409,"Choose a clearinghouse in Insurance setup first.");
    if(!profiles[config.vendor].transport.includes(body.transport)||!accountStages.includes(body.accountStage))fail(400,"Invalid transport or onboarding milestone.");
    await store.commit([{coll:CONFIG,id:key(clinic,config.vendor),fields:{clinic,vendor:config.vendor,transport:body.transport,accountStage:body.accountStage,updatedAt:new Date().toISOString(),updatedBy:me.uid}},audit(clinic,me,"Onboarding updated",config.vendor)]);
    return {saved:true,liveActivationAvailable:false};
  }
  if(action==="route"){
    requireKeys(body,["clinic","payer","transaction","externalPayerId","enrollment"]);
    if(!admin(me))fail(403,"Only an organization administrator can configure routes.");
    const config=await clinicConfig(clinic),payer=await record("payers",body.payer,clinic);
    if(!config.vendor)fail(409,"Choose a clearinghouse in Insurance setup first.");
    if(!payer||payer.active===false)fail(404,"Active payer not found.");
    if(!transactions.includes(body.transaction)||!enrollmentStages.includes(body.enrollment)||typeof body.externalPayerId!=="string"||!/^[A-Za-z0-9._-]{1,40}$/.test(body.externalPayerId))fail(400,"Enter a valid payer ID, transaction and enrollment status.");
    const rid=key(clinic,config.vendor,payer.id,body.transaction);
    await store.commit([{coll:ROUTES,id:rid,fields:{clinic,vendor:config.vendor,payer:payer.id,transaction:body.transaction,externalPayerId:body.externalPayerId,enrollment:body.enrollment,updatedAt:new Date().toISOString(),updatedBy:me.uid}},audit(clinic,me,"Payer route updated",rid)]);
    return {saved:true,liveActivationAvailable:false};
  }
  if(action==="preview"||action==="hold"){
    requireKeys(body,["clinic","worksheet","kind","patientStatus"]);
    if(!id(body.worksheet)||!["professional","institutional"].includes(body.kind)||body.patientStatus!==undefined&&(typeof body.patientStatus!=="string"||!/^\d{2}$/.test(body.patientStatus)))fail(400,"Invalid worksheet or claim type.");
    const {w,config,result}=await context(clinic,body.worksheet,body.kind,body.patientStatus);
    if(action==="preview"){
      const queued=id(w.note)?await store.get(QUEUE,heldKey(clinic,w.note)):null;
      return {...result.summary,alreadyHeld:!!queued,changedSinceHold:!!queued&&queued.fingerprint!==result.fingerprint};
    }
    if(!result.summary.preparationReady)fail(409,"Worksheet does not pass local preparation. Review the listed issues.");
    // One immutable local hold per signed encounter regardless of vendor, kind, or worksheet.
    // This is not a submission ticket; production must implement revision and release handling.
    const hid=heldKey(clinic,w.note);
    const fields={clinic,worksheet:w.id,note:w.note,format:result.summary.format,vendor:config.vendor,fingerprint:result.fingerprint,chargeCents:result.summary.chargeCents,createdAt:new Date().toISOString(),createdBy:me.uid,status:"held-local"};
    try{await store.commit([{coll:QUEUE,id:hid,fields,createOnly:true},audit(clinic,me,"Local claim held",hid)]);}
    catch(e){if(await store.get(QUEUE,hid))fail(409,"This signed encounter is already held. No duplicate was created.");throw e;}
    return {held:true,id:hid,transmittable:false};
  }
  if(action==="claimmd-demo"){
    requireKeys(body,["clinic","scenario"]);
    if(!admin(me))fail(403,"Only an organization administrator can run external sandbox tests.");
    if((await clinicConfig(clinic)).vendor!=="claimmd")fail(409,"Select Claim.MD first.");
    if(!claimmdDemoScenarios.includes(body.scenario))fail(400,"Choose an allowlisted test scenario.");
    if(!claimmdDemo.config(clinic).available)fail(503,"Claim.MD test configuration is disabled or missing.");
    await store.commit([audit(clinic,me,"Claim.MD sandbox check requested",body.scenario)]);
    let result;
    try{result=await claimmdDemo.run(clinic,body.scenario);}
    catch{await store.commit([audit(clinic,me,"Claim.MD sandbox check failed",body.scenario)]);fail(502,"Claim.MD sandbox check failed. Review test portal and credentials. No vendor data was recorded.");}
    await store.commit([audit(clinic,me,result.passed?"Claim.MD test response recognized":"Claim.MD test response not recognized",body.scenario)]);
    return result;
  }
  if(action==="availity-demo"){
    requireKeys(body,["clinic","scenario"]);
    if(!admin(me))fail(403,"Only an organization administrator can run external sandbox tests.");
    if(!demoScenarios.includes(body.scenario))fail(400,"Choose an allowlisted demo scenario.");
    if((await clinicConfig(clinic)).vendor!=="availity")fail(409,"Select Availity as the preferred clearinghouse first.");
    if(!demo.config().available)fail(503,"Availity demo is disabled or its server-side credentials are missing.");
    // Record intent before network access. Neither clinic ID nor any private
    // record is passed to the adapter; audit contains no vendor response data.
    await store.commit([audit(clinic,me,"Availity demo requested",body.scenario)]);
    let result;
    try{result=await demo.run(body.scenario);}
    catch(e){
      await store.commit([audit(clinic,me,"Availity demo failed",body.scenario)]);
      if(e instanceof DemoError)fail(e.code==="local-limit"||e.code==="rate-limit"?429:e.code==="disabled"?503:502,e.message);
      fail(502,"Sandbox request failed. No vendor response was recorded.");
    }
    await store.commit([audit(clinic,me,result.passed?"Availity mock confirmed":"Availity demo not passed",body.scenario)]);
    return result;
  }
  if(action==="simulate"){
    requireKeys(body,["clinic","scenario"]);
    const {vendor}=await clinicConfig(clinic);
    if(!vendor)fail(409,"Choose a clearinghouse first.");
    if(!scenarios.includes(body.scenario))fail(400,"Choose a fictional test scenario.");
    return simulateWorkflow(vendor,body.scenario);
  }
  fail(404,"Unknown clearinghouse action.");
}
