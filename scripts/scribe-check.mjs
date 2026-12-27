// Sends one made-up, computer-voiced visit to Google's AI and prints the draft. No patient data, and nothing
// is saved. Run from the repository in Cloud Shell: node scripts/scribe-check.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
Object.assign(process.env, { EDGE_STORE: "memory", EDGE_AUTH: "mock" });
const { askGoogle } = await import("../lib/scribe.mjs");
const cfg = { project: process.env.GOOGLE_CLOUD_PROJECT, location: process.env.EDGE_SCRIBE_LOCATION || "us", model: process.env.EDGE_SCRIBE_MODEL || "gemini-3.8-flash" };
const token = async () => execFileSync("gcloud", ["auth", "print-access-token"]).toString().trim(), began = Date.now();
const fetchImpl = async (u, o) => { const r = await fetch(u, o); if (!r.ok) console.log("Google said", r.status, (await r.clone().text()).slice(0, 500)); return r; };
let usage; const draft = await askGoogle(cfg, readFileSync(new URL("../tests/fixtures/scribe-sample.webm", import.meta.url)).toString("base64"), "audio/webm", { token, fetchImpl, onUsage: u => { usage = u; } });
console.log(JSON.stringify(draft, null, 1)); console.log("seconds", Math.round((Date.now() - began) / 1000), "tokens in", usage?.promptTokenCount, "out", (usage?.candidatesTokenCount || 0) + (usage?.thoughtsTokenCount || 0));
