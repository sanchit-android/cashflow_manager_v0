// Function argument hints, shown under the cell editor / formula bar while a formula is typed (like Excel's
// "SUM(number1, [number2], …)" tooltip). Pure: no DOM.
//
//   callAt("=ROUND(SUM(A1:A3), ", 19)  ->  { name: "ROUND", arg: 1 }
//   hintParts("ROUND", 1)              ->  [{ t: "number", on: false }, { t: "num_digits", on: true }]

// Argument names follow Excel. "[x]" is optional; a trailing "…" means the previous argument repeats.
const SIG = {
  ABS: "number", AND: "logical1, [logical2], …", AVERAGE: "number1, [number2], …", AVERAGEIF: "range, criteria, [average_range]",
  AVERAGEIFS: "average_range, criteria_range1, criteria1, [criteria_range2, criteria2], …", CEILING: "number, significance",
  CHAR: "number", CHOOSE: "index_num, value1, [value2], …", CODE: "text", COLUMNS: "array", CONCAT: "text1, [text2], …",
  CONCATENATE: "text1, [text2], …", COUNT: "value1, [value2], …", COUNTA: "value1, [value2], …", COUNTBLANK: "range",
  COUNTIF: "range, criteria", COUNTIFS: "criteria_range1, criteria1, [criteria_range2, criteria2], …",
  DATE: "year, month, day", DATEDIF: "start_date, end_date, unit", DAY: "serial_number", DAYS: "end_date, start_date",
  EDATE: "start_date, months", EFFECT: "nominal_rate, npery", EMI: "principal, annual_rate, months", EOMONTH: "start_date, months",
  EXACT: "text1, text2", EXP: "number", FALSE: "", FIND: "find_text, within_text, [start_num]", FIXED: "number, [decimals], [no_commas]",
  FLOOR: "number, significance", FV: "rate, nper, pmt, [pv], [type]", HLOOKUP: "lookup_value, table_array, row_index_num, [range_lookup]",
  IF: "logical_test, [value_if_true], [value_if_false]", IFERROR: "value, value_if_error", IFNA: "value, value_if_na",
  IFS: "logical_test1, value_if_true1, [logical_test2, value_if_true2], …", INDEX: "array, row_num, [column_num]", INT: "number",
  IRR: "values, [guess]", ISBLANK: "value", ISERROR: "value", ISEVEN: "number", ISNA: "value", ISNUMBER: "value", ISODD: "number",
  ISTEXT: "value", LARGE: "array, k", LEFT: "text, [num_chars]", LEN: "text", LN: "number", LOG: "number, [base]", LOG10: "number",
  LOWER: "text", MATCH: "lookup_value, lookup_array, [match_type]", MAX: "number1, [number2], …",
  MAXIFS: "max_range, criteria_range1, criteria1, [criteria_range2, criteria2], …", MEDIAN: "number1, [number2], …",
  MID: "text, start_num, num_chars", MIN: "number1, [number2], …", MINIFS: "min_range, criteria_range1, criteria1, [criteria_range2, criteria2], …",
  MOD: "number, divisor", MODE: "number1, [number2], …", MONTH: "serial_number", MROUND: "number, multiple", N: "value", NA: "",
  NETWORKDAYS: "start_date, end_date, [holidays]", NOT: "logical", NOW: "", NPER: "rate, pmt, pv, [fv], [type]",
  NPV: "rate, value1, [value2], …", OR: "logical1, [logical2], …", PI: "", PMT: "rate, nper, pv, [fv], [type]", POWER: "number, power",
  PRODUCT: "number1, [number2], …", PROPER: "text", PV: "rate, nper, pmt, [fv], [type]", RAND: "", RANDBETWEEN: "bottom, top",
  RANK: "number, ref, [order]", RATE: "nper, pmt, pv, [fv], [type], [guess]", REPLACE: "old_text, start_num, num_chars, new_text",
  REPT: "text, number_times", RIGHT: "text, [num_chars]", ROUND: "number, num_digits", ROUNDDOWN: "number, num_digits",
  ROUNDUP: "number, num_digits", ROWS: "array", SEARCH: "find_text, within_text, [start_num]", SIGN: "number", SMALL: "array, k",
  SQRT: "number", STDEV: "number1, [number2], …", STDEVP: "number1, [number2], …", SUBSTITUTE: "text, old_text, new_text, [instance_num]",
  SUM: "number1, [number2], …", SUMIF: "range, criteria, [sum_range]", SUMIFS: "sum_range, criteria_range1, criteria1, [criteria_range2, criteria2], …",
  SUMPRODUCT: "array1, [array2], …", SUMSQ: "number1, [number2], …", SWITCH: "expression, value1, result1, [default_or_value2, result2], …",
  T: "value", TEXT: "value, format_text", TEXTJOIN: "delimiter, ignore_empty, text1, [text2], …", TODAY: "", TRIM: "text", TRUE: "",
  TRUNC: "number, [num_digits]", UPPER: "text", VALUE: "text", VAR: "number1, [number2], …",
  VLOOKUP: "lookup_value, table_array, col_index_num, [range_lookup]", WEEKDAY: "serial_number, [return_type]",
  XLOOKUP: "lookup_value, lookup_array, return_array, [if_not_found], [match_mode], [search_mode]", XOR: "logical1, [logical2], …",
  YEAR: "serial_number",
};

/** The innermost function call the caret is inside, and which argument (0-based) it is on; null when none. */
export function callAt(src, caret) {
  if (!src || src[0] !== "=") return null;
  const stack = []; // { name, arg }
  let i = 1;
  const s = src.slice(0, caret);
  while (i < s.length) {
    const ch = s[i];
    if (ch === '"') { const j = s.indexOf('"', i + 1); if (j < 0) return null; i = j + 1; continue; } // inside a string: no hint
    if (ch === "'") { const j = s.indexOf("'", i + 1); if (j < 0) return null; i = j + 1; continue; }
    const m = /^[A-Za-z_][\w.]*(?=\s*\()/.exec(s.slice(i));
    if (m && !/[\w$.]/.test(s[i - 1] || "")) { i += m[0].length; while (s[i] === " ") i++; stack.push({ name: m[0].toUpperCase(), arg: 0 }); i++; continue; }
    if (ch === "(") stack.push({ name: null, arg: 0 });
    else if (ch === ")") stack.pop();
    else if ((ch === "," || ch === ";") && stack.length) stack[stack.length - 1].arg++;
    i++;
  }
  for (let k = stack.length - 1; k >= 0; k--) if (stack[k].name) return SIG[stack[k].name] != null ? stack[k] : null;
  return null;
}

/** The signature as parts, the argument at index `arg` marked on (repeating "…" groups wrap around). */
export function hintParts(name, arg) {
  const sig = SIG[name]; if (sig == null) return null;
  const parts = sig ? sig.split(", ") : [];
  const rep = parts[parts.length - 1] === "…";
  const n = rep ? parts.length - 1 : parts.length;
  let on = arg;
  if (rep && on >= n) {
    // Repeating tail: SUM's group is the last 1 argument, SUMIFS's the last 2 ("[criteria_range2, criteria2]").
    let first = n - 1; while (first > 0 && !parts[first].startsWith("[")) first--;
    const group = Math.max(1, n - first);
    on = first + ((on - first) % group);
  }
  return parts.map((t, k) => ({ t, on: k === on }));
}

export const FN_NAMES = Object.keys(SIG).sort();
/** "SUM(number1, [number2], …)" */
export const signature = (name) => (SIG[name] == null ? "" : `${name}(${SIG[name]})`);

/** The function name being typed at the caret, for autocomplete: { start, prefix, names } or null.
 *  Only where a function may start (after "=", "(", ",", an operator…), never inside a string or a cell ref like "A1". */
export function nameAt(src, caret) {
  if (!src || src[0] !== "=") return null;
  const s = src.slice(0, caret);
  if (((s.match(/"/g) || []).length % 2) === 1) return null;
  const m = /([A-Za-z_][\w.]*)$/.exec(s); if (!m) return null;
  const start = caret - m[1].length, before = s.slice(0, start).replace(/\s+$/, "").slice(-1);
  if (!"=(,;+-*/^&<>:".includes(before) || before === "") return null;
  if (/[\w(]/.test(src[caret] || "")) return null; // caret in the middle of a word
  const prefix = m[1].toUpperCase();
  const names = FN_NAMES.filter((n) => n.startsWith(prefix));
  if (!names.length) return null;
  return { start, prefix, names };
}
