// Keep large original migration files in a separate private collection.
// Archive metadata stays in the normal database; source chunks do not appear
// in routine session responses or patient charts.
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";
const PART_BYTES = 512 * 1024;
const SOURCE_MAX = 200 * 1024 * 1024;
const PART_BATCH = 8;
const safeId = x => typeof x === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(x);
const key = (clinic,id,i) => clinic + "__" + id + "__" + i;
export async function migrationSourceApi(me, method, params, body) {
  if (me.kind !== "admin") throw new HttpError(403,"Only the organization administrator can manage migration source files.");
  const clinic = method === "POST" ? body?.clinic : params.get("clinic");
  const id = method === "POST" ? body?.id : params.get("id");
  const start = method === "POST" ? body?.start : Number(params.get("start"));
  if (!safeId(clinic)||!safeId(id)||!Number.isInteger(start)||start<0||start%PART_BATCH!==0) throw new HttpError(400,"Invalid migration source request.");
  const stored = await store.get("records","migrationArchives__"+id);
  if (!stored || stored.clinic !== clinic) throw new HttpError(404,"Migration archive not found.");
  const a = JSON.parse(stored.data);
  const bytes = a.sourceBytes, total = a.sourceParts;
  if(a.id!==id||a.clinic!==clinic||!Number.isInteger(bytes)||bytes<1||bytes>SOURCE_MAX||total!==Math.ceil(bytes/PART_BYTES)||start>=total) throw new HttpError(400,"Invalid migration archive size.");
  const n = Math.min(PART_BATCH,total-start);
  if (method === "GET") {
    if (a.uploadedParts !== total) throw new HttpError(409,"The original source has not finished uploading.");
    const parts=[];
    for(let i=start;i<start+n;i++){
      const part=await store.get("migrationSourceParts",key(clinic,id,i));
      if(!part||part.clinic!==clinic||part.archive!==id||part.index!==String(i))throw new HttpError(409,"The source archive is incomplete.");
      parts.push(part.data);
    }
    return {parts};
  }
  if (a.state !== "Uploading source" || !Array.isArray(body.parts) || body.parts.length !== n || a.uploadedParts !== start) throw new HttpError(409,"Migration source is out of sequence. Review the import history before retrying.");
  const writes=[];
  for(let j=0;j<n;j++){
    const b64=body.parts[j],i=start+j,length=Math.min(PART_BYTES,bytes-i*PART_BYTES);
    if(typeof b64!=="string"||b64.length!==4*Math.ceil(length/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)||Buffer.from(b64,"base64").length!==length)throw new HttpError(400,"Invalid source chunk.");
    writes.push({coll:"migrationSourceParts",id:key(clinic,id,i),createOnly:true,fields:{clinic,archive:id,index:i,data:b64}});
  }
  const updated={...a,uploadedParts:start+n};
  const { _id, ...fields } = stored;
  writes.push({coll:"records",id:"migrationArchives__"+id,fields:{...fields,data:JSON.stringify(updated),updatedAt:new Date().toISOString(),updatedBy:me.uid}});
  // Source chunks and their progress checkpoint are committed together.
  await store.commit(writes);
  return {archive:updated};
}
