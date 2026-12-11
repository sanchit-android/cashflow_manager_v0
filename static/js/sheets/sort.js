// Sort a block of rows by one column, the way Excel does: numbers before text, text A→Z ignoring case,
// blanks always last. Whole rows move together, and relative references in moved formulas shift with them.
//
//   const changes = sortChanges(cells, { ca, cb, ra, rb }, keyCol, "asc" | "desc", (a) => computedValue);
//   // → [{ a, before, after }] ready for the grid's apply()
// Pass skip(r) → true for rows hidden by a filter: they stay where they are, and the visible rows are
// reordered among the visible slots only (as Excel does).
import { addr, isErr, shiftFormula } from "./formula.js";

const rawOf = (cell) => (cell && typeof cell === "object" ? cell.v : cell);
const blank = (v) => v == null || v === "" || isErr(v);

function compare(x, y, dir) {
  const bx = blank(x), by = blank(y);
  if (bx || by) return bx === by ? 0 : bx ? 1 : -1; // blanks last in both directions
  const nx = typeof x === "number" || typeof x === "boolean", ny = typeof y === "number" || typeof y === "boolean";
  let d;
  if (nx && ny) d = Number(x) - Number(y);
  else if (nx !== ny) d = nx ? -1 : 1;
  else d = String(x).localeCompare(String(y), undefined, { sensitivity: "base", numeric: true });
  return dir === "desc" ? -d : d;
}

export function sortChanges(cells, range, keyCol, dir, valueOf, skip) {
  return sortByKeys(cells, range, [{ c: keyCol, dir }], valueOf, skip);
}

/** Custom sort (Data › Sort › Custom sort…): levels = [{ c, dir }], the first level wins, later ones break ties. */
export function sortByKeys(cells, range, levels, valueOf, skip) {
  const { ca, cb, ra, rb } = range;
  if (rb <= ra || !levels.length) return [];
  const rows = [];
  for (let r = ra; r <= rb; r++) if (!skip || !skip(r)) rows.push({ r, keys: levels.map((l) => valueOf(addr(l.c, r))) });
  if (rows.length < 2) return [];
  const slots = rows.map((x) => x.r);
  rows.sort((p, q) => { for (let i = 0; i < levels.length; i++) { const d = compare(p.keys[i], q.keys[i], levels[i].dir); if (d) return d; } return p.r - q.r; }); // stable
  const changes = [];
  rows.forEach((src, i) => {
    const to = slots[i];
    for (let c = ca; c <= cb; c++) {
      const a = addr(c, to), before = cells[a], from = cells[addr(c, src.r)];
      let after = from;
      if (src.r !== to && from != null) {
        const raw = rawOf(from);
        if (typeof raw === "string" && raw.startsWith("=")) {
          const moved = shiftFormula(raw, to - src.r, 0);
          after = typeof from === "object" ? { ...from, v: moved } : moved;
        }
      }
      changes.push({ a, before, after });
    }
  });
  return changes;
}

/** The used block of a tab: { maxR, maxC } (0 when empty). */
export function usedSize(cells) {
  let maxR = 0, maxC = 0;
  for (const a of Object.keys(cells)) {
    const m = /^([A-Z]+)(\d+)$/.exec(a); if (!m) continue;
    let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
    if (+m[2] > maxR) maxR = +m[2]; if (c > maxC) maxC = c;
  }
  return { maxR, maxC };
}
