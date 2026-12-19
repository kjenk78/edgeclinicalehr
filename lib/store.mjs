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
  if (!res.ok) { const err = new Error("Database request failed."); err.status = res.status; err.code = j.error?.status; throw err; }
  return j;
}

const firestore = {
  async get(coll, id) {
    const d = await fs(`/${coll}/${encodeURIComponent(id)}`);
    return d ? fromDoc(d) : null;
  },
  // filters: [[field, value], ...] all must match (equality).
  async query(coll, filters = []) {
    const where = filters.length === 0 ? undefined
      : filters.length === 1 ? { fieldFilter: { field: { fieldPath: filters[0][0] }, op: "EQUAL", value: { stringValue: String(filters[0][1]) } } }
      : { compositeFilter: { op: "AND", filters: filters.map(([f, v]) => ({ fieldFilter: { field: { fieldPath: f }, op: "EQUAL", value: { stringValue: String(v) } } })) } };
    const rows = await fs(":runQuery", "POST", { structuredQuery: { from: [{ collectionId: coll }], ...(where ? { where } : {}) } });
    return (rows || []).filter(r => r.document).map(r => fromDoc(r.document));
  },
  // Atomically reserve an ID without overwriting it (safe across Run instances).
  async create(coll, id, fields) {
    const name = `projects/${PROJECT}/databases/(default)/documents/${coll}/${encodeURIComponent(id)}`;
    try {
      await fs(":commit", "POST", { writes: [{ update: { name, fields: toFields(fields) }, currentDocument: { exists: false } }] });
      return true;
    } catch (e) {
      if (e.status === 409 || e.status === 412 || ["ALREADY_EXISTS", "FAILED_PRECONDITION"].includes(e.code)) return false;
      throw e;
    }
  },
  // writes: [{coll, id, fields}] upserts and [{coll, id, delete:true}]
  async commit(writes) {
    for (let i = 0; i < writes.length; i += 400) {
      const chunk = writes.slice(i, i + 400).map(w => {
        const name = `projects/${PROJECT}/databases/(default)/documents/${w.coll}/${encodeURIComponent(w.id)}`;
        return w.delete ? { delete: name } : { update: { name, fields: toFields(w.fields) } };
      });
      await fs(":commit", "POST", { writes: chunk });
    }
  }
};

const mem = new Map(); // "coll/id" -> fields
const memory = {
  async get(coll, id) { const f = mem.get(coll + "/" + id); return f ? { ...f, _id: id } : null; },
  async query(coll, filters = []) {
    const out = [];
    for (const [k, f] of mem) {
      const [c, ...rest] = k.split("/");
      if (c !== coll) continue;
      if (filters.every(([field, v]) => f[field] === String(v))) out.push({ ...f, _id: rest.join("/") });
    }
    return out;
  },
  async create(coll, id, fields) {
    const key = coll + "/" + id;
    if (mem.has(key)) return false;
    mem.set(key, Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)])));
    return true;
  },
  async commit(writes) {
    for (const w of writes) {
      if (w.delete) mem.delete(w.coll + "/" + w.id);
      else mem.set(w.coll + "/" + w.id, Object.fromEntries(Object.entries(w.fields).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)])));
    }
  }
};

export const store = process.env.EDGE_STORE === "memory" ? memory : firestore;
