// Dedicated scan storage: no scan bytes in patient profiles or portal payloads.
// Scanning is on unless turned off with EDGE_SCAN_PILOT=0 on the server.
import crypto from "node:crypto";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";
import { isMock } from "./identity.mjs";
import { staffReadPolicy } from "./staff-read-access.mjs";

export const DOCUMENT_TYPES = Object.freeze(["Consents & signed forms","Intake & health history","Identification","Insurance Card","Social Security Card","Test Results","Referral Document","Medical Records","Wound Photo","Patient Photo","Miscellaneous"]);
export const MAX_SCAN_BYTES = 600 * 1024;
// Inventory paperwork (packing slips, invoices, order forms) is filed per clinic, not per patient.
export const INVENTORY = "__inventory";
export const INVENTORY_TYPES = Object.freeze(["Packing slip / shipment receipt","Invoice","DEA Form 222 / order form","Certificate of analysis","Returns & disposal record","Other inventory record"]);
const typesFor = patient => patient === INVENTORY ? INVENTORY_TYPES : DOCUMENT_TYPES;
const STAFF = new Set(["Subadministrator","Clinician","Supervisor","General supervisor","Nurse","Front desk"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPES = new Map([["application/pdf","pdf"],["image/jpeg","jpg"],["image/png","png"]]);
const enabled = () => process.env.EDGE_SCAN_PILOT !== "0";
const METHODS = ["camera","windows","ambir"];
const DEFAULT_METHODS = ["camera","windows"];
async function clinicMethods(clinic) {
  const config = await store.get("scanSettings",clinic);
  if (!config) return DEFAULT_METHODS.slice();
  try { const methods = JSON.parse(config.methods); return Array.isArray(methods) ? METHODS.filter(m=>methods.includes(m)) : []; }
  catch { return []; }
}
async function scanSettings(me,method,query,body) {
  const clinic = requiredId(method==="POST"?body?.clinic:query.get("clinic"));
  await patientScope(me,clinic,INVENTORY);
  const canManage = me.kind==="admin" || me.kind==="staff"&&me.role==="Subadministrator";
  if(method==="GET")return {methods:await clinicMethods(clinic),canManage};
  if(!canManage)throw new HttpError(403,"Clinic administrator access required.");
  const methods=body?.methods;
  if(!Array.isArray(methods)||methods.some(m=>!METHODS.includes(m))||new Set(methods).size!==methods.length)throw new HttpError(400,"Choose valid scanning methods.");
  if(methods.includes("ambir")&&body?.ambirPilotConfirmed!==true)throw new HttpError(400,"Confirm the Ambir workstation pilot and security requirements.");
  const next=METHODS.filter(m=>methods.includes(m)),at=new Date().toISOString(),id="scan-settings-"+crypto.randomUUID();
  const audit={id,clinic,time:at,role:me.role||"Administrator",msg:"Clinic scan methods updated · "+(next.join(", ")||"File upload only"),actor:me.uid};
  await store.commit([{coll:"scanSettings",id:clinic,fields:{clinic,methods:JSON.stringify(next),updatedAt:at,updatedBy:me.uid}},{coll:"records",id:"audit__"+id,fields:{coll:"audit",rid:id,clinic,patient:"",data:JSON.stringify(audit),updatedAt:at,updatedBy:me.uid},createOnly:true}]);
  return {methods:next,canManage};
}

function permitted(me) { return me.kind === "admin" || (me.kind === "staff" && STAFF.has(me.role)); }
function checkRole(me) { if (!permitted(me)) throw new HttpError(403,"Document scanning is not available for this account."); }
const ADMIN_DOCUMENTS=new Set(["Identification","Insurance Card","Patient Photo","Consents & signed forms"]);
export async function scanReadScope(me){
  if(me.kind==="admin")return ()=>true;
  const staff=me.recordId?await store.get("records","staff__"+me.recordId):null,access=staff?.clinic===me.clinic?JSON.parse(staff.data).access:{};
  const policy=staffReadPolicy(me,access);
  return row=>row.patient===INVENTORY?me.role==="Subadministrator"||policy.grants.has("inventory")||policy.views.has("inventory"):policy.chart||ADMIN_DOCUMENTS.has(row.category);
}
function requiredId(id) { if (typeof id !== "string" || !/^[\w-]{1,120}$/.test(id)) throw new HttpError(400,"Invalid record identifier."); return id; }
async function patientScope(me, clinic, patient) {
  checkRole(me); requiredId(clinic); requiredId(patient);
  if (me.kind !== "admin" && me.clinic !== clinic) throw new HttpError(403,"Clinic access is restricted.");
  if (patient === INVENTORY) {
    const c = await store.get("records","clinics__"+clinic);
    if (!c) throw new HttpError(404,"Clinic not found.");
    if (JSON.parse(c.data).access?.status === "Suspended") throw new HttpError(403,"Clinic access is suspended.");
    return;
  }
  const [c,p] = await Promise.all([store.get("records","clinics__"+clinic),store.get("records","patients__"+patient)]);
  if (!c || !p || p.clinic !== clinic) throw new HttpError(404,"Patient not found in this clinic.");
  if (JSON.parse(c.data).access?.status === "Suspended") throw new HttpError(403,"Clinic access is suspended.");
}
function validContent(type, b) {
  if (type === "application/pdf") return b.subarray(0,5).toString() === "%PDF-" && /%%EOF\s*$/.test(b.subarray(-1024).toString());
  if (type === "image/jpeg") return b.length > 4 && b[0] === 255 && b[1] === 216 && b[2] === 255 && b.at(-2) === 255 && b.at(-1) === 217;
  if (type === "image/png") return b.length > 24 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && b.subarray(-8,-4).toString() === "IEND";
  return false;
}
function decode(body) {
  const type = String(body?.type || "");
  if (!TYPES.has(type) || typeof body.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.data) || body.data.length > Math.ceil(MAX_SCAN_BYTES/3)*4) throw new HttpError(400,"Choose a PDF, JPEG or PNG no larger than 600 KB.");
  const b = Buffer.from(body.data,"base64");
  if (!b.length || b.length > MAX_SCAN_BYTES || b.toString("base64") !== body.data || !validContent(type,b)) throw new HttpError(400,"Invalid or unsupported scan file.");
  return { type, b, hash: crypto.createHash("sha256").update(b).digest("hex") };
}
const safeRow = d => ({ id:d._id, clinic:d.clinic, patient:d.patient, category:d.category, name:d.name, type:d.type, size:Number(d.size), date:d.date, at:d.at, by:d.by, source:d.source, ref:d.ref || "" });
const cleanRef = v => String(v || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 80);
// Backups: administrators (any clinic) and subadministrators (their own clinic) can export and restore scans.
function backupScope(me, clinic) {
  if (me.kind === "admin") return;
  if (me.kind === "staff" && me.role === "Subadministrator" && clinic === me.clinic) return;
  throw new HttpError(403, "Only administrators can back up or restore scanned documents.");
}
async function exportScans(me, query) {
  const clinic = query.get("clinic") || "";
  if (clinic !== "all") requiredId(clinic);
  if (clinic === "all" && me.kind !== "admin") throw new HttpError(403, "Only the organization administrator can export every clinic.");
  backupScope(me, clinic === "all" ? me.clinic : clinic);
  const rows = (clinic === "all" ? await store.query("scanIndex", []) : await store.query("scanIndex", [["clinic", clinic]])).filter(r => !r.deletedAt).sort((a, b) => a._id.localeCompare(b._id));
  const after = query.get("after") || "", page = rows.filter(r => r._id > after).slice(0, 20);
  const docs = [];
  for (const r of page) { const f = await store.get("scanFiles", r._id); if (f) docs.push({ ...safeRow(r), hash: r.hash, data: f.data }); }
  return { total: rows.length, docs, next: rows.some(r => r._id > (page.at(-1)?._id || "~")) ? page.at(-1)._id : "" };
}
// Puts a scan from a backup back, keeping its original details. Existing scans are left as they are.
async function restoreScan(me, body) {
  const d = body?.doc || {};
  backupScope(me, d.clinic);
  await patientScope(me, d.clinic, d.patient);
  const id = String(d.id || "").toLowerCase();
  if (!UUID.test(id) || !typesFor(d.patient).includes(d.category)) throw new HttpError(400, "Invalid scanned document in backup.");
  const { type, b, hash } = decode({ type: d.type, data: d.data });
  if (await store.get("scanIndex", id)) return { id, skipped: true };
  const at = /^\d{4}-\d{2}-\d{2}T/.test(d.at || "") ? d.at : new Date().toISOString();
  const row = { clinic: d.clinic, patient: d.patient, category: d.category, name: String(d.name || d.category + " scan").slice(0, 200), type, size: String(b.length), at, date: at.slice(0, 10), by: String(d.by || "Restored").slice(0, 120), actor: me.uid || "admin", hash, source: ["Workstation scanner", "Scan to folder", "File capture", "Camera capture", "Ambir scanner", "Generated phentermine letter"].includes(d.source) ? d.source : "File capture", ...(cleanRef(d.ref) ? { ref: cleanRef(d.ref) } : {}) };
  try { await store.commit([{ coll: "scanIndex", id, fields: row, createOnly: true }, { coll: "scanFiles", id, fields: { data: d.data }, createOnly: true }]); }
  catch { if (await store.get("scanIndex", id)) return { id, skipped: true }; throw new HttpError(503, "Scan could not be restored. Try again."); }
  return { id, restored: true };
}
// Administrators (any clinic) and subadministrators (their own clinic) can delete a scanned or uploaded
// document, e.g. one filed to the wrong patient. The file is removed; a tombstone row (who, when, why) and an
// audit entry remain, and the id can't be reused or restored from an older backup.
async function deleteScan(me, clinic, patient, body) {
  backupScope(me, clinic);
  const id = String(body?.id || "").toLowerCase(), reason = String(body?.reason || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 300);
  if (!UUID.test(id)) throw new HttpError(400, "Invalid scan.");
  if (reason.length < 3) throw new HttpError(400, "Enter a reason for deleting this document.");
  const row = await store.get("scanIndex", id);
  if (!row || row.clinic !== clinic || row.patient !== patient) throw new HttpError(404, "Scan not found.");
  if (row.deletedAt) return { id, deleted: true, already: true };
  const at = new Date().toISOString(), by = me.name || me.role || "Administrator";
  const { _id, ...fields } = row;
  const audit = { id: "scandel-" + id, clinic, time: at, role: me.role || "Administrator", msg: "Document deleted · " + row.category + " · " + (patient === INVENTORY ? "inventory" : patient) + " · " + reason, actor: me.uid };
  await store.commit([
    { coll: "scanIndex", id, fields: { ...fields, deletedAt: at, deletedBy: by, deletedActor: me.uid || "", deleteReason: reason } },
    { coll: "scanFiles", id, delete: true },
    { coll: "records", id: "audit__" + audit.id, fields: { coll: "audit", rid: audit.id, clinic, patient: patient === INVENTORY ? "" : patient, data: JSON.stringify(audit), updatedAt: at, updatedBy: me.uid || "" }, createOnly: true }
  ]);
  return { id, deleted: true };
}
export async function scanApi(me, method, action, query, body) {
  checkRole(me);
  if (action === "settings") return scanSettings(me,method,query,body);
  if (action === "status" && method === "GET") return { enabled:enabled(), maxBytes:MAX_SCAN_BYTES, categories:DOCUMENT_TYPES, inventoryCategories:INVENTORY_TYPES };
  if (action === "export" && method === "GET") {if(me.kind!=="admin")throw new HttpError(403,"Organization administrator access is required for record export.");return exportScans(me,query);}
  if (action === "restore" && method === "POST") {if(me.kind!=="admin")throw new HttpError(403,"Organization administrator access is required for record restore.");return restoreScan(me,body);}
  const clinic = method === "POST" ? body?.clinic : query.get("clinic");
  const patient = method === "POST" ? body?.patient : query.get("patient");
  await patientScope(me,clinic,patient);
  if (action === "delete" && method === "POST") return deleteScan(me, clinic, patient, body);
  if (action === "list" && method === "GET") {
    const readable=await scanReadScope(me);
    const docs = (await store.query("scanIndex",[["clinic",clinic],["patient",patient]])).filter(d => !d.deletedAt&&readable(d));
    return { docs:docs.map(safeRow).sort((a,b)=>b.at.localeCompare(a.at)) };
  }
  if (action === "file" && method === "GET") {
    const id=query.get("id"); if (!UUID.test(id||"")) throw new HttpError(400,"Invalid scan.");
    const row=await store.get("scanIndex",id);
    if (!row || row.clinic!==clinic || row.patient!==patient || row.deletedAt) throw new HttpError(404,"Scan not found.");
    if(!(await scanReadScope(me))(row)) throw new HttpError(403,"This document requires clinical chart access.");
    const file=await store.get("scanFiles",id);
    if (!file) throw new HttpError(404,"Scan file not found.");
    return { doc:safeRow(row),data:file.data };
  }
  if (action !== "save" || method !== "POST") throw new HttpError(404,"Not found.");
  if (!enabled()) throw new HttpError(403,"Scanning pilot is not enabled.");
  if (!UUID.test(body.id||"") || !typesFor(patient).includes(body.category) || body.confirmed !== true || !["Workstation scanner","Scan to folder","File capture","Camera capture","Ambir scanner"].includes(body.source)) throw new HttpError(400,patient===INVENTORY?"Select a valid inventory document type and confirm the pages.":"Confirm the patient and select a valid document type.");
  const {type,b,hash}=decode(body);
  const id=body.id.toLowerCase();
  const same = row => row && row.clinic===clinic && row.patient===patient && row.category===body.category && row.hash===hash && row.actor===me.uid && row.source===body.source;
  const existing=await store.get("scanIndex",id);
  if(existing) {
    if(!same(existing)) throw new HttpError(409,"Scan identifier is already in use.");
    return { doc:safeRow(existing), alreadySaved:true };
  }
  const methodKey = {"Workstation scanner":"windows","Camera capture":"camera","Ambir scanner":"ambir"}[body.source];
  if (methodKey && !(await clinicMethods(clinic)).includes(methodKey)) throw new HttpError(403,"This scanning method is disabled for this clinic. Reopen the scan window.");
  const at=new Date().toISOString(), date=at.slice(0,10), by=me.name||me.role||"Administrator";
  const inv=patient===INVENTORY, ref=inv?cleanRef(body.ref):"";
  const row={clinic,patient,category:body.category,name:(inv?body.category.split(" /")[0]+(ref?" "+ref.replace(/[^\w.-]+/g,"-"):""):body.category+" scan")+" "+date+"."+TYPES.get(type),type,size:String(b.length),at,date,by,actor:me.uid,hash,source:body.source,...(ref?{ref}:{})};
  const audit={ id:"scan-"+id,clinic,time:at,role:me.role||"Administrator",msg:(inv?"Inventory document scanned · "+body.category+(ref?" · "+ref:""):"Document scanned · "+body.category+" · "+patient),actor:me.uid };
  try {
    await store.commit([
      {coll:"scanIndex",id,fields:row,createOnly:true},
      {coll:"scanFiles",id,fields:{data:body.data},createOnly:true},
      {coll:"records",id:"audit__"+audit.id,fields:{coll:"audit",rid:audit.id,clinic,patient:inv?"":patient,data:JSON.stringify(audit),updatedAt:at,updatedBy:me.uid},createOnly:true}
    ]);
  } catch {
    const committed=await store.get("scanIndex",id);
    if(same(committed)) return {doc:safeRow(committed),alreadySaved:true};
    if(committed) throw new HttpError(409,"Scan identifier is already in use.");
    throw new HttpError(503,"Scan could not be saved. Keep your preview and retry.");
  }
  return {doc:safeRow({...row,_id:id})};
}
