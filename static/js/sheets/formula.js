// Spreadsheet formula engine for PlannedOut Sheets. No dependencies, small, fast enough for tens of thousands of cells.
//
//   const calc = new Calc(getTab);           // getTab(name|id) -> { id, name, cells: { A1: "raw input", ... } }
//   calc.value(tabId, "B4")                  // computed value (number | string | boolean | ErrorValue | null)
//   calc.changed(tabId, "B4")                // after an edit: forgets B4 and everything that depends on it
//
// Supports: + - * / ^ & % comparisons, A1 / $A$1 refs, ranges A1:C9, whole-tab refs Sheet!A1 and 'My tab'!A1:B2,
// about 110 Excel functions (maths, stats, lookup, text, dates, logic, finance). Dates are Excel serial numbers.

export class ErrorValue {
  constructor(code) { this.code = code; }
  toString() { return this.code; }
}
const ERR = (c) => new ErrorValue(c);
export const isErr = (v) => v instanceof ErrorValue;
const E_VALUE = "#VALUE!", E_REF = "#REF!", E_DIV = "#DIV/0!", E_NA = "#N/A", E_NAME = "#NAME?", E_NUM = "#NUM!", E_CYCLE = "#CYCLE!";

// ---------- addresses ----------
export function colToNum(col) { let n = 0; for (const ch of col.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n; }
export function numToCol(n) { let s = ""; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
export function parseAddr(a) { const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(a); return m ? { c: colToNum(m[1]), r: +m[2] } : null; }
export const addr = (c, r) => numToCol(c) + r;

// ---------- tokenizer ----------
const OPS = ["<=", ">=", "<>", "+", "-", "*", "/", "^", "&", "=", "<", ">", "%", "(", ")", ",", ";", ":"];
function tokenize(src) {
  const out = []; let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === " " || ch === "\n" || ch === "\t") { i++; continue; }
    if (ch === '"') {
      let s = ""; i++;
      while (i < src.length) { if (src[i] === '"') { if (src[i + 1] === '"') { s += '"'; i += 2; continue; } break; } s += src[i++]; }
      if (src[i] !== '"') throw new SyntaxError("Missing closing quote");
      i++; out.push({ t: "str", v: s }); continue;
    }
    if (ch === "'") { // quoted sheet name: 'My tab'!A1
      let s = ""; i++;
      while (i < src.length) { if (src[i] === "'") { if (src[i + 1] === "'") { s += "'"; i += 2; continue; } break; } s += src[i++]; }
      i++;
      if (src[i] !== "!") throw new SyntaxError("Expected ! after sheet name");
      i++; out.push({ t: "sheet", v: s }); continue;
    }
    if (ch === "#") { const m = /^#(DIV\/0!|N\/A|VALUE!|REF!|NAME\?|NUM!|NULL!)/.exec(src.slice(i)); if (m) { out.push({ t: "err", v: m[0] }); i += m[0].length; continue; } }
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
    if (num) { out.push({ t: "num", v: parseFloat(num[0]) }); i += num[0].length; continue; }
    const word = /^[A-Za-z_$][A-Za-z0-9_.$]*/.exec(src.slice(i));
    if (word) {
      const w = word[0]; i += w.length;
      if (src[i] === "!") { i++; out.push({ t: "sheet", v: w }); continue; }
      if (src[i] === "(") { out.push({ t: "fn", v: w.toUpperCase() }); continue; }
      const up = w.toUpperCase();
      if (up === "TRUE" || up === "FALSE") { out.push({ t: "bool", v: up === "TRUE" }); continue; }
      if (parseAddr(w)) { out.push({ t: "ref", v: w.replace(/\$/g, "").toUpperCase() }); continue; }
      if (/^\$?[A-Za-z]{1,3}$/.test(w) && src[i] === ":") { out.push({ t: "col", v: w.replace(/\$/g, "").toUpperCase() }); continue; }
      out.push({ t: "name", v: up }); continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) { out.push({ t: "op", v: op }); i += op.length; continue; }
    throw new SyntaxError("Unexpected " + ch);
  }
  return out;
}

// ---------- parser (precedence climbing) ----------
// AST: {k:"num"|"str"|"bool"|"err", v} | {k:"ref", sheet, a} | {k:"range", sheet, a, b} | {k:"fn", name, args}
//      | {k:"bin", op, l, r} | {k:"neg", e} | {k:"pct", e} | {k:"name", v}
const PREC = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };
export function parse(src) {
  const toks = tokenize(src); let p = 0;
  const peek = () => toks[p], next = () => toks[p++];
  const isOp = (v) => peek() && peek().t === "op" && peek().v === v;
  function expr(min = 0) {
    let left = unary();
    for (;;) {
      const t = peek();
      if (!t || t.t !== "op" || !(t.v in PREC) || PREC[t.v] < min) break;
      next();
      const right = expr(t.v === "^" ? PREC[t.v] : PREC[t.v] + 1);
      left = { k: "bin", op: t.v, l: left, r: right };
    }
    return left;
  }
  function unary() {
    if (isOp("-")) { next(); return { k: "neg", e: unary() }; }
    if (isOp("+")) { next(); return unary(); }
    let e = primary();
    while (isOp("%")) { next(); e = { k: "pct", e }; }
    return e;
  }
  function refOrRange(sheet) {
    const t = next();
    if (!t || (t.t !== "ref" && t.t !== "col")) throw new SyntaxError("Expected a cell reference");
    if (isOp(":")) {
      next();
      const u = next();
      if (!u || (u.t !== "ref" && u.t !== "col" && u.t !== "name")) throw new SyntaxError("Bad range");
      return { k: "range", sheet, a: t.v, b: u.v };
    }
    if (t.t === "col") throw new SyntaxError("Bad reference");
    return { k: "ref", sheet, a: t.v };
  }
  function primary() {
    const t = peek();
    if (!t) throw new SyntaxError("Formula ends too early");
    if (t.t === "num") { next(); return { k: "num", v: t.v }; }
    if (t.t === "str") { next(); return { k: "str", v: t.v }; }
    if (t.t === "bool") { next(); return { k: "bool", v: t.v }; }
    if (t.t === "err") { next(); return { k: "err", v: t.v }; }
    if (t.t === "sheet") { next(); return refOrRange(t.v); }
    if (t.t === "ref" || t.t === "col") return refOrRange(null);
    if (t.t === "name") { next(); return { k: "name", v: t.v }; }
    if (t.t === "fn") {
      next(); next(); // name, "("
      const args = [];
      if (!isOp(")")) {
        for (;;) {
          if (isOp(",") || isOp(";")) args.push({ k: "blank" }); else args.push(expr());
          if (isOp(",") || isOp(";")) { next(); if (isOp(")")) { args.push({ k: "blank" }); break; } continue; }
          break;
        }
      }
      if (!isOp(")")) throw new SyntaxError("Missing )");
      next();
      return { k: "fn", name: t.v, args };
    }
    if (isOp("(")) { next(); const e = expr(); if (!isOp(")")) throw new SyntaxError("Missing )"); next(); return e; }
    throw new SyntaxError("Unexpected " + t.v);
  }
  const ast = expr();
  if (p < toks.length) throw new SyntaxError("Unexpected " + toks[p].v);
  return ast;
}

/** Every cell a formula reads, as [sheetOrNull, "A1"] pairs (ranges expanded, capped). */
export function refsOf(ast, out = []) {
  if (!ast) return out;
  if (ast.k === "ref") out.push([ast.sheet, ast.a]);
  else if (ast.k === "range") out.push([ast.sheet, ast.a + ":" + ast.b]);
  else if (ast.k === "bin") { refsOf(ast.l, out); refsOf(ast.r, out); }
  else if (ast.k === "neg" || ast.k === "pct") refsOf(ast.e, out);
  else if (ast.k === "fn") ast.args.forEach((a) => refsOf(a, out));
  return out;
}

// ---------- values ----------
class Range { constructor(rows) { this.rows = rows; } flat() { return this.rows.flat(); } }
const isRange = (v) => v instanceof Range;

/** Text a user typed in a cell → value (numbers, %, ₹/$ amounts with commas, booleans, dates as text stay text). */
export function literal(raw) {
  if (raw == null || raw === "") return null;
  const s = String(raw).trim();
  if (/^-?[₹$]?\s?-?[\d,]*\.?\d+%?$/.test(s) && /\d/.test(s)) {
    const pct = s.endsWith("%");
    const n = parseFloat(s.replace(/[₹$,%\s]/g, ""));
    if (!isNaN(n)) return pct ? n / 100 : n;
  }
  const up = s.toUpperCase();
  if (up === "TRUE") return true;
  if (up === "FALSE") return false;
  return String(raw);
}
function num(v) {
  if (isErr(v)) throw v;
  if (v == null || v === "") return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  const n = literal(v);
  if (typeof n === "number") return n;
  throw ERR(E_VALUE);
}
function str(v) {
  if (isErr(v)) throw v;
  if (v == null) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return fmtNum(v);
  return String(v);
}
function bool(v) {
  if (isErr(v)) throw v;
  if (typeof v === "boolean") return v;
  if (v == null || v === "") return false;
  if (typeof v === "number") return v !== 0;
  const u = String(v).toUpperCase();
  if (u === "TRUE") return true;
  if (u === "FALSE") return false;
  throw ERR(E_VALUE);
}
const fmtNum = (n) => (Number.isInteger(n) ? String(n) : String(+n.toPrecision(15)));
const scalar = (v) => (isRange(v) ? (v.rows[0] ? v.rows[0][0] : null) : v);
/** All numbers in the arguments (ranges skip text and blanks, like Excel). */
function nums(args) {
  const out = [];
  for (const a of args) {
    if (isRange(a)) { for (const x of a.flat()) { if (isErr(x)) throw x; if (typeof x === "number") out.push(x); } }
    else if (a != null && a !== "") out.push(num(a));
  }
  return out;
}
const flatAll = (args) => args.flatMap((a) => (isRange(a) ? a.flat() : [a]));

// ---------- dates (Excel 1900 serials) ----------
const EPOCH = Date.UTC(1899, 11, 30);
export const toSerial = (y, m, d) => (Date.UTC(y, m - 1, d) - EPOCH) / 86400000;
export function fromSerial(n) { const d = new Date(EPOCH + Math.floor(n) * 86400000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay() }; }
const todaySerial = () => { const t = new Date(); return toSerial(t.getFullYear(), t.getMonth() + 1, t.getDate()); };
function dateArg(v) {
  if (typeof v === "string") {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v.trim()) || null;
    if (m) return toSerial(+m[1], +m[2], +m[3]);
    const n = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(v.trim());
    if (n) return toSerial(+n[3], +n[2], +n[1]); // dd/mm/yyyy (India)
  }
  return Math.floor(num(v));
}

// ---------- criteria for COUNTIF / SUMIF ----------
function matcher(crit) {
  if (typeof crit === "number" || typeof crit === "boolean") return (v) => v === crit || (typeof v === "string" && literal(v) === crit);
  const s = str(crit);
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/.exec(s);
  const op = m[1] || "=", rhs = m[2], rn = literal(rhs);
  if (typeof rn === "number") {
    return (v) => {
      if (typeof v !== "number") return op === "<>";
      return { "=": v === rn, "<>": v !== rn, "<": v < rn, ">": v > rn, "<=": v <= rn, ">=": v >= rn }[op];
    };
  }
  const re = new RegExp("^" + rhs.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
  return (v) => { const hit = re.test(v == null ? "" : String(v)); return op === "<>" ? !hit : op === "=" ? hit : false; };
}

// ---------- functions ----------
const round = (n, d) => { const f = Math.pow(10, d); return Math.round((n + Math.sign(n) * Number.EPSILON) * f) / f; };
function lookupIndex(needle, list, exact = true) {
  if (exact) {
    const want = typeof needle === "string" ? needle.toLowerCase() : needle;
    return list.findIndex((x) => (typeof x === "string" ? x.toLowerCase() : x) === want);
  }
  let best = -1; // approximate: largest value <= needle (sorted ascending)
  for (let i = 0; i < list.length; i++) { const x = list[i]; if (x == null) continue; if (x <= needle) best = i; else break; }
  return best;
}
const pmt = (rate, n, pv, fv = 0, type = 0) => (rate === 0 ? -(pv + fv) / n : -(rate * (fv + pv * Math.pow(1 + rate, n))) / ((1 + rate * type) * (Math.pow(1 + rate, n) - 1)));

export const FUNCS = {
  // maths
  SUM: (a) => nums(a).reduce((s, x) => s + x, 0),
  PRODUCT: (a) => nums(a).reduce((s, x) => s * x, 1),
  AVERAGE: (a) => { const n = nums(a); if (!n.length) throw ERR(E_DIV); return n.reduce((s, x) => s + x, 0) / n.length; },
  MIN: (a) => { const n = nums(a); return n.length ? Math.min(...n) : 0; },
  MAX: (a) => { const n = nums(a); return n.length ? Math.max(...n) : 0; },
  COUNT: (a) => flatAll(a).filter((x) => typeof x === "number").length,
  COUNTA: (a) => flatAll(a).filter((x) => x != null && x !== "").length,
  COUNTBLANK: (a) => flatAll(a).filter((x) => x == null || x === "").length,
  ABS: ([x]) => Math.abs(num(x)),
  ROUND: ([x, d]) => round(num(x), num(d ?? 0)),
  ROUNDUP: ([x, d]) => { const f = Math.pow(10, num(d ?? 0)), v = num(x); return (Math.sign(v) * Math.ceil(Math.abs(v) * f - 1e-9)) / f; },
  ROUNDDOWN: ([x, d]) => { const f = Math.pow(10, num(d ?? 0)), v = num(x); return (Math.sign(v) * Math.floor(Math.abs(v) * f + 1e-9)) / f; },
  INT: ([x]) => Math.floor(num(x)),
  TRUNC: ([x, d]) => FUNCS.ROUNDDOWN([x, d ?? 0]),
  MOD: ([a, b]) => { const d = num(b); if (d === 0) throw ERR(E_DIV); const n = num(a); return n - d * Math.floor(n / d); },
  POWER: ([a, b]) => Math.pow(num(a), num(b)),
  SQRT: ([x]) => { const n = num(x); if (n < 0) throw ERR(E_NUM); return Math.sqrt(n); },
  EXP: ([x]) => Math.exp(num(x)),
  LN: ([x]) => { const n = num(x); if (n <= 0) throw ERR(E_NUM); return Math.log(n); },
  LOG10: ([x]) => Math.log10(num(x)),
  LOG: ([x, b]) => Math.log(num(x)) / Math.log(num(b ?? 10)),
  PI: () => Math.PI,
  SIGN: ([x]) => Math.sign(num(x)),
  CEILING: ([x, s]) => { const st = num(s ?? 1); return st === 0 ? 0 : Math.ceil(num(x) / st) * st; },
  FLOOR: ([x, s]) => { const st = num(s ?? 1); return st === 0 ? 0 : Math.floor(num(x) / st) * st; },
  MROUND: ([x, m]) => { const st = num(m); return st === 0 ? 0 : Math.round(num(x) / st) * st; },
  RAND: () => Math.random(),
  RANDBETWEEN: ([a, b]) => { const lo = Math.ceil(num(a)), hi = Math.floor(num(b)); return lo + Math.floor(Math.random() * (hi - lo + 1)); },
  SUMPRODUCT: (a) => {
    const arrs = a.map((x) => (isRange(x) ? x.flat() : [x]));
    const n = arrs[0].length;
    if (arrs.some((x) => x.length !== n)) throw ERR(E_VALUE);
    let s = 0;
    for (let i = 0; i < n; i++) s += arrs.reduce((p, arr) => p * (typeof arr[i] === "number" ? arr[i] : 0), 1);
    return s;
  },
  SUMSQ: (a) => nums(a).reduce((s, x) => s + x * x, 0),
  // stats
  MEDIAN: (a) => { const n = nums(a).sort((x, y) => x - y); if (!n.length) throw ERR(E_NUM); const m = n.length >> 1; return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2; },
  MODE: (a) => { const c = new Map(); let best = null, bc = 1; for (const x of nums(a)) { const k = (c.get(x) || 0) + 1; c.set(x, k); if (k > bc) { bc = k; best = x; } } if (best == null) throw ERR(E_NA); return best; },
  LARGE: ([r, k]) => { const n = nums([r]).sort((x, y) => y - x), i = num(k); if (i < 1 || i > n.length) throw ERR(E_NUM); return n[i - 1]; },
  SMALL: ([r, k]) => { const n = nums([r]).sort((x, y) => x - y), i = num(k); if (i < 1 || i > n.length) throw ERR(E_NUM); return n[i - 1]; },
  RANK: ([x, r, o]) => { const v = num(x), n = nums([r]); const asc = num(o ?? 0) !== 0; const i = n.sort((p, q) => (asc ? p - q : q - p)).indexOf(v); if (i < 0) throw ERR(E_NA); return i + 1; },
  STDEV: (a) => { const n = nums(a); if (n.length < 2) throw ERR(E_DIV); const m = n.reduce((s, x) => s + x, 0) / n.length; return Math.sqrt(n.reduce((s, x) => s + (x - m) ** 2, 0) / (n.length - 1)); },
  STDEVP: (a) => { const n = nums(a); if (!n.length) throw ERR(E_DIV); const m = n.reduce((s, x) => s + x, 0) / n.length; return Math.sqrt(n.reduce((s, x) => s + (x - m) ** 2, 0) / n.length); },
  VAR: (a) => FUNCS.STDEV(a) ** 2,
  COUNTIF: ([r, c]) => { const m = matcher(scalar(c)); return (isRange(r) ? r.flat() : [r]).filter(m).length; },
  SUMIF: ([r, c, s]) => {
    const m = matcher(scalar(c)), crit = isRange(r) ? r.flat() : [r], sum = s ? (isRange(s) ? s.flat() : [s]) : crit;
    return crit.reduce((t, v, i) => (m(v) && typeof sum[i] === "number" ? t + sum[i] : t), 0);
  },
  AVERAGEIF: ([r, c, s]) => {
    const m = matcher(scalar(c)), crit = isRange(r) ? r.flat() : [r], vals = s ? (isRange(s) ? s.flat() : [s]) : crit;
    const hits = crit.map((v, i) => (m(v) && typeof vals[i] === "number" ? vals[i] : null)).filter((x) => x != null);
    if (!hits.length) throw ERR(E_DIV);
    return hits.reduce((t, x) => t + x, 0) / hits.length;
  },
  SUMIFS: ([s, ...pairs]) => {
    const sum = isRange(s) ? s.flat() : [s];
    const tests = []; for (let i = 0; i < pairs.length; i += 2) tests.push([isRange(pairs[i]) ? pairs[i].flat() : [pairs[i]], matcher(scalar(pairs[i + 1]))]);
    return sum.reduce((t, v, i) => (typeof v === "number" && tests.every(([r, m]) => m(r[i])) ? t + v : t), 0);
  },
  COUNTIFS: (pairs) => {
    const tests = []; for (let i = 0; i < pairs.length; i += 2) tests.push([isRange(pairs[i]) ? pairs[i].flat() : [pairs[i]], matcher(scalar(pairs[i + 1]))]);
    const n = tests.length ? tests[0][0].length : 0; let c = 0;
    for (let i = 0; i < n; i++) if (tests.every(([r, m]) => m(r[i]))) c++;
    return c;
  },
  AVERAGEIFS: ([s, ...pairs]) => {
    const vals = isRange(s) ? s.flat() : [s];
    const tests = []; for (let i = 0; i < pairs.length; i += 2) tests.push([isRange(pairs[i]) ? pairs[i].flat() : [pairs[i]], matcher(scalar(pairs[i + 1]))]);
    const hits = vals.filter((v, i) => typeof v === "number" && tests.every(([r, m]) => m(r[i])));
    if (!hits.length) throw ERR(E_DIV);
    return hits.reduce((t, x) => t + x, 0) / hits.length;
  },
  MAXIFS: ([s, ...pairs]) => { const vals = isRange(s) ? s.flat() : [s]; const t = []; for (let i = 0; i < pairs.length; i += 2) t.push([pairs[i].flat(), matcher(scalar(pairs[i + 1]))]); const h = vals.filter((v, i) => typeof v === "number" && t.every(([r, m]) => m(r[i]))); return h.length ? Math.max(...h) : 0; },
  MINIFS: ([s, ...pairs]) => { const vals = isRange(s) ? s.flat() : [s]; const t = []; for (let i = 0; i < pairs.length; i += 2) t.push([pairs[i].flat(), matcher(scalar(pairs[i + 1]))]); const h = vals.filter((v, i) => typeof v === "number" && t.every(([r, m]) => m(r[i]))); return h.length ? Math.min(...h) : 0; },
  // logic
  IF: null, IFS: null, IFERROR: null, IFNA: null, SWITCH: null, AND: null, OR: null, // lazy, see evalFn
  NOT: ([x]) => !bool(x),
  XOR: (a) => flatAll(a).reduce((p, x) => p !== bool(x), false),
  TRUE: () => true, FALSE: () => false,
  NA: () => { throw ERR(E_NA); },
  ISBLANK: ([x]) => x == null || x === "",
  ISNUMBER: ([x]) => typeof x === "number",
  ISTEXT: ([x]) => typeof x === "string" && x !== "",
  ISERROR: ([x]) => isErr(x),
  ISNA: ([x]) => isErr(x) && x.code === E_NA,
  ISEVEN: ([x]) => Math.floor(num(x)) % 2 === 0,
  ISODD: ([x]) => Math.abs(Math.floor(num(x)) % 2) === 1,
  // lookup
  VLOOKUP: ([needle, table, col, approx]) => {
    if (!isRange(table)) throw ERR(E_VALUE);
    const c = num(col) - 1, rows = table.rows;
    if (c < 0 || c >= (rows[0] || []).length) throw ERR(E_REF);
    const exact = approx == null ? false : !bool(approx); // Excel: omitted = approximate match on a sorted first column
    const i = lookupIndex(scalar(needle), rows.map((r) => r[0]), exact);
    if (i < 0) throw ERR(E_NA);
    return rows[i][c];
  },
  HLOOKUP: ([needle, table, row, approx]) => {
    if (!isRange(table)) throw ERR(E_VALUE);
    const r = num(row) - 1, rows = table.rows;
    if (r < 0 || r >= rows.length) throw ERR(E_REF);
    const i = lookupIndex(scalar(needle), rows[0], approx == null ? false : !bool(approx));
    if (i < 0) throw ERR(E_NA);
    return rows[r][i];
  },
  XLOOKUP: ([needle, look, ret, notFound]) => {
    const l = isRange(look) ? look.flat() : [look], r = isRange(ret) ? ret.flat() : [ret];
    const i = lookupIndex(scalar(needle), l, true);
    if (i < 0) { if (notFound !== undefined) return notFound; throw ERR(E_NA); }
    return r[i] ?? null;
  },
  MATCH: ([needle, look, type]) => {
    const l = isRange(look) ? look.flat() : [look], t = type == null ? 1 : num(type);
    const i = lookupIndex(scalar(needle), l, t === 0);
    if (i < 0) throw ERR(E_NA);
    return i + 1;
  },
  INDEX: ([range, row, col]) => {
    if (!isRange(range)) return range;
    const rows = range.rows, single = rows.length === 1;
    let r = num(row ?? 1), c = num(col ?? 1);
    if (single && col == null) { c = r; r = 1; }
    const v = rows[r - 1] && rows[r - 1][c - 1];
    if (v === undefined) throw ERR(E_REF);
    return v;
  },
  CHOOSE: ([i, ...opts]) => { const k = num(i); if (k < 1 || k > opts.length) throw ERR(E_VALUE); return opts[k - 1]; },
  ROWS: ([r]) => (isRange(r) ? r.rows.length : 1),
  COLUMNS: ([r]) => (isRange(r) ? (r.rows[0] || []).length : 1),
  // text
  LEN: ([x]) => str(x).length,
  LEFT: ([x, n]) => str(x).slice(0, num(n ?? 1)),
  RIGHT: ([x, n]) => { const s = str(x), k = num(n ?? 1); return k <= 0 ? "" : s.slice(-k); },
  MID: ([x, s, n]) => str(x).substr(num(s) - 1, num(n)),
  UPPER: ([x]) => str(x).toUpperCase(),
  LOWER: ([x]) => str(x).toLowerCase(),
  PROPER: ([x]) => str(x).toLowerCase().replace(/(^|[^a-z])([a-z])/g, (m, a, b) => a + b.toUpperCase()),
  TRIM: ([x]) => str(x).trim().replace(/\s+/g, " "),
  CONCAT: (a) => flatAll(a).map(str).join(""),
  CONCATENATE: (a) => flatAll(a).map(str).join(""),
  TEXTJOIN: ([sep, skip, ...a]) => flatAll(a).filter((x) => !(bool(skip) && (x == null || x === ""))).map(str).join(str(sep)),
  SUBSTITUTE: ([x, from, to, n]) => {
    const s = str(x), f = str(from), t = str(to);
    if (!f) return s;
    if (n == null) return s.split(f).join(t);
    let k = 0; return s.replace(new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), (m) => (++k === num(n) ? t : m));
  },
  REPLACE: ([x, s, n, t]) => { const v = str(x), st = num(s) - 1; return v.slice(0, st) + str(t) + v.slice(st + num(n)); },
  FIND: ([f, x, s]) => { const i = str(x).indexOf(str(f), num(s ?? 1) - 1); if (i < 0) throw ERR(E_VALUE); return i + 1; },
  SEARCH: ([f, x, s]) => { const i = str(x).toLowerCase().indexOf(str(f).toLowerCase(), num(s ?? 1) - 1); if (i < 0) throw ERR(E_VALUE); return i + 1; },
  REPT: ([x, n]) => str(x).repeat(Math.max(0, num(n))),
  EXACT: ([a, b]) => str(a) === str(b),
  VALUE: ([x]) => { const v = literal(str(x)); if (typeof v !== "number") throw ERR(E_VALUE); return v; },
  T: ([x]) => (typeof x === "string" ? x : ""),
  N: ([x]) => (typeof x === "number" ? x : typeof x === "boolean" ? +x : 0),
  CHAR: ([x]) => String.fromCharCode(num(x)),
  CODE: ([x]) => str(x).charCodeAt(0) || 0,
  TEXT: ([x, f]) => formatText(num(x), str(f)),
  FIXED: ([x, d]) => round(num(x), num(d ?? 2)).toFixed(Math.max(0, num(d ?? 2))),
  // dates
  TODAY: () => todaySerial(),
  NOW: () => { const t = new Date(); return todaySerial() + (t.getHours() * 3600 + t.getMinutes() * 60 + t.getSeconds()) / 86400; },
  DATE: ([y, m, d]) => toSerial(num(y), num(m), num(d)),
  YEAR: ([x]) => fromSerial(dateArg(x)).y,
  MONTH: ([x]) => fromSerial(dateArg(x)).m,
  DAY: ([x]) => fromSerial(dateArg(x)).d,
  WEEKDAY: ([x, t]) => { const w = fromSerial(dateArg(x)).w, type = num(t ?? 1); return type === 2 ? ((w + 6) % 7) + 1 : type === 3 ? (w + 6) % 7 : w + 1; },
  DAYS: ([e, s]) => dateArg(e) - dateArg(s),
  EDATE: ([x, m]) => { const d = fromSerial(dateArg(x)), t = new Date(Date.UTC(d.y, d.m - 1 + num(m), 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return toSerial(t.getUTCFullYear(), t.getUTCMonth() + 1, Math.min(d.d, last)); },
  EOMONTH: ([x, m]) => { const d = fromSerial(dateArg(x)); return (Date.UTC(d.y, d.m + num(m), 0) - EPOCH) / 86400000; },
  DATEDIF: ([s, e, u]) => {
    const a = fromSerial(dateArg(s)), b = fromSerial(dateArg(e)), unit = str(u).toUpperCase();
    if (dateArg(s) > dateArg(e)) throw ERR(E_NUM);
    const months = (b.y - a.y) * 12 + (b.m - a.m) - (b.d < a.d ? 1 : 0);
    if (unit === "D") return dateArg(e) - dateArg(s);
    if (unit === "M") return months;
    if (unit === "Y") return Math.floor(months / 12);
    if (unit === "YM") return months % 12;
    if (unit === "MD") return b.d >= a.d ? b.d - a.d : b.d + new Date(Date.UTC(b.y, b.m - 1, 0)).getUTCDate() - a.d;
    throw ERR(E_NUM);
  },
  NETWORKDAYS: ([s, e]) => { let a = dateArg(s), b = dateArg(e), sign = 1; if (a > b) { [a, b] = [b, a]; sign = -1; } let n = 0; for (let d = a; d <= b; d++) { const w = fromSerial(d).w; if (w !== 0 && w !== 6) n++; } return n * sign; },
  // finance
  PMT: ([r, n, pv, fv, t]) => pmt(num(r), num(n), num(pv), num(fv ?? 0), num(t ?? 0)),
  FV: ([r, n, p, pv, t]) => { const rate = num(r), N = num(n), P = num(p), PV = num(pv ?? 0), T = num(t ?? 0); return rate === 0 ? -(PV + P * N) : -(PV * Math.pow(1 + rate, N) + (P * (1 + rate * T) * (Math.pow(1 + rate, N) - 1)) / rate); },
  PV: ([r, n, p, fv, t]) => { const rate = num(r), N = num(n), P = num(p), FV = num(fv ?? 0), T = num(t ?? 0); return rate === 0 ? -(FV + P * N) : -(FV + (P * (1 + rate * T) * (Math.pow(1 + rate, N) - 1)) / rate) / Math.pow(1 + rate, N); },
  NPER: ([r, p, pv, fv, t]) => { const rate = num(r), P = num(p), PV = num(pv), FV = num(fv ?? 0), T = num(t ?? 0); if (rate === 0) return -(PV + FV) / P; const z = P * (1 + rate * T) / rate; return Math.log((z - FV) / (z + PV)) / Math.log(1 + rate); },
  RATE: ([n, p, pv, fv, t, g]) => {
    const N = num(n), P = num(p), PV = num(pv), FV = num(fv ?? 0), T = num(t ?? 0); let r = num(g ?? 0.1);
    for (let i = 0; i < 100; i++) {
      const f = (x) => (x === 0 ? PV + P * N + FV : PV * Math.pow(1 + x, N) + P * (1 + x * T) * (Math.pow(1 + x, N) - 1) / x + FV);
      const y = f(r), dy = (f(r + 1e-6) - y) / 1e-6;
      if (Math.abs(dy) < 1e-12) break;
      const nr = r - y / dy;
      if (Math.abs(nr - r) < 1e-10) return nr;
      r = nr;
    }
    if (!isFinite(r)) throw ERR(E_NUM);
    return r;
  },
  NPV: ([r, ...a]) => nums(a).reduce((s, x, i) => s + x / Math.pow(1 + num(r), i + 1), 0),
  IRR: ([vals, g]) => {
    const cf = nums([vals]); let r = num(g ?? 0.1);
    for (let i = 0; i < 100; i++) {
      let f = 0, df = 0;
      cf.forEach((c, k) => { f += c / Math.pow(1 + r, k); df -= (k * c) / Math.pow(1 + r, k + 1); });
      if (Math.abs(df) < 1e-12) break;
      const nr = r - f / df;
      if (Math.abs(nr - r) < 1e-10) return nr;
      r = nr;
    }
    throw ERR(E_NUM);
  },
  EFFECT: ([r, n]) => Math.pow(1 + num(r) / num(n), num(n)) - 1,
  // India-friendly helper: =EMI(principal, annual rate %, months)
  EMI: ([p, r, n]) => { const rate = num(r) / 1200; return -pmt(rate, num(n), num(p)); },
};
export const FUNCTION_NAMES = Object.keys(FUNCS).sort();

// TEXT(): the common Excel formats.
export function formatText(n, f) {
  const fmt = f.trim();
  if (/^0(\.0+)?%$/.test(fmt)) { const d = (fmt.split(".")[1] || "").length - 1; return (n * 100).toFixed(Math.max(0, d)) + "%"; }
  if (/^[#,]*0(\.0+)?$/.test(fmt.replace(/[₹$]/g, ""))) {
    const d = (fmt.split(".")[1] || "").length, cur = (/[₹$]/.exec(fmt) || [""])[0];
    const s = Math.abs(n).toLocaleString(cur === "₹" ? "en-IN" : "en-US", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: fmt.includes(",") });
    return (n < 0 ? "-" : "") + cur + s;
  }
  if (/[dmy]/i.test(fmt)) {
    const d = fromSerial(n), mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.m - 1];
    return fmt.replace(/yyyy/i, String(d.y)).replace(/yy/i, String(d.y).slice(2)).replace(/mmm/i, mon).replace(/mm/i, String(d.m).padStart(2, "0"))
      .replace(/dd/i, String(d.d).padStart(2, "0")).replace(/(^|[^a-z])m($|[^a-z])/i, `$1${d.m}$2`).replace(/(^|[^a-z])d($|[^a-z])/i, `$1${d.d}$2`);
  }
  return fmtNum(n);
}

// ---------- evaluation ----------
export class Calc {
  /** getTab(nameOrId) → { id, name, cells } or null; tabId is the tab the formula sits in. */
  constructor(getTab, { maxRange = 200000 } = {}) {
    this.getTab = getTab; this.maxRange = maxRange;
    this.cache = new Map(); // "tabId|A1" -> value
    this.ast = new Map(); // raw formula text -> AST or SyntaxError
    this.deps = new Map(); // "tabId|A1" -> Set of keys that read it (ranges are expanded on registration)
    this.rangeDeps = []; // [tabId, c1, r1, c2, r2, dependentKey] for big ranges
    this.stack = new Set();
  }
  _ast(src) {
    let a = this.ast.get(src);
    if (!a) { try { a = parse(src); } catch (e) { a = e; } this.ast.set(src, a); if (this.ast.size > 20000) this.ast.clear(); }
    return a;
  }
  /** Forget a cell and everything that depends on it (call after an edit). */
  changed(tabId, a) {
    const todo = [tabId + "|" + a], seen = new Set();
    while (todo.length) {
      const k = todo.pop();
      if (seen.has(k)) continue;
      seen.add(k); this.cache.delete(k);
      const d = this.deps.get(k); if (d) d.forEach((x) => todo.push(x));
      const [t, ad] = k.split("|"), p = parseAddr(ad);
      if (p) for (const [rt, c1, r1, c2, r2, dk] of this.rangeDeps) if (rt === t && p.c >= c1 && p.c <= c2 && p.r >= r1 && p.r <= r2) todo.push(dk);
    }
  }
  /** Forget everything (tab renamed or deleted, big paste, import). */
  reset() { this.cache.clear(); this.deps.clear(); this.rangeDeps = []; }
  _addDep(fromKey, toKey) { let s = this.deps.get(fromKey); if (!s) this.deps.set(fromKey, (s = new Set())); s.add(toKey); }

  value(tabId, a) {
    const key = tabId + "|" + a;
    if (this.cache.has(key)) return this.cache.get(key);
    const tab = this.getTab(tabId);
    const raw = tab && tab.cells[a];
    const rawText = raw && typeof raw === "object" ? raw.v : raw;
    let v;
    // Text format (Home › Number › Text, Format Conversion › Number to text): the raw text is the value, never parsed.
    if (raw && typeof raw === "object" && raw.f === "text") v = rawText == null || rawText === "" ? null : String(rawText);
    else if (typeof rawText === "string" && rawText.length > 1 && rawText[0] === "=") {
      if (this.stack.has(key)) return ERR(E_CYCLE);
      this.stack.add(key);
      try {
        const ast = this._ast(rawText.slice(1));
        if (ast instanceof Error) v = ERR(E_NAME);
        else { v = this._eval(ast, tab, key); if (isRange(v)) v = scalar(v); }
      } catch (e) { v = isErr(e) ? e : ERR(E_VALUE); }
      finally { this.stack.delete(key); }
      if (typeof v === "number" && !isFinite(v)) v = ERR(E_NUM);
      if (v === undefined) v = null;
    } else v = literal(rawText);
    this.cache.set(key, v);
    return v;
  }
  _tabFor(sheet, here) {
    if (!sheet) return here;
    const t = this.getTab(sheet);
    if (!t) throw ERR(E_REF);
    return t;
  }
  _range(tab, a, b, depKey) {
    const p = parseAddr(a) || (/^[A-Z]+$/.test(a) ? { c: colToNum(a), r: 1 } : null);
    let q = parseAddr(b) || (/^[A-Z]+$/.test(b) ? { c: colToNum(b), r: 0 } : null);
    if (!p || !q) throw ERR(E_REF);
    if (q.r === 0) { // whole columns A:C → up to the last used row
      let last = 1; for (const k of Object.keys(tab.cells)) { const x = parseAddr(k); if (x && x.r > last) last = x.r; }
      q = { c: q.c, r: last };
    }
    const c1 = Math.min(p.c, q.c), c2 = Math.max(p.c, q.c), r1 = Math.min(p.r, q.r), r2 = Math.max(p.r, q.r);
    if ((c2 - c1 + 1) * (r2 - r1 + 1) > this.maxRange) throw ERR(E_REF);
    this.rangeDeps.push([tab.id, c1, r1, c2, r2, depKey]);
    if (this.rangeDeps.length > 50000) this.rangeDeps = this.rangeDeps.slice(-25000);
    const rows = [];
    for (let r = r1; r <= r2; r++) {
      const row = [];
      for (let c = c1; c <= c2; c++) row.push(this.value(tab.id, numToCol(c) + r));
      rows.push(row);
    }
    return new Range(rows);
  }
  _eval(n, tab, key) {
    switch (n.k) {
      case "num": case "str": case "bool": return n.v;
      case "err": return ERR(n.v);
      case "blank": return null;
      case "name": throw ERR(E_NAME);
      case "ref": { const t = this._tabFor(n.sheet, tab); this._addDep(t.id + "|" + n.a, key); return this.value(t.id, n.a); }
      case "range": return this._range(this._tabFor(n.sheet, tab), n.a, n.b, key);
      case "neg": return -num(scalar(this._eval(n.e, tab, key)));
      case "pct": return num(scalar(this._eval(n.e, tab, key))) / 100;
      case "bin": return this._bin(n.op, scalar(this._eval(n.l, tab, key)), scalar(this._eval(n.r, tab, key)));
      case "fn": return this._fn(n, tab, key);
    }
    throw ERR(E_VALUE);
  }
  _bin(op, a, b) {
    if (isErr(a)) throw a;
    if (isErr(b)) throw b;
    switch (op) {
      case "+": return num(a) + num(b);
      case "-": return num(a) - num(b);
      case "*": return num(a) * num(b);
      case "/": { const d = num(b); if (d === 0) throw ERR(E_DIV); return num(a) / d; }
      case "^": return Math.pow(num(a), num(b));
      case "&": return str(a) + str(b);
    }
    // comparisons: numbers < text < booleans (Excel order); text case-insensitive
    const rank = (v) => (v == null ? 0 : typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2);
    const norm = (v) => (v == null ? 0 : typeof v === "string" ? v.toLowerCase() : v);
    let x = norm(a), y = norm(b);
    if (a == null && typeof b === "string") x = "";
    if (b == null && typeof a === "string") y = "";
    const ra = a == null ? rank(b) : rank(a), rb = b == null ? rank(a) : rank(b);
    const cmp = ra !== rb ? ra - rb : x < y ? -1 : x > y ? 1 : 0;
    return { "=": cmp === 0, "<>": cmp !== 0, "<": cmp < 0, ">": cmp > 0, "<=": cmp <= 0, ">=": cmp >= 0 }[op];
  }
  _fn(n, tab, key) {
    const ev = (a) => this._eval(a, tab, key);
    const sc = (a) => scalar(ev(a));
    const args = n.args;
    switch (n.name) { // functions that only evaluate the branch they need
      case "IF": { const c = sc(args[0]); if (isErr(c)) throw c; return bool(c) ? (args[1] ? ev(args[1]) : true) : (args[2] ? ev(args[2]) : false); }
      case "IFS": for (let i = 0; i + 1 < args.length; i += 2) { if (bool(sc(args[i]))) return ev(args[i + 1]); } throw ERR(E_NA);
      case "IFERROR": { try { const v = sc(args[0]); if (isErr(v)) return ev(args[1]); return ev(args[0]); } catch (e) { if (isErr(e)) return ev(args[1]); throw e; } }
      case "IFNA": { try { const v = sc(args[0]); if (isErr(v) && v.code === E_NA) return ev(args[1]); return v; } catch (e) { if (isErr(e) && e.code === E_NA) return ev(args[1]); throw e; } }
      case "SWITCH": {
        const v = sc(args[0]);
        for (let i = 1; i + 1 < args.length; i += 2) if (this._bin("=", v, sc(args[i]))) return ev(args[i + 1]);
        if (args.length % 2 === 0) return ev(args[args.length - 1]);
        throw ERR(E_NA);
      }
      case "AND": { const vals = args.flatMap((a) => { const v = ev(a); return isRange(v) ? v.flat().filter((x) => x != null && x !== "") : [v]; }); return vals.every((x) => bool(x)); }
      case "OR": { const vals = args.flatMap((a) => { const v = ev(a); return isRange(v) ? v.flat().filter((x) => x != null && x !== "") : [v]; }); return vals.some((x) => bool(x)); }
      case "ISERROR": case "ISNA": case "ISBLANK": case "ISNUMBER": case "ISTEXT": {
        let v; try { v = sc(args[0]); } catch (e) { if (!isErr(e)) throw e; v = e; }
        return FUNCS[n.name]([v]);
      }
    }
    const f = FUNCS[n.name];
    if (!f) throw ERR(E_NAME);
    return f(args.map((a) => { const v = ev(a); if (isErr(v)) throw v; return v; }));
  }
}

/** Shift relative references in a formula when it is copied from (dr, dc) away; $-anchored parts stay put. */
export function shiftFormula(src, dr, dc) {
  if (!src || src[0] !== "=") return src;
  return src.replace(/("(?:[^"]|"")*")|(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?![\w(!])/g, (m, s, d1, col, d2, row) => {
    if (s) return s;
    const c = d1 ? col : numToCol(Math.max(1, colToNum(col) + dc));
    const r = d2 ? row : String(Math.max(1, +row + dr));
    return d1 + c + d2 + r;
  });
}
