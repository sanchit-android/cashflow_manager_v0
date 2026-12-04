// Filters: hide data rows (row 2 down; row 1 is the header) whose shown value in a filtered column is unticked.
//
//   tab.filter = { 3: { hide: ["Food", ""] } }   // column C: hide rows showing "Food" or blank
//   hiddenRows(tab.filter, maxR, text)  → sorted row numbers to hide; text(c, r) gives a cell's shown text
//   columnValues(c, maxR, text)         → [{ value, count }] for the filter list, blanks last
// Formulas still see hidden rows (like Excel's SUM); only the view skips them.

export function activeColumns(filter) {
  return Object.entries(filter || {}).filter(([, f]) => f && Array.isArray(f.hide) && f.hide.length).map(([c, f]) => [+c, new Set(f.hide)]);
}

export function hiddenRows(filter, maxR, text) {
  const cols = activeColumns(filter), out = [];
  if (!cols.length) return out;
  for (let r = 2; r <= maxR; r++) if (cols.some(([c, hide]) => hide.has(text(c, r)))) out.push(r);
  return out;
}

export function columnValues(c, maxR, text) {
  const counts = new Map();
  for (let r = 2; r <= maxR; r++) { const v = text(c, r); counts.set(v, (counts.get(v) || 0) + 1); }
  return [...counts].map(([value, count]) => ({ value, count }))
    .sort((a, b) => (a.value === "") - (b.value === "") || a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: "base" }));
}

// Row lookups over a sorted list of hidden rows, so the grid can lay out only the visible ones.
export function rowIndex(hidden, r) { // 0-based screen position of row r (r itself assumed visible)
  let lo = 0, hi = hidden.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (hidden[m] < r) lo = m + 1; else hi = m; }
  return r - 1 - lo;
}
export function rowAt(hidden, i) { // the visible row shown at screen position i
  let r = i + 1;
  for (const h of hidden) { if (h <= r) r++; else break; }
  return r;
}
