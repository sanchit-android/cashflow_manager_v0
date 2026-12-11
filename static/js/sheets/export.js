// Export a workbook as .xlsx (values + formulas, one sheet per tab) or a tab as .csv. No dependencies.
import { parseAddr, numToCol } from "./formula.js";

const enc = new TextEncoder();
const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

let CRC_TABLE;
function crc32(u8) {
  if (!CRC_TABLE) { CRC_TABLE = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip with no compression ("stored"): valid for Excel and tiny to write. files: [[name, string]]. */
export function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = enc.encode(text), nameB = enc.encode(name), crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(8, 0, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, nameB.length, true);
    parts.push(new Uint8Array(local.buffer), nameB, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameB.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameB);
    offset += 30 + nameB.length + data.length;
  }
  const cenSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

const rawOf = (cell) => (cell && typeof cell === "object" ? cell.v : cell);

function sheetXml(tab, valueOf) {
  const byRow = new Map();
  for (const [a, cell] of Object.entries(tab.cells || {})) {
    const p = parseAddr(a); const raw = rawOf(cell);
    if (!p || raw == null || raw === "") continue;
    if (!byRow.has(p.r)) byRow.set(p.r, []);
    byRow.get(p.r).push([p.c, a, raw, !!(cell && typeof cell === "object" && cell.f === "text")]);
  }
  const hideR = new Set(tab.hideRows || []), hideC = new Set(tab.hideCols || []); // hidden by hand stay hidden in Excel
  for (const r of hideR) if (!byRow.has(r)) byRow.set(r, []);
  const rows = [...byRow.keys()].sort((x, y) => x - y).map((r) => {
    const cells = byRow.get(r).sort((x, y) => x[0] - y[0]).map(([, a, raw, text]) => {
      const s = String(raw);
      if (text) return `<c r="${a}" t="inlineStr"><is><t xml:space="preserve">${xml(s)}</t></is></c>`; // Text format: never a formula or number
      if (s.length > 1 && s[0] === "=") {
        const v = valueOf(tab.id, a);
        const cached = typeof v === "number" ? `<v>${v}</v>` : typeof v === "boolean" ? `<v>${v ? 1 : 0}</v>` : "";
        const t = typeof v === "string" ? ' t="str"' : typeof v === "boolean" ? ' t="b"' : "";
        return `<c r="${a}"${t}><f>${xml(s.slice(1))}</f>${cached}${typeof v === "string" ? `<v>${xml(v)}</v>` : ""}</c>`;
      }
      const v = valueOf(tab.id, a);
      if (typeof v === "number") return `<c r="${a}"><v>${v}</v></c>`;
      if (typeof v === "boolean") return `<c r="${a}" t="b"><v>${v ? 1 : 0}</v></c>`;
      return `<c r="${a}" t="inlineStr"><is><t xml:space="preserve">${xml(s)}</t></is></c>`;
    }).join("");
    return `<row r="${r}"${hideR.has(r) ? ' hidden="1"' : ""}>${cells}</row>`;
  }).join("");
  const colNums = [...new Set([...Object.keys(tab.widths || {}).map(Number), ...hideC])].sort((a, b) => a - b);
  const cols = colNums.map((c) => { const w = (tab.widths || {})[c];
    return `<col min="${c}" max="${c}" width="${Math.round((w || 104) / 7)}"${w ? ' customWidth="1"' : ""}${hideC.has(c) ? ' hidden="1"' : ""}/>`; }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${rows}</sheetData></worksheet>`;
}

const safeName = (n, used) => {
  let s = String(n || "Sheet").replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Sheet", k = 2;
  while (used.has(s.toLowerCase())) s = s.slice(0, 28) + " " + k++;
  used.add(s.toLowerCase()); return s;
};

/** tabs: [{ id, name, cells, widths, hideRows, hideCols }]; valueOf(tabId, addr) gives computed values. */
export function toXlsx(tabs, valueOf) {
  const used = new Set(), names = tabs.map((t) => safeName(t.name, used));
  const files = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${tabs.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${tabs.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`],
    ...tabs.map((t, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(t, valueOf)]),
  ];
  return zip(files);
}

/** One tab as CSV of computed values (what you see, not formulas). */
export function toCsv(tab, valueOf) {
  let maxR = 0, maxC = 0;
  for (const a of Object.keys(tab.cells || {})) { const p = parseAddr(a); if (p) { maxR = Math.max(maxR, p.r); maxC = Math.max(maxC, p.c); } }
  const q = (v) => { const s = v == null ? "" : String(v && v.code ? v.code : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [];
  for (let r = 1; r <= maxR; r++) { const row = []; for (let c = 1; c <= maxC; c++) row.push(q(valueOf(tab.id, numToCol(c) + r))); lines.push(row.join(",")); }
  return new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
}

export function download(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
