// Help must list the label sizes the EHR really prints. If a size changes in the code, this fails until Help is updated.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = f => readFileSync(new URL("../dist/" + f, import.meta.url), "utf8"), help = read("help.html"), page = read("workspace.html"), stock = read("edge-vial-labels.js");
const part = help.slice(help.indexOf('id="label-sizes"'), help.indexOf("<h3>Void a dispense</h3>"));
test("patient label sizes in Help match the print choices", () => {
  assert.deepEqual([...page.match(/select\("Label size","size",(\[\[.*?\]\]),/)[1].matchAll(/\["([^"]+)",/g)].map(m => m[1]), ["225x125", "3x2", "4x2", "sheet"]);
  assert.match(page, /DYMO_PATIENT_LABEL_CSS="@page\{size:2\.25in 1\.25in/); assert.match(page, /Avery 5163, 10 per sheet/);
  for (const t of ["2&frac14; &times; 1&frac14; in", "DYMO 30334", "3 &times; 2 in", "4 &times; 2 in", "Avery 5163, 10 labels per sheet"]) assert.ok(part.includes(t), t);
});
test("bulk count stock label size in Help matches the sheet", () => {
  assert.match(stock, /ACROSS=4,DOWN=10,SHEET=ACROSS\*DOWN,W=2,H=1,LEFT=\.25,TOP=\.5,MAX=400/);
  for (const t of ["2 &times; 1 in", "40 labels: 4 across, 10 down", "1 to 400 at a time"]) assert.ok(part.includes(t), t);
});
