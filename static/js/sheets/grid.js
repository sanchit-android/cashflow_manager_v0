// A fast, virtualised spreadsheet grid: only the cells on screen exist in the DOM.
//
//   const g = mountGrid(host, { tab, calc, onChange, onSelect, onWidth, readOnly });
//   g.setTab(tab)   g.refresh()   g.focus()   g.select("B4")   g.setRaw("B4", "=A1*2")   g.destroy()
//
// Keys: arrows / Tab / Enter move, Shift extends, type to replace, F2 or double-click edits, Delete clears,
// Ctrl+C / Ctrl+X / Ctrl+V copy-cut-paste (works with Excel and Google Sheets), Ctrl+Z / Ctrl+Y undo-redo,
// Ctrl+B bold, Ctrl+I italic, Ctrl+U underline, Ctrl+5 strikethrough, Ctrl+D / Ctrl+R fill down / right.
// Cell formats: b i u x(strike) al(l|c|r) ind fs bg fc dp(decimals) f(number format) s(secret). Filters come from tab.filter (see filter.js): hidden rows are skipped on screen.
// Freeze panes come from tab.freeze = { r, c } (rows / columns pinned at the top-left).
import { addr, parseAddr, numToCol, isErr, shiftFormula, fromSerial } from "./formula.js";
import { sortChanges, usedSize } from "./sort.js";
import { hiddenRows, columnValues, activeColumns, rowIndex, rowAt } from "./filter.js";
import { callAt, hintParts, nameAt, signature } from "./fnhelp.js";
import { duplicateCells } from "./data.js";
import { hasFmt, tidy, fillChanges, transpose, shiftCells, shiftKeys, hideSpan, unhideNear, shiftList, unionSorted, fitWidth, clampZoom, fitZoom, fontStack } from "./editing.js";

const ROW_H = 28, HEAD_H = 26, ROWHEAD_W = 46, DEF_W = 104, OVERSCAN = 4;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const rawOf = (cell) => (cell && typeof cell === "object" ? cell.v : cell);
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");

export function displayValue(v, cell) {
  if (v == null) return "";
  if (isErr(v)) return v.code;
  if (cell && typeof cell === "object" && cell.s) return "••••••";
  const f = cell && typeof cell === "object" ? cell.f : null;
  const dp = cell && typeof cell === "object" && cell.dp != null ? cell.dp : null; // fixed decimals (Home › Number)
  const dig = (min, max) => (dp == null ? { minimumFractionDigits: min, maximumFractionDigits: max } : { minimumFractionDigits: dp, maximumFractionDigits: dp });
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") {
    if (f === "inr") return (v < 0 ? "-₹" : "₹") + Math.abs(v).toLocaleString("en-IN", dig(0, 2));
    if (f === "usd") return (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", dig(2, 2));
    if (f === "pct") return (v * 100).toLocaleString("en-IN", dig(0, 2)) + "%";
    if (f === "date") { const d = fromSerial(v); return `${String(d.d).padStart(2, "0")} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.m - 1]} ${d.y}`; }
    if (f === "num") return v.toLocaleString("en-IN", dig(0, 2));
    if (dp != null) return v.toFixed(dp);
    return Number.isInteger(v) ? String(v) : String(+v.toPrecision(10));
  }
  return String(v);
}

export function mountGrid(host, opts) {
  let tab = opts.tab;
  const calc = opts.calc;
  host.innerHTML = `<div class="sg" tabindex="-1">
    <div class="sg-scroll"><div class="sg-inner">
      <div class="sg-body"></div><div class="sg-sel" hidden></div><div class="sg-cur" hidden></div><div class="sg-refs"></div>
      <div class="sg-frow"></div><div class="sg-fcol"></div><div class="sg-fboth"></div>
      <div class="sg-colhead"></div><div class="sg-rowhead"></div><div class="sg-fhead"></div><div class="sg-corner"></div>
      <input class="sg-edit" hidden spellcheck="false" autocomplete="off" aria-label="Edit cell">
    </div></div>
    <div class="sg-tip" role="tooltip" hidden></div><div class="sg-ac" role="listbox" aria-label="Functions" hidden></div>
    <textarea class="sg-keys" aria-label="Spreadsheet: use arrow keys to move, type to edit" autocomplete="off" spellcheck="false"></textarea>
  </div>`;
  const root = host.querySelector(".sg"), scroll = root.querySelector(".sg-scroll"), inner = root.querySelector(".sg-inner");
  const body = root.querySelector(".sg-body"), colhead = root.querySelector(".sg-colhead"), rowhead = root.querySelector(".sg-rowhead"), corner = root.querySelector(".sg-corner");
  const frow = root.querySelector(".sg-frow"), fcol = root.querySelector(".sg-fcol"), fboth = root.querySelector(".sg-fboth"), fhead = root.querySelector(".sg-fhead");
  const selEl = root.querySelector(".sg-sel"), curEl = root.querySelector(".sg-cur"), edit = root.querySelector(".sg-edit"), keys = root.querySelector(".sg-keys");
  const refsEl = root.querySelector(".sg-refs"), tipEl = root.querySelector(".sg-tip"), acEl = root.querySelector(".sg-ac");

  const S = { cur: { c: 1, r: 1 }, anchor: { c: 1, r: 1 }, editing: false, enterMode: false, pt: null, ptDrag: false, bar: null, rows: 200, cols: 26, colX: [0], raf: 0, undo: [], redo: [], revealed: new Map(), clip: null, hidden: [], hiddenSet: new Set(), maxR: 0, filterDirty: true, fhidden: [], hideC: new Set(), hh: HEAD_H, hw: ROWHEAD_W, z: 1, dupRange: null, dupSet: new Set(), dupDirty: false };
  // View › Show and highlight options (per user, set by index.js): headings, gridlines, row & column highlight, eye protection.
  const V = { heads: true, grid: true, hl: false, eye: false };

  function measure() {
    let maxR = 0, maxC = 0;
    for (const a of Object.keys(tab.cells)) { const p = parseAddr(a); if (p) { if (p.r > maxR) maxR = p.r; if (p.c > maxC) maxC = p.c; } }
    S.rows = Math.min(100000, Math.max(200, maxR + 100, S.cur.r + 50));
    S.maxR = maxR;
    // Like Excel, the hidden set only changes when a filter is (re)applied, not on every edit.
    if (S.filterDirty) { S.filterDirty = false; S.fhidden = hiddenRows(tab.filter, maxR, shownText); }
    // Rows off screen = filtered out + hidden by hand (Home › Rows and Columns › Hide, Ctrl+9).
    S.hidden = unionSorted(S.fhidden, tab.hideRows); S.hiddenSet = new Set(S.hidden);
    S.hideC = new Set(tab.hideCols || []);
    S.cols = Math.min(200, Math.max(26, maxC + 4, S.cur.c + 4));
    S.colX = [0, 0];
    for (let c = 1; c <= S.cols; c++) S.colX[c + 1] = S.colX[c] + width(c);
    inner.style.width = S.hw + S.colX[S.cols + 1] + "px";
    inner.style.height = S.hh + (S.rows - S.hidden.length) * ROW_H + "px";
  }
  const width = (c) => (S.hideC.has(c) ? 0 : (tab.widths && tab.widths[c]) || DEF_W); // a hidden column is 0 wide
  const cellAt = (a) => tab.cells[a];
  const x0 = (c) => S.hw + S.colX[c];
  const y0 = (r) => S.hh + rowIndex(S.hidden, r) * ROW_H;
  // What a cell shows (secrets stay masked), used for filter lists and matching.
  const shownText = (c, r) => { const a = addr(c, r), cell = cellAt(a); if (cell == null || rawOf(cell) === "") return ""; return displayValue(calc.value(tab.id, a), cell); };
  const fz = () => ({ r: Math.max(0, Math.min(50, (tab.freeze && tab.freeze.r) | 0)), c: Math.max(0, Math.min(20, (tab.freeze && tab.freeze.c) | 0)) });
  // Where a cell sits inside .sg-inner right now: frozen cells ride along with the scroll.
  // Zoom (View › Zoom) is CSS zoom on .sg-inner: layout stays in 100% px, while scroll offsets, viewport sizes and
  // mouse positions are in screen px. These convert screen → layout.
  const sT = () => scroll.scrollTop / S.z, sL = () => scroll.scrollLeft / S.z;
  const vH = () => scroll.clientHeight / S.z, vW = () => scroll.clientWidth / S.z;
  const pos = (c, r) => { const f = fz(); return { left: x0(c) + (c <= f.c ? sL() : 0), top: y0(r) + (r <= f.r ? sT() : 0) }; };

  // Borders (cell.bd): bottom / right replace the gridline exactly; top / left (row 1 / column A only) are drawn inside.
  const borderCss = (cell) => {
    const bd = cell && typeof cell === "object" && cell.bd; if (!bd) return "";
    const w = (x) => (x === 2 ? 2 : 1), line = "var(--grid-border, var(--text))";
    let css = "";
    if (bd.b) css += `border-bottom:${w(bd.b)}px solid ${line};`;
    if (bd.r) css += `border-right:${w(bd.r)}px solid ${line};`;
    const sh = [];
    if (bd.t) sh.push(`inset 0 ${w(bd.t)}px 0 ${line}`);
    if (bd.l) sh.push(`inset ${w(bd.l)}px 0 0 ${line}`);
    if (sh.length) css += `box-shadow:${sh.join(",")};`;
    return css;
  };
  function draw() {
    S.raf = 0;
    const st = sT(), sl = sL(), vh = vH(), vw = vW();
    const i0 = Math.max(0, Math.floor(st / ROW_H) - OVERSCAN), i1 = Math.min(S.rows - S.hidden.length - 1, Math.ceil((st + vh) / ROW_H) + OVERSCAN);
    const rows = []; for (let i = i0, r = rowAt(S.hidden, i0); i <= i1 && r <= S.rows; i++, r++) { while (S.hiddenSet.has(r)) r++; rows.push(r); }
    const frozenRows = (n) => { const out = []; for (let r = 1; r <= n; r++) if (!S.hiddenSet.has(r)) out.push(r); return out; };
    const flt = new Set(activeColumns(tab.filter).map(([c]) => c));
    let c0 = 1; while (c0 < S.cols && S.colX[c0 + 1] < sl) c0++;
    let c1 = c0; while (c1 < S.cols && S.colX[c1] < sl + vw) c1++;
    c0 = Math.max(1, c0 - 1); c1 = Math.min(S.cols, c1 + 1);
    const now = Date.now(), f = fz();
    // Data › Highlight Duplicates: temporary (not saved), recomputed after edits.
    if (S.dupDirty) { S.dupDirty = false; S.dupSet = S.dupRange ? duplicateCells(tab.cells, S.dupRange, shownText) : new Set(); }
    const hlRow = (r) => r >= Math.min(S.cur.r, S.anchor.r) && r <= Math.max(S.cur.r, S.anchor.r);
    const hlCol = (c) => c >= Math.min(S.cur.c, S.anchor.c) && c <= Math.max(S.cur.c, S.anchor.c);
    const cellHtml = (c, r) => {
      const a = numToCol(c) + r, cell = cellAt(a);
      let cls = "sg-c" + (S.dupSet.has(a) ? " dup" : "") + (r === f.r ? " fz-r" : "") + (c === f.c ? " fz-c" : "") + (V.hl && (hlRow(r) || hlCol(c)) ? " hl" : "");
      const at = `style="left:${x0(c)}px;top:${y0(r)}px;width:${width(c)}px;"`; // ends in ";" so formats can be appended
      if (cell == null) return `<div class="${cls}" ${at}></div>`;
      if ((rawOf(cell) === "" || rawOf(cell) == null) && !(typeof cell === "object" && cell.s)) {
        // An empty cell can still carry a fill and borders (Excel lets you format blank cells).
        const bg = (typeof cell === "object" && cell.bg && /^#[0-9a-f]{3,8}$/i.test(cell.bg) ? `background:${cell.bg};` : "") + borderCss(cell);
        return `<div class="${cls}" ${bg ? at.replace(/"$/, bg + '"') : at}></div>`;
      }
      const v = calc.value(tab.id, a);
      const secret = cell && typeof cell === "object" && cell.s;
      const shown = secret && S.revealed.get(a) > now ? displayValue(v, { ...cell, s: 0 }) : displayValue(v, cell);
      if (typeof v === "number") cls += " num";
      if (isErr(v)) cls += " err";
      if (secret) cls += " secret";
      let css = "";
      if (cell && typeof cell === "object") {
        if (cell.b) cls += " b";
        if (cell.i) cls += " i";
        if (cell.u || cell.x) css += `text-decoration:${cell.u ? "underline " : ""}${cell.x ? "line-through" : ""};`;
        if (cell.al) css += `text-align:${{ l: "left", c: "center", r: "right" }[cell.al] || "left"};`;
        if (cell.ind) css += `padding-left:${6 + 12 * cell.ind}px;`;
        if (cell.fs) css += `font-size:${+cell.fs * 1.2}px;`;
        if (cell.fc && /^#[0-9a-f]{3,8}$/i.test(cell.fc)) css += `color:${cell.fc};`;
        if (cell.bg && /^#[0-9a-f]{3,8}$/i.test(cell.bg)) css += `background:${cell.bg};`;
        if (cell.ff && fontStack(cell.ff)) css += `font-family:${fontStack(cell.ff).replace(/"/g, "'")};`;
        css += borderCss(cell);
      }
      return `<div class="${cls}" ${css ? at.replace(/"$/, css + '"') : at}>${esc(shown)}</div>`;
    };
    const block = (rs, ca, cb) => { let s = ""; for (const r of rs) for (let c = ca; c <= cb; c++) if (!S.hideC.has(c)) s += cellHtml(c, r); return s; };
    body.innerHTML = block(rows, c0, c1);
    // Frozen panes: copies of the pinned rows / columns, moved with the scroll so they stay put on screen.
    frow.innerHTML = f.r ? block(frozenRows(f.r), c0, c1) : "";
    fcol.innerHTML = f.c ? block(rows, 1, f.c) : "";
    fboth.innerHTML = f.r && f.c ? block(frozenRows(f.r), 1, f.c) : "";
    const colOn = (c) => c >= Math.min(S.cur.c, S.anchor.c) && c <= Math.max(S.cur.c, S.anchor.c);
    const rowOn = (r) => r >= Math.min(S.cur.r, S.anchor.r) && r <= Math.max(S.cur.r, S.anchor.r);
    let fh = "";
    const gap = (r) => (r > 1 && S.hiddenSet.has(r - 1) ? " gap" : "");
    const gapc = (c) => (c > 1 && S.hideC.has(c - 1) ? " gap" : ""); // marks where hidden columns sit
    for (let c = 1; c <= f.c; c++) if (!S.hideC.has(c)) fh += `<div class="sg-h${colOn(c) ? " on" : ""}${flt.has(c) ? " flt" : ""}${gapc(c)}" style="left:${x0(c)}px;top:0;width:${width(c)}px">${numToCol(c)}<span class="sg-rz" data-c="${c}"></span></div>`;
    for (const r of frozenRows(f.r)) fh += `<div class="sg-rh${rowOn(r) ? " on" : ""}${gap(r)}" style="top:${y0(r)}px">${r}</div>`;
    fhead.innerHTML = fh;
    let ch = "";
    for (let c = c0; c <= c1; c++) if (!S.hideC.has(c)) ch += `<div class="sg-h${colOn(c) ? " on" : ""}${flt.has(c) ? " flt" : ""}${gapc(c)}" style="left:${x0(c)}px;width:${width(c)}px">${numToCol(c)}<span class="sg-rz" data-c="${c}"></span></div>`;
    colhead.innerHTML = ch;
    let rh = "";
    for (const r of rows) rh += `<div class="sg-rh${rowOn(r) ? " on" : ""}${gap(r)}" style="top:${y0(r)}px">${r}</div>`;
    rowhead.innerHTML = rh;
   
    placeSelection();
    drawRefs();
  }
  const schedule = () => { if (!S.raf) S.raf = requestAnimationFrame(draw); };

  function placeSelection() {
    const { c, r } = S.cur, f = fz(), p = pos(c, r);
    curEl.hidden = false;
    curEl.classList.toggle("fz", r <= f.r || c <= f.c);
    Object.assign(curEl.style, { left: p.left - 1 + "px", top: p.top - 1 + "px", width: width(c) + 1 + "px", height: ROW_H + 1 + "px" });
    const ca = Math.min(c, S.anchor.c), cb = Math.max(c, S.anchor.c), ra = Math.min(r, S.anchor.r), rb = Math.max(r, S.anchor.r);
    selEl.hidden = ca === cb && ra === rb;
    if (!selEl.hidden) Object.assign(selEl.style, { left: x0(ca) + "px", top: y0(ra) + "px", width: S.colX[cb + 1] - S.colX[ca] + "px", height: y0(rb) - y0(ra) + ROW_H + "px" });
  }
  function ensureVisible(at = S.cur) {
    const { c, r } = at, f = fz();
    const fh = f.r * ROW_H, fw = S.colX[f.c + 1] || 0, top = y0(r) - S.hh, left = S.colX[c];
    if (r > f.r) {
      if (top - fh < sT()) scroll.scrollTop = (top - fh) * S.z;
      else if (top + ROW_H > sT() + vH() - S.hh) scroll.scrollTop = (top + ROW_H - vH() + S.hh + 2) * S.z;
    }
    if (c > f.c) {
      if (left - fw < sL()) scroll.scrollLeft = (left - fw) * S.z;
      else if (left + width(c) > sL() + vW() - S.hw) scroll.scrollLeft = (left + width(c) - vW() + S.hw + 2) * S.z;
    }
  }
  const curAddr = () => addr(S.cur.c, S.cur.r);
  function notifySelect() {
    const a = curAddr(), cell = cellAt(a);
    opts.onSelect && opts.onSelect(a, rawOf(cell) ?? "", cell, rangeAddr());
  }
  function rangeAddr() {
    const ca = Math.min(S.cur.c, S.anchor.c), cb = Math.max(S.cur.c, S.anchor.c), ra = Math.min(S.cur.r, S.anchor.r), rb = Math.max(S.cur.r, S.anchor.r);
    return { ca, cb, ra, rb, label: ca === cb && ra === rb ? addr(ca, ra) : `${addr(ca, ra)}:${addr(cb, rb)}` };
  }
  function move(dc, dr, extend) {
    if (S.editing) commit();
    let r = S.cur.r; // step row by row so filtered-out rows are skipped
    for (let n = Math.abs(dr), d = Math.sign(dr); n > 0; n--) { let nr = r + d; while (S.hiddenSet.has(nr)) nr += d; if (nr < 1 || nr > 100000) break; r = nr; }
    let c = S.cur.c; // and hidden columns
    for (let n = Math.abs(dc), d = Math.sign(dc); n > 0; n--) { let nc = c + d; while (S.hideC.has(nc)) nc += d; if (nc < 1 || nc > 200) break; c = nc; }
    S.cur = { c, r };
    if (!extend) S.anchor = { ...S.cur };
    if (S.cur.r > S.rows - 20 || S.cur.c > S.cols - 2) measure();
    ensureVisible(); schedule(); notifySelect();
  }
  function select(a, extendTo) {
    const p = parseAddr(a); if (!p) return;
    S.cur = p; if (!extendTo) S.anchor = { ...p };
    measure(); ensureVisible(); schedule(); notifySelect();
  }

  // ---- edits ----
  function apply(changes, record = true) {
    // changes: [{ a, before, after }] where after is a cell value (string | object | undefined)
    const real = changes.filter((x) => JSON.stringify(x.before ?? null) !== JSON.stringify(x.after ?? null));
    if (!real.length) return;
    for (const x of real) {
      if (x.after == null || rawOf(x.after) === "" && !hasFmt(x.after)) delete tab.cells[x.a];
      else tab.cells[x.a] = x.after;
      calc.changed(tab.id, x.a);
    }
    if (record) { S.undo.push(real); if (S.undo.length > 200) S.undo.shift(); S.redo = []; }
    if (S.dupRange) S.dupDirty = true;
    measure(); schedule(); notifySelect();
    opts.onChange && opts.onChange(real);
  }
  const withRaw = (cell, raw) => (cell && typeof cell === "object" ? { ...cell, v: raw } : raw);
  function setRaw(a, raw) { if (opts.readOnly) return; const before = cellAt(a); apply([{ a, before, after: withRaw(before, raw) }]); }
  function startEdit(initial) {
    if (opts.readOnly) return;
    const a = curAddr(), cell = cellAt(a);
    S.editing = true; S.pt = null;
    S.enterMode = initial != null; // typed into the cell: arrows point at cells / move on (Excel "Enter" mode); F2 / double-click: arrows move the caret
    edit.hidden = false;
    const p = pos(S.cur.c, S.cur.r), o = cell && typeof cell === "object" ? cell : {};
    // The editor sits exactly on the cell, wearing the cell's own formats, and grows to the right as you type.
    const hex = (v) => (v && /^#[0-9a-f]{3,8}$/i.test(v) ? v : "");
    Object.assign(edit.style, {
      left: p.left - 1 + "px", top: p.top - 1 + "px", height: ROW_H + 1 + "px",
      fontWeight: o.b ? "700" : "", fontStyle: o.i ? "italic" : "", fontSize: o.fs ? +o.fs * 1.2 + "px" : "", fontFamily: fontStack(o.ff),
      color: hex(o.fc), background: hex(o.bg), textAlign: o.al === "c" ? "center" : o.al === "r" ? "right" : "",
    });
    edit.value = initial != null ? initial : String(rawOf(cell) ?? "");
    sizeEdit();
    edit.focus();
    const n = edit.value.length; edit.setSelectionRange(n, n);
    opts.onEditing && opts.onEditing(edit.value);
    drawRefs();
  }
  function sizeEdit() {
    const w = width(S.cur.c) + 1;
    edit.style.width = w + "px";
    if (edit.scrollWidth > edit.clientWidth) edit.style.width = Math.min(edit.scrollWidth + 12, Math.max(w, vW() - 20)) + "px";
  }
  function commit() {
    if (!S.editing) return;
    S.editing = false; edit.hidden = true; S.pt = null; S.ptDrag = false;
    setRaw(curAddr(), edit.value);
    drawRefs();
    keys.focus({ preventScroll: true });
  }
  function cancel() { S.editing = false; edit.hidden = true; S.pt = null; S.ptDrag = false; drawRefs(); keys.focus({ preventScroll: true }); notifySelect(); }
  function clearRange() {
    const { ca, cb, ra, rb } = rangeAddr(), ch = [];
    for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) { const a = addr(c, r), before = cellAt(a); if (before != null) ch.push({ a, before, after: undefined }); }
    apply(ch);
  }
  function undo(redo = false) {
    const st = redo ? S.redo : S.undo, other = redo ? S.undo : S.redo;
    const set = st.pop(); if (!set) return;
    apply(set.map((x) => (redo ? x : { a: x.a, before: x.after, after: x.before })), false);
    other.push(set);
  }

  // ---- clipboard ----
  function copyText(cut) {
    const { ca, cb, ra, rb } = rangeAddr();
    const lines = [];
    const vals = [];
    for (let r = ra; r <= rb; r++) {
      const row = [], vrow = [];
      for (let c = ca; c <= cb; c++) {
        const a = addr(c, r), cell = cellAt(a), secret = cell && typeof cell === "object" && cell.s;
        row.push(secret ? "" : String(rawOf(cell) ?? ""));
        const v = secret || cell == null ? "" : calc.value(tab.id, a);
        vrow.push(v == null || isErr(v) ? "" : String(v));
      }
      lines.push(row.join("\t")); vals.push(vrow);
    }
    const text = lines.join("\n");
    S.clip = { text, ca, ra, cut, vals };
    if (cut) setTimeout(clearRange, 0);
    return text;
  }
  // mode: "values" pastes computed values (not formulas); "transpose" flips rows and columns (as values).
  function paste(text, mode) {
    if (opts.readOnly) return;
    let rows = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
    const own = S.clip && S.clip.text === text, ch = [];
    const asValues = mode === "values" || mode === "transpose";
    if (own && asValues) rows = S.clip.vals.map((r) => [...r]);
    if (mode === "transpose") rows = transpose(rows);
    rows.forEach((row, i) => row.forEach((raw, j) => {
      const c = S.cur.c + j, r = S.cur.r + i; if (c > 200 || r > 100000) return;
      const a = addr(c, r), before = cellAt(a);
      const v = own && !S.clip.cut && !asValues ? shiftFormula(raw, r - (S.clip.ra + i), c - (S.clip.ca + j)) : raw;
      ch.push({ a, before, after: withRaw(before, v) });
    }));
    apply(ch);
    S.anchor = { ...S.cur };
    S.cur = { c: S.cur.c + (rows[0].length - 1), r: S.cur.r + rows.length - 1 };
    schedule();
  }

  // ---- events ----
  scroll.addEventListener("scroll", schedule, { passive: true });
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
  ro && ro.observe(scroll);
  function hit(e) {
    const rect = inner.getBoundingClientRect();
    const f = fz();
    let x = (e.clientX - rect.left) / S.z - S.hw, y = (e.clientY - rect.top) / S.z - S.hh; // the zoomed rect is in screen px
    if (f.c && x - sL() < S.colX[f.c + 1]) x -= sL(); // a click on a frozen column
    if (f.r && y - sT() < f.r * ROW_H) y -= sT();      // a click on a frozen row
    let c = 1; while (c < S.cols && S.colX[c + 1] <= x) c++;
    return { c: Math.max(1, c), r: rowAt(S.hidden, Math.max(0, Math.floor(y / ROW_H))) };
  }
  let dragging = false;
  inner.addEventListener("pointerdown", (e) => {
    if (e.target === edit) return;
    const rz = e.target.closest(".sg-rz");
    if (rz) { startResize(e, +rz.dataset.c); return; }
    if (e.target.closest(".sg-h") || e.target.closest(".sg-rh") || e.target.closest(".sg-corner")) {
      const p = hit(e);
      if (e.target.closest(".sg-h")) { S.anchor = { c: p.c, r: 1 }; S.cur = { c: p.c, r: Math.max(1, S.rows - 100) }; }
      else if (e.target.closest(".sg-rh")) { S.anchor = { c: 1, r: p.r }; S.cur = { c: Math.max(1, S.cols - 4), r: p.r }; }
      schedule(); notifySelect(); keys.focus({ preventScroll: true }); e.preventDefault(); return;
    }
    // Writing a formula: a click (or drag) puts the cell / range into it instead of leaving the cell.
    if (pointing()) {
      const p = hit(e);
      if (e.ctrlKey || e.metaKey) pointAdd(p);                       // Ctrl+click: add another argument ("," + ref)
      else if (e.shiftKey && S.pt) pointSet(S.pt.a, p);              // Shift+click: stretch the reference into a range
      else pointSet(p, p);
      S.ptDrag = true;
      e.preventDefault(); return;
    }
    if (S.editing) commit();
    const p = hit(e);
    S.cur = p; if (!e.shiftKey) S.anchor = { ...p };
    dragging = e.pointerType === "mouse";
    keys.focus({ preventScroll: true });
    schedule(); notifySelect();
    e.preventDefault();
  });
  // Right-click a row or column header: select it (unless it's already in the selection), then the caller's menu.
  inner.addEventListener("contextmenu", (e) => {
    const h = e.target.closest(".sg-h,.sg-rh"); if (!h || !opts.onHeaderMenu) return;
    e.preventDefault();
    if (S.editing) commit();
    const p = hit(e), sel = rangeAddr(), axis = h.classList.contains("sg-h") ? "c" : "r";
    if (axis === "c" && !(p.c >= sel.ca && p.c <= sel.cb && sel.ra === 1)) { S.anchor = { c: p.c, r: 1 }; S.cur = { c: p.c, r: Math.max(1, S.rows - 100) }; }
    if (axis === "r" && !(p.r >= sel.ra && p.r <= sel.rb && sel.ca === 1)) { S.anchor = { c: 1, r: p.r }; S.cur = { c: Math.max(1, S.cols - 4), r: p.r }; }
    schedule(); notifySelect(); keys.focus({ preventScroll: true });
    opts.onHeaderMenu(axis, e.clientX, e.clientY);
  });
  // Keep focus in the cell editor / formula bar while pointing at cells.
  inner.addEventListener("mousedown", (e) => { if (e.target !== edit && pointing()) e.preventDefault(); });
  window.addEventListener("pointermove", onDrag);
  window.addEventListener("pointerup", onUp);
  function onDrag(e) {
    if (S.ptDrag && S.pt) { const p = hit(e); if (p.c !== S.pt.b.c || p.r !== S.pt.b.r) pointSet(S.pt.a, p); return; }
    if (!dragging) return; const p = hit(e); if (p.c !== S.cur.c || p.r !== S.cur.r) { S.cur = p; schedule(); notifySelect(); } }
  function onUp() { dragging = false; S.ptDrag = false; }
  inner.addEventListener("dblclick", (e) => {
    const rz = e.target.closest(".sg-rz");
    if (rz) { const c = +rz.dataset.c, sel = rangeAddr(), whole = sel.ra === 1 && sel.rb >= S.rows - 100; // Excel: double-click a column edge to AutoFit
      autoFit(whole && c >= sel.ca && c <= sel.cb ? sel.ca : c, whole && c >= sel.ca && c <= sel.cb ? sel.cb : c); opts.onTrack && opts.onTrack("cols:autofit"); return; }
    if (e.target.closest(".sg-h,.sg-rh,.sg-corner")) return;
    const a = curAddr(), cell = cellAt(a);
    if (cell && typeof cell === "object" && cell.s) { S.revealed.set(a, Date.now() + 10000); schedule(); setTimeout(schedule, 10050); return; }
    startEdit();
  });
  function startResize(e, c) {
    e.preventDefault(); e.stopPropagation();
    const startX = e.clientX, startW = width(c);
    const mv = (ev) => { tab.widths = { ...(tab.widths || {}), [c]: Math.max(40, Math.min(600, startW + (ev.clientX - startX) / S.z)) }; measure(); schedule(); };
    const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); opts.onWidth && opts.onWidth(c, width(c)); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  }
  keys.addEventListener("keydown", (e) => {
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "z") { e.preventDefault(); undo(e.shiftKey); return; }
      if (k === "y") { e.preventDefault(); undo(true); return; }
      if (k === "a") { e.preventDefault(); S.anchor = { c: 1, r: 1 }; S.cur = { c: S.cols, r: S.rows }; schedule(); notifySelect(); return; }
      if (k === "b") { e.preventDefault(); toggle("b"); return; }
      if (k === "i") { e.preventDefault(); toggle("i"); return; }
      if (k === "u") { e.preventDefault(); toggle("u"); return; }
      if (k === "5") { e.preventDefault(); toggle("x"); return; }
      if (k === "d") { e.preventDefault(); fill("down"); return; }
      if (k === "f" || k === "h" || k === "g") { e.preventDefault(); opts.onFind && opts.onFind({ f: "find", h: "replace", g: "goto" }[k]); return; }
      if (k === "r") { e.preventDefault(); fill("right"); return; }
      // Ctrl+9 / Ctrl+0 hide rows / columns; with Shift, unhide (e.code: Shift turns 9 into "(").
      if ((e.code === "Digit9" || e.code === "Digit0") && opts.onHide) { e.preventDefault(); opts.onHide(e.code === "Digit9" ? "r" : "c", !e.shiftKey); return; }
      if (k === "arrowdown" || k === "arrowup" || k === "arrowleft" || k === "arrowright") { e.preventDefault(); jump(k, e.shiftKey); return; }
      return; // let copy / cut / paste events fire
    }
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); return move(0, 1, e.shiftKey);
      case "ArrowUp": e.preventDefault(); return move(0, -1, e.shiftKey);
      case "ArrowLeft": e.preventDefault(); return move(-1, 0, e.shiftKey);
      case "ArrowRight": e.preventDefault(); return move(1, 0, e.shiftKey);
      case "Tab": e.preventDefault(); return move(e.shiftKey ? -1 : 1, 0, false);
      case "Enter": e.preventDefault(); return e.shiftKey ? move(0, -1) : startEdit();
      case "F2": e.preventDefault(); return startEdit();
      case "Delete": case "Backspace": e.preventDefault(); return clearRange();
      case "PageDown": e.preventDefault(); return move(0, Math.floor(vH() / ROW_H), e.shiftKey);
      case "PageUp": e.preventDefault(); return move(0, -Math.floor(vH() / ROW_H), e.shiftKey);
      case "Home": e.preventDefault(); S.cur = { c: 1, r: S.cur.r }; if (!e.shiftKey) S.anchor = { ...S.cur }; ensureVisible(); schedule(); notifySelect(); return;
    }
    if (e.key.length === 1 && !e.altKey && !opts.readOnly) { e.preventDefault(); startEdit(e.key); }
  });
  function jump(k, extend) { // Ctrl+arrow: to the edge of the data
    const dc = k === "arrowright" ? 1 : k === "arrowleft" ? -1 : 0, dr = k === "arrowdown" ? 1 : k === "arrowup" ? -1 : 0;
    let { c, r } = S.cur; const filled = (cc, rr) => { const x = cellAt(addr(cc, rr)); return x != null && rawOf(x) !== ""; };
    const start = filled(c, r);
    for (let i = 0; i < 100000; i++) {
      const nc = c + dc, nr = r + dr;
      if (nc < 1 || nr < 1 || nc > S.cols || nr > S.rows) break;
      if (start && !filled(nc, nr)) break;
      c = nc; r = nr;
      if (!start && filled(c, r)) break;
    }
    S.cur = { c, r }; if (!extend) S.anchor = { ...S.cur };
    ensureVisible(); schedule(); notifySelect();
  }
  keys.addEventListener("copy", (e) => { e.preventDefault(); e.clipboardData.setData("text/plain", copyText(false)); });
  keys.addEventListener("cut", (e) => { e.preventDefault(); if (!opts.readOnly) e.clipboardData.setData("text/plain", copyText(true)); });
  keys.addEventListener("paste", (e) => { e.preventDefault(); paste(e.clipboardData.getData("text/plain")); });
  const ARROWS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
  edit.addEventListener("keydown", (e) => {
    const d = ARROWS[e.key];
    if (d && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (S.enterMode && pointing()) { e.preventDefault(); pointMove(d[0], d[1], e.shiftKey); return; }
      if (S.enterMode && !e.shiftKey && !S.pt) { e.preventDefault(); commit(); move(d[0], d[1]); return; }
    }
    if (e.key === "F2") { e.preventDefault(); S.enterMode = !S.enterMode; S.pt = null; return; }
    if (e.key === "Enter") { e.preventDefault(); commit(); move(0, e.shiftKey ? -1 : 1); }
    else if (e.key === "Tab") { e.preventDefault(); commit(); move(e.shiftKey ? -1 : 1, 0); }
    else if (e.key === "Escape") { e.preventDefault(); cancel(); }
  });
  edit.addEventListener("input", () => { S.pt = null; sizeEdit(); drawRefs(); opts.onEditing && opts.onEditing(edit.value); });
  edit.addEventListener("blur", () => { if (S.editing) commit(); });

  // ---- formula pointing (Excel "Point" mode) ----
  // While a formula is being typed (in the cell or the formula bar) and the caret sits where a reference may go
  // (after "=", "(", ",", an operator…), clicking, dragging or arrowing over cells writes their reference.
  // Every reference in the formula gets its own coloured box on the grid; the one being pointed is dashed.
  const ed = () => (S.editing ? edit : S.bar);
  function pointing() {
    const el = ed(); if (!el || opts.readOnly) return false;
    const v = el.value; if (v[0] !== "=") return false;
    const s = el.selectionStart, e = el.selectionEnd;
    if (S.pt && s === e && s === S.pt.end && v.slice(S.pt.start, S.pt.end) === S.pt.text) return true;
    if (s !== e) return false;
    const before = v.slice(0, s).replace(/\s+$/, ""), after = v.slice(s).replace(/^\s+/, "")[0];
    return "=(,+-*/^&<>:;".includes(before.slice(-1)) && (after === undefined || ")+-*/^&<>,;:".includes(after));
  }
  const refText = (a, b) => {
    const ca = Math.min(a.c, b.c), cb = Math.max(a.c, b.c), ra = Math.min(a.r, b.r), rb = Math.max(a.r, b.r);
    return ca === cb && ra === rb ? addr(ca, ra) : `${addr(ca, ra)}:${addr(cb, rb)}`;
  };
  function pointWrite(text) {
    const el = ed(), start = S.pt && el.selectionStart === S.pt.end ? S.pt.start : el.selectionStart;
    const end = S.pt && el.selectionStart === S.pt.end ? S.pt.end : el.selectionEnd;
    el.setRangeText(text, start, end, "end");
    el.focus();
    return start;
  }
  function pointSet(a, b) {
    const text = refText(a, b), start = pointWrite(text);
    S.pt = { a, b, start, end: start + text.length, text };
    pointChanged(b);
  }
  function pointAdd(p) { // Ctrl+click: a new argument after the current one
    const el = ed();
    if (S.pt && el.selectionStart === S.pt.end) { el.setRangeText(",", S.pt.end, S.pt.end, "end"); S.pt = null; }
    pointSet(p, p);
  }
  function pointMove(dc, dr, extend) {
    const from = S.pt ? S.pt.b : S.cur;
    const b = { c: Math.max(1, Math.min(200, from.c + dc)), r: Math.max(1, Math.min(100000, from.r + dr)) };
    pointSet(extend && S.pt ? S.pt.a : b, b);
  }
  function pointChanged(b) {
    if (S.editing) { sizeEdit(); opts.onEditing && opts.onEditing(edit.value); }
    ensureVisible(b); drawRefs();
  }
  const REF_COLORS = ["#2F6FDE", "#D6336C", "#7B4FD0", "#2B9348", "#C77700", "#0E9AA7", "#B5179E", "#8A5A00"];
  const REF_RE = /("(?:[^"]|"")*")|((?:'[^']+'|[A-Za-z_][\w.]*)!)?(?<![\w$.])(\$?[A-Za-z]{1,3}\$?\d{1,7})(?::(\$?[A-Za-z]{1,3}\$?\d{1,7}))?(?![\w(!])/g;
  function drawRefs() {
    const el = ed(), v = el ? el.value : "";
    drawTip(el);
    if (!el || v[0] !== "=") { if (refsEl.innerHTML) refsEl.innerHTML = ""; return; }
    const colours = new Map(); let html = "";
    for (const m of v.matchAll(REF_RE)) {
      if (m[1] || m[2]) continue; // strings, and references to other tabs
      const a = parseAddr(m[3]), b = m[4] ? parseAddr(m[4]) : a; if (!a || !b) continue;
      const key = (m[3] + ":" + (m[4] || "")).toUpperCase().replace(/\$/g, "");
      if (!colours.has(key)) colours.set(key, REF_COLORS[colours.size % REF_COLORS.length]);
      const col = colours.get(key), active = S.pt && m.index === S.pt.start;
      const ca = Math.min(a.c, b.c), cb = Math.max(a.c, b.c), ra = Math.min(a.r, b.r), rb = Math.max(a.r, b.r);
      if (cb > S.cols || rb > S.rows) continue;
      html += `<div class="sg-ref${active ? " on" : ""}" style="--rc:${col};left:${x0(ca) - 1}px;top:${y0(ra) - 1}px;width:${S.colX[cb + 1] - S.colX[ca] + 1}px;height:${y0(rb) - y0(ra) + ROW_H + 1}px"></div>`;
    }
    refsEl.innerHTML = html;
  }
  // Argument hint ("SUM(number1, [number2], …)") under the cell editor, or under the formula bar when typing there.
  function drawTip(el) {
    drawAc(el);
    if (ac) { tipEl.hidden = true; return; } // the suggestion list takes the hint's place
    const call = el && el.value[0] === "=" ? callAt(el.value, el.selectionStart) : null;
    const parts = call && hintParts(call.name, call.arg);
    if (!parts) { tipEl.hidden = true; return; }
    const html = `${call.name}(${parts.map((p) => (p.on ? `<b>${esc(p.t)}</b>` : esc(p.t))).join(", ")})`;
    if (tipEl.innerHTML !== html) tipEl.innerHTML = html;
    tipEl.hidden = false;
    const box = root.getBoundingClientRect(), r = el.getBoundingClientRect();
    tipEl.style.left = Math.max(4, Math.min(r.left - box.left, box.width - tipEl.offsetWidth - 4)) + "px";
    tipEl.style.top = Math.max(0, r.bottom - box.top + 3) + "px";
  }
  // Function-name autocomplete: typing "=su" lists SUBSTITUTE, SUM, SUMIF…; ↑/↓ choose, Tab or Enter inserts "SUM(", Esc closes.
  let ac = null; // { el, start, names, i }
  let acOff = ""; // the text Esc dismissed the list for, so it stays closed until you type again
  function drawAc(el) {
    const hit = el && el.selectionStart === el.selectionEnd ? nameAt(el.value, el.selectionStart) : null;
    if (!hit || acOff === el.value) { ac = null; acEl.hidden = true; return; }
    const keep = ac && ac.el === el && ac.start === hit.start ? hit.names.indexOf(ac.names[ac.i]) : -1;
    ac = { el, start: hit.start, names: hit.names.slice(0, 12), i: Math.max(0, keep) };
    if (ac.i >= ac.names.length) ac.i = 0;
    acEl.innerHTML = ac.names.map((n, k) => `<div class="sg-ac-i${k === ac.i ? " on" : ""}" role="option" aria-selected="${k === ac.i}" data-n="${n}">${n}</div>`).join("")
      + `<div class="sg-ac-sig">${esc(signature(ac.names[ac.i]))}</div>`;
    acEl.hidden = false;
    const box = root.getBoundingClientRect(), r = el.getBoundingClientRect();
    acEl.style.left = Math.max(4, Math.min(r.left - box.left, box.width - acEl.offsetWidth - 4)) + "px";
    acEl.style.top = Math.max(0, r.bottom - box.top + 3) + "px";
  }
  function acPick(name) {
    const el = ac.el, caret = el.selectionStart;
    el.setRangeText(name + "(", ac.start, caret, "end");
    ac = null; el.focus();
    if (el === edit) { sizeEdit(); opts.onEditing && opts.onEditing(edit.value); }
    S.pt = null; drawRefs();
  }
  // Runs before the editor's own keys (capture), so ↑/↓/Tab/Enter go to the list while it is open.
  function acKey(e) {
    if (!ac || e.target !== ac.el || acEl.hidden) return false;
    const k = e.key;
    if (k === "ArrowDown" || k === "ArrowUp") { ac.i = (ac.i + (k === "ArrowDown" ? 1 : -1) + ac.names.length) % ac.names.length; drawAc(ac.el); }
    else if (k === "Tab" || k === "Enter") acPick(ac.names[ac.i]);
    else if (k === "Escape") { acOff = ac.el.value; ac = null; acEl.hidden = true; drawTip(e.target); }
    else return false;
    e.preventDefault(); e.stopImmediatePropagation(); return true;
  }
  root.addEventListener("keydown", acKey, true);
  acEl.addEventListener("pointerdown", (e) => { const i = e.target.closest("[data-n]"); e.preventDefault(); if (i && ac) acPick(i.dataset.n); });
  acEl.addEventListener("mousedown", (e) => e.preventDefault());
  const tipCaret = (e) => { if (e.target === ed()) drawTip(e.target); }; // caret moved without typing
  for (const t of ["keyup", "click", "select"]) document.addEventListener(t, tipCaret, true);
  scroll.addEventListener("scroll", () => { if (!tipEl.hidden) drawTip(ed()); }, { passive: true });

  // The formula bar points too: attach it once, and while it holds a formula clicks on the grid go into it.
  function attachBar(input) {
    input.addEventListener("keydown", acKey, true);
    input.addEventListener("focus", () => { if (!S.editing) { S.bar = input; S.pt = null; drawRefs(); } });
    input.addEventListener("input", () => { S.pt = null; drawRefs(); });
    input.addEventListener("blur", () => { if (S.bar === input) { S.bar = null; S.pt = null; drawRefs(); } });
  }

  // Rewrite every cell in the selection: fn(cellObject, before) returns the new cell (object, value or undefined).
  function mapCells(fn) {
    if (opts.readOnly) return;
    const { ca, cb, ra, rb } = rangeAddr(), ch = [];
    if ((cb - ca + 1) * (rb - ra + 1) > 200000) return;
    for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) {
      const a = addr(c, r), before = cellAt(a);
      const base = before && typeof before === "object" ? { ...before } : { v: before ?? "" };
      ch.push({ a, before, after: fn(base, before) });
    }
    apply(ch);
  }
  function toggle(prop, value) { // bold, secret, number format, colours… on the selection
    const { ca, ra } = rangeAddr();
    const first = cellAt(addr(ca, ra)), on = value !== undefined ? value : !(first && typeof first === "object" && first[prop]);
    mapCells((base) => { if (on === false || on === null || on === "") delete base[prop]; else base[prop] = on === true ? 1 : on; return tidy(base); });
  }
  // Insert or delete whole rows (axis "r") / columns ("c") at the selection, as many as are selected.
  // rewrite(raw, op) fixes formulas in this tab; formulas in other tabs are the caller's job.
  // Returns the op, or null when there was nothing to do.
  function insertDelete(axis, del, rewrite) {
    if (opts.readOnly) return null;
    const sel = rangeAddr(), { maxR, maxC } = usedSize(tab.cells);
    const at = axis === "r" ? sel.ra : sel.ca;
    let n = (axis === "r" ? sel.rb - sel.ra : sel.cb - sel.ca) + 1;
    const used = axis === "r" ? maxR : maxC;
    if (n > 50) n = Math.max(1, Math.min(n, used - at + 1, del ? 100000 : 500)); // whole-row/column clicks run far past the data
    if (!del && (axis === "r" ? used + n > 100000 : used + n > 200)) return null;
    const op = { axis, at, n, del };
    const next = shiftCells(tab.cells, op, (raw) => rewrite(raw, op)), ch = [];
    for (const a of new Set([...Object.keys(tab.cells), ...Object.keys(next)])) ch.push({ a, before: tab.cells[a], after: next[a] });
    const hk = axis === "r" ? "hideRows" : "hideCols", hl = shiftList(tab[hk], op);
    if (JSON.stringify(hl) !== JSON.stringify(tab[hk])) { tab[hk] = hl; opts.onLayout && opts.onLayout(); }
    if (axis === "c") {
      const w = shiftKeys(tab.widths, op); tab.widths = w;
      const f = shiftKeys(tab.filter, op); if (JSON.stringify(f) !== JSON.stringify(tab.filter)) { tab.filter = f; S.filterDirty = true; opts.onLayout && opts.onLayout(); }
      opts.onWidth && opts.onWidth();
    } else S.filterDirty = true;
    apply(ch);
    return op;
  }
  function fill(dir) {
    if (opts.readOnly) return 0;
    const ch = fillChanges(tab.cells, rangeAddr(), dir);
    apply(ch); return ch.length;
  }

  // Sort: a multi-row selection sorts just those rows; otherwise every used row below the header row.
  function sort(dir, header = true) {
    if (opts.readOnly) return 0;
    const sel = rangeAddr(), { maxR, maxC } = usedSize(tab.cells);
    // A whole-column click selects far past the data: treat that like "sort the sheet".
    const own = sel.rb > sel.ra && sel.rb <= maxR;
    const range = own ? { ca: sel.ca, cb: Math.min(sel.cb, Math.max(sel.ca, maxC)), ra: sel.ra, rb: sel.rb } : { ca: 1, cb: Math.max(1, maxC), ra: header ? 2 : 1, rb: maxR };
    if (range.rb <= range.ra) return 0;
    const skip = S.hidden.length ? (r) => S.hiddenSet.has(r) : null; // filtered: reorder visible rows only
    const ch = sortChanges(tab.cells, range, S.cur.c, dir, (a) => calc.value(tab.id, a), skip);
    if (!ch.length) return 0;
    apply(ch);
    return ch.length / (range.cb - range.ca + 1);
  }
  // Hide (on) or unhide the selected rows (axis "r") / columns ("c"). Returns how many changed; -1 = selection too big.
  function hide(axis, on) {
    if (opts.readOnly) return 0;
    const sel = rangeAddr(), key = axis === "r" ? "hideRows" : "hideCols";
    const a = axis === "r" ? sel.ra : sel.ca, b = axis === "r" ? sel.rb : sel.cb;
    let n;
    if (on) {
      if (b - a + 1 > (axis === "r" ? 5000 : 150)) return -1;
      const before = (tab[key] || []).length;
      tab[key] = hideSpan(tab[key], a, b, true); n = (tab[key] || []).length - before;
    } else {
      const u = unhideNear(tab[key], a, b); n = u.shown.length;
      if (n) tab[key] = u.list;
    }
    if (!n) return 0;
    measure();
    // The cursor can't stay on a hidden row / column: step to the next visible one (down / right first).
    const hid = axis === "r" ? (i) => S.hiddenSet.has(i) : (i) => S.hideC.has(i), k2 = axis === "r" ? "r" : "c";
    if (hid(S.cur[k2])) {
      let i = S.cur[k2]; while (hid(i)) i++;
      if (axis === "c" && i > 200) { i = S.cur[k2]; while (i > 1 && hid(i)) i--; }
      S.cur = { ...S.cur, [k2]: i }; S.anchor = { ...S.cur };
      measure();
    }
    ensureVisible(); schedule(); notifySelect();
    opts.onLayout && opts.onLayout();
    return n;
  }
  // Column width (Home › Rows and Columns › Column width…): every selected column, 40–600 px.
  function setWidth(w) {
    const { ca, cb } = rangeAddr(), next = { ...(tab.widths || {}) };
    for (let c = ca; c <= Math.min(cb, 200); c++) if (w === DEF_W) delete next[c]; else next[c] = Math.max(40, Math.min(600, Math.round(w)));
    tab.widths = next; measure(); ensureVisible(); schedule();
    opts.onWidth && opts.onWidth();
  }
  // AutoFit: as wide as the longest shown text (secrets measure masked). An empty column goes back to the default width.
  let mctx = null;
  function autoFit(ca, cb) {
    if (!mctx) mctx = document.createElement("canvas").getContext("2d");
    const fam = getComputedStyle(body).fontFamily, next = { ...(tab.widths || {}) };
    for (let c = ca; c <= Math.min(cb, S.cols); c++) {
      const ws = [];
      for (let r = 1; r <= S.maxR; r++) {
        const cell = cellAt(addr(c, r)); if (cell == null || S.hiddenSet.has(r)) continue;
        const t = shownText(c, r); if (!t) continue;
        const o = typeof cell === "object" ? cell : {};
        mctx.font = `${o.i ? "italic " : ""}${o.b ? 700 : 400} ${o.fs ? +o.fs * 1.2 : 13.5}px ${fontStack(o.ff) || fam}`;
        ws.push(mctx.measureText(t).width + 12 * (o.ind || 0));
      }
      if (ws.length) next[c] = fitWidth(ws); else delete next[c];
    }
    tab.widths = next; measure(); schedule();
    opts.onWidth && opts.onWidth();
  }
  // Zoom to z (0.5–2). at = { x, y } screen point (inside the scroller) that stays put, e.g. under the mouse for Ctrl+wheel.
  function setZoom(z, at) {
    z = clampZoom(z); if (Math.abs(z - S.z) < 0.001) return S.z;
    const ax = at ? at.x : 0, ay = at ? at.y : 0, lx = (scroll.scrollLeft + ax) / S.z, ly = (scroll.scrollTop + ay) / S.z;
    S.z = z; inner.style.zoom = z === 1 ? "" : String(z);
    scroll.scrollLeft = lx * z - ax; scroll.scrollTop = ly * z - ay;
    schedule();
    return z;
  }
  // Zoom to Selection: the selected range fills the window (within 50–200%), then scroll to it.
  function zoomToSelection() {
    const sel = rangeAddr(), rb = Math.min(sel.rb, Math.max(S.maxR, sel.ra)), cb = Math.min(sel.cb, S.cols);
    const w = S.colX[cb + 1] - S.colX[sel.ca], h = y0(rb) - y0(sel.ra) + ROW_H;
    const z = setZoom(fitZoom(w + S.hw, h + S.hh, scroll.clientWidth, scroll.clientHeight));
    scroll.scrollLeft = S.colX[sel.ca] * z; scroll.scrollTop = (y0(sel.ra) - S.hh) * z;
    schedule();
    return z;
  }
  // Ctrl+wheel / trackpad pinch zooms the grid instead of the page.
  scroll.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return; // a pinch arrives as Ctrl+wheel too; Cmd+wheel on a Mac stays a normal scroll
    e.preventDefault();
    const d = Math.max(-25, Math.min(25, e.deltaMode ? e.deltaY * 25 : e.deltaY)); // one mouse notch ≈ 15%, a pinch is smooth
    const r = scroll.getBoundingClientRect(), z = setZoom(S.z * Math.exp(-d * 0.006), { x: e.clientX - r.left, y: e.clientY - r.top });
    opts.onZoom && opts.onZoom(z, "wheel");
  }, { passive: false });
  function setFreeze(r, c) {
    if (r == null) { r = S.cur.r - 1; c = S.cur.c - 1; } // "up to the current cell"
    tab.freeze = r || c ? { r: Math.max(0, r | 0), c: Math.max(0, c | 0) } : undefined;
    measure(); ensureVisible(); schedule();
    opts.onLayout && opts.onLayout();
  }
  function setFilter(c, hide) { // hide: shown values to hide in column c ([] or null clears it)
    const next = { ...(tab.filter || {}) };
    if (hide && hide.length) next[c] = { hide: [...hide] }; else delete next[c];
    tab.filter = Object.keys(next).length ? next : undefined;
    S.filterDirty = true;
    if (S.hiddenSet.has(S.cur.r)) { S.cur = { c: S.cur.c, r: 1 }; S.anchor = { ...S.cur }; }
    measure();
    if (S.hiddenSet.has(S.cur.r)) { S.cur = { c: S.cur.c, r: 1 }; S.anchor = { ...S.cur }; }
    ensureVisible(); schedule(); notifySelect();
    opts.onLayout && opts.onLayout();
  }

  measure(); schedule();
  return {
    setTab(t) { tab = t; S.dupRange = null; S.dupSet = new Set(); S.filterDirty = true; S.undo = []; S.redo = []; S.cur = { c: 1, r: 1 }; S.anchor = { c: 1, r: 1 }; scroll.scrollTop = 0; scroll.scrollLeft = 0; measure(); schedule(); notifySelect(); },
    refresh() { measure(); schedule(); },
    focus() { keys.focus({ preventScroll: true }); },
    // Set many raw values as one undo step: [{ a, raw }].
    setMany(list) { if (opts.readOnly) return; apply(list.map(({ a, raw }) => { const before = cellAt(a); return { a, before, after: withRaw(before, raw) }; })); },
    select, setRaw, toggle, attachBar, mapCells, fill, insertDelete, undo,
    clearUndo() { S.undo = []; S.redo = []; }, copyText, paste, startEdit, sort, setFreeze, freeze: fz, setFilter,
    applyChanges(ch) { if (!opts.readOnly) apply(ch); },
    shownText,
    // Highlight Duplicates in range (null clears). Returns how many cells are highlighted.
    setDupes(range) { S.dupRange = range; S.dupSet = range ? duplicateCells(tab.cells, range, shownText) : new Set(); S.dupDirty = false; schedule(); return S.dupSet.size; },
    dupesOn: () => !!S.dupRange,
    hide, setWidth, setZoom, zoomToSelection, zoom: () => S.z, autoFit: (ca, cb) => { if (ca == null) { const r = rangeAddr(); ca = r.ca; cb = r.cb; } autoFit(ca, Math.min(cb ?? ca, S.cols)); },
    colWidth: (c) => (tab.widths && tab.widths[c]) || DEF_W,
    filterValues: (c) => columnValues(c, S.maxR, shownText),
    filterOf: (c) => (tab.filter && tab.filter[c] ? tab.filter[c].hide : []),
    filteredCount: () => activeColumns(tab.filter).length,
    hiddenCount: () => S.hidden.length,
    isHidden: (r) => S.hiddenSet.has(r),
    tabObj: () => tab,
    // Data › Reapply: re-run the filters over the current values (rows edited since show/hide again).
    reapplyFilters() { S.filterDirty = true; measure(); if (S.hiddenSet.has(S.cur.r)) { S.cur = { c: S.cur.c, r: 1 }; S.anchor = { ...S.cur }; } ensureVisible(); schedule(); notifySelect(); },
    setView(v) {
      Object.assign(V, v);
      S.hh = V.heads ? HEAD_H : 0; S.hw = V.heads ? ROWHEAD_W : 0;
      root.classList.toggle("nohead", !V.heads); root.classList.toggle("nogrid", !V.grid); root.classList.toggle("eye", !!V.eye);
      measure(); schedule();
    },
    clearFilters() { tab.filter = undefined; S.filterDirty = true; measure(); ensureVisible(); schedule(); notifySelect(); opts.onLayout && opts.onLayout(); },
    current: curAddr, range: rangeAddr,
    destroy() { for (const t of ["keyup", "click", "select"]) document.removeEventListener(t, tipCaret, true); window.removeEventListener("pointermove", onDrag); window.removeEventListener("pointerup", onUp); ro && ro.disconnect(); host.innerHTML = ""; },
  };
}
