// Allowed login locations: each clinic can limit staff access to its own networks (IP addresses).
// Checked on every signed-in staff request, so an open session stops working when someone leaves the
// building or the list changes. The organization administrator is never blocked, so a clinic can always
// be recovered. Patients, public booking and links sent to patients are not affected.
// Settings live in clinicNetworks, which ordinary record saves can't write.
import crypto from "node:crypto";
import net from "node:net";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";

// staffNetworks holds the same settings for one staff record; while on, that person's own list is used
// instead of the clinic's, whether or not the clinic has limits.
const COLL = "clinicNetworks", STAFF = "staffNetworks", MAX = 40;
const fail = (s, m) => { throw new HttpError(s, m); };
const id = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(v);
const iso = () => new Date().toISOString();

const plain = v => { let s = String(v || "").trim(); if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(s)) s = s.split(":")[0]; s = s.replace(/^\[(.*)\](?::\d+)?$/, "$1"); const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(s); return m ? m[1] : s; };
// Google's front end adds the real address as the LAST X-Forwarded-For entry. Anything before it was
// sent by the caller and can be made up, so it is never used here.
export function clientAddress(req) {
  const h = req.headers["x-forwarded-for"], last = plain(String(Array.isArray(h) ? h.join(",") : h || "").split(",").pop());
  if (net.isIP(last)) return last;
  const direct = process.env.K_SERVICE ? "" : plain(req.socket?.remoteAddress); return net.isIP(direct) ? direct : "";
}
const groups = a => { const [h, t] = a.toLowerCase().split("::"), l = h ? h.split(":") : [], r = t ? t.split(":") : []; return a.includes("::") ? [...l, ...Array(8 - l.length - r.length).fill("0"), ...r] : l; };
// An office usually keeps its first 64 IPv6 bits while each computer's last 64 change.
export const suggested = ip => net.isIP(ip) === 6 ? groups(ip).slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(":") + "::/64" : ip;
const PRIVATE = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3]]) PRIVATE.addSubnet(a, n, "ipv4");
for (const [a, n] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]]) PRIVATE.addSubnet(a, n, "ipv6");
const family = ip => net.isIP(ip) === 6 ? "ipv6" : "ipv4";

export function cleanRule(r) {
  const raw = String(r?.address ?? "").trim(), label = String(r?.label ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/ +/g, " ").trim().slice(0, 60);
  const [a, bits, extra] = raw.split("/"), ip = plain(a), v = net.isIP(ip), full = v === 6 ? 128 : 32;
  if (!v || extra !== undefined || bits !== undefined && !/^\d{1,3}$/.test(bits) || ip.includes("%")) fail(400, "\u201c" + raw.slice(0, 60) + "\u201d isn't a valid network address. Use a form like 203.0.113.25.");
  const n = bits === undefined ? full : Number(bits);
  if (n > full || n < (v === 6 ? 32 : 16)) fail(400, "The range \u201c" + raw.slice(0, 60) + "\u201d is " + (n > full ? "not valid." : "too wide. Enter the clinic's own address."));
  if (PRIVATE.check(ip, family(ip))) fail(400, raw.slice(0, 60) + " is an address used only inside a building. Enter the clinic's public internet address.");
  return { address: n === full ? ip.toLowerCase() : ip.toLowerCase() + "/" + n, label };
}
export function matches(rules, ip) {
  if (!net.isIP(ip)) return false; const list = new net.BlockList();
  for (const r of rules) { const [a, n] = r.address.split("/"); if (n === undefined) list.addAddress(a, family(a)); else list.addSubnet(a, Number(n), family(a)); }
  return list.check(ip, family(ip));
}
const load = async (key, coll = COLL) => { const d = await store.get(coll, key); return { enabled: d?.enabled === "true", rules: d ? JSON.parse(d.rules || "[]") : [], updatedAt: d?.updatedAt || "" }; };
export async function networkAllows(clinic, ip, staff = "") {
  const [s, own] = await Promise.all([load(clinic), staff ? load(staff, STAFF) : null]);
  return own?.enabled ? matches(own.rules, ip) : !s.enabled || matches(s.rules, ip);
}

const audit = (clinic, role, msg, rid = "network-" + crypto.randomUUID()) => { const a = { id: rid, clinic, role, time: iso(), msg }; return { coll: "records", id: "audit__" + rid, fields: { coll: "audit", rid, clinic, patient: "", data: JSON.stringify(a), updatedAt: a.time, updatedBy: "network" } }; };
// Stops a staff request from a network the clinic hasn't approved.
export async function requireNetwork(me, ip, note = false) {
  if (me?.kind !== "staff" || await networkAllows(me.clinic, ip, me.recordId)) return;
  // At most one activity entry per person, address and hour.
  if (note) { const rid = "network-" + crypto.createHash("sha256").update([me.uid, me.clinic, ip, iso().slice(0, 13)].join("|")).digest("hex").slice(0, 32); await store.commit([{ ...audit(me.clinic, me.role || "Staff", "Sign-in blocked for " + (me.name || "a staff member") + " from an unapproved location (" + (ip || "unknown address") + ")", rid), createOnly: true }]).catch(() => {}); }
  fail(403, "You can open this clinic only from approved locations. Your network address is " + (ip || "unknown") + ". Ask your administrator or subadministrator to approve it.");
}

export async function clinicNetworkApi(me, method, params, body, ip) {
  const clinic = method === "GET" ? params?.get("clinic") : body?.clinic;
  if (me?.kind !== "admin" && !(me?.kind === "staff" && me.role === "Subadministrator")) fail(403, "Only administrators and subadministrators can manage login locations.");
  if (!id(clinic) || me.kind === "staff" && me.clinic !== clinic) fail(404, "Clinic not found.");
  const row = await store.get("records", "clinics__" + clinic); if (!row || row.coll !== "clinics") fail(404, "Clinic not found.");
  const staff = (method === "GET" ? params.get("staff") : body?.staff) || ""; let person = null;
  if (staff) {
    const r = id(staff) && await store.get("records", "staff__" + staff); if (!r || r.coll !== "staff" || r.clinic !== clinic) fail(404, "Staff member not found.");
    person = JSON.parse(r.data);
    if (me.kind === "staff" && person.role === "Subadministrator") fail(403, "Only the organization administrator can set login locations for a subadministrator.");
  }
  const key = staff || clinic, coll = staff ? STAFF : COLL;
  const people = async () => staff ? undefined : (await store.query(STAFF, [["clinic", clinic]])).filter(x => x.enabled === "true").map(x => ({ staff: x._id, count: JSON.parse(x.rules || "[]").length }));
  const old = await load(key, coll), limited = await people(), view = s => ({ clinic, staff, ...(limited ? { people: limited } : {}), ...s, current: ip, suggested: suggested(ip), currentAllowed: matches(s.rules, ip), exempt: me.kind === "admin" });
  if (method === "GET") return view(old);
  if (method !== "POST") fail(405, "Method not allowed.");
  if (typeof body.enabled !== "boolean" || !Array.isArray(body.rules) || body.rules.length > MAX) fail(400, "Enter up to " + MAX + " locations.");
  if ((body.expected || "") !== old.updatedAt) fail(409, "Someone else changed these locations. Close this window and open it again.");
  const rules = []; for (const r of body.rules) { const c = cleanRule(r); if (rules.some(x => x.address === c.address)) fail(400, c.address + " is listed twice."); rules.push(c); }
  if (body.enabled && !rules.length) fail(400, "Add at least one location before turning this on.");
  if (body.enabled && !staff && me.kind === "staff" && !matches(rules, ip)) fail(400, "This would lock you out. Add your current network (" + (suggested(ip) || "unknown") + ") first.");
  const next = { enabled: body.enabled, rules, updatedAt: iso() };
  const was = new Set(old.rules.map(r => r.address)), now = new Set(rules.map(r => r.address)), added = [...now].filter(a => !was.has(a)), removed = [...was].filter(a => !now.has(a));
  await store.commit([{ coll, id: key, fields: { clinic, enabled: String(next.enabled), rules: JSON.stringify(rules), updatedAt: next.updatedAt, updatedBy: me.uid } },
    audit(clinic, me.kind === "admin" ? "Administrator" : me.role, "Login location limits " + (person ? "for " + (person.name || "a staff member") + " " : "") + (next.enabled ? "on" : "off") + (old.enabled !== next.enabled ? " (changed)" : "") + (added.length ? "; added " + added.join(", ") : "") + (removed.length ? "; removed " + removed.join(", ") : ""))]);
  return view(next);
}
