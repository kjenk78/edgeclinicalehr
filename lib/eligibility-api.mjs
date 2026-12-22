// Eligibility check endpoint. Read-only: it never writes records, never builds
// or returns an X12 file, and never contacts a payer or clearinghouse. Until a
// certified clearinghouse transport exists, it reports whether the patient's
// coverage and the clinic's identifiers are complete enough to check.
import { HttpError } from "./api.mjs";
import { store } from "./store.mjs";
import { eligibilityReadiness, splitName } from "./eligibility.mjs";

const fail = (status, message) => { throw new HttpError(status, message); };
const STAFF_ROLES = new Set(["Subadministrator", "Front desk", "Billing", "Clinician", "Supervisor", "General supervisor", "Nurse"]);

async function record(coll, id) {
  if (typeof id !== "string" || !/^[\w-]{1,160}$/.test(id)) return null;
  const row = await store.get("records", coll + "__" + id);
  if (!row || row.coll !== coll) return null;
  const item = JSON.parse(row.data);
  return item?.id === id ? { clinic: row.clinic, item } : null;
}

// The adapter is intentionally absent: transport is enabled only after clearinghouse certification.
export function clearinghouseTransport() { return null; }

export async function eligibilityApi(me, method, body) {
  if (method !== "POST") fail(405, "Method not allowed.");
  if (!me?.uid || (me.kind !== "admin" && !(me.kind === "staff" && STAFF_ROLES.has(me.role)))) fail(403, "Eligibility checks are limited to clinic staff.");
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => !["patient", "kind", "serviceDate"].includes(k))) fail(400, "Send patient, coverage kind and date of service only.");
  const kind = body.kind === undefined ? "primary" : body.kind;
  if (!["primary", "secondary"].includes(kind)) fail(400, "Choose primary or secondary coverage.");
  const pat = await record("patients", body.patient);
  if (!pat || (me.kind === "staff" && pat.clinic !== me.clinic)) fail(404, "Patient not found.");
  const clinic = await record("clinics", pat.clinic);
  if (!clinic || clinic.item.access?.status === "Suspended") fail(404, "Patient not found.");
  const p = pat.item, cov = (p.registration || {})[kind] || {};
  if (kind === "primary" && (p.ins === "Self pay" || cov.coverage === "Self pay")) return { connected: false, ready: false, selfPay: true, missing: [], message: "This patient is self-pay. There is no insurance to check." };
  const ids = await store.get("clinicIdentifiers", pat.clinic);
  const name = { first: p.firstName || splitName(p.name).first, last: p.lastName || splitName(p.name).last };
  const serviceDate = typeof body.serviceDate === "string" ? body.serviceDate : new Date().toISOString().slice(0, 10);
  const readiness = eligibilityReadiness({
    trace: "check", serviceDate,
    patient: { ...name, dob: p.dob },
    coverage: { payer: cov.payer || (kind === "primary" ? p.ins : ""), payerId: cov.payerId, member: cov.member, relationship: cov.relationship || "Self", subscriber: cov.subscriber, subscriberDob: cov.subscriberDob },
    provider: { name: clinic.item.name, npi: ids?.npi || "" }
  });
  const transport = clearinghouseTransport();
  if (!transport) {
    return {
      connected: false, ready: readiness.ready, missing: readiness.missing,
      message: readiness.ready
        ? "Coverage details are complete. Electronic eligibility checks will run here once the clearinghouse connection is certified. Until then, verify coverage on the payer or clearinghouse portal and record the result."
        : "Complete the missing details below. Electronic eligibility checks will run here once the clearinghouse connection is certified."
    };
  }
  fail(503, "Clearinghouse connection is not available.");
}
