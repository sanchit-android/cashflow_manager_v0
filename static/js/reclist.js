// Phone view of a spreadsheet: each record is a row in a list, tapping it opens a full-screen form.
// It takes the same config as mountGrid (columns, rows, save, remove, newRow, meaningful), so a screen
// gets a phone view without describing its fields twice.
//
// Extra config for the list:
//   itemName         "commitment" — used in "Add a commitment", "Edit commitment"
//   listSub(row)     the grey line under the title (plain text); default: the other filled-in columns
//   listAmount(row)  { value, label? } for the right-hand figure; default: the last number column
//   listExtra(row)   trusted HTML for a third line (e.g. paid / unpaid)
//   refresh()        called after a save or delete (re-render the screen)
//   onSheet()        called by "⊞ Sheet" to switch to the grid
import { openSheet } from "./sheet.js";
import { formatAmount, parseAmountInput, hasRefs } from "./cells.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const optLabel = (col, v) => { const o = col.options().find(([x]) => String(x) === String(v ?? "")); return o ? o[1] : ""; };
const isMonthCol = (col) => /YYYY-MM/.test(col.label);
const cleanLabel = (col) => col.label.replace(/\s*\((YYYY-MM|for SMS|savings)\)\s*/g, "").trim();
const filled = (v) => v !== null && v !== undefined && v !== "";

export function mountRecordList(host, cfg) {
  const cols = cfg.columns.filter((c) => c.type !== "delete");
  const editable = cols.filter((c) => c.type !== "readonly");
  const titleCol = cols.find((c) => c.type === "text") || cols[0];
  const numCols = cols.filter((c) => c.type === "number");
  const amtCol = numCols[numCols.length - 1];
  const name = cfg.itemName || "row";

  const show = (row, col) => {
    const v = row[col.key];
    if (!filled(v)) return "";
    if (col.type === "select") return optLabel(col, v);
    if (col.type === "number") return col === amtCol ? formatAmount(+v) : `${cleanLabel(col)} ${v}`;
    return col === titleCol ? String(v) : `${cleanLabel(col)} ${v}`;
  };
  const sub = (row) => cfg.listSub ? cfg.listSub(row) : editable.filter((c) => c !== titleCol && c !== amtCol).map((c) => show(row, c)).filter(Boolean).join(" · ");
  const amount = (row) => cfg.listAmount ? cfg.listAmount(row) : amtCol && filled(row[amtCol.key]) ? { value: +row[amtCol.key] } : null;
  const rows = cfg.rows.filter((r) => r.id);

  host.innerHTML = `<div class="rl">
    <div class="ml-tools"><button type="button" class="ml-add" data-rl-add>＋ Add ${/^[aeiou]/i.test(name) ? "an" : "a"} ${esc(name)}</button>${cfg.onSheet ? '<button type="button" class="ml-sheetbtn" data-rl-sheet title="Spreadsheet view, best in landscape">⊞ Sheet</button>' : ""}</div>
    ${rows.length ? `<ul class="rl-list" role="list">${rows.map((r) => {
      const a = amount(r), s = sub(r), x = cfg.listExtra ? cfg.listExtra(r) : "";
      return `<li><button type="button" class="ml-row rl-row" data-rl="${esc(r.id)}">
        <span class="ml-main"><span class="ml-desc">${col0Icon(cfg, r)}${esc(r[titleCol.key] || "(no name)")}</span>${s ? `<small>${esc(s)}</small>` : ""}${x ? `<small class="rl-extra">${x}</small>` : ""}</span>
        ${a ? `<span class="rl-amt"><span class="num ml-amt ${a.value < 0 ? "bad" : ""}">${esc(formatAmount(a.value))}</span>${a.label ? `<small>${esc(a.label)}</small>` : ""}</span>` : ""}
        <span class="rl-chev" aria-hidden="true">›</span></button></li>`;
    }).join("")}</ul>` : `<p class="muted rl-empty">Nothing here yet.</p>`}</div>`;
  host.querySelector("[data-rl-add]").onclick = () => openForm(null);
  host.querySelector("[data-rl-sheet]")?.addEventListener("click", () => cfg.onSheet());
  host.querySelectorAll("[data-rl]").forEach((b) => (b.onclick = () => openForm(rows.find((r) => r.id === b.dataset.rl))));

  function field(col, data) {
    const id = `rl-${col.key}`, v = data[col.key];
    let input;
    if (col.type === "select") {
      input = `<select id="${id}" name="${col.key}">${col.options().map(([o, l]) => `<option value="${esc(o)}"${String(o) === String(v ?? "") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    } else if (col.type === "number") {
      const f = data[col.key + "_formula"], shown = f && !hasRefs(f) ? f : filled(v) ? v : "";
      const day = /day/i.test(col.label) || /month/i.test(col.label);
      input = `<input id="${id}" name="${col.key}" inputmode="${day ? "numeric" : "decimal"}" autocomplete="off" value="${esc(shown)}"${f && hasRefs(f) ? ` placeholder="${esc(v)} (formula)"` : ""}>`;
    } else if (col.type === "date") {
      input = `<input id="${id}" name="${col.key}" type="date" value="${esc(v || "")}">`;
    } else if (isMonthCol(col)) {
      input = `<input id="${id}" name="${col.key}" type="month" value="${esc(v || "")}">`;
    } else {
      input = `<input id="${id}" name="${col.key}" autocomplete="off" value="${esc(v || "")}"${col === titleCol ? ' enterkeyhint="done"' : ""}>`;
    }
    return `<label class="rl-field" for="${id}"><span>${esc(cleanLabel(col))}</span>${input}</label>`;
  }

  function openForm(row) {
    const isNew = !row, base = row ? { ...row } : { ...(cfg.newRow ? cfg.newRow() : {}) };
    delete base.id;
    const back = document.createElement("div");
    back.className = "ml-back";
    back.innerHTML = `<form class="ml-sheet rl-sheet has-head" role="dialog" aria-modal="true" aria-labelledby="rl-title" novalidate><div class="ml-grab" aria-hidden="true"></div>
      <header class="sheet-head"><button type="button" class="sheet-x" data-x aria-label="Close">✕</button><h2 id="rl-title">${isNew ? "Add" : "Edit"} ${esc(name)}</h2><button type="submit" class="primary sheet-go">Save</button></header>
      <div class="sheet-body">
        ${editable.map((c) => field(c, base)).join("")}
        ${row && cfg.listExtra ? `<p class="muted rl-extra">${cfg.listExtra(row)}</p>` : ""}
        <p class="error" role="alert" data-err></p>
        ${row && cfg.remove ? `<div class="tx-sheet-btns"><button type="button" class="danger-link" data-del>Delete this ${esc(name)}</button></div>` : ""}
      </div></form>`;
    const { close } = openSheet(back, { full: true });
    const f = back.querySelector("form"), err = back.querySelector("[data-err]");
    back.querySelector("[data-x]").onclick = () => close();
    if (isNew) setTimeout(() => f.querySelector(`[name="${titleCol.key}"]`)?.focus(), 60);
    const done = async () => { await close(); cfg.refresh && cfg.refresh(); };
    f.onsubmit = async (e) => {
      e.preventDefault(); err.textContent = "";
      const data = { ...base };
      try {
        for (const c of editable) {
          const raw = f.elements[c.key].value;
          if (c.type === "number") {
            const f0 = base[c.key + "_formula"], keep = f0 && hasRefs(f0) && raw.trim() === "";
            if (keep) continue; // a formula pointing at other rows: leave it unless they typed something
            const p = raw.trim() ? parseAmountInput(raw) : null;
            data[c.key] = p ? p.value : null; data[c.key + "_formula"] = p ? p.formula : null;
          } else data[c.key] = raw;
        }
      } catch (e2) { err.textContent = e2.message; return; }
      if (cfg.meaningful && !cfg.meaningful(data)) { err.textContent = `Give this ${name} a name.`; f.elements[titleCol.key]?.focus(); return; }
      try { await cfg.save(row ? row.id : null, data); } catch (e2) { err.textContent = e2.message || String(e2); return; }
      await done();
    };
    back.querySelector("[data-del]")?.addEventListener("click", async () => {
      if (!confirm(`Delete this ${name}?`)) return;
      try { await cfg.remove(row.id); } catch (e2) { err.textContent = e2.message || String(e2); return; }
      await done();
    });
  }
}

const col0Icon = (cfg, r) => {
  const c = cfg.columns.find((x) => x.icon && x.type === "select");
  return c && r[c.key] ? c.icon(r[c.key]) : "";
};
