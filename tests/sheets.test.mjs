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

import { sortChanges, usedSize } from "../static/js/sheets/sort.js";

function applyChanges(cells, ch) { const out = { ...cells }; for (const x of ch) { if (x.after == null) delete out[x.a]; else out[x.a] = x.after; } return out; }

test("sort: numbers before text, blanks last, rows move together, formulas shift", () => {
  const cells = { A1: "Name", B1: "Amt", A2: "b", B2: "30", A3: "A", B3: "10", A4: "c", A5: "a2", B5: "20", C2: "=B2*2", C3: { v: "=B3*2", b: 1 } };
  const { calc } = book({ S: cells });
  const range = { ca: 1, cb: 3, ra: 2, rb: 5 };
  const asc = applyChanges(cells, sortChanges(cells, range, 2, "asc", (a) => calc.value("t0", a)));
  assert.deepEqual([asc.A2, asc.A3, asc.A4, asc.A5], ["A", "a2", "b", "c"]); // 10, 20, 30, blank
  assert.equal(asc.A1, "Name");
  assert.deepEqual(asc.C2, { v: "=B2*2", b: 1 }); // moved from row 3, reference follows the row
  assert.equal(asc.C4, "=B4*2");
  const desc = applyChanges(cells, sortChanges(cells, range, 2, "desc", (a) => calc.value("t0", a)));
  assert.deepEqual([desc.A2, desc.A3, desc.A4, desc.A5], ["b", "a2", "A", "c"]); // blank still last
  const byText = applyChanges(cells, sortChanges(cells, range, 1, "asc", (a) => calc.value("t0", a)));
  assert.deepEqual([byText.A2, byText.A3, byText.A4, byText.A5], ["A", "a2", "b", "c"]);
  assert.deepEqual(usedSize(cells), { maxR: 5, maxC: 3 });
  assert.deepEqual(sortChanges(cells, { ca: 1, cb: 1, ra: 2, rb: 2 }, 1, "asc", () => 1), []);
});

import { hiddenRows, columnValues, rowIndex, rowAt } from "../static/js/sheets/filter.js";

test("filter: hidden rows, value list, row lookups", () => {
  const data = { 1: ["Cat", "Amt"], 2: ["Food", "10"], 3: ["Rent", "50"], 4: ["", "5"], 5: ["Food", "7"], 6: ["Fun", "50"] };
  const text = (c, r) => (data[r] ? data[r][c - 1] : "");
  assert.deepEqual(hiddenRows({ 1: { hide: ["Food"] } }, 6, text), [2, 5]);
  assert.deepEqual(hiddenRows({ 1: { hide: [""] }, 2: { hide: ["50"] } }, 6, text), [3, 4, 6]); // any column hides
  assert.deepEqual(hiddenRows({ 1: { hide: [] } }, 6, text), []);
  assert.deepEqual(hiddenRows(undefined, 6, text), []);
  assert.deepEqual(columnValues(1, 6, text), [{ value: "Food", count: 2 }, { value: "Fun", count: 1 }, { value: "Rent", count: 1 }, { value: "", count: 1 }]);
  const hid = [2, 3, 5];
  assert.deepEqual([0, 1, 2, 3].map((i) => rowAt(hid, i)), [1, 4, 6, 7]);
  assert.deepEqual([1, 4, 6, 7].map((r) => rowIndex(hid, r)), [0, 1, 2, 3]);
  assert.equal(rowAt([], 9), 10);
});

test("sort with a filter: hidden rows stay put, visible rows reorder among themselves", () => {
  const cells = { A1: "H", A2: "c", A3: "x", A4: "a", A5: "y", A6: "b", B4: "=A4" };
  const { calc } = book({ S: cells });
  const hidden = new Set([3, 5]);
  const ch = sortChanges(cells, { ca: 1, cb: 2, ra: 2, rb: 6 }, 1, "asc", (a) => calc.value("t0", a), (r) => hidden.has(r));
  const out = applyChanges(cells, ch);
  assert.deepEqual([out.A2, out.A3, out.A4, out.A5, out.A6], ["a", "x", "b", "y", "c"]);
  assert.equal(out.B2, "=A2"); // moved from row 4 to row 2
  assert.ok(!ch.some((x) => x.a.endsWith("3") || x.a.endsWith("5")));
});

test("ribbon: every Excel tab is listed, ids are unique, shared menus resolve", async () => {
  const { RIBBON, ICONS } = await import("../static/js/sheets/ribbon.js");
  assert.deepEqual(RIBBON.map((t) => t.label), ["File", "Home", "Insert", "Page Layout", "Formulas", "Data", "Review", "View", "Tools"]);
  const ids = RIBBON.flatMap((t) => t.groups.flatMap((g) => g.items.filter((i) => i.id).map((i) => i.id)));
  assert.equal(new Set(ids).size, ids.length);
  for (const t of RIBBON) for (const g of t.groups) for (const i of g.items) {
    if (i.icon) assert.ok(ICONS[i.icon], `icon ${i.icon} for ${i.id}`);
    if (typeof i.menu === "string") assert.ok(["sort", "freeze", "fill", "autosum"].includes(i.menu));
  }
});

test("ribbon: Data › Fill and Formulas › AutoSum share Home's menus; View toggles carry a lit state", async () => {
  const { RIBBON } = await import("../static/js/sheets/ribbon.js");
  const item = (id) => RIBBON.flatMap((t) => t.groups.flatMap((g) => g.items)).find((i) => i.id === id);
  assert.equal(item("home.fillDown").menu, "fill");
  assert.equal(item("data.fill").menu, "fill");
  assert.equal(item("home.autosum").menu, "autosum");
  assert.equal(item("fx.autosum").menu, "autosum");
  assert.deepEqual(["view.highlight", "view.eye", "view.fullscreen"].map((id) => item(id).state), ["vHl", "vEye", "vFs"]);
  for (const id of ["view.show.fbar", "view.show.grid", "view.show.heads"]) assert.equal(item(id).kind, "check");
});

test("home editing: fill down/right shifts formulas and keeps formats and secrets", async () => {
  const { fillChanges } = await import("../static/js/sheets/editing.js");
  const cells = { A1: "=B1*2", B1: { v: "5", s: 1 }, C1: { v: "x", b: 1 } };
  const down = fillChanges(cells, { ca: 1, cb: 3, ra: 1, rb: 3 }, "down");
  const get = (a) => down.find((x) => x.a === a).after;
  assert.equal(get("A3"), "=B3*2");
  assert.deepEqual(get("B2"), { v: "5", s: 1 }); // a secret stays secret when filled
  assert.deepEqual(get("C3"), { v: "x", b: 1 });
  const one = fillChanges(cells, { ca: 1, cb: 1, ra: 2, rb: 2 }, "down"); // single cell copies the row above
  assert.deepEqual(one.map((x) => [x.a, x.after]), [["A2", "=B2*2"]]);
  assert.equal(fillChanges(cells, { ca: 1, cb: 1, ra: 1, rb: 1 }, "down").length, 0);
  const right = fillChanges({ A1: "=A2" }, { ca: 1, cb: 3, ra: 1, rb: 1 }, "right");
  assert.deepEqual(right.map((x) => x.after), ["=B2", "=C2"]);
});

test("home editing: AutoSum detects the run above, else left; range totals", async () => {
  const { autoSumRange, autoSumCells } = await import("../static/js/sheets/editing.js");
  const vals = { "1,1": "Amt", "1,2": 10, "1,3": 20, "1,4": 30, "2,5": 1, "3,5": 2 };
  const v = (c, r) => vals[`${c},${r}`];
  assert.equal(autoSumRange(v, 1, 5), "A2:A4");
  assert.equal(autoSumRange(v, 4, 5), "B5:C5");
  assert.equal(autoSumRange(v, 6, 9), null);
  assert.deepEqual(autoSumCells({ ca: 1, cb: 2, ra: 2, rb: 4 }), [{ a: "A5", formula: "=SUM(A2:A4)" }, { a: "B5", formula: "=SUM(B2:B4)" }]);
  assert.deepEqual(autoSumCells({ ca: 1, cb: 3, ra: 2, rb: 2 }, "MAX"), [{ a: "D2", formula: "=MAX(A2:C2)" }]);
});

test("home editing: clear, tidy, transpose, decimals, font sizes", async () => {
  const { clearFormat, clearContent, tidy, transpose, stepDecimals, stepFontSize } = await import("../static/js/sheets/editing.js");
  const { displayValue } = await import("../static/js/sheets/grid.js");
  assert.equal(clearFormat({ v: "7", b: 1, bg: "#FFF4CC" }), "7");
  assert.deepEqual(clearFormat({ v: "7", b: 1, s: 1 }), { v: "7", s: 1 }); // secret is not a format
  assert.deepEqual(clearContent({ v: "7", b: 1 }), { v: "", b: 1 });
  assert.equal(clearContent("7"), undefined);
  assert.equal(tidy({ v: "", fs: undefined }), undefined);
  assert.deepEqual(transpose([["a", "b"], ["c"]]), [["a", "c"], ["b", ""]]);
  assert.equal(stepDecimals(null, 1), 3); assert.equal(stepDecimals(0, -1), 0);
  assert.equal(stepFontSize(undefined, 1), 12); assert.equal(stepFontSize(11, -1), 10); assert.equal(stepFontSize(18, 1), 18); assert.equal(stepFontSize(13, -1), 12);
  assert.equal(displayValue(1234.5, { v: "", f: "inr", dp: 0 }), "₹1,235");
  assert.equal(displayValue(2.5, { v: "", dp: 3 }), "2.500");
  assert.equal(displayValue(0.125, { v: "", f: "pct", dp: 1 }), "12.5%");
  assert.equal(displayValue(5, { v: "", s: 1, dp: 2 }), "••••••");
});

test("rows/columns: references follow inserts and deletes, here and from other tabs", async () => {
  const { adjustRefs, shiftCells, shiftKeys } = await import("../static/js/sheets/editing.js");
  const here = (sh) => sh == null || sh === "Data";
  const ins = { axis: "r", at: 3, n: 2, del: false, hits: here };
  assert.equal(adjustRefs('=SUM(A1:A5)+B3*$C$4+Other!A9+"A3"', ins), '=SUM(A1:A7)+B5*$C$6+Other!A9+"A3"');
  assert.equal(adjustRefs("=A2+A3", ins), "=A2+A5");
  const del = { axis: "r", at: 3, n: 1, del: true, hits: here };
  assert.equal(adjustRefs("=SUM(A2:A5)+A3+A4+SUM(B:D)", del), "=SUM(A2:A4)+#REF!+A3+SUM(B:D)");
  assert.equal(adjustRefs("=SUM(A3:B3)", del), "=SUM(#REF!)");
  const delC = { axis: "c", at: 3, n: 1, del: true, hits: here };
  assert.equal(adjustRefs("=SUM(B:D)+C1+D1+LOG10(4)", delC), "=SUM(B:C)+#REF!+C1+LOG10(4)");
  // from another tab only the prefixed refs move
  const other = { ...ins, hits: (sh) => sh === "Data" };
  assert.equal(adjustRefs("=A5+Data!A5+'Data'!B9", other), "=A5+Data!A7+'Data'!B11");
  const cells = { A1: "H", A3: { v: "=A4", b: 1 }, A4: "9", C2: "x" };
  assert.deepEqual(shiftCells(cells, del, (r) => adjustRefs(r, del)), { A1: "H", A3: "9", C2: "x" });
  assert.deepEqual(shiftCells(cells, ins, (r) => adjustRefs(r, ins)), { A1: "H", A5: { v: "=A6", b: 1 }, A6: "9", C2: "x" });
  assert.deepEqual(shiftKeys({ 1: 80, 3: 200, 4: 50 }, delC), { 1: 80, 3: 50 });
  assert.equal(shiftKeys({ 3: 1 }, delC), undefined);
});

test("find/replace: reading order, options, secrets skipped", async () => {
  const { findMatches, replaceText } = await import("../static/js/sheets/editing.js");
  const cells = { B2: "Rent", A3: "rent due", A1: "Total", C1: { v: "rent", s: 1 }, D4: "=SUM(A1)" };
  const text = (a, cell) => String(cell && typeof cell === "object" ? cell.v : cell);
  assert.deepEqual(findMatches(cells, "rent", {}, text), ["B2", "A3"]); // the secret C1 is never searched
  assert.deepEqual(findMatches(cells, "rent", { matchCase: true }, text), ["A3"]);
  assert.deepEqual(findMatches(cells, "rent", { whole: true }, text), ["B2"]);
  assert.deepEqual(findMatches(cells, "a1", {}, text), ["D4"]);
  assert.deepEqual(findMatches(cells, "", {}, text), []);
  assert.equal(replaceText("Rent rent", "rent", "EMI", {}), "EMI EMI");
  assert.equal(replaceText("a.b", ".", "$&", {}), "a$&b"); // replacement is literal
});

test("hide/unhide: spans, unhide next to the selection, insert/delete shifts, union with filters", async () => {
  const { hideSpan, unhideNear, shiftList, unionSorted, fitWidth } = await import("../static/js/sheets/editing.js");
  assert.deepEqual(hideSpan(undefined, 5, 3, true), [3, 4, 5]);
  assert.deepEqual(hideSpan([3, 4, 5, 9], 4, 9, false), [3]);
  assert.equal(hideSpan([2], 2, 2, false), undefined);
  // Selecting across hidden rows unhides only those inside
  assert.deepEqual(unhideNear([3, 4, 8], 2, 5), { list: [8], shown: [3, 4] });
  // A one-row selection just above or below hidden rows unhides that block (you can't select a hidden row)
  assert.deepEqual(unhideNear([3, 4, 8], 2, 2), { list: [8], shown: [3, 4] });
  assert.deepEqual(unhideNear([3, 4, 8], 5, 5), { list: [8], shown: [3, 4] });
  assert.deepEqual(unhideNear([3, 4], 7, 7), { list: [3, 4], shown: [] });
  // Insert 2 at row 3 moves rows 3+ down; deleting row 4 drops it and shifts the rest up
  assert.deepEqual(shiftList([2, 3, 6], { at: 3, n: 2, del: false }), [2, 5, 8]);
  assert.deepEqual(shiftList([2, 4, 6], { at: 4, n: 1, del: true }), [2, 5]);
  assert.equal(shiftList([4], { at: 4, n: 1, del: true }), undefined);
  assert.deepEqual(unionSorted([2, 7], [3, 7, 9]), [2, 3, 7, 9]);
  assert.deepEqual(unionSorted([], undefined), []);
  assert.equal(fitWidth([10]), 40);
  assert.equal(fitWidth([100.2, 180.4]), 195);
  assert.equal(fitWidth([2000]), 600);
});

test("export: hidden rows and columns stay hidden in the .xlsx", async () => {
  const { toXlsx } = await import("../static/js/sheets/export.js");
  const out = toXlsx([{ id: "t", name: "S", cells: { A1: "x", C5: "y" }, widths: { 1: 140 }, hideRows: [2, 5], hideCols: [3] }], (t, a) => ({ A1: "x", C5: "y" })[a]);
  const bytes = out instanceof Uint8Array ? out : new Uint8Array(await out.arrayBuffer());
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('<row r="2" hidden="1"></row>'));
  assert.ok(text.includes('<row r="5" hidden="1">'));
  assert.ok(text.includes('<col min="1" max="1" width="20" customWidth="1"/>'));
  assert.ok(text.includes('<col min="3" max="3" width="15" hidden="1"/>'));
});

test("zoom: clamp to 50–200%, preset steps for − / +, zoom to selection", async () => {
  const { clampZoom, zoomStep, fitZoom } = await import("../static/js/sheets/editing.js");
  assert.equal(clampZoom(0.1), 0.5);
  assert.equal(clampZoom(3), 2);
  assert.equal(clampZoom(1.234), 1.23);
  assert.equal(clampZoom(NaN), 1);
  assert.equal(zoomStep(1, 1), 1.1);
  assert.equal(zoomStep(1, -1), 0.9);
  assert.equal(zoomStep(1.17, 1), 1.25); // from a pinched zoom, + goes to the next preset
  assert.equal(zoomStep(1.17, -1), 1.1);
  assert.equal(zoomStep(2, 1), 2);
  assert.equal(zoomStep(0.5, -1), 0.5);
  // A 400×200 range in an 800×600 window: 2× wide, 3× tall → 200%; a huge range bottoms out at 50%
  assert.equal(fitZoom(400, 200, 800, 600), 2);
  assert.equal(fitZoom(1000, 300, 800, 600), 0.8);
  assert.equal(fitZoom(9000, 9000, 800, 600), 0.5);
});

test("data: current region grows to the block around a cell, stops at empty rows/columns", async () => {
  const { currentRegion } = await import("../static/js/sheets/data.js");
  const cells = { A1: "Date", B1: "Amt", A2: "x", B2: "5", B3: "7", D1: "far", A6: "other" };
  assert.deepEqual(currentRegion(cells, 1, 2), { ca: 1, cb: 2, ra: 1, rb: 3 });
  assert.deepEqual(currentRegion(cells, 4, 1), { ca: 4, cb: 4, ra: 1, rb: 1 });
  assert.equal(currentRegion(cells, 8, 10), null);
  assert.deepEqual(currentRegion(cells, 1, 4), { ca: 1, cb: 2, ra: 1, rb: 4 }); // a blank cell touching the block
});

test("data: text to columns splits by delimiters, quotes, runs, fixed width; skips secrets and formulas", async () => {
  const { splitText, textToColumns } = await import("../static/js/sheets/data.js");
  assert.deepEqual(splitText('05/12/2026,"Swiggy, Bangalore",-450.00', { delims: "," }), ["05/12/2026", "Swiggy, Bangalore", "-450.00"]);
  assert.deepEqual(splitText("a  b", { delims: " " }), ["a", "", "b"]);
  assert.deepEqual(splitText("a  b", { delims: " ", consecutive: true }), ["a", "b"]);
  assert.deepEqual(splitText("a;b\tc", { delims: ";\t" }), ["a", "b", "c"]);
  assert.deepEqual(splitText('"say ""hi"""', { delims: ",", quote: '"' }), ['say "hi"']);
  assert.deepEqual(splitText("20261205UPI-ZOMATO  450", { fixed: [8, 20] }), ["20261205", "UPI-ZOMATO", "450"]);
  const cells = { A1: "a,b", A2: { v: "x,y", s: 1 }, A3: "=B9", A4: "p,=q", B1: "old" };
  const out = textToColumns(cells, 1, 1, 4, { delims: "," });
  assert.deepEqual(out.writes, [{ a: "A1", raw: "a" }, { a: "B1", raw: "b" }, { a: "A4", raw: "p" }, { a: "B4", raw: " =q" }]);
  assert.equal(out.overwrite, 1);
  assert.equal(out.secret, 1);
  assert.equal(out.formulas, 1);
  assert.equal(out.maxParts, 2);
});

test("data: duplicates — highlight ignores case, blanks and secrets; remove keeps the first row and moves formulas", async () => {
  const { duplicateCells, removeDuplicates } = await import("../static/js/sheets/data.js");
  const cells = { A1: "Name", A2: "Rent", A3: "rent", A4: "Food", A5: { v: "Food", s: 1 }, A6: { v: "Food", s: 1 } };
  const text = (c, r) => { const x = cells[String.fromCharCode(64 + c) + r]; return x == null ? "" : typeof x === "object" ? (x.s ? "••••••" : x.v) : x; };
  assert.deepEqual([...duplicateCells(cells, { ca: 1, cb: 1, ra: 1, rb: 6 }, text)].sort(), ["A2", "A3"]);

  const t2 = { A1: "Item", B1: "Amt", A2: "Rent", B2: "100", A3: "Food", B3: "50", A4: "rent", B4: "100", A5: "Fuel", B5: "=B4*2" };
  const tx = (c, r) => String((t2[String.fromCharCode(64 + c) + r]) ?? "");
  const res = removeDuplicates(t2, { ca: 1, cb: 2, ra: 1, rb: 5 }, [1, 2], true, tx);
  assert.equal(res.removed, 1);
  assert.equal(res.kept, 3);
  const after = Object.fromEntries(res.changes.map((x) => [x.a, x.after]));
  assert.equal(after.A4, "Fuel");
  assert.equal(after.B4, "=B3*2"); // moved up one row, relative ref shifts
  assert.equal(after.A5, undefined);
  assert.ok(!("A1" in after)); // header untouched
  // Only column A as the key: Rent/rent are duplicates regardless of B
  assert.equal(removeDuplicates(t2, { ca: 1, cb: 2, ra: 1, rb: 5 }, [1], true, tx).removed, 1);
  // A key with a secret cell is never a duplicate
  const sec = { A1: { v: "x", s: 1 }, A2: { v: "x", s: 1 } };
  assert.equal(removeDuplicates(sec, { ca: 1, cb: 1, ra: 1, rb: 2 }, [1], false, () => "••••••").removed, 0);
});

test("sort: custom sort by several levels", async () => {
  const { sortByKeys } = await import("../static/js/sheets/sort.js");
  const cells = { A1: "Food", B1: 50, A2: "Rent", B2: 900, A3: "Food", B3: 20, A4: "Rent", B4: 100 };
  const val = (a) => cells[a];
  const ch = sortByKeys(cells, { ca: 1, cb: 2, ra: 1, rb: 4 }, [{ c: 1, dir: "asc" }, { c: 2, dir: "desc" }], val);
  const out = Object.fromEntries(ch.map((x) => [x.a, x.after]));
  assert.deepEqual([out.A1, out.B1, out.A2, out.B2, out.A3, out.B3, out.A4, out.B4], ["Food", 50, "Food", 20, "Rent", 900, "Rent", 100]);
});

test("borders: shared edges are stored once (bottom / right), top / left only in row 1 / column A", async () => {
  const { borderChanges } = await import("../static/js/sheets/editing.js");
  const apply = (cells, ch) => { const out = { ...cells }; for (const x of ch) { if (x.after == null) delete out[x.a]; else out[x.a] = x.after; } return out; };
  // All borders on B2:C3: inside + right/bottom on the range, top via row 1's bottom, left via column A's right
  const all = apply({ B2: "5" }, borderChanges({ B2: "5" }, { ca: 2, cb: 3, ra: 2, rb: 3 }, "all"));
  assert.deepEqual(all.B2, { v: "5", bd: { b: 1, r: 1 } });
  assert.deepEqual(all.C3, { bd: { b: 1, r: 1 } });
  assert.deepEqual(all.B1, { bd: { b: 1 } });
  assert.deepEqual(all.A3, { bd: { r: 1 } });
  // At the sheet edge, top / left live on the cell itself
  const edge = apply({}, borderChanges({}, { ca: 1, cb: 1, ra: 1, rb: 1 }, "thickOutside"));
  assert.deepEqual(edge.A1, { bd: { t: 2, l: 2, b: 2, r: 2 } });
  // No border clears the range and the shared edges, and an empty formatted cell disappears
  const none = apply(all, borderChanges(all, { ca: 2, cb: 3, ra: 2, rb: 3 }, "none"));
  assert.equal(none.B2, "5");
  assert.equal(none.B1, undefined);
  assert.equal(none.A3, undefined);
  assert.equal(none.C3, undefined);
  // Bottom keeps other formats
  const bot = apply({ A1: { v: "x", b: 1 } }, borderChanges({ A1: { v: "x", b: 1 } }, { ca: 1, cb: 1, ra: 1, rb: 1 }, "thickBottom"));
  assert.deepEqual(bot.A1, { v: "x", b: 1, bd: { b: 2 } });
});

test("format conversion: text amounts and dates to numbers; numbers to Text format the engine won't parse", async () => {
  const { parseLooseNumber, parseDateText, convertToNumber, convertToText, fontStack } = await import("../static/js/sheets/editing.js");
  const { Calc, toSerial } = await import("../static/js/sheets/formula.js");
  assert.equal(parseLooseNumber("Rs. 1,23,456.78"), 123456.78);
  assert.equal(parseLooseNumber("(450.00)"), -450);
  assert.equal(parseLooseNumber("450.00-"), -450);
  assert.equal(parseLooseNumber("INR 2,000"), 2000);
  assert.equal(parseLooseNumber("12.5%"), 0.125);
  assert.equal(parseLooseNumber("UPI/123"), null);
  assert.equal(parseDateText("05/12/2026"), toSerial(2026, 12, 5)); // day first
  assert.equal(parseDateText("5-Dec-26"), toSerial(2026, 12, 5));
  assert.equal(parseDateText("2026-12-05"), toSerial(2026, 12, 5));
  assert.equal(parseDateText("31/02/2026"), null);
  assert.deepEqual(convertToNumber("Rs. 450"), "450");
  assert.deepEqual(convertToNumber({ v: "05/12/2026", b: 1 }), { v: String(toSerial(2026, 12, 5)), b: 1, f: "date" });
  assert.deepEqual(convertToNumber({ v: "1,200", f: "text" }), "1200");
  assert.equal(convertToNumber("450"), null); // already a number: nothing to do
  assert.equal(convertToNumber("=A1"), null);
  assert.deepEqual(convertToText("0123", 123, "123"), { v: "0123", f: "text" });
  assert.deepEqual(convertToText({ v: "46361", f: "date" }, 46361, "05 Dec 2026"), { v: "05 Dec 2026", f: "text" });
  // Text format: the engine keeps the raw text, even "=..." and numbers
  const cells = { A1: { v: "0123", f: "text" }, A2: { v: "=1+1", f: "text" }, A3: "0123" };
  const calc = new Calc(() => ({ id: "t", name: "S", cells }));
  assert.equal(calc.value("t", "A1"), "0123");
  assert.equal(calc.value("t", "A2"), "=1+1");
  assert.equal(calc.value("t", "A3"), 123);
  assert.equal(fontStack("arial"), "Arial, Helvetica, sans-serif");
  assert.equal(fontStack("x;color:red"), "");
});

test("export: Text-format cells go out as text, even when they look like a formula", async () => {
  const { toXlsx } = await import("../static/js/sheets/export.js");
  const out = toXlsx([{ id: "t", name: "S", cells: { A1: { v: "=1+1", f: "text" }, A2: { v: "0123", f: "text" } } }], (t, a) => ({ A1: "=1+1", A2: "0123" })[a]);
  const text = new TextDecoder().decode(out instanceof Uint8Array ? out : new Uint8Array(await out.arrayBuffer()));
  assert.ok(text.includes('<c r="A1" t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>'));
  assert.ok(!text.includes("<f>1+1</f>"));
  assert.ok(text.includes('<t xml:space="preserve">0123</t>'));
});
