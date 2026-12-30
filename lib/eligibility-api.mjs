// Eligibility check endpoint. It first reports whether the patient's coverage and
// the clinic's identifiers are complete. A request goes to a payer only when the
// details are complete, the clinic's own clearinghouse connection is on (see
// clearinghouse-live.mjs), and the person handles insurance for that clinic.
import { HttpError } from "./api.mjs";
import { store } from "./store.mjs";
import { eligibilityReadiness, splitName } from "./eligibility.mjs";
import { liveConnection, mayCheck, payerIdFor, relationshipCode, runCheck } from "./clearinghouse-live.mjs";

const fail = (status, message) => { throw new HttpError(status, message); };
const STAFF_ROLES = new Set(["Subadministrator", "Front desk", "Billing", "Clinician", "Supervisor", "General supervisor", "Nurse"]);

async function record(coll, id) {
  if (typeof id !== "string" || !/^[\w-]{1,160}$/.test(id)) return null;
  const row = await store.get("records", coll + "__" + id);
  if (!row || row.coll !== coll) return null;
  const item = JSON.parse(row.data);
  return item?.id === id ? { clinic: row.clinic, item } : null;
}

export async function eligibilityApi(me, method, body, options = {}) {
  if (method !== "POST") fail(405, "Method not allowed.");
  if (!me?.uid || (me.kind !== "admin" && !(me.kind === "staff" && STAFF_ROLES.has(me.role)))) fail(403, "Eligibility checks are limited to clinic staff.");
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => !["patient", "kind", "serviceDate", "check"].includes(k))) fail(400, "Send patient, coverage kind and date of service only.");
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
  const conn = await liveConnection(pat.clinic), payer = cov.payer || (kind === "primary" ? p.ins : "");
  const payerId = conn ? await payerIdFor(pat.clinic, conn.vendor, payer, cov.payerId) : cov.payerId;
  const readiness = eligibilityReadiness({
    trace: "check", serviceDate,
    patient: { ...name, dob: p.dob },
    coverage: { payer, payerId, member: cov.member, relationship: cov.relationship || "Self", subscriber: cov.subscriber, subscriberDob: cov.subscriberDob },
    provider: { name: clinic.item.name, npi: ids?.npi || "" }
  });
  if (!conn) {
    return {
      connected: false, ready: readiness.ready, missing: readiness.missing,
      message: readiness.ready
        ? "Coverage details are complete. Electronic eligibility checks aren\u2019t turned on for this clinic yet. Until then, verify coverage on the payer or clearinghouse portal and record the result."
        : "Complete the missing details below. Electronic eligibility checks aren\u2019t turned on for this clinic yet."
    };
  }
  const ein = String(ids?.ein || "").replace(/\D/g, ""); if (conn.vendor === "claimmd" && !/^\d{9}$/.test(ein)) { readiness.ready = false; readiness.missing.push("Clinic tax ID (EIN)"); }
  if (!readiness.ready) return { connected: true, ready: false, missing: readiness.missing, message: "Complete the missing details below, then check again. Nothing was sent." };
  if (!await mayCheck(me)) fail(403, "Only staff who handle insurance or billing can run an eligibility check.");
  if (body.check !== undefined && (typeof body.check !== "string" || !/^[\w-]{1,80}$/.test(body.check))) fail(400, "Invalid check.");
  const sub = splitName(cov.subscriber), sex = /^m/i.test(p.sex || "") ? "M" : /^f/i.test(p.sex || "") ? "F" : "", state = /^[A-Z]{2}$/.test(p.addr?.state || "") ? p.addr.state : "";
  const result = await runCheck(me, conn, { clinic: pat.clinic, patient: p.id, kind, check: body.check || "", request: { payerId: String(payerId).trim(), npi: ids.npi, ein, clinic: String(clinic.item.name).slice(0, 60), date: serviceDate, member: String(cov.member).trim(), ...name, dob: p.dob, sex, state, rel: relationshipCode(cov.relationship), subFirst: sub.first, subLast: sub.last, subDob: cov.subscriberDob || "" } }, options);
  return { connected: true, ready: true, missing: [], payer, result, message: "" };
}
