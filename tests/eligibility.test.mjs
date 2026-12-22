import { test } from "node:test";
import assert from "node:assert/strict";
import { eligibilityReadiness, build270, tokenize, parse271, summarize271 } from "../lib/eligibility.mjs";

// Fictional data only.
const base = () => ({
  trace: "EDGE-TEST-1",
  serviceDate: "2026-12-21",
  patient: { first: "Test", last: "Patient", dob: "1980-01-01" },
  coverage: { payer: "Fictional Health Plan", payerId: "99999", member: "FHP000111", relationship: "Self" },
  provider: { name: "Fictional Clinic", npi: "0123456789" }
});
const env = { senderId: "EDGETEST", receiverId: "CLEARINGTEST", interchangeControl: 1, groupControl: 1, now: new Date("2026-12-21T15:30:00Z") };

test("readiness lists missing fields in plain language", () => {
  const r = eligibilityReadiness({ ...base(), coverage: { payer: "", payerId: "", member: "" }, provider: { name: "", npi: "12" } });
  assert.equal(r.ready, false);
  for (const label of ["Payer name", "Payer ID", "Member ID", "Clinic or provider NPI", "Clinic or provider name"]) assert.ok(r.missing.includes(label), label);
  assert.equal(eligibilityReadiness(base()).ready, true);
});

test("dependent coverage needs subscriber name and date of birth", () => {
  const r = eligibilityReadiness({ ...base(), coverage: { ...base().coverage, relationship: "Child" } });
  assert.deepEqual(r.missing, ["Subscriber first and last name", "Subscriber date of birth"]);
});

test("subscriber 270 has a valid envelope, test indicator and segment count", () => {
  const x = build270(base(), env);
  const { segments } = tokenize(x);
  const ids = segments.map(s => s[0]);
  assert.deepEqual(ids, ["ISA", "GS", "ST", "BHT", "HL", "NM1", "HL", "NM1", "HL", "TRN", "NM1", "DMG", "DTP", "EQ", "SE", "GE", "IEA"]);
  const isa = x.split("~")[0];
  assert.equal(isa.length, 105, "ISA is fixed width (106 with terminator)");
  assert.equal(segments[0][15], "T");
  assert.equal(segments[0][13], "000000001");
  const st = ids.indexOf("ST"), se = ids.indexOf("SE");
  assert.equal(Number(segments[se][1]), se - st + 1);
  assert.deepEqual(segments[10], ["NM1", "IL", "1", "PATIENT", "TEST", "", "", "", "MI", "FHP000111"]);
  assert.deepEqual(segments[13], ["EQ", "30"]);
  assert.equal(segments[1][8], "005010X279A1");
});

test("dependent 270 places the patient in the dependent loop", () => {
  const r = base(); r.coverage = { ...r.coverage, relationship: "Child", subscriber: "Parent Patient", subscriberDob: "1970-02-02" };
  const { segments } = tokenize(build270(r, env));
  const ids = segments.map(s => s[0]);
  assert.ok(segments.some(s => s[0] === "HL" && s[3] === "23"));
  assert.ok(segments.some(s => s[0] === "NM1" && s[1] === "03" && s[3] === "PATIENT"));
  const il = segments.find(s => s[0] === "NM1" && s[1] === "IL");
  assert.equal(il[3], "PATIENT"); assert.equal(il[4], "PARENT");
  assert.ok(ids.indexOf("TRN") > ids.lastIndexOf("HL"));
});

test("separators in data cannot break the file; production is refused", () => {
  const r = base(); r.patient.last = "Pat*ient~X"; r.trace = "T1";
  const x = build270(r, env);
  assert.ok(tokenize(x).segments.find(s => s[0] === "NM1" && s[1] === "IL")[3] === "PAT IENT X");
  assert.throws(() => build270(base(), { ...env, usage: "P" }), /not enabled/);
  assert.throws(() => build270({ ...base(), coverage: { payer: "X" } }, env), /incomplete/);
  assert.throws(() => build270(base(), { ...env, interchangeControl: 0 }), /control/);
});

const sample271 = [
  "ISA*00*          *00*          *ZZ*CLEARINGTEST   *ZZ*EDGETEST       *261221*1531*^*00501*000000002*0*T*:",
  "GS*HB*CLEARINGTEST*EDGETEST*20261221*1531*2*X*005010X279A1", "ST*271*0001*005010X279A1", "BHT*0022*11*EDGE-TEST-1*20261221*1531",
  "HL*1**20*1", "NM1*PR*2*FICTIONAL HEALTH PLAN*****PI*99999", "HL*2*1*21*1", "NM1*1P*2*FICTIONAL CLINIC*****XX*0123456789",
  "HL*3*2*22*0", "TRN*2*EDGE-TEST-1*9000000000", "NM1*IL*1*PATIENT*TEST****MI*FHP000111", "DMG*D8*19800101", "DTP*346*D8*20260101",
  "EB*1*IND*30^98^MH*HM*FICTIONAL GOLD PPO", "EB*B*IND*98***27*25*****Y", "EB*B*IND*98***27*60*****N", "EB*A*IND*98*****0.2****Y",
  "EB*C*IND*30***23*1500*****Y", "EB*C*IND*30***29*400*****Y", "EB*G*IND*30***23*5000*****Y", "MSG*FICTIONAL TEST RESPONSE",
  "SE*21*0001", "GE*1*2", "IEA*1*000000002"
].join("~") + "~";

test("271 parsing finds active coverage, plan dates and benefits", () => {
  const p = parse271(sample271);
  assert.equal(p.transaction, "271"); assert.equal(p.test, true); assert.equal(p.active, true);
  assert.equal(p.plan, "FICTIONAL GOLD PPO"); assert.equal(p.dates.planBegin, "2026-01-01");
  assert.equal(p.subscriber.memberId, "FHP000111"); assert.equal(p.payer.id, "99999");
  assert.deepEqual(p.benefits[0].serviceTypes, ["30", "98", "MH"]);
  const s = summarize271(p);
  assert.equal(s.status, "Active"); assert.equal(s.copay, 25, "in-network office copay, not out-of-network");
  assert.equal(s.coinsurancePercent, 20); assert.equal(s.deductible, 1500); assert.equal(s.deductibleRemaining, 400); assert.equal(s.outOfPocket, 5000);
});

test("271 rejection reasons are readable", () => {
  const rej = sample271.replace("EB*1*IND*30^98^MH*HM*FICTIONAL GOLD PPO~", "AAA*Y**72*C~").replace(/EB\*[^~]*~/g, "");
  const s = summarize271(parse271(rej));
  assert.equal(s.status, "Rejected");
  assert.deepEqual(s.rejections, ["Invalid or missing subscriber/insured ID (Correct and resubmit)"]);
});

test("inactive coverage and non-271 files", () => {
  const p = parse271(sample271.replace("EB*1*IND", "EB*6*IND").replace(/EB\*[ABCG]\*[^~]*~/g, ""));
  assert.equal(p.active, false); assert.equal(summarize271(p).status, "Inactive");
  assert.throws(() => parse271(sample271.replace("ST*271", "ST*999")), /not a 271/);
  assert.throws(() => parse271("hello"), /Not an X12/);
});
