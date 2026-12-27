// Guided billing-connection setup for one clinic. Pure helpers: no storage, network or credentials.
// Field list follows the provider details asked for on Availity registration and payer enrollment
// forms (organization, tax ID, NPI, billing address, contact, authorized person, customer ID).
const str = v => typeof v === "string" ? v.trim() : "";
const digits = v => str(v).replace(/\D/g, "");
export const STATES = new Set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA VI WA WV WI WY GU AS MP".split(" "));

// NPI check digit: Luhn over the number prefixed with 80840 (CMS standard).
export function validNpi(value) {
  const n = str(value); if (!/^\d{10}$/.test(n)) return false;
  let sum = 24;
  for (let i = 0; i < 10; i++) { let d = Number(n[9 - i]); if (i % 2) { d *= 2; if (d > 9) d -= 9; } sum += d; }
  return sum % 10 === 0;
}
const validTaxonomy = v => /^[0-9A-Z]{9}X$/.test(str(v).toUpperCase());
const validEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(str(v));
const validPhone = v => { const d = digits(v); return d.length === 10 || d.length === 11 && d[0] === "1"; };
const poBox = v => /\bP\.?\s*O\.?\s*Box\b/i.test(str(v));

// "123 Main St, Suite 4, Nashville, TN 37201" -> parts. Anything unclear is left for staff to enter.
export function parseAddress(text) {
  const m = /^(.+),\s*([^,]+),\s*([A-Za-z]{2})\.?\s+(\d{5})(?:-?(\d{4}))?$/.exec(str(text).replace(/\s+/g, " "));
  if (!m || !STATES.has(m[3].toUpperCase())) return null;
  const street = m[1].split(",").map(x => x.trim()).filter(Boolean);
  return { line1: street[0], line2: street.slice(1).join(", "), city: m[2].trim(), state: m[3].toUpperCase(), zip: m[4] + (m[5] ? "-" + m[5] : "") };
}

const FIELDS = { legalName: 120, dba: 120, npi: 10, taxonomy: 10, taxId: 11, phone: 30, line1: 160, line2: 80, city: 80, state: 2, zip: 10, contactName: 80, contactPhone: 30, contactEmail: 120, signerName: 80, signerTitle: 80, signerEmail: 120, customerId: 30, submitterId: 30, receiverId: 30 };

// Saved billing details win. Blanks are offered from clinic settings and, for the organization
// administrator only, from the private clinic identifiers. Offered values are not saved until Save.
export function setupValues({ clinic, billing, identifiers, admin }) {
  const b = billing || {}, a = b.addr || {}, info = str(b.ediContactInfo), sources = {};
  const values = {
    entity: b.entity === "Individual" ? "Individual" : "Organization", taxIdType: b.taxIdType === "SSN" ? "SSN" : "EIN",
    legalName: str(b.legalName), dba: str(b.dba), npi: str(b.npi), taxonomy: str(b.taxonomy), taxId: str(b.taxId), phone: str(b.phone),
    line1: str(a.line1), line2: str(a.line2), city: str(a.city), state: str(a.state), zip: str(a.zip),
    contactName: str(b.ediContact), contactPhone: str(b.ediContactPhone) || (validPhone(info) && !info.includes("@") ? info : ""), contactEmail: str(b.ediContactEmail) || (validEmail(info) ? info : ""),
    signerName: str(b.signerName), signerTitle: str(b.signerTitle), signerEmail: str(b.signerEmail),
    customerId: str(b.clearinghouseCustomerId), submitterId: str(b.submitterId), receiverId: str(b.receiverId)
  };
  const offer = (k, v, from) => { if (!values[k] && str(v)) { values[k] = str(v); sources[k] = from; } };
  offer("legalName", clinic?.name, "Clinic settings"); offer("phone", clinic?.phone, "Clinic settings");
  if (!values.line1 && !values.city && !values.zip) { const p = parseAddress(clinic?.address); if (p) for (const k of ["line1", "line2", "city", "state", "zip"]) offer(k, p[k], "Clinic settings"); }
  if (admin) { offer("npi", identifiers?.npi, "Clinic identifiers"); if (values.taxIdType === "EIN") offer("taxId", identifiers?.ein, "Clinic identifiers"); }
  offer("contactPhone", values.phone, "Billing phone");
  return { values, sources };
}

// Blank is allowed so staff can save and come back. Anything entered must be well formed.
export function cleanSetup(input) {
  const errors = {}, v = {};
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(k => !Object.hasOwn(FIELDS, k) && !["entity", "taxIdType"].includes(k))) return { errors: { form: "Invalid setup fields." } };
  for (const [k, max] of Object.entries(FIELDS)) {
    const raw = input[k] ?? "";
    if (typeof raw !== "string" || raw.length > max || /[\u0000-\u001f\u007f<>]/.test(raw)) errors[k] = "Check this entry.";
    v[k] = str(raw);
  }
  v.entity = input.entity === "Individual" ? "Individual" : "Organization"; v.taxIdType = input.taxIdType === "SSN" ? "SSN" : "EIN";
  if (v.npi && !validNpi(v.npi)) errors.npi = "This isn't a valid NPI. Check the 10 digits.";
  const tax = digits(v.taxId);
  if (v.taxId && tax.length !== 9) errors.taxId = "Enter all 9 digits.";
  else if (tax) v.taxId = v.taxIdType === "SSN" ? tax.slice(0, 3) + "-" + tax.slice(3, 5) + "-" + tax.slice(5) : tax.slice(0, 2) + "-" + tax.slice(2);
  v.taxonomy = v.taxonomy.toUpperCase();
  if (v.taxonomy && !validTaxonomy(v.taxonomy)) errors.taxonomy = "Taxonomy codes have 10 characters and end in X.";
  for (const k of ["phone", "contactPhone"]) if (v[k] && !validPhone(v[k])) errors[k] = "Enter a 10-digit phone number.";
  for (const k of ["contactEmail", "signerEmail"]) if (v[k] && !validEmail(v[k])) errors[k] = "Enter a valid email address.";
  v.state = v.state.toUpperCase(); if (v.state && !STATES.has(v.state)) errors.state = "Choose a state.";
  const zip = digits(v.zip);
  if (v.zip && !/^\d{5}(-?\d{4})?$/.test(v.zip)) errors.zip = "Enter a ZIP or ZIP+4.";
  else if (zip.length === 9) v.zip = zip.slice(0, 5) + "-" + zip.slice(5);
  if (poBox(v.line1)) errors.line1 = "Claims need a street address, not a PO box.";
  for (const k of ["customerId", "submitterId", "receiverId"]) if (v[k] && !/^[A-Za-z0-9._ -]+$/.test(v[k])) errors[k] = "Use letters and numbers only.";
  return { values: v, errors };
}

export function setupReadiness({ values: v, vendor, providers, payers, claimmdRoutes=[] }) {
  const missing = (...rows) => rows.filter(([ok]) => !ok).map(([, label]) => label);
  const steps = [];
  const step = (id, label, list, done = "Complete") => steps.push({ id, label, complete: !list.length, missing: list, done });
  step("practice", "Practice details", missing(
    [v.legalName, "legal business name"], [validNpi(v.npi), "billing NPI"], [digits(v.taxId).length === 9, "tax ID"], [validTaxonomy(v.taxonomy), "taxonomy code"], [validPhone(v.phone), "billing phone"],
    [v.line1 && !poBox(v.line1) && v.city && STATES.has(v.state), "billing street address"], [digits(v.zip).length === 9, "ZIP+4"]));
  step("contacts", "Contacts", missing([v.contactName, "billing contact name"], [validPhone(v.contactPhone), "contact phone"], [validEmail(v.contactEmail), "contact email"], [v.signerName, "authorized person"], [v.signerTitle, "authorized person's title"]));
  const ready = providers.filter(p => p.npiValid && (v.entity === "Individual" || validTaxonomy(p.taxonomy)));
  step("providers", "Providers", !providers.length ? ["add a provider in Provider credentialing"] : providers.filter(p => !ready.includes(p)).map(p => p.name + (p.npiValid ? " (taxonomy code)" : " (NPI)")));
  const electronic = payers.filter(p => p.submit !== "Paper");
  step("payers", "Insurance payers", !electronic.length ? ["add at least one payer that takes electronic claims"] : electronic.filter(p => vendor==="claimmd"?!claimmdRoutes.some(r=>r.payer===p.id&&r.transaction==="837P"&&r.externalPayerId):!p.payerId).map(p => p.name + " (payer ID)"));
  const detailsReady = steps.every(s => s.complete);
  step("clearinghouse", "Clearinghouse account", missing([vendor, "choose a clearinghouse"], [vendor==="claimmd"||v.customerId, "customer ID"], [v.submitterId, "submitter ID"], [v.receiverId, "receiver ID"]));
  const open = electronic.filter(p => vendor==="claimmd"?!claimmdRoutes.some(r=>r.payer===p.id&&r.transaction==="837P"&&["Approved","Not required"].includes(r.enrollment)):!["Approved", "Not required"].includes(p.claims));
  step("enrollment", "Payer enrollment", !electronic.length ? ["add a payer first"] : open.map(p => p.name + (vendor==="claimmd"?" (Claim.MD route approval not recorded)":" (" + (p.claims || "Not started").toLowerCase() + ")")));
  return { steps, detailsReady, clinicReady: steps.every(s => s.complete), liveConnectionAvailable: false };
}

// Connections mirrored from the clinic's payer list. Manual routes are never changed.
export function payerRoutes(payer) {
  const ok = x => /^[A-Za-z0-9._-]{1,40}$/.test(str(x)), stage = x => ["Not started", "Pending", "Approved", "Not required"].includes(x) ? x : "Not started";
  if (payer.active === false || payer.submit === "Paper") return [];
  const out = [], pro = str(payer.payerIdP), inst = str(payer.payerIdI) || pro;
  if (ok(pro)) out.push({ transaction: "837P", externalPayerId: pro, enrollment: stage(payer.edi) }, { transaction: "270/271", externalPayerId: pro, enrollment: "Not started" }, { transaction: "276/277", externalPayerId: pro, enrollment: "Not started" }, { transaction: "835", externalPayerId: pro, enrollment: stage(payer.era) });
  if (ok(inst) && /UB-04/.test(str(payer.forms))) out.push({ transaction: "837I", externalPayerId: inst, enrollment: stage(payer.edi) });
  return out;
}
