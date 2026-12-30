// Vital signs that belong to a masked or deleted note leave the vitals record and trends. The stored entry is kept, so
// unmasking or restoring the note brings it back. The workspace applies the same rule (hiddenVitalIds in workspace.html).
const list = x => Array.isArray(x) ? x : [];
const attached = n => n?.vitalSnapshot?.id || "";
const linksOf = (notes, archive) => {
  const m = new Map(list(archive).filter(a => a?.note?.id).map(a => [a.note.id, { p: a.note.patient, v: attached(a.note), h: 1 }]));
  for (const n of list(notes)) if (n?.id) m.set(n.id, { p: n.patient, v: attached(n), h: n.masked ? 1 : 0 });
  return m;
};
// A reading is hidden when it was recorded in, or attached to, a hidden note and no other note still uses it.
export function visibleVitals(patient, notes, archive) {
  const log = list(patient?.vitalsLog).filter(v => !v?.error), links = [...linksOf(notes, archive)].filter(([, x]) => x.p === patient?.id);
  if (!links.some(([, x]) => x.h)) return log;
  const gone = new Set(links.filter(([, x]) => x.h).map(([id]) => id)), live = new Set(links.filter(([, x]) => !x.h).map(([id]) => id));
  const lost = new Set(links.filter(([, x]) => x.h && x.v).map(([, x]) => x.v)), used = new Set(links.filter(([, x]) => !x.h && x.v).map(([, x]) => x.v));
  return log.filter(v => used.has(v.id) || live.has(v.encounter) || !gone.has(v.encounter) && !lost.has(v.id));
}
// Staff who can't read a note still need to know which readings went with it: ids only, for patients with a hidden note.
export function noteVitalLinks(notes, archive) {
  const m = linksOf(notes, archive), affected = new Set([...m.values()].filter(x => x.h).map(x => x.p));
  return Object.fromEntries([...m].filter(([, x]) => affected.has(x.p) && (x.h || x.v)));
}
// "Entered in error" marks hold even when someone saves a chart they opened before the mark. Putting an item back sets the
// mark to null, so a missing mark only ever means an old copy.
export function keepErrorMarks(item, prior) {
  for (const [key, mark] of [["vitalsLog", "error"], ["medications", "removedWithNote"], ["vaccines", "removedWithNote"], ["screenings", "removedWithNote"]]) {
    const marked = new Map(list(prior?.[key]).filter(x => x?.id && x[mark]).map(x => [x.id, x]));
    if (marked.size && Array.isArray(item[key])) item[key] = item[key].map(x => marked.has(x?.id) && !Object.hasOwn(x, mark) ? marked.get(x.id) : x);
  }
}
