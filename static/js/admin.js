// Admin dashboard: business insights, technical/SRE view, and admin management.
// Shown as an extra tab only to admins; the server checks admin rights on every call.
import { api } from "./store.js";
import { lines, stackedBars, hbars } from "./charts.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (n) => (n == null ? "—" : Math.round(n).toLocaleString("en-IN"));
const pct = (a, b) => (b ? Math.round((100 * a) / b) + "%" : "—");
const bytes = (b) => (b == null ? "—" : b >= 1 << 30 ? (b / (1 << 30)).toFixed(2) + " GB" : b >= 1 << 20 ? (b / (1 << 20)).toFixed(1) + " MB" : Math.round(b / 1024) + " KB");
const short = (iso) => new Date(iso + (iso.length === 10 ? "T00:00" : "")).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const when = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const C = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

const A = { view: "business", days: 30, chatInternal: false };
let host;

const metric = (label, value, sub = "") => `<div class="metric"><div class="label">${esc(label)}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>`;
const card = (title, body, note = "") => `<div class="card"><h2>${esc(title)}</h2>${note ? `<p class="muted">${note}</p>` : ""}${body}</div>`;
const table = (heads, rows, empty = "Nothing yet.") => rows.length
  ? `<div class="yt-wrap"><table class="yt adm-t"><thead><tr>${heads.map((h, i) => `<th class="${i ? "" : "rowh"}">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${c}</td>` : `<th class="rowh">${c}</th>`)).join("")}</tr>`).join("")}</tbody></table></div>`
  : `<p class="muted">${empty}</p>`;
const tiles = (...m) => `<div class="kpis compact">${m.join("")}</div>`;
// Secondary numbers: kept (every feature keeps a stats card) but collapsed so the page leads with what matters.
const more = (inner, label = "More detail") => `<details class="adm-more"><summary>${esc(label)}</summary>${inner}</details>`;
const bars = (id) => `<div id="${id}"></div>`;
const drawBars = (id, items, color) => { const el = host.querySelector("#" + id); if (el) { if (items.length) hbars(el, { items, color, fmt: num }); else el.innerHTML = '<p class="muted">Nothing yet.</p>'; } };

export const ADMIN_VIEWS = [["business", "Business"], ["traffic", "Traffic & health"], ["indexing", "Indexing"], ["chat", "Chat stats"], ["admins", "Admins"], ["payments", "Payments & version"]];

// Each admin view is its own tab ("admin-business", "admin-tech", ...).
export async function viewAdmin(root, view) {
  if (view === "tech") view = "traffic";
  host = root; A.view = view;
  const title = (ADMIN_VIEWS.find(([k]) => k === view) || [, "Admin"])[1];
  host.innerHTML = `<div class="row" style="margin-bottom:12px"><h1 style="margin:0">Admin · ${esc(title)}</h1><span class="spacer"></span>
    ${!["admins", "indexing", "traffic", "payments"].includes(view) ? `<div class="seg" role="group" aria-label="Period">${[7, 30, 90].map((n) => `<button type="button" data-ad="${n}" class="${A.days === n ? "on" : ""}" aria-pressed="${A.days === n}">${n} days</button>`).join("")}</div>` : ""}
    <button type="button" id="adm-refresh">Refresh</button></div>
    <div id="adm"><p class="muted">Loading…</p></div>`;
  host.querySelectorAll("[data-ad]").forEach((b) => (b.onclick = () => { A.days = +b.dataset.ad; viewAdmin(root, view); }));
  host.querySelector("#adm-refresh").onclick = () => viewAdmin(root, view);
  const box = host.querySelector("#adm");
  try {
    if (view === "admins") return admins(box);
    if (view === "payments") return payments(box);
    if (view === "indexing") return indexing(box);
    if (view === "traffic") return traffic(box);
    const d = await api(`/api/admin/${view}?days=${A.days}${view === "chat" && A.chatInternal ? "&internal=1" : ""}`);
    if (host.querySelector("#adm") !== box || A.view !== view) return; // user left the tab
    (view === "business" ? business : chat)(box, d);
  } catch (e) { box.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

// ================= chat stats =================
// Chat messages that failed or were undone (redacted in the browser, no user stored, kept 30 days). Material for parser rules.
const REASON_HINT = {
  failed: "Understood as a command, but the answer was an error (no row, unknown card or formula…)",
  unknown: "Looked like a question or command, but no rule matched",
  no_match: "“add X to …” found no row to add to",
  skipped: "The chat asked a follow-up question and the user moved on",
  guessed: "Saved, but the category couldn't be worked out (filed under Other)",
  error: "Saving failed",
  undone: "Saved, then the user pressed Undo: probably read wrongly",
};
function chat(box, d) {
  const labels = d.labels.map(short), byKey = Object.fromEntries(d.reasons.map((r) => [r.key, r]));
  const shown = d.reasons.filter((r) => r.count).sort((a, b) => b.count - a.count);
  const reasonName = (k) => (byKey[k] || { label: k }).label;
  const tag = (k) => `<span class="adm-tag" title="${esc(REASON_HINT[k] || "")}">${esc(reasonName(k))}</span>`;
  box.innerHTML = `
    <label class="adm-toggle"><input type="checkbox" id="c-internal" ${d.with_internal ? "checked" : ""}> Include internal testers
      <span class="muted">(${num(d.internal_count)} message${d.internal_count === 1 ? "" : "s"} from internal users in this period${d.with_internal ? ", included below" : ", left out"})</span></label>
    <p class="muted">Messages in the chat that didn't get a useful answer, or that the user undid. Amounts, dates, numbers and account names were replaced in the browser before sending (<code>&lt;amt&gt;</code>, <code>&lt;date&gt;</code>, <code>&lt;acct&gt;</code>), and no user is stored. Rows are deleted after ${d.retention_days} days.</p>
    ${tiles(metric("Logged", num(d.total), `in ${d.days} days`), ...shown.slice(0, 3).map((r) => metric(r.label, num(r.count), esc(REASON_HINT[r.key] || ""))))}
    ${card("By day", bars("c-days"))}
    <div class="adm-2">
      ${card("Read as", bars("c-kinds"), "What the message was taken for: entry, add_to, edit, remove, query, chart, bill, account, metric. entry_amount / entry_account… are follow-up questions that were skipped.")}
      ${card("Most repeated", table(["Message", "Why", "Times", "Last"], d.top.map((r) => [esc(r.text), tag(r.reason), num(r.count), when(r.last)])), "The same redacted text more than once is the best place to add a rule.")}
    </div>
    ${more(`<div class="kpis">${d.reasons.map((r) => metric(r.label, num(r.count), esc(REASON_HINT[r.key] || ""))).join("")}</div>` + card("Latest", table(["Message", "Why", "Read as", "Device", "When"], d.recent.map((r) => [esc(r.text) + (r.internal ? ' <span class="adm-tag">internal</span>' : ""), tag(r.reason), esc(r.kind || ""), esc(r.device), when(r.created_at)]), "Nothing logged yet.")))}`;
  box.querySelector("#c-internal").onchange = (e) => { A.chatInternal = e.target.checked; viewAdmin(host, "chat"); };
  const el = host.querySelector("#c-days");
  // Four colours: the top three reasons and "Other" when there are more than four.
  const groups = shown.length <= 4 ? shown : [...shown.slice(0, 3), { label: "Other", series: labels.map((_, i) => shown.slice(3).reduce((x, r) => x + r.series[i], 0)) }];
  if (shown.length) lines(el, { labels, series: groups.map((r, i) => ({ name: r.label, color: C[i], values: r.series })), title: "Chat misses by day", everyNth: Math.ceil(labels.length / 10), fmt: num, axis: num });
  else el.innerHTML = '<p class="muted">Nothing yet.</p>';
  drawBars("c-kinds", d.kinds.map((k) => ({ label: k.label, value: k.value })), C[1]);
}

// ================= business =================
function business(box, d) {
  const k = d.kpis, labels = d.labels.map(short);
  const f = d.funnel;
  const tabTotal = d.tabs.reduce((x, t) => x + t.count, 0);
  const savingsAssumptions = d.changes.filter((r) => r.event.startsWith("savings:"));
  const life = Object.fromEntries(d.lifecycle.map((r) => [r.event, r]));
  const wk1 = (d.cohorts.find((c) => c.weeks[0] != null) || { weeks: [] }).weeks[0] ?? null;
  const lc = (e) => (life[e] ? `${num(life[e].count)} <span class="muted">(${num(life[e].users)} users)</span>` : "0");
  box.innerHTML = `
    ${tiles(
      metric("Active today", num(k.real_today), `7-day avg ${k.real_avg_7}`),
      metric("New sign-ups", num(k.new_users), `in ${d.days} days`),
      metric("Weekly active", num(k.wau), `stickiness ${k.stickiness}%`),
      metric("Activated", pct(k.with_transactions, k.users), `${num(k.with_transactions)} of ${num(k.users)} have transactions`),
      metric("Week-1 retention", wk1 == null ? "—" : wk1 + "%", "latest signup week"),
      metric("Stuck at sign-up", `<span class="${k.stalled_signups ? "bad" : ""}">${num(k.stalled_signups)}</span>`, "no entries and no passphrase after a day"))}
    ${card("New and returning users", bars("b-users"), "Bars: people who used the app with their own data each day: new (signed up that day), returning, and not signed up yet (using it in their browser only). Line: sign-ups. Demo visits are not counted.")}
    ${card("Visitor funnel (people, not clicks)", (() => {
      const FUN = [["open-local", "Opened the app without an account"], ["setup-card-shown", "Saw the setup card on Home"], ["setup-field-filled", "Typed into a setup field"], ["setup-entry-typed", "Typed an entry in the setup card"],
        ["setup-submitted", "Clicked Show my month"], ["setup-skipped", "Skipped setup"], ["start-import", "Chose import"], ["import-abandoned", "Left the importer without importing"],
        ["import-done", "Imported a file"], ["hero-prompt-shown", "Saw \"add income to see free to spend\""], ["checklist-income", "Added income later"],
        ["checklist-hidden", "Hid the setup checklist"], ["first-entry", "Added a first entry"], ["five-entries", "Added 5+ entries"], ["setup-complete", "Finished every setup item"],
        ["nudge-shown", "Saw \"save your entries\" prompt"], ["save-click", "Clicked save / create account"], ["signed-in", "Signed in"],
        ["vault-deferred", "Started without a passphrase (signed in)"], ["protect-prompt", "Saw \"set a passphrase\" after 5 entries"], ["protect-click", "Clicked Protect & back up"],
        ["vault-seen", "Saw the passphrase step"], ["vault-created", "Created a vault"], ["local-imported", "Moved browser entries into the account"]];
      const v = (e) => (life["funnel:" + e] || { count: 0 }).count;
      const first = v("open-local");
      // Which page sent them (?from=<guide slug>) and where people left before their first entry.
      const dyn = (prefix, label) => Object.keys(life).filter((k) => k.startsWith("funnel:" + prefix))
        .sort((x, y) => life[y].count - life[x].count).map((k) => [esc(label + k.slice(("funnel:" + prefix).length)), num(life[k].count), pct(life[k].count, first)]);
      return table(["Step", "People", "Of visitors"], [...FUN.map(([e, l]) => [esc(l), num(v(e)), pct(v(e), first)]),
        ...dyn("from:", "Came from /"), ...dyn("left-before-entry:", "Left before a first entry, on: ")]);
    })(), "Each step counts once per browser, for visitors with or without an account. Steps were added on 26 Nov 2026 (setup steps renamed the same night), so earlier visits aren't included.")}
    <div class="adm-2">
      ${card("Activation funnel", table(["Step", "Users", "Of sign-ups", "Of previous step"],
        f.map((r, i) => [esc(r.label), num(r.value), pct(r.value, f[0].value), i ? pct(r.value, f[i - 1].value) : ""])),
        "All time. The biggest drop between two steps is where to focus.")}
      ${card("Weekly retention", table(["Signed up week of", "Users", "Week 1", "Week 2", "Week 3", "Week 4"],
        d.cohorts.map((c) => [short(c.week), num(c.size), ...[0, 1, 2, 3].map((i) => (c.weeks[i] == null ? "" : `<span class="heat" style="--h:${c.weeks[i] / 100}">${c.weeks[i]}%</span>`))])),
        "Share of each week's new users who came back in each following week.")}
    </div>
    ${card("Most active users", table(["Email", "Came from", "Joined", "Last seen", `Days active (${d.days}d)`, "Transactions", "Months", "Backed up", ""],
      d.top_users.map((u) => [esc(u.email), `<span class="small">${esc(u.came_from || "—")}</span>`, short(u.joined), short(u.last_seen), num(u.days_active), num(u.transactions), num(u.months), u.vault ? "Yes" : '<span class="bad">No</span>',
        `<button type="button" data-internal="${esc(u.email)}" title="Leave this user out of all stats">Mark internal</button>`])),
      `Good people to ask for feedback. ${num(d.internal_users)} internal testing user(s) are left out of every number on this page; manage them under Admins.`)}
    ${card("Reminder email", `<p>One email, sent once, to people who signed up 1–7 days ago and haven't added anything or set a passphrase. It goes out automatically after each deploy.</p>
      <p class="row"><button type="button" id="nudge-check">Check who's due</button><button type="button" id="nudge-send">Send now</button> <span class="muted" id="nudge-out"></span></p>`)}
    ${more(`
      <div class="kpis">
        ${metric("Using it without an account", `${num(k.local_today)} / ${num(k.local_week)}`, "today / last 7 days")}
        ${metric("Daily / weekly / monthly", `${num(k.dau)} / ${num(k.wau)} / ${num(k.mau)}`)}
        ${metric("Active users", num(k.active_window), `in the last ${d.days} days`)}
        ${metric("Gone quiet", num(k.dormant_users), "had data, not seen in 30+ days")}
        ${metric("Records stored", num(k.records), `${num(k.google_users)} users sign in with Google`)}
        ${metric("Accounts deleted", num(k.deleted_accounts), `in the last ${d.days} days`)}
      </div>
    ${card("Screens used", table(["Screen", "Opened", "Users", "Share of opens", "Reach (of active users)"],
      d.tabs.map((t) => [esc(t.event), num(t.count), num(t.users), pct(t.count, tabTotal), pct(t.users, k.active_window)])),
      `In the last ${d.days} days. Screens nobody opens are candidates to simplify or promote.`)}
    <div class="adm-2">
      ${card("What-ifs and planning", table(["Control", "Changed", "Users"],
        [...d.whatif.map((r) => [`Runway what-if: ${esc({ flex: "cut day-to-day %", fixed: "cut fixed", inc: "add income" }[r.event] || r.event)}`, num(r.count), num(r.users)]),
         ...savingsAssumptions.map((r) => [`Savings plan: ${esc(r.event.slice(8).replace(/^pf-/, "").replace(/_/g, " "))}`, num(r.count), num(r.users)])]),
        "Times each slider or projection assumption was changed. Values are never sent.")}
      ${card("Sign-in, unlock and import", table(["Event", "Count"], [
        ["Sign-ups by email / Google", `${lc("signup:email")} / ${lc("signup:google")}`],
        ["Sign-ins by email / Google", `${lc("login:email")} / ${lc("login:google")}`],
        ["Vaults created", lc("vault:created")],
        ["Unlock: remembered device", lc("unlock:remembered")], ["Unlock: passphrase", lc("unlock:passphrase")],
        ["Unlock: recovery key (forgot passphrase)", lc("unlock:recovery")],
        ["Setup: salary / savings / both", `${lc("onboard:salary")} / ${lc("onboard:savings")} / ${lc("onboard:both")}`],
        ["Setup: from calculator / from template download (old wizard: step 2 / step 3)", `${lc("onboard:from-calc")} / ${lc("onboard:from-template")} (${lc("onboard:step2")} / ${lc("onboard:step3")})`],
        ["Imports: workbook / xlsx / csv", `${lc("import:workbook")} / ${lc("import:xlsx")} / ${lc("import:csv")}`],
        ["Template downloads: xlsx / csv", `${lc("template:xlsx")} / ${lc("template:csv")}`],
        ["No-account use moved into a new account", lc("local:imported")],
        ["App opened", lc("app:open")]]))}
    </div>
    ${card("Data being added", bars("b-saves") + table(["Record type", "Created", "Edited", "Deleted", "Users adding"],
      [...new Set([...d.saves, ...d.edits, ...d.deletes].map((r) => r.event))].map((t) => {
        const f = (list) => list.find((r) => r.event === t) || { count: 0, users: 0 };
        return [esc(t), num(f(d.saves).count), num(f(d.edits).count), num(f(d.deletes).count), num(f(d.saves).users)];
      })), `Records saved per day from the app in the last ${d.days} days.`)}
    <div class="adm-2">
      ${card("Stored records by type", bars("b-types"))}
      ${card("Depth of use", `<h3>Transactions per user</h3>${bars("b-tx")}<h3>Months of data per user</h3>${bars("b-months")}
        <p class="muted">Average accounts per user: <strong>${d.depth.avg_accounts}</strong></p>`, "Users with a vault only.")}
    </div>
    ${card("Other numbers (Month screen)", table(["Action", "Count", "Users"], (d.metrics || []).map((r) => [esc({ reorder: "Dragged a box (one row)", rows: "Dragged a box (several rows)", custom_create: "Created a custom number", custom_edit: "Edited a custom number" }[r.event] || r.event), num(r.count), num(r.users)])),
      "Showing, hiding and deleting numbers are under Buttons used (month : mxShow, mxHide, mxDel).")}
    ${card("Screen transitions", table(["Picked", "Times", "Users"], (d.motion || []).map((r) => [esc({ fade: "Fade", slide: "Slide", zoom: "Zoom", blur: "Blur", cascade: "Cascade", none: "None" }[r.event] || r.event), num(r.count), num(r.users)])),
      "Changes to the transition setting. Users who never change it see Fade (or None with reduced motion on).")}
    ${card("Home layouts & Pro", table(["Event", "Times", "Users"], [
        ...(d.layouts || []).map((r) => [`Picked layout: ${esc(r.event)}`, num(r.count), num(r.users)]),
        ...(d.upgrade || []).map((r) => [`Upgrade ${esc(r.event.replace(":", " → "))}`, num(r.count), num(r.users)]),
        ...(d.entitlements || []).map((r) => [`Unlocked: ${esc(r.sku)} (₹${num(Math.round(r.paise / 100))} paid)`, "—", num(r.users)])]),
      "Layout switches in Settings; upgrade view = opened a locked Pro layout, want = tapped “I want this” (demand before payments are live).")}
    ${card("Free calculators (public pages)", table(["Calculator", "Uses"], (d.calcs || []).map((r) => [esc({ "savings-runway": "Savings runway", "emergency-fund": "Emergency fund", "sinking-fund": "Sinking fund", "50-30-20-budget": "50/30/20 budget" }[r.event] || r.event), num(r.count)])),
      "Counted once per page view, after the visitor changes a number. Most visitors aren't signed in, so there is no user count.")}
    ${card("Spreadsheet formulas", table(["Action", "Count", "Users"], (d.grid || []).map((r) => [esc({ "formula-ref": "Formula using other cells (=C2+C3)" }[r.event] || r.event), num(r.count), num(r.users)])),
      "Counted each time a formula that refers to other cells is entered, pasted or filled down. Plain arithmetic (=120+340) isn't counted.")}
    ${card("Sheets", table(["Action", "Count", "Users"], (d.sheets || []).map((r) => [esc({ open: "Opened a workbook", create: "Created a workbook", delete: "Deleted a workbook", import: "Imported a file", sort: "Sorted rows", freeze: "Froze rows / columns", filter: "Filtered rows", "export:xlsx": "Exported .xlsx", "export:csv": "Exported .csv" }[r.event] || r.event.replace("template:", "Template: ")), num(r.count), num(r.users)])),
      "Sheets editor usage. Bold, italic, formats and Make secret are toolbar clicks, so they show under Buttons used.")}
    ${card("Buttons used", table(["Screen : button", "Clicks", "Users"], d.clicks.map((r) => [esc(r.event), num(r.count), num(r.users)])),
      "Named by button id. Useful to see whether features like export, checkpoints or custom themes get used.")}
    ${card("Settings changed", table(["Screen : field", "Changes", "Users"], d.changes.filter((r) => !r.event.startsWith("savings:")).map((r) => [esc(r.event), num(r.count), num(r.users)])))}
`)}`;
  const nOut = box.querySelector("#nudge-out");
  const nudge = async (method) => {
    try {
      const r = await api("/api/admin/nudges", { method });
      nOut.textContent = method === "GET" ? `${r.due} due now · ${r.total_sent} sent so far` : `Sent ${r.sent} · ${r.total_sent} sent so far`;
    } catch (e) { nOut.textContent = e.message; }
  };
  const nc = box.querySelector("#nudge-check"); if (nc) nc.onclick = () => nudge("GET");
  const ns = box.querySelector("#nudge-send"); if (ns) ns.onclick = () => { if (confirm("Send the reminder email to everyone due now?")) nudge("POST"); };
  box.querySelectorAll("[data-internal]").forEach((b) => (b.onclick = async () => {
    if (!confirm(`Mark ${b.dataset.internal} as internal testing? Their usage will be left out of all stats.`)) return;
    try { await api("/api/admin/internal", { method: "POST", body: { email: b.dataset.internal, internal: true } }); viewAdmin(host, "business"); }
    catch (e) { alert(e.message); }
  }));

  stackedBars(box.querySelector("#b-users"), { labels, fmt: num, axis: num,
    stacks: [{ name: "Returning", color: C[0], values: d.daily.returning_active }, { name: "New", color: C[1], values: d.daily.new_active },
      { name: "No account yet", color: C[3], values: d.daily.local || d.labels.map(() => 0) }],
    line: { name: "Sign-ups", color: C[2], values: d.daily.signups } });
  lines(box.querySelector("#b-saves"), { labels, fmt: num, axis: num, series: [{ name: "Records saved", color: C[0], values: d.daily.saves }] });
  drawBars("b-types", d.records_by_type, C[0]);
  drawBars("b-tx", d.depth.transactions, C[1]);
  drawBars("b-months", d.depth.months, C[2]);
}

// ================= traffic explorer =================
const SRC = { direct: "Direct / unknown", search: "Search engines", ai: "AI assistants", social: "Social", referral: "Other websites", email: "Email", campaign: "Campaign links" };
const T = { range: "30", from: "", to: "", group: "", split: "none", name: "", device: "", path: "",
  people: true, demo: true, bots: false, sources: new Set(Object.keys(SRC)),
  show: { views: true, visits: true, visitors: true, demo: true, bots: false } };
const SRC_HELP = { direct: "Typed the URL, bookmark, or no referrer sent", search: "Google, Bing, DuckDuckGo…", ai: "ChatGPT, Perplexity, Claude…", social: "Reddit, X, LinkedIn, Facebook…", referral: "Links on any other site", email: "Webmail and newsletter links", campaign: "Links tagged with utm_source" };
const SHOW = [["views", "Page views", "Every page loaded"], ["visits", "Visits", "A visitor's first page on a day"], ["visitors", "Unique visitors", "Distinct people"], ["demo", "Demo visits", "Visits to the live demo"], ["bots", "Bot fetches", "Pages loaded by bots (needs Bots ticked)"]];
const PALETTE = [...C, "var(--good)", "var(--bad)", "var(--muted)"];

async function traffic(box) {
  const today = new Date().toISOString().slice(0, 10);
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(label)}</option>`;
  const query = () => {
    const q = new URLSearchParams();
    if (T.range === "custom") { if (T.from) q.set("from", T.from); if (T.to) q.set("to", T.to); }
    else if (T.range === "today") { q.set("from", today); q.set("to", today); }
    else q.set("days", T.range);
    for (const k of ["group", "name", "device", "path"]) if (T[k]) q.set(k, T[k]);
    if (T.split !== "none") q.set("split", T.split);
    q.set("sources", [...T.sources, ...(T.bots ? ["bot"] : [])].join(","));
    q.set("audience", [T.people && "people", T.demo && "demo"].filter(Boolean).join(","));
    return q.toString();
  };
  const fmtLabel = (l, group) => group === "hour" ? l.slice(11, 16) + (l.slice(0, 10) === today ? "" : " " + short(l.slice(0, 10))) : (group === "week" ? "wk " : "") + short(l);
  const load = async () => {
    const out = box.querySelector("#tr-out");
    out.innerHTML = '<p class="muted">Loading…</p>';
    let d;
    const techDays = T.range === "today" || T.range === "7" ? 7 : T.range === "90" ? 90 : 30;
    let tech;
    try {
      [d, tech] = await Promise.all([api("/api/admin/traffic?" + query()), api(`/api/admin/tech?days=${techDays}`).catch((e) => ({ error: e.message }))]);
    } catch (e) { out.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    if (!out.isConnected) return;
    const nameSel = box.querySelector("#tr-name");
    nameSel.innerHTML = opt("", "Any site", T.name) + d.options.names.map((n) => opt(n, n, T.name)).join("");
    const t = d.totals, b = d.breakdown, labels = d.labels.map((l) => fmtLabel(l, d.group));
    const ok = !tech.error, r = ok ? tech.requests : {}, db = ok ? tech.db : {}, h = ok ? tech.health : { checks: [] }, tt = ok ? tech.traffic : null;
    const used = db.used_pct ?? null, failing = h.checks.filter((c) => !c.ok);
    const aiVisits = (b.sources.find((x) => x.label === "ai") || { value: 0 }).value;
    const tlabels = ok ? tech.labels.map(short) : [];
    out.innerHTML = `
      ${tiles(
        metric("Visits", num(t.visits), `${num(t.visitors)} unique · ${t.pages_per_visit} pages/visit`),
        metric("Visit → sign-up", tt ? pct(tt.funnel.signups, tt.funnel.visits) : "—", tt ? `${num(tt.funnel.signups)} new accounts (${techDays}d)` : ""),
        `<div id="k-gsc">${metric("Google clicks", "…", "Search Console")}</div>`,
        metric("From AI assistants", num(aiVisits), "visits"),
        metric("Server errors", `<span class="${r.err5 ? "bad" : "good"}">${num(r.err5)}</span>`, ok ? `${pct(r.err5, r.total)} of ${num(r.total)} requests (${techDays}d)` : ""),
        metric("Database", used == null ? bytes(db.size_bytes) : `<span class="${used > 80 ? "bad" : ""}">${used}%</span>`, ok ? `${bytes(db.size_bytes)} of ${num(db.limit_mb)} MB` : ""))}
      ${!ok ? `<p class="error">Health data: ${esc(tech.error)}</p>`
        : `<p class="adm-checks">${failing.length ? failing.map((c) => `<span class="bad">✗ ${esc(c.name)}${c.detail ? ` (${esc(c.detail)})` : ""}</span>`).join("") : `<span class="good">✓ All ${h.checks.length} health checks OK</span>`}</p>`}
      ${card(`Traffic · ${short(d.from)} – ${short(d.to)} · by ${d.group}`, bars("tr-chart"),
        T.split !== "none" ? "Each line is visits from one group (top 6, rest in Other)." : "")}
      <div class="adm-2">
        ${card("Sources", table(["Source", "Visits"], b.sources.flatMap((x) => [[`<b>${esc(SRC[x.label] || x.label)}</b>`, `<b>${num(x.value)}</b>`],
          ...((b.source_names || {})[x.label] || []).map((n) => [`<span class="muted">&nbsp;&nbsp;&nbsp;↳ ${esc(n.label)}</span>`, num(n.value)])])), "Real use only (no demo, no bots).")}
        ${card("Landing pages", table(["Page", "Visits"], b.landing.map((x) => [esc(x.label), num(x.value)])))}
      </div>
      <div id="tr-gsc"><p class="muted">Loading Google search queries &amp; rank positions…</p></div>
      ${ok ? `<div class="adm-2">
        ${card("Errors users hit", table(["Where", "Message", "Times", "Users", "Last"],
          tech.errors.grouped.map((e) => [`${esc(e.kind)}<br><span class="muted">${esc(e.path)}</span>`, esc(e.message), num(e.n), num(e.users), when(e.last)]), "No errors. 🎉"),
          "server = crash on our side · api = a request the app rejected · client = a JavaScript error in someone's browser.")}
        ${card("Broken links (404)", table(["Path", "Hits"], tt.not_found.map((x) => [esc(x.label), num(x.value)]), "No missing pages."))}
      </div>` : ""}
      ${more(`
        <div class="kpis">
          ${metric("Page views", num(t.views))}
          ${metric("Demo visits", num(t.demo_visits), T.demo ? `${num(t.demo_visitors)} visitors · ${num(t.demo_views)} views` : "add Demo under Count traffic from")}
          ${metric("Bot fetches", num(t.bots), T.bots ? "" : "add Bots under Count traffic from")}
          ${ok ? metric("Requests", num(r.total), `average ${num(r.avg_ms)} ms · ${num(r.slow)} over 1 s`) + metric("Client errors (4xx)", num(r.err4), `${pct(r.err4, r.total)} of requests`)
            + metric("Email sign-in codes", num(tech.login_codes.sent), `${pct(tech.login_codes.used, tech.login_codes.sent)} used · ${num(tech.login_codes.locked)} locked out`) : ""}
        </div>
        ${tt ? card("Visitor funnel", table(["Step", "Count", "Of visits"], [
          ["Visits", num(tt.funnel.visits), "100%"], ["Opened sign-in page", num(tt.funnel.login_page), pct(tt.funnel.login_page, tt.funnel.visits)],
          ["Reached the app", num(tt.funnel.reached_app), pct(tt.funnel.reached_app, tt.funnel.visits)], ["New accounts", num(tt.funnel.signups), pct(tt.funnel.signups, tt.funnel.visits)]]), `Last ${techDays} days.`) : ""}
        <div class="adm-2">
          ${card("Most viewed pages", table(["Page", "Views"], b.pages.map((x) => [esc(x.label), num(x.value)])))}
          ${card("Sites", table(["Site", "Visits"], b.names.map((x) => [esc(x.label), num(x.value)])))}
        </div>
        <div class="adm-2">
          ${card("Other websites linking here", table(["Website", "Visits"], b.referrers.map((x) => [esc(x.label), num(x.value)])))}
          ${card("Devices", table(["Device", "Visits"], b.devices.map((x) => [esc(x.label), num(x.value)])))}
        </div>
        <div class="adm-2">
          ${card("Demo · how they arrived", table(["Source", "Demo visits"], b.demo_sources.map((x) => [esc(SRC[x.label] || x.label), num(x.value)])), b.demo_names.length ? "Top: " + b.demo_names.slice(0, 5).map((x) => `${esc(x.label)} (${num(x.value)})`).join(", ") : "")}
          ${card("AI assistant landing pages", table(["Page", "Visits from AI"], (d.ai_landing || []).map((x) => [esc(x.label), num(x.value)]), "No AI visits in this period."))}
        </div>
        <div class="adm-2">
          ${card("Pages AI bots read", table(["Page", "Fetches"], (d.ai_bot_pages || []).map((x) => [esc(x.label), num(x.value)]), "No AI bot fetches in this period."), "Includes /llms.txt.")}
          ${card("Crawlers and AI bots", table(["Bot", "Pages fetched"], (tt ? tt.bots : d.bot_names).map((x) => [esc(x.label), num(x.value)])))}
        </div>
        ${ok ? `
        ${card("Requests and server errors", bars("t-req"))}
        ${card("Endpoints", table(["Route", "Requests", "4xx", "5xx", "Avg ms", "Max ms", "Over 1 s"],
          r.routes.map((x) => [esc(x.route), num(x.count), x.err4 ? num(x.err4) : "", x.err5 ? `<span class="bad">${num(x.err5)}</span>` : "", num(x.avg_ms), num(x.max_ms), x.slow ? num(x.slow) : ""])))}
        ${card("Slowest pages", table(["Page", "Average ms"], tt.slow_pages.map((x) => [esc(x.label), num(x.value)])), "Server time only, pages with 3+ views.")}
        ${tech.errors.recent.length ? card("Latest errors", tech.errors.recent.map((e) => `<details class="adm-err"><summary><span class="muted">${when(e.at)}</span> · ${esc(e.kind)} · ${esc(e.path)} · ${esc(e.message)}</summary>${e.detail ? `<pre>${esc(e.detail)}</pre>` : ""}</details>`).join("")) : ""}
        <div class="card"><h2>Database</h2>
          ${used != null ? `<div class="adm-gauge" role="img" aria-label="${used}% of storage used"><span style="width:${Math.min(100, used)}%" class="${used > 80 ? "hot" : used > 60 ? "warm" : ""}"></span></div>
            <p>${bytes(db.size_bytes)} of ${num(db.limit_mb)} MB used${db.room_for_records != null ? ` · room for about <strong>${num(db.room_for_records)}</strong> more records at the current average size` : ""}.</p>` : ""}
          ${db.error ? `<p class="error">${esc(db.error)}</p>` : ""}
          ${(db.notes || []).map((n) => `<p class="notice">${esc(n)}</p>`).join("")}
          <div class="kpis">
            ${metric("Live records", num(db.records), `${num(db.tombstones)} deleted markers kept for sync`)}
            ${db.connections != null ? metric("Connections", `${num(db.connections)} / ${num(db.max_connections)}`, `${num(db.active_connections)} active now`) : ""}
            ${db.cache_hit_pct != null ? metric("Cache hit rate", db.cache_hit_pct + "%", "aim for 99%+") : ""}
            ${metric("Round trip", (db.ping_ms ?? "—") + " ms", "app → database")}
            ${db.deadlocks != null ? metric("Deadlocks / rollbacks", `${num(db.deadlocks)} / ${db.rollback_pct}%`, "since stats reset") : ""}
          </div>
          ${table(["Table", "Size", "Rows", "Dead rows"], (db.tables || []).map((x) => [esc(x.name), bytes(x.bytes), num(x.rows), x.dead_rows == null ? "" : num(x.dead_rows)]))}
          <p class="muted">Python ${esc(h.python)} · Django ${esc(h.django)} · ${esc(db.version || db.vendor)} · process up ${num(h.pid_uptime_min)} min. Neon free: 0.5 GB, compute suspends when idle. Render free sleeps after 15 min idle (cold starts below).</p>
        </div>
        ${card("App starts (cold starts)", bars("t-boots"), "App process starts per day (2 workers per start). Many starts means the free host sleeps often.")}` : ""}
        <p class="muted">Page views are kept for ${d.retention_days} days. Internal testing users are left out.</p>`)}`;
    if (ok) {
      stackedBars(out.querySelector("#t-req"), { labels: tlabels, fmt: num, axis: num, height: 220,
        stacks: [{ name: "Requests", color: C[0], values: r.daily }], line: { name: "Server errors", color: "var(--bad)", values: r.err5_daily } });
      stackedBars(out.querySelector("#t-boots"), { labels: tlabels, fmt: num, axis: num, height: 180, stacks: [{ name: "Process starts", color: C[2], values: tech.boots }] });
    }
    let series;
    if (d.split.length) series = d.split.map((s, i) => ({ name: T.split === "source" ? (s.name === "bot" ? "Bots" : s.name === "demo" ? "Demo (all sources)" : SRC[s.name] || s.name) : s.name, dashed: (s.name === "bot" || s.name === "demo") && T.split === "source", color: PALETTE[i % PALETTE.length], values: s.values }));
    else series = [["views", "Page views", C[0]], ["visits", "Visits", C[1]], ["visitors", "Unique visitors", C[2]], ["demo", "Demo visits", "var(--good)", true], ["bots", "Bot fetches", C[3], true]]
      .filter(([k]) => T.show[k]).map(([k, name, color, dashed]) => ({ name, color, values: d.series[k], dashed }));
    const el = out.querySelector("#tr-chart");
    if (series.length) lines(el, { labels, fmt: num, axis: num, series }); else el.innerHTML = '<p class="muted">Pick at least one line.</p>';
    const gscDays = T.range === "7" || T.range === "today" ? 7 : T.range === "90" ? 90 : 28;
    renderSearchQueries(out.querySelector("#tr-gsc"), gscDays, out.querySelector("#k-gsc"));
  };

  box.innerHTML = `<div class="card adm-filters">
    <div class="row" style="flex-wrap:wrap;gap:8px">
      <div class="seg" role="group" aria-label="Range">${[["today", "Today"], ["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["custom", "Custom"]]
        .map(([k, l]) => `<button type="button" data-tr-range="${k}" class="${T.range === k ? "on" : ""}" aria-pressed="${T.range === k}">${l}</button>`).join("")}</div>
      <span id="tr-custom" ${T.range === "custom" ? "" : "hidden"}><input type="date" id="tr-from" value="${T.from}" max="${today}"> – <input type="date" id="tr-to" value="${T.to || today}" max="${today}"></span>
      <span class="spacer"></span>
    </div>
    <details class="tr-more"${T.filtersOpen ? " open" : ""}><summary class="muted">More filters</summary>
    <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:8px">
      <label>Group by <select id="tr-group">${opt("", "Auto", T.group)}${opt("hour", "Hour", T.group)}${opt("day", "Day", T.group)}${opt("week", "Week", T.group)}</select></label>
      <label>Lines <select id="tr-split">${opt("none", "Totals", T.split)}${opt("source", "By source", T.split)}${opt("device", "By device", T.split)}${opt("page", "By landing page", T.split)}${opt("bot", "By bot", T.split)}</select></label>
      <label>Site <select id="tr-name">${opt("", "Any site", T.name)}</select></label>
      <label>Device <select id="tr-device">${opt("", "All", T.device)}${opt("desktop", "Desktop", T.device)}${opt("mobile", "Mobile", T.device)}${opt("tablet", "Tablet", T.device)}</select></label>
      <label>Page starts with <input id="tr-path" value="${esc(T.path)}" style="max-width:160px"></label>
    </div>
    <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:8px;align-items:flex-end">
      <div class="msel-wrap"><span>Count traffic from</span>
        <details class="msel" id="tr-who"><summary id="tr-who-sum"></summary><div class="msel-pop">
          <p class="muted msel-head">Who</p>
          <label><input type="checkbox" id="tr-aud-people" ${T.people ? "checked" : ""}> <span>People<small class="muted">Real visitors using the site and app</small></span></label>
          <label><input type="checkbox" id="tr-aud-demo" ${T.demo ? "checked" : ""}> <span>Demo<small class="muted">Visitors trying the live demo (/app?demo=1), counted apart</small></span></label>
          <label><input type="checkbox" id="tr-bots" ${T.bots ? "checked" : ""}> <span>Bots<small class="muted">Search crawlers, AI scrapers, uptime checks</small></span></label>
          <p class="muted msel-head">How they arrived (people and demo)</p>
          ${Object.entries(SRC).map(([k, l]) => `<label title="${esc(SRC_HELP[k])}"><input type="checkbox" data-tr-src="${k}" ${T.sources.has(k) ? "checked" : ""}> <span>${l}<small class="muted">${esc(SRC_HELP[k])}</small></span></label>`).join("")}
          <p class="msel-acts"><button type="button" id="tr-src-all" class="link">All sources</button> · <button type="button" id="tr-src-none" class="link">None</button></p>
        </div></details></div>
      <div class="msel-wrap" id="tr-show" ${T.split !== "none" ? "hidden" : ""}><span>Chart lines</span>
        <details class="msel"><summary id="tr-show-sum"></summary><div class="msel-pop">
          ${SHOW.map(([k, l, h]) => `<label><input type="checkbox" data-tr-show="${k}" ${T.show[k] ? "checked" : ""}> <span>${l}<small class="muted">${h}</small></span></label>`).join("")}
        </div></details></div>
    </div>
    <details class="muted tr-help" style="margin-top:8px"><summary>What do these filters mean?</summary><ul>
      <li><b>Range / Group by</b> — the period shown, and whether each chart point is an hour, day or week (Auto picks one).</li>
      <li><b>Lines</b> — Totals draws one line per measure; the other choices draw one line per source, device, landing page or bot (visits only).</li>
      <li><b>Site / Device / Page starts with</b> — narrow everything to one site, device type, or pages under a path like <code>/calculators/</code>.</li>
      <li><b>Count traffic from</b> — three separate groups: <i>People</i> (real use), <i>Demo</i> (the live demo) and <i>Bots</i> (off by default). They are never added together. The source ticks (search, AI, social…) narrow both people and demo.</li>
      <li><b>Chart lines</b> — which measures to draw when Lines is Totals. A <i>page view</i> is any page load; a <i>visit</i> is a visitor's first page on a day; <i>unique visitors</i> are distinct people.</li>
    </ul></details>
    </details>
  </div><div id="tr-out"></div>`;
  box.querySelector(".tr-more").addEventListener("toggle", (e) => { if (e.target.classList.contains("tr-more")) T.filtersOpen = e.target.open; });

  box.querySelectorAll("[data-tr-range]").forEach((b) => (b.onclick = () => { T.range = b.dataset.trRange; traffic(box); }));
  const on = (id, ev, fn) => (box.querySelector(id)[ev] = fn);
  on("#tr-from", "onchange", (e) => { T.from = e.target.value; load(); });
  on("#tr-to", "onchange", (e) => { T.to = e.target.value; load(); });
  for (const k of ["group", "split", "name", "device"]) on("#tr-" + k, "onchange", (e) => {
    T[k] = e.target.value;
    if (k === "split") box.querySelector("#tr-show").hidden = T.split !== "none";
    if (k === "split" && T.split === "bot" && !T.bots) { T.bots = true; box.querySelector("#tr-bots").checked = true; }
    reload();
  });
  const summarize = () => {
    const n = T.sources.size, all = Object.keys(SRC).length;
    const src = n === all ? "" : n === 0 ? " (no sources)" : n === 1 ? ` (${SRC[[...T.sources][0]]})` : ` (${n} of ${all} sources)`;
    const who = [T.people && "People", T.demo && "Demo", T.bots && "Bots"].filter(Boolean);
    box.querySelector("#tr-who-sum").textContent = (who.join(", ") || "Nothing") + (T.people || T.demo ? src : "");
    const sh = SHOW.filter(([k]) => T.show[k]).map(([, l]) => l);
    box.querySelector("#tr-show-sum").textContent = sh.length === SHOW.length ? "All" : sh.join(", ") || "None";
  };
  const reload = () => { summarize(); load(); };
  // close dropdowns on outside click
  box.querySelectorAll("details.msel").forEach((d) => d.addEventListener("toggle", () => { if (d.open) box.querySelectorAll("details.msel").forEach((o) => o !== d && (o.open = false)); }));
  document.addEventListener("click", (e) => box.querySelectorAll("details.msel[open]").forEach((d) => !d.contains(e.target) && (d.open = false)));
  const srcBoxes = [...box.querySelectorAll("[data-tr-src]")];
  srcBoxes.forEach((c) => (c.onchange = () => { c.checked ? T.sources.add(c.dataset.trSrc) : T.sources.delete(c.dataset.trSrc); reload(); }));
  const setAll = (v) => { srcBoxes.forEach((c) => { c.checked = v; v ? T.sources.add(c.dataset.trSrc) : T.sources.delete(c.dataset.trSrc); }); reload(); };
  on("#tr-src-all", "onclick", () => setAll(true));
  on("#tr-src-none", "onclick", () => setAll(false));
  on("#tr-aud-people", "onchange", (e) => { T.people = e.target.checked; reload(); });
  on("#tr-aud-demo", "onchange", (e) => { T.demo = e.target.checked; reload(); });
  on("#tr-path", "onchange", (e) => { T.path = e.target.value.trim(); load(); });
  on("#tr-bots", "onchange", (e) => { T.bots = e.target.checked; if (T.bots) T.show.bots = true; box.querySelector('[data-tr-show="bots"]').checked = T.show.bots; reload(); });
  box.querySelectorAll("[data-tr-show]").forEach((c) => (c.onchange = () => { T.show[c.dataset.trShow] = c.checked; reload(); }));
  summarize();
  if (T.range === "custom" && !T.from) T.from = new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10);
  if (T.range === "custom") box.querySelector("#tr-from").value = T.from;
  await load();
}

// ================= Google search queries & rank =================
const fmtPos = (p) => {
  if (p == null || !p) return "—";
  const page = Math.ceil(p / 10);
  const cls = p <= 3 ? "good" : p <= 10 ? "" : "muted";
  return `<span class="${cls}">#${p.toFixed(1)}</span> <small class="muted">(p.${page})</small>`;
};

async function renderSearchQueries(el, days = 28, tile = null) {
  if (!el) return;
  let sq;
  const setTile = (v, sub) => { if (tile && tile.isConnected) tile.innerHTML = metric("Google clicks", v, sub); };
  try { sq = await api(`/api/admin/search-queries?days=${days}`); } catch (e) { el.innerHTML = ""; setTile("—", "unavailable"); return; }
  if (!el.isConnected) return;
  const st = sq.totals || {};
  if (!sq.enabled || sq.error) setTile("—", sq.enabled ? "Search Console error" : "Search Console not connected");
  else setTile(num(st.clicks), st.position != null ? `avg rank #${st.position.toFixed(1)} · ${sq.days}d` : `${sq.days}d`);
  if (!sq.enabled) {
    el.innerHTML = card("Google search queries & rank position",
      `<p class="muted">Connect Google Search Console (<code>GSC_SERVICE_ACCOUNT_JSON</code>) to see what users searched on Google and where we ranked in the search results.</p>`);
    return;
  }
  if (sq.error) {
    el.innerHTML = card("Google search queries & rank position", `<p class="error" role="alert">${esc(sq.error)}</p>`);
    return;
  }
  const t = sq.totals || {};
  const period = sq.from && sq.to ? `${short(sq.from)} – ${short(sq.to)} (${sq.days}d, Search Console lags ~2 days)` : `${days} days`;
  el.innerHTML = `
    <div class="card">
      <div class="row" style="flex-wrap:wrap;gap:8px"><h2 style="margin:0">Google search queries &amp; SERP rank</h2><span class="spacer"></span>
        <div class="seg" role="group" aria-label="Search Console period">${[7, 28, 90].map((n) => `<button type="button" data-sq-days="${n}" class="${sq.days === n ? "on" : ""}" aria-pressed="${sq.days === n}">${n}d</button>`).join("")}</div>
      </div>
      <p class="muted">${esc(period)} · Property: ${esc(sq.property)}. Position #1–10 is page 1 of Google results; #11–20 is page 2.</p>
      <div class="kpis">
        ${metric("Search clicks", num(t.clicks), "from Google search")}
        ${metric("Impressions", num(t.impressions), "times shown in results")}
        ${metric("Click-through rate", (t.ctr ?? 0) + "%", "clicks ÷ impressions")}
        ${metric("Average rank", t.position != null ? "#" + t.position.toFixed(1) : "—", t.position != null ? `page ${Math.ceil(t.position / 10)} on average` : "no impressions yet")}
        ${metric("Distinct queries", num(t.queries))}
      </div>
      <div class="adm-2">
        <div>
          <h3>What people searched</h3>
          ${table(["Search query", "Avg rank", "Clicks", "Impr.", "CTR"],
            (sq.queries || []).slice(0, 30).map((r) => [esc(r.query), fmtPos(r.position), num(r.clicks), num(r.impressions), r.ctr + "%"]),
            "No search queries recorded for this period yet.")}
        </div>
        <div>
          <h3>Query → Landing page &amp; rank</h3>
          ${table(["Query", "Page", "Rank", "Clicks", "Impr."],
            (sq.query_pages || []).slice(0, 30).map((r) => [esc(r.query), `<a href="${esc(r.path)}" target="_blank" rel="noopener">${esc(r.path)}</a>`, fmtPos(r.position), num(r.clicks), num(r.impressions)]),
            "No query/page pairs recorded yet.")}
        </div>
      </div>
      <h3>Pages in Google search results</h3>
      ${table(["Page", "Avg rank", "Clicks", "Impressions", "CTR"],
        (sq.pages || []).slice(0, 25).map((r) => [`<a href="${esc(r.path)}" target="_blank" rel="noopener">${esc(r.path)}</a>`, fmtPos(r.position), num(r.clicks), num(r.impressions), r.ctr + "%"]),
        "No pages shown in Google search results in this period.")}
    </div>`;
  el.querySelectorAll("[data-sq-days]").forEach((b) => (b.onclick = () => {
    const n = +b.dataset.sqDays;
    el.innerHTML = '<p class="muted">Loading Google search queries &amp; rank positions…</p>';
    renderSearchQueries(el, n, tile);
  }));
}

// ================= Google indexing =================
async function indexing(box) {
  // Pages are checked one request at a time, so no request runs long enough to time out.
  const S = { d: await api("/api/admin/indexing"), current: null, running: false, stop: false, errors: [], sqDays: 28 };
  const checkOne = async (path) => {
    S.current = path; draw();
    try {
      const r = await api("/api/admin/indexing", { method: "POST", body: { path } });
      S.d = { ...r, error: "" };
      if (r.error) S.errors.push(r.error);
    } catch (e) { S.errors.push(`${path}: ${e.message}`); }
    S.current = null; draw();
  };
  const checkAll = async (paths) => {
    S.running = true; S.stop = false; S.errors = [];
    for (const path of paths) { if (S.stop) break; await checkOne(path); }
    S.running = false; draw();
  };
  const draw = () => {
    const d = S.d;
    if (!d.enabled) {
      box.innerHTML = card("Google indexing", `<p>Not set up yet. Add a Google service account key as <code>GSC_SERVICE_ACCOUNT_JSON</code> on Render (steps in <code>core/gsc.py</code>).</p>`);
      return;
    }
    const busy = S.running || S.current;
    const missing = d.pages.filter((p) => p.checked && !p.indexed);
    const stale = d.pages.filter((p) => p.checked && p.indexed && p.stale);
    const status = (p) => p.path === S.current ? '<span class="idx-spin" aria-hidden="true"></span> Checking…'
      : !p.checked ? '<span class="muted">Not checked</span>'
      : `${p.indexed ? (p.stale ? "<strong>Indexed, outdated</strong>" : "Indexed") : "<strong>Not indexed</strong>"}${p.requested_at ? `<br><span class="muted">Requested ${when(p.requested_at)}</span>` : ""}`;
    const changed = (p) => !p.changed_at ? "—"
      : p.stale ? `<strong title="Changed after Google last crawled it">${when(p.changed_at)}</strong>` : when(p.changed_at);
    const icon = (paths) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
    const row = (p) => [`<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.path)}</a>`, status(p),
      esc(p.coverage), p.last_crawl ? when(p.last_crawl) : "—", changed(p),
      `<span class="idx-acts"><button type="button" class="idx-btn" data-idx="${esc(p.path)}" title="Check ${esc(p.path)} again" aria-label="Check ${esc(p.path)} again" ${busy ? "disabled" : ""}>${icon('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>')}</button>${p.checked
        ? `<a class="idx-btn idx-req${p.stale || !p.indexed ? " hot" : ""}" role="button" href="${esc(p.inspect_url)}" target="_blank" rel="noopener" data-req="${esc(p.path)}" data-url="${esc(p.url)}" data-exact="${p.inspect_exact ? 1 : ""}" title="${p.inspect_exact ? `Request indexing: opens ${esc(p.path)} in Search Console URL Inspection` : `Copies ${esc(p.url)} and opens Search Console: paste it in the inspect bar at the top. Check the page once to get a direct link.`}" aria-label="Request indexing for ${esc(p.path)}">${icon('<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>')}${p.indexed ? "Reindex" : "Index"}</a>` : ""}</span>`];
    const cols = ["Page", "Status", "Google says", "Last crawled", "Page changed", "Actions"];
    const done = S.running ? d.pages.findIndex((p) => p.path === S.current) : -1;
    box.innerHTML = `<style>.idx-btn{padding:2px 6px;min-height:0;line-height:0;margin:0}.idx-acts{display:inline-flex;gap:6px;align-items:center;justify-content:flex-end}.idx-req{display:inline-flex;align-items:center;gap:4px;line-height:1.2;font-size:.85em;text-decoration:none;border:1px solid currentColor;border-radius:6px;opacity:.75}.idx-req.hot{opacity:1;font-weight:600}.idx-spin{display:inline-block;width:.8em;height:.8em;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:idx-spin .7s linear infinite;vertical-align:-.1em}@keyframes idx-spin{to{transform:rotate(360deg)}}</style>
      <div class="kpis">${metric("Indexed", num(d.pages.filter((p) => p.indexed).length), `of ${d.pages.length} public pages`)}${metric("Not indexed", num(missing.length))}${metric("Changed since crawl", num(stale.length), "Google has an older copy")}${metric("Last checked", d.checked_at ? when(d.checked_at) : "Never")}</div>
      ${d.error ? `<p class="error" role="alert">${esc(d.error)}</p>` : ""}
      ${S.errors.length ? `<p class="error" role="alert">${S.errors.slice(0, 3).map(esc).join("<br>")}${S.errors.length > 3 ? `<br>…and ${S.errors.length - 3} more` : ""}</p>` : ""}
      ${card("Needs attention", table(cols, [...missing, ...stale].map(row), d.pages.some((p) => p.checked) ? "Every checked page is indexed and up to date." : "No pages checked yet. Use “Check all” below to run the first check."),
        `Not indexed, or changed after Google last crawled it. “Index” / “Reindex” opens the page in Search Console URL Inspection: click Request indexing there. Property: ${esc(d.property)}`)}
      ${card("All public pages", table(cols, d.pages.map(row)),
        `Checked automatically after a deploy when the last check is over 6 days old.`)}
      ${S.running
        ? `<button type="button" id="idx-stop">Stop</button> <span class="muted" aria-live="polite">Checking ${done + 1} of ${d.pages.length}…</span>`
        : `<button type="button" class="primary" id="idx-check" ${busy ? "disabled" : ""}>Check all</button>
           ${missing.length || stale.length || d.pages.some((p) => !p.checked) ? `<button type="button" id="idx-check-missing" ${busy ? "disabled" : ""}>Check unindexed, changed &amp; unchecked</button>` : ""}`}`;
    const on = (sel, fn) => { const el = box.querySelector(sel); if (el) el.onclick = fn; };
    on("#idx-check", () => checkAll(d.pages.map((p) => p.path)));
    on("#idx-check-missing", () => checkAll(d.pages.filter((p) => !p.indexed || p.stale).map((p) => p.path)));
    on("#idx-stop", () => { S.stop = true; box.querySelector("#idx-stop").disabled = true; });
    box.querySelectorAll("[data-idx]").forEach((b) => (b.onclick = () => { S.errors = []; checkOne(b.dataset.idx); }));
    // The link opens Search Console in a new tab; remember the request so the row shows "Requested" until Google recrawls.
    box.querySelectorAll("[data-req]").forEach((a) => (a.onclick = () => {
      if (!a.dataset.exact) navigator.clipboard?.writeText(a.dataset.url).catch(() => {});
      api("/api/admin/indexing", { method: "POST", body: { path: a.dataset.req, requested: true } })
        .then((r) => { S.d = { ...r, error: "" }; if (!S.running) draw(); })
        .catch((e) => { S.errors = [`${a.dataset.req}: ${e.message}`]; draw(); });
    }));
  };
  draw();
}

// ================= admins =================
async function admins(box) {
  const draw = (d, err = "") => {
    box.innerHTML = card("Admins", `${table(["Email", "Added by", "Added", ""], d.admins.map((a) => [esc(a.email),
      a.owner ? "Owner" : esc(a.added_by), a.added ? short(a.added.slice(0, 10)) : "",
      a.owner ? '<span class="muted">Can\'t be removed</span>' : `<button type="button" data-rm="${esc(a.email)}">Remove</button>`]))}
      <label for="adm-email">Add an admin by email</label>
      <div class="row"><input id="adm-email" type="email" placeholder="name@example.com" style="max-width:320px"><button type="button" class="primary" id="adm-add">Add admin</button></div>
      <p class="error" role="alert">${esc(err)}</p>`,
      "Admins see this tab after signing in with that email. They can't see anyone's financial data; nobody can.");
    box.querySelector("#adm-add").onclick = () => act("POST", box.querySelector("#adm-email").value);
    box.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => { if (confirm(`Remove ${b.dataset.rm} as admin?`)) act("DELETE", b.dataset.rm); }));
  };
  let current = await api("/api/admin/admins");
  const act = async (method, email) => {
    try { current = await api("/api/admin/admins", { method, body: { email } }); draw(current); }
    catch (e) { draw(current, e.message); }
  };
  box.innerHTML = '<div id="adm-admins"></div><div id="adm-internal"></div>';
  const adminBox = box.querySelector("#adm-admins");
  box = adminBox;
  draw(current);
  internalUsers(adminBox.parentNode.querySelector("#adm-internal"));
}

// Internal testing users: their usage is left out of the Business and Technical stats.
async function internalUsers(box) {
  const draw = (d, err = "") => {
    box.innerHTML = card("Internal testing users", `${table(["Email", "Why", ""], d.users.map((u) => [esc(u.email),
      u.manual ? "Marked by an admin" : "Email matches " + esc(d.rule.join(", ")),
      `<button type="button" data-unmark="${esc(u.email)}">Count in stats</button>`]), "No internal users.")}
      <label for="adm-int-email">Mark a user as internal by email</label>
      <div class="row"><input id="adm-int-email" type="email" placeholder="name@example.com" style="max-width:320px"><button type="button" class="primary" id="adm-int-add">Mark internal</button></div>
      <p class="error" role="alert">${esc(err)}</p>`,
      "Page views, app usage, records and errors from these users are left out of every dashboard number. Anonymous visits before they sign in can't be told apart.");
    box.querySelector("#adm-int-add").onclick = () => act(box.querySelector("#adm-int-email").value, true);
    box.querySelectorAll("[data-unmark]").forEach((b) => (b.onclick = () => act(b.dataset.unmark, false)));
  };
  let current = await api("/api/admin/internal");
  const act = async (email, internal) => {
    try { current = await api("/api/admin/internal", { method: "POST", body: { email, internal } }); draw(current); }
    catch (e) { draw(current, e.message); }
  };
  draw(current);
}


// ================= payments & app version =================
// Which app users get (/app or /appv2), the payment keys (stored encrypted on the server, never in code),
// Sheets Pro grants and the latest orders.
async function payments(box) {
  let d = await api("/api/admin/payments");
  const draw = (msg = "", err = "") => {
    const field = (f) => `<label for="pf-${f.key}">${esc(f.label)}${f.secret ? ` <small class="muted">${f.set ? "· saved (leave as is to keep)" : "· not set"}</small>` : ""}</label>
      ${f.key.endsWith("_mode") ? `<select id="pf-${f.key}" data-pf="${f.key}"><option value="test"${f.value !== "live" ? " selected" : ""}>test</option><option value="live"${f.value === "live" ? " selected" : ""}>live</option></select>`
        : `<input id="pf-${f.key}" data-pf="${f.key}" ${f.secret ? 'type="password" autocomplete="new-password"' : 'type="text" autocomplete="off"'} value="${esc(f.value)}" spellcheck="false">`}`;
    const group = (keys) => d.fields.filter((f) => keys.includes(f.key)).map(field).join("");
    box.innerHTML = card("App version for users", `
      <div class="seg" role="group" aria-label="App version">${[["v1", "v1 · /app (current)"], ["v2", "v2 · /appv2 (calm)"]].map(([k, l]) => `<button type="button" data-ver="${k}" class="${d.ui_version === k ? "on" : ""}" aria-pressed="${d.ui_version === k}">${l}</button>`).join("")}</div>
      <p class="muted small">Users only get the version picked here; the other address shows "not found" to them. Admins can open both: <a href="/app">/app</a> · <a href="/appv2">/appv2</a>. Public links (Start free, Live demo, Open Dashboard) follow this switch. The data is the same in both.</p>`)
      + card("Sheets Pro prices", group(["pay_inr_price", "pay_usd_price"]))
      + card("Cashfree (India, ₹)", `${group(["cashfree_mode", "cashfree_app_id", "cashfree_secret"])}
        <p class="muted small">Webhook URL to add in Cashfree → Developers → Webhooks (Payment success, failed, refund): <code>${esc(d.webhooks.cashfree)}</code>. Status: ${d.rails.inr ? "ready ✓" : "not set up"}.</p>`)
      + card("Dodo Payments (international)", `${group(["dodo_mode", "dodo_api_key", "dodo_webhook_secret", "dodo_product_id"])}
        <p class="muted small">Create a one-time product in Dodo for Sheets Pro and paste its id. Webhook URL (payment.succeeded, payment.failed, refund.succeeded): <code>${esc(d.webhooks.dodo)}</code>. Status: ${d.rails.intl ? "ready ✓" : "not set up"}.</p>`)
      + `<p class="row"><button type="button" class="primary" id="pf-save">Save payment settings</button><span class="muted small" role="status">${esc(msg)}</span></p><p class="error" role="alert">${esc(err)}</p>`
      + card("Sheets Pro users", `${table(["Email", "How", "When", "Active"], d.pro.map((e) => [esc(e.email), esc(e.source + (e.ref ? " · " + e.ref : "")), when(e.at), e.active ? "yes" : "no"]), "Nobody yet.")}
        <label for="pf-grant">Grant or revoke Sheets Pro by email</label>
        <div class="row"><input id="pf-grant" type="email" placeholder="name@example.com" style="max-width:320px"><button type="button" id="pf-grant-go" class="primary">Grant</button><button type="button" id="pf-revoke-go">Revoke</button></div>`)
      + card("Latest orders", table(["Order", "Email", "Provider", "Amount", "Status", "When"], d.orders.map((o) => [esc(o.order_id), esc(o.email), esc(o.provider + " · " + o.mode),
        o.amount ? (o.currency === "INR" ? "₹" : "$") + (o.amount / 100).toLocaleString("en-IN") : "—", esc(o.status), when(o.at)]), "No orders yet."));
    box.querySelectorAll("[data-ver]").forEach((b) => (b.onclick = async () => {
      if (b.dataset.ver === d.ui_version) return;
      if (!confirm(`Switch every user to ${b.dataset.ver === "v2" ? "v2 (/appv2)" : "v1 (/app)"}? The other address will show "not found" to them.`)) return;
      try { d = await api("/api/admin/payments", { method: "POST", body: { ui_version: b.dataset.ver } }); draw("Users now get " + d.ui_version + "."); } catch (e) { draw("", e.message); }
    }));
    box.querySelector("#pf-save").onclick = async () => {
      const body = {};
      box.querySelectorAll("[data-pf]").forEach((el) => (body[el.dataset.pf] = el.value));
      try { d = await api("/api/admin/payments", { method: "POST", body }); draw("Saved."); } catch (e) { draw("", e.message); }
    };
    const grant = async (action) => {
      const email = box.querySelector("#pf-grant").value;
      try { d = await api("/api/admin/entitlement", { method: "POST", body: { email, action, sku: "sheets_pro" } }); draw(action === "revoke" ? "Revoked." : "Granted."); } catch (e) { draw("", e.message); }
    };
    box.querySelector("#pf-grant-go").onclick = () => grant("grant");
    box.querySelector("#pf-revoke-go").onclick = () => grant("revoke");
  };
  draw();
}
