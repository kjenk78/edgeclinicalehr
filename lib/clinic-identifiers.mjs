// Private site-level configuration, not included in the ordinary records API.
// NPI and license are optional, independent, and are not provider credentials.
import { HttpError } from "./api.mjs";
import { store } from "./store.mjs";

const COLLECTION = "clinicIdentifiers";
const fail = (status, message) => { throw new HttpError(status, message); };
const validId = id => typeof id === "string" && /^[\w-]{1,120}$/.test(id);

function optionalText(value, label, max) {
  if (typeof value !== "string") fail(400, label + " must be text (or an empty string).");
  const text = value.trim();
  if (text.length > max || /[\u0000-\u001f\u007f]/.test(text)) fail(400, "Invalid " + label + ".");
  return text;
}

export async function clinicIdentifiersApi(me, method, params, body) {
  // No staff grants or role-preview selections grant access to this data.
  if (!me?.uid || me.kind !== "admin" || me.role !== "Administrator") {
    fail(403, "Organization administrator access required.");
  }
  if (method !== "GET" && method !== "POST") fail(405, "Method not allowed.");
  if (method === "POST" && (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some(k => !["clinic", "npi", "licenseNumber", "tin"].includes(k)))) {
    fail(400, "Only clinic, NPI, license number and TIN are accepted.");
  }
  const clinicId = method === "GET" ? params?.get("clinic") : body.clinic;
  if (!validId(clinicId)) fail(400, "Invalid clinic identifier.");
  const row = await store.get("records", "clinics__" + clinicId);
  if (!row || row.coll !== "clinics" || row.clinic !== clinicId) fail(404, "Clinic not found.");
  const clinic = JSON.parse(row.data);
  if (clinic.id !== clinicId) fail(404, "Clinic not found.");
  if (clinic.access?.status === "Suspended") fail(403, "Clinic access is suspended.");
  if (method === "GET") {
    const saved = await store.get(COLLECTION, clinicId);
    return { npi: saved?.npi || "", licenseNumber: saved?.licenseNumber || "", tin: saved?.tin || "" };
  }

  // Require both field keys on save to prevent an accidental partial overwrite.
  const npi = optionalText(body.npi, "NPI", 10);
  if (npi && !/^\d{10}$/.test(npi)) fail(400, "NPI must be exactly 10 digits or blank.");
  const licenseNumber = optionalText(body.licenseNumber, "license number", 120);
  // Older clients may omit TIN when updating the two original fields.
  const existing = body.tin === undefined ? await store.get(COLLECTION, clinicId) : null;
  let tin = body.tin === undefined ? existing?.tin || "" : optionalText(body.tin, "TIN", 10);
  if (tin && !/^(?:\d{9}|\d{2}-\d{7})$/.test(tin)) fail(400, "TIN must contain nine digits (or be blank).");
  tin = tin.replace("-", "");
  // Separate collection: never returned in /api/session or written to the chart,
  // clinic header, printable/PDF template, records export, or patient portal.
  await store.commit([{ coll: COLLECTION, id: clinicId, fields: {
    clinic: clinicId, npi, licenseNumber, tin, updatedAt: new Date().toISOString(), updatedBy: me.uid
  } }]);
  return { saved: true };
}
