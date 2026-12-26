// Which country a network address belongs to, looked up in a list stored with the EHR (lib/data/country.bin).
// No address is ever sent to an outside service. The list is approximate: VPNs, phones and satellite
// internet can show the wrong country. Data: ip-location-db "user-country", public domain (PDDL 1.0).
import fs from "node:fs";
import net from "node:net";

const FILE = new URL("./data/country.bin", import.meta.url);
let db;
export function parse(buf) {
  const n = buf.readUInt32BE(4); if (buf.toString("latin1", 0, 4) !== "ECB1") throw new Error("Unknown country list format");
  const h = JSON.parse(buf.toString("utf8", 8, 8 + n)); let o = 8 + n;
  const take = len => buf.subarray(o, o += len);
  return { date: h.date, codes: h.codes, n4: h.v4, n6: h.v6, a4: take(h.v4 * 4), c4: take(h.v4), a6: take(h.v6 * 8), c6: take(h.v6) };
}
const load = () => { if (db === undefined) { try { db = parse(fs.readFileSync(FILE)); } catch (e) { db = null; console.error("country list unavailable:", e.message); } } return db; };
export const useCountryData = d => { db = d; };
export const countryListDate = () => load()?.date || "";

const v4 = ip => ip.split(".").reduce((n, x) => n * 256 + Number(x), 0);
export function v6top(ip) {
  let s = ip.toLowerCase().split("%")[0]; const m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (m) { const n = v4(m[2]); s = m[1] + Math.floor(n / 65536).toString(16) + ":" + (n % 65536).toString(16); }
  const [h, t] = s.split("::"), l = h ? h.split(":") : [], r = t ? t.split(":") : [];
  const g = s.includes("::") ? [...l, ...Array(8 - l.length - r.length).fill("0"), ...r] : l;
  return g.slice(0, 4).reduce((n, x) => n << 16n | BigInt(parseInt(x, 16)), 0n);
}
// Two-letter country code, or "" when unknown or not a public address.
export function countryOf(ip) {
  const d = load(), v = net.isIP(ip || ""); if (!d || !v) return "";
  const six = v === 6, want = six ? v6top(ip) : v4(ip), at = six ? i => d.a6.readBigUInt64BE(i * 8) : i => d.a4.readUInt32BE(i * 4);
  let lo = 0, hi = (six ? d.n6 : d.n4) - 1, hit = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (at(mid) <= want) { hit = mid; lo = mid + 1; } else hi = mid - 1; }
  return hit < 0 ? "" : d.codes[(six ? d.c6 : d.c4)[hit]] || "";
}
// The states plus US territories.
const DOMESTIC = new Set(["US", "PR", "GU", "VI", "AS", "MP", "UM"]);
export const isForeign = code => !!code && !DOMESTIC.has(code);
export const countryName = code => { if (!code) return "an unknown country"; try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code; } catch { return code; } };
