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
      Object.keys(body).some(k => !["clinic", "npi", "ein", "licenseNumber"].includes(k)))) {
    fail(400, "Only clinic, NPI, EIN/TIN and license number are accepted.");
  }
  const clinicId = method === "GET" ? params?.get("clinic") : body.clinic;
  // Organization-wide list for the administrator console.
  if (method === "GET" && clinicId === "all") {
    const rows = await store.query(COLLECTION, []);
    return { clinics: rows.map(r => ({ clinic: r.clinic, npi: r.npi || "", ein: r.ein || "", licenseNumber: r.licenseNumber || "", updatedAt: r.updatedAt || "" })) };
  }
  if (!validId(clinicId)) fail(400, "Invalid clinic identifier.");
  const row = await store.get("records", "clinics__" + clinicId);
  if (!row || row.coll !== "clinics" || row.clinic !== clinicId) fail(404, "Clinic not found.");
  const clinic = JSON.parse(row.data);
  if (clinic.id !== clinicId) fail(404, "Clinic not found.");
  if (clinic.access?.status === "Suspended") fail(403, "Clinic access is suspended.");
  if (method === "GET") {
    const saved = await store.get(COLLECTION, clinicId);
    return { npi: saved?.npi || "", ein: saved?.ein || "", licenseNumber: saved?.licenseNumber || "" };
  }

  // Require both field keys on save to prevent an accidental partial overwrite.
  const npi = optionalText(body.npi, "NPI", 10);
  if (npi && !/^\d{10}$/.test(npi)) fail(400, "NPI must be exactly 10 digits or blank.");
  const licenseNumber = optionalText(body.licenseNumber, "license number", 120);
  // EIN/TIN: 9 digits, stored as XX-XXXXXXX. Older clients that don't send it keep the saved value.
  let ein;
  if (body.ein === undefined) ein = (await store.get(COLLECTION, clinicId))?.ein || "";
  else {
    const raw = optionalText(body.ein, "EIN/TIN", 11).replace(/[\s-]/g, "");
    if (raw && !/^\d{9}$/.test(raw)) fail(400, "EIN/TIN must be 9 digits (XX-XXXXXXX) or blank.");
    ein = raw ? raw.slice(0, 2) + "-" + raw.slice(2) : "";
  }
  // Separate collection: never returned in /api/session or written to the chart,
  // clinic header, printable/PDF template, records export, or patient portal.
  await store.commit([{ coll: COLLECTION, id: clinicId, fields: {
    clinic: clinicId, npi, ein, licenseNumber, updatedAt: new Date().toISOString(), updatedBy: me.uid
  } }]);
  return { saved: true };
}
