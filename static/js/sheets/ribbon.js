// Excel-style ribbon for the Sheets editor. Data-driven: every Excel tab, group and button is listed here.
// A control is enabled only when index.js registers a handler for its id (see SHEETS-RIBBON-PLAN.md, rule 2).
// A tab or group with no enabled control is drawn disabled, never hidden.

const S = (inner) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const T = (txt, size = 13, extra = "") => `<text x="12" y="16.5" text-anchor="middle" font-size="${size}" font-family="inherit" fill="currentColor" stroke="none" ${extra}>${txt}</text>`;
const GRID = '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9.5h18M3 14.5h18M9 4v16M15 4v16"/>';

export const ICONS = {
  undo: S('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  redo: S('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
  print: S('<path d="M6 9V3h12v6M6 17H4v-7h16v7h-2"/><rect x="7" y="14" width="10" height="7"/>'),
  paste: S('<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M8 5H5v16h14V5h-3"/>'),
  cut: S('<circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M8 16L18 3M16 16L6 3"/>'),
  copy: S('<rect x="8" y="8" width="12" height="13" rx="1.5"/><path d="M16 8V4H4v13h4"/>'),
  painter: S('<rect x="4" y="3" width="13" height="5" rx="1"/><path d="M17 5.5h3v6h-9v3"/><rect x="9.5" y="14.5" width="3" height="6.5" rx="1"/>'),
  bold: S(T("B", 15, 'font-weight="800"')),
  italic: S(T("I", 15, 'font-style="italic" font-family="Georgia,serif"')),
  underline: S(T("U", 14) + '<path d="M7 21h10"/>'),
  strike: S(T("S", 14) + '<path d="M5 12h14"/>'),
  grow: S(T("A", 15) + '<path d="M18 6l2-2 2 2"/>'),
  shrink: S(T("A", 12) + '<path d="M18 4l2 2 2-2"/>'),
  borders: S('<rect x="4" y="4" width="16" height="16"/><path d="M12 4v16M4 12h16" stroke-dasharray="2 2"/>'),
  fill: S('<path d="M5 11l6-6 7 7-6 6z"/><path d="M19 15s2 2.5 2 3.5a2 2 0 0 1-4 0c0-1 2-3.5 2-3.5"/><path d="M3 22h18" stroke-width="3" style="stroke:var(--cbar,#E8B74A)"/>'),
  fontColor: S('<path d="M7 17l5-13 5 13M9 12h6"/><path d="M3 22h18" stroke-width="3" style="stroke:var(--cbar,#D9534F)"/>'),
  clear: S('<path d="M4 16l9-9 6 6-7 7H8z"/><path d="M14 21h6"/>'),
  alTop: S('<path d="M4 4h16M12 8v12M8 12l4-4 4 4"/>'),
  alMid: S('<path d="M4 12h16M12 3v6M12 15v6M9 6l3 3 3-3M9 18l3-3 3 3"/>'),
  alBottom: S('<path d="M4 20h16M12 4v12M8 12l4 4 4-4"/>'),
  alLeft: S('<path d="M4 5h16M4 10h10M4 15h16M4 20h10"/>'),
  alCenter: S('<path d="M4 5h16M7 10h10M4 15h16M7 20h10"/>'),
  alRight: S('<path d="M4 5h16M10 10h10M4 15h16M10 20h10"/>'),
  alJustify: S('<path d="M4 5h16M4 10h16M4 15h16M4 20h16"/>'),
  indentIn: S('<path d="M10 5h10M10 10h10M10 15h10M4 20h16M4 9l3 3-3 3"/>'),
  indentOut: S('<path d="M10 5h10M10 10h10M10 15h10M4 20h16M7 9l-3 3 3 3"/>'),
  orientation: S('<path d="M5 19L17 7M13 7h4v4"/>' + '<text x="7" y="12" font-size="7" fill="currentColor" stroke="none">ab</text>'),
  wrap: S('<path d="M4 6h16M4 12h13a3 3 0 0 1 0 6h-4M15 16l-2 2 2 2M4 18h5"/>'),
  merge: S('<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M9 12H5M7 10l-2 2 2 2M15 12h4M17 10l2 2-2 2"/>'),
  rupee: S(T("₹", 15)),
  pct: S(T("%", 14)),
  thousands: S(T("000", 9, 'font-weight="700"')),
  decUp: S(T(".0→", 9)),
  decDown: S(T("←.0", 9)),
  convert: S('<path d="M4 8h13l-3-3M20 16H7l3 3"/>'),
  rowsCols: S(GRID + '<path d="M19 1v6M16 4h6" stroke-width="2"/>'),
  sheets: S('<path d="M3 18h18M5 18V9h6v9M13 18v-6h6v6"/>'),
  insert: S(GRID + '<path d="M19 1v6M16 4h6" stroke-width="2"/>'),
  remove: S(GRID + '<path d="M16 2l5 5M21 2l-5 5" stroke-width="2"/>'),
  size: S('<path d="M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3M12 4v16"/>'),
  condFmt: S('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M6 8h10M6 12h6M6 16h12" stroke-width="2.5" stroke="#E8907A"/>'),
  tableStyle: S(GRID + '<rect x="3" y="4" width="18" height="5.5" fill="currentColor" opacity=".25" stroke="none"/>'),
  cellStyle: S('<rect x="3" y="5" width="18" height="14" rx="2"/>' + T("A", 10)),
  fillDown: S('<rect x="5" y="3" width="14" height="6" rx="1"/><path d="M12 11v10M8 17l4 4 4-4"/>'),
  sum: S('<path d="M18 5H6l7 7-7 7h12"/>'),
  sort: S('<path d="M7 4v16M4 17l3 3 3-3"/>' + '<text x="12" y="10" font-size="7.5" fill="currentColor" stroke="none" font-weight="700">A</text><text x="12" y="20" font-size="7.5" fill="currentColor" stroke="none" font-weight="700">Z</text>'),
  filter: S('<path d="M3 5h18l-7 8v6l-4 2v-8z"/>'),
  showAll: S('<path d="M3 5h18l-7 8v6l-4 2v-8z" opacity=".5"/><path d="M15 15l6 6M21 15l-6 6"/>'),
  reapply: S('<path d="M3 5h14l-6 7v5l-3 2v-7z"/><path d="M20 13a4 4 0 1 1-1.2-2.8M20 9v3h-3"/>'),
  freeze: S('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9.5h18M9 4v16" stroke-width="2.6"/>'),
  find: S('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l6 6"/>'),
  lock: S('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  pivot: S(GRID + '<path d="M17 17l-3-3" stroke-width="2"/>'),
  dupes: S('<rect x="3" y="3" width="11" height="11" rx="1.5" fill="#F5D6A0" fill-opacity=".6"/><rect x="10" y="10" width="11" height="11" rx="1.5" fill="#F5D6A0" fill-opacity=".6"/>'),
  manageDupes: S('<rect x="3" y="3" width="11" height="11" rx="1.5"/><rect x="10" y="10" width="11" height="11" rx="1.5"/><path d="M14 17h4"/>'),
  textCols: S('<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M12 5v14M6 12h3M15 12h3"/>'),
  validation: S('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M7 12l3 3 7-7"/>'),
  dropdown: S('<rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M15 6v12M16.5 11l1.5 1.5L19.5 11"/>'),
  consolidate: S('<path d="M4 4h6v6H4zM14 4h6v6h-6zM9 20h6v-6H9zM7 10v2h10v-2M12 12v2"/>'),
  subtotal: S(GRID + '<path d="M3 17h18" stroke-width="2.4"/>'),
  group: S('<path d="M6 4H4v16h2M10 7h10M10 12h10M10 17h10"/>'),
  ungroup: S('<path d="M6 4H4v6M4 14v6h2M10 7h10M10 12h10M10 17h10"/>'),
  detail: S('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 12h8M12 8v8"/>'),
  data: S('<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>'),
  refresh: S('<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>'),
  links: S('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  whatIf: S('<rect x="3" y="4" width="18" height="16" rx="1.5"/>' + T("?", 12)),
  ai: S('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z"/>'),
  normal: S(GRID),
  pageBreak: S('<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M4 12h16" stroke-dasharray="2 2"/>'),
  pageLayout: S('<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M8 7h8M8 11h8M8 15h5"/>'),
  eye: S('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  crosshair: S(GRID + '<rect x="9" y="4" width="6" height="16" fill="currentColor" opacity=".18" stroke="none"/><rect x="3" y="9.5" width="18" height="5" fill="currentColor" opacity=".18" stroke="none"/>'),
  fullscreen: S('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'),
  views: S('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9h18M8 4v5"/>'),
  zoom: S('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l6 6M8 10.5h5M10.5 8v5"/>'),
  hundred: S('<text x="12" y="15.5" text-anchor="middle" font-size="8" fill="currentColor" stroke="none" font-weight="700">1:1</text><rect x="3" y="5" width="18" height="14" rx="2"/>'),
  zoomSel: S('<rect x="3" y="3" width="10" height="10" stroke-dasharray="2 2"/><circle cx="15" cy="15" r="4"/><path d="M18 18l3 3"/>'),
  split: S('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M12 4v16M3 12h18"/>'),
  arrange: S('<rect x="3" y="4" width="8" height="16" rx="1"/><rect x="13" y="4" width="8" height="16" rx="1"/>'),
  newWindow: S('<rect x="3" y="7" width="14" height="14" rx="1.5"/><path d="M8 3h13v13"/>'),
  side: S('<rect x="3" y="5" width="8" height="14" rx="1"/><rect x="13" y="5" width="8" height="14" rx="1"/><path d="M7 9v6M17 9v6"/>'),
  chart: S('<path d="M4 20h16M7 17v-6M12 17V6M17 17v-9"/>'),
  picture: S('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>'),
  shapes: S('<circle cx="8" cy="8" r="4"/><rect x="12" y="12" width="8" height="8"/>'),
  textbox: S('<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M8 9h8M12 9v7"/>'),
  link: S('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  note: S('<path d="M4 4h16v12h-9l-5 4v-4H4z"/>'),
  symbol: S(T("Ω", 15)),
  checkbox: S('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>'),
  fx: S(T("fx", 13, 'font-style="italic" font-family="Georgia,serif"')),
  money: S(T("₹", 15)),
  logic: S(T("?", 15)),
  text: S(T("A", 14)),
  calendar: S('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  lookup: S('<circle cx="10" cy="10" r="5"/><path d="M14 14l6 6M8 10h4"/>'),
  math: S(T("θ", 14)),
  more: S('<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>'),
  name: S('<path d="M3 12l7-7h10v10l-7 7z"/><circle cx="15" cy="9" r="1.5"/>'),
  trace: S('<circle cx="5" cy="17" r="2"/><circle cx="19" cy="7" r="2"/><path d="M7 16L17 8M14 8h3v3"/>'),
  noArrows: S('<path d="M5 19L19 5M14 5h5v5M4 4l16 16" opacity=".8"/>'),
  showFx: S('<rect x="3" y="5" width="18" height="14" rx="1.5"/>' + T("=", 12)),
  errorCheck: S('<path d="M12 3l9 16H3z"/><path d="M12 9v5M12 17v.1"/>'),
  evaluate: S(T("(x)", 10)),
  calc: S('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M14 12h2M8 16h2M14 16h2"/>'),
  folder: S('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  rename: S('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  download: S('<path d="M12 4v11M7 10l5 5 5-5M4 20h16"/>'),
  upload: S('<path d="M12 20V9M7 14l5-5 5 5M4 4h16"/>'),
  history: S('<path d="M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 8v4l3 2"/>'),
  spell: S(T("abc", 9, 'font-weight="700"') + '<path d="M14 19l2 2 4-4"/>'),
  protect: S('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
  track: S('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 20h6"/>'),
  share: S('<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 11l7.6-4M8.2 13l7.6 4"/>'),
  margins: S('<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M4 7h16M4 17h16M8 3v18M16 3v18" stroke-dasharray="2 2"/>'),
  orient: S('<rect x="3" y="7" width="14" height="10" rx="1"/><rect x="8" y="3" width="8" height="11" rx="1" opacity=".5"/>'),
  paper: S('<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/>'),
  area: S('<rect x="3" y="4" width="18" height="16" rx="1.5" stroke-dasharray="3 2"/>'),
  titles: S(GRID + '<rect x="3" y="4" width="18" height="5.5" fill="currentColor" opacity=".25" stroke="none"/>'),
  scale: S('<path d="M4 9V4h5M20 15v5h-5M4 4l7 7M20 20l-7-7"/>'),
  theme: S('<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1.3" fill="currentColor"/><circle cx="12" cy="7" r="1.3" fill="currentColor"/><circle cx="16" cy="10" r="1.3" fill="currentColor"/>'),
  background: S('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 16l5-5 4 4 3-3 6 6"/>'),
  tools: S('<path d="M14 6a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3l9-9a4 4 0 0 0-2-2z"/>'),
};
const fallbackIcon = (label) => S(T(esc(label.trim()[0] || "·"), 12));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- the ribbon, as data ----------
// Item: { id, label, icon, size: "lg" | "sm" (default sm), menu: [{id,label} | {note}], state: cell key for toggles,
//         kind: "select" (with options) | "check" (with stateKey) }. Sizes "sm" stack 3 per column.
// Fill and font colour palettes: calm v2 pastels for fills, readable inks for text.
// Excel-style palettes: 10 theme colours with tints and shades, a row of standard colours, and our own soft pastels / inks.
const mix = (hex, to, t) => "#" + [0, 2, 4].map((i) => { const a = parseInt(hex.slice(i, i + 2), 16); return Math.round(a + (to - a) * t).toString(16).padStart(2, "0"); }).join("").toUpperCase();
const THEME = [["FFFFFF", "White"], ["000000", "Black"], ["E7E6E6", "Stone"], ["44546A", "Slate"], ["4472C4", "Blue"], ["ED7D31", "Orange"], ["A5A5A5", "Grey"], ["FFC000", "Gold"], ["5B9BD5", "Sky blue"], ["70AD47", "Green"]];
const STANDARD = [["#C00000", "Dark red"], ["#FF0000", "Red"], ["#FFA500", "Orange"], ["#FFFF00", "Yellow"], ["#92D050", "Light green"], ["#00B050", "Green"], ["#00B0F0", "Light blue"], ["#0070C0", "Blue"], ["#002060", "Dark blue"], ["#7030A0", "Purple"]];
// Rows of the theme block: [label suffix, (hex) => colour]. White and black get darker / lighter steps instead.
const TINTS = [["", null], ["lighter 80%", 0.8, 255], ["lighter 60%", 0.6, 255], ["lighter 40%", 0.4, 255], ["darker 25%", 0.25, 0], ["darker 50%", 0.5, 0]];
const themeRows = () => TINTS.map(([suf, t, to], row) => THEME.map(([h, l], col) => {
  if (!row) return ["#" + h, l];
  if (col === 0) { const d = [0.05, 0.15, 0.25, 0.35, 0.5][row - 1]; return [mix(h, 0, d), `${l}, darker ${d * 100}%`]; }
  if (col === 1) { const d = [0.5, 0.35, 0.25, 0.15, 0.05][row - 1]; return [mix(h, 255, d), `${l}, lighter ${d * 100}%`]; }
  return [mix(h, to, t), `${l}, ${suf}`];
}));
const SOFT_FILLS = [["#FFF4CC", "Butter"], ["#E3F4E8", "Mint"], ["#E2EEFB", "Sky"], ["#F3E8FB", "Lilac"], ["#FDE6E3", "Blush"], ["#F1EFEA", "Stone (soft)"]];
const INKS = [["#C0392B", "Ink red"], ["#1E7B4A", "Ink green"], ["#2463AE", "Ink blue"], ["#B26A00", "Ink amber"], ["#6B4FA0", "Ink purple"], ["#6B6B6B", "Ink grey"]];
// Palette sections: [title, rows of [hex, label]].
export const FILL_PALETTE = [["Theme colours", themeRows()], ["Standard colours", [STANDARD]], ["Soft", [SOFT_FILLS]]];
export const FONT_PALETTE = [["Theme colours", themeRows()], ["Standard colours", [STANDARD]], ["Inks", [INKS]]];
const flat = (pal) => { const seen = new Set(), out = []; for (const [, rows] of pal) for (const row of rows) for (const [v, l] of row) if (!seen.has(v)) { seen.add(v); out.push([v, l]); } return out; };
export const FILL_COLORS = [["", "No fill"], ...flat(FILL_PALETTE)];
export const FONT_COLORS = [["", "Automatic"], ...flat(FONT_PALETTE)];
const swatches = (pre, list) => list.map(([v, l]) => ({ id: `${pre}.${v ? v.slice(1) : "none"}`, label: l, swatch: v || null }));
const NUM_FORMATS = [["", "General"], ["num", "Number (1,000)"], ["inr", "Currency ₹"], ["usd", "Currency $"], ["pct", "Percent"], ["date", "Date"], ["text", "Text"]];

export const RIBBON = [
  { id: "file", label: "File", groups: [
    { label: "Workbook", items: [
      { id: "file.open", label: "All workbooks", icon: "folder", size: "lg" },
      { id: "file.rename", label: "Rename", icon: "rename", size: "lg" },
      { id: "file.copy", label: "Make a copy", icon: "copy", size: "lg" },
    ] },
    { label: "Import & export", items: [
      { id: "file.import", label: "Import", icon: "upload", size: "lg" },
      { id: "file.export", label: "Export", icon: "download", size: "lg", menu: [{ id: "file.export.xlsx", label: "Excel (.xlsx), all tabs" }, { id: "file.export.csv", label: "CSV, this tab" }, { id: "file.export.pdf", label: "PDF" }] },
    ] },
    { label: "Print", items: [
      { id: "file.print", label: "Print", icon: "print", size: "lg" },
      { id: "file.preview", label: "Print preview", icon: "pageLayout", size: "lg" },
    ] },
    { label: "History", items: [{ id: "file.history", label: "Version history", icon: "history", size: "lg" }] },
  ] },
  { id: "home", label: "Home", groups: [
    { label: "Clipboard", items: [
      { id: "home.paste", label: "Paste", icon: "paste", size: "lg", menu: [{ id: "home.paste.all", label: "Paste" }, { id: "home.paste.values", label: "Values only" }, { id: "home.paste.formulas", label: "Formulas only" }, { id: "home.paste.formats", label: "Formats only" }, { id: "home.paste.transpose", label: "Transpose" }] },
      { id: "home.cut", label: "Cut", icon: "cut" },
      { id: "home.copy", label: "Copy", icon: "copy" },
      { id: "home.painter", label: "Format Painter", icon: "painter" },
    ] },
    { label: "Font", items: [
      { id: "home.font", label: "Font", kind: "select", width: 120, options: [["", "Nunito"], ["arial", "Arial"], ["calibri", "Calibri"], ["georgia", "Georgia"], ["mono", "Monospace"]], state: "ff" },
      { id: "home.size", label: "Font size", kind: "select", width: 56, options: [["9", "9"], ["10", "10"], ["", "11"], ["12", "12"], ["14", "14"], ["16", "16"], ["18", "18"]], state: "fs" },
      { id: "home.grow", label: "Increase font size", icon: "grow", iconOnly: true },
      { id: "home.shrink", label: "Decrease font size", icon: "shrink", iconOnly: true },
      { br: true },
      { id: "home.bold", label: "Bold (Ctrl+B)", icon: "bold", iconOnly: true, state: "b" },
      { id: "home.italic", label: "Italic (Ctrl+I)", icon: "italic", iconOnly: true, state: "i" },
      { id: "home.underline", label: "Underline (Ctrl+U)", icon: "underline", iconOnly: true, state: "u" },
      { id: "home.strike", label: "Strikethrough (Ctrl+5)", icon: "strike", iconOnly: true, state: "x" },
      { id: "home.borders", label: "Borders", icon: "borders", iconOnly: true, menu: [{ id: "home.borders.bottom", label: "Bottom border" }, { id: "home.borders.top", label: "Top border" }, { id: "home.borders.left", label: "Left border" }, { id: "home.borders.right", label: "Right border" }, { id: "home.borders.none", label: "No border" }, { id: "home.borders.all", label: "All borders" }, { id: "home.borders.outside", label: "Outside borders" }, { id: "home.borders.thickOutside", label: "Thick outside borders" }, { id: "home.borders.thickBottom", label: "Thick bottom border" }, { id: "home.borders.topBottom", label: "Top and bottom border" }] },
      { id: "home.fill", label: "Fill colour", icon: "fill", iconOnly: true, menu: swatches("home.fill", FILL_COLORS), palette: { key: "bg", list: FILL_PALETTE, none: "No fill" } },
      { id: "home.color", label: "Font colour", icon: "fontColor", iconOnly: true, menu: swatches("home.color", FONT_COLORS), palette: { key: "fc", list: FONT_PALETTE, none: "Automatic" } },
      { id: "home.clear", label: "Clear", icon: "clear", iconOnly: true, menu: [{ id: "home.clear.all", label: "Clear all" }, { id: "home.clear.formats", label: "Clear formats" }, { id: "home.clear.contents", label: "Clear contents" }] },
    ] },
    { label: "Alignment", items: [
      { id: "home.alTop", label: "Top align", icon: "alTop", iconOnly: true },
      { id: "home.alMid", label: "Middle align", icon: "alMid", iconOnly: true },
      { id: "home.alBottom", label: "Bottom align", icon: "alBottom", iconOnly: true },
      { id: "home.indentOut", label: "Decrease indent", icon: "indentOut", iconOnly: true },
      { id: "home.indentIn", label: "Increase indent", icon: "indentIn", iconOnly: true },
      { br: true },
      { id: "home.alLeft", label: "Align left", icon: "alLeft", iconOnly: true, state: "al", stateVal: "l" },
      { id: "home.alCenter", label: "Centre", icon: "alCenter", iconOnly: true, state: "al", stateVal: "c" },
      { id: "home.alRight", label: "Align right", icon: "alRight", iconOnly: true, state: "al", stateVal: "r" },
      { id: "home.alJustify", label: "Justify", icon: "alJustify", iconOnly: true },
      { id: "home.orientation", label: "Orientation", icon: "orientation", iconOnly: true },
      { col: true },
      { id: "home.wrap", label: "Wrap Text", icon: "wrap", size: "lg" },
      { id: "home.merge", label: "Merge", icon: "merge", size: "lg", menu: [{ id: "home.merge.center", label: "Merge & centre" }, { id: "home.merge.across", label: "Merge across" }, { id: "home.merge.un", label: "Unmerge" }] },
    ] },
    { label: "Number", items: [
      { id: "home.numfmt", label: "Number format", kind: "select", width: 130, options: NUM_FORMATS, state: "f" },
      { br: true },
      { id: "home.fmt.inr", label: "Currency ₹", icon: "rupee", iconOnly: true },
      { id: "home.fmt.usd", label: "Currency $", icon: "money", iconOnly: true, iconText: "$" },
      { id: "home.fmt.pct", label: "Percent", icon: "pct", iconOnly: true },
      { id: "home.fmt.num", label: "Thousands separator (1,000)", icon: "thousands", iconOnly: true },
      { id: "home.fmt.date", label: "Date", icon: "calendar", iconOnly: true },
      { id: "home.decUp", label: "Increase decimals", icon: "decUp", iconOnly: true },
      { id: "home.decDown", label: "Decrease decimals", icon: "decDown", iconOnly: true },
      { col: true },
      { id: "home.convert", label: "Format Conversion", icon: "convert", menu: [{ id: "home.convert.num", label: "Text to number (and text dates to dates)" }, { id: "home.convert.text", label: "Number to text" }, { note: "Understands ₹ / Rs. / INR, Indian commas, (450.00) and 450.00- as negatives, and dates like 05/12/2026 or 5 Dec 2026 (day first)." }] },
      { id: "home.fmt.plain", label: "Clear format", icon: "clear" },
    ] },
    { label: "Cells", items: [
      { id: "home.rowsCols", label: "Rows and Columns", icon: "rowsCols", menu: [{ id: "home.rows.insert", label: "Insert row above" }, { id: "home.cols.insert", label: "Insert column left" }, { id: "home.rows.delete", label: "Delete row" }, { id: "home.cols.delete", label: "Delete column" }, { id: "home.rows.height", label: "Row height…" }, { id: "home.cols.width", label: "Column width…" }, { id: "home.cols.autofit", label: "AutoFit column width" }, { id: "home.rows.hide", label: "Hide rows (Ctrl+9)" }, { id: "home.rows.unhide", label: "Unhide rows (Ctrl+Shift+9)" }, { id: "home.cols.hide", label: "Hide columns (Ctrl+0)" }, { id: "home.cols.unhide", label: "Unhide columns (Ctrl+Shift+0)" }] },
      { id: "home.sheets", label: "Sheets", icon: "sheets", menu: [{ id: "home.sheets.insert", label: "Insert tab" }, { id: "home.sheets.rename", label: "Rename tab" }, { id: "home.sheets.delete", label: "Delete tab" }, { id: "home.sheets.hide", label: "Hide tab" }, { id: "home.sheets.color", label: "Tab colour" }] },
    ] },
    { label: "Styles", items: [
      { id: "home.condFmt", label: "Conditional Formatting", icon: "condFmt", size: "lg" },
      { id: "home.tableStyle", label: "Table Styles", icon: "tableStyle" },
      { id: "home.cellStyle", label: "Cell Styles", icon: "cellStyle" },
    ] },
    { label: "Editing", items: [
      { id: "home.fillDown", label: "Fill", icon: "fillDown", size: "lg", menu: "fill" },
      { id: "home.autosum", label: "AutoSum", icon: "sum", size: "lg", menu: "autosum" },
      { id: "home.sortMenu", label: "Sort", icon: "sort", size: "lg", menu: "sort" },
      { id: "home.filter", label: "Filter", icon: "filter", size: "lg" },
      { id: "home.freezeMenu", label: "Freeze Panes", icon: "freeze", size: "lg", menu: "freeze" },
      { id: "home.find", label: "Find", icon: "find", size: "lg", menu: [{ id: "home.find.find", label: "Find…" }, { id: "home.find.replace", label: "Replace…" }, { id: "home.find.goto", label: "Go to…" }] },
    ] },
    { label: "Privacy", items: [{ id: "home.secret", label: "Make secret", icon: "lock", size: "lg", state: "s", accent: true }] },
  ] },
  { id: "insert", label: "Insert", groups: [
    { label: "Tables", items: [{ id: "ins.pivot", label: "PivotTable", icon: "pivot", size: "lg" }, { id: "ins.table", label: "Table", icon: "tableStyle", size: "lg" }] },
    { label: "Cells", items: [{ id: "ins.row", label: "Row above", icon: "insert" }, { id: "ins.col", label: "Column left", icon: "insert" }] },
    { label: "Illustrations", items: [{ id: "ins.picture", label: "Picture", icon: "picture", size: "lg" }, { id: "ins.shapes", label: "Shapes", icon: "shapes", size: "lg" }] },
    { label: "Charts", items: [{ id: "ins.chart", label: "Chart", icon: "chart", size: "lg" }] },
    { label: "Controls", items: [{ id: "ins.checkbox", label: "Checkbox", icon: "checkbox", size: "lg" }, { id: "ins.dropdown", label: "Drop-down list", icon: "dropdown", size: "lg" }] },
    { label: "Links & notes", items: [{ id: "ins.link", label: "Hyperlink", icon: "link", size: "lg" }, { id: "ins.note", label: "Note", icon: "note", size: "lg" }] },
    { label: "Text", items: [{ id: "ins.textbox", label: "Text box", icon: "textbox", size: "lg" }, { id: "ins.symbol", label: "Symbol", icon: "symbol", size: "lg" }] },
  ] },
  { id: "layout", label: "Page Layout", groups: [
    { label: "Themes", items: [{ id: "pl.theme", label: "Themes", icon: "theme", size: "lg" }] },
    { label: "Page Setup", items: [
      { id: "pl.margins", label: "Margins", icon: "margins", size: "lg" }, { id: "pl.orient", label: "Orientation", icon: "orient", size: "lg" },
      { id: "pl.size", label: "Size", icon: "paper", size: "lg" }, { id: "pl.area", label: "Print Area", icon: "area", size: "lg" },
      { id: "pl.titles", label: "Print Titles", icon: "titles", size: "lg" }, { id: "pl.bg", label: "Background", icon: "background", size: "lg" },
    ] },
    { label: "Scale to Fit", items: [{ id: "pl.scale", label: "Scale to fit", icon: "scale", size: "lg" }] },
  ] },
  { id: "formulas", label: "Formulas", groups: [
    { label: "Function Library", items: [
      { id: "fx.insert", label: "Insert Function", icon: "fx", size: "lg" },
      { id: "fx.autosum", label: "AutoSum", icon: "sum", size: "lg", menu: "autosum" },
      { id: "fx.financial", label: "Financial", icon: "money", size: "lg" },
      { id: "fx.logical", label: "Logical", icon: "logic", size: "lg" },
      { id: "fx.text", label: "Text", icon: "text", size: "lg" },
      { id: "fx.date", label: "Date & Time", icon: "calendar", size: "lg" },
      { id: "fx.lookup", label: "Lookup", icon: "lookup", size: "lg" },
      { id: "fx.math", label: "Math & Trig", icon: "math", size: "lg" },
      { id: "fx.more", label: "More", icon: "more", size: "lg" },
    ] },
    { label: "Defined Names", items: [{ id: "fx.names", label: "Name Manager", icon: "name", size: "lg" }, { id: "fx.define", label: "Define Name", icon: "name" }] },
    { label: "Formula Auditing", items: [
      { id: "fx.precedents", label: "Trace Precedents", icon: "trace" }, { id: "fx.dependents", label: "Trace Dependents", icon: "trace" }, { id: "fx.noArrows", label: "Remove Arrows", icon: "noArrows" },
      { col: true },
      { id: "fx.show", label: "Show Formulas", icon: "showFx" }, { id: "fx.errors", label: "Error Checking", icon: "errorCheck" }, { id: "fx.evaluate", label: "Evaluate Formula", icon: "evaluate" },
    ] },
    { label: "Calculation", items: [{ id: "fx.calcOpts", label: "Calculation Options", icon: "calc", size: "lg" }] },
  ] },
  { id: "data", label: "Data", groups: [
    { label: "Tables", items: [{ id: "data.pivot", label: "PivotTable", icon: "pivot", size: "lg" }] },
    { label: "Sort & Filter", items: [
      { id: "data.filter", label: "Filter", icon: "filter", size: "lg" },
      { id: "data.showAll", label: "Show All", icon: "showAll" },
      { id: "data.reapply", label: "Reapply", icon: "reapply" },
      { col: true },
      { id: "data.sortMenu", label: "Sort", icon: "sort", size: "lg", menu: "sort" },
    ] },
    { label: "Data Tools", items: [
      { id: "data.dupes", label: "Highlight Duplicates", icon: "dupes", size: "lg", state: "dupes", menu: [{ id: "data.dupes.set", label: "Highlight in the selection" }, { id: "data.dupes.clear", label: "Clear highlight" }, { note: "Same value twice or more, ignoring case. Blank and secret cells are left out. One cell selected = the block of data around it." }] },
      { id: "data.manageDupes", label: "Manage Duplicates", icon: "manageDupes", size: "lg", menu: [{ id: "data.dupes.remove", label: "Remove duplicates…" }] },
      { id: "data.textCols", label: "Text to Columns", icon: "textCols", size: "lg" },
      { id: "data.validation", label: "Validation", icon: "validation", size: "lg" },
      { id: "data.fill", label: "Fill", icon: "fillDown", size: "lg", menu: "fill" },
      { id: "data.consolidate", label: "Consolidate", icon: "consolidate", size: "lg" },
      { id: "data.dropdown", label: "Insert Drop-Down List", icon: "dropdown", size: "lg" },
    ] },
    { label: "Outline", items: [
      { id: "data.subtotal", label: "Subtotal", icon: "subtotal", size: "lg" },
      { id: "data.group", label: "Group", icon: "group", size: "lg" },
      { id: "data.ungroup", label: "Ungroup", icon: "ungroup", size: "lg" },
      { id: "data.showDetail", label: "Show Detail", icon: "detail" },
      { id: "data.hideDetail", label: "Hide Detail", icon: "detail" },
    ] },
    { label: "Get Data", items: [
      { id: "data.get", label: "Get Data", icon: "data", size: "lg" },
      { id: "data.links", label: "Edit Links", icon: "links" },
      { id: "data.refresh", label: "Refresh All", icon: "refresh" },
    ] },
    { label: "Forecast", items: [{ id: "data.whatIf", label: "What-If Analysis", icon: "whatIf", size: "lg" }] },
    { label: "AI", items: [{ id: "data.ai", label: "AI Data Analysis", icon: "ai", size: "lg" }] },
  ] },
  { id: "review", label: "Review", groups: [
    { label: "Proofing", items: [{ id: "rv.spell", label: "Spelling", icon: "spell", size: "lg" }] },
    { label: "Notes", items: [{ id: "rv.note", label: "New Note", icon: "note", size: "lg" }, { id: "rv.delNote", label: "Delete Note", icon: "note" }, { id: "rv.showNotes", label: "Show All Notes", icon: "note" }] },
    { label: "Protect", items: [{ id: "rv.protectSheet", label: "Protect Sheet", icon: "protect", size: "lg" }, { id: "rv.protectBook", label: "Protect Workbook", icon: "lock", size: "lg" }] },
    { label: "Changes", items: [{ id: "rv.track", label: "Track Changes", icon: "track", size: "lg" }, { id: "rv.share", label: "Share Workbook", icon: "share", size: "lg" }] },
  ] },
  { id: "view", label: "View", groups: [
    { label: "Workbook Views", items: [
      { id: "view.normal", label: "Normal", icon: "normal", size: "lg" },
      { id: "view.pageBreak", label: "Page Break Preview", icon: "pageBreak", size: "lg" },
      { id: "view.pageLayout", label: "Page Layout", icon: "pageLayout", size: "lg" },
      { id: "view.eye", label: "Eye Protection Mode", icon: "eye", size: "lg", state: "vEye" },
      { id: "view.highlight", label: "Highlight Row & Column", icon: "crosshair", size: "lg", state: "vHl" },
      { id: "view.fullscreen", label: "Full Screen", icon: "fullscreen", state: "vFs" },
      { id: "view.custom", label: "Customize Views", icon: "views" },
    ] },
    { label: "Show", items: [
      { id: "view.show.fbar", label: "Formula Bar", kind: "check" },
      { id: "view.show.grid", label: "Gridlines", kind: "check" },
      { col: true },
      { id: "view.show.heads", label: "Headings", kind: "check" },
      { id: "view.show.pane", label: "Task Pane", kind: "check" },
    ] },
    { label: "Zoom", items: [
      { id: "view.zoom", label: "Zoom", icon: "zoom", size: "lg" },
      { id: "view.zoom100", label: "100%", icon: "hundred", size: "lg" },
      { id: "view.zoomSel", label: "Zoom to Selection", icon: "zoomSel", size: "lg" },
    ] },
    { label: "Window", items: [
      { id: "view.freezeMenu", label: "Freeze Panes", icon: "freeze", size: "lg", menu: "freeze" },
      { id: "view.split", label: "Split Window", icon: "split" },
      { id: "view.newWindow", label: "New Window", icon: "newWindow" },
      { id: "view.arrange", label: "Arrange All", icon: "arrange" },
      { col: true },
      { id: "view.side", label: "View Side by Side", icon: "side" },
      { id: "view.sync", label: "Synchronous Scrolling", icon: "side" },
      { id: "view.reset", label: "Reset Window Position", icon: "arrange" },
    ] },
  ] },
  { id: "tools", label: "Tools", groups: [
    { label: "Tools", items: [{ id: "tools.soon", label: "Coming later", icon: "tools", size: "lg" }] },
  ] },
];

// Shared menus used in more than one tab.
const SHARED_MENUS = {
  sort: [{ id: "sort.asc", label: "A → Z by this column" }, { id: "sort.desc", label: "Z → A by this column" }, { id: "sort.custom", label: "Custom sort…" }, { note: "Row 1 stays put as the header. Select rows first to sort only those." }],
  fill: [{ id: "home.fill.down", label: "Down (Ctrl+D)" }, { id: "home.fill.right", label: "Right (Ctrl+R)" }, { id: "home.fill.series", label: "Series…" }],
  autosum: [{ id: "home.autosum.sum", label: "Sum" }, { id: "home.autosum.avg", label: "Average" }, { id: "home.autosum.count", label: "Count" }, { id: "home.autosum.max", label: "Max" }, { id: "home.autosum.min", label: "Min" }],
  freeze: [{ id: "freeze.1,0", label: "Top row" }, { id: "freeze.2,0", label: "Top 2 rows" }, { id: "freeze.0,1", label: "First column" }, { id: "freeze.cur", label: "Up to the selected cell" }, { id: "freeze.0,0", label: "No frozen panes" }],
};
const menuOf = (it) => (typeof it.menu === "string" ? SHARED_MENUS[it.menu] : it.menu);

const LS_TAB = "po-sheets-ribbon-tab", LS_MIN = "po-sheets-ribbon-min";
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };

/**
 * mountRibbon(host, { actions, quick, onTab })
 *   actions: { [id]: (value?) => void } — an id with a handler is enabled; menu items too.
 *   quick:   HTML for the quick-access area (left of the tab strip).
 * Returns { setState(cellState), setCheck(id, bool), destroy() }.
 */
export function mountRibbon(host, { actions = {}, quick = "", onTab } = {}) {
  const on = (id) => typeof actions[id] === "function";
  const itemEnabled = (it) => {
    if (it.br || it.col) return false;
    const m = menuOf(it);
    return m ? m.some((x) => x.id && on(x.id)) : on(it.id);
  };
  const groupEnabled = (g) => g.items.some(itemEnabled);
  const tabEnabled = (t) => t.groups.some(groupEnabled);

  let active = lsGet(LS_TAB);
  if (!RIBBON.some((t) => t.id === active && tabEnabled(t))) active = "home";
  let minimized = lsGet(LS_MIN) === "1";

  const soon = (label) => `${label} — coming soon`;
  const ctrl = (it) => {
    const en = itemEnabled(it), dis = en ? "" : ' aria-disabled="true" disabled';
    const tip = esc(en ? it.label : soon(it.label));
    if (it.kind === "select") {
      return `<select class="rb-select" data-id="${it.id}" title="${tip}" aria-label="${esc(it.label)}" style="width:${it.width || 100}px"${dis}>${it.options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select>`;
    }
    if (it.kind === "check") {
      return `<label class="rb-check${en ? "" : " off"}" title="${tip}"><input type="checkbox" data-id="${it.id}"${dis}> ${esc(it.label)}</label>`;
    }
    const icon = it.iconText ? S(T(esc(it.iconText), 14)) : ICONS[it.icon] || fallbackIcon(it.label);
    const m = menuOf(it), caret = m ? '<span class="rb-caret" aria-hidden="true">▾</span>' : "";
    const size = it.size === "lg" ? "lg" : it.iconOnly ? "ic" : "sm";
    const label = it.iconOnly ? "" : `<span class="rb-label">${esc(it.label)}${size === "lg" ? caret : ""}</span>`;
    return `<button type="button" class="rb-btn rb-${size}${it.accent ? " rb-accent" : ""}" data-id="${it.id}" title="${tip}" aria-label="${esc(it.label)}"${m ? ' aria-haspopup="menu"' : ""}${it.state ? ' aria-pressed="false"' : ""}${dis}>${icon}${label}${size !== "lg" ? caret : ""}</button>`;
  };
  // Layout: large buttons stand alone; small/icon/select items flow into stacked columns.
  // { br } starts a new row inside the current small block; { col } ends the block.
  const groupBody = (g) => {
    let html = "", block = null;
    const flush = () => { if (block) { html += `<div class="rb-stack">${block.map((row) => `<div class="rb-row">${row.join("")}</div>`).join("")}</div>`; block = null; } };
    for (const it of g.items) {
      if (it.col) { flush(); continue; }
      if (it.br) { if (block) block.push([]); continue; }
      if (it.size === "lg") { flush(); html += ctrl(it); continue; }
      if (!block) block = [[]];
      const row = block[block.length - 1];
      // Labelled small buttons stack one per row; icon buttons and selects share a row.
      if (!it.iconOnly && it.kind !== "select" && row.length) block.push([ctrl(it)]);
      else row.push(ctrl(it));
      if (!it.iconOnly && it.kind !== "select") block.push([]);
    }
    flush();
    return html.replace(/<div class="rb-row"><\/div>/g, "");
  };

  host.classList.add("rb");
  host.innerHTML = `<div class="rb-strip">
      <div class="rb-quick">${quick}</div>
      <div class="rb-tabs" role="tablist" aria-label="Ribbon">${RIBBON.map((t) => {
        const en = tabEnabled(t);
        return `<button type="button" role="tab" class="rb-tab" data-tab="${t.id}" aria-selected="false"${en ? "" : ` aria-disabled="true" disabled title="${esc(soon(t.label))}"`}>${esc(t.label)}</button>`;
      }).join("")}</div>
      <button type="button" class="rb-min" title="Collapse the ribbon (Ctrl+F1)" aria-label="Collapse the ribbon">⌃</button>
    </div>
    <div class="rb-body">${RIBBON.map((t) => `<div class="rb-panel" role="tabpanel" data-panel="${t.id}" hidden>${t.groups.map((g) => {
      const en = groupEnabled(g);
      const first = g.items.find((it) => it.icon || it.iconText);
      const gIcon = first ? (first.iconText ? S(T(esc(first.iconText), 14)) : ICONS[first.icon] || fallbackIcon(first.label)) : fallbackIcon(g.label);
      const gBtn = `<button type="button" class="rb-btn rb-lg rb-gbtn" aria-haspopup="true" aria-expanded="false" title="${esc(g.label)}" aria-label="${esc(g.label)}"${en ? "" : " disabled"}>${gIcon}<span class="rb-label">${esc(g.label)}<span class="rb-caret" aria-hidden="true">▾</span></span></button>`;
      return `<div class="rb-group${en ? "" : " off"}"${en ? "" : ` title="${esc(soon(g.label))}"`}>${gBtn}<div class="rb-items">${groupBody(g)}</div><div class="rb-cap">${esc(g.label)}</div></div>`;
    }).join("")}</div>`).join("")}</div>`;

  const items = new Map();
  RIBBON.forEach((t) => t.groups.forEach((g) => g.items.forEach((it) => it.id && items.set(it.id, it))));

  const show = (id, track) => {
    closeGroup();
    active = id; lsSet(LS_TAB, id);
    host.querySelectorAll(".rb-tab").forEach((b) => { const s = b.dataset.tab === id; b.classList.toggle("on", s); b.setAttribute("aria-selected", s); });
    host.querySelectorAll(".rb-panel").forEach((p) => (p.hidden = p.dataset.panel !== id));
    if (track && onTab) onTab(id);
    fit();
  };
  // Like Excel, shrink the ribbon step by step until the active tab fits the width (no sideways scrolling):
  // c1 tighter spacing · c2 big buttons lose their labels · c3 small buttons lose their labels · c4 smaller icons.
  // Labels stay as tooltips and aria-labels. If even c4 is too wide, fold whole groups into one
  // "Group ▾" button each, rightmost first; the button opens the group's controls in a popup.
  const FIT = ["c1", "c2", "c3", "c4"];
  function fit() {
    const body = host.querySelector(".rb-body"), panel = host.querySelector(`.rb-panel[data-panel="${active}"]`);
    if (!body || !panel || minimized || !body.clientWidth) return;
    closeGroup();
    host.classList.remove(...FIT);
    host.querySelectorAll(".rb-group.fold").forEach((g) => g.classList.remove("fold"));
    const fits = () => panel.scrollWidth <= body.clientWidth;
    for (const c of FIT) { if (fits()) break; host.classList.add(c); }
    const groups = [...panel.querySelectorAll(".rb-group")];
    for (let i = groups.length - 1; i >= 0 && !fits(); i--) groups[i].classList.add("fold");
    // Folding frees room: give labels and spacing back while the tab still fits.
    if (groups.some((g) => g.classList.contains("fold"))) {
      for (const c of [...FIT].reverse()) { host.classList.remove(c); if (!fits()) { host.classList.add(c); break; } }
    }
  }
  // A folded group's popup: its own .rb-items element moves into the popup (so every handler bound
  // above keeps working) and moves back when the popup closes.
  let gpop = null, gHome = null, gBtnOpen = null;
  function closeGroup() {
    if (!gpop) return;
    const itemsEl = gpop.firstElementChild;
    if (itemsEl && gHome) gHome.insertBefore(itemsEl, gHome.querySelector(".rb-cap"));
    gpop.remove(); gpop = null; gHome = null;
    if (gBtnOpen) gBtnOpen.setAttribute("aria-expanded", "false");
    gBtnOpen = null;
  }
  const openGroup = (btn) => {
    const g = btn.closest(".rb-group"), was = gBtnOpen === btn;
    closePop(); closeGroup();
    if (was) return;
    gpop = document.createElement("div");
    gpop.className = "sh-menu rb-pop rb-gpop"; gpop.setAttribute("role", "group"); gpop.setAttribute("aria-label", btn.getAttribute("aria-label"));
    gpop.appendChild(g.querySelector(".rb-items"));
    document.body.appendChild(gpop);
    gHome = g; gBtnOpen = btn; btn.setAttribute("aria-expanded", "true");
    const r = btn.getBoundingClientRect(), w = gpop.offsetWidth;
    Object.assign(gpop.style, { position: "fixed", top: r.bottom + 4 + "px", left: Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px", right: "auto" });
    // A plain command inside closes the popup, as in Excel; buttons with their own menu keep it open.
    gpop.addEventListener("click", (e) => { const b = e.target.closest(".rb-btn"); if (b && !b.hasAttribute("aria-haspopup")) closeGroup(); });
    gpop.addEventListener("change", () => closeGroup());
    gpop.onkeydown = (e) => { if (e.key === "Escape" && !pop) { const b = gBtnOpen; closeGroup(); b && b.focus(); } };
    const f = gpop.querySelector("button:not([disabled]), select:not([disabled])"); if (f) f.focus();
  };
  host.querySelectorAll(".rb-gbtn:not([disabled])").forEach((b) => (b.onclick = () => openGroup(b)));
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => fit()) : null;
  ro && ro.observe(host);
  const setMin = (v) => {
    minimized = v; lsSet(LS_MIN, v ? "1" : "0");
    host.classList.toggle("min", v);
    if (!v) requestAnimationFrame(fit);
    const b = host.querySelector(".rb-min"); b.textContent = v ? "⌄" : "⌃";
    b.title = v ? "Expand the ribbon (Ctrl+F1)" : "Collapse the ribbon (Ctrl+F1)";
  };
  host.querySelectorAll(".rb-tab:not([disabled])").forEach((b) => {
    b.onclick = () => { if (minimized) setMin(false); show(b.dataset.tab, true); };
    b.ondblclick = () => setMin(!minimized);
  });
  host.querySelector(".rb-min").onclick = () => setMin(!minimized);
  const onKey = (e) => { if (e.ctrlKey && e.key === "F1") { e.preventDefault(); setMin(!minimized); } };
  document.addEventListener("keydown", onKey);

  // Popup menus are appended to <body> so the horizontally scrolling ribbon never clips them.
  let pop = null;
  const closePop = () => { if (pop) { pop.remove(); pop = null; } };
  const outside = (e) => {
    if (pop && !pop.contains(e.target) && !e.target.closest(".rb-btn[aria-haspopup]")) closePop();
    if (gpop && !gpop.contains(e.target) && !(pop && pop.contains(e.target)) && !e.target.closest(".rb-gbtn")) closeGroup();
  };
  document.addEventListener("pointerdown", outside);
  const openMenu = (btn, it) => {
    if (pop && pop.dataset.for === it.id) return closePop();
    closePop();
    pop = document.createElement("div");
    pop.className = "sh-menu rb-pop"; pop.setAttribute("role", "menu"); pop.dataset.for = it.id;
    pop.innerHTML = it.palette ? paletteHtml(it) : menuOf(it).map((x) => x.note ? `<p class="sh-menu-note muted small">${esc(x.note)}</p>`
      : `<button type="button" role="menuitem" data-mid="${x.id}"${on(x.id) ? "" : ` disabled aria-disabled="true" title="${esc(soon(x.label))}"`}>${"swatch" in x ? `<span class="rb-sw" style="background:${x.swatch || "transparent"}"></span>` : ""}${esc(x.label)}</button>`).join("");
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect(), w = pop.offsetWidth;
    Object.assign(pop.style, { position: "fixed", top: r.bottom + 4 + "px", left: Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px", right: "auto" });
    pop.querySelectorAll("[data-mid]:not([disabled])").forEach((b) => (b.onclick = () => { closePop(); closeGroup(); actions[b.dataset.mid](); }));
    const pick = pop.querySelector("input[type=color]");
    if (pick) pick.onchange = () => { closePop(); closeGroup(); const f = actions[it.id + ".custom"]; f && f(pick.value.toUpperCase()); };
    if (it.palette) { // arrow keys walk the swatch grid
      const cells = [...pop.querySelectorAll(".rb-pal-grid [data-mid]")];
      pop.addEventListener("keydown", (e) => {
        const i = cells.indexOf(document.activeElement); if (i < 0) return;
        const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 10, ArrowUp: -10 }[e.key];
        if (d && cells[i + d]) { e.preventDefault(); cells[i + d].focus(); }
      });
    }
    const first = pop.querySelector(".rb-pal-sel") || pop.querySelector("[data-mid]:not([disabled])"); if (first) first.focus();
    pop.onkeydown = (e) => { if (e.key === "Escape") { closePop(); btn.focus(); } };
  };
  // Colour menus (fill / font colour), drawn like Excel's: the current cell's colour is ringed.
  let st0 = {};
  const paletteHtml = (it) => {
    const pre = it.id, curV = String(st0[it.palette.key] || "").toUpperCase();
    const sw = ([v, l]) => `<button type="button" role="menuitem" class="rb-pal-sw${v.toUpperCase() === curV ? " rb-pal-sel" : ""}" data-mid="${pre}.${v.slice(1)}" title="${esc(l)}" aria-label="${esc(l)}" style="background:${v}"></button>`;
    return `<button type="button" role="menuitem" class="rb-pal-none${curV ? "" : " rb-pal-sel"}" data-mid="${pre}.none"><span class="rb-sw" style="background:transparent"></span>${esc(it.palette.none)}</button>`
      + it.palette.list.map(([title, rows], k) => `<div class="rb-pal-title">${esc(title)}</div><div class="rb-pal-grid${k === 0 ? " theme" : ""}">${rows.map((r) => r.map(sw).join("")).join("")}</div>`).join("")
      + (on(pre + ".custom") ? `<label class="rb-pal-more"><input type="color" value="${/^#[0-9A-F]{6}$/.test(curV) ? curV.toLowerCase() : "#4472c4"}"> More colours…</label>` : "")
      + (curV ? `<p class="rb-pal-cur muted small">This cell: <span class="rb-sw" style="background:${curV}"></span>${esc(curV)}</p>` : "");
  };
  host.querySelectorAll(".rb-btn:not([disabled]):not(.rb-gbtn)").forEach((b) => (b.onclick = () => {
    const it = items.get(b.dataset.id);
    if (menuOf(it)) openMenu(b, it); else { closePop(); actions[it.id](); }
  }));
  host.querySelectorAll("select.rb-select:not([disabled])").forEach((s) => (s.onchange = () => actions[s.dataset.id](s.value)));
  host.querySelectorAll(".rb-check input:not([disabled])").forEach((c) => (c.onchange = () => actions[c.dataset.id](c.checked)));
  host.addEventListener("scroll", () => { closePop(); closeGroup(); }, true);

  show(active, false); setMin(minimized);

  return {
    /** Light up toggles and selects for the active cell: { b, i, u, x, s, f, fs, al }. */
    setState(st = {}) {
      st0 = st;
      const all = (sel) => [...host.querySelectorAll(sel), ...(gpop ? gpop.querySelectorAll(sel) : [])];
      items.forEach((it) => {
        if (it.palette) all(`.rb-btn[data-id="${it.id}"]`).forEach((el) => {
          const v = st[it.palette.key];
          if (v) el.style.setProperty("--cbar", v); else el.style.removeProperty("--cbar");
          el.title = v ? `${it.label}: ${String(v).toUpperCase()}` : `${it.label}: ${it.palette.none}`;
        });
        if (!it.state) return;
        all(`[data-id="${it.id}"]`).forEach((el) => {
          if (el.tagName === "SELECT") el.value = st[it.state] || "";
          else { const v = it.stateVal ? st[it.state] === it.stateVal : !!st[it.state]; el.classList.toggle("on", v); el.setAttribute("aria-pressed", v); }
        });
      });
    },
    setCheck(id, v) { [...host.querySelectorAll(`input[data-id="${id}"]`), ...(gpop ? gpop.querySelectorAll(`input[data-id="${id}"]`) : [])].forEach((c) => (c.checked = !!v)); },
    fit,
    destroy() { ro && ro.disconnect(); closePop(); closeGroup(); document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", outside); },
  };
}
