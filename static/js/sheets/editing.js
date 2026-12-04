// Pure helpers for Home-tab editing commands (SHEETS-RIBBON-PLAN.md, P2). No DOM: tested in tests/sheets.test.mjs.
import { addr, shiftFormula } from "./formula.js";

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
