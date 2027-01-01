// Compares a medication with the allergies, diagnoses and history already on the chart.
// Everything here runs on our server. lookups() sends NLM an ingredient code only, never anything about a patient.
import { HISTORY_RULE_VERSION, CONDITIONS, MESH, MESH_HIDDEN, MEDRT_SKIP, GROUPS, HISTORY_RULES, ALLERGY_FAMILIES, ALLERGY_NAMES, ALLERGY_CROSS } from "./medication-history-rules.mjs";

const uniq = a => [...new Set(a)];
const text = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "";
const REVIEW = "Confirm against the chart and the full label before prescribing.";
export const dailyMedSearch = name => "https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=human&query=" + encodeURIComponent(name);

// The only chart facts the checks accept. No name, date of birth or identifier.
export function readPatient(p) {
  if (!p || typeof p !== "object") return null;
  const age = Number(p.age);
  return {
    allergies: text(p.allergies, 4000), sex: text(p.sex, 40), age: Number.isFinite(age) && p.age !== null && p.age !== "" ? age : null,
    dx: (Array.isArray(p.dx) ? p.dx : []).slice(0, 200).filter(Array.isArray).map(d => [text(d[0], 20), text(d[1], 200), ["resolved", "inactive"].includes(d[2]) ? d[2] : ""]),
    history: (Array.isArray(p.history) ? p.history : []).slice(0, 200).map(h => text(h, 300)).filter(Boolean),
  };
}

// Conditions that no longer matter once they are over. Every other resolved or inactive diagnosis still counts.
const PASSING = new Set(["pregnancy", "lactation", "dehydration", "hyponatremia", "hyperkalemia"]);
// What the chart says, grouped by condition.
export function chartConditions(patient) {
  const found = new Map();
  const add = (key, item) => { if (!found.has(key)) found.set(key, []); const l = found.get(key); if (!l.some(x => x.text === item.text)) l.push(item); };
  for (const [code, label, past] of patient.dx) {
    const k = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
    for (const [key, c] of Object.entries(CONDITIONS)) if (past && PASSING.has(key)) continue; else if (k ? c.icd.some(x => k.startsWith(x)) : label && c.re?.test(label)) add(key, { text: [code, label].filter(Boolean).join(" ") + " (" + (past ? past + " " : "") + "diagnosis)" });
  }
  for (const h of patient.history) {
    if (/^other: /i.test(h) && /\b(no|none|denies|denied|negative|never|family|mother|father|brother|sister|parent|grand\w+|aunt|uncle)\b/i.test(h)) continue;
    for (const [key, c] of Object.entries(CONDITIONS)) {
      if (c.re?.test(h)) add(key, { text: "“" + h + "” (patient's history form)" });
      else if (c.vague?.test(h)) add(key, { text: "“" + h + "” (patient's history form; doesn't say which kind)", vague: true });
    }
  }
  return found;
}

const NONE = /^(nkda|nka|nkma|none|no|n\/a|na|nil|none known|none reported|negative|denies( any)?( drug| medication)?( allergies)?|no (known )?(drug |medication |medicine |food |environmental )*(allergies|allergy)( known| reported)?)$/i;
const REACTION = /^(mild|severe|moderate|unknown|unsure|childhood|as a child|reaction|reactions?|rash|rashes|hives|itch(ing|y)?|swelling|anaphyla\w*|nausea|vomiting|n\/?v|upset stomach|gi upset|diarrhea|shortness of breath|sob|trouble breathing|wheezing|throat swelling|facial swelling|face swelling|angioedema|dizziness|dizzy|headache|fever|palpitations|patient reported|documented)$/i;
const NEGATED = /\b(no|not|denies|denied|tolerates?|tolerated|resolved|ruled out|outgrew|ok with)\b/i;

// Free-text allergies -> drug codes and families. Anything unreadable comes back for a person to read.
export function readAllergies(raw, svc) {
  const out = { documented: false, none: false, entries: [], unread: [] };
  const all = String(raw || "").replace(/\s+/g, " ").trim();
  if (!all || /^(not documented|unknown|unsure|pending)\.?$/i.test(all)) return out;
  out.documented = true;
  const parts = all.replace(/\([^)]*\)/g, " ").split(/[,;|•\n/+&]|\.(?:\s|$)|\band\b/i).map(x => x.trim()).filter(Boolean);
  const lone = /^n\/?a$/i.test(all) ? ["na"] : parts;
  for (const part of lone) {
    const clean = part.replace(/^(drug |medication )?allerg(y|ies|ic)( to)?:?\s*/i, "").trim();
    if (!clean) continue;
    if (NONE.test(clean)) { out.none = true; continue; }
    if (REACTION.test(clean)) continue;
    if (NEGATED.test(clean)) { out.unread.push(part); continue; }
    const ids = [], families = [], words = clean.toLowerCase().replace(/[^a-z0-9-]+/g, " ").trim().split(" ");
    for (const [key, f] of Object.entries(ALLERGY_FAMILIES)) if (f.words.test(clean)) families.push(key);
    for (let i = 0; i < words.length; i++) for (let n = Math.min(4, words.length - i); n > 0; n--) {
      const gram = words.slice(i, i + n).join(" ");
      const known = Object.hasOwn(ALLERGY_NAMES, gram) ? ALLERGY_NAMES[gram] : null;
      if (!known && (gram.length < 4 || gram === "water")) continue;
      const r = svc.resolve({ name: known || gram });
      if (r) { ids.push(...r.ingredients); i += n - 1; break; }
    }
    if (ids.length || families.length) out.entries.push({ text: part, ids: uniq(ids), families });
    else out.unread.push(part);
  }
  if (out.entries.length || out.unread.length) out.none = false;
  return out;
}

const bound = new WeakMap();
function bind(svc) {
  if (bound.has(svc)) return bound.get(svc);
  const id = svc.ingredientId, group = Object.fromEntries(Object.entries(GROUPS).map(([k, v]) => [k, v.map(id)]));
  const out = {
    rules: HISTORY_RULES.map(([drug, conditions, severity, risk, opt = {}], i) => ({ id: "history-" + i, ids: group[drug] ? group[drug] : [id(drug)], conditions: conditions.split(" "), severity, risk, ...opt })),
    families: Object.fromEntries(Object.entries(ALLERGY_FAMILIES).map(([k, f]) => [k, { ...f, ids: f.drugs.map(id) }])),
    skip: Object.fromEntries(Object.entries(MEDRT_SKIP).map(([k, v]) => [id(k), v])),
  };
  out.cross = ALLERGY_CROSS.map(([from, to, severity, risk]) => ({ from, ids: to.startsWith("family:") ? out.families[to.slice(7)].ids : to.split(",").map(id), severity, risk }));
  bound.set(svc, out); return out;
}
const local = r => /\b(Topical|Ophthalmic|Otic|Medicated Patch)\b/i.test(r.name);
const hits = (ids, r) => ids.some(x => r.ingredients.includes(x) || r.precise.includes(x));
const order = { contraindicated: 0, major: 1, monitor: 2, review: 3 };
const subjects = (svc, meds, candidate) => (candidate ? [candidate] : meds.filter(m => !m.status || ["Active", "On hold", "Proposed"].includes(m.status))).map(m => ({ name: m.name, record: svc.resolve(m) }));
const plain = (svc, r) => r.ingredients.map(x => svc.get(x)?.name || "").filter(Boolean).join(" ");

export function chartChecks(svc, meds, candidate, patient) {
  const rules = bind(svc), alerts = [], allergy = readAllergies(patient.allergies, svc), have = chartConditions(patient), covered = [];
  for (const { name, record } of subjects(svc, meds, candidate)) {
    if (!record) continue;
    const source = dailyMedSearch(plain(svc, record) || name);
    // Allergies: same drug, then same family, then a known cross-reaction. One alert per allergy.
    for (const e of allergy.entries) {
      const same = e.ids.filter(x => record.ingredients.includes(x)), base = { kind: "allergy", medications: [name], evidence: ["Allergy on file: " + e.text], source };
      if (same.length) { alerts.push({ ...base, id: "allergy-same", severity: "contraindicated", risk: "The chart lists an allergy to this drug (" + same.map(x => svc.get(x)?.name).join(", ") + ").", review: "Confirm the past reaction before prescribing." }); continue; }
      const families = Object.entries(rules.families).filter(([k, f]) => e.families.includes(k) || f.ids.some(x => e.ids.includes(x)));
      const fam = families.find(([, f]) => hits(f.ids, record));
      if (fam) { const f = fam[1]; alerts.push({ ...base, id: "allergy-" + fam[0], severity: f.severity || "contraindicated", risk: "Same drug family as a listed allergy (" + f.label + ").", review: f.note || "Confirm the past reaction before prescribing." }); continue; }
      const x = rules.cross.find(r => families.some(([k]) => k === r.from) && hits(r.ids, record));
      if (x) alerts.push({ ...base, id: "allergy-cross-" + x.from, severity: x.severity, risk: x.risk, review: "Confirm the past reaction before prescribing." });
    }
    for (const r of rules.rules) {
      if (!hits(r.ids, record) || r.unless && have.has(r.unless)) continue;
      const keys = r.conditions.filter(k => have.has(k));
      if (keys.length) {
        const ev = keys.flatMap(k => have.get(k)), skin = r.systemic && local(record);
        covered.push(...keys.map(k => name + "|" + k));
        alerts.push({ kind: "history", id: r.id, severity: skin ? "review" : r.severity, medications: [name], conditions: keys.map(k => CONDITIONS[k].label), risk: r.risk + (skin ? " This warning is mainly about forms taken by mouth or injection." : ""), review: r.review || (ev.every(x => x.vague) ? "The history form isn't specific. Ask the patient which kind." : REVIEW), evidence: uniq(ev.map(x => "On the chart: " + x.text)), source });
      } else if (r.childbearing && /^f/i.test(patient.sex) && patient.age !== null && patient.age >= 12 && patient.age <= 55)
        alerts.push({ kind: "history", id: r.id + "-status", severity: "review", medications: [name], conditions: ["possible pregnancy"], risk: r.risk, review: "No pregnancy is noted on the chart. Confirm pregnancy status and birth control.", evidence: [], source });
    }
  }
  // A specific finding replaces a weaker one from the same drug and the same chart entries.
  const kept = alerts.filter((a, i) => a.kind !== "history" || !alerts.some((b, j) => j !== i && b.kind === "history" && b.medications[0] === a.medications[0] && a.evidence.length && b.evidence.length && a.evidence.every(x => b.evidence.includes(x)) && a.conditions.every(x => b.conditions.includes(x)) && order[b.severity] < order[a.severity]));
  return { alerts: kept.sort((a, b) => order[a.severity] - order[b.severity]), covered, allergy: { documented: allergy.documented, none: allergy.none, read: allergy.entries.map(x => x.text), unread: allergy.unread }, chart: { diagnoses: patient.dx.length, history: patient.history.length }, historyRules: HISTORY_RULE_VERSION };
}

// ---- NLM RxClass (RxNav): MED-RT "contraindicated with" diseases for an ingredient code ----
const cache = new Map(), FRESH = 24 * 3600e3, RETRY = 60e3;
export function _clearClassCache() { cache.clear(); }
let chain = Promise.resolve();
const spaced = () => { const turn = chain; chain = turn.then(() => new Promise(r => setTimeout(r, 75))); return turn; }; // stay well under NLM's 20 requests a second
async function classesFor(id, fetchImpl) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < (hit.value ? FRESH : RETRY)) return hit.value;
  let value = null;
  try {
    await spaced();
    const r = await fetchImpl("https://rxnav.nlm.nih.gov/REST/rxclass/class/byRxcui.json?rxcui=" + id + "&relaSource=MEDRT&relas=CI_with", { signal: AbortSignal.timeout(6000), headers: { Accept: "application/json" } });
    if (r.ok) {
      const j = await r.json(), rows = j?.rxclassDrugInfoList?.rxclassDrugInfo;
      value = []; for (const x of Array.isArray(rows) ? rows : []) {
        const k = x?.rxclassMinConceptItem;
        if (x?.minConcept?.rxcui === id && /^D\d+$/.test(k?.classId || "") && typeof k.className === "string" && !value.some(v => v[0] === k.classId)) value.push([k.classId, k.className.slice(0, 120)]);
      }
    }
  } catch { value = null; }
  cache.set(id, { at: Date.now() - (value === null && hit?.value ? FRESH - RETRY : 0), value: value ?? hit?.value ?? null });
  return value ?? hit?.value ?? null;
}
export async function federalChecks(svc, meds, candidate, patient, fetchImpl = fetch) {
  const rules = bind(svc), have = chartConditions(patient), { covered } = chartChecks(svc, meds, candidate, patient);
  const drugs = subjects(svc, meds, candidate).filter(x => x.record).slice(0, 30);
  const ids = uniq(drugs.flatMap(d => d.record.ingredients)).filter(x => /^\d{1,12}$/.test(x)).slice(0, 40);
  const got = new Map(await Promise.all(ids.map(async id => [id, await classesFor(id, fetchImpl)])));
  const alerts = [], others = [], failed = [];
  for (const { name, record } of drugs) {
    const sets = record.ingredients.map(id => [id, got.get(id)]);
    if (sets.some(([, v]) => !v)) { failed.push(name); continue; }
    const source = dailyMedSearch(plain(svc, record) || name), rest = [], matched = new Map();
    for (const [id, rows] of sets) for (const [mesh, label] of rows) {
      if (MESH_HIDDEN.has(mesh)) continue;
      const keys = (MESH[mesh] || "").split(" ").filter(Boolean);
      if (keys.length && keys.every(k => rules.skip[id]?.includes(k))) continue;
      const on = keys.filter(k => have.has(k) && !rules.skip[id]?.includes(k));
      if (!on.length) { rest.push(label); continue; }
      const fresh = on.filter(k => !covered.includes(name + "|" + k));
      if (fresh.length) matched.set(label, fresh.flatMap(k => have.get(k)));
    }
    for (const [label, ev] of matched) alerts.push({ kind: "federal", id: "medrt", severity: "major", medications: [name], conditions: [label], risk: "The NLM drug data lists “" + label + "” as a contraindication.", review: ev.every(x => x.vague) ? "The history form isn't specific. Ask the patient which kind, and check the current label." : "This data can be older or broader than the current label, so check the label.", evidence: uniq(ev.map(x => "On the chart: " + x.text)), source });
    others.push({ name, conditions: uniq(rest).sort(), listed: sets.some(([, v]) => v.length) });
  }
  return { alerts, others, failed };
}
export async function mockClassFetch(u) { // automated tests and previews only
  const id = new URL(u).searchParams.get("rxcui");
  const known = { 8152: [["D011247", "Pregnancy"], ["D006980", "Hyperthyroidism"], ["D002318", "Cardiovascular Diseases"]], 42347: [["D012640", "Seizures"], ["D002032", "Bulimia"]], 5553: [["D011261", "Pregnancy Trimester, First"]], 6130: [["D011618", "Psychotic Disorders"], ["D019586", "Intracranial Hypertension"]] }[id] || [];
  return Response.json({ rxclassDrugInfoList: { rxclassDrugInfo: known.map(([classId, className]) => ({ minConcept: { rxcui: id }, rxclassMinConceptItem: { classId, className } })) } });
}
