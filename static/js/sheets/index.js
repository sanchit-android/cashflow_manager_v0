// PlannedOut Sheets: private, always-saved spreadsheets inside the app (shared by /app and /appv2).
// Loaded on demand when the Sheets tab opens, so Home and the Ledger never pay for it.
//
// Storage reuses the app's encrypted records: one "sheetbook" record per workbook (name, tab order) and one
// "sheettab" record per tab (cells, column widths). The server only sees the record type, so it can enforce the
// free tier (1 workbook × 1 tab) without reading anything.
import { Calc, FUNCTION_NAMES, addr, parseAddr, isErr, literal } from "./formula.js";
import { mountGrid, displayValue } from "./grid.js";
import { toXlsx, toCsv, download } from "./export.js";
import { TEMPLATES } from "./templates.js";
import { mountRibbon, ICONS, FILL_COLORS, FONT_COLORS } from "./ribbon.js";
import { sortByKeys, usedSize } from "./sort.js";
import { currentRegion, splitText, textToColumns, removeDuplicates } from "./data.js";
import { BORDER_KINDS, borderChanges, convertToNumber, convertToText, zoomStep, clampZoom, tidy, clearFormat, clearContent, autoSumRange, autoSumCells, stepDecimals, stepFontSize, adjustRefs, findMatches, replaceText } from "./editing.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rawOf = (cell) => (cell && typeof cell === "object" ? cell.v : cell);
const LOCK = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const ago = (iso) => { if (!iso) return ""; const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" }); };

let editorActions = {}, ribbon = null, ctx, root, view = { book: null, tab: null }, grid = null, calc = null, saveTimers = new Map(), status = "saved", payCfg = null;

/** ctx: { store, ent, track, readXlsx, api, signedIn } */
export function mountSheets(host, context) {
  ctx = context; root = host;
  root.dataset.view = "sheets";
  handleReturnFromPayment();
  const remembered = (() => { try { return sessionStorage.getItem("po-sheets-book"); } catch (e) { return null; } })();
  if (view.book && bookRec(view.book)) openBook(view.book, view.tab);
  else if (remembered && bookRec(remembered)) openBook(remembered);
  else home();
}
export function unmountSheets() { flushAll(); dropRibbon(); if (document.fullscreenElement && root && root.contains(document.fullscreenElement)) document.exitFullscreen().catch(() => {}); if (grid) { grid.destroy(); grid = null; } }
// Make the editor end at the bottom of the window, so ribbon, grid and tabs all fit without scrolling the page.
function fitEditor() {
  const ed = root && root.querySelector(".sh-ed"); if (!ed) return;
  if (document.fullscreenElement === ed) { ed.style.height = window.innerHeight + "px"; return; }
  const top = ed.getBoundingClientRect().top + window.scrollY;
  ed.style.height = Math.max(260, window.innerHeight - top - 8) + "px"; // resize also fires on browser zoom / resolution change
}
let fitBound = false;
function dropRibbon() { if (ribbon) { ribbon.destroy(); ribbon = null; } }
// Apply View › Show / Highlight / Eye Protection to the open editor and tick the ribbon to match.
function applyView() {
  if (!root || !grid) return;
  const bar = root.querySelector(".sh-fbar"); if (bar) bar.hidden = !viewPrefs.fbar;
  grid.setView({ heads: viewPrefs.heads, grid: viewPrefs.grid, hl: viewPrefs.hl, eye: viewPrefs.eye });
  if (ribbon) for (const k of ["fbar", "grid", "heads"]) ribbon.setCheck(`view.show.${k}`, viewPrefs[k]);
}
// Full Screen: refit the editor and light the button when the browser enters or leaves it (Esc too).
document.addEventListener("fullscreenchange", () => {
  fitEditor(); requestAnimationFrame(fitEditor);
  if (ribbon && grid && root) { const c = tabRec(view.tab)?.data.cells?.[grid.current()]; ribbon.setState(cellState(c)); }
});

// ---------- data ----------
const books = () => ctx.store.ofType("sheetbook").sort((a, b) => String(b.data.updated || "").localeCompare(String(a.data.updated || "")));
const bookRec = (id) => ctx.store.ofType("sheetbook").find((r) => r.id === id);
const tabRec = (id) => ctx.store.ofType("sheettab").find((r) => r.id === id);
const tabsOf = (bookId) => { const b = bookRec(bookId); if (!b) return []; const all = ctx.store.ofType("sheettab").filter((t) => t.data.book === bookId); const order = b.data.tabs || []; return all.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id)); };
const allTabsCount = () => ctx.store.ofType("sheettab").length;
const isPro = () => !!(ctx.ent && ctx.ent.sheets_pro) || ctx.store.isDemo;
const canAddBook = () => isPro() || books().length === 0;
const canAddTab = () => isPro() || allTabsCount() === 0;

async function saveBook(id, data) { const [rid] = await ctx.store.save({ id, type: "sheetbook", data: { ...data, updated: new Date().toISOString() } }); return rid; }
async function saveTabNow(id) {
  const t = tabRec(id); if (!t) return;
  await ctx.store.save({ id, type: "sheettab", data: t.data });
}
function queueSave(tabId) {
  setStatus("saving");
  clearTimeout(saveTimers.get(tabId));
  saveTimers.set(tabId, setTimeout(async () => {
    saveTimers.delete(tabId);
    try {
      await saveTabNow(tabId);
      const b = bookRec(view.book); if (b) await saveBook(b.id, b.data);
      if (!saveTimers.size) setStatus("saved");
    } catch (e) { setStatus("error", e.message); }
  }, 900));
}
function flushAll() { for (const [id, t] of saveTimers) { clearTimeout(t); saveTabNow(id).catch(() => {}); } saveTimers.clear(); }
window.addEventListener("beforeunload", (e) => { if (saveTimers.size) { flushAll(); e.preventDefault(); e.returnValue = ""; } });
function setStatus(s, msg) {
  status = s;
  const el = root && root.querySelector("#sh-status");
  if (!el) return;
  el.className = "sh-status " + s;
  el.textContent = s === "saving" ? "Saving…" : s === "error" ? "Couldn't save: " + (msg || "try again") : ctx.store.isDemo ? "Demo: not saved" : ctx.store.isLocal ? "Saved in this browser ✓" : "Saved ✓";
}

// Create a workbook (+ its first tab) from rows, enforcing the free limits on the client too.
async function createBook(name, tabs) {
  if (!canAddBook()) { paywall("book"); return null; }
  const want = tabs.length ? tabs : [{ name: "Sheet1", cells: {} }];
  const keep = isPro() ? want : want.slice(0, 1);
  if (!isPro() && allTabsCount() > 0) { paywall("tab"); return null; }
  try {
    const bookId = crypto.randomUUID(), tabIds = keep.map(() => crypto.randomUUID());
    await ctx.store.save(keep.map((t, i) => ({ id: tabIds[i], type: "sheettab", data: { book: bookId, name: t.name, cells: t.cells, widths: t.widths || {} } })));
    await saveBook(bookId, { name, tabs: tabIds, created: new Date().toISOString() });
    ctx.track && ctx.track("sheets:create");
    return { id: bookId, dropped: want.length - keep.length };
  } catch (e) { if (/Sheets Pro/.test(e.message)) { paywall("book"); return null; } alert(e.message); return null; }
}

// ---------- home (workbooks) ----------
function home() {
  dropRibbon();
  if (grid) { grid.destroy(); grid = null; }
  view = { book: null, tab: null };
  try { sessionStorage.removeItem("po-sheets-book"); } catch (e) { /* ignore */ }
  const list = books(), pro = isPro();
  root.innerHTML = `<section class="sh-home">
    <div class="sh-head"><div><h1>Sheets</h1><p class="muted">Every Excel function, always saved, encrypted on your device. Not even we can read them.</p></div>
      <span class="sh-plan">${pro ? "Sheets Pro ✓" : "Free plan · 1 workbook · 1 tab"}</span></div>
    <div class="sh-top">
      <div class="sh-books"><h2>Your workbooks</h2><div class="sh-grid">
        ${list.map((b) => `<div class="sh-book card" data-open="${b.id}" role="button" tabindex="0" aria-label="Open ${esc(b.data.name)}">
          <div class="sh-thumb" aria-hidden="true"></div><div class="sh-book-name">${esc(b.data.name)}</div>
          <div class="muted small">${(b.data.tabs || []).length} tab${(b.data.tabs || []).length === 1 ? "" : "s"} · ${ago(b.data.updated)}</div>
          <div class="sh-book-acts"><button type="button" class="link-btn" data-rename="${b.id}">Rename</button><button type="button" class="link-btn" data-del="${b.id}">Delete</button></div></div>`).join("")}
        <button type="button" class="sh-new card" id="sh-new"><span class="sh-plus">＋</span><span>New workbook</span>${canAddBook() ? "" : `<span class="sh-pro">${LOCK} Pro</span>`}</button>
      </div></div>
      <div class="sh-import"><h2>Bring your Excel here</h2>
        <label class="sh-drop" id="sh-drop"><input type="file" id="sh-file" accept=".xlsx,.csv" hidden>
          <strong>Drop a .xlsx or .csv here</strong><span class="muted small">${pro ? "Every tab comes across. Formulas arrive as their values." : "Free: the first tab of one file. Pro: whole workbooks."}</span>
          <span class="sh-btn">Choose file</span></label></div>
    </div>
    <h2>Start from a template</h2>
    <div class="sh-templates">${TEMPLATES.map((t, i) => `<button type="button" class="sh-tpl card" data-tpl="${i}"><span class="sh-tpl-thumb" style="--tpl:${t.tint}" aria-hidden="true"></span><strong>${esc(t.name)}</strong><span class="muted small">${esc(t.sub)}</span></button>`).join("")}</div>
    ${pro ? "" : `<div class="sh-founding card"><span class="sh-hand">founding member</span><span>Unlimited workbooks and tabs, formulas across tabs and Excel import of whole workbooks.</span><span class="spacer"></span><button type="button" class="link-btn" id="sh-seepro">See Pro</button></div>`}
  </section>`;
  root.querySelectorAll("[data-open]").forEach((el) => {
    const go = (e) => { if (e.target.closest("button")) return; openBook(el.dataset.open); };
    el.onclick = go; el.onkeydown = (e) => { if (e.key === "Enter") go(e); };
  });
  root.querySelectorAll("[data-rename]").forEach((b) => (b.onclick = async () => {
    const r = bookRec(b.dataset.rename), name = prompt("Workbook name", r.data.name);
    if (name && name.trim()) { await saveBook(r.id, { ...r.data, name: name.trim().slice(0, 80) }); home(); }
  }));
  root.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    const r = bookRec(b.dataset.del);
    if (!confirm(`Delete "${r.data.name}" and all its tabs? This can't be undone.`)) return;
    const tabs = tabsOf(r.id);
    await ctx.store.save([...tabs.map((t) => ({ id: t.id, type: "sheettab", deleted: true })), { id: r.id, type: "sheetbook", deleted: true }]);
    ctx.track && ctx.track("sheets:delete");
    home();
  }));
  root.querySelector("#sh-new").onclick = async () => { const r = await createBook("Untitled workbook", []); if (r) openBook(r.id); };
  root.querySelectorAll("[data-tpl]").forEach((b) => (b.onclick = async () => {
    const t = TEMPLATES[+b.dataset.tpl];
    const r = await createBook(t.name, t.tabs.map((x) => ({ name: x.name, cells: rowsToCells(x.rows), widths: x.widths })));
    if (r) { ctx.track && ctx.track("sheets:template:" + t.key); openBook(r.id); }
  }));
  const file = root.querySelector("#sh-file"), drop = root.querySelector("#sh-drop");
  file.onchange = () => file.files[0] && importFile(file.files[0]);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) importFile(f); };
  const sp = root.querySelector("#sh-seepro"); if (sp) sp.onclick = () => paywall("see");
}

export function rowsToCells(rows) {
  const cells = {};
  rows.forEach((row, r) => row.forEach((v, c) => {
    if (v == null || v === "") return;
    cells[addr(c + 1, r + 1)] = typeof v === "object" ? v : String(v);
  }));
  return cells;
}
function parseCsv(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
async function importFile(f) {
  const name = f.name.replace(/\.(xlsx|csv)$/i, "").slice(0, 80) || "Imported";
  try {
    let tabs = [];
    if (/\.csv$/i.test(f.name)) tabs = [{ name: "Sheet1", cells: rowsToCells(parseCsv((await f.text()).replace(/^﻿/, ""))) }];
    else {
      const bookX = await ctx.readXlsx(await f.arrayBuffer());
      for (const sn of bookX.sheetNames) {
        const rows = bookX.sheet(sn).rows().map((r) => r.map((v) => (v == null ? "" : typeof v === "number" || typeof v === "boolean" ? String(v) : String(v))));
        tabs.push({ name: sn.slice(0, 40), cells: rowsToCells(rows) });
      }
    }
    if (!tabs.length) { alert("That file looks empty."); return; }
    const r = await createBook(name, tabs);
    if (!r) return;
    ctx.track && ctx.track("sheets:import");
    openBook(r.id);
    if (r.dropped) setTimeout(() => notice(`Imported the first tab. ${r.dropped} more tab${r.dropped === 1 ? "" : "s"} need Sheets Pro.`, "Unlock", () => paywall("tab")), 300);
  } catch (e) { alert("Couldn't read that file: " + e.message); }
}

// ---------- editor ----------
function openBook(bookId, tabId) {
  const b = bookRec(bookId); if (!b) return home();
  const tabs = tabsOf(bookId);
  if (!tabs.length) return home();
  view = { book: bookId, tab: tabId && tabs.some((t) => t.id === tabId) ? tabId : (b.data.active && tabs.some((t) => t.id === b.data.active) ? b.data.active : tabs[0].id) };
  try { sessionStorage.setItem("po-sheets-book", bookId); } catch (e) { /* ignore */ }
  const getTab = (k) => {
    const list = tabsOf(view.book);
    const t = list.find((x) => x.id === k) || list.find((x) => x.data.name.toLowerCase() === String(k).toLowerCase());
    return t ? { id: t.id, name: t.data.name, cells: t.data.cells || (t.data.cells = {}), widths: t.data.widths, freeze: t.data.freeze, filter: t.data.filter, hideRows: t.data.hideRows, hideCols: t.data.hideCols } : null;
  };
  calc = new Calc(getTab);
  root.innerHTML = `<section class="sh-ed">
    <div class="sh-bar">
      <button type="button" class="link-btn" id="sh-back">← All workbooks</button>
      <h1 class="sh-title" id="sh-title" title="Rename">${esc(b.data.name)}</h1>
      <span id="sh-status" class="sh-status saved"></span>
      ${ctx.store.isDemo || ctx.store.isLocal ? "" : `<span class="sh-e2e" title="Cells are encrypted on this device before they're saved. We can't read them.">${LOCK} End-to-end encrypted</span>`}
      <span class="spacer"></span>
      <div class="sh-menu-wrap"><button type="button" id="sh-export" aria-haspopup="menu">Export ▾</button>
        <div class="sh-menu" id="sh-export-menu" role="menu" hidden><button type="button" role="menuitem" data-exp="xlsx">Excel (.xlsx), all tabs</button><button type="button" role="menuitem" data-exp="csv">CSV, this tab</button></div></div>
    </div>
    <div class="sh-ribbon" id="sh-ribbon"></div>
    <div class="sh-fbar"><span class="sh-name" id="sh-name">A1</span><span class="sh-fx-label" aria-hidden="true">fx</span>
      <input id="sh-formula" aria-label="Cell contents or formula" spellcheck="false" autocomplete="off" placeholder="Type a value or a formula like =SUM(B2:B9)"></div>
    <div class="sh-gridhost" id="sh-grid"></div>
    <div class="sh-tabs">
      <div class="sh-tablist" role="tablist" id="sh-tablist"></div>
      <button type="button" class="sh-addtab" id="sh-addtab" aria-label="Add a tab">＋</button>
      <span class="spacer"></span><span class="sh-agg muted small" id="sh-agg"></span>
      <span class="sh-zoom" role="group" aria-label="Zoom"><button type="button" id="sh-zout" title="Zoom out (Ctrl+scroll)" aria-label="Zoom out">−</button><button type="button" id="sh-zpct" title="Zoom…">100%</button><button type="button" id="sh-zin" title="Zoom in (Ctrl+scroll)" aria-label="Zoom in">+</button></span>
    </div>
  </section>`;
  setStatus(status === "saving" ? "saving" : "saved");
  const formula = root.querySelector("#sh-formula"), nameBox = root.querySelector("#sh-name");
  const t = getTab(view.tab);
  grid = mountGrid(root.querySelector("#sh-grid"), {
    tab: t, calc,
    onChange: () => { const rec = tabRec(view.tab); rec.data.cells = getTab(view.tab).cells; queueSave(view.tab); if (ribbon) ribbon.setState(cellState(rec.data.cells[grid.current()])); },
    // The grid replaces tab.widths on resize, so read its live tab (the record's copy is the old object).
    onWidth: () => { const rec = tabRec(view.tab), w = grid.tabObj().widths; if (w && Object.keys(w).length) rec.data.widths = w; else delete rec.data.widths; queueSave(view.tab); },
    onLayout: () => {
      const rec = tabRec(view.tab), live = grid.tabObj();
      for (const k of ["freeze", "filter", "hideRows", "hideCols"]) { if (live[k]) rec.data[k] = live[k]; else delete rec.data[k]; }
      queueSave(view.tab); filterLabel();
    },
    onFind: (mode) => (mode === "goto" ? gotoDialog() : findDialog(mode)),
    onHide: (axis, on) => hideCmd(axis, on),
    onHeaderMenu: (axis, x, y) => headerMenu(axis, x, y),
    onTrack: (e) => ctx.track && ctx.track("sheets:" + e),
    onZoom: (z, how) => zoomChanged(z, how),
    onSelect: (a, raw, cell, range) => {
      nameBox.textContent = range.label;
      if (document.activeElement !== formula) formula.value = cell && typeof cell === "object" && cell.s ? "" : raw;
      formula.placeholder = cell && typeof cell === "object" && cell.s ? "Secret cell: double-click to reveal" : "Type a value or a formula like =SUM(B2:B9)";
      aggregate(range);
      if (ribbon) ribbon.setState(cellState(cell));
    },
    onEditing: (v) => { formula.value = v; },
  });
  grid.attachBar(formula); // typing "=" in the formula bar lets you click cells into the formula too
  root.querySelector("#sh-zout").onclick = () => zoomTo(zoomStep(grid.zoom(), -1), "button");
  root.querySelector("#sh-zin").onclick = () => zoomTo(zoomStep(grid.zoom(), 1), "button");
  root.querySelector("#sh-zpct").onclick = () => zoomDialog();
  // Grid keeps its own tab object; keep the record pointing at the same cells object.
  const rec0 = tabRec(view.tab); rec0.data.cells = t.cells;
  formula.onkeydown = (e) => {
    if (e.key === "Enter") { e.preventDefault(); grid.setRaw(grid.current(), formula.value); grid.focus(); }
    else if (e.key === "Escape") { e.preventDefault(); grid.focus(); }
  };
  root.querySelector("#sh-back").onclick = () => { flushAll(); home(); };
  root.querySelector("#sh-title").onclick = async () => {
    const name = prompt("Workbook name", bookRec(view.book).data.name);
    if (name && name.trim()) { const r = bookRec(view.book); await saveBook(r.id, { ...r.data, name: name.trim().slice(0, 80) }); root.querySelector("#sh-title").textContent = name.trim(); }
  };
  const exp = root.querySelector("#sh-export"), menu = root.querySelector("#sh-export-menu");
  exp.onclick = () => { menu.hidden = !menu.hidden; };
  document.addEventListener("click", (e) => { if (!e.target.closest(".sh-menu-wrap")) menu.hidden = true; });
  mountEditorRibbon(getTab);
  restoreZoom();
  fitEditor(); requestAnimationFrame(fitEditor);
  if (!fitBound) { fitBound = true; window.addEventListener("resize", fitEditor); }
  menu.querySelectorAll("[data-exp]").forEach((b) => (b.onclick = () => { menu.hidden = true; exportAs(b.dataset.exp, getTab); }));
  root.querySelector("#sh-addtab").onclick = addTab;
  drawTabs();
  grid.focus();
  ctx.track && ctx.track("sheets:open");
}

function filterLabel() {
  if (!root || !grid) return;
  const n = grid.filteredCount(), hid = grid.hiddenCount();
  root.querySelectorAll('.rb-btn[data-id="home.filter"], .rb-btn[data-id="data.filter"]').forEach((b) => {
    const l = b.querySelector(".rb-label"); if (l) l.textContent = n ? `Filter (${n})` : "Filter";
    b.classList.toggle("on", !!n);
    b.title = n ? `${hid} row${hid === 1 ? "" : "s"} hidden by filters` : "Show only some rows, by the values in this column";
  });
}

// View › Show / Highlight / Eye Protection: per-user (this browser), like the remembered ribbon tab.
const LS_VIEW = "po-sheets-view", VIEW_DEFAULT = { fbar: true, grid: true, heads: true, hl: false, eye: false };
let viewPrefs = (() => { try { return { ...VIEW_DEFAULT, ...JSON.parse(localStorage.getItem(LS_VIEW) || "{}") }; } catch (e) { return { ...VIEW_DEFAULT }; } })();
const saveView = () => { try { localStorage.setItem(LS_VIEW, JSON.stringify(viewPrefs)); } catch (e) { /* ignore */ } };
const viewState = () => ({ dupes: !!(grid && grid.dupesOn()), vHl: viewPrefs.hl, vEye: viewPrefs.eye, vFs: !!(root && document.fullscreenElement === root.querySelector(".sh-ed")) });
const cellState = (cell) => ({ ...(cell && typeof cell === "object" ? { b: cell.b, i: cell.i, u: cell.u, x: cell.x, s: cell.s, f: cell.f, al: cell.al, fs: cell.fs ? String(cell.fs) : "", ff: cell.ff || "", bg: cell.bg, fc: cell.fc } : {}), ...viewState() });

function exportAs(kind, getTab) {
  const bk = bookRec(view.book), list = tabsOf(view.book).map((x) => getTab(x.id)), v = (tid, a) => calc.value(tid, a);
  if (kind === "xlsx") download(toXlsx(list, v), `${bk.data.name}.xlsx`);
  else download(toCsv(getTab(view.tab), v), `${bk.data.name} - ${getTab(view.tab).name}.csv`);
  ctx.track && ctx.track("sheets:export:" + kind);
}

// The Excel-style ribbon (SHEETS-RIBBON-PLAN.md, P0/P1). An id listed here is enabled; everything else stays greyed.
function mountEditorRibbon(getTab) {
  dropRibbon();
  const track = (e) => ctx.track && ctx.track("sheets:" + e);
  const refresh = () => { const c = tabRec(view.tab).data.cells[grid.current()]; ribbon && ribbon.setState(cellState(c)); };
  const act = (fn) => () => { fn(); refresh(); grid.focus(); };
  const fmt = (f) => act(() => grid.toggle("f", f));
  const sort = (dir) => act(() => {
    const n = grid.sort(dir);
    if (!n) notice("Nothing to sort yet: add a few rows under the header first."); else track("sort");
  });
  const freeze = (r, c) => act(() => { if (r == null) grid.setFreeze(); else grid.setFreeze(r, c); track("freeze"); });
  const align = (v) => act(() => { const c = tabRec(view.tab).data.cells[grid.current()]; grid.toggle("al", c && c.al === v ? null : v); track("align"); });
  const fillCmd = (dir) => act(() => { if (!grid.fill(dir)) notice(dir === "down" ? "Select cells under the one to copy, or a cell under a filled one." : "Select cells right of the one to copy, or a cell right of a filled one."); else track("fill"); });
  const autosum = (fn) => act(() => {
    const rg = grid.range(), one = rg.ca === rg.cb && rg.ra === rg.rb;
    if (one) {
      const src = autoSumRange((c, r) => calc.value(view.tab, addr(c, r)), rg.ca, rg.ra);
      grid.setRaw(addr(rg.ca, rg.ra), `=${fn}(${src || ""})`);
      if (!src) notice("No numbers right above or left of this cell: type the range inside the brackets.");
    } else {
      for (const x of autoSumCells(rg, fn)) grid.setRaw(x.a, x.formula);
    }
    track("autosum");
  });
  // Insert/delete rows or columns at the selection; formulas here and in other tabs that point at this tab follow.
  const rowsCols = (axis, del) => act(() => {
    const name = tabRec(view.tab).data.name.toLowerCase();
    const op = grid.insertDelete(axis, del, (raw, o) => adjustRefs(raw, { ...o, hits: (sh) => sh == null || sh.toLowerCase() === name }));
    if (!op) { notice(axis === "r" ? "The sheet is full: no room for more rows." : "The sheet is full: no room for more columns."); return; }
    let others = 0;
    for (const t of tabsOf(view.book)) {
      if (t.id === view.tab || !t.data.cells) continue;
      let changed = false;
      for (const [a, cell] of Object.entries(t.data.cells)) {
        const raw = rawOf(cell); if (typeof raw !== "string" || raw[0] !== "=") continue;
        const nr = adjustRefs(raw, { ...op, hits: (sh) => sh != null && sh.toLowerCase() === name });
        if (nr !== raw) { t.data.cells[a] = cell && typeof cell === "object" ? { ...cell, v: nr } : nr; changed = true; }
      }
      if (changed) { others++; queueSave(t.id); }
    }
    calc.reset(); grid.refresh();
    if (others) { grid.clearUndo(); notice(`Formulas in ${others} other tab${others === 1 ? "" : "s"} were updated too, so this can't be undone.`); }
    track(`${axis === "r" ? "rows" : "cols"}:${del ? "delete" : "insert"}`);
  });
  const clip = async (cut) => {
    const text = grid.copyText(cut);
    try { await navigator.clipboard.writeText(text); } catch { notice(`Use ${cut ? "Ctrl+X" : "Ctrl+C"} here: the browser blocked the clipboard.`); }
    track(cut ? "cut" : "copy"); grid.focus();
  };
  const pasteFrom = async (mode) => {
    let text = null;
    try { text = await navigator.clipboard.readText(); } catch { /* blocked: fall through */ }
    if (text == null) { notice("The browser blocked reading the clipboard: press Ctrl+V instead."); return; }
    grid.paste(text, mode); refresh(); grid.focus(); track("paste" + (mode ? ":" + mode : ""));
  };
  const actions = {
    "file.open": () => { flushAll(); home(); },
    "file.rename": () => root.querySelector("#sh-title").click(),
    "file.export.xlsx": () => exportAs("xlsx", getTab),
    "file.export.csv": () => exportAs("csv", getTab),
    "home.bold": act(() => grid.toggle("b")),
    "home.italic": act(() => grid.toggle("i")),
    "home.numfmt": (v) => fmt(v)(),
    "home.fmt.inr": fmt("inr"), "home.fmt.usd": fmt("usd"), "home.fmt.pct": fmt("pct"),
    "home.fmt.num": fmt("num"), "home.fmt.date": fmt("date"), "home.fmt.plain": fmt(""),
    "home.secret": act(() => grid.toggle("s")),
    "home.filter": filterDialog, "data.filter": filterDialog,
    "sort.asc": sort("asc"), "sort.desc": sort("desc"),
    "freeze.1,0": freeze(1, 0), "freeze.2,0": freeze(2, 0), "freeze.0,1": freeze(0, 1), "freeze.0,0": freeze(0, 0), "freeze.cur": freeze(),
    "fx.insert": fxList,
    // P2 — Home tab
    "home.cut": () => clip(true), "home.copy": () => clip(false),
    "home.paste.all": () => pasteFrom(), "home.paste.values": () => pasteFrom("values"), "home.paste.transpose": () => pasteFrom("transpose"),
    "home.underline": act(() => { grid.toggle("u"); track("underline"); }),
    "home.strike": act(() => { grid.toggle("x"); track("strike"); }),
    "home.size": (v) => act(() => { grid.toggle("fs", v ? +v : null); track("fontsize"); })(),
    "home.grow": act(() => grid.mapCells((b) => tidy({ ...b, fs: stepFontSize(b.fs, 1) === 11 ? undefined : stepFontSize(b.fs, 1) }))),
    "home.shrink": act(() => grid.mapCells((b) => tidy({ ...b, fs: stepFontSize(b.fs, -1) === 11 ? undefined : stepFontSize(b.fs, -1) }))),
    "home.clear.all": act(() => { grid.mapCells(() => undefined); track("clear"); }),
    "home.clear.formats": act(() => { grid.mapCells((b, before) => clearFormat(before)); track("clear"); }),
    "home.clear.contents": act(() => { grid.mapCells((b, before) => clearContent(before)); track("clear"); }),
    "home.alLeft": align("l"), "home.alCenter": align("c"), "home.alRight": align("r"),
    "home.indentIn": act(() => grid.mapCells((b) => tidy({ ...b, ind: Math.min(8, (b.ind || 0) + 1) }))),
    "home.indentOut": act(() => grid.mapCells((b) => tidy({ ...b, ind: Math.max(0, (b.ind || 0) - 1) || undefined }))),
    "home.decUp": act(() => { grid.mapCells((b) => tidy({ ...b, dp: stepDecimals(b.dp, 1) })); track("decimals"); }),
    "home.decDown": act(() => { grid.mapCells((b) => tidy({ ...b, dp: stepDecimals(b.dp, -1) })); track("decimals"); }),
    "home.rows.insert": rowsCols("r", false), "home.cols.insert": rowsCols("c", false),
    "home.rows.delete": rowsCols("r", true), "home.cols.delete": rowsCols("c", true),
    "ins.row": rowsCols("r", false), "ins.col": rowsCols("c", false),
    "home.find.find": () => findDialog("find"), "home.find.replace": () => findDialog("replace"), "home.find.goto": gotoDialog,
    "home.fill.down": fillCmd("down"), "home.fill.right": fillCmd("right"),
    "home.autosum.sum": autosum("SUM"), "home.autosum.avg": autosum("AVERAGE"), "home.autosum.count": autosum("COUNT"),
    "home.autosum.max": autosum("MAX"), "home.autosum.min": autosum("MIN"),
    "view.normal": () => grid.focus(),
    // Hide / unhide, column width, AutoFit (Home › Cells › Rows and Columns; also the header right-click menu)
    "home.rows.hide": () => hideCmd("r", true), "home.rows.unhide": () => hideCmd("r", false),
    "home.cols.hide": () => hideCmd("c", true), "home.cols.unhide": () => hideCmd("c", false),
    "home.cols.width": () => widthDialog(),
    "home.cols.autofit": () => { grid.autoFit(); track("cols:autofit"); grid.focus(); },
    // Home: font family, borders, Format Conversion (step 5)
    "home.font": (v) => act(() => { grid.toggle("ff", v || null); track("font"); })(),
    "home.convert.num": act(() => convertCmd("num")),
    "home.convert.text": act(() => convertCmd("text")),
    // Data tools (step 4): duplicates, Text to Columns, Custom sort
    "data.dupes.set": act(() => {
      const r = dataRange(); if (!r) { notice("Select some data first."); return; }
      const n = grid.setDupes(r); track("dupes:highlight");
      if (!n) notice(`No duplicates in ${rangeLabel(r)}.`);
    }),
    "data.dupes.clear": act(() => grid.setDupes(null)),
    "data.dupes.remove": () => removeDupesDialog(),
    "data.textCols": () => textColsDialog(),
    "sort.custom": () => customSortDialog(),
    // View › Zoom (step 3)
    "view.zoom": () => zoomDialog(),
    "view.zoom100": () => zoomTo(1, "100"),
    "view.zoomSel": () => { zoomChanged(grid.zoomToSelection(), "selection"); grid.focus(); },
    // Step 1 of the Data / View push (P3 / P4)
    "data.showAll": act(() => { if (!grid.filteredCount()) { notice("No filters to clear on this tab."); return; } grid.clearFilters(); track("filter:showall"); }),
    "data.reapply": act(() => { if (!grid.filteredCount()) { notice("No filters on this tab to reapply."); return; } grid.reapplyFilters(); filterLabel(); track("filter:reapply"); }),
    "view.show.fbar": (on) => setView("fbar", on),
    "view.show.grid": (on) => setView("grid", on),
    "view.show.heads": (on) => setView("heads", on),
    "view.highlight": () => setView("hl", !viewPrefs.hl),
    "view.eye": () => setView("eye", !viewPrefs.eye),
    "view.fullscreen": () => {
      const ed = root.querySelector(".sh-ed");
      if (document.fullscreenElement) { document.exitFullscreen(); return; }
      if (!ed.requestFullscreen) { notice("This browser can't show the editor full screen."); return; }
      ed.requestFullscreen().then(() => track("view:fullscreen"), () => notice("The browser didn't allow full screen."));
    },
  };
  for (const k of BORDER_KINDS) actions[`home.borders.${k}`] = act(() => {
    const r = grid.range();
    if ((r.cb - r.ca + 1) * (r.rb - r.ra + 1) > 50000) { notice("That's a very large selection: select the cells with data first."); return; }
    grid.applyChanges(borderChanges(tabRec(view.tab).data.cells, r, k)); track("borders:" + k);
  });
  // Format Conversion: only cells that exist in the selection (fast on whole-column selections).
  const convertCmd = (to) => {
    const r = grid.range(), cells = tabRec(view.tab).data.cells, ch = [];
    for (const a of Object.keys(cells)) {
      const p = parseAddr(a); if (!p || p.c < r.ca || p.c > r.cb || p.r < r.ra || p.r > r.rb) continue;
      const cell = cells[a], v = calc.value(view.tab, a);
      const after = to === "num" ? convertToNumber(cell) : convertToText(cell, v, displayValue(v, cell && typeof cell === "object" ? { ...cell, s: 0 } : cell));
      if (after != null) ch.push({ a, before: cell, after });
    }
    if (!ch.length) { notice(to === "num" ? "Nothing to convert: no text that looks like a number or a date here." : "Nothing to convert: no plain numbers here (formulas are left alone)."); return; }
    grid.applyChanges(ch); track("convert:" + to);
    notice(`Converted ${ch.length} cell${ch.length === 1 ? "" : "s"} to ${to === "num" ? "numbers" : "text"}.`);
  };
  editorActions = actions;
  const setView = (k, on) => {
    viewPrefs = { ...viewPrefs, [k]: !!on }; saveView();
    applyView(); refresh(); grid.focus();
    track(`view:${k}:${on ? "on" : "off"}`);
  };
  for (const [v] of FILL_COLORS) actions[`home.fill.${v ? v.slice(1) : "none"}`] = act(() => { grid.toggle("bg", v || null); track("fill-colour"); });
  const hexOk = (v) => /^#[0-9A-F]{6}$/i.test(v);
  actions["home.fill.custom"] = (v) => hexOk(v) && act(() => { grid.toggle("bg", v); track("fill-colour-custom"); })();
  actions["home.color.custom"] = (v) => hexOk(v) && act(() => { grid.toggle("fc", v); track("font-colour-custom"); })();
  for (const [v] of FONT_COLORS) actions[`home.color.${v ? v.slice(1) : "none"}`] = act(() => { grid.toggle("fc", v || null); track("font-colour"); });
  const quick = `<button type="button" class="rb-q" data-q="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${ICONS.undo}</button>
    <button type="button" class="rb-q" data-q="redo" title="Redo (Ctrl+Y)" aria-label="Redo">${ICONS.redo}</button>
    <button type="button" class="rb-q" title="Print — coming soon" aria-label="Print" aria-disabled="true" disabled>${ICONS.print}</button>`;
  const host = root.querySelector("#sh-ribbon");
  ribbon = mountRibbon(host, { actions, quick, onTab: (id) => track("ribbon:" + id) });
  host.querySelector('[data-q="undo"]').onclick = act(() => grid.undo());
  host.querySelector('[data-q="redo"]').onclick = act(() => grid.undo(true));
  host.querySelector('.rb-btn[data-id="view.normal"]').classList.add("on");
  applyView(); filterLabel(); refresh();
}

// Find / Replace (Ctrl+F / Ctrl+H) in this tab. Docked top-right so the grid stays visible. Secret cells are never searched.
let findBox = null;
function findDialog(mode) {
  if (findBox) findBox.close();
  const back = modal(`<h2 id="fd-h">Find</h2>
    <label class="sh-fd-row">Find <input id="fd-q" spellcheck="false" autocomplete="off"></label>
    <label class="sh-fd-row" id="fd-rrow">Replace with <input id="fd-r" spellcheck="false" autocomplete="off"></label>
    <p class="row small"><label><input type="checkbox" id="fd-case"> Match case</label><label><input type="checkbox" id="fd-whole"> Entire cell</label>
      <label>Look in <select id="fd-in"><option value="v">Values</option><option value="f">Formulas</option></select></label></p>
    <p class="row"><button type="button" class="primary" id="fd-next">Find next</button><button type="button" id="fd-all">Find all</button>
      <button type="button" id="fd-rep">Replace</button><button type="button" id="fd-repall">Replace all</button>
      <button type="button" class="link-btn" id="fd-mode"></button></p>
    <p class="muted small" id="fd-msg" role="status">Secret cells are skipped.</p>`);
  back.classList.add("sh-find"); findBox = back;
  const $ = (id) => back.querySelector(id), msg = $("#fd-msg");
  const setMode = (m) => {
    mode = m; $("#fd-h").textContent = m === "replace" ? "Find and replace" : "Find";
    for (const id of ["#fd-rrow", "#fd-rep", "#fd-repall"]) $(id).hidden = m !== "replace";
    $("#fd-mode").textContent = m === "replace" ? "Find only" : "Replace…";
  };
  setMode(mode);
  $("#fd-mode").onclick = () => setMode(mode === "replace" ? "find" : "replace");
  const prevClose = back.close; back.close = () => { findBox = null; prevClose(); };
  back.querySelector(".sh-x").onclick = back.close;
  const opts = () => ({ matchCase: $("#fd-case").checked, whole: $("#fd-whole").checked });
  const inFormulas = () => $("#fd-in").value === "f";
  const isFormula = (cell) => { const r = rawOf(cell); return typeof r === "string" && r[0] === "="; };
  const text = (a, cell) => (inFormulas() ? String(rawOf(cell) ?? "") : displayValue(calc.value(view.tab, a), cell));
  const matches = () => findMatches(tabRec(view.tab).data.cells, $("#fd-q").value, opts(), text).filter((a) => !grid.isHidden(parseAddr(a).r));
  // Replace edits the cell's text; in Values mode formula cells are left alone so a formula is never broken by accident.
  const replaceable = (a) => { const cell = tabRec(view.tab).data.cells[a]; return cell != null && !(cell && typeof cell === "object" && cell.s) && (inFormulas() || !isFormula(cell)); };
  const newRaw = (a) => replaceText(rawOf(tabRec(view.tab).data.cells[a]) ?? "", $("#fd-q").value, $("#fd-r").value, opts());
  const next = () => {
    const list = matches();
    if (!$("#fd-q").value) { msg.textContent = "Type something to find."; return null; }
    if (!list.length) { msg.textContent = "No matches in this tab."; return null; }
    const cur = parseAddr(grid.current());
    let i = list.findIndex((a) => { const p = parseAddr(a); return p.r > cur.r || (p.r === cur.r && p.c > cur.c); });
    if (i < 0) i = 0;
    grid.select(list[i]); msg.textContent = `${i + 1} of ${list.length}`;
    return list[i];
  };
  $("#fd-next").onclick = () => { next(); ctx.track && ctx.track("sheets:find"); };
  $("#fd-q").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); next(); } };
  $("#fd-all").onclick = () => {
    const list = matches();
    if (!list.length) { msg.textContent = $("#fd-q").value ? "No matches in this tab." : "Type something to find."; return; }
    msg.innerHTML = `${list.length} match${list.length === 1 ? "" : "es"}: ${list.slice(0, 40).map((a) => `<button type="button" class="link-btn" data-go="${a}">${a}</button>`).join(" ")}${list.length > 40 ? " …" : ""}`;
    msg.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => grid.select(b.dataset.go)));
    ctx.track && ctx.track("sheets:find");
  };
  $("#fd-rep").onclick = () => {
    const a = grid.current();
    if (matches().includes(a) && replaceable(a)) { grid.setMany([{ a, raw: newRaw(a) }]); ctx.track && ctx.track("sheets:replace"); }
    next();
  };
  $("#fd-repall").onclick = () => {
    const list = matches().filter(replaceable).map((a) => ({ a, raw: newRaw(a) })).filter((x) => x.raw !== String(rawOf(tabRec(view.tab).data.cells[x.a]) ?? ""));
    if (!list.length) { msg.textContent = "Nothing to replace" + (inFormulas() ? "." : " (formula cells are skipped: set Look in to Formulas)."); return; }
    grid.setMany(list); msg.textContent = `Replaced ${list.length} cell${list.length === 1 ? "" : "s"}. Ctrl+Z undoes it.`;
    ctx.track && ctx.track("sheets:replace");
  };
  const q = $("#fd-q"); q.focus();
}

// Go To (Ctrl+G): a cell like B12 or a range like A1:C20.
// ---------- Data tools (SHEETS-RIBBON-PLAN P3) ----------
const colName = (c) => addr(c, 1).replace(/\d+$/, "");
const rangeLabel = (r) => `${addr(r.ca, r.ra)}:${addr(r.cb, r.rb)}`;
// The range a Data tool works on: the selection, cut down to the used area; one cell = the block of data around it.
function dataRange() {
  const sel = grid.range(), cells = tabRec(view.tab).data.cells || {};
  if (sel.ca === sel.cb && sel.ra === sel.rb) return currentRegion(cells, sel.ca, sel.ra);
  const { maxR, maxC } = usedSize(cells);
  const r = { ca: sel.ca, cb: Math.min(sel.cb, maxC), ra: sel.ra, rb: Math.min(sel.rb, maxR) };
  return r.cb >= r.ca && r.rb >= r.ra ? r : null;
}
// Header row labels for column pickers: "B · Amount" (secret headers stay masked).
const colLabel = (c, r, header) => { const t = header ? grid.shownText(c, r) : ""; return t ? `${colName(c)} · ${t.slice(0, 40)}` : `Column ${colName(c)}`; };

function removeDupesDialog() {
  const r = dataRange(); if (!r) { notice("Select the data to check for duplicates first."); return; }
  if (r.rb - r.ra < 1) { notice("Select at least two rows."); return; }
  let header = r.ra === 1;
  const back = modal(`<h2>Remove duplicates</h2>
    <p class="muted small">In ${rangeLabel(r)}. Rows that repeat in the ticked columns are removed (the first one stays) and the rows below move up. Case is ignored; a row with a secret cell in these columns is always kept.</p>
    <label class="sh-check-row"><input type="checkbox" id="rd-head"${header ? " checked" : ""}> My data has headers</label>
    <p class="row small"><button type="button" class="link-btn" id="rd-all">Select all</button><button type="button" class="link-btn" id="rd-none">Unselect all</button></p>
    <div class="sh-collist" id="rd-cols"></div>
    <p class="row"><button type="button" class="primary" id="rd-ok">Remove duplicates</button></p><p class="muted small" id="rd-msg"></p>`);
  const list = back.querySelector("#rd-cols");
  const draw = () => {
    const was = new Set([...list.querySelectorAll("input:not(:checked)")].map((b) => +b.dataset.c));
    list.innerHTML = Array.from({ length: r.cb - r.ca + 1 }, (_, i) => r.ca + i).map((c) => `<label class="sh-check-row"><input type="checkbox" data-c="${c}"${was.has(c) ? "" : " checked"}> ${esc(colLabel(c, r.ra, header))}</label>`).join("");
  };
  draw();
  back.querySelector("#rd-head").onchange = (e) => { header = e.target.checked; draw(); };
  back.querySelector("#rd-all").onclick = () => list.querySelectorAll("input").forEach((b) => (b.checked = true));
  back.querySelector("#rd-none").onclick = () => list.querySelectorAll("input").forEach((b) => (b.checked = false));
  back.querySelector("#rd-ok").onclick = () => {
    const keys = [...list.querySelectorAll("input:checked")].map((b) => +b.dataset.c);
    if (!keys.length) { back.querySelector("#rd-msg").textContent = "Tick at least one column."; return; }
    const res = removeDuplicates(tabRec(view.tab).data.cells, r, keys, header, (c, rr) => grid.shownText(c, rr));
    back.close();
    if (res.removed) { grid.applyChanges(res.changes); grid.select(addr(r.ca, r.ra)); grid.select(addr(r.cb, r.ra + (header ? 1 : 0) + res.kept - 1), true); }
    notice(res.removed ? `Removed ${res.removed} duplicate row${res.removed === 1 ? "" : "s"}; ${res.kept} unique row${res.kept === 1 ? "" : "s"} remain.` : "No duplicates found.");
    ctx.track && ctx.track("sheets:dupes:remove");
  };
}

function textColsDialog() {
  const sel = grid.range(), cells = tabRec(view.tab).data.cells || {};
  if (sel.ca !== sel.cb) { notice("Text to Columns works on one column at a time: select cells in a single column."); return; }
  const c = sel.ca, reg = sel.ra === sel.rb ? currentRegion(cells, c, sel.ra) : null;
  const ra = reg ? reg.ra : sel.ra, rb = reg ? reg.rb : Math.min(sel.rb, usedSize(cells).maxR);
  if (rb < ra) { notice("Select the cells to split first."); return; }
  const back = modal(`<h2>Text to Columns</h2>
    <p class="muted small">Splits ${addr(c, ra)}:${addr(c, rb)} into this column and the ones to its right. Secret cells and formulas are left alone.</p>
    <div class="row small" role="radiogroup" aria-label="Split by"><label class="sh-check-row"><input type="radio" name="tc-mode" value="d" checked> Delimited</label><label class="sh-check-row"><input type="radio" name="tc-mode" value="f"> Fixed width</label></div>
    <div id="tc-d"><div class="row small">${[["\t", "Tab"], [",", "Comma"], [";", "Semicolon"], [" ", "Space"]].map(([d, l]) => `<label class="sh-check-row"><input type="checkbox" data-d="${esc(d)}"${d === "," ? " checked" : ""}> ${l}</label>`).join("")}
      <label class="sh-check-row">Other <input id="tc-other" maxlength="3" size="3" spellcheck="false" autocomplete="off"></label></div>
      <div class="row small"><label class="sh-check-row"><input type="checkbox" id="tc-run"> Treat consecutive delimiters as one</label><label class="sh-check-row"><input type="checkbox" id="tc-q" checked> Text in "quotes" stays together</label></div></div>
    <div id="tc-f" hidden><label class="sh-fd-row">Break after character <input id="tc-fixed" placeholder="10, 25" spellcheck="false" autocomplete="off"></label></div>
    <div class="sh-tc-prev" id="tc-prev" aria-live="polite"></div>
    <p class="row"><button type="button" class="primary" id="tc-ok">Split</button></p><p class="muted small" id="tc-msg"></p>`);
  const $ = (q) => back.querySelector(q);
  const opts = () => {
    if (back.querySelector("input[name=tc-mode]:checked").value === "f") return { fixed: $("#tc-fixed").value.split(/[,\s]+/).map(Number).filter((n) => n > 0) };
    const d = [...back.querySelectorAll("[data-d]:checked")].map((b) => b.dataset.d).join("") + $("#tc-other").value;
    return { delims: d, consecutive: $("#tc-run").checked, quote: $("#tc-q").checked ? '"' : "" };
  };
  let confirmFor = -1;
  const preview = () => {
    const o = opts(), rows = [];
    for (let r = ra; r <= rb && rows.length < 6; r++) {
      const cell = cells[addr(c, r)], raw = cell && typeof cell === "object" ? cell.v : cell;
      if (raw == null || raw === "") continue;
      if (cell && typeof cell === "object" && cell.s) { rows.push('<tr><td class="muted"><em>secret, skipped</em></td></tr>'); continue; }
      if (String(raw).startsWith("=")) { rows.push('<tr><td class="muted"><em>formula, skipped</em></td></tr>'); continue; }
      rows.push(`<tr>${splitText(String(raw), o).map((p) => `<td>${esc(p)}</td>`).join("")}</tr>`);
    }
    $("#tc-prev").innerHTML = rows.length ? `<table>${rows.join("")}</table>` : '<p class="muted small">Nothing to split.</p>';
    confirmFor = -1; $("#tc-msg").textContent = ""; $("#tc-ok").textContent = "Split";
  };
  back.querySelectorAll("input").forEach((i) => (i.oninput = i.onchange = () => { $("#tc-d").hidden = back.querySelector("input[name=tc-mode]:checked").value !== "d"; $("#tc-f").hidden = !$("#tc-d").hidden; preview(); }));
  preview();
  $("#tc-ok").onclick = () => {
    const o = opts();
    if (!o.fixed && !o.delims) { $("#tc-msg").textContent = "Pick at least one delimiter."; return; }
    if (o.fixed && !o.fixed.length) { $("#tc-msg").textContent = "Type where to break, like 10, 25."; return; }
    const res = textToColumns(cells, c, ra, rb, o);
    if (res.maxParts + c - 1 > 200) { $("#tc-msg").textContent = "That would need more than 200 columns."; return; }
    if (res.overwrite && confirmFor !== res.overwrite) {
      confirmFor = res.overwrite; $("#tc-ok").textContent = "Replace and split";
      $("#tc-msg").textContent = `This replaces ${res.overwrite} filled cell${res.overwrite === 1 ? "" : "s"} to the right. Click again to go ahead (Undo brings them back).`;
      return;
    }
    back.close();
    grid.setMany(res.writes);
    const skipped = res.secret + res.formulas;
    if (skipped) notice(`Split done. Left alone: ${res.secret ? `${res.secret} secret` : ""}${res.secret && res.formulas ? " and " : ""}${res.formulas ? `${res.formulas} formula` : ""} cell${skipped === 1 ? "" : "s"}.`);
    ctx.track && ctx.track("sheets:textcols:" + (o.fixed ? "fixed" : "delimited"));
  };
}

function customSortDialog() {
  const r = dataRange(); if (!r) { notice("Select the data to sort first."); return; }
  let header = r.ra === 1;
  const levels = [{ c: grid.range().ca >= r.ca && grid.range().ca <= r.cb ? grid.range().ca : r.ca, dir: "asc" }];
  const back = modal(`<h2>Custom sort</h2>
    <p class="muted small">Sorts ${rangeLabel(r)} by up to 3 columns: the first decides, the next ones break ties. Rows hidden by a filter stay put.</p>
    <label class="sh-check-row"><input type="checkbox" id="cs-head"${header ? " checked" : ""}> My data has headers</label>
    <div class="sh-sortlevels" id="cs-levels"></div>
    <p class="row"><button type="button" id="cs-add">＋ Add level</button></p>
    <p class="row"><button type="button" class="primary" id="cs-ok">Sort</button></p>`);
  const box = back.querySelector("#cs-levels");
  const cols = () => Array.from({ length: r.cb - r.ca + 1 }, (_, i) => r.ca + i);
  const draw = () => {
    box.innerHTML = levels.map((l, i) => `<div class="sh-sortlevel" data-i="${i}"><span class="muted small">${i ? "Then by" : "Sort by"}</span>
      <select data-k="c" aria-label="Column">${cols().map((c) => `<option value="${c}"${c === l.c ? " selected" : ""}>${esc(colLabel(c, r.ra, header))}</option>`).join("")}</select>
      <select data-k="dir" aria-label="Order"><option value="asc"${l.dir === "asc" ? " selected" : ""}>A → Z, smallest first</option><option value="desc"${l.dir === "desc" ? " selected" : ""}>Z → A, largest first</option></select>
      ${i ? '<button type="button" class="link-btn" data-del aria-label="Remove this level">✕</button>' : ""}</div>`).join("");
    box.querySelectorAll(".sh-sortlevel").forEach((row) => {
      const i = +row.dataset.i;
      row.querySelector('[data-k="c"]').onchange = (e) => (levels[i].c = +e.target.value);
      row.querySelector('[data-k="dir"]').onchange = (e) => (levels[i].dir = e.target.value);
      const del = row.querySelector("[data-del]"); if (del) del.onclick = () => { levels.splice(i, 1); draw(); };
    });
    back.querySelector("#cs-add").disabled = levels.length >= 3;
  };
  draw();
  back.querySelector("#cs-head").onchange = (e) => { header = e.target.checked; draw(); };
  back.querySelector("#cs-add").onclick = () => { if (levels.length < 3) { levels.push({ c: cols().find((c) => !levels.some((l) => l.c === c)) || r.ca, dir: "asc" }); draw(); } };
  back.querySelector("#cs-ok").onclick = () => {
    back.close();
    const range = { ...r, ra: r.ra + (header ? 1 : 0) };
    const ch = sortByKeys(tabRec(view.tab).data.cells, range, levels, (a) => calc.value(view.tab, a), (row) => grid.isHidden(row));
    if (!ch.length) { notice("Nothing to sort: select at least two rows of data."); return; }
    grid.applyChanges(ch);
    ctx.track && ctx.track("sheets:sort:custom:" + levels.length);
  };
}

// ---------- zoom (View › Zoom, the − 100% + control, Ctrl+wheel) ----------
// Saved per tab, like Excel, as a whole percent in the encrypted tab record (100 = not stored).
function restoreZoom() {
  const t = tabRec(view.tab), z = clampZoom((t && t.data.zoom ? t.data.zoom : 100) / 100);
  grid.setZoom(z); zoomLabel(z);
}
function zoomLabel(z) { const b = root && root.querySelector("#sh-zpct"); if (b) b.textContent = Math.round(z * 100) + "%"; }
function zoomTo(z, how) { zoomChanged(grid.setZoom(z), how); grid.focus(); }
let zoomTrackTimer = 0;
function zoomChanged(z, how) {
  zoomLabel(z);
  const rec = tabRec(view.tab), pct = Math.round(z * 100);
  if ((rec.data.zoom || 100) !== pct) { if (pct === 100) delete rec.data.zoom; else rec.data.zoom = pct; queueSave(view.tab); }
  // A wheel or pinch fires many events: count the gesture once.
  clearTimeout(zoomTrackTimer);
  zoomTrackTimer = setTimeout(() => ctx.track && ctx.track("sheets:view:zoom:" + how), how === "wheel" ? 800 : 0);
}
function zoomDialog() {
  const cur = Math.round(grid.zoom() * 100), presets = [200, 150, 125, 100, 90, 75, 50];
  const back = modal(`<h2>Zoom</h2>
    <div class="sh-zoom-presets" role="group" aria-label="Zoom presets">${presets.map((p) => `<button type="button" data-z="${p}"${p === cur ? ' class="on" aria-pressed="true"' : ""}>${p}%</button>`).join("")}<button type="button" data-z="sel">Fit selection</button></div>
    <label class="sh-fd-row">Custom <input id="zm-v" type="number" min="50" max="200" step="5" value="${cur}"> %</label>
    <p class="row"><button type="button" class="primary" id="zm-ok">OK</button></p><p class="muted small" id="zm-msg">50% to 200%. Ctrl+scroll or a pinch zooms too.</p>`);
  back.querySelectorAll("[data-z]").forEach((b) => (b.onclick = () => {
    back.close();
    if (b.dataset.z === "sel") zoomChanged(grid.zoomToSelection(), "selection"); else zoomTo(+b.dataset.z / 100, "dialog");
  }));
  const inp = back.querySelector("#zm-v");
  const ok = () => {
    const v = Math.round(+inp.value);
    if (!(v >= 50 && v <= 200)) { back.querySelector("#zm-msg").textContent = "Type a zoom from 50 to 200."; return; }
    back.close(); zoomTo(v / 100, "dialog");
  };
  back.querySelector("#zm-ok").onclick = ok;
  inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); ok(); } };
  inp.select();
}

// Hide (on) or unhide rows ("r") / columns ("c") at the selection: ribbon, header menu, Ctrl+9 / Ctrl+0 (+Shift).
function hideCmd(axis, on) {
  const n = grid.hide(axis, on), what = axis === "r" ? "row" : "column";
  if (n === -1) notice(`That's too many ${what}s to hide at once: select fewer.`);
  else if (!n && !on) notice(`No hidden ${what}s here. Select the ${what}s on both sides of the hidden ones, then unhide.`);
  else if (n) ctx.track && ctx.track(`sheets:${axis === "r" ? "rows" : "cols"}:${on ? "hide" : "unhide"}`);
  grid.focus();
}

function widthDialog() {
  const { ca, cb } = grid.range(), col = (c) => addr(c, 1).replace(/\d+$/, "");
  const back = modal(`<h2>Column width</h2><label class="sh-fd-row">Width in pixels <input id="cw-w" type="number" min="40" max="600" step="1" value="${grid.colWidth(ca)}"></label>
    <p class="muted small">${ca === cb ? `Column ${col(ca)}` : `Columns ${col(ca)} to ${col(cb)}`}. 40 to 600; the default is 104.</p>
    <p class="row"><button type="button" class="primary" id="cw-ok">OK</button><button type="button" id="cw-fit">AutoFit</button></p><p class="muted small" id="cw-msg"></p>`);
  const inp = back.querySelector("#cw-w");
  const ok = () => {
    const w = Math.round(+inp.value);
    if (!(w >= 40 && w <= 600)) { back.querySelector("#cw-msg").textContent = "Type a width from 40 to 600."; return; }
    back.close(); grid.setWidth(w); ctx.track && ctx.track("sheets:cols:width");
  };
  back.querySelector("#cw-ok").onclick = ok;
  back.querySelector("#cw-fit").onclick = () => { back.close(); grid.autoFit(); ctx.track && ctx.track("sheets:cols:autofit"); };
  inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); ok(); } };
  inp.select();
}

// Right-click on a row / column header: the Excel header menu. Each entry runs the same handler as the ribbon.
function headerMenu(axis, x, y) {
  document.querySelectorAll(".sh-hdrmenu").forEach((m) => m.remove());
  const items = axis === "r"
    ? [["home.rows.insert", "Insert rows above"], ["home.rows.delete", "Delete rows"], null, ["home.rows.hide", "Hide rows", "Ctrl+9"], ["home.rows.unhide", "Unhide rows", "Ctrl+Shift+9"]]
    : [["home.cols.insert", "Insert columns left"], ["home.cols.delete", "Delete columns"], null, ["home.cols.width", "Column width…"], ["home.cols.autofit", "AutoFit column width"], null, ["home.cols.hide", "Hide columns", "Ctrl+0"], ["home.cols.unhide", "Unhide columns", "Ctrl+Shift+0"]];
  const m = document.createElement("div");
  m.className = "sh-menu rb-pop sh-hdrmenu"; m.setAttribute("role", "menu");
  m.innerHTML = items.map((it) => (it ? `<button type="button" role="menuitem" data-mid="${it[0]}">${esc(it[1])}${it[2] ? `<span class="sh-kbd muted small">${it[2]}</span>` : ""}</button>` : '<hr class="sh-menu-sep">')).join("");
  document.body.appendChild(m);
  Object.assign(m.style, { position: "fixed", right: "auto", top: Math.min(y, innerHeight - m.offsetHeight - 8) + "px", left: Math.min(x, innerWidth - m.offsetWidth - 8) + "px" });
  const close = () => { m.remove(); document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", key, true); };
  const out = (e) => { if (!m.contains(e.target)) close(); };
  const key = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); grid.focus(); } };
  document.addEventListener("pointerdown", out, true); document.addEventListener("keydown", key, true);
  m.querySelectorAll("[data-mid]").forEach((b) => (b.onclick = () => { close(); const f = editorActions[b.dataset.mid]; f && f(); }));
  m.querySelector("button").focus();
}

function gotoDialog() {
  const back = modal(`<h2>Go to</h2><label class="sh-fd-row">Cell or range <input id="gt-a" placeholder="B12 or A1:C20" spellcheck="false" autocomplete="off"></label>
    <p class="row"><button type="button" class="primary" id="gt-ok">Go</button></p><p class="muted small" id="gt-msg"></p>`);
  const inp = back.querySelector("#gt-a");
  const go = () => {
    const [a, b] = inp.value.trim().toUpperCase().replace(/\$/g, "").split(":");
    if (!parseAddr(a || "") || (b && !parseAddr(b))) { back.querySelector("#gt-msg").textContent = "Type a cell like B12 or a range like A1:C20."; return; }
    back.close(); grid.select(a); if (b) grid.select(b, true);
    ctx.track && ctx.track("sheets:goto");
  };
  back.querySelector("#gt-ok").onclick = go;
  inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } };
  inp.focus();
}

// Filter the column the cursor is in: tick the values to keep. Row 1 is treated as the header.
function filterDialog() {
  const c = parseAddr(grid.current()).c, col = addr(c, 1).replace(/\d+$/, "");
  const head = rawOf(tabRec(view.tab).data.cells[addr(c, 1)]);
  const values = grid.filterValues(c), hidden = new Set(grid.filterOf(c));
  if (!values.length) { notice("Nothing to filter yet: add a few rows under the header first."); return; }
  const more = grid.filteredCount() - (hidden.size ? 1 : 0);
  const shown = values.slice(0, 500);
  const back = modal(`<h2>Filter column ${col}${head ? ` · ${esc(String(head).slice(0, 40))}` : ""}</h2>
    <p class="muted small">Tick the values to show. Row 1 stays as the header. Formulas still count hidden rows.</p>
    ${values.length > 8 ? `<input type="search" id="flt-q" placeholder="Search values" aria-label="Search values">` : ""}
    <p class="row small"><button type="button" class="link-btn" id="flt-all">Select all</button><button type="button" class="link-btn" id="flt-none">Clear</button></p>
    <div class="sh-fltlist" id="flt-list">${shown.map((v, i) => `<label data-v="${esc(v.value.toLowerCase())}"><input type="checkbox" data-i="${i}" ${hidden.has(v.value) ? "" : "checked"}> <span>${v.value === "" ? '<em class="muted">(blank)</em>' : esc(v.value)}</span><span class="muted small">${v.count}</span></label>`).join("")}</div>
    ${values.length > 500 ? `<p class="muted small">Showing the first 500 of ${values.length} values.</p>` : ""}
    <p class="row"><button type="button" class="primary" id="flt-ok">Apply</button>${hidden.size ? '<button type="button" id="flt-clear">Clear this filter</button>' : ""}${more > 0 ? `<button type="button" class="link-btn" id="flt-clearall">Clear all filters</button>` : ""}</p>`);
  const boxes = [...back.querySelectorAll("[data-i]")];
  const q = back.querySelector("#flt-q");
  if (q) { q.oninput = () => back.querySelectorAll("#flt-list label").forEach((l) => (l.hidden = !l.dataset.v.includes(q.value.toLowerCase()))); q.focus(); }
  const visibleBoxes = () => boxes.filter((b) => !b.closest("label").hidden);
  back.querySelector("#flt-all").onclick = () => visibleBoxes().forEach((b) => (b.checked = true));
  back.querySelector("#flt-none").onclick = () => visibleBoxes().forEach((b) => (b.checked = false));
  back.querySelector("#flt-ok").onclick = () => {
    const hide = boxes.filter((b) => !b.checked).map((b) => shown[+b.dataset.i].value);
    if (hide.length === values.length) { notice("Keep at least one value ticked."); return; }
    back.close(); grid.setFilter(c, hide); ctx.track && ctx.track("sheets:filter");
  };
  const cl = back.querySelector("#flt-clear"); if (cl) cl.onclick = () => { back.close(); grid.setFilter(c, []); };
  const ca = back.querySelector("#flt-clearall"); if (ca) ca.onclick = () => { back.close(); grid.clearFilters(); };
}

function aggregate(range) {
  const el = root.querySelector("#sh-agg"); if (!el) return;
  const { ca, cb, ra, rb } = range;
  if (ca === cb && ra === rb) { el.textContent = ""; return; }
  let sum = 0, n = 0, count = 0;
  const cells = (cb - ca + 1) * (rb - ra + 1);
  if (cells > 20000) { el.textContent = ""; return; }
  for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) {
    if (grid && grid.isHidden(r)) continue; // like Excel's status bar: visible cells only
    const v = calc.value(view.tab, addr(c, r));
    if (v != null && v !== "") count++;
    if (typeof v === "number") { sum += v; n++; }
  }
  el.textContent = n ? `Sum ${sum.toLocaleString("en-IN", { maximumFractionDigits: 2 })} · Average ${(sum / n).toLocaleString("en-IN", { maximumFractionDigits: 2 })} · Count ${count}` : `Count ${count}`;
}

function drawTabs() {
  const list = tabsOf(view.book), el = root.querySelector("#sh-tablist");
  el.innerHTML = list.map((t) => `<button type="button" role="tab" class="sh-tab${t.id === view.tab ? " on" : ""}" aria-selected="${t.id === view.tab}" data-tab="${t.id}">${esc(t.data.name)}</button>`).join("");
  el.querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = () => switchTab(b.dataset.tab);
    b.ondblclick = () => tabMenu(b.dataset.tab, b);
    b.oncontextmenu = (e) => { e.preventDefault(); tabMenu(b.dataset.tab, b); };
  });
  const add = root.querySelector("#sh-addtab");
  add.innerHTML = canAddTab() ? "＋" : `＋<span class="sh-pro-dot" aria-hidden="true">${LOCK}</span>`;
  add.title = canAddTab() ? "Add a tab" : "Add a tab (Sheets Pro)";
}
function switchTab(id) {
  if (id === view.tab) return;
  view.tab = id;
  const b = bookRec(view.book); b.data.active = id;
  const t = tabRec(id);
  grid.setTab({ id: t.id, name: t.data.name, cells: t.data.cells || (t.data.cells = {}), widths: t.data.widths, freeze: t.data.freeze, filter: t.data.filter, hideRows: t.data.hideRows, hideCols: t.data.hideCols });
  restoreZoom(); drawTabs(); grid.focus();
}
async function addTab() {
  if (!canAddTab()) { ctx.track && ctx.track("upgrade:view:tab"); return paywall("tab"); }
  const b = bookRec(view.book), list = tabsOf(view.book);
  let n = list.length + 1; while (list.some((t) => t.data.name.toLowerCase() === `sheet${n}`)) n++;
  const id = crypto.randomUUID();
  try {
    await ctx.store.save({ id, type: "sheettab", data: { book: b.id, name: `Sheet${n}`, cells: {}, widths: {} } });
    await saveBook(b.id, { ...b.data, tabs: [...(b.data.tabs || []), id], active: id });
    switchTab(id);
  } catch (e) { if (/Sheets Pro/.test(e.message)) paywall("tab"); else alert(e.message); }
}
function tabMenu(id, anchor) {
  document.querySelectorAll(".sh-tabmenu").forEach((m) => m.remove());
  const list = tabsOf(view.book), i = list.findIndex((t) => t.id === id), pro = isPro();
  const m = document.createElement("div");
  m.className = "sh-menu sh-tabmenu"; m.setAttribute("role", "menu");
  m.innerHTML = `<button type="button" data-a="rename">Rename</button>
    <button type="button" data-a="dup">${pro ? "" : LOCK + " "}Duplicate</button>
    ${i > 0 ? '<button type="button" data-a="left">Move left</button>' : ""}${i < list.length - 1 ? '<button type="button" data-a="right">Move right</button>' : ""}
    ${list.length > 1 ? '<button type="button" data-a="del" class="danger">Delete tab</button>' : ""}`;
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  Object.assign(m.style, { position: "fixed", left: r.left + "px", bottom: window.innerHeight - r.top + 6 + "px" });
  const close = () => { m.remove(); document.removeEventListener("pointerdown", out); };
  const out = (e) => { if (!m.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener("pointerdown", out), 0);
  m.querySelectorAll("[data-a]").forEach((b) => (b.onclick = async () => {
    close();
    const bk = bookRec(view.book), t = tabRec(id);
    if (b.dataset.a === "rename") {
      const name = prompt("Tab name", t.data.name);
      if (!name || !name.trim()) return;
      if (list.some((x) => x.id !== id && x.data.name.toLowerCase() === name.trim().toLowerCase())) { alert("Another tab already has that name."); return; }
      t.data.name = name.trim().slice(0, 40); calc.reset(); await saveTabNow(id); drawTabs(); grid.refresh();
    } else if (b.dataset.a === "dup") {
      if (!canAddTab()) return paywall("tab");
      const nid = crypto.randomUUID();
      await ctx.store.save({ id: nid, type: "sheettab", data: { book: bk.id, name: (t.data.name + " copy").slice(0, 40), cells: JSON.parse(JSON.stringify(t.data.cells || {})), widths: { ...(t.data.widths || {}) } } });
      const order = [...bk.data.tabs]; order.splice(order.indexOf(id) + 1, 0, nid);
      await saveBook(bk.id, { ...bk.data, tabs: order }); switchTab(nid);
    } else if (b.dataset.a === "left" || b.dataset.a === "right") {
      const order = list.map((x) => x.id), j = order.indexOf(id), k = j + (b.dataset.a === "left" ? -1 : 1);
      [order[j], order[k]] = [order[k], order[j]];
      await saveBook(bk.id, { ...bk.data, tabs: order }); drawTabs();
    } else if (b.dataset.a === "del") {
      if (!confirm(`Delete the tab "${t.data.name}"? This can't be undone.`)) return;
      await ctx.store.save({ id, type: "sheettab", deleted: true });
      await saveBook(bk.id, { ...bk.data, tabs: bk.data.tabs.filter((x) => x !== id) });
      calc.reset();
      if (view.tab === id) { view.tab = null; switchTab(tabsOf(view.book)[0].id); } else drawTabs();
    }
  }));
}

function fxList() {
  const back = modal(`<h2>Functions</h2><p class="muted small">Type them in a cell after <code>=</code>, e.g. <code>=SUMIF(A2:A50,"Food",C2:C50)</code>. References to another tab look like <code>=Budget!B4</code>.</p>
    <input type="search" id="fx-q" placeholder="Search functions" aria-label="Search functions">
    <div class="sh-fxgrid" id="fx-list">${FUNCTION_NAMES.map((f) => `<button type="button" data-f="${f}">${f}</button>`).join("")}</div>`);
  const q = back.querySelector("#fx-q");
  q.oninput = () => back.querySelectorAll("[data-f]").forEach((b) => (b.hidden = !b.dataset.f.includes(q.value.toUpperCase())));
  back.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { back.remove(); const f = root.querySelector("#sh-formula"); f.value = `=${b.dataset.f}(`; f.focus(); }));
  q.focus();
}

// ---------- dialogs ----------
function modal(inner) {
  const back = document.createElement("div");
  back.className = "sh-modal-back";
  back.innerHTML = `<div class="sh-modal card" role="dialog" aria-modal="true"><button type="button" class="sh-x" aria-label="Close">✕</button>${inner}</div>`;
  document.body.appendChild(back);
  const close = () => { back.remove(); document.removeEventListener("keydown", onKey); if (grid) grid.focus(); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  back.addEventListener("click", (e) => { if (e.target === back) close(); });
  back.querySelector(".sh-x").onclick = close;
  back.close = close;
  return back;
}
function notice(text, action, fn) {
  const el = document.createElement("div");
  el.className = "sh-toast"; el.setAttribute("role", "status");
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button" class="link-btn">${esc(action)}</button>` : ""}`;
  document.body.appendChild(el);
  if (action) el.querySelector("button").onclick = () => { el.remove(); fn(); };
  setTimeout(() => el.remove(), 8000);
}

async function paywall(reason) {
  ctx.track && ctx.track("upgrade:view:sheets:" + reason);
  const title = reason === "book" ? "Need another workbook?" : reason === "tab" ? "Need another tab?" : "Sheets Pro";
  const back = modal(`<div class="sh-pay">
    <h2>${title}</h2>
    <p>Your first workbook is free forever. Pro adds unlimited workbooks and tabs, formulas across tabs and Excel import of whole workbooks.</p>
    <div id="pay-body"><p class="muted">Loading price…</p></div>
    <p class="muted small">Encrypted on your device. Only you can read your sheets. One payment, yours for life.</p></div>`);
  const bodyEl = back.querySelector("#pay-body");
  if (ctx.store.isLocal || !ctx.signedIn) {
    bodyEl.innerHTML = `<p><a href="/login/"><button type="button" class="primary">Create a free account to unlock</button></a></p><p class="muted small">Your sheets move into the account with you.</p>`;
    return;
  }
  try { payCfg = payCfg || await ctx.api("/api/pay/config"); } catch (e) { bodyEl.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  if (payCfg.pro) { bodyEl.innerHTML = `<p>You already have Sheets Pro. Reload the page to use it.</p>`; return; }
  const inIndia = (() => { try { return (Intl.DateTimeFormat().resolvedOptions().timeZone || "").startsWith("Asia/Calcutta") || (Intl.DateTimeFormat().resolvedOptions().timeZone || "").startsWith("Asia/Kolkata"); } catch (e) { return true; } })();
  const draw = (rail) => {
    const can = payCfg.rails[rail];
    if (rail === "inr") {
      bodyEl.innerHTML = `<div class="sh-price"><strong>₹${payCfg.inr_price.toLocaleString("en-IN")} once</strong><span class="muted small">UPI, cards, netbanking · ${payCfg.cashfree_mode === "test" ? "test mode" : "secure checkout by Cashfree"}</span></div>
        <label class="sh-phone">Mobile number <span class="muted small">(the payment page needs it)</span><input id="pay-phone" inputmode="tel" autocomplete="tel" maxlength="14" placeholder="98765 43210"></label>
        <p class="row"><button type="button" class="primary" id="pay-go" ${can ? "" : "disabled"}>Unlock</button><button type="button" id="pay-no">Not now</button></p>
        ${payCfg.rails.intl ? `<p class="small"><button type="button" class="link-btn" id="pay-switch">Paying from outside India? $${esc(payCfg.usd_price)}</button></p>` : ""}
        ${can ? "" : `<p class="muted small">Payments in ₹ open soon.</p>`}<p class="error" id="pay-err"></p>`;
    } else {
      bodyEl.innerHTML = `<div class="sh-price"><strong>$${esc(payCfg.usd_price)} once</strong><span class="muted small">Cards and wallets · taxes handled by Dodo Payments</span></div>
        <p class="row"><button type="button" class="primary" id="pay-go" ${can ? "" : "disabled"}>Unlock</button><button type="button" id="pay-no">Not now</button></p>
        ${payCfg.rails.inr ? `<p class="small"><button type="button" class="link-btn" id="pay-switch">Paying from India? ₹${payCfg.inr_price.toLocaleString("en-IN")}</button></p>` : ""}
        ${can ? "" : `<p class="muted small">International payments open soon.</p>`}<p class="error" id="pay-err"></p>`;
    }
    bodyEl.querySelector("#pay-no").onclick = back.close;
    const sw = bodyEl.querySelector("#pay-switch"); if (sw) sw.onclick = () => draw(rail === "inr" ? "intl" : "inr");
    bodyEl.querySelector("#pay-go").onclick = async (e) => {
      const btn = e.currentTarget, err = bodyEl.querySelector("#pay-err");
      btn.disabled = true; btn.textContent = "Opening checkout…"; err.textContent = "";
      ctx.track && ctx.track("upgrade:want:sheets");
      try {
        flushAll();
        const r = await ctx.api("/api/pay/checkout", { method: "POST", body: { sku: "sheets_pro", rail, phone: rail === "inr" ? bodyEl.querySelector("#pay-phone").value : "" } });
        location.href = r.checkout_url; // Dodo's hosted checkout, or our Cashfree page (/pay/cashfree/…)
      } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = "Unlock"; }
    };
  };
  draw(inIndia || !payCfg.rails.intl ? (payCfg.rails.inr || !payCfg.rails.intl ? "inr" : "intl") : "intl");
}
function handleReturnFromPayment() {
  const p = new URLSearchParams(location.search), pay = p.get("pay"), order = p.get("order");
  if (!pay) return;
  const clean = () => { const u = new URL(location.href); u.searchParams.delete("pay"); u.searchParams.delete("order"); history.replaceState(history.state, "", u.pathname + u.search + u.hash); };
  if (pay === "paid") { clean(); setTimeout(() => notice("Sheets Pro unlocked. Thank you!"), 200); ctx.track && ctx.track("upgrade:paid:sheets"); return; }
  clean();
  notice("Checking your payment…");
  let tries = 0;
  const poll = async () => {
    tries++;
    try {
      const r = await ctx.api("/api/pay/status?order_id=" + encodeURIComponent(order || ""));
      if (r.pro) { location.reload(); return; }
      if (r.status === "failed") { notice("The payment didn't go through. You haven't been charged."); return; }
    } catch (e) { /* keep trying */ }
    if (tries < 10) setTimeout(poll, 3000); else notice("Still waiting for the payment to confirm. Reload in a minute.");
  };
  setTimeout(poll, 1500);
}

// For tests and the demo.
export const _internal = { parseCsv, rowsToCells, literal, isErr, displayValue, parseAddr };
