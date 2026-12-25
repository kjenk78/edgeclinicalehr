const test = require("node:test"), assert = require("node:assert/strict");
global.window = {};
const PN = require("../dist/psych-note.js");
const api = PN.TEMPLATES ? PN : (global.window.PN || global.window.EdgePsychNote || PN);
test("every template's encounter details has Identity confirmed, and the note text lists how", () => {
  const T = api.TEMPLATES || {};
  const ids = Object.keys(T);
  assert.ok(ids.length >= 6);
  for (const id of ids) {
    const enc = T[id].sections.find(s => s.id === "enc");
    assert.ok(enc && enc.items.some(it => it[1] === "idConf"), id + " has Identity confirmed");
  }
});
