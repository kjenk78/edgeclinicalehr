// Local, incomplete R4 read/search adapter. No production access and no US Core
// conformance claim. Authorization and storage are handled in the pilot service.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const ID = /^[A-Za-z0-9.\-]{1,64}$/;
const STATUS = { Immunization: true, MedicationStatement: true, MedicationRequest: true, ServiceRequest: true, DiagnosticReport: true, Observation: true, MedicationDispense: true, Encounter: true, DocumentReference: true };
const SEARCH = Object.freeze({
  Patient: { _id: "token", identifier: "token", name: "string", birthdate: "date" },
  Condition: { _id: "token", patient: "reference", code: "token" },
  Observation: { _id: "token", patient: "reference", code: "token", category: "token", status: "token", date: "date" },
  MedicationStatement: { _id: "token", patient: "reference", status: "token" },
  MedicationRequest: { _id: "token", patient: "reference", status: "token" },
  ServiceRequest: { _id: "token", patient: "reference", status: "token" },
  DiagnosticReport: { _id: "token", patient: "reference", status: "token" },
  MedicationDispense: { _id: "token", patient: "reference", status: "token" },
  Encounter: { _id: "token", patient: "reference", status: "token" },
  DocumentReference: { _id: "token", patient: "reference", status: "token" },
  AllergyIntolerance: { _id: "token", patient: "reference", code: "token" },
  Immunization: { _id: "token", patient: "reference", status: "token", "vaccine-code": "token", date: "date" }
});
export const RESOURCE_TYPES = Object.freeze(Object.keys(SEARCH).filter(t=>!["AllergyIntolerance","Immunization"].includes(t)));
export const BACKEND_RESOURCE_TYPES = Object.freeze(Object.keys(SEARCH));
const tag = { system: "urn:edgeclinical:engineering", code: "incomplete-test-preview" };
export class PilotError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new PilotError(status, code, message); };
const invalid = message => fail(400, "invalid", message);
const list = x => Array.isArray(x) ? x : [];
const norm = x => String(x || "").normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase("en-US");
const date = x => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && !x.startsWith("0000-") && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x;
const digest = x => createHash("sha256").update(x).digest("base64url");
const safeEqual = (a,b) => {
  const aa=Buffer.from(a), bb=Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa,bb);
};

export function capabilityStatement(base, types=RESOURCE_TYPES) {
  return {
    resourceType: "CapabilityStatement", status: "draft", experimental: true,
    date: "2026-12-24", kind: "instance", name: "EdgeClinicalLocalEngineeringPreview",
    title: "EdgeClinical local engineering preview — incomplete",
    description: "Synthetic-only R4 read/search subset; no US Core certification claim or production service.",
    fhirVersion: "4.0.1", format: ["json"],
    implementation: { description: "Loopback synthetic test service", url: base },
    rest: [{ mode: "server", resource: types.map(type => ({
      type, interaction: [{ code:"read" },{ code:"search-type" }],
      searchParam: Object.entries(SEARCH[type]).map(([name,type])=>({name,type,
        documentation: "Limited local preview; single exact or documented prefix match only."}))
    })) }]
  };
}

export function operationOutcome(status, message) {
  const code = ({400:"invalid",401:"login",403:"forbidden",404:"not-found",405:"not-supported",413:"too-costly",429:"throttled"})[status] || "processing";
  return { resourceType:"OperationOutcome", issue:[{severity:"error",code,diagnostics: message}] };
}

// Replace only structured Reference.reference values, not clinical text.
// Read/search bundle fullUrl and linked-resource references use the same
// configured FHIR server URL, never a caller-controlled Host or forwarded header.
export function serverResources(preview, base) {
  const entries = preview?.bundle?.entry || [];
  if (entries.length > 2000) fail(413,"too-costly","Synthetic chart exceeds preview resource limit.");
  const urls = new Map(entries.map(e=>[e.fullUrl, base+"/"+e.resource.resourceType+"/"+e.resource.id]));
  function visit(x) {
    if (Array.isArray(x)) return x.map(visit);
    if (!x || typeof x !== "object") return x;
    return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,k==="reference" && typeof v==="string" && urls.has(v) ? urls.get(v) : visit(v)]));
  }
  return entries.map(e=>{
    const resource=visit(e.resource);
    resource.meta={...(resource.meta||{}),tag:[...list(resource.meta?.tag),tag]};
    return { fullUrl:urls.get(e.fullUrl), resource };
  });
}
function tokenParts(raw) {
  if (typeof raw !== "string" || !raw || raw.length > 256 || /[,\\$]/.test(raw)) invalid("Unsupported token search.");
  const parts = raw.split("|");
  if(parts.length>2 || !parts.at(-1)) invalid("Unsupported token search.");
  return parts.length===1 ? {code:parts[0]} : {system:parts[0],code:parts[1]};
}
function matchesToken(raw, codings) {
  const t=tokenParts(raw);
  return codings.some(c=>c.code===t.code && (t.system===undefined || (c.system||"")===t.system));
}
function validateDateSearch(raw) {
  const prefix=/^(eq|ge|gt|le|lt)/.exec(raw)?.[1] || "eq";
  const d=raw.replace(/^(eq|ge|gt|le|lt)/,"");
  if (!date(d)) invalid("Only full calendar-date search and eq/ge/gt/le/lt are supported.");
  return {prefix,d};
}
function matchesDate(raw, actual) {
  const {prefix,d}=validateDateSearch(raw);
  if(!date(actual)) return false;
  return ({eq:actual===d, ge:actual>=d, gt:actual>d, le:actual<=d, lt:actual<d})[prefix];
}
function patientReference(raw, base) {
  if (raw.startsWith(base+"/Patient/")) raw=raw.slice((base+"/Patient/").length);
  else if(raw.startsWith("Patient/")) raw=raw.slice(8);
  if(!ID.test(raw)) invalid("Patient reference must be a logical Patient identifier in this preview.");
  return raw;
}
const codes = r=>list(r.code?.coding);
const categories = r=>list(r.category).flatMap(x=>list(x.coding));
function matches(key, value, r, base) {
  switch(key) {
    case "_id": return r.id===value;
    case "patient": return (r.subject?.reference||r.patient?.reference)===base+"/Patient/"+patientReference(value,base);
    case "identifier": return matchesToken(value,list(r.identifier).map(x=>({system:x.system,code:x.value})));
    case "name": return list(r.name).some(n=>[n.text,n.family,...list(n.given),...list(n.suffix),...list(n.prefix)].some(x=>norm(x).startsWith(norm(value)) || norm(x).split(/\s+/).some(part=>part.startsWith(norm(value)))));
    case "birthdate": return matchesDate(value,r.birthDate);
    case "date": return matchesDate(value,r.effectiveDateTime||r.occurrenceDateTime);
    case "vaccine-code": return matchesToken(value,list(r.vaccineCode?.coding));
    case "code": return matchesToken(value,codes(r));
    case "category": return matchesToken(value,categories(r));
    case "status": return matchesToken(value,STATUS[r.resourceType] ? [{code:r.status}] : []);
    default: return false;
  }
}

// A small signed cursor is bound to the grant, filter set, resource, page size
// and expiry. It has no patient names, search terms or raw authorization token.
function encodeCursor(data, secret) {
  const value=Buffer.from(JSON.stringify(data)).toString("base64url");
  return value+"."+createHmac("sha256",secret).update(value).digest("base64url");
}
function decodeCursor(raw, expected, secret, now) {
  if(!/^[A-Za-z0-9_-]{1,512}\.[A-Za-z0-9_-]{43}$/.test(raw)) invalid("Invalid continuation.");
  const [value,signature]=raw.split(".");
  const correct=createHmac("sha256",secret).update(value).digest("base64url");
  if(!safeEqual(signature,correct)) invalid("Invalid continuation.");
  let payload;
  try { payload=JSON.parse(Buffer.from(value,"base64url")); } catch { invalid("Invalid continuation."); }
  if(!payload || payload.g!==expected.g || payload.q!==expected.q || !Number.isInteger(payload.i) || payload.i<0 ||
     !Number.isFinite(payload.exp) || payload.exp<=now || payload.exp>expected.exp) invalid("Invalid or expired continuation.");
  return payload.i;
}
function validateSearch(type,params,base) {
  const filters=[];
  const seen=new Set();
  for (const [key,value] of params) {
    if(seen.has(key) || !value || value.length>256 || /[\u0000-\u001f\u007f]/.test(value)) invalid("Repeated, empty or invalid search parameter.");
    seen.add(key);
    if(key==="_count" || key==="_cursor") continue;
    if(!Object.hasOwn(SEARCH[type],key)) invalid("Unsupported search parameter.");
    if(key==="_id" && !ID.test(value)) invalid("Invalid logical identifier.");
    if(key==="patient") patientReference(value,base);
    if(["identifier","code","category","status","vaccine-code"].includes(key)) tokenParts(value);
    if(["date","birthdate"].includes(key)) validateDateSearch(value);
    if(key==="name" && (!norm(value).trim() || /[,\\]/.test(value))) invalid("Unsupported name search.");
    filters.push([key,value]);
  }
  return filters.sort(([a],[b])=>a.localeCompare(b));
}

export function fhirReadSearch({ type, id, params, entries, grant, tokenHash, now, base, cursorSecret, types=RESOURCE_TYPES }) {
  if(!types.includes(type)) fail(404,"not-found","Resource type not available.");
  const permission=id ? "r":"s";
  if(!grant.permissions.get(type)?.has(permission)) fail(403,"forbidden","The grant does not permit this operation.");
  const typed=entries.filter(e=>e.resource.resourceType===type);
  if(id) {
    if(!ID.test(id) || params.size) invalid("Invalid read request.");
    const found=typed.find(e=>e.resource.id===id);
    if(!found) fail(404,"not-found","Resource not found.");
    return found.resource;
  }
  const filters=validateSearch(type,params,base);
  const rawCount=params.get("_count")||"20";
  if(!/^[1-9][0-9]?$/.test(rawCount) || Number(rawCount)>50) invalid("Page size must be 1–50.");
  const count=Number(rawCount);
  const queryKey=digest(JSON.stringify([type,filters,count]));
  const expected={g:tokenHash,q:queryKey,exp:grant.expires};
  const offset=params.has("_cursor") ? decodeCursor(params.get("_cursor"),expected,cursorSecret,now) : 0;
  const matching=typed.filter(e=>filters.every(([key,value])=>matches(key,value,e.resource,base))).sort((a,b)=>a.resource.id.localeCompare(b.resource.id));
  const q=new URLSearchParams(filters);
  q.set("_count",String(count));
  if(params.has("_cursor")) q.set("_cursor",params.get("_cursor"));
  const link=[{ relation:"self",url:base+"/"+type+"?"+q.toString() }];
  if(offset+count<matching.length) {
    q.set("_cursor",encodeCursor({...expected,i:offset+count},cursorSecret));
    link.push({relation:"next",url:base+"/"+type+"?"+q.toString()});
  }
  return {resourceType:"Bundle",type:"searchset",meta:{tag:[tag]},total:matching.length,link,
    entry:matching.slice(offset,offset+count).map(e=>({...e,search:{mode:"match"}}))};
}
