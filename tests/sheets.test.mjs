import test from "node:test";
import assert from "node:assert/strict";
import { Calc, parse, shiftFormula, literal, isErr, toSerial } from "../static/js/sheets/formula.js";

function book(tabs) {
  const list = Object.entries(tabs).map(([name, cells], i) => ({ id: "t" + i, name, cells }));
  const get = (k) => list.find((t) => t.id === k || t.name.toLowerCase() === String(k).toLowerCase()) || null;
  return { calc: new Calc(get), list };
}

test("arithmetic and precedence", () => {
  const { calc } = book({ S: { A1: "=1+2*3", A2: "=(1+2)*3", A3: "=2^3^2", A4: "=-2^2", A5: "=50%", A6: '="a"&"b"&1' } });
  assert.equal(calc.value("t0", "A1"), 7);
  assert.equal(calc.value("t0", "A2"), 9);
  assert.equal(calc.value("t0", "A3"), 512);
  assert.equal(calc.value("t0", "A4"), 4);
  assert.equal(calc.value("t0", "A5"), 0.5);
  assert.equal(calc.value("t0", "A6"), "ab1");
});

test("refs, ranges, recalculation", () => {
  const { calc, list } = book({ S: { A1: "10", A2: "₹1,200", A3: "x", A4: "=SUM(A1:A3)", B1: "=A4*2" } });
  assert.equal(calc.value("t0", "A4"), 1210);
  assert.equal(calc.value("t0", "B1"), 2420);
  list[0].cells.A1 = "20"; calc.changed("t0", "A1");
  assert.equal(calc.value("t0", "B1"), 2440);
});

test("cross-tab references", () => {
  const { calc } = book({ Budget: { B4: "500" }, "My tab": { A1: "=Budget!B4+'My tab'!A2", A2: "5" } });
  assert.equal(calc.value("t1", "A1"), 505);
});

test("errors and cycles", () => {
  const { calc } = book({ S: { A1: "=1/0", A2: "=A3", A3: "=A2", A4: "=IFERROR(A1,0)", A5: "=NOPE(1)", A6: "=Missing!A1" } });
  assert.equal(calc.value("t0", "A1").code, "#DIV/0!");
  assert.ok(isErr(calc.value("t0", "A2")));
  assert.equal(calc.value("t0", "A4"), 0);
  assert.equal(calc.value("t0", "A5").code, "#NAME?");
  assert.equal(calc.value("t0", "A6").code, "#REF!");
});

test("lookup and conditional functions", () => {
  const { calc } = book({ S: {
    A1: "Rent", B1: "25000", A2: "Food", B2: "6000", A3: "Food", B3: "1500",
    C1: '=VLOOKUP("food",A1:B3,2,FALSE)', C2: '=SUMIF(A1:A3,"Food",B1:B3)', C3: '=COUNTIF(B1:B3,">2000")',
    C4: '=XLOOKUP("Rent",A1:A3,B1:B3)', C5: '=INDEX(B1:B3,MATCH("Food",A1:A3,0))', C6: '=SUMIFS(B1:B3,A1:A3,"F*",B1:B3,"<5000")',
    C7: '=IF(B1>20000,"big","small")', C8: '=AND(B1>1,B2>1)', C9: '=TEXTJOIN(", ",TRUE,A1:A3)',
  } });
  assert.equal(calc.value("t0", "C1"), 6000);
  assert.equal(calc.value("t0", "C2"), 7500);
  assert.equal(calc.value("t0", "C3"), 2);
  assert.equal(calc.value("t0", "C4"), 25000);
  assert.equal(calc.value("t0", "C5"), 6000);
  assert.equal(calc.value("t0", "C6"), 1500);
  assert.equal(calc.value("t0", "C7"), "big");
  assert.equal(calc.value("t0", "C8"), true);
  assert.equal(calc.value("t0", "C9"), "Rent, Food, Food");
});

test("dates and finance", () => {
  const { calc } = book({ S: { A1: "=DATE(2026,12,3)", A2: "=YEAR(A1)", A3: "=EOMONTH(A1,0)-A1", A4: "=ROUND(PMT(0.01,12,10000),2)", A5: "=ROUND(EMI(1000000,9,240),0)", A6: '=TEXT(1234567.5,"₹#,##0.00")' } });
  assert.equal(calc.value("t0", "A1"), toSerial(2026, 12, 3));
  assert.equal(calc.value("t0", "A2"), 2026);
  assert.equal(calc.value("t0", "A3"), 28);
  assert.equal(calc.value("t0", "A4"), -888.49);
  assert.equal(calc.value("t0", "A5"), 8997);
  assert.equal(calc.value("t0", "A6"), "₹12,34,567.50");
});

test("literal parsing and formula shifting", () => {
  assert.equal(literal("12%"), 0.12);
  assert.equal(literal("-₹1,500.50"), -1500.5);
  assert.equal(literal("hello"), "hello");
  assert.equal(shiftFormula("=A1+$B$2+C$3+'x'!D4", 1, 1), "=B2+$B$2+D$3+'x'!E5");
  assert.equal(shiftFormula('="A1"&A1', 2, 0), '="A1"&A3');
  assert.throws(() => parse("1+"));
});

test("speed: 20k formulas recalc fast", () => {
  const cells = {};
  for (let r = 1; r <= 10000; r++) { cells["A" + r] = String(r); cells["B" + r] = `=A${r}*2`; }
  cells.C1 = "=SUM(B1:B10000)";
  const { calc, list } = book({ S: cells });
  let t = performance.now();
  assert.equal(calc.value("t0", "C1"), 100010000);
  const first = performance.now() - t;
  list[0].cells.A5 = "6"; calc.changed("t0", "A5");
  t = performance.now();
  assert.equal(calc.value("t0", "C1"), 100010002);
  const again = performance.now() - t;
  assert.ok(first < 400, "first calc " + first);
  assert.ok(again < 200, "recalc " + again);
});

test("templates calculate without errors", async () => {
  const { TEMPLATES } = await import("../static/js/sheets/templates.js");
  const { rowsToCellsForTest } = { rowsToCellsForTest: (rows) => { const out = {}; rows.forEach((row, r) => row.forEach((v, c) => { if (v == null || v === "") return; out[String.fromCharCode(65 + c) + (r + 1)] = typeof v === "object" ? v : String(v); })); return out; } };
  for (const t of TEMPLATES) for (const tab of t.tabs) {
    const { calc } = book({ [tab.name]: rowsToCellsForTest(tab.rows) });
    for (const a of Object.keys(rowsToCellsForTest(tab.rows))) assert.ok(!isErr(calc.value("t0", a)), `${t.key} ${a}`);
  }
});
