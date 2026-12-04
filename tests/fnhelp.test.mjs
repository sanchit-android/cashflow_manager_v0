import { test } from "node:test";
import assert from "node:assert/strict";
import { callAt, hintParts } from "../static/js/sheets/fnhelp.js";

const on = (name, arg) => hintParts(name, arg).find((p) => p.on)?.t;

test("callAt finds the innermost call and argument", () => {
  assert.deepEqual(callAt("=sum(", 5), { name: "SUM", arg: 0 });
  assert.deepEqual(callAt("=SUM(A1,B2", 10), { name: "SUM", arg: 1 });
  assert.deepEqual(callAt("=ROUND(SUM(A1:A3), ", 19), { name: "ROUND", arg: 1 });
  assert.deepEqual(callAt("=ROUND(SUM(A1:A3", 16), { name: "SUM", arg: 0 });
  assert.equal(callAt("=SUM(A1)", 8), null);
  assert.equal(callAt('=IF(A1="a,b', 10), null);          // inside a string
  assert.deepEqual(callAt('=IF(A1="a,b",', 13), { name: "IF", arg: 1 });
  assert.equal(callAt("=NOPE(", 6), null);
  assert.equal(callAt("plain text(", 11), null);
});

test("hintParts bolds the right argument, wrapping repeating groups", () => {
  assert.equal(on("SUM", 0), "number1");
  assert.equal(on("SUM", 5), "[number2]");
  assert.equal(on("VLOOKUP", 2), "col_index_num");
  assert.equal(on("SUMIFS", 3), "[criteria_range2");
  assert.equal(on("SUMIFS", 4), "criteria2]");
  assert.equal(on("SUMIFS", 5), "[criteria_range2");
  assert.equal(on("ROUND", 7), undefined);
});

import { nameAt } from "../static/js/sheets/fnhelp.js";
test("nameAt suggests functions only where one may start", () => {
  assert.deepEqual(nameAt("=su", 3).names.slice(0, 2), ["SUBSTITUTE", "SUM"]);
  assert.equal(nameAt("=su", 3).start, 1);
  assert.equal(nameAt("=ROUND(vl", 9).names[0], "VLOOKUP");
  assert.equal(nameAt("=A1+co", 6).prefix, "CO");
  assert.equal(nameAt("su", 2), null);           // not a formula
  assert.equal(nameAt('="su', 4), null);         // inside a string
  assert.equal(nameAt("=A1su", 5), null);        // glued to a ref
  assert.equal(nameAt("=zz", 3), null);          // no match
  assert.equal(nameAt("=LOG10", 6).names[0], "LOG10");
});
