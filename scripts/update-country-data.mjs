// Builds lib/data/country.bin from the public-domain ip-location-db "user-country" list.
// Run: node scripts/update-country-data.mjs (needs access to GitHub release downloads; .github/workflows/country-list.yml runs it monthly).
import crypto from "node:crypto";
import fs from "node:fs";
import { countryOf, parse, useCountryData } from "../lib/country.mjs";
const REL = "https://github.com/sapics/ip-location-db/releases/download/";
async function csv(name) {
  const [a, b] = await Promise.all([fetch(REL + "latest/" + name), fetch(REL + "checksum/" + name + ".sha256")]);
  if (!a.ok || !b.ok) throw new Error(name + ": download failed " + a.status + "/" + b.status);
  const body = Buffer.from(await a.arrayBuffer()), want = (await b.text()).trim().split(/\s+/)[0].toLowerCase();
  if (crypto.createHash("sha256").update(body).digest("hex") !== want) throw new Error(name + ": checksum doesn't match");
  return body.toString("latin1").trim().split("\n").map(l => l.trim().split(","));
}
export function build(rows4, rows6, date) {
  const codes = [""], idx = new Map([["", 0]]), code = c => { if (!/^[A-Z]{2}$/.test(c)) c = ""; if (!idx.has(c)) { if (codes.length > 255) throw new Error("Too many countries"); idx.set(c, codes.length); codes.push(c); } return idx.get(c); };
  const pack = (rows, conv) => {
    const out = [], add = (s, c) => { const p = out.at(-1); if (p && p[0] === s) p[1] = c; else if (!p || p[1] !== c) out.push([s, c]); }; let next = 0n, last = -1n;
    for (const [s0, e0, c] of rows) { const s = conv(BigInt(s0)), e = conv(BigInt(e0)); if (s < last) throw new Error("List isn't sorted"); last = s; if (s > next) add(next, 0); add(s, code(c)); next = e + 1n; }
    add(next, 0); return out;
  };
  const a = pack(rows4, x => x), b = pack(rows6, x => x >> 64n);
  const s4 = a.filter(x => x[0] < 1n << 32n), s6 = b.filter(x => x[0] < 1n << 64n);
  const h = Buffer.from(JSON.stringify({ date, source: "ip-location-db user-country (PDDL 1.0)", codes, v4: s4.length, v6: s6.length }));
  const top = Buffer.alloc(8); top.write("ECB1", "latin1"); top.writeUInt32BE(h.length, 4);
  const p4 = Buffer.alloc(s4.length * 4), p6 = Buffer.alloc(s6.length * 8); s4.forEach((x, i) => p4.writeUInt32BE(Number(x[0]), i * 4)); s6.forEach((x, i) => p6.writeBigUInt64BE(x[0], i * 8));
  return Buffer.concat([top, h, p4, Buffer.from(s4.map(x => x[1])), p6, Buffer.from(s6.map(x => x[1]))]);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const [r4, r6] = [await csv("user-country-ipv4-num.csv"), await csv("user-country-ipv6-num.csv")];
  if (r4.length < 50000 || r6.length < 20000) throw new Error("The list looks incomplete: " + r4.length + " / " + r6.length);
  const out = build(r4, r6, new Date().toISOString().slice(0, 10)); useCountryData(parse(out));
  // Long-standing university, company and DNS addresses must land where they belong.
  for (const [ip, want] of [["8.8.8.8", "US"], ["17.0.0.1", "US"], ["18.9.22.69", "US"], ["133.11.0.1", "JP"], ["141.30.0.1", "DE"], ["163.1.0.1", "GB"], ["129.97.0.1", "CA"], ["2001:4860:4860::8888", "US"], ["2001:200::1", "JP"]]) if (countryOf(ip) !== want) throw new Error("Check failed: " + ip + " gave " + countryOf(ip) + ", expected " + want);
  fs.mkdirSync(new URL("../lib/data/", import.meta.url), { recursive: true }); fs.writeFileSync(new URL("../lib/data/country.bin", import.meta.url), out);
  console.log("country.bin", out.length, "bytes", r4.length, r6.length);
}
