// Independently recorded, create-only audit of server disclosures. No patient
// names, clinical content, bearer tokens, email bodies or raw query strings.
// This is evidence of ePHI delivery, not proof a person viewed every chart.
import {randomUUID,createHash} from "node:crypto";
import {store} from "./store.mjs";
const ID=/^[\w.-]{1,120}$/;
const fieldsFor=(me,action,{clinic="",patient="",counts={},target=""}={},now=new Date())=>{
  const at=now.toISOString();
  return {actor:String(me.uid||"").slice(0,160),kind:String(me.kind||""),role:String(me.role||""),clinic:clinic||me.clinic||"",patient:patient||"",action,
    target:ID.test(target)?target:"",at,day:at.slice(0,10),counts:JSON.stringify(counts)};
};
export async function recordDisclosure(me,action,meta={},storage=store,now=new Date()){
  if(!me?.uid)throw new Error("Missing authenticated audit actor");
  await storage.commit([{coll:"privacyAudit",id:randomUUID(),createOnly:true,fields:fieldsFor(me,action,meta,now)}]);
}
export async function recordWorkspaceDisclosure(me,db,storage=store,now=new Date()){
  // One scope entry per clinic: org admin may download a wider workspace.
  // Only record counts, not contents, under the protected audit store.
  const scopes=arr=>Array.isArray(arr)?arr:[];
  const clinicIds=me.kind==="admin"?scopes(db.clinics).map(c=>c.id):[me.clinic];
  const writes=clinicIds.filter(x=>typeof x==="string"&&x).map(clinic=>{
    const counts={};
    for(const [key,rows]of Object.entries(db))if(Array.isArray(rows))counts[key]=rows.filter(x=>key==="clinics"?x.id===clinic:x.clinic===clinic).length;
    return {coll:"privacyAudit",id:randomUUID(),createOnly:true,fields:fieldsFor(me,"workspace-disclosed",{clinic,patient:me.kind==="patient"?me.recordId:"",counts},now)};
  });
  if(writes.length)await storage.commit(writes);
}
// Read-only bounded daily audit reports. Only the organization administrator
// can inspect records; no browser endpoint can write/delete from this store.
export async function privacyAuditApi(me,query,storage=store){
  if(me.kind!=="admin")throw Object.assign(new Error("Organization administrator access required."),{status:403});
  const day=query.get("day")||new Date().toISOString().slice(0,10),clinic=query.get("clinic")||"",after=query.get("after")||"";
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day||(clinic&&!ID.test(clinic))||(after&&!ID.test(after)))throw Object.assign(new Error("Choose a valid day and clinic."),{status:400});
  const rows=await storage.query("privacyAudit",[["day",day],...(clinic?[["clinic",clinic]]:[])]);
  const sorted=rows.sort((a,b)=>a._id.localeCompare(b._id)),page=sorted.filter(x=>x._id>after).slice(0,200);
  await recordDisclosure(me,"privacy-audit-view",{clinic,counts:{records:page.length}},storage);
  return {day,clinic,events:page,next:sorted.some(x=>x._id>(page.at(-1)?._id||"~"))?page.at(-1)._id:""};
}

// Permission fingerprint, no clinical data. Browser rechecks this while open
// so a suspended/changed account does not keep displaying a stale workspace.
export async function accessRevision(me,storage=store){
  let fields={kind:me.kind,role:me.role,clinic:me.clinic,recordId:me.recordId||""};
  if(me.kind!=="admin"){
    const [record,clinic]=await Promise.all([storage.get("records",(me.kind==="staff"?"staff":"patients")+"__"+me.recordId),storage.get("records","clinics__"+me.clinic)]);
    const r=JSON.parse(record?.data||"null"),c=JSON.parse(clinic?.data||"null");
    if(!r||!c||record.clinic!==me.clinic)throw Error("Access assignment unavailable.");
    fields={...fields,clinicStatus:c.access?.status,...(me.kind==="staff"?{access:r.access,isProvider:r.isProvider}:{portalAccess:r.portalAccess?.status,visibility:r.portalVisibility?.overrides,defaults:c.portalVisibility?.defaults})};
  }
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}
