// Pure helpers for Home-tab editing commands (SHEETS-RIBBON-PLAN.md, P2). No DOM: tested in tests/sheets.test.mjs.
import { addr, parseAddr, numToCol, colToNum, shiftFormula, toSerial } from "./formula.js";

const rawOf = (cell) => (cell && typeof cell === "object" ? cell.v : cell);

/** A cell object keeps its formatting if it has any property besides the value. */
export const hasFmt = (o) => !!o && typeof o === "object" && Object.keys(o).some((k) => k !== "v" && o[k] != null && o[k] !== "" && o[k] !== 0);

/** Normalise a cell after formatting changes: a bare value when no formatting is left, undefined when empty. */
export function tidy(base) {
  if (hasFmt(base)) return base;
  const v = base && typeof base === "object" ? base.v : base;
  return v === "" || v == null ? undefined : v;
}

/** Remove formatting but keep the value and the secret flag (privacy is not a format). */
export function clearFormat(cell) {
  if (!cell || typeof cell !== "object") return cell;
  return tidy(cell.s ? { v: cell.v, s: cell.s } : { v: cell.v });
}

/** Remove the value but keep the formatting (and secret flag). */
export function clearContent(cell) {
  if (!cell || typeof cell !== "object") return undefined;
  return tidy({ ...cell, v: "" });
}

const copyCell = (src, dr, dc) => {
  if (src == null) return undefined;
  const raw = rawOf(src), v = typeof raw === "string" ? shiftFormula(raw, dr, dc) : raw;
  return src && typeof src === "object" ? { ...src, v } : v;
};

/**
 * Ctrl+D / Ctrl+R. dir "down": the top row of the range is copied into the rows under it; with a single-row
 * range the row above is copied in. "right" works the same with columns. Formulas shift; formats and the
 * secret flag travel with the cell, so a secret's value never lands in a plain cell.
 */
export function fillChanges(cells, { ca, cb, ra, rb }, dir) {
  const ch = [];
  if (dir === "down") {
    const src = rb > ra ? ra : ra - 1; if (src < 1) return ch;
    for (let c = ca; c <= cb; c++) for (let r = src + 1; r <= rb; r++) {
      const a = addr(c, r); ch.push({ a, before: cells[a], after: copyCell(cells[addr(c, src)], r - src, 0) });
    }
  } else {
    const src = cb > ca ? ca : ca - 1; if (src < 1) return ch;
    for (let r = ra; r <= rb; r++) for (let c = src + 1; c <= cb; c++) {
      const a = addr(c, r); ch.push({ a, before: cells[a], after: copyCell(cells[addr(src, r)], 0, c - src) });
    }
  }
  return ch;
}

/**
 * AutoSum target for a single cell: the run of numbers directly above it, else directly left of it.
 * value(c, r) returns the computed value. Returns "B2:B9" or null.
 */
export function autoSumRange(value, c, r) {
  let k = r - 1; while (k >= 1 && typeof value(c, k) === "number") k--;
  if (k < r - 1) return `${addr(c, k + 1)}:${addr(c, r - 1)}`;
  k = c - 1; while (k >= 1 && typeof value(k, r) === "number") k--;
  if (k < c - 1) return `${addr(k + 1, r)}:${addr(c - 1, r)}`;
  return null;
}

/**
 * AutoSum over a selection: a multi-row range gets a total under each column; a single row gets one at its right end.
 * Returns [{ a, formula }].
 */
export function autoSumCells({ ca, cb, ra, rb }, fn = "SUM") {
  const out = [];
  if (rb > ra) for (let c = ca; c <= cb; c++) out.push({ a: addr(c, rb + 1), formula: `=${fn}(${addr(c, ra)}:${addr(c, rb)})` });
  else out.push({ a: addr(cb + 1, ra), formula: `=${fn}(${addr(ca, ra)}:${addr(cb, ra)})` });
  return out;
}

/** Rows of a tab-separated block, flipped rows ↔ columns. */
export const transpose = (rows) => {
  const w = Math.max(...rows.map((r) => r.length));
  return Array.from({ length: w }, (_, j) => rows.map((r) => r[j] ?? ""));
};

/** Step a number of decimals (null = automatic) up or down, clamped 0–8. Auto counts as 2. */
export const stepDecimals = (dp, d) => Math.max(0, Math.min(8, (dp == null ? 2 : dp) + d));

export const FONT_SIZES = [9, 10, 11, 12, 14, 16, 18];
/** Next font size up/down from the list (default 11). */
export const stepFontSize = (fs, d) => {
  const cur = fs || 11, i = FONT_SIZES.findIndex((x) => x >= cur);
  const at = i < 0 ? FONT_SIZES.length - 1 : FONT_SIZES[i] === cur ? i : d > 0 ? i - 1 : i;
  return FONT_SIZES[Math.max(0, Math.min(FONT_SIZES.length - 1, at + d))];
};

// ---------- insert / delete rows and columns ----------

const unquote = (p) => (p[0] === "'" ? p.slice(1, -2).replace(/''/g, "'") : p.slice(0, -1));
/** Where index i goes: a number, or null when it was deleted. */
const moveIdx = (i, { at, n, del }) => (del ? (i < at ? i : i >= at + n ? i - n : null) : i >= at ? i + n : i);

/**
 * Rewrite a formula's references after rows (axis "r") or columns (axis "c") are inserted or deleted.
 * op = { axis, at, n, del, hits(sheetName|null) → true when a reference points at the edited tab }.
 * Like Excel: absolute refs move too; a deleted single ref becomes #REF!; a range shrinks, or becomes #REF! when all of it goes.
 */
export function adjustRefs(src, op) {
  if (typeof src !== "string" || src[0] !== "=") return src;
  const re = /("(?:[^"]|"")*")|(?<![\w$.])((?:'(?:[^']|'')*'|[A-Za-z_][\w.]*)!)?(?:(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?::(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7}))?|(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3}))(?![\w(!])/g;
  return src.replace(re, (m, str, sh, d1, c1, d2, r1, d3, c2, d4, r2, e1, k1, e2, k2) => {
    if (str) return str;
    if (!op.hits(sh ? unquote(sh) : null)) return m;
    const pre = sh || "";
    if (k1) { // whole columns A:C
      if (op.axis !== "c") return m;
      const span = moveSpan(colToNum(k1), colToNum(k2), op);
      return span ? `${pre}${e1}${numToCol(span[0])}:${e2}${numToCol(span[1])}` : "#REF!";
    }
    const a = { c: colToNum(c1), r: +r1 };
    if (!c2) {
      const v = moveIdx(a[op.axis], op);
      if (v == null) return "#REF!";
      a[op.axis] = v; return `${pre}${d1}${numToCol(a.c)}${d2}${a.r}`;
    }
    const b = { c: colToNum(c2), r: +r2 };
    const span = moveSpan(a[op.axis], b[op.axis], op);
    if (!span) return "#REF!";
    [a[op.axis], b[op.axis]] = span;
    return `${pre}${d1}${numToCol(a.c)}${d2}${a.r}:${d3}${numToCol(b.c)}${d4}${b.r}`;
  });
}
function moveSpan(x, y, op) {
  let lo = Math.min(x, y), hi = Math.max(x, y);
  if (!op.del) return [moveIdx(lo, op), moveIdx(hi, op)];
  const { at, n } = op;
  if (lo >= at && hi < at + n) return null;
  lo = lo < at ? lo : lo >= at + n ? lo - n : at;
  hi = hi < at ? hi : hi >= at + n ? hi - n : at - 1;
  return [lo, hi];
}

/** Move a tab's cells for an insert/delete. rewrite(raw) fixes formulas. Returns the new cells map. */
export function shiftCells(cells, op, rewrite = (x) => x) {
  const out = {};
  for (const [a, cell] of Object.entries(cells)) {
    const p = parseAddr(a); if (!p) continue;
    const v = moveIdx(p[op.axis], op); if (v == null) continue;
    p[op.axis] = v;
    const raw = rawOf(cell), nr = rewrite(raw);
    out[addr(p.c, p.r)] = nr === raw ? cell : cell && typeof cell === "object" ? { ...cell, v: nr } : nr;
  }
  return out;
}

/** Re-key an object keyed by column number (widths, filter) for a column insert/delete. */
export function shiftKeys(obj, op) {
  if (!obj) return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) { const n = moveIdx(+k, op); if (n != null) out[n] = v; }
  return Object.keys(out).length ? out : undefined;
}

// ---------- hide / unhide rows and columns ----------
// tab.hideRows / tab.hideCols: sorted row / column numbers hidden by hand (separate from filters).
const sortedUniq = (xs) => [...new Set(xs)].filter((x) => Number.isInteger(x) && x > 0).sort((p, q) => p - q);
/** Hide (on) or show (!on) every index from a to b. Returns the new list, or undefined when empty. */
export function hideSpan(list, a, b, on) {
  const lo = Math.min(a, b), hi = Math.max(a, b), set = new Set(list || []);
  for (let i = lo; i <= hi; i++) on ? set.add(i) : set.delete(i);
  const out = sortedUniq([...set]);
  return out.length ? out : undefined;
}
/**
 * Unhide like Excel: the hidden indexes inside a..b. When there are none (you can't select a hidden
 * row, so a one-row selection usually sits next to them), the hidden block just before a and just after b.
 * Returns { list, shown: [indexes made visible] }.
 */
export function unhideNear(list, a, b) {
  const lo = Math.min(a, b), hi = Math.max(a, b), set = new Set(list || []);
  let shown = [...set].filter((i) => i >= lo && i <= hi);
  if (!shown.length) {
    for (let i = lo - 1; set.has(i); i--) shown.push(i);
    for (let i = hi + 1; set.has(i); i++) shown.push(i);
  }
  for (const i of shown) set.delete(i);
  const out = sortedUniq([...set]);
  return { list: out.length ? out : undefined, shown: sortedUniq(shown) };
}
/** Move a hidden list through a row/column insert or delete (deleted indexes drop out). */
export function shiftList(list, op) {
  if (!list || !list.length) return list;
  const out = sortedUniq(list.map((i) => moveIdx(i, op)).filter((i) => i != null));
  return out.length ? out : undefined;
}
/** Sorted union of two sorted lists (filtered rows + rows hidden by hand). */
export function unionSorted(a, b) {
  if (!b || !b.length) return a || [];
  if (!a || !a.length) return [...b];
  return sortedUniq([...a, ...b]);
}
/** AutoFit: the width for a column whose shown texts measure as `widths` px (cell padding included), clamped like a drag-resize. */
export const fitWidth = (widths, min = 40, max = 600) => Math.max(min, Math.min(max, Math.ceil(Math.max(0, ...widths) + 14)));

// ---------- font family (Home › Font) ----------
// cell.ff is a key, never free text, so a cell can't inject CSS. "" = the app font.
export const FONT_STACKS = {
  arial: 'Arial, Helvetica, sans-serif',
  calibri: 'Calibri, Carlito, "Segoe UI", sans-serif',
  georgia: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "Cascadia Mono", Consolas, monospace',
};
export const fontStack = (ff) => FONT_STACKS[ff] || "";

// ---------- borders (Home › Font › Borders) ----------
// cell.bd = { b, r, t, l } with 1 (thin) or 2 (thick). Each cell owns its bottom and right edges, so a shared edge
// is stored once: a top edge is the bottom of the cell above, a left edge the right of the cell to the left.
// Only cells in row 1 / column A store t / l (nothing sits above / left of them).
export const BORDER_KINDS = ["all", "outside", "thickOutside", "bottom", "top", "left", "right", "thickBottom", "topBottom", "none"];
/** The changes [{ a, before, after }] that draw border `kind` around / inside range. */
export function borderChanges(cells, range, kind) {
  const { ca, cb, ra, rb } = range, next = new Map();
  const get = (c, r) => { const a = addr(c, r); if (!next.has(a)) next.set(a, cells[a]); return next.get(a); };
  const edit = (c, r, fn) => {
    if (c < 1 || r < 1) return;
    const before = get(c, r), base = before && typeof before === "object" ? { ...before } : before == null ? {} : { v: before };
    const bd = { ...(base.bd || {}) }; fn(bd);
    for (const k of Object.keys(bd)) if (!bd[k]) delete bd[k];
    if (Object.keys(bd).length) base.bd = bd; else delete base.bd;
    next.set(addr(c, r), tidy(base));
  };
  const top = (w) => { for (let c = ca; c <= cb; c++) ra === 1 ? edit(c, 1, (x) => (x.t = w)) : edit(c, ra - 1, (x) => (x.b = w)); };
  const left = (w) => { for (let r = ra; r <= rb; r++) ca === 1 ? edit(1, r, (x) => (x.l = w)) : edit(ca - 1, r, (x) => (x.r = w)); };
  const bottom = (w) => { for (let c = ca; c <= cb; c++) edit(c, rb, (x) => (x.b = w)); };
  const right = (w) => { for (let r = ra; r <= rb; r++) edit(cb, r, (x) => (x.r = w)); };
  switch (kind) {
    case "all": top(1); left(1); for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) edit(c, r, (x) => { x.b = 1; x.r = 1; }); break;
    case "outside": top(1); left(1); bottom(1); right(1); break;
    case "thickOutside": top(2); left(2); bottom(2); right(2); break;
    case "bottom": bottom(1); break;
    case "thickBottom": bottom(2); break;
    case "top": top(1); break;
    case "left": left(1); break;
    case "right": right(1); break;
    case "topBottom": top(1); bottom(1); break;
    case "none": // the range's own edges and the edges it shares with the row above / column to the left
      for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) edit(c, r, (x) => { x.b = x.r = x.t = x.l = 0; });
      top(0); left(0); break;
    default: return [];
  }
  const out = [];
  for (const [a, after] of next) if (JSON.stringify(cells[a] ?? null) !== JSON.stringify(after ?? null)) out.push({ a, before: cells[a], after });
  return out;
}

// ---------- Format Conversion (Home › Number) ----------
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const yr = (y) => (y.length <= 2 ? (+y < 50 ? 2000 : 1900) + +y : +y);
const okDate = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate() && y >= 1900 && y <= 9999;
/** A text date as a date serial, day first like India: 05/12/2026, 5-12-26, 05.12.2026, 2026-12-05, 5 Dec 2026, 05-Dec-26. null if not a date. */
export function parseDateText(s) {
  const t = String(s ?? "").trim().replace(/,/g, " ").replace(/\s+/g, " ");
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (m) return okDate(+m[1], +m[2], +m[3]) ? toSerial(+m[1], +m[2], +m[3]) : null;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t);
  if (m) { const y = yr(m[3]); return okDate(y, +m[2], +m[1]) ? toSerial(y, +m[2], +m[1]) : null; }
  m = /^(\d{1,2})[ -]([A-Za-z]{3,9})[ -](\d{2}|\d{4})$/.exec(t);
  if (m) { const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, y = yr(m[3]); return mo && okDate(y, mo, +m[1]) ? toSerial(y, mo, +m[1]) : null; }
  return null;
}
/** A text amount as a number: currency signs and words, spaces, Indian commas, (450.00) and 450.00- for negatives. */
export function parseLooseNumber(s) {
  let t = String(s ?? "").replace(/[\u00a0\u202f\s]/g, "").replace(/^(rs\.?|inr|usd|eur|gbp)/i, "").replace(/(rs\.?|inr)$/i, "");
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (/-$/.test(t) && !/^-/.test(t)) { neg = true; t = t.slice(0, -1); }
  t = t.replace(/[₹$€£]/g, "");
  if (/^-/.test(t)) { neg = !neg; t = t.slice(1); }
  t = t.replace(/[₹$€£]/g, "");
  if (!/^(\d{1,3}(,\d{2,3})*|\d+)(\.\d+)?%?$|^\.\d+%?$/.test(t)) return null;
  const pct = t.endsWith("%"), n = parseFloat(t.replace(/[,%]/g, ""));
  if (!isFinite(n)) return null;
  const v = (pct ? n / 100 : n) * (neg ? -1 : 1);
  return Object.is(v, -0) ? 0 : v;
}
/** Text → number for one cell: the new cell, or null when it isn't text that looks like a number or a date. */
export function convertToNumber(cell) {
  const o = cell && typeof cell === "object" ? cell : { v: cell }, raw = o.v;
  if (raw == null || raw === "" || typeof raw !== "string" || raw.startsWith("=")) return null;
  const d = parseDateText(raw);
  if (d != null) return tidy({ ...o, v: String(d), f: o.f && o.f !== "text" ? o.f : "date" });
  const n = parseLooseNumber(raw);
  if (n == null) return null;
  const next = { ...o, v: String(n) }; if (next.f === "text") delete next.f;
  return JSON.stringify(tidy(next)) === JSON.stringify(cell) ? null : tidy(next);
}
/** Number → text for one cell (Text format, so the raw text is never read as a number). shown = the cell's displayed text, used for dates. */
export function convertToText(cell, value, shown) {
  const o = cell && typeof cell === "object" ? cell : { v: cell }, raw = o.v;
  if (typeof value !== "number" || typeof raw !== "string" || raw.startsWith("=")) return null;
  return { ...o, v: o.f === "date" ? shown : raw, f: "text" };
}

// ---------- zoom (View › Zoom) ----------
export const ZOOM_MIN = 0.5, ZOOM_MAX = 2;
export const ZOOM_STEPS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2];
/** Clamp to 50–200% and round to a whole percent. */
export const clampZoom = (z) => Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number.isFinite(z) ? z : 1)) * 100) / 100;
/** The next preset up (dir 1) or down (-1) from z, for the − / + buttons. */
export const zoomStep = (z, dir) => (dir > 0 ? ZOOM_STEPS.find((s) => s > z + 0.001) ?? ZOOM_MAX : [...ZOOM_STEPS].reverse().find((s) => s < z - 0.001) ?? ZOOM_MIN);
/** Zoom to Selection: the largest zoom at which a w×h layout box fits a viewW×viewH window, rounded down to 5%. */
export const fitZoom = (w, h, viewW, viewH) => clampZoom(Math.floor(Math.min(viewW / Math.max(1, w), viewH / Math.max(1, h)) * 20) / 20);

// ---------- find / replace ----------
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A RegExp for the query: whole = the entire cell must match. */
export const findRegex = (q, { matchCase, whole } = {}, global = false) =>
  new RegExp(whole ? `^${escRe(q)}$` : escRe(q), (matchCase ? "" : "i") + (global ? "g" : ""));

/**
 * Cells matching q, in reading order (row by row). text(a, cell) gives what to search (shown value or formula).
 * Secret cells are never searched.
 */
export function findMatches(cells, q, opts, text) {
  if (!q) return [];
  const re = findRegex(q, opts), out = [];
  for (const [a, cell] of Object.entries(cells)) {
    if (cell && typeof cell === "object" && cell.s) continue;
    const t = text(a, cell);
    if (t != null && t !== "" && re.test(String(t))) out.push(a);
  }
  return out.map((a) => [a, parseAddr(a)]).sort((x, y) => x[1].r - y[1].r || x[1].c - y[1].c).map((x) => x[0]);
}

/** Replace q with rep inside a raw cell value (string). */
export const replaceText = (raw, q, rep, opts) => String(raw).replace(findRegex(q, opts, true), () => rep);
