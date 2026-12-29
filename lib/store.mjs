// Storage: Firestore (REST, service account) in production; in-memory when
// EDGE_STORE=memory for local testing. Documents hold flat string fields.
import { serviceToken } from "./identity.mjs";

const PROJECT = process.env.GOOGLE_CLOUD_PROJECT || process.env.PROJECT_ID || "";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const toFields = obj => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, { stringValue: String(v) }]));
const fromDoc = doc => {
  const out = {};
  for (const [k, v] of Object.entries(doc.fields || {})) out[k] = v.stringValue ?? v.integerValue ?? v.booleanValue ?? null;
  out._id = doc.name.split("/").pop();
  return out;
};

async function fs(path, method = "GET", body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Authorization": "Bearer " + await serviceToken(), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 404 && method === "GET") return null;
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error("Database error: " + (j.error?.message || res.status));
  return j;
}

const firestore = {
  async get(coll, id) {
    const d = await fs(`/${coll}/${encodeURIComponent(id)}`);
    return d ? fromDoc(d) : null;
  },
  async getVersioned(coll,id) {
    const d=await fs(`/${coll}/${encodeURIComponent(id)}`);
    return d?{row:fromDoc(d),version:d.updateTime}:null;
  },
  // filters: [[field, value], ...] all must match (equality).
  async query(coll, filters = []) {
    const where = filters.length === 0 ? undefined
      : filters.length === 1 ? { fieldFilter: { field: { fieldPath: filters[0][0] }, op: "EQUAL", value: { stringValue: String(filters[0][1]) } } }
      : { compositeFilter: { op: "AND", filters: filters.map(([f, v]) => ({ fieldFilter: { field: { fieldPath: f }, op: "EQUAL", value: { stringValue: String(v) } } })) } };
    const rows = await fs(":runQuery", "POST", { structuredQuery: { from: [{ collectionId: coll }], ...(where ? { where } : {}) } });
    return (rows || []).filter(r => r.document).map(r => fromDoc(r.document));
  },
  // writes: [{coll, id, fields}] upserts and [{coll, id, delete:true}]
  async commit(writes) {
    for (let i = 0; i < writes.length; i += 400) {
      const chunk = writes.slice(i, i + 400).map(w => {
        const name = `projects/${PROJECT}/databases/(default)/documents/${w.coll}/${encodeURIComponent(w.id)}`;
        const pre=w.createOnly?{currentDocument:{exists:false}}:w.ifVersion!==undefined?{currentDocument:{updateTime:w.ifVersion}}:{};
        return w.delete ? { delete: name,...pre } : { update: { name, fields: toFields(w.fields) },...pre };
      });
      await fs(":commit", "POST", { writes: chunk });
    }
  }
};

const mem = new Map(), versions=new Map(); let revision=0; // "coll/id" -> fields
// Same rule as Firestore, so a bad document id fails in tests and not first in the live EHR.
const checkId = id => { if (typeof id !== "string" || !id || id === "." || id === ".." || /^__.*__$/.test(id) || id.includes("/") || Buffer.byteLength(id) > 1500) throw new Error("Database error: invalid document id"); };
const memory = {
  async get(coll, id) { checkId(id); const f = mem.get(coll + "/" + id); return f ? { ...f, _id: id } : null; },
  async getVersioned(coll,id){checkId(id);const key=coll+"/"+id,f=mem.get(key);return f?{row:{...f,_id:id},version:versions.get(key)}:null},
  async query(coll, filters = []) {
    const out = [];
    for (const [k, f] of mem) {
      const [c, ...rest] = k.split("/");
      if (c !== coll) continue;
      if (filters.every(([field, v]) => f[field] === String(v))) out.push({ ...f, _id: rest.join("/") });
    }
    return out;
  },
  async commit(writes) {
    for (const w of writes) checkId(w.id);
    for (const w of writes) {
      const key=w.coll+"/"+w.id;
      if(w.createOnly&&mem.has(key))throw new Error("Record already exists");
      if(w.ifVersion!==undefined&&(!mem.has(key)||versions.get(key)!==w.ifVersion))throw new Error("Record version changed");
    }
    for (const w of writes) {
      const key=w.coll+"/"+w.id;
      if (w.delete){mem.delete(key);versions.delete(key)}
      else {mem.set(key,Object.fromEntries(Object.entries(w.fields).filter(([,v])=>v!==undefined&&v!==null).map(([k,v])=>[k,String(v)])));versions.set(key,String(++revision))}

    }
  }
};

export const store = process.env.EDGE_STORE === "memory" ? memory : firestore;
