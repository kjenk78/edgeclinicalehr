// One representative NDC for a prescribed product, from the public FDA NDC Directory.
// Only a drug code is sent to FDA: never a patient, order, prescriber or clinic identifier.
// A code is returned only when product, strength and dose form all agree; otherwise none is.
const PRODUCT = new Set(["SCD", "SBD"]);
const base = n => String(n || "").replace(/\s*\[[^\]]+\]\s*$/, "").toLowerCase();
const FORM_WORDS = ["tablet", "capsule", "solution", "suspension", "cream", "ointment", "gel", "patch", "injection", "spray", "lozenge", "powder", "extended", "delayed", "disintegrating", "chewable", "sublingual"];
const numbers = s => [...String(s || "").replace(/,(?=\d{3}\b)/g, "").matchAll(/\d+(?:\.\d+)?/g)].map(x => Number(x[0]));

// The typed strength must agree with the chosen product, so an edited strength never keeps its old code.
export function strengthFits(strength, product) {
  const have = new Set(numbers(product)), s = String(strength || "").toLowerCase(), p = String(product || "").toLowerCase();
  return numbers(strength).every(n => have.has(n)) && FORM_WORDS.every(w => !s.includes(w) || p.includes(w));
}
const MG = { mg: 1, mcg: .001, ug: .001, g: 1000 };
const amount = (n, u) => { u = u.toLowerCase(); return u in MG ? "mg" + Number((Number(n) * MG[u]).toPrecision(8)) : u.replace(/[[\]]/g, "").replace("unt", "iu") + Number(n); };
const rxAmounts = name => [...name.matchAll(/(\d+(?:\.\d+)?) (MG|MCG|G|MEQ|UNT)(?=\s|$)/g)].map(x => amount(x[1], x[2])).sort().join("|");
const fdaAmounts = list => { const out = (list || []).map(x => /^([\d.]+)\s*(\[?[a-z]+\]?)\/1$/i.exec(String(x.strength || "").trim())).map(m => m && amount(m[1], m[2])); return out.length && out.every(Boolean) ? out.sort().join("|") : null; };
export const isSolid = name => /\boral (?:tablet|capsule)\b/i.test(name) && !/ MG\/| MCG\/| UNT\//.test(name);
function sameForm(name, form) {
  const n = name.toLowerCase(), f = String(form || "").toLowerCase(), kind = /capsule/.test(n) ? "capsule" : "tablet";
  return f.startsWith(kind) && !/soluble|effervescent|suspension/.test(f) &&
    [["extended release", /extended release/], ["delayed release", /delayed release/], ["disintegrating", /disintegrating/], ["chewable", /chewable/]].every(([w, re]) => n.includes(w) === re.test(f));
}
const eleven = v => { const p = String(v || "").split("-"), k = p.map(x => x.length).join(); return ["4,4,2", "5,3,2", "5,4,1"].includes(k) && /^[\d-]+$/.test(v) ? p[0].padStart(5, "0") + p[1].padStart(4, "0") + p[2].padStart(2, "0") : ""; };

export function chooseListing(results, product, get, today = new Date().toISOString().slice(0, 10).replace(/-/g, "")) {
  const solid = isSolid(product.name), want = rxAmounts(product.name), live = x => !(x.marketing_end_date && x.marketing_end_date <= today) && !(x.marketing_start_date && x.marketing_start_date > today);
  const ok = (Array.isArray(results) ? results : []).filter(x => {
    if (!/^HUMAN (PRESCRIPTION|OTC) DRUG$/.test(x.product_type || "") || x.finished === false || !live(x) || x.listing_expiration_date && x.listing_expiration_date <= today) return false;
    const cuis = x.openfda?.rxcui || []; if (!cuis.includes(product.rxcui)) return false;
    // One FDA listing can carry the codes of several strengths. Reject it if another product could be meant.
    const others = cuis.filter(c => c !== product.rxcui).map(c => get(c) || { name: "" }).filter(r => base(r.name) !== base(product.name));
    if (!solid) return !others.length;
    return !!want && fdaAmounts(x.active_ingredients) === want && sameForm(product.name, x.dosage_form) && !others.some(r => r.name && PRODUCT.has(r.tty) && rxAmounts(r.name) === want);
  });
  const rank = x => [x.openfda?.is_original_packager?.[0] ? 0 : 1, /^(NDA|ANDA|BLA)/.test(x.marketing_category || "") ? 0 : 1, -(Number(x.listing_expiration_date) || 0), x.product_ndc];
  ok.sort((a, b) => { const p = rank(a), q = rank(b); for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1; return 0; });
  for (const x of ok) {
    const packs = (x.packaging || []).filter(p => !p.sample && live(p) && eleven(p.package_ndc)).sort((a, b) => a.package_ndc < b.package_ndc ? -1 : 1);
    const pack = packs.find(p => /\bBOTTLE\b/.test(p.description || "")) || packs[0];
    if (pack) return { ndc: eleven(pack.package_ndc), packageNdc: pack.package_ndc, labeler: String(x.labeler_name || "").slice(0, 120), schedule: /^C(II|III|IV|V)$/.test(x.dea_schedule || "") ? x.dea_schedule : "" };
  }
  return null;
}

const cache = new Map(), HOURS = 12 * 3600e3;
export function _clearNdcCache() { cache.clear(); }
export async function representativeNdc(engine, med, fetchImpl = fetch) {
  const product = engine.product(med);
  if (!product || !PRODUCT.has(product.tty)) return { status: "none", reason: "product" };
  if (!strengthFits(med.strength, product.name)) return { status: "none", reason: "strength" };
  const hit = cache.get(product.rxcui), known = v => ({ ...v, rxcui: product.rxcui, product: product.name, solid: isSolid(product.name) });
  if (hit && Date.now() - hit.at < HOURS) return known(hit.value);
  let answered = false;
  for (const extra of [" AND openfda.is_original_packager:true", ""]) {
    const u = new URL("https://api.fda.gov/drug/ndc.json");
    u.searchParams.set("search", 'openfda.rxcui:"' + product.rxcui + '"' + extra); u.searchParams.set("limit", "100");
    let r, j; try { r = await fetchImpl(u, { signal: AbortSignal.timeout(6000), headers: { Accept: "application/json" } }); if (r.status !== 404 && !r.ok) continue; j = r.status === 404 ? { results: [] } : await r.json(); } catch { continue; }
    answered = true;
    const found = chooseListing(j.results, product, engine.get);
    if (found) { const value = { status: "found", ...found }; cache.set(product.rxcui, { at: Date.now(), value }); return known(value); }
  }
  if (!answered) return { status: "unavailable" };
  const value = { status: "none", reason: "listing" }; cache.set(product.rxcui, { at: Date.now(), value }); return known(value);
}

const SIG_VERB = /^(take|inject|apply|use|place|dissolve|inhale|instill|chew|insert)\b/i;
export function sigText(r) { const f = String(r.frequency || "").trim(); return SIG_VERB.test(f) ? f : [SIG_VERB.test(r.dose || "") ? "" : r.method, r.dose, r.route, f].filter(Boolean).join(" ").trim(); }
// A draft order as an eNavvi prefill item. Quantity is sent only for tablets and capsules, where the unit is certain.
export function prefillItem(r, code) {
  const q = /^\s*(\d+(?:\.\d+)?)(?![\d/])/.exec(String(r.quantity || "")), dx = /\(([A-TV-Z]\d[0-9A-Z](?:\.[0-9A-Z]{1,4})?)\)/.exec(String(r.indication || "")), rf = Number(r.refills);
  return { ndc: code.ndc, rx: { ...(code.solid && q && Number(q[1]) > 0 ? { quantity: Number(q[1]) } : {}), ...(Number.isInteger(rf) && rf >= 0 ? { refills: rf } : {}), directions: sigText(r), ...(dx ? { diagnosisCode: dx[1] } : {}), daw: false } };
}
// Fixed listing for local test mode, so tests never call FDA.
export async function mockNdcFetch(u) {
  const cui = /rxcui:"(\d+)"/.exec(new URL(u).searchParams.get("search"))?.[1], strength = { 803353: "37.5 mg/1", 312941: "50 mg/1" }[cui];
  if (!strength) return new Response("{}", { status: 404 });
  return Response.json({ results: [{ product_ndc: "00000-" + cui.slice(-3), product_type: "HUMAN PRESCRIPTION DRUG", finished: true, dosage_form: "TABLET", labeler_name: "Fictional Labs", marketing_category: "ANDA", listing_expiration_date: "20991231", ...(cui === "803353" ? { dea_schedule: "CIV" } : {}), active_ingredients: [{ strength }], openfda: { rxcui: [cui], is_original_packager: [true] }, packaging: [{ package_ndc: "00000-" + cui.slice(-3) + "-01", description: "100 TABLET in 1 BOTTLE", sample: false }] }] });
}
