// Private per-site Tennessee dispensing onboarding. No transport or real report generation.
// Separate from the patient-history query and generic clinical data collections.
import crypto from "node:crypto";
import { HttpError } from "./api.mjs";
import { store } from "./store.mjs";
const fail = (status, message) => { throw new HttpError(status, message); };
const validId = v => typeof v === "string" && /^[\w-]{1,120}$/.test(v);
const clean = v => typeof v === "string" ? v.trim() : "";
const sha = v => crypto.createHash("sha256").update(v).digest("hex");
const MAX_FILE = 4 * 1024 * 1024, CHUNK = 480000;
const SETUP = "csmdSiteSetup", DOCS = "csmdSiteCertificates", PARTS = "csmdSiteCertificateParts";
const STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");
const TEXT_FIELDS = { dispenserName:160, dea:9, street:160, street2:100, city:80, locationState:2, zip:10, phone:30, contactName:120, contactEmail:254, contactPhone:30, ncpdp:7, chainSiteId:50 };

function phoneDigits(v) {
  if (typeof v !== "string" || !/^[+()\d .-]*$/.test(v)) return "";
  return v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
}
function text(value, max, name) {
  if (typeof value !== "string") fail(400, "Invalid " + name + ".");
  const v = value.trim();
  if (v.length > max || /[\u0000-\u001f\u007f]/.test(v)) fail(400, "Invalid " + name + ".");
  return v;
}
function contactEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }
function addressDefaults(clinic) {
  const a = clinic.addr;
  if (a && typeof a === "object" && !Array.isArray(a) && a.line1) return {
    street: clean(a.line1), street2: clean(a.line2), city: clean(a.city), locationState: clean(a.state).toUpperCase(), zip: clean(a.zip)
  };
  // Parse only an unambiguous delimited US address. Leave uncertain components
  // blank for the administrator rather than guessing city, ZIP or jurisdiction.
  const raw = clean(clinic.address);
  const parts = raw.split(/[,\n]+/).map(s=>s.trim()).filter(Boolean);
  const tail = parts.at(-1)?.match(/^([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
  if (parts.length >= 3 && tail && STATES.includes(tail[1].toUpperCase())) {
    return {street:parts[0],street2:parts.slice(1,-2).join(", "),city:parts.at(-2),locationState:tail[1].toUpperCase(),zip:tail[2]};
  }
  return {street:parts.length===1&&raw?raw:"",street2:"",city:"",locationState:"",zip:""};
}
async function sources(id) {
  const row = await store.get("records","clinics__"+id);
  if (!row || row.coll !== "clinics" || row.clinic !== id) fail(404,"Clinic not found.");
  const clinic=JSON.parse(row.data);
  if (clinic.id !== id) fail(404,"Clinic not found.");
  if (clinic.access?.status === "Suspended") fail(403,"Clinic access is suspended.");
  const privateIds=await store.get("clinicIdentifiers",id);
  return {name:clean(clinic.name),rawAddress:clean(clinic.address),phone:phoneDigits(clinic.phone),npi:clean(privateIds?.npi),licenseNumber:clean(privateIds?.licenseNumber),
    ...addressDefaults(clinic)};
}
const sourceDigest=s=>sha(JSON.stringify(s));
function defaults(s) {
  return { planned:false, reportingState:"TN", dispenserType:"", method:"undecided", dispenserName:"", dea:"",
    street:s.street,street2:s.street2,city:s.city,locationState:s.locationState,zip:s.zip,phone:s.phone,
    contactName:"",contactEmail:"",contactPhone:s.phone,ncpdp:"",chainSiteId:"" };
}
function storedProfile(row,s) {
  const out=defaults(s);
  if(!row)return out;
  for(const k of Object.keys(out))if(row[k]!==undefined)out[k]=k==="planned"?row[k]==="true":row[k];
  return out;
}
function missing(p,s) {
  if (!p.planned) return [];
  const list=[];
  if(!["prescribing-dispenser","pharmacy"].includes(p.dispenserType))list.push("Dispenser type");
  if(!p.dispenserName)list.push("Authorized dispensing name / credentials");
  if(!/^[A-Z]{2}\d{7}$/.test(p.dea))list.push("Dispensing DEA number");
  if(!p.street||!p.city||!STATES.includes(p.locationState)||!/^\d{5}(-\d{4})?$/.test(p.zip))list.push("Complete dispensing site address");
  if(!/^\d{10}$/.test(p.phone))list.push("Site phone");
  if(!p.contactName||!contactEmail(p.contactEmail)||!/^\d{10}$/.test(p.contactPhone))list.push("Responsible contact name, email and phone");
  if(p.method==="undecided")list.push("Submission method");
  if(p.dispenserType==="pharmacy"&&!s.licenseNumber)list.push("Pharmacy license number (in clinic identifiers)");
  return list;
}
function attachmentMeta(row) {
  return {id:row._id, filename:row.filename, mime:row.mime, bytes:Number(row.bytes), uploadedAt:row.uploadedAt};
}
async function documents(id) {
  return (await store.query(DOCS,[["clinic",id]])).sort((a,b)=>b.uploadedAt.localeCompare(a.uploadedAt)||b._id.localeCompare(a._id));
}
function summary(p,s,row,docs) {
  const stale=!!row&&row.sourceHash!==sourceDigest(s);
  const missingFields=missing(p,s);
  return {planned:p.planned, status:!p.planned?"Not configured":stale?"Clinic details changed — review required":missingFields.length?"Setup incomplete":"Local setup recorded — state approval pending", missing:missingFields, needsReview:stale, certificateOnFile:docs.length>0, liveTransmission:false};
}
// Full site profile for the live CSMD report (server-side only).
export async function csmdSiteProfile(id) {
  const s=await sources(id);
  const row=await store.get(SETUP,id);
  const p=storedProfile(row,s);
  return {profile:p,source:s,missing:missing(p,s),stale:!!row&&row.sourceHash!==sourceDigest(s)};
}
export async function csmdSiteSummary(id) {
  const s=await sources(id);
  const [row,docs]=await Promise.all([store.get(SETUP,id),documents(id)]);
  const p=storedProfile(row,s),z=summary(p,s,row,docs);
  // Subadministrators viewing inventory see status only, not identifiers,
  // private contacts, certificate names or files.
  return {planned:z.planned,status:z.status,needsReview:z.needsReview,liveTransmission:false};
}
async function saveProfile(me,id,s,body) {
  const allowed=["clinic","planned","reportingState","dispenserType","method","sourceRevision",...Object.keys(TEXT_FIELDS)];
  if(Object.keys(body).some(k=>!allowed.includes(k)))fail(400,"Unexpected setup field.");
  if(body.sourceRevision!==sourceDigest(s))fail(409,"Clinic information changed. Reopen setup and review the current clinic information.");
  if(typeof body.planned!=="boolean"||!STATES.includes(body.reportingState)) fail(400,"Choose the reporting state.");
  if(!["","prescribing-dispenser","pharmacy"].includes(body.dispenserType)||!["undecided","manual","file-upload","sftp"].includes(body.method))fail(400,"Invalid dispenser type or reporting method.");
  const p={planned:body.planned,reportingState:body.reportingState,dispenserType:body.dispenserType,method:body.method};
  for(const [k,max] of Object.entries(TEXT_FIELDS))p[k]=text(body[k],max,k);
  p.dea=p.dea.toUpperCase();p.locationState=p.locationState.toUpperCase();
  if(p.dea&&!/^[A-Z]{2}\d{7}$/.test(p.dea))fail(400,"Use the registered dispensing DEA number (two letters and seven digits).");
  if(p.locationState&&!STATES.includes(p.locationState))fail(400,"Enter a valid two-letter address state.");
  if(p.zip&&!/^\d{5}(-\d{4})?$/.test(p.zip))fail(400,"Enter a valid ZIP code.");
  for(const k of ["phone","contactPhone"])if(p[k]){p[k]=phoneDigits(p[k]);if(!/^\d{10}$/.test(p[k]))fail(400,"Enter a ten-digit phone number.");}
  if(p.contactEmail&&!contactEmail(p.contactEmail))fail(400,"Enter a valid contact email.");
  if(p.ncpdp&&!/^\d{7}$/.test(p.ncpdp))fail(400,"Enter a seven-digit NCPDP ID or leave it blank.");
  const now=new Date().toISOString();
  const row={...p,clinic:id,sourceHash:sourceDigest(s),updatedAt:now,updatedBy:me.uid};
  await store.commit([{coll:SETUP,id,fields:row}]);
  const docs=await documents(id);
  return {saved:true,summary:summary(p,s,row,docs)};
}
function matchFile(buf,mime) {
  if(mime==="application/pdf")return buf.subarray(0,5).toString()==="%PDF-";
  if(mime==="image/png")return buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(mime==="image/jpeg")return buf[0]===255&&buf[1]===216&&buf[2]===255;
  return false;
}
async function upload(me,id,body) {
  if(Object.keys(body).some(k=>!["clinic","filename","mime","content"].includes(k)))fail(400,"Unexpected upload field.");
  const filename=text(body.filename,160,"filename"),mime=text(body.mime,60,"file type");
  const ext={"application/pdf":/\.pdf$/i,"image/png":/\.png$/i,"image/jpeg":/\.jpe?g$/i}[mime];
  if(!filename||/[\\/]/.test(filename)||!ext?.test(filename))fail(400,"Choose a PDF, PNG or JPEG DEA certificate.");
  if(typeof body.content!=="string"||body.content.length>4*Math.ceil(MAX_FILE/3)||!body.content||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.content))fail(400,"Certificate must be a supported file up to 4 MB.");
  const buf=Buffer.from(body.content,"base64");
  if(!buf.length||buf.length>MAX_FILE||buf.toString("base64")!==body.content||!matchFile(buf,mime))fail(400,"Certificate must be a valid PDF, PNG or JPEG up to 4 MB.");
  const version=crypto.randomUUID(),parts=Math.ceil(body.content.length/CHUNK),uploadedAt=new Date().toISOString();
  const meta={clinic:id,filename,mime,bytes:String(buf.length),digest:sha(buf),parts:String(parts),uploadedAt,uploadedBy:me.uid};
  const writes=[{coll:DOCS,id:version,fields:meta,createOnly:true}];
  for(let i=0;i<parts;i++)writes.push({coll:PARTS,id:version+"-"+i,createOnly:true,fields:{clinic:id,version,content:body.content.slice(i*CHUNK,(i+1)*CHUNK)}});
  // One bounded atomic commit; previous versions are never overwritten.
  await store.commit(writes);
  return {saved:true,document:attachmentMeta({...meta,_id:version})};
}
async function retrieve(id,version) {
  if(!validId(version))fail(400,"Invalid certificate identifier.");
  const meta=await store.get(DOCS,version);
  if(!meta||meta.clinic!==id)fail(404,"Certificate not found for this clinic.");
  const n=Number(meta.parts);if(!Number.isInteger(n)||n<1||n>Math.ceil(4*Math.ceil(MAX_FILE/3)/CHUNK))fail(409,"Certificate unavailable.");
  const rows=await Promise.all(Array.from({length:n},(_,i)=>store.get(PARTS,version+"-"+i)));
  if(rows.some(r=>!r||r.clinic!==id||r.version!==version))fail(409,"Certificate unavailable.");
  const content=rows.map(r=>r.content).join(""),buf=Buffer.from(content,"base64");
  if(buf.length!==Number(meta.bytes)||sha(buf)!==meta.digest)fail(409,"Certificate integrity check failed.");
  return {...attachmentMeta(meta),content};
}
export async function csmdSiteApi(me,method,action,query,body) {
  if(!me?.uid||me.kind!=="admin"||me.role!=="Administrator")fail(403,"Organization administrator access required.");
  if(!["GET","POST"].includes(method))fail(405,"Method not allowed.");
  if(method==="POST"&&(!body||typeof body!=="object"||Array.isArray(body)))fail(400,"Invalid request.");
  const id=method==="GET"?query?.get("clinic"):body.clinic;
  if(!validId(id))fail(400,"Invalid clinic.");
  const s=await sources(id);
  if(action==="setup"&&method==="GET"){
    const [row,docs]=await Promise.all([store.get(SETUP,id),documents(id)]);
    const p=storedProfile(row,s);
    return {source:s,sourceRevision:sourceDigest(s),profile:p,summary:summary(p,s,row,docs),certificates:docs.map(attachmentMeta),format:"ASAP 4.2A",registrationUrl:"https://www.tnrxreport.com/NewRegistration.aspx",liveTransmission:false};
  }
  if(action==="setup"&&method==="POST")return saveProfile(me,id,s,body);
  if(action==="certificate"&&method==="POST")return upload(me,id,body);
  if(action==="certificate"&&method==="GET")return retrieve(id,query.get("version"));
  fail(404,"No live reporting endpoint is installed.");
}
