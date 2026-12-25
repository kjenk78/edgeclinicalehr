import { test } from "node:test";
import assert from "node:assert/strict";
import { telehealthPrepLine } from "../lib/api.mjs";
test("telehealth prep line lists the clinic's chosen items and custom text", () => {
  assert.equal(telehealthPrepLine({ telehealthPrep: { on: true, items: ["bp", "hr", "weight"], custom: "" } }), "Before your video visit, please have ready: a recent blood pressure, your heart rate (pulse) and your current weight. You\u2019ll be asked to enter your weight, blood pressure and pulse when you open your visit link.");
  assert.equal(telehealthPrepLine({ telehealthPrep: { on: true, items: [], custom: " Log in   10 minutes early. " } }), "Log in 10 minutes early.");
  assert.equal(telehealthPrepLine({ telehealthPrep: { on: false, items: ["bp"] } }), "");
  // Clinics that never set this get weight, BP and pulse by default.
  assert.equal(telehealthPrepLine({}), "Before your video visit, please have ready: your current weight, a recent blood pressure and your heart rate (pulse). You\u2019ll be asked to enter your weight, blood pressure and pulse when you open your visit link.");
  assert.equal(telehealthPrepLine({ telehealthPrep: { on: true, items: ["bogus", "weight"] } }), "Before your video visit, please have ready: your current weight. You\u2019ll be asked to enter your weight, blood pressure and pulse when you open your visit link.");
});
