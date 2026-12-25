import { test } from "node:test";
import assert from "node:assert/strict";
import { telehealthPrepLine } from "../lib/api.mjs";
test("telehealth prep line lists the clinic's chosen items and custom text", () => {
  assert.equal(telehealthPrepLine({ telehealthPrep: { on: true, items: ["bp", "hr", "weight"], custom: "" } }), "Before your video visit, please have ready: a recent blood pressure, your heart rate (pulse) and your current weight.");
  assert.equal(telehealthPrepLine({ telehealthPrep: { on: true, items: [], custom: " Log in   10 minutes early. " } }), "Log in 10 minutes early.");
  assert.equal(telehealthPrepLine({ telehealthPrep: { on: false, items: ["bp"] } }), "");
  assert.equal(telehealthPrepLine({}), "");
  assert.equal(telehealthPrepLine({ telehealthPrep: { on: true, items: ["bogus", "weight"] } }), "Before your video visit, please have ready: your current weight.");
});
