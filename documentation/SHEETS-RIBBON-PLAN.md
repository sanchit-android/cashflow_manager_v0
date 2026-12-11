# Sheets: Excel-style ribbon plan and status

Last updated: 11 Dec 2026. Parent tracker: [SHEETS-V2-PAYMENTS.md](SHEETS-V2-PAYMENTS.md) §2.1.

**Goal.** People won't move off Excel if our editor looks like a different product. Replace the single flat toolbar (`static/js/sheets/index.js`, `#sh-toolbar`) with an Excel-style **ribbon**: tab strip, grouped icon buttons with labels, group captions, dropdowns. Every Excel tab, group and button is **shown**; anything not built yet is **disabled** (greyed, tooltip "Coming soon"), so the layout feels familiar from day one and fills in over time.

**Focus.** The **Home**, **Data** and **View** tabs (the three in the reference screenshots) come first. Other tabs are drawn but disabled until at least one button inside them works.

## Rules for every prompt that works on this plan

1. **Disable rules.** A tab with zero working buttons is disabled (visible, not clickable). A group with zero working buttons is drawn greyed. A single unbuilt button is greyed with `aria-disabled="true"` and title `"<Name> — coming soon"`. Never hide.
2. **Ribbon is data-driven.** One config (`static/js/sheets/ribbon.js`) lists tabs → groups → buttons with `{id, label, icon, kind: button|split|menu|toggle|select, enabled, run}`. Turning a feature on = set `enabled: true` + add its handler. No hand-written HTML per button.
3. **Icons:** inline SVG sprite, single colour (`currentColor`), 20 px large / 16 px small, our own drawings in an Excel-like style (not copied Microsoft/WPS art). Fits v2 "calm money" tokens.
4. **Track each new feature** with `ctx.track("sheets:<id>")` and add it to the admin stats card (standing rule).
5. **Storage:** any new cell/tab property goes in the encrypted tab record (as `freeze` / `filter` do now). Secret cells must never leak their value through a new feature (find, validation lists, duplicates, etc.).
6. **Update the status here** in the same prompt that changes the code. Add an engine test in `tests/sheets.test.mjs` where logic is testable.
7. Not copied: WPS-only tabs **Premium**, **Et ToolBox**, **WPS AI** and the cloud "Share/Not uploaded" bits. Our equivalents: lock badge, Saved ✓, Make secret (kept in Home).

**Status key**
| Mark | Meaning |
|---|---|
| ✅ | Built and verified (test or browser check) |
| 🧪 | Built; not verified |
| 🟡 | Partly built |
| ⬜ | Not started — shown **disabled** in the ribbon |
| ⏸ | Deferred on purpose — shown **disabled** |
| ❌ | Not planned — omitted or permanently disabled |

**"Exists today"** in the notes means code already exists in the old toolbar and just needs to move into the ribbon.

---

## Phase overview

| Phase | Scope | Status |
|---|---|---|
| P0 | Ribbon shell: tab strip, groups, config, icons, disabled states, collapse, mobile | 🧪 |
| P1 | Move everything that exists today into Home / Data / View | 🧪 |
| P2 | Home tab: font, alignment, number, cells, editing groups | 🟡 |
| P3 | Data tab: filter/sort upgrades, duplicates, validation, text-to-columns, group | 🟡 |
| P4 | View tab: show/hide, zoom, freeze, highlight row & column | 🟡 |
| P5 | Home advanced: conditional formatting, cell styles, table styles, format painter | ⬜ |
| P6 | Other tabs come alive: File, Insert, Formulas, Review, Page Layout | ⬜ |
| P7 | Deferred: charts, pivots, macros, collaboration | ⏸ |

---

## P0 — Ribbon shell

| # | Item | Status | Notes |
|---|---|---|---|
| 0.1 | Tab strip: File · Home · Insert · Page Layout · Formulas · Data · Review · View · Tools | 🧪 | Home selected by default; remember last tab per user (localStorage). |
| 0.2 | Ribbon config + renderer (`ribbon.js`) | 🧪 | Rule 2. |
| 0.3 | Group layout with caption under each group and vertical dividers | 🧪 | Large button (icon over label) and small rows (icon + label, 2–3 stacked), like Excel. |
| 0.4 | Control kinds: button, split button (main + ▾), dropdown menu, toggle, select (font/size/number format), checkbox | 🧪 | Reuse `.sh-menu` close-on-outside-click logic. |
| 0.5 | Disabled states for tab / group / button + "coming soon" tooltip | 🧪 | Rule 1. |
| 0.6 | Quick access row (left of tabs): Save state, Undo, Redo, Print | 🧪 | Undo/Redo exist today. Print enabled in P6. |
| 0.7 | Collapse/expand ribbon (double-click a tab, Ctrl+F1) | 🧪 | |
| 0.8 | Toggle states reflect the active cell (Bold lit when cell is bold, etc.) | 🧪 | Update on selection change. |
| 0.9 | Keyboard: Alt key tips | ⏸ | Nice to have later. |
| 0.10 | Mobile (< 768 px): ribbon scrolls horizontally; tab strip stays | 🧪 | |
| 0.11 | Keep header row (← All workbooks, title, Saved ✓, E2E badge, Export) above ribbon | 🧪 | Export moves into File in P6; keep both until then. |
| 0.12 | Formula bar and name box unchanged; hide/show from View | 🧪 | |

---

## P1 — Move existing features into the ribbon

| Feature (exists today) | New home | Status |
|---|---|---|
| Undo / Redo | Quick access row | 🧪 |
| Bold, Italic | Home › Font | 🧪 |
| ₹, $, %, 1,000, Date, Plain | Home › Number (select + buttons) | 🧪 |
| Make secret | Home › own group "Privacy" (after Editing) | 🧪 |
| Sort ▾ (A→Z, Z→A) | Home › Editing and Data › Sort & Filter | 🧪 |
| Filter | Home › Editing and Data › Sort & Filter | 🧪 |
| Freeze ▾ | Home › Cells-area "Freeze Panes" and View › Window | 🧪 |
| fx list | Formulas › Function Library › "Insert Function" (enables Formulas tab) | 🧪 |
| Export ▾ | File › Export (keep header button too) | 🧪 |

After P1 enabled tabs = File, Home, Formulas, Data, View. Since P2 (rows/columns) Insert is enabled too (phase table: Insert counts under P2, not P6). Page Layout, Review and Tools are drawn disabled.

**Built 4 Dec (P0 + P1), not yet browser-checked:**
- `static/js/sheets/ribbon.js`: icon set (own SVGs), the full `RIBBON` config (every tab/group/button in this plan), `mountRibbon()`. A control is enabled only if `index.js` registers a handler for its id; menus are enabled if any item has one; groups/tabs with none are greyed.
- `index.js` → `mountEditorRibbon()` holds the handler map. Old `.sh-tools` toolbar removed. Header Export kept.
- Toggle state: Bold, Italic, Make secret light up and the Number format select follows the active cell (on select and after edits).
- Last ribbon tab and collapsed state are remembered in `localStorage` (`po-sheets-ribbon-tab`, `po-sheets-ribbon-min`). Collapse via ⌃ button, double-click a tab, or Ctrl+F1.
- Popup menus are attached to `<body>` so the horizontally scrolling ribbon doesn't clip them.
- Tracking: `sheets:ribbon:<tab>` on tab switch (shown in the existing `sheets:` admin card). Existing `sheets:sort`, `sheets:freeze`, `sheets:export:*` kept.
- Test: `ribbon:` test in `tests/sheets.test.mjs` (tab list, unique ids, icons exist). 100/100 pass, build OK.
- **To check in a browser:** layout at 1440 and 390 widths, menus position, Ctrl+F1 not stolen by the browser, v2 colours.

**Built 4 Dec (P2, first pass), not yet browser-checked:**
- New `static/js/sheets/editing.js` (pure: fill, AutoSum, clear, tidy, transpose, decimal/size steps). `grid.js` gains `mapCells`, `fill`, `copyText`/`paste(text, mode)` and renders the new formats as inline styles (colours validated as hex).
- Any cell property other than `v` now keeps a cell (`hasFmt`), so new formats need no further engine changes. All live in the encrypted tab record with the cells.
- Tracking: `sheets:cut|copy|paste[:mode]|underline|strike|fontsize|clear|align|decimals|fill|autosum|fill-colour|font-colour|fill-colour-custom|font-colour-custom` (existing `sheets:` admin card).
- Tests: 3 `home editing:` tests. 103/103 pass, build OK.
- Still ⬜ in P2: font family, borders, vertical align, justify, wrap, merge, format conversion, rows/columns insert-delete-hide, tab colour/hide, Find/Replace, Fill series, Paste formulas/formats only.

**Built 4 Dec (P2, second pass), not yet browser-checked:**
- `editing.js`: `adjustRefs` (rewrites refs for row/column insert/delete, sheet-prefix aware, skips strings), `shiftCells`, `shiftKeys`, `findMatches`, `replaceText`. `grid.js`: `insertDelete`, `setMany`, `clearUndo`, Ctrl+F/H/G hook.
- Tracking: `sheets:rows:insert|rows:delete|cols:insert|cols:delete|find|replace|goto`.
- Tests: `rows/columns:` and `find/replace:`. 105/105 pass, build OK.

**Built 11 Dec (Data / View step 1), not yet browser-checked:**
- Shared ribbon menus `fill` and `autosum` (`SHARED_MENUS` in `ribbon.js`): Home › Fill, Data › Fill, Home › AutoSum and Formulas › AutoSum all open the same menu and run the same handlers.
- Data › Show All (`grid.clearFilters`) and Reapply (`grid.reapplyFilters`: re-runs the filters over current values). Both show a notice when the tab has no filters.
- View › Show: Formula Bar, Gridlines, Headings checkboxes. View › Highlight Row & Column and Eye Protection Mode toggles (lit while on). All per user in `localStorage` `po-sheets-view`, applied by `applyView()` → `grid.setView()`. Headings off sets the header sizes to 0 (`S.hh` / `S.hw` in `grid.js`), so clicks and scrolling stay aligned. Gridlines off hides cell borders only; frozen-pane lines stay. Eye Protection doesn't override cell fills or secret cells.
- View › Full Screen: Fullscreen API on the editor; Esc or a second click exits; the editor refits on `fullscreenchange`.
- Tracking: `sheets:filter:showall|filter:reapply|view:<fbar|grid|heads|hl|eye>:<on|off>|view:fullscreen`. They show in the `sheets:` admin card automatically (`core/monitor.py` `feature_rows("sheets:")`).
- Tests: `ribbon: Data › Fill and Formulas › AutoSum share Home's menus…`. 109/109 pass, build OK.
- **To check in a browser:** headings off with frozen panes, highlight with a range selected, eye tint in the dark theme, full screen in Safari.

**Built 11 Dec (step 2: hide rows/columns, column width, AutoFit), not yet browser-checked:**
- `tab.hideRows` / `tab.hideCols` (sorted numbers) in the encrypted tab record, apart from filters. On screen, hidden rows = filtered ∪ hidden by hand (`unionSorted`); a hidden column is 0 wide and isn't drawn. Arrow keys skip both. An accent line on the next header marks where hidden rows or columns sit.
- Ways in: Home › Cells › Rows and Columns (Hide / Unhide rows and columns, Column width…, AutoFit column width), right-click on a row or column header (new Excel-style header menu, also has Insert / Delete), Ctrl+9 / Ctrl+0 to hide and Ctrl+Shift+9 / Ctrl+Shift+0 to unhide, double-click a column edge to AutoFit.
- Unhide like Excel: select across the hidden ones. A selection just above/below (or left/right of) a hidden block also unhides it (`unhideNear`), since a hidden row can't be selected.
- Insert/delete rows or columns shifts the hidden lists (`shiftList`). The .xlsx export writes `hidden="1"` on rows and columns. CSV keeps hidden rows, like Excel.
- AutoFit measures the shown text with a canvas (font, bold, italic, size, indent). Secret cells are measured masked, so the width can't hint at the value. An empty column goes back to the default width.
- **Bug fixed:** dragged column widths were never saved (`onWidth` copied the record's old `widths` back onto itself). It now reads the grid's live tab.
- Hide/unhide is a layout change like Freeze: not on the undo stack ⬜. Sort skips hidden rows (as with filters). Duplicate tab doesn't copy hidden rows/columns yet ⬜.
- Row height (dialog, drag, AutoFit) moved to the Wrap Text work: rows are a fixed 28 px in the layout, and wrap needs variable heights anyway.
- Tracking: `sheets:rows:hide|rows:unhide|cols:hide|cols:unhide|cols:width|cols:autofit`.
- Tests: `hide/unhide:` and `export: hidden rows and columns`. 111/111 pass, build OK.
- **To check in a browser:** hide with frozen panes, the header menu position near the screen edges, Ctrl+0 on Mac (Cmd+0 is the browser's zoom reset), AutoFit with Nunito and bold.

**Built 11 Dec (step 3: zoom), not yet browser-checked:**
- CSS `zoom` on `.sg-inner`: the layout stays in 100% px; `grid.js` converts scroll offsets, viewport size and mouse positions from screen px (`sT`/`sL`/`vH`/`vW`, `hit`, column drag). Needs standard CSS zoom (Chrome 128+, Firefox 126+, Safari).
- 50–200%, saved per tab as `zoom` (whole percent; 100 isn't stored) in the encrypted tab record and restored on tab switch and open.
- Ways in: View › Zoom (dialog: 200/150/125/100/90/75/50%, Fit selection, custom), View › 100%, View › Zoom to Selection, a − 100% + control at the right of the tab bar (like Excel's status bar; the % opens the dialog), Ctrl+scroll or trackpad pinch (zooms around the mouse; Cmd+scroll on a Mac stays a scroll).
- Pure helpers in `editing.js`: `clampZoom`, `zoomStep` (presets for − / +), `fitZoom`.
- Tracking: `sheets:view:zoom:<dialog|100|selection|button|wheel>` (a wheel/pinch gesture counts once).
- Tests: `zoom:`. 112/112 pass, build OK.
- **To check in a browser:** clicks land on the right cell at 50% and 200% (with frozen panes too), sticky headers while zoomed, pinch on a Mac trackpad, the in-cell editor and function tooltip at 150%.

**Built 11 Dec (step 4: Data tools for bank statements), not yet browser-checked:**
- New pure module `static/js/sheets/data.js`: `currentRegion`, `splitText`, `textToColumns`, `duplicateCells`, `removeDuplicates`. `sort.js` gains `sortByKeys` (multi-level; `sortChanges` now calls it).
- Range rule for every Data tool: the selection cut to the used area; a single selected cell = Excel's current region (the block of data around it).
- **Text to Columns** (Data › Text to Columns): one column; delimited (Tab, Comma, Semicolon, Space, Other; consecutive as one; "quoted text" stays together) or fixed width (break positions). Live preview of the first rows. Warns before replacing filled cells to the right; one undo step. Numbers like `1,234.50` become numbers (same parsing as typing). A piece starting with `=` is kept as text (leading space), so a statement can't inject a formula.
- **Remove duplicates** (Data › Manage Duplicates): header toggle, pick key columns (labelled from the header row). Keeps the first row, moves kept rows up inside the range's own columns (like Excel), shifts relative refs in moved formulas; one undo step; reports removed / remaining.
- **Highlight Duplicates** (Data › Highlight Duplicates ▾ Highlight / Clear): temporary orange tint (not saved, cleared on tab switch), recomputed after edits; button lit while on.
- **Custom sort** (Sort ▾ › Custom sort…, Home and Data): up to 3 levels, header toggle, A→Z / Z→A each; rows hidden by a filter stay put.
- Secrets: never split (skipped and reported), never highlighted, never counted as duplicates (a key with a secret cell is always kept), header labels in pickers stay masked.
- Tracking: `sheets:textcols:<delimited|fixed>|dupes:highlight|dupes:remove|sort:custom:<levels>`.
- Tests: `data: current region…`, `data: text to columns…`, `data: duplicates…`, `sort: custom sort…`. 116/116 pass, build OK.
- **To check in a browser:** paste a real bank statement CSV into one column and split it; dialog layout on a phone; Remove duplicates with a filter on.

**Built 11 Dec (step 5: borders, font family, Format Conversion), not yet browser-checked:**
- **Borders** (Home › Font › Borders ▾): bottom, top, left, right, none, all, outside, thick outside, thick bottom, top and bottom. `cell.bd = { b, r, t, l }` (1 thin, 2 thick). Each cell owns its bottom and right edges, so a shared edge is stored once and drawn on the gridline (a top edge = the bottom of the cell above; `t` / `l` only in row 1 / column A). `borderChanges` in `editing.js`; one undo step. Blank cells can carry borders. Border colour ⬜. Not in .xlsx export yet ⬜ (export writes no styles at all).
- **Font family** select: Nunito (app font), Arial, Calibri, Georgia, Monospace. `cell.ff` is a key from `FONT_STACKS`, never free text (no CSS injection). The in-cell editor and AutoFit use it.
- **Text number format** (`f: "text"`, in the Format select): the engine returns the raw text as is: no number parsing, no formula. The .xlsx export writes such cells as text.
- **Format Conversion ▾** Text to number: bank-statement amounts (`Rs. 1,23,456.78`, `INR 2,000`, `(450.00)` and `450.00-` as negatives, `12.5%`) and text dates, day first (`05/12/2026`, `5-Dec-26`, `2026-12-05`, `5 Dec 2026`) → date serial with Date format. Number to text: Text format, keeping the raw number (dates keep their shown text). Formulas are left alone. Works on the cells that exist in the selection, so whole-column selections are fast.
- Tracking: `sheets:borders:<kind>|font|convert:<num|text>`.
- Tests: `borders:`, `format conversion:`, `export: Text-format cells`. 119/119 pass, build OK.
- **To check in a browser:** thick borders next to frozen-pane lines, borders with gridlines off, Georgia / Calibri fallbacks on Mac.
- **Next steps:** 6 = Wrap Text with variable row heights (Row height…, AutoFit row height, Top/Middle/Bottom align). 7 = Merge cells.

---

## P2 — Home tab (primary)

### Clipboard
| Button | Status | Notes |
|---|---|---|
| Paste ▾ (Paste, Values only, Formulas only, Formats only, Transpose) | 🟡 | Paste, Values only, Transpose 🧪 (async clipboard; falls back to a "press Ctrl+V" notice). Transpose pastes values. Formulas only / Formats only ⬜. |
| Cut | 🧪 | Button uses the async clipboard. |
| Copy | 🧪 | Secret cells copy as blank (as Ctrl+C). |
| Format Painter | ⬜ | P5. |

### Font
| Button | Status | Notes |
|---|---|---|
| Font family select | 🧪 | `cell.ff` key: Nunito, Arial, Calibri, Georgia, Monospace. |
| Font size select, A+ / A− | 🧪 | `cell.fs`, sizes 9–18 (11 = default, not stored). |
| Bold | 🧪 | Exists. |
| Italic | 🧪 | Exists (`cell.i`). |
| Underline ▾ | 🧪 | `cell.u`, Ctrl+U. Single underline only. |
| Strikethrough | 🧪 | Stored as `cell.x` (`s` is secret). Ctrl+5. |
| Borders ▾ (all, outside, bottom, top, none) | 🧪 | Plus left, right, thick outside, thick bottom, top and bottom. `cell.bd`, shared edges stored once. Colour and line styles ⬜. |
| Fill colour ▾ | 🧪 | `cell.bg`. Excel-style palette (`FILL_PALETTE`): 10 theme colours × tints/shades, 10 standard, 6 soft pastels, No fill, More colours… (custom picker → `home.fill.custom`). The current cell's colour is ringed in the menu and shown on the button's colour bar. Blank cells can be filled. |
| Font colour ▾ | 🧪 | `cell.fc`. Same palette (`FONT_PALETTE`) with our 6 inks + Automatic and More colours… (`home.color.custom`). Current colour ringed + shown on the button bar. |
| Clear ▾ (all, formats, contents) | 🧪 | Clear formats keeps the secret flag. |

### Alignment
| Button | Status | Notes |
|---|---|---|
| Top / Middle / Bottom align | ⬜ | |
| Left / Centre / Right / Justify | 🟡 | Left/Centre/Right 🧪 (`cell.al`, click again to reset). Justify ⬜. |
| Increase / Decrease indent | 🧪 | `cell.ind` 0–8. |
| Orientation ▾ | ⏸ | Rotated text is rare in finance sheets. |
| Wrap Text | ⬜ | Auto row height. Brings variable row heights, and with them Row height… / AutoFit row height. |
| Merge ▾ (merge & centre, merge across, unmerge) | ⬜ | Needs merged-range model in grid + formula refs. |

### Number
| Button | Status | Notes |
|---|---|---|
| Format select (General, Number, Currency ₹/$, Accounting, Date, Time, Percent, Text) | 🟡 | Select built (`home.numfmt`) and follows the active cell (see P1). Text 🧪. Accounting and Time ⬜. |
| Currency ▾, %, Thousands (1,000) | 🧪 | Exist as separate buttons. |
| Increase / Decrease decimals | 🧪 | `cell.dp` 0–8, works with every number format. |
| Format Conversion ▾ (text→number, number→text) | 🧪 | Text → number also turns text dates (day first) into dates; Number → text uses the Text format. |

### Cells / Rows and Columns
| Button | Status | Notes |
|---|---|---|
| Insert row / column (above, left) | 🧪 | Inserts as many as are selected. Refs shift (absolute too, like Excel), in this tab and in other tabs' `Tab!A1` refs; column widths and filters move. Also Insert › Cells (Insert tab now enabled). |
| Delete row / column | 🧪 | Deleted single refs → `#REF!`; ranges shrink. Undo works, except when other tabs' formulas changed: then undo history is cleared and a notice says so ⬜ (cross-tab undo). |
| Row height / column width (dialog), AutoFit | 🟡 | Column width dialog, AutoFit (menu, header menu, double-click the edge) 🧪. Drag-resize widths now save (were lost before). Row height ⬜: comes with Wrap Text (variable row heights). |
| Hide / unhide rows and columns | 🧪 | `hideRows` / `hideCols` in the tab record. Ribbon, header right-click menu, Ctrl+9 / Ctrl+0 (+Shift to unhide). Kept in .xlsx export. Undo ⬜. |
| Sheets ▾ (insert, rename, delete, move, hide, tab colour) | 🟡 | Same actions as the tab right-click menu; see "Tab management" below. |

### Tab management (right-click on a tab + Home › Sheets ▾)
Today: right-click or double-click a tab opens a small menu (`tabMenu()` in `index.js`).

| Action | Status | Notes |
|---|---|---|
| Right-click menu on tab | 🧪 | Exists. Restyle to match the ribbon menus; add keyboard (Shift+F10 / menu key). |
| Rename | 🧪 | Exists (browser `prompt`). Upgrade to inline rename on double-click; double-click currently opens the menu. Block duplicate names (done) and characters Excel forbids (`\ / ? * [ ] :`) ⬜. |
| Delete (with warning) | 🧪 | Exists (`confirm`, can't delete the last tab). Upgrade to v2 dialog naming any formulas in other tabs that point to it (they will show `#REF!`). |
| Duplicate | 🧪 | Exists (Pro). Copies cells and widths only; also copy `freeze`, `filter`, `hideRows`/`hideCols`, colour ⬜. |
| Reorder: Move left / right | 🧪 | Exists in menu. |
| Reorder: drag and drop | ⬜ | Drag a tab along the tab bar; drop indicator. |
| Insert tab (also before/after this one) | 🟡 | ＋ button adds at the end; "Insert" in the menu ⬜. |
| Tab colour ▾ | ⬜ | v2 pastel palette + "No colour". Stored as `color` in the tab record; coloured underline/fill on the tab. |
| Hide tab | ⬜ | `hidden: true` in tab record. Can't hide the last visible tab. Formulas still read hidden tabs. |
| Unhide… (list of hidden tabs) | ⬜ | Shown in the menu only when some tab is hidden. |
| Move or copy to another workbook | ⏸ | |
| Protect tab | ⬜ | Same as Review › Protect Sheet. |
| Select all tabs / group-edit | ❌ | |
| Tab list button (◀ ▶ / "all tabs" menu when tabs overflow) | ⬜ | |

### Styles
| Button | Status | Notes |
|---|---|---|
| Conditional Formatting ▾ | ⬜ | P5. |
| Table Styles ▾ | ⬜ | P5. |
| Cell Styles ▾ (Good, Bad, Neutral, Heading, Total, Input) | ⬜ | P5. |

### Editing
| Button | Status | Notes |
|---|---|---|
| Fill ▾ (down, right, series) + drag fill handle | 🟡 | Down/Right + Ctrl+D / Ctrl+R 🧪 (formulas shift; formats and secret flag travel). Series and drag handle ⬜. |
| AutoSum ▾ (Sum, Average, Count, Max, Min) | 🧪 | One cell: numbers above, else left. A range: totals under each column (or at the right of one row). |
| Sort ▾ | 🧪 | A→Z / Z→A, Custom sort… (multi-level). |
| Filter ▾ | 🧪 | Exists. |
| Freeze Panes ▾ | 🧪 | Exists. |
| Find ▾ (Find, Replace, Go To) | 🧪 | Ctrl+F / Ctrl+H / Ctrl+G. Docked dialog: Find next, Find all (clickable list), Replace, Replace all (one undo step); match case, entire cell, look in values/formulas. Secret cells and filtered-out rows are skipped; in Values mode Replace leaves formula cells alone. This tab only — "whole workbook" ⬜. |

### Privacy (ours, not in Excel)
| Button | Status | Notes |
|---|---|---|
| Make secret | 🧪 | Exists. |

---

## P3 — Data tab (primary)

| Group › Button | Status | Notes |
|---|---|---|
| PivotTable | ⏸ | Shown disabled. P7. |
| Sort & Filter › Filter ▾ | 🧪 | Exists. Add "number filters" (>, <, between) and "text contains" ⬜. |
| Sort & Filter › Show All (clear all filters) | 🧪 | `grid.clearFilters()`. |
| Sort & Filter › Reapply | 🧪 | `grid.reapplyFilters()`: re-hides rows edited since the filter was applied. |
| Sort & Filter › Sort ▾ → Custom Sort (multi-column, header toggle) | 🧪 | `sortByKeys`, up to 3 levels. Also in Home › Sort ▾. |
| Highlight Duplicates ▾ | 🧪 | Temporary highlight (not saved); ignores case, blanks and secret cells. |
| Manage Duplicates ▾ (remove duplicates) | 🧪 | Dialog: header toggle, key columns. Secret keys are never duplicates. |
| Text to Columns ▾ (delimiter, fixed width) | 🧪 | Dialog with preview; skips secret and formula cells. Dates stay text: follow with Home › Format Conversion › Text to number. |
| Validation ▾ (list, number range, date, custom; error message) | ⬜ | Stored per range in tab record. P5 if heavy. |
| Insert Drop-Down List | ⬜ | Shortcut to list validation; dropdown arrow in cell. |
| Fill ▾ | 🧪 | Shared `fill` menu, same handlers as Home › Fill. |
| Consolidate | ⏸ | |
| Subtotal | ⬜ | Inserts SUBTOTAL rows by group; needs `SUBTOTAL()` function. |
| Group / Ungroup rows & columns, Show / Hide Detail | ⬜ | Outline levels; can build on `hideRows` / `hideCols` now. |
| Get Data / Refresh All / Edit Links | ❌ | No external data in an E2E app. Permanently disabled. |
| What-If Analysis (Goal Seek) | ⬜ | Goal Seek is useful for EMI/loan sheets. Scenario/Data table ⏸. |
| AI Data Analysis | ❌ | Not in scope (no plaintext leaves the device). |

---

## P4 — View tab (primary)

| Group › Control | Status | Notes |
|---|---|---|
| Workbook Views › Normal | ⬜ | Selected, always on. |
| Page Break Preview, Page Layout | ⏸ | Arrive with printing (P6). |
| Eye Protection Mode | 🧪 | Soft green tint on cells and headers (`.sg.eye`); cell fills and secret cells keep their own colour. Per user. |
| Highlight Row & Column ▾ | 🟡 | Toggle 🧪: tints the selected rows and columns (`.sg-c.hl`), per user. Colour choice menu (▾) ⬜. |
| Full Screen | 🧪 | Fullscreen API on the editor; Esc exits. |
| Customize Views | ⏸ | |
| Show › Formula Bar ☑ | 🧪 | Per-user setting (`po-sheets-view`). |
| Show › Headings ☑ | 🧪 | Row numbers / column letters. Per user. |
| Show › Gridlines ☑ | 🧪 | Per user (Excel stores this per sheet; ours is per user for now). |
| Show › Task Pane ☑ | ❌ | No task pane. Omit. |
| Zoom › Zoom (dialog/slider), 100% | 🧪 | CSS zoom, 50–200%, saved per tab. Dialog, 100%, − % + control in the tab bar, Ctrl+wheel / pinch. |
| Zoom to Selection | 🧪 | `fitZoom`, rounded down to 5%, then scrolls to the range. Also "Fit selection" in the dialog. |
| Window › Freeze Panes ▾ | 🧪 | Exists. |
| Window › Split Window | ⏸ | |
| Window › New Window, Arrange All, View Side by Side, Synchronous Scrolling, Reset Window Position | ❌ | Browser tabs cover this. Permanently disabled. |

---

## P5 — Home advanced

| Item | Status | Notes |
|---|---|---|
| Format Painter (single click / double click sticky) | ⬜ | |
| Conditional Formatting: highlight rules (>, <, between, equal, text contains, duplicates) | ⬜ | Rules per range in tab record. |
| Conditional Formatting: data bars, colour scales | ⬜ | |
| Conditional Formatting: manage / clear rules | ⬜ | |
| Cell Styles presets | ⬜ | |
| Table Styles (banded rows, header style, convert range to table) | ⬜ | |

---

## P6 — Other tabs

### File (enabled after P1)
| Item | Status | Notes |
|---|---|---|
| New workbook, Open (All workbooks) | 🧪 | Exist in workbooks list. |
| Rename, Delete workbook | 🧪 | Exist. |
| Make a copy | ⬜ | |
| Import (.xlsx, .csv) | 🧪 | See SHEETS-V2-PAYMENTS §2.5. |
| Export ▾ (.xlsx, .csv, PDF) | 🟡 | xlsx/csv exist; PDF ⬜. |
| Print / Print preview | ⬜ | Print CSS of used range. |
| Version history | ⏸ | |

### Insert
| Item | Status | Notes |
|---|---|---|
| Insert rows/columns/cells | 🧪 | Row above / Column left. Shift-cells-down/right ⬜. |
| PivotTable | ⏸ | |
| Chart (column, line, pie) | ⏸ | P7. |
| Picture, Shapes, Text box | ❌ | |
| Hyperlink | ⬜ | `=HYPERLINK()` + Ctrl+K. |
| Comment / Note | ⬜ | Same as Review › New Note. |
| Symbol (₹, €, ✓) | ⬜ | |
| Checkbox in cell | ⬜ | Good for to-do / bill-paid columns. |
| Drop-down list | ⬜ | Same as Data › Insert Drop-Down List. |

### Page Layout
| Item | Status | Notes |
|---|---|---|
| Margins, Orientation, Size, Print Area, Print Titles, Scale to Fit | ⏸ | Arrive with printing. |
| Themes, Background | ❌ | |
| Gridlines/Headings view & print | 🟡 | View part done via View › Show (🧪); print part arrives with printing. |

### Formulas (enabled after P1)
| Item | Status | Notes |
|---|---|---|
| Insert Function (fx list) | 🧪 | Exists. Add search + argument help ⬜. |
| AutoSum ▾ | 🧪 | Shared `autosum` menu, same handlers as Home. |
| Function Library category menus (Financial, Logical, Text, Date & Time, Lookup, Math, More) | ⬜ | Built from `formula.js` function list. |
| Name Manager / Define Name | ⬜ | Named ranges (parent tracker §2.1). |
| Trace Precedents / Dependents, Remove Arrows | ⬜ | Dependency graph already exists in engine. |
| Show Formulas (Ctrl+`) | ⬜ | |
| Error Checking | ⬜ | |
| Evaluate Formula | ⏸ | |
| Calculation Options (auto/manual), Calculate Now | ❌ | Always auto. |

### Review
| Item | Status | Notes |
|---|---|---|
| Spelling | ❌ | Browser spellcheck. |
| New / Delete / Show Notes | ⬜ | Encrypted like cells. |
| Protect Sheet / Protect Workbook (lock cells from edits) | ⬜ | Local lock, not security; secrets cover security. |
| Track Changes, Share Workbook | ⏸ | With family sharing (parent §2.4). |

### Tools
| Item | Status | Notes |
|---|---|---|
| Whole tab | ⏸ | Disabled. Candidate home for our own tools later (EMI calculator, statement import). |

---

## P7 — Deferred (shown disabled)

Charts, PivotTables, Consolidate, Split Window, Page Break Preview, Version history, Track Changes, Scenario Manager / Data Table, Alt key tips. Macros/VBA ❌ (not planned).

---

## Change log
| Date | Change |
|---|---|
| 4 Dec 2026 | Plan created from Excel/WPS reference screenshots (Home, Data, View). |
| 4 Dec 2026 | P0 and P1 built (🧪). |
| 4 Dec 2026 | P2 first pass (🟡): clipboard buttons, underline/strike, size, colours, clear, align, indent, decimals, fill, AutoSum. |
| 4 Dec 2026 | P2: insert/delete rows and columns with reference updates; Find / Replace / Go To. |
| 4 Dec 2026 | Layout: editor uses the full window width and fits the window height (`fitEditor`); column/row headers and frozen panes are CSS sticky (no jitter on scroll). Fixed cell formats breaking the cell width. |
| 4 Dec 2026 | Ribbon fits the width: `fit()` steps through compact levels c1–c4 (tighter spacing → big-button labels hidden → small-button labels hidden → smaller icons) until the active tab fits; labels stay as tooltips. |
| 8 Dec 2026 | Ribbon fit, last step: if c4 still doesn't fit (the Home tab at 1440 px with the Assistant open did not), groups fold from the right into one icon ▾ button each (`.rb-group.fold`), which opens the group's own controls in a popup (`.rb-gpop`). After folding, labels come back while the tab still fits. Plain commands close the popup; menus and palettes opened from inside it work. Browser-checked from 1920 to 820 px. |
| 11 Dec 2026 | Data / View step 1: Data › Show All, Reapply, Fill; Formulas › AutoSum; View › Show checkboxes, Highlight Row & Column, Eye Protection, Full Screen. Status fixes: Number format select 🟡, P3/P4 🟡. |
| 11 Dec 2026 | Step 2: hide/unhide rows and columns (ribbon, header right-click menu, Ctrl+9/0), column width dialog, AutoFit; hidden rows/columns kept in .xlsx export. Fixed column widths not saving. Row height moved to Wrap Text. |
| 11 Dec 2026 | Step 3: View › Zoom (dialog, 100%, Zoom to Selection), − % + control in the tab bar, Ctrl+wheel / pinch; saved per tab. |
| 11 Dec 2026 | Step 4: Data › Text to Columns, Remove duplicates, Highlight Duplicates, Custom sort (new `data.js`, `sortByKeys`). |
| 11 Dec 2026 | Step 5: borders, font family, Text number format, Format Conversion (amounts and day-first dates). Wrap Text + row heights = step 6, Merge = step 7. |

## Grid feel (Excel parity)

| Item | Status | Notes |
|---|---|---|
| Mouse pointers | 🧪 | Fat white cross over cells, black ↓ over column headers, black → over row headers, col-resize on header edges, I-beam in the editor. |
| In-cell editor | 🧪 | Square box exactly on the cell (global pill input styles overridden), wears the cell's bold/italic/size/colour/fill/alignment, grows right as you type. |
| Enter vs Edit mode | 🧪 | Typing into a cell = Enter mode: arrows commit and move (or point, see below). F2 / double-click = Edit mode: arrows move the caret. F2 toggles. |
| Formula pointing | 🧪 | While typing a formula, when the caret is after `=` `(` `,` an operator or `:`, a click writes the cell's reference, drag/Shift+click makes a range, Ctrl+click adds another argument (`,`), arrows / Shift+arrows point from the keyboard. Clicking again replaces the reference just pointed. Works in the cell and in the formula bar (`grid.attachBar`). |
| Reference highlights | 🧪 | Every same-tab reference in the formula being edited gets a coloured box on the grid (Excel colour order); the one being pointed is dashed and animated. Colouring the reference text inside the editor ⬜ (needs a rich editor overlay). Cross-tab references aren't boxed ⬜. |
| Function tooltip (`SUM(number1, [number2], …)`) | 🧪 | `fnhelp.js` (pure, tested): Excel argument names for every function we support; the argument under the caret is bold (repeating groups like SUMIFS's criteria pairs wrap). Shown under the cell editor, or just under the formula bar when typing there; follows the caret, nested calls and strings. |
| Function-name autocomplete | 🧪 | Typing a name where a function can start (`=su`, `(vl`, `+co`) lists matching functions (up to 12) with the highlighted one's signature underneath. ↑/↓ choose, Tab or Enter inserts `NAME(`, click works too, Esc closes until you type again. Cell editor and formula bar. `nameAt` in `fnhelp.js` (tested). |
