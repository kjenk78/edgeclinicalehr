// The color theme a clinic picks for its staff workspace. Only the clinic's own administrators can set it, and only
// through this endpoint: ordinary clinic saves keep whatever is stored (see preservePharmacyFields in api.mjs).
import crypto from "node:crypto";
import { HttpError, readRecord } from "./api.mjs";
import { store } from "./store.mjs";

// Names match the palettes in dist/edge-themes.js. "blue" is the standard look and is stored as no theme at all.
export const THEMES = { blue: "Classic Blue", teal: "Lagoon", evergreen: "Evergreen", indigo: "Indigo", plum: "Plum", graphite: "Graphite", sandstone: "Sandstone", ocean: "Ocean", olive: "Olive", rosewood: "Rosewood", midnight: "Midnight", contrast: "High Contrast" };

export async function clinicThemeApi(me, body) {
  const id = typeof body?.clinic === "string" ? body.clinic : "", theme = body?.theme;
  if (!(me?.kind === "admin" || me?.kind === "staff" && me.role === "Subadministrator" && id && id === me.clinic)) throw new HttpError(403, "Only a clinic administrator can change the color theme.");
  if (typeof theme !== "string" || !Object.hasOwn(THEMES, theme)) throw new HttpError(400, "Choose one of the listed color themes.");
  const stored = id && await readRecord("clinics", id);
  if (!stored) throw new HttpError(404, "Clinic not found.");
  const clinic = stored.item, prior = Object.hasOwn(THEMES, clinic.colorTheme) ? clinic.colorTheme : "blue";
  if (prior === theme) return { clinic };
  if (theme === "blue") delete clinic.colorTheme; else clinic.colorTheme = theme;
  const row = (coll, item) => ({ coll: "records", id: coll + "__" + item.id, fields: { coll, rid: item.id, clinic: id, patient: "", data: JSON.stringify(item), updatedAt: new Date().toISOString(), updatedBy: me.uid } });
  await store.commit([row("clinics", clinic), row("audit", { id: "theme-" + crypto.randomUUID(), clinic: id, time: new Date().toISOString(), role: me.role || "Administrator", msg: "Color theme changed from " + THEMES[prior] + " to " + THEMES[theme] })]);
  return { clinic };
}
