// Clinic contracts are stored separately from patient documents and generic editable records.
// Only an organization administrator can approve a particular template or countersign for
// EdgeClinical. Only an assigned clinic Subadministrator can sign for that clinic.
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { store } from "./store.mjs";
import { billingSettings } from "./billing.mjs";
import { allPlans, planFor, thisMonth } from "./billing-plans.mjs";
const { PDFDocument, StandardFonts, rgb } = createRequire(import.meta.url)("./vendor/pdf-lib.min.cjs");
const TEMPLATE = "2026-12-27-v1", VERSION = TEMPLATE + ".s1";
// The Site Schedule is an addendum page filled in from the clinic's own setup. Changing its wording needs a new VERSION.
export const SITE_TERMS = {
  baa: ["Each clinic location, including each branch, is a separate clinic site. This Agreement covers only the clinic site named on this schedule.", "A branch or location opened later is a new clinic site. It needs its own signed Business Associate Agreement before patient information is entered for it.", "Other sites listed below are for reference. Each is covered by its own agreement, not by this one."],
  msa: ["Each clinic location, including each branch, is a separate clinic site for subscription and billing. This Agreement and its Billing Schedule cover only the clinic site named on this schedule.", "A branch or location opened later is a new clinic site. It needs its own signed agreement and Billing Schedule, and is billed at the rates configured for that site, which are disclosed before it is activated.", "Other sites listed below are for reference. Each is covered and billed under its own agreement, not under this one."]
};
const sha = value => crypto.createHash("sha256").update(value).digest("hex");
const templates = Object.fromEntries(Object.entries({baa:"Business Associate Agreement",msa:"Master Subscription Agreement"}).map(([type,title])=>{
  const bytes=readFileSync(new URL("./contracts/"+type+"-"+TEMPLATE+".pdf",import.meta.url));
  return [type,{title,bytes,hash:sha(sha(bytes)+JSON.stringify(SITE_TERMS[type])),version:VERSION}];
}));
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const tidy = (v,max=120)=>{if(typeof v!=="string")return "";let s=v.normalize("NFC").trim();if(/[\x00-\x1f\x7f]/.test(s)||s.length>max)fail(400,"Enter a valid name or title.");return s};
const OLDER = [TEMPLATE];
const key = (type,clinic,attempt,version=templates[type].version) => sha(JSON.stringify([clinic,type,version,attempt]));
const approvalKey = type => type+"-"+templates[type].hash;
const confirmations = {
  baa:"I have reviewed this Agreement, am authorized to bind the party identified in my signature block, consent to electronic records and signatures, and intend my typed signature to execute this Agreement.",
  msa:"I have reviewed this Agreement and its Billing Schedule, am authorized to bind the party identified in my signature block, consent to electronic records and signatures, and intend my typed signature to execute this Agreement."
};
const entityConfirmation = {
  baa:"I confirm that the Covered Entity name correctly identifies the legal entity I am authorized to bind (or its legal name as registered for this clinic).",
  msa:"I confirm that the Subscriber name correctly identifies the legal entity I am authorized to bind (or its legal name as registered for this clinic)."
};
const money = amount => new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(amount);
async function assertClinic(me,id){
  if(!/^[\w-]{1,120}$/.test(id||""))fail(400,"Select a clinic.");
  if(me.kind!=="admin" && !(me.kind==="staff"&&me.role==="Subadministrator"&&me.clinic===id))fail(403,"Only the organization administrator or this clinic's Subadministrator may access its agreements.");
  const r=await store.get("records","clinics__"+id);
  if(!r || r.clinic!==id)fail(404,"Clinic not found.");
  const c=JSON.parse(r.data);
  if(c.id!==id)fail(404,"Clinic not found.");
  if(!tidy(c.name,160))fail(409,"Set the clinic's legal name before preparing its agreement.");
  return c;
}
export async function agreementBilling(clinic){
  const month=thisMonth(), rates=await billingSettings(), plan=planFor(await allPlans(),clinic.id,month);
  const mode=plan?.mode||"standard";
  const base=mode==="standard"?rates.rate:plan.price;
  const addon=(which,price,standard,unit)=>which==="included"?"Included in base subscription":money(which==="special"?price:standard)+" / "+unit;
  return {
    billing_clinic:tidy(clinic.name,160),
    billing_period:"Monthly; configuration applicable for "+month,
    billing_mode:mode==="site"?"Special fixed rate per clinic site":mode==="clinician"?"Special rate per billable clinician":"Standard rate per billable clinician",
    billing_base_rate:money(base)+" / "+(mode==="site"?"clinic site per month":"billable clinician per month"),
    billing_erx_rate:addon(plan?.erx,plan?.erxPrice,rates.erxRate,"enabled provider per month"),
    billing_scribe_rate:addon(plan?.scribe,plan?.scribePrice,rates.scribeRate,"clinic site per month when enabled"),
    billing_plan_end:plan?(plan.ends?"Special pricing through "+plan.ends:"Special pricing from "+plan.starts+"; no configured end"):"Month-to-month standard billing",
    billing_other:"Additional ordered services, sites or usage at disclosed rates; see Section 5."
  };
}
// Who and where the site is, as saved in the EHR. The legal name comes from the clinic's own details or billing profile when it is on file.
const plain=(v,n)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").replace(/ +/g," ").trim().slice(0,n);
export async function siteInfo(clinic){
  const [ids,details,profiles,link,plans]=await Promise.all([store.get("clinicIdentifiers",clinic.id),store.get("branchDetails",clinic.id),store.query("records",[["coll","billingProfiles"],["clinic",clinic.id]]),store.get("branchLinks",clinic.id),allPlans()]);
  const bp=profiles.map(r=>JSON.parse(r.data))[0]||{},group=link&&await store.get("branchGroups",link.group),month=thisMonth(),next=plans.filter(p=>p.clinic===clinic.id&&p.starts>month).at(-1);
  const ends=group?(await store.query("branchLinks",[["group",link.group]])).map(l=>l._id).filter(x=>x!==clinic.id):[],others=(await Promise.all(ends.map(x=>store.get("records","clinics__"+x)))).filter(Boolean).map(r=>JSON.parse(r.data)).filter(c=>c.access?.status!=="Suspended").map(c=>plain(c.name,120)).sort();
  return {legalName:plain(details?.legalName||bp.legalName,160)||tidy(clinic.name,160),name:tidy(clinic.name,160),address:plain(clinic.address,240),phone:plain(clinic.phone,40),fax:plain(clinic.fax,40),npi:plain(ids?.npi||bp.npi,20),specialty:plain(clinic.specialty,80),
    kind:!group?"Single clinic site":group.primary===clinic.id?"Primary site of "+plain(group.name,100):"Branch of "+plain(group.name,100),others,
    nextPrice:next?"From "+next.starts+": "+(next.mode==="standard"?"standard rates":money(next.price)+" / "+(next.mode==="site"?"clinic site per month":"billable clinician per month")):""};
}
async function makeSnapshot(type,clinic,attempt){
  const t=templates[type],site=await siteInfo(clinic),fields=type==="baa"?{covered_entity:site.legalName}:{subscriber:site.legalName,...(await agreementBilling(clinic))};
  if(type!=="msa")delete site.nextPrice;
  return {type,version:t.version,templateHash:t.hash,clinic:clinic.id,attempt,fields,site};
}
const digest=snapshot=>sha(JSON.stringify(snapshot));
function pricingOrNameChanged(a,b){
  // The month label and the reference list of other branches do not change what this site agreed to.
  const strip=({billing_period,...rest})=>rest,place=({others,...rest}={})=>rest;
  return JSON.stringify(strip(a.fields))!==JSON.stringify(strip(b.fields))||JSON.stringify(place(a.site))!==JSON.stringify(place(b.site));
}
function signature(me,body,type,party){
  if(body?.attested!==true||body?.nameConfirmed!==true)fail(400,"Confirm your authority, the legal party name and your intent to sign.");
  const name=tidy(body.signerName,100), title=tidy(body.signerTitle,100);
  if(!name||!title)fail(400,"Enter your complete name and title.");
  if(!me.uid || !me.email)fail(403,"Sign in with an authenticated named account.");
  return {party,name,title,uid:me.uid,email:me.email,kind:me.kind,role:me.role,clinic:me.clinic||"",signedAt:new Date().toISOString(),attestation:confirmations[type],entityConfirmation:party==="client"?entityConfirmation[type]:"I confirm I am authorized to execute this agreement for EdgeClinical EHR."};
}
function verifyStored(doc){
  const snapshot=JSON.parse(doc.snapshot);
  if(digest(snapshot)!==doc.documentHash)fail(500,"Stored agreement integrity check failed.");
  return snapshot;
}
async function siteSchedule(pdf,snapshot,font){
  const x=snapshot.site,p=pdf.addPage([612,792]),bold=await pdf.embedFont(StandardFonts.HelveticaBold),navy=rgb(.055,.23,.36),ink=rgb(.15,.22,.28),muted=rgb(.37,.45,.5);let y=738;
  const fit=v=>[...String(v)].filter(ch=>{try{font.encodeText(ch);return true}catch{return false}}).join("");
  const write=(text,at,width,size,f,color)=>{let row="";const out=[];for(const w of fit(text).split(" ")){const v=row?row+" "+w:w;if(f.widthOfTextAtSize(v,size)>width&&row){out.push(row);row=w}else row=v}out.push(row);out.forEach((l,i)=>p.drawText(l,{x:at,y:y-i*(size+4),size,font:f,color}));return out.length*(size+4)};
  y-=write("Site Schedule",52,508,20,bold,navy)+2;y-=write("Addendum to the "+templates[snapshot.type].title+". Filled in from the clinic site's setup in EdgeClinical EHR.",52,508,10,font,muted)+12;
  const rows=[["Legal entity",x.legalName],["Clinic site",x.name],["Site type",x.kind],["Address",x.address||"Not on file"],["Phone / fax",[x.phone,x.fax&&"Fax "+x.fax].filter(Boolean).join("   ")||"Not on file"],["NPI",x.npi||"Not on file"],["Specialty",x.specialty||"Not on file"]];
  if(snapshot.type==="msa"){const b=snapshot.fields;rows.push(["Billing structure",b.billing_mode],["Subscription",b.billing_base_rate],["E-prescribing",b.billing_erx_rate],["AI scribe",b.billing_scribe_rate],["Pricing term",b.billing_plan_end]);if(x.nextPrice)rows.push(["Approved change",x.nextPrice])}
  for(const [k,v] of rows){const h=Math.max(write(k,52,130,10,bold,ink),write(v,190,370,10,font,ink));y-=h+5;p.drawLine({start:{x:52,y:y+9},end:{x:560,y:y+9},thickness:.5,color:rgb(.85,.89,.91)});y-=4}
  y-=12;y-=write("Each branch is a separate site",52,508,13,bold,navy)+6;
  SITE_TERMS[snapshot.type].forEach((t,i)=>{y-=write((i+1)+". "+t,52,508,10,font,ink)+5});
  y-=6;y-=write("Other sites in this group",52,508,10,bold,ink)+2;const list=x.others.slice(0,24);y-=write(list.length?list.join("; ")+(x.others.length>24?"; and "+(x.others.length-24)+" more":""):"None on file when this was prepared.",52,508,10,font,ink);
  p.drawText("EdgeClinical EHR | "+snapshot.type.toUpperCase()+" | Site Schedule | Version "+snapshot.version,{x:52,y:34,size:8,font,color:muted});
}
async function pdfFor(snapshot,client,rep){
  const t=templates[snapshot.type];
  if(t.hash!==snapshot.templateHash || t.version!==snapshot.version)fail(409,"This agreement template is no longer active; retrieve the stored copy.");
  const pdf=await PDFDocument.load(t.bytes), form=pdf.getForm(), font=await pdf.embedFont(StandardFonts.Helvetica);
  const fields={...snapshot.fields};
  const prefix=snapshot.type==="baa"?["covered_entity","business_associate"]:["subscriber","edgeclinical"];
  for(const [i,s] of [client,rep].entries()){
    if(!s)continue;
    const p=prefix[i];
    fields[p+"_signature"]=s.name;
    fields[p+"_signer_name"]=s.name;
    fields[p+"_signer_title"]=s.title;
    fields[p+"_signature_date"]=s.signedAt.slice(0,10)+" UTC";
  }
  for(const [name,value] of Object.entries(fields)){
    try{font.encodeText(value);const f=form.getTextField(name);f.setText(value);f.setFontSize(0);}
    catch{fail(409,"The agreement contains a name or character not supported by the PDF. Contact the administrator before signing.");}
  }
  form.updateFieldAppearances(font);form.flatten();
  await siteSchedule(pdf,snapshot,font);
  if(client){
    // Auditable receipt accompanies the exact signed version; these are typed
    // electronic signatures, not certificate-based cryptographic signatures.
    const p=pdf.addPage([612,792]),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
    const navy=rgb(.055,.23,.36),ink=rgb(.15,.22,.28),muted=rgb(.37,.45,.5);let y=735;
    function line(text,{size=10,heavy=false,color=ink,gap=6}={}){
      const f=heavy?bold:font;const words=String(text).split(" ");let current="";
      for(let word of words){
        while(f.widthOfTextAtSize(word,size)>508){let n=word.length-1;while(n>1&&f.widthOfTextAtSize(word.slice(0,n),size)>508)n--;if(current){p.drawText(current,{x:52,y,size,font:f,color});y-=size+4;current=""}p.drawText(word.slice(0,n),{x:52,y,size,font:f,color});y-=size+4;word=word.slice(n)}
        const v=current?current+" "+word:word;if(f.widthOfTextAtSize(v,size)>508&&current){p.drawText(current,{x:52,y,size,font:f,color});y-=size+4;current=word}else current=v;
      }
      if(current){p.drawText(current,{x:52,y,size,font:f,color});y-=size+4;}y-=gap;
    }
    line("EdgeClinical EHR | Electronic signature record",{size:17,heavy:true,color:navy,gap:10});
    line(t.title+" | Version "+snapshot.version,{heavy:true});line("Status: "+(rep?"Fully executed":"Pending EdgeClinical EHR countersignature"),{heavy:true});
    if(rep)line("Effective date (UTC): "+[client.signedAt,rep.signedAt].sort().at(-1).slice(0,10));
    line("Agreement content reference (SHA-256): "+digest(snapshot),{size:9,color:muted});
    for(const s of [client,rep].filter(Boolean)){
      line(s.party==="client"?"Clinic representative":"EdgeClinical EHR representative",{size:13,heavy:true,color:navy,gap:7});
      line("Electronic signature: "+s.name+" | "+s.title);line((s.kind==="link"?"Signed by secure link sent to: ":"Authenticated account: ")+s.email);
      if(s.kind==="link")line("Identity check: entered the "+(s.via==="text"?"mobile number":"email address")+" the link was sent to. IP address: "+(s.ip||"not recorded"),{size:9,color:muted});
      else line("Account ID: "+s.uid,{size:9,color:muted});line("Signed at (UTC): "+s.signedAt);
      line(s.attestation,{size:10});line(s.entityConfirmation,{size:10,gap:14});
    }
  }
  return Buffer.from(await pdf.save());
}
function result(pdf){return {data:pdf.toString("base64"),pdfHash:sha(pdf)}}
const decode=(doc)=>{const b=Buffer.from(doc.pdf,"base64");if(sha(b)!==doc.pdfHash)fail(500,"Stored PDF integrity check failed.");return result(b)};
export async function currentAttempt(type,clinic){
  const history=[];
  for(let attempt=1;attempt<=100;attempt++){
    const id=key(type,clinic,attempt);
    const [client,terminal]=await Promise.all([store.get("clinicAgreementSignatures",id),store.get("clinicAgreementExecutions",id)]);
    if(terminal?.state==="void"){
      history.push({attempt,voidedAt:terminal.voidedAt,reason:terminal.reason,clientSignedAt:client?.signedAt||""});
      continue;
    }
    return {id,attempt,client,rep:terminal,history};
  }
  fail(409,"Too many agreement revisions. Contact the administrator.");
}
async function immutable(writes,coll,id){
  try{await store.commit(writes)}catch(e){if(await store.get(coll,id))fail(409,"The agreement has already been processed. Refresh to view the saved copy.");throw e}
}
function statusFor(type,approved,client,rep){return {type,title:templates[type].title,version:VERSION,approved:!!approved,status:rep?"Executed":client?"Pending countersignature":approved?"Ready to sign":"Awaiting template approval",clientSignedAt:client?.signedAt||"",repSignedAt:rep?.signedAt||""}}
// Everything the clinic and EdgeClinical have both signed, newest first, older template versions included.
async function executed(clinic){
  const out=[];
  for(const type of Object.keys(templates))for(const version of [VERSION,...OLDER])for(let attempt=1;attempt<=100;attempt++){
    const doc=await store.get("clinicAgreementExecutions",key(type,clinic,attempt,version));if(!doc)break;if(doc.state!=="executed")continue;
    const a=JSON.parse(doc.signature),c=await store.get("clinicAgreementSignatures",key(type,clinic,attempt,version)),b=c?JSON.parse(c.signature):{};
    out.push({type,title:templates[type].title,version,attempt,signedAt:[a.signedAt,b.signedAt||""].sort().at(-1),clinicSigner:b.name?b.name+", "+b.title:"",edgeSigner:a.name+", "+a.title});break;
  }
  return out.sort((a,b)=>b.signedAt.localeCompare(a.signedAt));
}
export const agreementTools={templates,confirmations,entityConfirmation,key,digest,makeSnapshot,pricingOrNameChanged,pdfFor,result,tidy,approvalKey,executed,VERSION};
export async function clinicAgreementsApi(me,method,action,query,body){
  const input=method==="GET"?Object.fromEntries(query):body||{}, clinic=await assertClinic(me,input.clinic);
  if(action==="list"&&method==="GET"){
    const agreements=await Promise.all(Object.keys(templates).map(async type=>{
      const r=await currentAttempt(type,clinic.id);
      return {...statusFor(type,await store.get("clinicAgreementApprovals",approvalKey(type)),r.client,r.rep),history:r.history};
    }));
    return {clinic:clinic.name,agreements,administrator:me.kind==="admin"};
  }
  if(action==="signed"&&method==="GET")return {clinic:clinic.name,signed:await executed(clinic.id),administrator:me.kind==="admin"};
  if(action==="signed-copy"&&method==="GET"){
    const x=(await executed(clinic.id)).find(d=>d.type===input.type&&d.version===input.version&&d.attempt===Number(input.attempt));if(!x)fail(404,"Signed copy not found.");
    return {...decode(await store.get("clinicAgreementExecutions",key(x.type,clinic.id,x.attempt,x.version))),...x};
  }
  const type=input.type;if(!Object.hasOwn(templates,type))fail(400,"Choose an agreement.");
  const t=templates[type], {id,attempt,client,rep,history}=await currentAttempt(type,clinic.id);
  const approved=await store.get("clinicAgreementApprovals",approvalKey(type));
  if(action==="archived"&&method==="GET"){const wanted=Number(input.attempt);if(!history.some(h=>h.attempt===wanted))fail(404,"Archived copy not found.");const old=await store.get("clinicAgreementSignatures",key(type,clinic.id,wanted));if(!old)fail(404,"Archived copy not found.");return {...decode(old),status:"Voided; not executed"};}
  if(action==="preview"&&method==="GET"){
    if(rep)return {...decode(rep),...statusFor(type,approved,client,rep),canSign:false};
    if(client){
      const original=verifyStored(client),fresh=await makeSnapshot(type,clinic,attempt);
      const changed=pricingOrNameChanged(original,fresh);
      return {...decode(client),...statusFor(type,approved,client,rep),hash:client.documentHash,canSign:me.kind==="admin"&&!changed&&me.uid!==JSON.parse(client.signature).uid,canVoid:me.kind==="admin",configurationChanged:changed,party:"rep",attestation:confirmations[type],entityConfirmation:"I confirm I am authorized to execute this agreement for EdgeClinical EHR."};
    }
    const snapshot=await makeSnapshot(type,clinic,attempt);
    return {...result(await pdfFor(snapshot)),...statusFor(type,approved,client,rep),hash:digest(snapshot),canApprove:me.kind==="admin"&&!approved,canSign:!!approved&&me.kind==="staff",party:"client",attestation:confirmations[type],entityConfirmation:entityConfirmation[type]};
  }
  if(method!=="POST")fail(405,"Method not allowed.");
  if(action==="approve"){
    if(me.kind!=="admin")fail(403,"Only the organization administrator may approve the template.");
    if(input.approved!==true || input.hash!==digest(await makeSnapshot(type,clinic,attempt)))fail(409,"Review the current agreement before approving it.");
    if(!me.uid||!me.email)fail(403,"Sign in with a named account.");
    const a=approvalKey(type);
    if(!approved)await immutable([{coll:"clinicAgreementApprovals",id:a,createOnly:true,fields:{type,version:VERSION,templateHash:t.hash,approvedBy:me.uid,email:me.email,approvedAt:new Date().toISOString()}}],"clinicAgreementApprovals",a);
    return {ok:true};
  }
  if(action==="void"){
    if(me.kind!=="admin")fail(403,"Only the organization administrator may void an unexecuted agreement.");
    if(!client||rep||input.hash!==client.documentHash)fail(409,"Only a pending signed agreement can be voided.");
    const reason=tidy(input.reason,240);
    if(reason.length<3||input.confirm!==true)fail(400,"Document the reason for voiding and confirm it.");
    await immutable([{coll:"clinicAgreementExecutions",id,createOnly:true,fields:{state:"void",clinic:clinic.id,type,version:VERSION,documentHash:client.documentHash,voidedAt:new Date().toISOString(),voidedBy:me.uid,reason}}],"clinicAgreementExecutions",id);
    return {ok:true};
  }
  if(action!=="sign")fail(404,"Unknown agreement action.");
  if(!approved)fail(409,"The organization administrator must approve this agreement template first.");
  if(clinic.access?.status==="Suspended")fail(403,"A suspended clinic cannot execute agreements.");
  if(rep)fail(409,"This agreement is already executed.");
  if(!client){
    if(me.kind!=="staff")fail(403,"Only an authorized Subadministrator for this clinic can sign as the clinic representative.");
    const snapshot=await makeSnapshot(type,clinic,attempt),hash=digest(snapshot);
    if(input.hash!==hash)fail(409,"Clinic details or billing rates changed. Review the new agreement before signing.");
    const sig=signature(me,input,type,"client"),content=await pdfFor(snapshot,sig),out=result(content);
    await immutable([{coll:"clinicAgreementSignatures",id,createOnly:true,fields:{clinic:clinic.id,type,version:VERSION,snapshot:JSON.stringify(snapshot),documentHash:hash,signature:JSON.stringify(sig),signedAt:sig.signedAt,pdf:out.data,pdfHash:out.pdfHash}}],"clinicAgreementSignatures",id);
    return {ok:true,status:"Pending countersignature"};
  }
  if(me.kind!=="admin")fail(403,"Only the organization administrator may countersign for EdgeClinical EHR.");
  const snapshot=verifyStored(client), first=JSON.parse(client.signature);
  if(me.uid===first.uid)fail(403,"The clinic and EdgeClinical representatives must be different authenticated accounts.");
  if(input.hash!==client.documentHash)fail(409,"Review the signed clinic copy before countersigning.");
  // Never substitute a new plan/name into a signed document. If the current configuration
  // changed, stop and require administrative reconciliation rather than sign obsolete terms.
  if(pricingOrNameChanged(snapshot,await makeSnapshot(type,clinic,attempt)))fail(409,"Clinic name or billing configuration changed after the clinic signed. Void the pending agreement and request a new signature.");
  const sig=signature(me,input,type,"rep"),out=result(await pdfFor(snapshot,first,sig));
  await immutable([{coll:"clinicAgreementExecutions",id,createOnly:true,fields:{state:"executed",clinic:clinic.id,type,version:VERSION,documentHash:client.documentHash,signedAt:sig.signedAt,signature:JSON.stringify(sig),pdf:out.data,pdfHash:out.pdfHash}}],"clinicAgreementExecutions",id);
  return {ok:true,status:"Executed"};
}
