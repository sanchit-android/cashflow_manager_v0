// Data tab tools (SHEETS-RIBBON-PLAN P3): current region, Text to Columns, duplicates. Pure: no DOM.
//
// Secret cells never leak through these tools: they are never split, never counted as a duplicate of anything,
// and never highlighted (a highlight would tell you two hidden values are equal).
import { addr, shiftFormula } from "./formula.js";

const rawOf = (cell) => (cell && typeof cell === "object" ? cell.v : cell);
const isSecret = (cell) => !!(cell && typeof cell === "object" && cell.s);
const filled = (cells, c, r) => { const x = cells[addr(c, r)]; return x != null && rawOf(x) !== "" && rawOf(x) != null; };

/**
 * Excel's "current region": the block of data around (c, r), bounded by empty rows and columns.
 * Returns { ca, cb, ra, rb }, or null when the cell and its neighbours are all empty.
 */
export function currentRegion(cells, c, r) {
  let ca = c, cb = c, ra = r, rb = r;
  const rowHas = (rr, c1, c2) => { if (rr < 1) return false; for (let cc = Math.max(1, c1); cc <= c2; cc++) if (filled(cells, cc, rr)) return true; return false; };
  const colHas = (cc, r1, r2) => { if (cc < 1) return false; for (let rr = Math.max(1, r1); rr <= r2; rr++) if (filled(cells, cc, rr)) return true; return false; };
  for (let grew = true, n = 0; grew && n < 100000; n++) {
    grew = false;
    if (rowHas(ra - 1, ca - 1, cb + 1)) { ra--; grew = true; }
    if (rowHas(rb + 1, ca - 1, cb + 1)) { rb++; grew = true; }
    if (colHas(ca - 1, ra - 1, rb + 1)) { ca--; grew = true; }
    if (colHas(cb + 1, ra - 1, rb + 1)) { cb++; grew = true; }
  }
  if (ca === cb && ra === rb && !filled(cells, c, r)) return null;
  return { ca, cb, ra, rb };
}

// ---------- Text to Columns ----------
/**
 * Split one line. opts: { delims: string of delimiter characters, consecutive: treat runs as one, quote: '"' or "" }
 * or { fixed: [break positions, ascending] }. Pieces are trimmed.
 */
export function splitText(text, opts) {
  const s = String(text ?? "");
  if (opts.fixed) {
    const cuts = [...new Set(opts.fixed.filter((p) => p > 0 && p < s.length))].sort((a, b) => a - b);
    const out = []; let at = 0;
    for (const p of cuts) { out.push(s.slice(at, p)); at = p; }
    out.push(s.slice(at));
    return out.map((x) => x.trim());
  }
  const delims = opts.delims || "", q = opts.quote ?? '"';
  if (!delims) return [s.trim()];
  const out = []; let cur = "", inQ = false, lastDelim = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q && ch === q) {
      if (inQ && s[i + 1] === q) { cur += q; i++; } else inQ = !inQ;
      lastDelim = false; continue;
    }
    if (!inQ && delims.includes(ch)) {
      if (opts.consecutive && lastDelim) continue;
      out.push(cur); cur = ""; lastDelim = true; continue;
    }
    cur += ch; lastDelim = false;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

/**
 * The writes for Text to Columns on column c, rows ra..rb: each text cell is split into itself and the cells
 * to its right. Returns { writes: [{ a, raw }], overwrite: how many non-empty cells get replaced,
 * secret: secret cells skipped, formulas: formula cells skipped, maxParts }.
 */
export function textToColumns(cells, c, ra, rb, opts, skipRow) {
  const writes = [];
  let overwrite = 0, secret = 0, formulas = 0, maxParts = 0;
  for (let r = ra; r <= rb; r++) {
    if (skipRow && skipRow(r)) continue;
    const cell = cells[addr(c, r)], raw = rawOf(cell);
    if (raw == null || raw === "") continue;
    if (isSecret(cell)) { secret++; continue; }
    const str = String(raw);
    if (str.startsWith("=")) { formulas++; continue; }
    const parts = splitText(str, opts);
    maxParts = Math.max(maxParts, parts.length);
    parts.forEach((p, i) => {
      const a = addr(c + i, r);
      if (i > 0 && filled(cells, c + i, r)) overwrite++;
      // A piece that starts with "=" would turn into a formula: keep it as text with a leading space.
      writes.push({ a, raw: p.startsWith("=") ? " " + p : p });
    });
  }
  return { writes, overwrite, secret, formulas, maxParts };
}

// ---------- duplicates ----------
const norm = (t) => String(t ?? "").trim().toLowerCase(); // Excel compares duplicates ignoring case

/**
 * Highlight Duplicates: the addresses in range whose shown value appears more than once in the range.
 * text(c, r) gives the shown text; blanks and secret cells are left out.
 */
export function duplicateCells(cells, range, text) {
  const seen = new Map();
  for (let r = range.ra; r <= range.rb; r++) for (let c = range.ca; c <= range.cb; c++) {
    const cell = cells[addr(c, r)];
    if (cell == null || isSecret(cell)) continue;
    const k = norm(text(c, r)); if (!k) continue;
    const a = addr(c, r);
    seen.has(k) ? seen.get(k).push(a) : seen.set(k, [a]);
  }
  const out = new Set();
  for (const list of seen.values()) if (list.length > 1) list.forEach((a) => out.add(a));
  return out;
}

/**
 * Remove Duplicates: inside range (cols ca..cb, rows ra..rb; the first row is a header when header=true), keep the
 * first row for each key (the shown values in keyCols) and move the kept rows up; the freed rows at the bottom are
 * cleared. Only the range's own columns move, like Excel. A row whose key includes a secret cell is always kept.
 * Returns { changes: [{ a, before, after }], removed, kept }.
 */
export function removeDuplicates(cells, range, keyCols, header, text) {
  const { ca, cb, rb } = range, ra = range.ra + (header ? 1 : 0);
  const keep = [], seen = new Set();
  let removed = 0;
  for (let r = ra; r <= rb; r++) {
    if (keyCols.some((c) => isSecret(cells[addr(c, r)]))) { keep.push(r); continue; }
    const k = JSON.stringify(keyCols.map((c) => norm(text(c, r))));
    if (seen.has(k)) { removed++; continue; }
    seen.add(k); keep.push(r);
  }
  if (!removed) return { changes: [], removed: 0, kept: keep.length };
  const changes = [];
  for (let i = 0, to = ra; to <= rb; i++, to++) {
    const from = keep[i];
    for (let c = ca; c <= cb; c++) {
      const a = addr(c, to), before = cells[a];
      let after;
      if (from != null) {
        after = cells[addr(c, from)];
        const raw = rawOf(after);
        if (from !== to && typeof raw === "string" && raw.startsWith("=")) { const moved = shiftFormula(raw, to - from, 0); after = typeof after === "object" ? { ...after, v: moved } : moved; }
      }
      if (JSON.stringify(before ?? null) !== JSON.stringify(after ?? null)) changes.push({ a, before, after });
    }
  }
  return { changes, removed, kept: keep.length };
}
