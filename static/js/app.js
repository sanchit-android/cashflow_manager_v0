import * as C from "./crypto.js";
import * as E from "./engine.js";
import { api, device, store } from "./store.js";
import { readXlsx } from "./xlsx.js";
import * as I from "./importer.js";
import { mountGrid, isPhone } from "./grid.js";
import { buildSuggest, parseAmountInput, hasRefs } from "./cells.js";
import * as P from "./plan.js";
import * as N from "./insights.js";
import { stackedBars, lines, hbars, money } from "./charts.js";
import { catIcon } from "./icons.js";
import { setCurrency, currencyOptions, guessCurrency, compact } from "./currency.js";
import { track, funnel, startTracking } from "./track.js";
import { viewAdmin, ADMIN_VIEWS } from "./admin.js";
import * as F from "./formula.js";
import { mountGamesCloud } from "./games.js";
import { loadLocal, hasLocal, clearLocal } from "./local.js";
import { initChat, openChat, prefillChat, CHAT_ICON, ensureDock, runPinned } from "./chat.js";
import { openSheet, topSheet } from "./sheet.js";
import { mountRecordList } from "./reclist.js";

const root = document.getElementById("root");
// /appv2 renders the same app with the calm v2 look (templates/appv2.html sets data-ui="v2"). Data and logic are shared.
const V2 = document.documentElement.dataset.ui === "v2";
const tabsEl = document.getElementById("tabs");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inr = money;
const today = () => new Date().toISOString().slice(0, 10);
const html = (s) => { root.innerHTML = s; };
const $ = (sel) => root.querySelector(sel);
const $$ = (sel) => [...root.querySelectorAll(sel)];

const THEMES = {
  sky: ["Monsoon Sky", "linear-gradient(160deg,#eef8fb,#a0e0ef)", "#005a9c"],
  retro: ["Retro Diner", "#fbefe9", "#ff8882"],
  coffee: ["Filter Coffee", "#eedfc7", "#ce7f20"],
  moss: ["Moss", "#222c30", "#9cb080"],
  sea: ["Deep Sea", "#131b2b", "#7fb3c4"],
};
// Themes we no longer offer map to the closest one we keep (also done in theme.js before first paint).
const LEGACY_THEME = { clean: "sky", glass: "sky", excel: "sky", paper: "coffee", planned: "moss", ink: "sky", "metro-light": "sky",
  night: "sea", "metro-dark": "sea", "glass-dark": "sea", lavender: "coffee", sand: "coffee", chai: "coffee", rose: "retro", mint: "sky" };
const themeKey = (t) => (t === "custom" || THEMES[t] ? t : LEGACY_THEME[t] || "sky");

// ---- Paid features. The server sends what this user has unlocked; "preview" unlocks everything (launch period, demo).
const ENT = (() => { try { return JSON.parse(document.getElementById("po-ent")?.textContent || "{}"); } catch (e) { return {}; } })();
// Paywall switched off: every layout is free and no "Pro" labels show. Set to true to bring back the
// entitlement check, Pro badges and upsell (see documentation/PAID-LAYOUTS-PLAN.md).
const PAYWALL = false;
const entitled = (sku) => !PAYWALL || !!(ENT.preview || (ENT.skus || []).includes(sku));
// Home layouts: [key, name, description, sku (null = free)]
const LAYOUTS = [
  ["classic", "Classic", "Summary on top, transactions below. Works everywhere.", null],
  ["cockpit", "Cockpit", "Accounts in a sidebar, waterfall chart, runway and averages side by side. Desktop only.", "layout_cockpit"],
];
const homeLayout = () => {
  const k = settingsRec().data.home_layout, l = LAYOUTS.find(([x]) => x === k);
  return l && (!l[3] || entitled(l[3])) && !isPhone() ? k : "classic";
};
// Tokens a custom theme can set, with labels for the editor.
const THEME_VARS = [["--bg", "Page background"], ["--surface", "Cards and cells"], ["--surface-2", "Panels"], ["--text", "Text"], ["--muted", "Secondary text"],
  ["--border", "Borders"], ["--accent", "Accent"], ["--good", "Positive numbers"], ["--bad", "Negative numbers"], ["--grid-head", "Sheet headers"],
  ["--grid-line", "Gridlines"], ["--grid-sel", "Selected cells"]];
const FONTS = { system: ["System", 'system-ui, -apple-system, "Segoe UI", sans-serif'], office: ["Office", '"Aptos", "Segoe UI", Calibri, sans-serif'],
  serif: ["Serif", 'Georgia, "Iowan Old Style", serif'], rounded: ["Rounded", 'ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif'] };

function themeStyle(custom) {
  const vars = { ...(custom.vars || {}) };
  if (custom.font && FONTS[custom.font]) vars["--font"] = vars["--grid-font"] = FONTS[custom.font][1];
  if (custom.radius !== undefined) vars["--radius"] = custom.radius + "px";
  if (vars["--accent"]) vars["--grid-active"] = vars["--accent"];
  return vars;
}
function applyTheme(t, custom) {
  if (V2) { document.documentElement.dataset.theme = "calm"; return; } // v2 has one look; the v1 theme choice stays saved for /app
  t = themeKey(t);
  if (custom && custom.base) custom = { ...custom, base: themeKey(custom.base) };
  const de = document.documentElement;
  for (const k of [...THEME_VARS.map(([k]) => k), "--font", "--grid-font", "--radius", "--grid-active", "--cta", "--cta-text"]) de.style.removeProperty(k);
  if (t === "custom" && custom) {
    de.dataset.theme = custom.base || "sky";
    const vars = themeStyle(custom);
    for (const [k, v] of Object.entries(vars)) de.style.setProperty(k, v);
    // A custom accent also drives primary buttons, even when the base theme has its own button colour.
    if (vars["--accent"]) { de.style.setProperty("--cta", vars["--accent"]); de.style.setProperty("--cta-text", vars["--accent-text"] || "#ffffff"); }
    try { localStorage.setItem("theme", "custom"); localStorage.setItem("themeVars", JSON.stringify({ base: custom.base, vars })); } catch (e) { /* ignore */ }
  } else {
    de.dataset.theme = t;
    try { localStorage.setItem("theme", t); localStorage.removeItem("themeVars"); } catch (e) { /* ignore */ }
  }
  syncAllTabs();
}
const themePicker = (current, custom) => `<div class="themes">${Object.entries(THEMES).map(([k, [name, bg, ac]]) =>
  `<button type="button" class="theme-swatch ${k === current ? "on" : ""}" data-theme-pick="${k}">
     <span style="background:${bg};border:1px solid #888"></span><span style="background:${ac}"></span> ${name}</button>`).join("")}
  ${custom ? `<button type="button" class="theme-swatch ${current === "custom" ? "on" : ""}" data-theme-pick="custom">
     <span style="background:${esc((custom.vars || {})["--bg"] || "#fff")};border:1px solid #888"></span><span style="background:${esc((custom.vars || {})["--accent"] || "#888")}"></span> My theme</button>` : ""}</div>`;
function wireThemePicker(onPick, custom) {
  $$("[data-theme-pick]").forEach((b) => b.addEventListener("click", () => {
    $$("[data-theme-pick]").forEach((x) => x.classList.toggle("on", x === b));
    applyTheme(b.dataset.themePick, custom); onPick && onPick(b.dataset.themePick);
  }));
}
/** Demo banner: the full explanation on the first visit, then a single line ("Demo · Reset · Sign up") on phones. */
function compactDemoBar() {
  const bar = document.querySelector(".demo-bar:not(.local-bar)"); if (!bar) return;
  const KEY = "po.demo.seen";
  let seen = false; try { seen = !!localStorage.getItem(KEY); localStorage.setItem(KEY, "1"); } catch (e) { /* ignore */ }
  if (seen) bar.classList.add("compact");
}
function showError(e) { const el = $("#err"); if (el) el.textContent = e.message || String(e); else alert(e.message || e); }

// ================= start =================
async function start() {
  startTracking(() => S.tab);
  track("app:open");
  try {
    await store.load();
    if (store.isDemo) {
      const resetBtn = document.getElementById("demo-reset");
      if (resetBtn) resetBtn.onclick = () => { store.resetDemo(); afterUnlock(); };
      compactDemoBar();
      return afterUnlock();
    }
    if (store.isLocal) {
      if (store.pendingVault) { funnel("signed-in"); funnel("vault-deferred"); track("vault:deferred"); wireProtectBar(); }
      else { track("local:open"); funnel("open-local"); }
      await store.unlock("local");
      return afterUnlock();
    }
    funnel("signed-in");
    if (!store.vault) return setupVault(); // only if the server and the store disagree; store.load() normally defers it
    const remembered = await device.load(store.email);
    if (remembered) {
      try { await store.unlock(remembered); track("unlock:remembered"); return afterUnlock(); } catch { await device.forget(store.email); }
    }
    unlockScreen();
  } catch (e) { html(`<p class="error">${esc(e.message)}</p>`); }
}

// ================= vault setup =================
// Signed-in users start on this device first (store.pendingVault) and set the passphrase when they're ready:
// after a few entries, from the bar, or from Settings. Their entries then move into the account automatically.
const noAccount = () => store.isLocal && !store.pendingVault;
const WORDS = ["mango", "monsoon", "chai", "rickshaw", "lotus", "tiger", "masala", "kite", "river", "temple", "pepper", "cricket",
  "jasmine", "banyan", "peacock", "saffron", "harbour", "lantern", "coconut", "thunder", "parrot", "garden", "bamboo", "marble"];
function suggestPassphrase() {
  const r = crypto.getRandomValues(new Uint32Array(5));
  return [0, 1, 2, 3].map((i) => WORDS[r[i] % WORDS.length]).join("-") + "-" + (10 + (r[4] % 90));
}
function setupVault() {
  funnel("vault-seen");
  const n = store.ofType("transaction").length;
  html(`<div class="narrow card">
    <h1>Protect and back up your entries</h1>
    <p>Choose a passphrase. ${n ? `Your ${n} entr${n === 1 ? "y is" : "ies are"}` : "Everything you enter is"} encrypted with it on this device before it's saved to your account, so it's backed up and opens on your phone too. Nobody else can read it, including us.</p>
    <label for="p1">Passphrase <span class="muted">(at least 10 characters; a short sentence works well)</span></label>
    <div class="row"><input id="p1" type="password" autocomplete="new-password" style="flex:1;min-width:0"><button type="button" id="show" aria-pressed="false">Show</button></div>
    <p class="small" style="margin:6px 0 0"><button type="button" class="link-btn" id="suggest">Suggest one for me</button></p>
    <p class="row"><button class="primary" id="go">Continue</button>${store.pendingVault ? '<button type="button" class="link-btn" id="later">Not now</button>' : ""}</p>
    <p class="error" id="err" role="alert"></p></div>`);
  const p1 = $("#p1");
  p1.focus();
  const reveal = (on) => { p1.type = on ? "text" : "password"; $("#show").textContent = on ? "Hide" : "Show"; $("#show").setAttribute("aria-pressed", String(on)); };
  $("#show").onclick = () => reveal(p1.type === "password");
  $("#suggest").onclick = () => { p1.value = suggestPassphrase(); reveal(true); track("vault:suggested"); };
  const later = $("#later"); if (later) later.onclick = () => { track("vault:later"); afterUnlock(); };
  const go = async () => {
    if (p1.value.length < 10) return showError(new Error("Use at least 10 characters."));
    $("#go").disabled = true; $("#go").textContent = "Creating…";
    try { showRecoveryKeys(await C.createVault(p1.value, 1)); }
    catch (e) { showError(e); $("#go").disabled = false; $("#go").textContent = "Continue"; }
  };
  $("#go").onclick = go;
  p1.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
}

function showRecoveryKeys(created) {
  const key = created.recoveryKeys[0];
  html(`<div class="narrow card">
    <h1>Save your recovery key</h1>
    <p>If you ever forget your passphrase, this key gets you back in. Keep it somewhere safe: a password manager, or printed at home.</p>
    <div class="keys"><div>${key}</div></div>
    <p class="muted small">We never see your data, so we can't reset your passphrase. Without the passphrase or this key, your entries can't be opened. You can add more recovery keys in Settings.</p>
    <p class="row"><button class="primary" id="done">Download key and finish</button><button type="button" id="pr">Print</button><button type="button" class="link-btn" id="saved">I've saved it, finish</button></p>
    <p class="error" id="err" role="alert"></p></div>`);
  const text = `PlannedOut recovery key for ${store.email}\nCreated ${today()}\n\n${key}\n\n` +
    "This key unlocks your data if you forget your passphrase. If you lose both, your data cannot be recovered.\n";
  const download = () => {
    track("vault:keys-downloaded");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "plannedout-recovery-key.txt"; a.click();
  };
  $("#pr").onclick = () => { track("vault:keys-printed"); window.print(); };
  const finish = async (btn) => {
    const label = btn.textContent;
    try {
      btn.disabled = true; btn.textContent = "Saving…";
      const r = await api("/api/vault", { method: "POST", body: created.payload });
      store.vault = r.vault;
      const wasPending = store.pendingVault;
      if (wasPending) { store.pendingVault = false; store.isLocal = false; S.autoMoveLocal = true; document.querySelector(".local-bar")?.remove(); }
      await device.save(store.email, created.dataKey);
      await store.unlock(created.dataKey);
      funnel("vault-created");
      afterUnlock();
    } catch (e) { showError(e); btn.disabled = false; btn.textContent = label; }
  };
  $("#done").onclick = () => { download(); finish($("#done")); };
  $("#saved").onclick = () => finish($("#saved"));
}

/** The bar's button for signed-in users who haven't set a passphrase yet. */
function wireProtectBar() {
  const btn = document.getElementById("protect-now");
  if (btn) btn.onclick = () => { track("vault:protect-click", 1, true); funnel("protect-click"); setupVault(); };
}

// ================= unlock =================
function unlockScreen(mode = "pass") {
  const recovery = mode === "recovery";
  html(`<div class="narrow card">
    <h1>Unlock your data</h1>
    ${store.isDemo ? '<p class="notice"><strong>Demo mode:</strong> Click Unlock (with any passphrase) to return to the sample data.</p>' : ""}
    <label for="secret">${recovery ? "Recovery key" : "Vault passphrase"}</label>
    <input id="secret" type="${recovery ? "text" : "password"}" autocomplete="${recovery ? "off" : "current-password"}" spellcheck="false">
    ${recovery ? `<label for="np">New passphrase (at least 10 characters)</label><input id="np" type="password" autocomplete="new-password">` : ""}
    <label><input type="checkbox" id="remember" style="width:auto" checked> Keep unlocked on this device</label>
    <p class="row"><button class="primary" id="go">Unlock</button>
      <button class="link" id="switch">${recovery ? "Use passphrase instead" : "Forgot passphrase? Use a recovery key"}</button></p>
    <p class="error" id="err" role="alert"></p></div>`);
  $("#switch").onclick = () => unlockScreen(recovery ? "pass" : "recovery");
  $("#secret").focus();
  const go = async () => {
    $("#go").disabled = true; $("#go").textContent = "Unlocking…";
    try {
      if (store.isDemo) {
        await store.unlock("demo-key");
        return afterUnlock();
      }
      let key;
      if (recovery) {
        const np = $("#np").value;
        if (np.length < 10) throw new Error("Choose a new passphrase of at least 10 characters.");
        const r = await C.unlockWithRecoveryKey(store.vault, $("#secret").value);
        const v = await api("/api/vault", { method: "PUT", body: await C.rewrapPassphrase(store.vault, r.raw, np) });
        store.vault = v.vault; key = r.dataKey;
      } else {
        try { key = await C.unlockWithPassphrase(store.vault, $("#secret").value); }
        catch { throw new Error("That passphrase isn't right."); }
      }
      if ($("#remember").checked) await device.save(store.email, key);
      await store.unlock(key);
      track(recovery ? "unlock:recovery" : "unlock:passphrase");
      afterUnlock();
    } catch (e) { showError(e); $("#go").disabled = false; $("#go").textContent = "Unlock"; }
  };
  $("#go").onclick = go;
  $("#secret").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
}

// ================= after unlock =================
const isMonthTab = () => S.tab === "month" || S.tab === "ledger";
const S = { tab: "month", period: E.periodOf(today()) };
const db = () => E.index(store.records());
const settingsRec = () => store.ofType("settings")[0];

window.addEventListener("popstate", (e) => {
  const t = e.state && e.state.tab;
  if (t && settingsRec() && t !== S.tab) goTab(t, true, true);
});
// Each tab has its own address (/app#ledger) so it can be bookmarked, shared and survives a refresh.
// Only canonical tab keys go in the hash — never periods, amounts or names.
// A hand-edited hash or an in-page #link: go there if it's a tab this person can open.
window.addEventListener("hashchange", () => {
  const t = hashTab();
  if (t && settingsRec() && t !== S.tab) goTab(t, true, true);
});
async function afterUnlock() {
  // Signed in with data still sitting in this browser from before sign-up: offer to move it into the account.
  if (!store.isDemo && !store.isLocal && !S.localChecked) {
    S.localChecked = true;
    if (await hasLocal()) return importLocalScreen();
  }
  const s = settingsRec();
  if (!s) return onboarding();
  if (s.data.theme) applyTheme(s.data.theme, s.data.custom_theme);
  if (s.data.motion) applyMotion(s.data.motion);
  setCurrency(s.data.currency);
  const linked = hashTab(); // read before the first renderTabs rewrites the hash
  S.tab = "month";
  S.period = E.periodOf(today(), s.data);
  try { history.replaceState({ tab: S.tab }, "", tabUrl(S.tab)); } catch (e) { /* ignore */ }
  renderTabs(); render();
  if (linked && linked !== "month") goTab(linked, true, true);
  updateLocalBar();
  // From the template page's "Import my sheet" button.
  if (!S.startDone && new URLSearchParams(location.search).get("start") === "import") { S.startDone = true; goTab("import"); }
  migrateCloses().catch(() => {});
}

// ---- Funnel + the "save to an account" nudge for visitors using the app without one.
// The top bar starts generic; once someone has real entries it names how many are at risk in this browser.
function updateLocalBar() {
  if (!store.isLocal) return;
  const el = document.getElementById("local-bar-text"), btn = document.getElementById("local-save");
  const n = store.ofType("transaction").length;
  if (store.pendingVault) {
    if (!el) return;
    el.innerHTML = n
      ? `<strong>${n} entr${n === 1 ? "y is" : "ies are"} only on this device.</strong> Set a passphrase to back ${n === 1 ? "it" : "them"} up to your account, still encrypted with a key only you hold. It takes a minute.`
      : `<strong>You're signed in.</strong> Entries stay on this device until you set a passphrase, which backs them up encrypted. Started on another device? Set the passphrase there to sync.`;
    if (n >= 5 && !S.protectPrompted) { S.protectPrompted = true; funnel("protect-prompt"); document.querySelector(".local-bar")?.classList.add("attn"); }
    return;
  }
  if (!el || n < 3) return;
  el.innerHTML = `<strong>You've added ${n} entries.</strong> They're only in this browser: clearing site data or switching phones loses them. Saving them to a free account takes about a minute, and they stay encrypted with a key only you hold.`;
  if (btn) btn.textContent = `Save my ${n} entries →`;
  if (!S.nudged) { S.nudged = true; track("local:nudge-shown"); funnel("nudge-shown"); }
}
window.addEventListener("po:saved", (e) => {
  if (!(e.detail?.types || []).includes("transaction")) return;
  const n = store.ofType("transaction").length;
  if (n >= 1) { funnel("first-entry"); S.importAbandoned = false; }
  if (n >= 5) funnel("five-entries");
  updateLocalBar();
  // Keep the setup checklist and the first-entry card in step with entries made from chat or the sheet.
  if (S.tab === "month" && setupInfo() && setupInfo().su.state !== "done") {
    if (n === 1 || document.querySelector(".first-entry")) setTimeout(() => { if (S.tab === "month") render(); }, 0);
    else { document.getElementById("setup")?.remove(); mountSetup(); }
  }
});
// Where people leave before their first entry (setup card, import, ledger…), once per browser. Registered before
// startTracking's own visibilitychange handler, which then sends it with keepalive.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden" || S.leftSent || store.isDemo || !store.isLocal || !settingsRec()) return;
  if (store.ofType("transaction").length) return;
  S.leftSent = true;
  const where = document.querySelector("#setup.setup-card") && S.tab === "month" ? "setup-card" : S.tab;
  funnel("left-before-entry:" + where);
});
document.addEventListener("click", (e) => {
  const a = e.target.closest(".local-bar a, .demo-head-cta a[href='/login/']");
  if (a && store.isLocal) { track("local:save-click", 1, true); funnel("save-click"); }
}, true);

// Records made before sign-up (/app?local=1) are re-encrypted with the account key and saved to the account.
async function importLocalScreen() {
  const rows = (await loadLocal()).filter((r) => !r.deleted);
  if (!rows.length) { await clearLocal(); return afterUnlock(); }
  const hasSetup = !!settingsRec();
  const tx = rows.filter((r) => r.type === "transaction").length;
  const move = async () => {
    const items = rows.filter((r) => !(hasSetup && r.type === "settings")).map(({ id, type, period, data }) => {
      if (hasSetup && type === "account" && data.is_default_spending) data = { ...data, is_default_spending: false, name: `${data.name || "Account"} (from browser)` };
      return { id, type, period, data };
    });
    await store.save(items);
    await clearLocal();
    track("local:imported"); funnel("local-imported");
  };
  if (S.autoMoveLocal) { // they just set a passphrase for the entries they were already using
    S.autoMoveLocal = false;
    html(`<div class="narrow card"><h1>Backing up your entries…</h1><p class="muted">Encrypting ${rows.length} record${rows.length === 1 ? "" : "s"} with your new key.</p></div>`);
    try { await move(); } catch (e) { html(`<div class="narrow card"><p class="error">${esc(e.message)}</p><p><button id="retry" class="primary">Try again</button></p></div>`); $("#retry").onclick = () => { S.autoMoveLocal = true; importLocalScreen(); }; return; }
    return afterUnlock();
  }
  html(`<div class="narrow card">
    <h1>Bring in what you entered before signing up?</h1>
    <p>This browser has <strong>${rows.length}</strong> record${rows.length === 1 ? "" : "s"} you added without an account${tx ? `, including ${tx} transaction${tx === 1 ? "" : "s"}` : ""}.
      Moving them encrypts them with your account's key, so they're backed up and show on your other devices.</p>
    ${hasSetup ? '<p class="muted">Your account is already set up, so its settings are kept and the browser copy\'s settings are skipped. Accounts from the browser are added as extra accounts.</p>' : ""}
    <p class="row"><button class="primary" id="imp">Move them into my account</button><button type="button" id="later">Not now</button><button type="button" class="link" id="drop">Discard them</button></p>
    <p class="error" id="err" role="alert"></p></div>`);
  $("#imp").onclick = async () => {
    $("#imp").disabled = true; $("#imp").textContent = "Moving…";
    try {
      await move();
      afterUnlock();
    } catch (e) { showError(e); $("#imp").disabled = false; $("#imp").textContent = "Move them into my account"; }
  };
  $("#later").onclick = () => afterUnlock();
  $("#drop").onclick = async () => {
    if (!confirm("Erase the records saved in this browser? This can't be undone.")) return;
    await clearLocal(); track("local:discarded"); afterUnlock();
  };
}

// Existing users: months before this one count as closed with their cards billed as entered. Runs once.
async function migrateCloses() {
  const s = settingsRec();
  if (!s.data.closing_migrated) {
    const at = new Date().toISOString();
    const items = E.legacyCloses(db(), today(), at).map((data) => ({ type: "month_close", period: data.period, data }));
    await store.save([...items, { id: s.id, type: "settings", data: { ...s.data, closing_migrated: true } }]);
  }
  const cur = E.currentPeriod(db(), today());
  if (cur !== S.period) { S.period = cur; if (isMonthTab()) render(); }
}

// ================= first-run setup (lives on Home) =================
// Research on popular finance apps (see the project doc "cashflow-onboarding-redesign"): manual-entry apps ask for one or
// two numbers and go straight to the main screen; Monarch/YNAB keep unfinished setup as a checklist on the dashboard.
// So there is no separate setup screen any more: first run saves defaults silently and opens Home, where a small setup
// card (and later a checklist) sits on top until it's done. Whatever route someone takes (Back, reload, a cancelled
// import), Home tells them what to do next, and nothing they didn't enter is shown as ₹0.
function onboarding() {
  const startImport = new URLSearchParams(location.search).get("start") === "import";
  const pre = {};
  // Came from a free calculator's "Track this with your real numbers": the setup card starts with what they typed there.
  try {
    const p = JSON.parse(localStorage.getItem("po-prefill") || "null");
    localStorage.removeItem("po-prefill");
    if (p && Date.now() - p.at < 24 * 3600e3 && p.v) {
      for (const k of ["fm", "samt", "other", "sv"]) if (p.v[k] !== undefined) pre[k] = String(p.v[k]);
      if (p.currency && /^[A-Z]{3}$/.test(p.currency)) pre.currency = p.currency;
      if (Object.keys(p.v).length) { pre.from = p.calc; track("onboard:from-calc"); }
    }
  } catch (e) { /* ignore */ }
  S.setupPrefill = pre;
  const from = new URLSearchParams(location.search).get("from");
  if (from && /^[a-z0-9-]{1,40}$/.test(from)) { S.from = from; track("onboard:from:" + from); funnel("from:" + from); }
  const nowIso = new Date().toISOString();
  const pins = [["Free to spend", "what's left to pay"], ["Did I save", "savings rate"], ["Where money goes", "totals by category"]]
    .map(([title, cmd]) => ({ id: Math.random().toString(36).slice(2, 9), cmd, title, last_viewed_at: nowIso }));
  const type = pre.fm === "savings" ? "savings" : "salary";
  const settings = { funding_mode: type, theme: document.documentElement.dataset.theme || "excel", closing_migrated: true,
    currency: pre.currency || guessCurrency(), period_mode: "calendar", cycle_day: null, pins, pins_intro_done: true,
    setup: { state: "new", income_type: type, balance_known: false, savings_known: false, notfor: [] } };
  const period = E.periodOf(today(), settings);
  store.save([{ type: "settings", data: settings },
    { type: "account", data: { name: "Main account", kind: "bank", role: "spending", is_default_spending: true, opening_balance: 0, opening_period: period } }])
    .then(async () => {
      track("onboard:defaults"); funnel("setup-defaults");
      if (startImport) track("onboard:from-template");
      await afterUnlock();
    }).catch((e) => html(`<p class="error">${esc(e.message)}</p>`));
}

/** Where setup stands. null for accounts set up before this existed (treated as done). */
function setupInfo() {
  const s = settingsRec();
  if (!s) return null;
  let su = s.data.setup;
  if (!su && s.data.quick_start) su = { state: "partial", income_type: s.data.funding_mode === "savings" ? "savings" : "salary", notfor: [] }; // the short-lived one-question version
  if (!su) return null;
  const accts = store.ofType("account");
  const type = su.income_type || "salary", notfor = su.notfor || [];
  const items = [
    ["income", type === "other" ? "Regular monthly income" : "Monthly take-home pay", "to see what's free to spend", store.ofType("income").length > 0, type !== "savings"],
    ["balance", "Main account balance today", "so the month starts from the right number", !!su.balance_known, true],
    ["savings", "Savings you can dip into", type === "savings" ? "to see how long they last" : "for your safety net and runway", !!su.savings_known || accts.some((a) => a.data.role === "savings"), true],
    ["cards", "Credit cards", "to see card bills before they're due", accts.some((a) => a.data.role === "card"), true],
    ["commitments", "Rent, EMIs and SIPs", "so fixed bills come off free-to-spend", store.ofType("commitment").length > 0, true],
    ["annual", "Yearly bills", "insurance, school fees, so they don't surprise you", store.ofType("annual").length > 0, true],
    ["entry", "Your first expense", "type it in plain words, e.g. groceries 1240", store.ofType("transaction").length > 0, true],
  ].filter((x) => x[4]).map(([k, label, why, has]) => ({ k, label, why, has, done: has || notfor.includes(k) }));
  const doneCount = items.filter((i) => i.done).length;
  return { s, su, type, items, doneCount, total: items.length, missing: (k) => { const i = items.find((x) => x.k === k); return !!i && !i.done; } };
}
async function saveSetup(patch, extra = []) {
  const s = settingsRec();
  const su = { ...(s.data.setup || { state: "partial", income_type: s.data.funding_mode === "savings" ? "savings" : "salary", notfor: [] }), ...patch };
  const funding_mode = su.income_type === "savings" ? (store.ofType("income").length ? "both" : "savings") : "salary";
  await store.save([...extra, { id: s.id, type: "settings", data: { ...s.data, funding_mode, setup: su } }]);
}
const numOrNull = (v) => { const t = String(v ?? "").replace(/[,\s₹]/g, ""); return t === "" || isNaN(+t) ? null : +t; };
// The three numbers the setup card and checklist ask for. Each returns records to save (or none).
function incomeItems(amount, day, type) {
  if (amount == null) return [];
  const prev = store.ofType("income")[0];
  const kind = type === "other" ? "other" : "salary";
  return [{ id: prev ? prev.id : undefined, type: "income", data: { ...(prev ? prev.data : {}), label: kind === "salary" ? "Salary" : "Regular income", kind, amount, day: day || null } }];
}
function balanceItems(amount) {
  if (amount == null) return [];
  const main = store.ofType("account").find((a) => a.data.is_default_spending) || store.ofType("account")[0];
  if (!main) return [];
  return [{ id: main.id, type: "account", data: { ...main.data, opening_balance: amount, opening_period: S.period } }];
}
function savingsItems(amount) {
  if (amount == null) return [];
  const sv = store.ofType("account").find((a) => a.data.role === "savings");
  return [{ id: sv ? sv.id : undefined, type: "account", data: { ...(sv ? sv.data : { name: "Savings", kind: "bank", role: "savings", liquid: true }), balance: amount } }];
}

/** The setup card, checklist or pill at the top of Home. */
function mountSetup() {
  const info = setupInfo();
  if (!info) return;
  const { su } = info;
  if (su.state === "done") return;
  const box = document.createElement("div");
  box.id = "setup";
  root.prepend(box);
  if (su.state === "new") return setupForm(box, info);
  if (info.doneCount >= info.total) {
    saveSetup({ state: "done" }).catch(() => {});
    funnel("setup-complete");
    box.className = "card setup-done";
    box.innerHTML = `<strong>You're all set.</strong> <span class="muted">Everything Home needs is in. Change any of it from Accounts, Plan or Settings.</span>`;
    return;
  }
  if (su.hidden && !S.setupOpen) {
    box.className = "setup-pill-row";
    box.innerHTML = `<button type="button" class="setup-pill" id="setup-show">Finish setup · ${info.doneCount}/${info.total} ›</button>`;
    box.querySelector("#setup-show").onclick = async () => { await saveSetup({ hidden: false }); render(); };
    return;
  }
  setupChecklist(box, info);
}

// One number, not four: take-home pay (or savings for people living on savings) is all Home needs to show something
// useful. Balance, savings, cards and bills wait in the checklist. Typing a first entry is offered right here too.
function setupForm(box, info) {
  const p = S.setupPrefill || {};
  const w = S.setupDraft || (S.setupDraft = { type: info.type === "savings" ? "savings" : p.fm === "savings" ? "savings" : "salary", amt: p.samt || p.other || "", sv: p.sv || "" });
  const fromSheet = S.from === "indian-household-budget-template" || S.from === "excel-budget-alternative" || S.from === "xlsx";
  funnel("setup-card-shown");
  const draw = () => {
    const sav = w.type === "savings";
    box.className = "card setup-card";
    box.innerHTML = `
      <h2 style="margin:0">${sav ? "How long will your savings last?" : "See what's free to spend this month"}</h2>
      ${S.importAbandoned ? `<p class="notice small" style="margin:8px 0">Import not finished. <button type="button" class="link-btn" id="su-reimp">Try the import again</button> or start below.</p>` : ""}
      ${p.from ? `<p class="muted small" style="margin:6px 0 0">We've brought over your numbers from the calculator.</p>` : ""}
      ${fromSheet ? `<p class="su-sheet"><button type="button" class="primary" id="su-imp2">Import my filled Excel sheet</button> <span class="muted small">Read in your browser; the file is never uploaded.</span></p><p class="muted small" style="margin:4px 0 0">No sheet yet? Start with one number:</p>` : ""}
      <div class="su-one">
        <div><label for="su-amt">${sav ? "Savings you can dip into" : "Monthly take-home pay"}</label>
          <input id="su-amt" inputmode="decimal" placeholder="${sav ? "e.g. 6,00,000" : "e.g. 85,000"}" value="${esc(sav ? w.sv : w.amt)}"></div>
        <button class="${fromSheet ? "" : "primary"}" id="su-go">Show my month →</button>
      </div>
      <p class="small" style="margin:4px 0 0"><button type="button" class="link-btn" id="su-type">${sav ? "I have a salary or regular income" : "No regular income, I live on savings"}</button></p>
      <form class="su-entry" id="su-entry-form" autocomplete="off">
        <label for="su-entry">Or just type what you spent</label>
        <div class="su-one"><input id="su-entry" enterkeyhint="send" placeholder="450 swiggy, 1200 groceries"><button type="submit">Add</button></div>
      </form>
      <p class="muted small" style="margin:8px 0 0">Encrypted on this device before it's saved. Everything else (balance, cards, rent, yearly bills) can wait.</p>
      <p class="row su-actions"><button type="button" class="link-btn" id="su-skip">Skip for now</button>
        <span class="spacer"></span>${fromSheet ? "" : `<button type="button" class="link-btn" id="su-imp">Import from Excel / CSV</button>`}<a class="link-btn" href="/app?demo=1" id="su-demo">Preview with a sample household</a></p>
      <p class="error" id="err" role="alert"></p>`;
    const grab = () => { const el = box.querySelector("#su-amt"); if (el) w[sav ? "sv" : "amt"] = el.value; };
    box.querySelector("#su-type").onclick = () => { grab(); w.type = sav ? "salary" : "savings"; draw(); };
    const amtEl = box.querySelector("#su-amt");
    amtEl.addEventListener("input", () => funnel("setup-field-filled"), { once: true });
    amtEl.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    const go = async () => {
      grab();
      const amt = sav ? null : numOrNull(w.amt), sv = numOrNull(w.sv);
      const btn = box.querySelector("#su-go"); btn.disabled = true;
      try {
        await saveSetup({ state: "partial", income_type: w.type, savings_known: sv != null }, [...incomeItems(amt, null, w.type), ...savingsItems(sv)]);
        track("onboard:" + w.type); funnel("setup-submitted");
        if (amt != null) track("onboard:gave-income");
        if (sv != null) track("onboard:gave-savings");
        S.setupDraft = null; S.importAbandoned = false;
        render(); window.scrollTo({ top: 0 });
        if (!isPhone() && !store.ofType("transaction").length) { try { openChat({ accountId: viewAccount(), mode: "type", focus: true }); } catch (e) { /* ignore */ } }
      } catch (e) { btn.disabled = false; showError(e); }
    };
    box.querySelector("#su-go").onclick = go;
    box.querySelector("#su-entry-form").onsubmit = (e) => {
      e.preventDefault();
      const text = box.querySelector("#su-entry").value.trim();
      funnel("setup-entry-typed"); track("onboard:entry-from-card");
      focusFirstEntry();
      if (!text) return;
      setTimeout(() => { prefillChat(text); document.querySelector(".chat-bar")?.requestSubmit(); }, 0);
    };
    box.querySelector("#su-skip").onclick = async () => { grab(); await saveSetup({ state: "partial", income_type: w.type }); track("onboard:skip"); funnel("setup-skipped"); render(); };
    for (const id of ["#su-imp", "#su-imp2"]) { const b = box.querySelector(id); if (b) b.onclick = () => { grab(); funnel("start-import"); goTab("import"); }; }
    const reimp = box.querySelector("#su-reimp"); if (reimp) reimp.onclick = () => goTab("import");
    box.querySelector("#su-demo").addEventListener("click", () => track("onboard:demo", 1, true));
  };
  draw();
}

function setupChecklist(box, info) {
  const open = S.setupOpen;
  const pct = Math.round((info.doneCount / info.total) * 100);
  funnel("checklist-shown");
  box.className = "card setup-list";
  const row = (i) => {
    if (i.done) return `<li class="su-item done"><span class="su-tick" aria-hidden="true">✓</span><span>${esc(i.label)}${!i.has ? ' <span class="muted small">· not for me</span>' : ""}</span></li>`;
    const form = open === i.k ? miniForm(i.k, info) : "";
    const notFor = i.k === "income" ? `<button type="button" class="link-btn" data-sunot="income">No regular income</button>` : i.k === "entry" ? "" : `<button type="button" class="link-btn" data-sunot="${i.k}">Not for me</button>`;
    return `<li class="su-item${open === i.k ? " open" : ""}"><span class="su-tick" aria-hidden="true"></span>
      <span class="su-txt"><strong>${esc(i.label)}</strong> <span class="muted small">${esc(i.why)}</span></span>
      <span class="su-acts"><button type="button" data-sugo="${i.k}">${open === i.k ? "Close" : "Add"}</button>${notFor}</span>${form}</li>`;
  };
  box.innerHTML = `
    <div class="row"><h2 style="margin:0">Finish setting up <small class="muted">${info.doneCount} of ${info.total}</small></h2><span class="spacer"></span>
      <button type="button" class="link-btn" id="su-hide" title="Shrink to a small button; it stays until setup is done">Hide</button></div>
    <div class="su-prog" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>
    ${S.importAbandoned ? `<p class="notice small" style="margin:8px 0">Import not finished. <button type="button" class="link-btn" id="su-reimp">Try again</button> or add things by hand below.</p>` : ""}
    <ul class="su-items">${(() => {
      const openI = info.items.filter((i) => !i.done), doneI = info.items.filter((i) => i.done);
      const all = S.setupAll || openI.length <= 4;
      const shown = all ? [...openI, ...doneI] : openI.slice(0, 3);
      return shown.map(row).join("") + (all ? "" : `<li class="su-more"><button type="button" class="link-btn" id="su-all">Show ${openI.length - 3 + doneI.length} more</button></li>`);
    })()}</ul>`;
  const allBtn = box.querySelector("#su-all"); if (allBtn) allBtn.onclick = () => { S.setupAll = true; render(); };
  box.querySelector("#su-hide").onclick = async () => { track("setup:hide"); funnel("checklist-hidden"); S.setupOpen = null; await saveSetup({ hidden: true }); render(); };
  const reimp = box.querySelector("#su-reimp"); if (reimp) reimp.onclick = () => goTab("import");
  box.querySelectorAll("[data-sunot]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.sunot; track("setup:notfor:" + k);
    if (k === "income") await saveSetup({ income_type: "savings" });
    else await saveSetup({ notfor: [...new Set([...(info.su.notfor || []), k])] });
    funnel("checklist-" + k); S.setupOpen = null; render();
  }));
  box.querySelectorAll("[data-sugo]").forEach((b) => (b.onclick = () => {
    const k = b.dataset.sugo; track("setup:open:" + k);
    if (k === "cards") return goTab("accounts");
    if (k === "commitments") { S.sub = { ...S.sub, plan: "plan" }; return goTab("plan"); }
    if (k === "annual") { S.sub = { ...S.sub, plan: "annual" }; return goTab("plan"); }
    if (k === "entry") return focusFirstEntry();
    S.setupOpen = S.setupOpen === k ? null : k; render();
    const f = document.querySelector("#setup .su-mini input"); if (f) f.focus();
  }));
  wireMiniForm(box, info);
}
function miniForm(k, info) {
  const field = (id, label, ph, extra = "") => `<div><label for="${id}">${label}</label><input id="${id}" inputmode="decimal" placeholder="${ph}">${extra}</div>`;
  const body = k === "income" ? field("sm-amt", info.type === "other" ? "Regular income each month" : "Monthly take-home pay", "e.g. 85,000") +
      (info.type !== "other" ? `<div class="su-day"><label for="sm-day">Arrives on day</label><input id="sm-day" type="number" min="1" max="31" placeholder="1"></div>` : "")
    : k === "balance" ? field("sm-amt", "Main account balance today", "e.g. 1,50,000")
    : field("sm-amt", "Savings you can dip into (rough is fine)", "e.g. 3,00,000");
  return `<form class="su-mini" data-sumini="${k}">${body}<div class="su-mini-go"><button class="primary" type="submit">Save</button></div><p class="error small" role="alert"></p></form>`;
}
function wireMiniForm(host, info) {
  host.querySelectorAll("[data-sumini]").forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const k = f.dataset.sumini, amt = numOrNull(f.querySelector("#sm-amt").value);
    const err = f.querySelector(".error");
    if (amt == null) { err.textContent = "Enter an amount (0 is fine)."; return; }
    const day = f.querySelector("#sm-day") ? Math.round(+f.querySelector("#sm-day").value) || null : null;
    if (day && (day < 1 || day > 31)) { err.textContent = "Day should be between 1 and 31."; return; }
    try {
      if (k === "income") await saveSetup({}, incomeItems(amt, day, info.type));
      if (k === "balance") await saveSetup({ balance_known: true }, balanceItems(amt));
      if (k === "savings") await saveSetup({ savings_known: true }, savingsItems(amt));
      track("setup:gave-" + k); funnel("checklist-" + k);
      S.setupOpen = null; render();
    } catch (x) { err.textContent = x.message || String(x); }
  }));
}
function focusFirstEntry() {
  funnel("first-entry-prompt");
  try { openChat({ accountId: viewAccount(), mode: "type", focus: true }); } catch (e) { /* ignore */ }
}
/** Hero replacement when the number it would show depends on something nobody entered yet. */
function missingHero(info) {
  if (!info || info.su.state === "done") return null;
  const isSav = info.type === "savings";
  // Everything needed is in, but nothing has been entered this month yet: say what's coming instead of "₹0 free to spend".
  if ((!isSav && !info.missing("income")) || (isSav && !info.missing("savings"))) {
    const inc = store.ofType("income").reduce((x, r) => x + (+r.data.amount || 0), 0);
    const sv = store.ofType("account").filter((a) => a.data.role === "savings").reduce((x, a) => x + (+a.data.balance || 0), 0);
    return `<div class="card verdict hero-l hero-missing hero-waiting">
      <span class="hero-badge neutral">Waiting for this month's entries</span>
      <span class="big">${inr(isSav ? sv : inc)}</span>
      <div class="muted">${isSav ? "in savings you can dip into" : "expected in this month"}</div>
      <p class="hm-t" style="margin-top:8px">${isSav ? "Add what you spend and this shows how many months your savings last." : "Add what you've spent so far and this becomes what's free to spend."}</p>
      <p style="margin:6px 0 0"><button type="button" class="primary" id="hw-add">Add an entry</button></p>
    </div>`;
  }
  const k = isSav ? "savings" : "income";
  if (info.su.state === "new") return `<div class="card verdict hero-l hero-missing">
      <span class="hero-badge neutral">Needs one number</span><div class="hm-q">?</div>
      <p class="hm-t">${isSav ? "Add your savings in the setup card above to see how many months they last." : "Add your take-home pay in the setup card above to see what's free to spend this month."}</p></div>`;
  return `<div class="card verdict hero-l hero-missing">
      <span class="hero-badge neutral">Needs one number</span>
      <div class="hm-q">?</div>
      <p class="hm-t">${isSav ? "Add your savings to see how many months they last." : `Add your ${info.type === "other" ? "monthly income" : "take-home pay"} to see what's free to spend this month.`}</p>
      ${miniForm(k, info)}
      <p class="muted small" style="margin:6px 0 0">${isSav ? "" : `<button type="button" class="link-btn" id="hm-nosal">I don't have a regular income</button>`}</p>
    </div>`;
}
function wireMissingHero(info) {
  const host = $("#summary .hero-missing");
  if (!host) return;
  const add = host.querySelector("#hw-add");
  if (add) { add.onclick = () => focusFirstEntry(); return; }
  funnel("hero-prompt-shown");
  wireMiniForm(host, info);
  const ns = host.querySelector("#hm-nosal");
  if (ns) ns.onclick = async () => { track("setup:notfor:income"); await saveSetup({ income_type: "savings" }); render(); };
}

// ================= tabs =================
// Four job-based destinations. Everything else lives in the menu or inside a destination.
const BASE_TABS = [["month", "Home"], ["ledger", V2 ? "Notebook" : "Ledger"], ["review", "Review"], ["plan", "Plan"], ["sheets", "Sheets"]];
const MENU_TABS = [["accounts", "Accounts & cards"], ["import", "Import a file"], ["settings", "Settings"]];
// Phones: the bottom bar has no room for Sheets, so it sits first in the ☰ / More menu there.
const phoneMenuTabs = () => (isPhone() ? [["sheets", "Sheets"], ...MENU_TABS] : MENU_TABS);
// Old screens that now live inside a destination: [destination, sub-view].
const TAB_HOME = { year: ["review", "year"], insights: ["review", "insights"], savings: ["plan", "savings"] };
const navTab = (k) => (TAB_HOME[k] ? TAB_HOME[k][0] : k);
const ADMIN_TABS = ADMIN_VIEWS.map(([k, l]) => ["admin-" + k, l]);
const isAdminTab = (k) => k.startsWith("admin-");
const tabList = () => [...BASE_TABS, ...MENU_TABS, ...(store.isAdmin ? ADMIN_TABS : [])];
// The tab named in the URL hash, if it's one this person can open (admin tabs only for admins); aliases map to their tab.
const hashTab = () => {
  let k = "";
  try { k = decodeURIComponent(location.hash.slice(1)); } catch (e) { return null; }
  if (k === "admin-tech") k = "admin-traffic";
  k = navTab(k);
  return tabList().some(([t]) => t === k) ? k : null;
};
// This page's address for tab k: drops the one-shot ?start=, keeps other params.
const tabUrl = (k) => {
  const u = new URL(location.href); u.searchParams.delete("start"); u.hash = k;
  return u.pathname + u.search + u.hash;
};
const inMenu = (k) => isAdminTab(k) || MENU_TABS.some(([t]) => t === k);
// Phones: a bottom tab bar with the four main screens and "More" for the rest.
const PHONE_TABS = [["month", "Home", '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>'], ["ledger", V2 ? "Notebook" : "Ledger", '<path d="M4 6h16M4 12h16M4 18h16"/>'],
  ["add", "Add", '<path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9.5h8M8 12.5h5"/>'],
  ["review", "Review", '<path d="M5 20V10m5 10V4m5 16v-7m5 7V8"/>'],
  ["plan", "Plan", '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>']];
function syncTabIndicator(nav) {
  if (!nav || nav.hidden) return;
  const b = nav.querySelector(":scope > button.on, :scope > .tab-dd > .dd-btn.on");
  // No tab of this bar is current (e.g. Sheets on phones, which isn't in the bottom bar): hide the pill
  // instead of leaving it on the last tab it was under.
  nav.classList.toggle("no-current", !b);
  if (!b || !b.offsetWidth) return;
  // Measure against the nav itself: the Admin summary sits inside a positioned <details>, so its offsetLeft would be ~0.
  const nr = nav.getBoundingClientRect(), br = b.getBoundingClientRect();
  nav.style.setProperty("--tab-x", br.left - nr.left - nav.clientLeft + nav.scrollLeft + "px");
  nav.style.setProperty("--tab-y", br.top - nr.top - nav.clientTop + nav.scrollTop + "px");
  nav.style.setProperty("--tab-w", b.offsetWidth + "px");
  nav.style.setProperty("--tab-h", b.offsetHeight + "px");
  if (!nav.classList.contains("ready")) { void nav.offsetWidth; nav.classList.add("ready"); }
}
function syncAllTabs() {
  syncTabIndicator(tabsEl);
  syncTabIndicator(document.getElementById("bottomnav"));
}
window.addEventListener("resize", syncAllTabs);
function renderBottomNav() {
  let nav = document.getElementById("bottomnav");
  if (!isPhone()) { if (nav) nav.remove(); return; }
  if (!nav) {
    nav = document.createElement("nav"); nav.id = "bottomnav"; nav.setAttribute("aria-label", "Main");
    nav.innerHTML = PHONE_TABS.map(([k, l, d]) => `<button type="button" data-ptab="${k}"${k === "add" ? ' class="ptab-add" aria-label="Add entries (hold to type)"' : ""}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg><span>${l}</span></button>`).join("");
    let lpTimer = 0, lpFired = false;
    const addBtn = nav.querySelector('[data-ptab="add"]');
    if (addBtn) {
      addBtn.addEventListener("pointerdown", () => {
        lpFired = false;
        clearTimeout(lpTimer);
        lpTimer = setTimeout(() => { lpFired = true; openChat({ accountId: viewAccount(), mode: "type", focus: true }); }, 420);
      });
      ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => addBtn.addEventListener(ev, () => clearTimeout(lpTimer)));
    }
    nav.querySelectorAll("[data-ptab]").forEach((b) => (b.onclick = () => {
      if (b.dataset.ptab === "more") return moreSheet();
      if (b.dataset.ptab === "add") { if (lpFired) { lpFired = false; return; } return startChat(); }
      goTab(b.dataset.ptab);
    }));
    document.body.appendChild(nav);
  }
  nav.querySelectorAll("[data-ptab]").forEach((b) => {
    const k = b.dataset.ptab, on = k === navTab(S.tab);
    b.classList.toggle("on", on);
    b.setAttribute("aria-current", k === S.tab ? "page" : "false");
  });
  syncTabIndicator(nav);
}
function moreSheet() {
  const back = document.createElement("div");
  back.className = "ml-back";
  back.innerHTML = `<div class="ml-sheet" role="dialog" aria-modal="true" aria-label="More"><div class="ml-grab" aria-hidden="true"></div>
    ${phoneMenuTabs().map(([k, l]) => `<button type="button" class="more-item" data-go="${k}">${l}</button>`).join("")}
    ${store.isAdmin ? `<p class="more-head">Admin</p>${ADMIN_TABS.map(([k, l]) => `<button type="button" class="more-item more-sub" data-go="${k}">${l}</button>`).join("")}` : ""}
    <button type="button" class="more-item" data-go="signout">${store.isDemo ? "Exit demo" : noAccount() ? "Exit" : "Sign out"}</button></div>`;
  const { close } = openSheet(back);
  back.querySelectorAll("[data-go]").forEach((b) => (b.onclick = async () => {
    await close();
    if (b.dataset.go === "signout") { if (store.isDemo || noAccount()) { location.href = "/"; return; } return document.querySelector("header form").requestSubmit(); }
    goTab(b.dataset.go);
  }));
}
// ================= chat entry =================
const chatAccounts = () => store.ofType("account").filter((a) => !a.data.closed_from || a.data.closed_from > today().slice(0, 7)).map((a) => ({ id: a.id, ...a.data }));
// The account in view on the Month tab, if it's one people pay from.
const viewAccount = () => {
  if (!isMonthTab()) return null;
  const id = selectedAccount(), a = id && store.rows.get(id)?.data;
  return a && (a.role === "spending" || a.role === "card") ? id : null;
};
const txSummary = (t) => `${t.direction === "in" ? "+" : t.direction === "transfer" ? "⇄ " : "−"}${inr(Math.abs(+t.amount || 0))}${+t.amount < 0 ? " back" : ""} ${t.description || ""} · ${store.rows.get(t.account_id)?.data?.name || ""}${t.direction === "transfer" && t.to_account_id ? " → " + (store.rows.get(t.to_account_id)?.data?.name || "") : ""}`;
/** "today", "yesterday" or "on 7 Nov". */
function friendlyDay(date) {
  const day = (off) => { const x = new Date(today() + "T12:00:00"); x.setDate(x.getDate() + off); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const [y, m, dd] = String(date || today()).split("-");
  return date === today() ? "today" : date === day(-1) ? "yesterday" : date === day(1) ? "tomorrow"
    : `on ${+dd} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m - 1]}${y !== today().slice(0, 4) ? " " + y : ""}`;
}
/** The same entry as a plain sentence, for the phone chat's confirmation. */
function txSentence(t) {
  const name = (id) => store.rows.get(id)?.data?.name || "your account";
  const amt = inr(Math.abs(+t.amount || 0)), desc = String(t.description || "").trim(), q = desc ? `“${desc}”` : "";
  const when = friendlyDay(t.date);
  if (t.direction === "transfer") return `Moved ${amt} from ${name(t.account_id)} to ${t.to_account_id ? name(t.to_account_id) : "another account"} ${when}${q ? `, noted as ${q}` : ""}.`;
  if (t.direction === "in") return `Received ${amt}${q ? ` as ${q}` : ""} into ${name(t.account_id)} ${when}.`;
  if (+t.amount < 0) return `Got ${amt} back${q ? ` for ${q}` : ""} into ${name(t.account_id)} ${when}.`;
  return `Spent ${amt}${q ? ` on ${q}` : ""} using ${name(t.account_id)} ${when}, under ${t.category || "Other"}.`;
}
/** What the chat shows for a saved row: the amount, where it went and under what, with icons. */
function txCard(t, extra) {
  const acc = (id) => { const a = id && store.rows.get(id)?.data; return a ? { name: a.name, icon: acctIcon(a) } : null; };
  const dir = t.direction, back = +t.amount < 0;
  return {
    verb: dir === "transfer" ? "Moved" : dir === "in" ? "Received" : back ? "Got back" : "Spent",
    sign: dir === "transfer" ? "⇄" : dir === "in" || back ? "+" : "−", amount: inr(Math.abs(+t.amount || 0)),
    desc: String(t.description || "").trim(), from: acc(t.account_id), to: dir === "transfer" ? acc(t.to_account_id) : null,
    category: dir === "transfer" ? "" : t.category || "Other", catIcon: dir === "transfer" ? "" : catIcon(t.category || "Other"),
    day: friendlyDay(t.date).replace(/^on /, ""), extra: extra || "",
  };
}
function afterChatChange() {
  saves++;
  if (isMonthTab() && $("#txgrid")) { accountBar(); monthSummary(); mountTxGrid(); monthCloseBar(); }
  else render();
}
/** Show saved chat entries: switch to their month and account, scroll to the rows and flash them. */
function revealTx(txIds) {
  const recs = (txIds || []).map((id) => store.rows.get(id)).filter((r) => r && !r.deleted);
  if (!recs.length) return;
  const t = recs[recs.length - 1].data, d = db();
  const inBar = (id) => id && barAccounts(d).some((a) => a.id === id);
  const acct = S.account === ALL ? ALL : inBar(t.account_id) ? t.account_id : inBar(t.to_account_id) ? t.to_account_id : S.account;
  const full = !isMonthTab() || S.period !== t.period || !$("#txgrid");
  if (acct !== S.account) { S.account = acct; try { localStorage.setItem("account", acct); } catch (e) { /* ignore */ } }
  if (full) { if (!isMonthTab()) S.tab = "month"; S.period = t.period; renderTabs(); render(); }
  else { monthSummary(); mountTxGrid(); monthCloseBar(); }
  requestAnimationFrame(() => { for (const r of recs) if (S.grid && S.grid.flash) S.grid.flash(r.id); });
}
initChat({
  ctx: () => ({
    today: today(), settings: settingsRec().data, categories: E.CATEGORIES,
    accounts: chatAccounts(), annual: rowsOf("annual"), income: rowsOf("income"),
    // Commitments already paid this period, so "paid maid" twice is noticeable.
    commitments: (() => { const d = db(), p = E.currentPeriod(d, today()), paid = new Set(d.transaction.filter((t) => t.period === p && t.recurring_id).map((t) => t.recurring_id));
      return rowsOf("commitment").map((c) => ({ ...c, paid: paid.has(c.id) })); })(),
    defaultAccountId: viewAccount() || (mainAccount() || {}).id, viewAccountId: viewAccount(), infer: (desc) => suggest.infer(desc),
  }),
  async save(drafts) {
    const newAccts = new Map(), ids = [];
    for (const d of drafts) if (d.new_account && !newAccts.has(d.new_account.name)) {
      const [id] = await store.save({ type: "account", data: { name: d.new_account.name, role: d.new_account.role } });
      newAccts.set(d.new_account.name, id); ids.push(id);
    }
    const txs = drafts.map((d) => prepTx({
      date: d.date, description: d.description, account_id: d.account_id, direction: d.direction,
      to_account_id: d.new_account ? newAccts.get(d.new_account.name) : d.to_account_id || "",
      category: d.category || "Other", nature: d.nature, amount: d.amount, source: "chat", raw_text: d.raw,
      ...(d.recurring_id ? { recurring_id: d.recurring_id } : {}), ...(d.annual_id ? { annual_id: d.annual_id } : {}),
      ...(d.income_id ? { income_id: d.income_id } : {}), ...(d.approx_date ? { approx_date: true } : {}),
    }));
    const txIds = await store.save(txs.map((data) => ({ type: "transaction", period: data.period, data })));
    ids.push(...txIds);
    saves++;
    return { ids, txIds, summaries: txs.map(txSummary), cards: txs.map((t) => txCard(t)),
      sentences: txs.map(txSentence),
      notes: txs.map((t, i) => [
        ...(drafts[i].warn ? [drafts[i].warn + "."] : []),
        ...(drafts[i].notes || []),
        ...(drafts[i].approx_date ? ["The date is my best guess."] : []),
        ...(t.date > today() ? ["That date is in the future."] : []),
        ...(t.period !== S.period ? [`It's in ${monthName(t.period)}, not the month you're looking at.`] : []),
      ]) };
  },
  async undo(ids) {
    const live = ids.filter((id) => store.rows.get(id) && !store.rows.get(id).deleted);
    if (live.length) await store.save(live.map((id) => ({ id, type: store.rows.get(id).type, deleted: true })));
    afterChatChange();
  },
  reveal: revealTx,
  refresh: afterChatChange,
  command: (cmd) => runCommand(cmd),
  go: (k) => goTab(k),
  pin: async (text, title) => {
    const pins = settingsRec().data.pins || [];
    if (pins.some((p) => p.cmd === text)) return;
    await store.save({ id: settingsRec().id, type: "settings", data: { ...settingsRec().data, pins: [...pins, { id: Math.random().toString(36).slice(2, 9), cmd: text, title, last_viewed_at: new Date().toISOString() }] } });
    track("pin:add");
    if (S.tab === "month" || S.tab === "review") render();
  },
  recentRows: () => db().transaction.filter((t) => t.period === S.period && !t.statement_adj)
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 3)
    .map((t) => ({ label: t.description || t.category || "Entry", amount: (t.direction === "in" ? "+" : t.direction === "transfer" ? "⇄ " : "−") + inr(+t.amount || 0) })),
  renderIdlePins: (host) => {
    const pins = pinsList();
    if (!pins.length || !store.ofType("transaction").length) return; // nothing to answer from yet: Home's first-entry card covers it
    const box = document.createElement("div");
    box.className = "pins pins-idle";
    host.appendChild(box);
    mountPins(box, { max: 3, period: S.period, rows: 3 });
  },
  setTheme: async (name) => {
    const key = THEMES[name] ? name : name === "dark" ? "sea" : name === "light" ? "sky" : themeKey(name);
    applyTheme(key, settingsRec().data.custom_theme);
    await store.save({ id: settingsRec().id, type: "settings", data: { ...settingsRec().data, theme: key } });
  },
  filterAccount: (id) => {
    S.account = id;
    try { localStorage.setItem("account", id); } catch (e) { /* ignore */ }
    if (!isMonthTab()) { S.tab = "month"; renderTabs(); }
    render();
  },
  commandCtx: () => ({ period: E.currentPeriod(db(), today()) }),
  openMonth(p) { S.tab = "month"; S.period = p; renderTabs(); render(); },
  /** "add 272 to instamart": append +272 to the amount of a row already in the month, keeping the parts as a formula. */
  async addTo(target, amount, accountIds) {
    const words = target.split(/\s+/).filter(Boolean);
    const period = isMonthTab() ? S.period : E.currentPeriod(db(), today());
    // Any account works, not just the one in view; "… on infinia" narrows it to that account's rows.
    const inAcct = (r) => !accountIds || accountIds.includes(r.data.account_id) || accountIds.includes(r.data.to_account_id);
    const hits = store.ofType("transaction").filter((r) => !r.deleted && (r.data.period || r.period) === period && inAcct(r) && words.every((w) => String(r.data.description || "").toLowerCase().includes(w)));
    if (!hits.length) {
      if (accountIds) { const names = accountIds.map((id) => store.rows.get(id)?.data?.name).filter(Boolean).join(" or "); return { none: true, month: monthName(period), account: names }; }
      const isAcct = chatAccounts().some((a) => [a.name, ...(a.aliases || [])].some((n) => String(n).toLowerCase() === target));
      return isAcct ? { skip: true } : { none: true, month: monthName(period) };
    }
    const va = viewAccount(), rank = (r) => (va && r.data.account_id === va ? "1" : "0") + (r.data.date || "");
    const r = hits.map((x, i) => [x, i]).sort((a, b) => (rank(a[0]) < rank(b[0]) ? 1 : rank(a[0]) > rank(b[0]) ? -1 : b[1] - a[1]))[0][0];
    const before = { ...r.data, period: r.data.period || r.period }, has = before.amount !== null && before.amount !== undefined && before.amount !== "";
    const formula = before.amount_formula ? `${before.amount_formula}+${amount}` : has ? `=${+before.amount}+${amount}` : null;
    let value = Math.round(((+before.amount || 0) + amount) * 100) / 100;
    if (formula) { try { value = parseAmountInput(formula).value; } catch (e) { /* keep the plain sum */ } }
    await saveRec("transaction")(r.id, { ...before, amount: value, amount_formula: formula });
    saves++;
    const acct = store.rows.get(before.account_id)?.data?.name;
    return { id: r.id, before, card: { ...txCard({ ...before, amount }), verb: "Added", extra: `now ${inr(value)}${formula ? ` · ${formula}` : ""}` },
      sentence: `Added ${inr(amount)} to “${before.description}” (${friendlyDay(before.date).replace(/^on /, "")}${acct ? ", " + acct : ""}). It's now ${inr(value)}${formula ? `, kept as ${formula}` : ""}.`,
      notes: hits.length > 1 ? [`${hits.length} rows match “${target}” in ${monthName(period)}; I used the latest one. Add the account name (e.g. “on ${store.rows.get(before.account_id)?.data?.name || "main"}”) to pick another.`] : [] };
  },
  async restore(id, before) {
    const r = store.rows.get(id);
    if (r && !r.deleted) await saveRec("transaction")(id, before);
    afterChatChange();
  },
  suggestions(word) {
    const out = new Set(), starts = (s) => s && String(s).toLowerCase().split(/\s+/).some((w) => w.startsWith(word));
    for (const a of chatAccounts()) { if (starts(a.name)) out.add(a.name); for (const al of a.aliases || []) if (starts(al)) out.add(al); }
    for (const t of ["commitment", "annual", "income"]) for (const r of rowsOf(t)) if (starts(r.label)) out.add(r.label);
    for (const s of suggest.list(word, 6)) out.add(s);
    return [...out];
  },
});
// ================= chat commands =================
// Carries out what commands.js understood: edit / remove rows, answers about a month, accounts, billing, custom numbers, charts.
const curPeriod = () => E.currentPeriod(db(), today());
const acctName = (id) => store.rows.get(id)?.data?.name || "";
const pctOf = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
const shortDay = (d) => friendlyDay(d).replace(/^on /, "");
/** Transactions in a period matching a chat phrase: every word in the description, plus account / date / amount if given. */
function findRows(f, period) {
  const words = String(f.target || "").split(/\s+/).filter(Boolean);
  return store.ofType("transaction").filter((r) => {
    const t = r.data;
    if ((t.period || r.period) !== period) return false;
    if (f.account_ids && !f.account_ids.includes(t.account_id) && !f.account_ids.includes(t.to_account_id)) return false;
    if (f.date && t.date !== f.date) return false;
    if (f.amount != null && Math.abs(+t.amount || 0) !== f.amount) return false;
    const d = String(t.description || "").toLowerCase();
    return words.every((w) => d.includes(w));
  });
}
/** Rows for edit / remove: the month named, else the current month, else the month in view. Latest (and in-view account) first. */
function findRowsAny(f) {
  const ps = f.period ? [f.period] : [...new Set([curPeriod(), isMonthTab() ? S.period : null].filter(Boolean))];
  for (const p of ps) {
    const hits = findRows(f, p);
    if (hits.length) {
      const va = viewAccount(), rank = (r) => (va && r.data.account_id === va ? "1" : "0") + (r.data.date || "");
      return { period: p, hits: hits.sort((a, b) => rank(b).localeCompare(rank(a))) };
    }
  }
  return { period: ps[0], hits: [] };
}
const rowLabel = (t) => `${t.description || "(no description)"} · ${inr(Math.abs(+t.amount || 0))} · ${shortDay(t.date)}${acctName(t.account_id) ? " · " + acctName(t.account_id) : ""}`;
const noRows = (f, p) => ({ err: true, text: `Nothing was changed. I couldn't find a row matching “${[f.target, f.amount != null ? inr(f.amount) : ""].filter(Boolean).join(" ")}” in ${monthName(p)}${f.account_ids ? " on " + f.account_ids.map(acctName).join(" or ") : ""}.` });
const spendOf = (s) => s.monthly_expense + s.annual_expense;
const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

async function deleteRows(rows) {
  const before = rows.map((r) => ({ id: r.id, period: r.data.period || r.period, data: { ...r.data } }));
  await store.save(rows.map((r) => ({ id: r.id, type: "transaction", deleted: true })));
  saves++;
  return {
    text: rows.length === 1 ? `Deleted “${rowLabel(before[0].data)}”.` : `Deleted ${rows.length} rows: ${before.map((b) => b.data.description).join(", ")}.`,
    revert: async () => { await store.save(before.map((b) => ({ id: b.id, type: "transaction", period: b.period, data: b.data }))); saves++; },
  };
}

async function editRow(r, set, note) {
  const before = { ...r.data, period: r.data.period || r.period }, next = { ...before };
  if (set.amount != null) { next.amount = set.amount; delete next.amount_formula; }
  if (set.category) next.category = set.category;
  if (set.nature) next.nature = set.nature;
  if (set.date) next.date = set.date;
  if (set.description) next.description = set.description.charAt(0).toUpperCase() + set.description.slice(1);
  if (set.account_ids) next.account_id = set.account_ids[0];
  const data = prepTx(next);
  await saveRec("transaction")(r.id, data);
  saves++;
  const was = set.amount != null ? inr(Math.abs(+before.amount || 0)) : set.category ? before.category || "Other" : set.date ? shortDay(before.date)
    : set.account_ids ? acctName(before.account_id) : set.description ? before.description : set.nature ? before.nature : "";
  return { card: { ...txCard(data), verb: "Changed", extra: was ? `was ${was}` : "" }, notes: note ? [note] : [], reveal: [r.id],
    revert: async () => { await saveRec("transaction")(r.id, before); saves++; } };
}

async function runCommand(cmd) {
  const d = db();
  if (cmd.kind === "edit") {
    if (cmd.set.account_ids && cmd.set.account_ids.length > 1)
      return { text: "Which account?", actions: cmd.set.account_ids.map((id) => ({ label: acctName(id), run: () => runCommand({ ...cmd, set: { account_ids: [id] } }) })) };
    const { period, hits } = findRowsAny(cmd);
    if (!hits.length) return noRows(cmd, period);
    return editRow(hits[0], cmd.set, hits.length > 1 ? `${hits.length} rows match; I changed the latest (${rowLabel(hits[0].data)}). Add a date, amount or account to pick another.` : "");
  }
  if (cmd.kind === "remove") {
    const { period, hits } = findRowsAny(cmd);
    if (!hits.length) return noRows(cmd, period);
    if (hits.length === 1) return deleteRows(hits);
    if (hits.length > 8) return { text: `${hits.length} rows match in ${monthName(period)}. Add a date, amount or account so I delete the right one, e.g. “delete ${cmd.target} on ${shortDay(hits[0].data.date)}”.` };
    return { text: `${hits.length} rows match in ${monthName(period)}. Which one should I delete?`,
      actions: [...hits.map((r) => ({ label: rowLabel(r.data), run: () => deleteRows([r]) })), { label: `All ${hits.length}`, run: () => deleteRows(hits) }] };
  }
  if (cmd.kind === "account") {
    if (cmd.error === "name") return { err: true, text: "What's it called? For example “add card hdfc regalia” or “new savings account sbi”." };
    if (cmd.error === "exists") return { err: true, text: `You already have an account called ${cmd.name}.` };
    const p = curPeriod();
    const data = { name: cmd.name, role: cmd.role, kind: cmd.account_kind || (cmd.role === "card" ? "card" : "bank"),
      ...(cmd.role === "spending" ? { opening_balance: cmd.balance || 0, opening_period: p } : cmd.balance != null ? { balance: cmd.balance } : {}) };
    const [id] = await store.save({ type: "account", data });
    saves++;
    const roleName = { spending: "spending account", card: "credit card", savings: "savings account", investment: "investment account" }[cmd.role];
    return { text: `Added ${cmd.name} as a ${roleName}${cmd.balance != null ? `, balance ${inr(cmd.balance)}${cmd.role === "spending" ? ` from ${monthName(p)}` : ""}` : ""}. You can change it on the Accounts tab.`,
      revert: async () => { await store.remove(id); saves++; } };
  }
  if (cmd.kind === "bill") {
    const p = cmd.period || curPeriod();
    if (!cmd.card_ids.length) return { err: true, text: "You don't have any credit cards yet. Add one with “add card hdfc regalia”." };
    if (cmd.card_ids.length > 1) return { text: "Which card?", actions: cmd.card_ids.map((id) => ({ label: acctName(id), run: () => runCommand({ ...cmd, card_ids: [id], named: true }) })) };
    const id = cmd.card_ids[0], c = E.monthStatus(d, p).cards.find((x) => x.id === id);
    if (!c) return { err: true, text: `${acctName(id)} has nothing to bill in ${monthName(p)}.` };
    const prev = c.billed ? c.amount : null;
    const restore = async () => { if (prev == null) await unmarkBilled(id, p); else await markBilled(id, prev, p); saves++; };
    if (cmd.unbill) {
      if (!c.billed) return { text: `${acctName(id)} isn't marked billed for ${monthName(p)}.` };
      await unmarkBilled(id, p); saves++;
      return { text: `Unmarked ${acctName(id)} for ${monthName(p)}${liveRow(c.adj_id) ? " and removed its statement adjustment" : ""}.`, revert: restore };
    }
    const res = await markBilled(id, cmd.amount, p); saves++;
    const adj = res.diff ? ` Your transactions total ${inr(res.base)}, so I added a ${res.diff > 0 ? "+" : "−"}${inr(Math.abs(res.diff))} statement adjustment under Other.` : " It matches your transactions.";
    return { text: `Marked ${acctName(id)} billed for ${monthName(p)} at ${inr(res.amount)}.${adj}`, reveal: res.adjId ? [res.adjId] : null, month: p, revert: restore };
  }
  if (cmd.kind === "metric") return metricCommand(cmd);
  if (cmd.kind === "chart") return chartCommand(cmd, d);
  if (cmd.kind === "stat") return statCommand(cmd, d);
  if (cmd.kind === "query") return queryCommand(cmd, d);
  return { unknown: true, text: "I didn't understand that. Type “help” for examples." };
}

const METRIC_ALIASES = { income: "regular_income", spend: "all_spending", spending: "all_spending", expenses: "all_spending", expense: "regular_expense",
  net: "regular_net", annual: "annual_items", oneoff: "oneoff_expense", due: "commitments_due", balance: "closing" };
async function metricCommand(cmd) {
  const list = customMetrics();
  if (cmd.action === "remove") {
    const m = list.find((x) => x.label.toLowerCase() === cmd.label) || list.find((x) => x.label.toLowerCase().includes(cmd.label));
    if (!m) return { err: true, text: `No custom number called “${cmd.label}”.${list.length ? " You have: " + list.map((x) => x.label).join(", ") + "." : ""}` };
    const on = mxSetting("month_metrics", "monthMetrics");
    await saveCustomMetrics(list.filter((x) => x.id !== m.id));
    return { text: `Removed the custom number “${m.label}”.`, changed: true,
      revert: async () => { await saveCustomMetrics([...customMetrics(), m]); if (on) await saveMxLayout({ month_metrics: on }); } };
  }
  const formula = cmd.formula.toLowerCase().replace(/[a-z_][a-z0-9_-]*/g, (w) => (FORMULA_VAR_NAMES.includes(w) || F.FUNCTION_NAMES.includes(w) ? w : METRIC_ALIASES[w.replace("-", "")] || w));
  try { F.parse(formula, FORMULA_VAR_NAMES); }
  catch (e) { return { err: true, text: `${e.message}. Numbers you can use: ${FORMULA_VAR_NAMES.join(", ")}. Also income, spend, expense, net.` }; }
  const m = { id: crypto.randomUUID().slice(0, 8), label: cmd.label, formula, format: cmd.format || (/\bpct\(/.test(formula) ? "percent" : "money"), better: 0 };
  const on = mxSetting("month_metrics", "monthMetrics") || ["regular_expense", "regular_net", "pending"];
  await saveCustomMetrics([...list, m]);
  await saveMxLayout({ month_metrics: [...on, "c:" + m.id] });
  track("metric:chat_create");
  const p = curPeriod(), v = F.evaluate(formula, formulaVars(E.summarize(db(), p), E.runway(db(), p)));
  return { text: `Created “${m.label}” = ${formula}. ${monthName(p)}: ${v == null ? "no data yet" : fmtValue((METRIC_FORMATS[m.format] || METRIC_FORMATS.money)[1], v)}. It's now shown on the Month tab.`, month: p,
    revert: async () => { await saveCustomMetrics(customMetrics().filter((x) => x.id !== m.id)); await saveMxLayout({ month_metrics: on }); } };
}

function queryCommand(cmd, d) {
  const p = cmd.period || curPeriod(), s = E.summarize(d, p), mn = monthName(p), base = { month: p };
  const prevAvg = (f) => { const ps = [1, 2, 3].map((n) => E.shiftPeriod(p, -n)).filter((x) => d.transaction.some((t) => t.period === x)); return ps.length ? ps.reduce((a, x) => a + f(E.summarize(d, x)), 0) / ps.length : null; };
  const vsAvg = (v, f) => { const a = prevAvg(f), c = a ? pctOf(v, a) : null; return c == null ? "" : ` That's ${Math.abs(c)}% ${c >= 0 ? "more" : "less"} than the 3 months before (${inr(Math.round(a))} a month).`; };
  switch (cmd.what) {
    case "spend": return { ...base, title: `Spending · ${mn}`, text: `${inr(spendOf(s))} in all: ${inr(s.regular_expense)} regular, ${inr(s.oneoff_expense)} one-off, ${inr(s.annual_expense)} annual items.${s.investments ? ` Investments of ${inr(s.investments)} aren't counted.` : ""}${vsAvg(spendOf(s), spendOf)}` };
    case "income": return { ...base, title: `Income · ${mn}`, text: `${inr(s.regular_inflow)} regular income${s.oneoff_inflow ? ` and ${inr(s.oneoff_inflow)} one-off` : ""}.${s.drawn_from_savings ? ` ${inr(s.drawn_from_savings)} was drawn from savings.` : ""}` };
    case "net": case "summary": {
      const v = s.verdict, line = v.kind === "ahead" ? `${inr(v.amount)} free to spend: income covers this month's spending and investing.` : `${inr(v.amount)} from savings: spending is more than comes in.`;
      if (cmd.what === "net") return { ...base, title: mn, text: line + (s.commitments_pending ? ` ${inr(s.commitments_pending)} of commitments is still due.` : "") };
      return { ...base, title: `${mn} at a glance`, text: line, table: { rows: [["Opening balance", inr(s.opening)], ["Regular income", inr(s.regular_inflow)], ["One-off income", inr(s.oneoff_inflow)],
        ["Regular expense", inr(s.regular_expense)], ["One-off expense", inr(s.oneoff_expense)], ["Annual items", inr(s.annual_expense)], ["Investments", inr(s.investments)],
        ["Drawn from savings", inr(s.drawn_from_savings)], ["Commitments still due", inr(s.commitments_pending)]].filter(([, v], i) => i < 2 || v !== inr(0)), total: ["Closing balance", inr(s.closing)] } };
    }
    case "categories": {
      const rows = Object.entries(s.by_category).filter(([, v]) => Math.round(v)).sort((a, b) => b[1] - a[1]);
      if (!rows.length) return { ...base, text: `No spending recorded in ${mn} yet.` };
      return { ...base, title: `Spending by category · ${mn}`, table: { rows: rows.map(([c, v]) => [c, inr(Math.round(v)), `${Math.round((v / spendOf(s)) * 100)}%`]), total: ["Total", inr(spendOf(s))] } };
    }
    case "category": {
      const v = Math.round(s.by_category[cmd.category] || 0), n = d.transaction.filter((t) => t.period === p && t.direction === "out" && (t.category || "Other") === cmd.category).length;
      return { ...base, title: `${cmd.category} · ${mn}`, text: `${inr(v)} across ${n} row${n === 1 ? "" : "s"}.${vsAvg(v, (x) => x.by_category[cmd.category] || 0)}` };
    }
    case "nature": {
      const v = cmd.nature === "annual" ? s.annual_expense : cmd.nature === "investment" ? s.investments : Math.round(s.by_nature[cmd.nature] || 0);
      return { ...base, title: mn, text: `${(NATURE_LABELS.find(([k]) => k === cmd.nature) || [, cmd.nature])[1]}: ${inr(v)}.` };
    }
    case "pending": {
      const due = s.commitments.filter((c) => !c.paid);
      if (!due.length) return { ...base, text: `Every monthly commitment is paid for ${mn}.` };
      return { ...base, title: `Still to pay · ${mn}`, table: { rows: due.map((c) => [c.label, inr(+c.amount || 0)]), total: ["Total", inr(s.commitments_pending)] } };
    }
    case "runway": {
      const r = E.runway(d, p);
      return { ...base, title: "Runway", text: r.burn <= 0 ? `Over the last 3 months income covered spending${r.savings > 0 ? `, so your ${inr(r.savings)} in bank and savings isn't being drawn down` : ""}.`
        : r.months == null || !(r.savings > 0) ? "I can't work out a runway yet: add your bank and savings balances first." : `At your 3-month average burn of ${inr(r.burn)}, your ${inr(r.savings)} in bank and savings lasts about ${r.months} months.` };
    }
    case "bill": case "bills": {
      const cards = E.monthStatus(d, p).cards.filter((c) => !cmd.account_ids || cmd.account_ids.includes(c.id));
      if (!cards.length) return { ...base, text: `No card activity in ${mn}.` };
      const line = (c) => [acctName(c.id), inr(c.billed ? c.amount : c.computed), c.billed ? (c.stale ? "billed, transactions changed since" : "billed") : "not billed yet"];
      if (cards.length === 1) { const c = cards[0];
        return { ...base, title: `${acctName(c.id)} · ${mn}`, text: c.billed ? `Billed at ${inr(c.amount)}.${c.stale ? ` Transactions now total ${inr(c.computed)}.` : ""}` : `Transactions total ${inr(c.computed)}. Not marked billed yet.`,
          actions: c.billed ? [] : [{ label: `Mark billed at ${inr(c.computed)}`, run: () => runCommand({ kind: "bill", card_ids: [c.id], amount: c.computed, period: p }) }] }; }
      return { ...base, title: `Card bills · ${mn}`, table: { rows: cards.map(line) } };
    }
    case "balance": case "balances": {
      const ids = cmd.account_ids || chatAccounts().map((a) => a.id);
      const rows = ids.map((id) => { const a = store.rows.get(id)?.data || {}, m = E.accountMonth(d, id, p);
        return [a.name, a.role === "card" ? inr(m.outstanding || 0) : inr(m.closing ?? m.balance ?? 0), a.role === "card" ? "outstanding" : m.closing != null ? `end of ${mn}` : "balance"]; });
      return { ...base, title: `Balances · ${mn}`, table: { rows } };
    }
    case "rows": {
      const hits = findRows(cmd, p).sort((a, b) => String(a.data.date).localeCompare(String(b.data.date)));
      if (!hits.length) return { ...base, text: `No rows matching “${cmd.target || cmd.account_ids.map(acctName).join(", ")}” in ${mn}.` };
      const net = hits.reduce((x, r) => x + (r.data.direction === "in" ? -1 : 1) * (+r.data.amount || 0), 0);
      const shown = hits.slice(-12);
      return { title: `“${cmd.target || acctName(cmd.account_ids[0])}” · ${mn}`, text: hits.length > 12 ? `${hits.length} rows; the last 12:` : "",
        table: { rows: shown.map((r) => [r.data.description || "(no description)", `${r.data.direction === "in" ? "+" : ""}${inr(Math.abs(+r.data.amount || 0))}`, `${shortDay(r.data.date)} · ${acctName(r.data.account_id)}`]),
          total: [`Total (${hits.length})`, inr(Math.round(net))] }, reveal: hits.map((r) => r.id) };
    }
    case "metrics": {
      const r = E.runway(d, p);
      return { ...base, title: `Numbers · ${mn}`, table: { rows: allMetrics().map(([, l, f, , , fmt = inr, c]) => { let v = null; try { v = f(s, r); } catch (e) { /* bad formula */ }
        return [l, fmtValue(fmt, v), c ? "custom" : ""]; }) }, text: customMetrics().length ? "" : "Add your own with “add metric name = formula”." };
    }
  }
  return { unknown: true, text: "I didn't understand that. Type “help” for examples." };
}

function statCommand(cmd, d) {
  const has = new Set(d.transaction.map((t) => t.period));
  const ps = N.windowPeriods(d, cmd.end, cmd.months).filter((p) => has.has(p));
  const name = cmd.category || { spend: "Spending", income: "Income", net: "Net saved" }[cmd.what];
  if (!ps.length) return { text: `No data for ${cmd.span} yet.` };
  const f = (s) => cmd.category ? s.by_category[cmd.category] || 0 : cmd.what === "income" ? s.regular_inflow + (s.oneoff_inflow || 0) : cmd.what === "net" ? s.regular_inflow + (s.oneoff_inflow || 0) - spendOf(s) : spendOf(s);
  const vals = ps.map((p) => Math.round(f(E.summarize(d, p)))), labels = ps.map(P.periodLabel);
  const avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length), total = vals.reduce((a, b) => a + b, 0);
  const iMax = vals.indexOf(Math.max(...vals)), iMin = vals.indexOf(Math.min(...vals));
  const n = `${ps.length} month${ps.length === 1 ? "" : "s"}`;
  const text = cmd.stat === "max" ? `Highest was ${labels[iMax]} at ${inr(vals[iMax])}. Average is ${inr(avg)} a month over ${n}.`
    : cmd.stat === "min" ? `Lowest was ${labels[iMin]} at ${inr(vals[iMin])}. Average is ${inr(avg)} a month over ${n}.`
    : `${inr(avg)} a month on average over ${n} (${inr(total)} in all). Highest ${labels[iMax]} at ${inr(vals[iMax])}, lowest ${labels[iMin]} at ${inr(vals[iMin])}.`;
  const out = { title: `${name} · ${cmd.span}`, text, month: ps[cmd.stat === "min" ? iMin : iMax] };
  if (ps.length > 1) out.chart = (host) => lines(host, { labels, series: [{ name, color: COLORS[0], values: vals, dots: true }], title: `${name} by month` });
  return out;
}

function chartCommand(cmd, d) {
  if (cmd.type === "compare") {
    const [a, b] = cmd.periods, sa = E.summarize(d, a), sb = E.summarize(d, b);
    const cats = [...new Set([...Object.keys(sa.by_category), ...Object.keys(sb.by_category)])].map((c) => [c, Math.round(sa.by_category[c] || 0), Math.round(sb.by_category[c] || 0)])
      .filter(([, x, y]) => x || y).sort((x, y) => Math.abs(y[1] - y[2]) - Math.abs(x[1] - x[2]));
    const ch = pctOf(spendOf(sa), spendOf(sb));
    return { title: `${monthName(a)} vs ${monthName(b)}`, text: `Spending ${inr(spendOf(sa))} vs ${inr(spendOf(sb))}${ch == null ? "" : ` (${ch >= 0 ? "+" : ""}${ch}%)`}. Income ${inr(sa.regular_inflow)} vs ${inr(sb.regular_inflow)}. Biggest changes first:`,
      table: { rows: cats.slice(0, 10).map(([c, x, y]) => [c, `${inr(x)} vs ${inr(y)}`, `${x - y >= 0 ? "+" : "−"}${inr(Math.abs(x - y))}`]) }, month: a };
  }
  const end = cmd.end || curPeriod(), ps = N.windowPeriods(d, end, cmd.months), labels = ps.map(P.periodLabel);
  if (ps.length < 2) return { text: "There isn't enough history yet for a trend. Add or import a few months first." };
  const sums = ps.map((p) => E.summarize(d, p)), span = `${labels[0]} – ${labels[labels.length - 1]}`;
  const avg = (vals) => vals.reduce((a, b) => a + b, 0) / vals.length;
  const latestVs = (vals, what) => { const last = vals[vals.length - 1], a = avg(vals.slice(0, -1)), c = pctOf(last, a);
    return c == null ? "" : `${what} in ${labels[labels.length - 1]} was ${inr(Math.round(last))}, ${Math.abs(c)}% ${c >= 0 ? "above" : "below"} the earlier average of ${inr(Math.round(a))}.`; };
  if (cmd.type === "spend") {
    const groups = ps.map((p) => N.natureSplit(d, [p]).groups);
    const stacks = N.GROUPS.map(([k, name], i) => ({ name, color: COLORS[i], values: groups.map((g) => g.find((x) => x.key === k).amount) }));
    return { title: `Spending · ${span}`, text: latestVs(sums.map(spendOf), "Spending"),
      chart: (host) => stackedBars(host, { labels, stacks, line: { name: "Regular income", color: "var(--text)", values: sums.map((s) => s.regular_inflow) }, title: "Monthly spending", height: 220 }) };
  }
  if (cmd.type === "income") {
    return { title: `Income vs spending · ${span}`, text: `On average ${inr(Math.round(avg(sums.map((s) => s.regular_inflow))))} in and ${inr(Math.round(avg(sums.map(spendOf))))} out a month.`,
      chart: (host) => lines(host, { labels, series: [{ name: "Regular income", color: COLORS[2], values: sums.map((s) => s.regular_inflow), dots: true }, { name: "Spending", color: COLORS[1], values: sums.map(spendOf), dots: true }], title: "Income vs spending" }) };
  }
  if (cmd.type === "category") {
    const vals = sums.map((s) => Math.round(s.by_category[cmd.category] || 0));
    return { title: `${cmd.category} · ${span}`, text: latestVs(vals, cmd.category),
      chart: (host) => lines(host, { labels, series: [{ name: cmd.category, color: COLORS[0], values: vals, dots: true }], title: `${cmd.category} by month` }) };
  }
  if (cmd.type === "categories") {
    const tot = {}; for (const s of sums) for (const [c, v] of Object.entries(s.by_category)) tot[c] = (tot[c] || 0) + v;
    const top = Object.entries(tot).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => c);
    const stacks = [...top.map((c, i) => ({ name: c, color: COLORS[i], values: sums.map((s) => Math.round(s.by_category[c] || 0)) })),
      { name: "Everything else", color: COLORS[3], values: sums.map((s) => Math.round(Object.entries(s.by_category).filter(([c]) => !top.includes(c)).reduce((a, [, v]) => a + v, 0))) }];
    const moved = N.categoryTrends(d, end).filter((x) => x.flag).slice(0, 3);
    return { title: `Categories · ${span}`, text: moved.length ? `Moving most (last 3 months vs before): ${moved.map((x) => `${x.category} ${x.change == null ? "(new)" : `${x.change > 0 ? "+" : ""}${x.change}%`}`).join(", ")}.` : "No category moved much against its usual level.",
      chart: (host) => stackedBars(host, { labels, stacks, title: "Spending by category", height: 220 }) };
  }
  if (cmd.type === "merchants") {
    const top = N.topMerchants(d, ps, 8);
    if (!top.length) return { text: `No day-to-day spending in ${span}.` };
    return { title: `Top places · ${span}`, text: `${top[0].label} leads at ${inr(top[0].monthly)} a month (${top[0].count} rows).`,
      chart: (host) => hbars(host, { items: top.map((m) => ({ label: m.label, value: m.amount, icon: catIcon(m.category || "Other"), count: m.count })), title: "Top places" }) };
  }
  if (cmd.type === "savings") {
    const sr = N.savingsRate(d, ps);
    return { title: `Savings rate · ${span}`, text: sr.rate == null ? "No regular income recorded, so there's no savings rate." : `You kept ${sr.rate}% of regular income overall${sr.best ? `; best was ${P.periodLabel(sr.best.period)} at ${sr.best.rate}%` : ""}${sr.overspent ? `. ${sr.overspent} month${sr.overspent > 1 ? "s" : ""} spent more than came in` : ""}.`,
      chart: (host) => lines(host, { labels, series: [{ name: "Savings rate", color: COLORS[2], values: sr.rows.map((r) => r.rate), dots: true }], title: "Savings rate", fmt: (n) => `${n}%`, axis: (n) => `${n}%` }) };
  }
  return { unknown: true, text: "I didn't understand that. Type “help” for examples." };
}

function startChat() { if (!store.key || !settingsRec()) return; openChat({ accountId: viewAccount() }); }
// "/" (when not typing somewhere) or Ctrl/⌘+K opens the chat, or focuses it if open.
document.addEventListener("keydown", (e) => {
  if (!store.key || !settingsRec() || (topSheet() && !topSheet().back.classList.contains("chat-back"))) return;
  const k = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k";
  const t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.("[role='grid'], .xl, .ml-list"));
  if (!k && !(e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) return;
  e.preventDefault();
  startChat();
});

// Re-lay out when crossing the phone breakpoint (e.g. rotating a tablet).
window.matchMedia("(max-width: 640px)").addEventListener("change", () => { if (store.key && settingsRec()) { renderTabs(); render(); } });

// Header dropdowns (☰ and Admin): a button + panel we open/close ourselves. <details> plus a scroll-to-close
// listener didn't open on phones, where a tap itself fires scroll events (address bar moving).
let openDD = null;
function placeDD(dd) {
  const s = dd.querySelector(".dd-btn"), p = dd.querySelector(".dd-panel");
  // A transformed/filtered ancestor (glass themes) becomes the containing block of position:fixed.
  const r = s.getBoundingClientRect(), pr = p.offsetParent ? p.offsetParent.getBoundingClientRect() : { left: 0, top: 0 };
  p.style.top = r.bottom - pr.top + 6 + "px";
  p.style.left = Math.max(8, Math.min(r.right - p.offsetWidth, innerWidth - p.offsetWidth - 8)) - pr.left + "px";
}
function closeDD() {
  if (!openDD) return;
  openDD.classList.remove("open");
  openDD.querySelector(".dd-btn").setAttribute("aria-expanded", "false");
  openDD.querySelector(".dd-panel").hidden = true;
  openDD = null;
}
function toggleDD(dd) {
  const was = openDD === dd;
  closeDD();
  if (was) return;
  openDD = dd; dd.classList.add("open");
  dd.querySelector(".dd-btn").setAttribute("aria-expanded", "true");
  dd.querySelector(".dd-panel").hidden = false;
  placeDD(dd);
}
document.addEventListener("pointerdown", (e) => { if (openDD && !openDD.contains(e.target)) closeDD(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && openDD) { const b = openDD.querySelector(".dd-btn"); closeDD(); b.focus(); } });
window.addEventListener("resize", () => openDD && placeDD(openDD));
window.addEventListener("scroll", () => openDD && placeDD(openDD), { passive: true });
tabsEl.addEventListener("scroll", () => openDD && placeDD(openDD), { passive: true });

// Phones: a ☰ in the header on every screen opens the "More" sheet.
function ensurePhoneMenuBtn() {
  if (document.getElementById("menubtn")) return;
  const b = document.createElement("button");
  b.type = "button"; b.id = "menubtn"; b.className = "menu-btn"; b.setAttribute("aria-label", "Menu");
  b.textContent = "☰"; b.onclick = moreSheet;
  document.querySelector("header.top").appendChild(b);
}

function renderTabs() {
  // Some flows set S.tab directly (e.g. "open this month"); keep the hash in step without adding a history entry.
  try { if (location.hash !== "#" + S.tab) history.replaceState({ ...(history.state || {}), tab: S.tab }, "", tabUrl(S.tab)); } catch (e) { /* ignore */ }
  renderBottomNav();
  ensurePhoneMenuBtn();
  tabsEl.hidden = false;
  const list = tabList(), keys = list.map(([k]) => k).join(",");
  if (tabsEl.dataset.keys !== keys) {
    tabsEl.dataset.keys = keys;
    tabsEl.classList.remove("ready");
    closeDD();
    const btn = ([k, l]) => `<button type="button" data-tab="${k}" data-label="${l}">${l}</button>`;
    const item = ([k, l]) => `<button type="button" role="menuitem" data-tab="${k}">${l}</button>`;
    const out = store.isDemo ? "Exit demo" : noAccount() ? "Exit" : "Sign out";
    const dd = (cls, label, aria, inner) => `<div class="tab-dd ${cls}"><button type="button" class="dd-btn" data-label="${label}" aria-haspopup="menu" aria-expanded="false" aria-label="${aria}">${label}</button><div class="dd-panel" role="menu" hidden>${inner}</div></div>`;
    tabsEl.innerHTML = list.filter(([k]) => !inMenu(k)).map(btn).join("")
      + (store.isAdmin ? dd("tab-admin", "Admin", "Admin pages", ADMIN_TABS.map(item).join("")) : "")
      + dd("tab-menu", "☰", "Menu: accounts, import, settings, sign out", MENU_TABS.map(item).join("") + `<button type="button" role="menuitem" data-signout>${out}</button>`);
    tabsEl.querySelector("[data-signout]").onclick = () => { closeDD(); if (store.isDemo || noAccount()) { location.href = "/"; return; } document.querySelector("header form").requestSubmit(); };
    document.body.classList.add("menu-signout");
    tabsEl.querySelectorAll("button[data-tab]").forEach((b) => (b.onclick = () => { closeDD(); goTab(b.dataset.tab, false); }));
    tabsEl.querySelectorAll(".tab-dd").forEach((d) => (d.querySelector(".dd-btn").onclick = () => toggleDD(d)));
  }
  tabsEl.querySelectorAll("button[data-tab]").forEach((b) => {
    const on = b.dataset.tab === navTab(S.tab);
    b.classList.toggle("on", on);
    b.setAttribute("aria-current", on ? "page" : "false");
  });
  const adm = tabsEl.querySelector(".tab-admin > .dd-btn"), men = tabsEl.querySelector(".tab-menu > .dd-btn");
  if (adm) adm.classList.toggle("on", isAdminTab(S.tab));
  if (men) men.classList.toggle("on", MENU_TABS.some(([t]) => t === S.tab));
  syncTabIndicator(tabsEl);
}
// ================= motion =================
// Screen transitions (fade / slide / none), saved per device and in settings.
const MOTIONS = [["fade", "Fade"], ["slide", "Slide"], ["zoom", "Zoom"], ["blur", "Blur"], ["cascade", "Cascade"], ["none", "None"]];
const motion = () => document.documentElement.dataset.motion || "fade";
function applyMotion(m) {
  if (!MOTIONS.some(([k]) => k === m)) return;
  document.documentElement.dataset.motion = m;
  try { localStorage.setItem("motion", m); } catch (e) { /* ignore */ }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let switching = 0;
async function goTab(k, scroll = true, fromHistory = false) {
  if (k === "admin-tech") k = "admin-traffic";
  if (TAB_HOME[k]) { const [t, sub] = TAB_HOME[k]; S.sub = { ...S.sub, [t]: sub }; if (S.tab === t) { render(); return; } k = t; }
  if (k === S.tab) return;
  // Left the importer without importing: Home's setup card says so and offers to try again.
  if (S.tab === "import" && !S.importDone) { S.importAbandoned = true; track("import:abandoned"); funnel("import-abandoned"); }
  // Tabs are browser history entries, so Back moves between screens instead of leaving the app.
  try {
    const url = tabUrl(navTab(k));
    if (!fromHistory) history.pushState({ tab: k }, "", url);
    else if (url !== location.pathname + location.search + location.hash) history.replaceState({ tab: k }, "", url);
  } catch (e) { /* ignore */ }
  const order = tabList().map(([t]) => t), dir = order.indexOf(k) >= order.indexOf(S.tab) ? "m-fwd" : "m-back";
  const n = ++switching, animate = motion() !== "none";
  S.tab = k; renderTabs();
  if (animate) { root.classList.remove("m-in", "m-fwd", "m-back", "m-fresh"); root.classList.add("m-out", dir); await wait(120); }
  if (n !== switching) return; // a newer click won
  root.classList.remove("m-out");
  render();
  if (scroll) window.scrollTo({ top: 0 });
  if (!animate) return;
  void root.offsetWidth; // restart the animation
  root.classList.add("m-in", "m-fresh");
  stagger(root.querySelectorAll(".card"));
  root.querySelectorAll("[data-count]").forEach((el) => countUp(el, +el.dataset.count, inr));
  setTimeout(() => { if (n === switching) root.classList.remove("m-in", "m-fwd", "m-back"); }, 260);
  setTimeout(() => { if (n === switching) root.classList.remove("m-fresh"); }, 1500);
}
// Give cards an index so Cascade can stagger them.
function stagger(cards) { [...cards].slice(0, 12).forEach((c, i) => c.style.setProperty("--i", i)); }
// Month or year changed: the picker stays put, the cards around it animate in from the direction of travel.
function periodEnter(dir) {
  if (motion() === "none") return;
  const cards = [...root.querySelectorAll(".card")].filter((c) => !c.querySelector("#mpick, #prev, #py"));
  stagger(cards);
  cards.forEach((c) => { c.classList.remove("m-p-in", "m-fwd", "m-back"); void c.offsetWidth; c.classList.add("m-p-in", dir); });
  root.classList.add("m-fresh"); setTimeout(() => root.classList.remove("m-fresh"), 1500);
  setTimeout(() => cards.forEach((c) => c.classList.remove("m-p-in", "m-fwd", "m-back")), 900);
  root.querySelectorAll("[data-count]").forEach((el) => countUp(el, +el.dataset.count, inr, 450));
}
// Numbers count to their value (Month summary headline). From zero when a screen opens;
// from the previous value when an entry or a ticked to-do changes it (see rollCounts).
const lastCount = new Map();
const countKey = (el) => S.period + ":" + (el.dataset.countKey || "hero");
function countUp(el, value, fmt, ms = 600, from = 0) {
  if (!el || !isFinite(value)) return;
  lastCount.set(countKey(el), value);
  if (motion() === "none") return;
  if (!from) el.classList.remove("m-tick");
  const t0 = performance.now(), suffix = el.dataset.suffix || "", token = (el._cu = {});
  const step = (t) => {
    if (el._cu !== token) return; // a newer count on this element took over
    const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(from + (value - from) * e) + suffix;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// The reward for logging: the headline rolls from its old value to the new one and gets a brief highlight.
// Nothing happens on first paint or when the value is unchanged.
function rollCounts(scope) {
  if (!scope) return;
  scope.querySelectorAll("[data-count]").forEach((el) => {
    const k = countKey(el), v = +el.dataset.count, prev = lastCount.get(k);
    if (prev === undefined || prev === v || !isFinite(prev)) { lastCount.set(k, v); return; }
    countUp(el, v, inr, 380, prev);
    if (motion() !== "none") { el.classList.remove("m-tick"); void el.offsetWidth; el.classList.add("m-tick"); }
  });
}

let lastTracked = null;
function render() {
  if (S.tab !== lastTracked) { lastTracked = S.tab; if (!isAdminTab(S.tab)) track("tab:" + S.tab); }
  if (S.tab !== "sheets" && SHEETS) SHEETS.unmountSheets();
  if (V2) v2HeaderPeriod();
  try { (({ sheets: viewSheets, month: viewHome, ledger: viewLedger, review: viewReview, plan: viewPlanHub, year: viewYear, insights: viewInsights, accounts: viewAccounts, savings: viewSavings, import: viewImport, settings: viewSettings, ...(V2 ? { month: v2Home, ledger: v2Notebook, review: v2Review } : {}) })[S.tab] || (() => viewAdmin(root, S.tab.slice(6))))(); }
  catch (e) { html(`<p class="error">${esc(e.message)}</p>`); console.error(e); }
  if (isPhone()) phoneTables(root);
  ensureDock({ accountId: viewAccount() });
}

// ================= v2 screens (/appv2): Home, Notebook, Review built to the calm wireframes =================
// Same data and actions as v1 (store, engine, chat, row sheet, card billing); only the screens differ.
const V2S = { acct: "all", nbScope: "cycle", rvScope: "year", sel: new Set(), q: "", cat: "", kind: "", open: false };
const PASTELS = ["#F6D9C8", "#DCE5D0", "#F5E6B8", "#E3DBF0", "#D6E6EE"];
const CAT_TINT = { Food: "#DCE5D0", Grocery: "#DCE5D0", Utilities: "#F6D9C8", Rent: "#F6D9C8", Bills: "#F6D9C8", Travel: "#D6E6EE", Vehicle: "#D6E6EE", Holiday: "#D6E6EE",
  Health: "#E3DBF0", Entertainment: "#E3DBF0", Shopping: "#E3DBF0", Gifts: "#E3DBF0", Education: "#F5E6B8", Income: "#F5E6B8", Other: "#EDE3D6" };
const tintOf = (c) => CAT_TINT[c] || PASTELS[[...String(c || "")].reduce((a, ch) => a + ch.charCodeAt(0), 0) % PASTELS.length];
const dShort = (iso) => { const d = new Date(iso + "T00:00"); return d.getDate() + " " + d.toLocaleString("en-IN", { month: "short" }); };
const dLong = (iso) => new Date(iso + "T00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
const periodStart = (p) => new Date(Date.parse(periodEnd(E.shiftPeriod(p, -1)) + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
const v2Label = (p) => `${dShort(periodStart(p))} – ${dShort(periodEnd(p))}`;
const txKind = (t) => (t.direction === "in" ? "Income" : t.direction === "transfer" ? "Transfer" : ({ recurring: "Commitment", annual: "Yearly", investment: "Investment", oneoff: "One-off", emergency: "Emergency" })[t.nature] || "Regular");
const signAmt = (t) => (t.direction === "in" ? "+" : "") + inr(Math.abs(+t.amount || 0));

/** The period switcher sits in the top bar in v2: ‹ 1 Dec – 30 Dec ›. */
function v2HeaderPeriod() {
  let el = document.getElementById("v2-period");
  const show = ["month", "ledger", "review"].includes(S.tab);
  if (!el) {
    el = document.createElement("div"); el.id = "v2-period"; el.className = "v2-period";
    tabsEl.after(el);
  }
  el.hidden = !show;
  if (!show) return;
  el.innerHTML = `<button type="button" aria-label="Previous period" data-pp="-1">‹</button><span>${esc(v2Label(S.period))}</span><button type="button" aria-label="Next period" data-pp="1">›</button>`;
  el.querySelectorAll("[data-pp]").forEach((b) => (b.onclick = () => { S.period = E.shiftPeriod(S.period, +b.dataset.pp); V2S.sel.clear(); render(); }));
}

/** Log a sentence through the assistant (same parser as the chat), from the inline entry rows. */
function v2Log(text) {
  text = String(text || "").trim(); if (!text) return;
  if (!document.querySelector(".chat-bar")) openChat({ focus: false });
  requestAnimationFrame(() => {
    const inp = document.querySelector(".chat-in"), form = document.querySelector(".chat-bar");
    if (!inp || !form) return;
    inp.value = text; inp.dispatchEvent(new Event("input", { bubbles: true }));
    form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit", { cancelable: true }));
  });
}
const v2Entry = (id, ph) => `<div class="v2-entry"><span class="v2-entry-day">${dShort(today())}</span><label for="${id}" class="sr-only">New entry</label>
  <input id="${id}" type="text" placeholder="${ph}" autocomplete="off" enterkeyhint="send"><span class="v2-entry-hint">Enter to save</span></div>`;
function wireEntry(id) {
  const inp = $("#" + id); if (!inp) return;
  inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const v = inp.value; inp.value = ""; v2Log(v); track("v2:entry"); } };
}
function v2Row(t, opts = {}) {
  return `<div class="v2-row${opts.sel ? " sel" : ""}" data-tx="${t.id}">
    ${opts.check ? `<label class="v2-check" title="Select"><input type="checkbox" data-sel="${t.id}"${opts.sel ? " checked" : ""}><span></span></label>` : ""}
    <span class="v2-c-date">${dShort(t.date)}</span><span class="v2-c-desc">${esc(t.description || "—")}</span>
    <span class="v2-c-acct">${esc(acctName(t.account_id))}${t.direction === "transfer" && t.to_account_id ? " → " + esc(acctName(t.to_account_id)) : ""}</span>
    <span><span class="v2-cat" style="background:${tintOf(t.category)}">${esc(t.direction === "in" ? "Income" : t.category || "Other")}</span></span>
    ${opts.kind ? `<span class="v2-c-kind">${txKind(t)}</span>` : ""}
    <span class="v2-c-amt${t.direction === "in" ? " in" : ""}">${signAmt(t)}</span></div>`;
}

// ---------- Home ----------
function v2Home() {
  root.dataset.view = "home";
  const d = db(), s = E.summarize(d, S.period), st = E.monthStatus(d, S.period);
  const [py, pm] = S.period.split("-").map(Number);
  const start = periodStart(S.period), end = periodEnd(S.period);
  const total = Math.round((new Date(end) - new Date(start)) / 864e5) + 1;
  const isCur = S.period === E.currentPeriod(d, today());
  const day = isCur ? Math.max(1, Math.round((new Date(today()) - new Date(start)) / 864e5) + 1) : S.period < E.currentPeriod(d, today()) ? total : 1;
  const pj = isCur ? E.projection(d, S.period, day, total) : null;
  const ahead = s.verdict.kind === "ahead";
  const paid = s.commitments.filter((c) => c.paid), due = s.commitments.filter((c) => !c.paid);
  const h = new Date().getHours(), hello = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const handledNames = paid.slice(0, 2).map((c) => c.label);
  const handled = handledNames.length ? `${handledNames.join(" and ")}${paid.length > 2 ? ` and ${paid.length - 2} more` : ""} ${paid.length === 1 ? "is" : "are"} handled.` : "";
  const calm = !ahead && pj && pj.projected_end >= 0;
  const sentence = ahead ? `${handled} You're covered till ${dShort(end)}.`
    : calm ? `${handled} Early days: you're on pace to end ${inr(pj.projected_end)} ahead.`
    : pj ? `${handled} On pace to end the cycle ${inr(-pj.projected_end)} short.` : handled;
  const note = ahead ? "you're doing fine" : calm ? "early days" : "let's look closer";
  const big = ahead ? Math.max(0, s.headroom) : s.verdict.amount;
  const label = ahead ? `free to spend till ${dShort(end)}` : "drawn from savings so far";
  const cards = st.cards.filter((c) => c.active || c.billed), unbilled = st.pending || [];
  const canClose = !st.closed && st.allBilled && S.period <= E.currentPeriod(d, today()) && d.transaction.some((t) => t.period === S.period);
  const step = (n, done, title, rows) => `<li class="v2-step${done ? " done" : ""}"><span class="v2-step-n">${done ? "✓" : n}</span><div class="v2-step-b"><div class="v2-step-t">${title}</div>${rows}</div></li>`;
  const accts = barAccounts(d).slice(0, 3);
  const rows = d.transaction.filter((t) => t.period === S.period && (V2S.acct === "all" || t.account_id === V2S.acct || t.to_account_id === V2S.acct))
    .sort((a, b) => (a.date || "").localeCompare(b.date || "")).slice(-8);
  html(`<div class="v2-home">
    <div id="setup-slot"></div>
    <div class="v2-strip">
      <section class="card v2-hero">
        <span class="v2-sticky">${note}</span>
        <div class="v2-hero-l">${hello} · ${label}</div>
        <div class="v2-hero-n"><span class="v2-big${!ahead && !calm ? " bad" : ""}" data-count="${big}">${inr(big)}</span><button type="button" class="link-btn" id="v2-how" aria-expanded="false">How?</button></div>
        <p class="v2-hero-s">${esc(sentence.trim() || "Add your first entry below to see this cycle take shape.")}</p>
        <div class="v2-prog"><div><span style="width:${Math.min(100, Math.round((day / total) * 100))}%"></span></div><small>day ${day} · ${Math.max(0, total - day)} to go</small></div>
        <div class="v2-how" id="v2-howbox" hidden>
          <div><span>Started with</span><b>${inr(s.opening)}</b></div><div><span>Came in</span><b>${inr(s.regular_inflow + s.oneoff_inflow)}</b></div>
          <div><span>Went out</span><b>${inr(s.monthly_expense + s.annual_expense)}</b></div><div><span>Invested</span><b>${inr(s.investments)}</b></div>
          <div><span>Now</span><b>${inr(s.closing)}</b></div></div>
      </section>
      <section class="card v2-close"><h2>Close the ${S.period === E.currentPeriod(d, today()) ? "cycle" : monthName(S.period).split(" ")[0]}</h2><ol>
        ${step(1, !due.length, due.length ? `Pay commitments <small>${paid.length} of ${s.commitments.length}</small>` : `<s>Pay ${paid.slice(0, 3).map((c) => esc(c.label)).join(", ") || "commitments"}</s>`,
          due.slice(0, 3).map((c) => `<div class="v2-todo"><span>${esc(c.label)} · ${inr(c.amount)}</span><button type="button" data-v2pay="${c.id}">Paid</button></div>`).join(""))}
        ${cards.length ? step(2, !unbilled.length, unbilled.length ? `Bill cards <small>${cards.length - unbilled.length} of ${cards.length}</small>` : "<s>Bill cards</s>",
          unbilled.slice(0, 3).map((c) => `<div class="v2-todo"><span>${esc(acctName(c.id))} · ${inr(c.computed)}</span><button type="button" data-v2bill="${c.id}">Do it</button></div>`).join("")) : ""}
        ${step(cards.length ? 3 : 2, st.closed, st.closed ? "<s>Closed</s>" : `Close ${monthName(S.period).split(" ")[0]}`, canClose ? `<div class="v2-todo"><span>Everything is in</span><button type="button" class="primary" id="v2-closebtn">Close</button></div>` : "")}
      </ol></section>
    </div>
    ${paid.length || due.length ? `<div class="v2-pills">${paid.length ? `<span class="v2-pl">Handled</span>${paid.slice(0, 5).map((c, i) => `<span class="v2-pill" style="background:${PASTELS[i % 5]}">✓ ${esc(c.label)} ${inr(c.amount)}</span>`).join("")}` : ""}
      ${due.length ? `<span class="v2-pl v2-pl2">Coming up</span>${due.slice(0, 4).map((c) => `<span class="v2-pill due">${c.day ? `${c.day} ${new Date(py, pm - 1, 1).toLocaleString("en-IN", { month: "short" })} · ` : ""}${esc(c.label)} ${inr(c.amount)}</span>`).join("")}` : ""}</div>` : ""}
    ${v2Win(d)}
    <section class="card v2-nb">
      <div class="v2-nb-head"><h2>Notebook</h2>
        <button type="button" class="v2-chip${V2S.acct === "all" ? " on" : ""}" data-v2acct="all">All accounts</button>
        ${accts.map((a) => `<button type="button" class="v2-chip${V2S.acct === a.id ? " on" : ""}" data-v2acct="${a.id}">${esc(a.data.name)}</button>`).join("")}
        <span class="spacer"></span><button type="button" class="link-btn" id="v2-fullnb">Open full notebook →</button></div>
      <div class="v2-rows">${rows.length ? rows.map((t) => v2Row(t)).join("") : `<p class="v2-empty"><span class="v2-hand">nothing noted yet this cycle</span><br>Try “groceries 640”, “rent 25000 on 1st” or “salary 85000”.</p>`}</div>
      ${v2Entry("v2-entry", "What did you spend on?  e.g. groceries 640 hdfc")}
    </section>
  </div>`);
  // first-run setup card (unchanged from v1) sits at the top when setup isn't finished
  try { const slot = $("#setup-slot"); mountSetup(); const su = document.getElementById("setup"); if (su && slot) slot.replaceWith(su); } catch (e) { /* ignore */ }
  if (settingsRec() && !settingsRec().data.feelings && !store.isDemo) v2Feelings();
  $("#v2-how").onclick = (e) => { const b = $("#v2-howbox"); b.hidden = !b.hidden; e.currentTarget.setAttribute("aria-expanded", String(!b.hidden)); };
  $$("[data-v2acct]").forEach((b) => (b.onclick = () => { V2S.acct = b.dataset.v2acct; v2Home(); }));
  $("#v2-fullnb").onclick = () => goTab("ledger");
  if ($("#v2-yearcard")) $("#v2-yearcard").onclick = v2YearCard;
  $$("[data-tx]").forEach((r) => (r.onclick = () => txSheet(r.dataset.tx)));
  wireEntry("v2-entry");
  $$("[data-v2pay]").forEach((b) => (b.onclick = async () => {
    const c = store.rows.get(b.dataset.v2pay).data, acct = c.account_id || (mainAccount() || {}).id;
    b.disabled = true;
    await store.save({ type: "transaction", period: S.period, data: { date: S.period + "-" + String(Math.min(c.day || 1, 28)).padStart(2, "0"), period: S.period, description: c.label, account_id: acct, direction: "out", category: c.category || "Other", nature: "recurring", amount: +c.amount, recurring_id: b.dataset.v2pay } });
    saves++; track("v2:pay"); v2Home();
  }));
  $$("[data-v2bill]").forEach((b) => (b.onclick = async () => {
    const c = E.monthStatus(db(), S.period).cards.find((x) => x.id === b.dataset.v2bill); if (!c) return;
    const v = prompt(`Amount on your ${acctName(c.id)} statement`, String(Math.round(c.computed)));
    if (v == null) return;
    const n = +String(v).replace(/[,\s₹]/g, ""); if (!Number.isFinite(n)) return;
    try { await markBilled(c.id, n); v2Home(); } catch (err) { showError(err); }
  }));
  const cb = $("#v2-closebtn");
  if (cb) cb.onclick = async () => {
    const next = E.shiftPeriod(S.period, 1);
    if (!confirm(`Close ${monthName(S.period)} and move to ${monthName(next)}?\n\nYou can still edit or reopen it later.`)) return;
    await saveClose(S.period, (x) => { x.closed = true; x.closed_at = new Date().toISOString(); });
    track("close:month"); S.period = next; render();
  };
}
/** "Quiet wins" (phone wireframe 2): small, guilt-free progress, plus the year card once feelings are picked. */
function v2Win(d) {
  const t = today(), wk = new Date(Date.parse(t + "T00:00:00Z") - 6 * 864e5).toISOString().slice(0, 10);
  const days = new Set(d.transaction.filter((x) => x.date >= wk && x.date <= t).map((x) => x.date)).size;
  const cat = (p) => E.summarize(d, p).by_category.Food || 0;
  const prev = cat(E.shiftPeriod(S.period, -1)), now = cat(S.period);
  const food = prev && now && now < prev ? "Food spends are lower than last month." : days ? "Every note makes the picture clearer." : "Note one spend today to get started.";
  const feel = (settingsRec()?.data.feelings || []).length;
  return `<div class="v2-win"><svg width="36" height="36" viewBox="0 0 26 26" aria-hidden="true"><path d="M2.5 21L10 9l4 6 2.5-3.5L23.5 21z" fill="#9DB08C" stroke="#5F6E52" stroke-width="1.3" stroke-linejoin="round"/><path d="M10 9l1.8 2.9-1.8 1-1.8-1z" fill="#fff"/><path d="M16.5 11.5V4.5" stroke="#8A5A3C" stroke-width="1.2"/><path d="M16.5 4.5l4 1.5-4 1.5z" fill="#E8907A"/></svg>
    <div><b>${days} day${days === 1 ? "" : "s"} noted this week</b><span>${food}</span></div>
    ${feel ? `<button type="button" class="v2-yc-btn" id="v2-yearcard">Your ${v2CardYear()} card</button>` : ""}</div>`;
}
const v2CardYear = () => { const n = new Date(); return n.getMonth() === 11 ? n.getFullYear() + 1 : n.getFullYear(); };
const CARD_LINES = { bills: ["no surprise bills", "#F6D9C8"], spend: ["knowing what's free to spend", "#F5E6B8"], savings: ["a cushion I don't touch", "#D6E6EE"], goal: ["saving for something", "#DCE5D0"], see: ["seeing where it goes", "#E3DBF0"] };
/** Phone wireframe 3: the shareable year card, drawn on a canvas and downloaded as a PNG. No amounts, no account data. */
function v2YearCard() {
  const picks = (settingsRec()?.data.feelings || []).filter((k) => CARD_LINES[k]);
  const lines = picks.length ? picks : ["bills", "spend"];
  const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d"), sans = getComputedStyle(document.documentElement).getPropertyValue("--font") || "sans-serif", hand = getComputedStyle(document.documentElement).getPropertyValue("--hand") || "cursive";
  const rr = (X, Y, w, h, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
  x.fillStyle = "#F6F0E7"; x.fillRect(0, 0, W, H);
  x.font = `900 232px ${sans}`; x.textBaseline = "alphabetic";
  for (const [dy, col] of [[16, "#7A5640"], [8, "#8C6449"], [0, "#A47A5E"]]) { x.fillStyle = col; x.fillText(String(v2CardYear()), 88, 330 + dy - 16); }
  x.save(); x.translate(720, 230); x.rotate(-0.07); x.fillStyle = "#FFFBF5"; x.shadowColor = "rgba(107,79,63,.18)"; x.shadowBlur = 18; rr(0, 0, 300, 120, 12); x.fill(); x.shadowBlur = 0;
  x.fillStyle = "#6B4F3F"; x.font = `600 46px ${hand}`; x.fillText("my money,", 24, 52); x.fillText("minus the worry", 24, 100); x.restore();
  let y = 470;
  x.font = `700 44px ${sans}`;
  for (const k of lines) {
    const [txt, col] = CARD_LINES[k], w = x.measureText(txt).width + 72;
    x.fillStyle = col; rr(88, y, w, 92, 46); x.fill();
    x.fillStyle = "#4A3B32"; x.fillText(txt, 124, y + 61); y += 124;
  }
  x.fillStyle = "#6B4F3F"; x.font = `600 60px ${hand}`; x.fillText("a little clearer", 88, H - 170); x.fillText("every month.", 88, H - 104);
  x.save(); x.translate(W - 330, H - 150); x.rotate(-0.035); x.fillStyle = "#E3DBF0"; rr(0, 0, 250, 64, 18); x.fill(); x.fillStyle = "#4A3B32"; x.font = `800 32px ${sans}`; x.fillText("plannedout.in", 22, 43); x.restore();
  const url = c.toDataURL("image/png");
  const back = document.createElement("div"); back.className = "v2-modal-back";
  back.innerHTML = `<div class="v2-modal card" role="dialog" aria-modal="true" aria-label="Your year card"><button type="button" class="v2-x" aria-label="Close">✕</button>
    <h2>Your ${v2CardYear()} card</h2><p class="v2-muted">Made from what you picked. No amounts or account details are on it.</p>
    <img src="${url}" alt="Year card: ${lines.map((k) => CARD_LINES[k][0]).join(", ")}">
    <p class="row"><a class="v2-dl" href="${url}" download="plannedout-${v2CardYear()}.png">Download image</a><button type="button" class="link-btn" id="v2-yc-close">Close</button></p></div>`;
  document.body.appendChild(back);
  const close = () => { back.remove(); document.removeEventListener("keydown", key); };
  const key = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", key);
  back.onclick = (e) => { if (e.target === back) close(); };
  back.querySelector(".v2-x").onclick = close; back.querySelector("#v2-yc-close").onclick = close;
  back.querySelector(".v2-dl").onclick = () => track("v2:yearcard");
}
function v2Feelings() {
  const set = settingsRec(), box = document.createElement("section");
  box.className = "card v2-feel";
  const picked = new Set();
  const draw = () => {
    box.innerHTML = `<span class="v2-hand">hey, welcome in</span><h2>What would make money feel calmer for you?</h2><p class="muted">Pick up to 3. We'll set things up around them.</p>
      <div class="v2-feel-grid">${FEELINGS.map(([k, t, sub], i) => `<button type="button" data-feel="${k}" aria-pressed="${picked.has(k)}" class="${picked.has(k) ? "on" : ""}" style="--t:${PASTELS[i % 5]}"><strong>${t}</strong><span>${sub}</span></button>`).join("")}</div>
      <p class="row"><button type="button" class="primary" id="feel-go">${picked.size ? `Continue with ${picked.size} picked` : "Continue"}</button><button type="button" class="link-btn" id="feel-skip">Skip for now</button></p>`;
    box.querySelectorAll("[data-feel]").forEach((b) => (b.onclick = () => { const k = b.dataset.feel; if (picked.has(k)) picked.delete(k); else if (picked.size < 3) picked.add(k); draw(); }));
    const save = async (list) => {
      try { await store.save({ id: set.id, type: "settings", data: { ...settingsRec().data, feelings: list } }); } catch (e) { /* ignore */ }
      track("feel:" + (list.join("+") || "skip")); box.remove();
      if (list.includes("see")) $("#v2-entry")?.focus();
    };
    box.querySelector("#feel-go").onclick = () => save([...picked]);
    box.querySelector("#feel-skip").onclick = () => save([]);
  };
  draw();
  root.querySelector(".v2-home").prepend(box);
}

// ---------- Notebook ----------
function v2Periods() {
  if (V2S.nbScope === "quarter") return [E.shiftPeriod(S.period, -2), E.shiftPeriod(S.period, -1), S.period];
  if (V2S.nbScope === "year") { const y = S.period.slice(0, 4); return Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`); }
  return [S.period];
}
function v2Notebook() {
  root.dataset.view = "ledger";
  const d = db(), ps = new Set(v2Periods()), q = V2S.q.toLowerCase();
  const all = d.transaction.filter((t) => ps.has(t.period));
  const list = all.filter((t) => (V2S.acct === "all" || t.account_id === V2S.acct || t.to_account_id === V2S.acct)
    && (!V2S.cat || (t.category || "Other") === V2S.cat) && (!V2S.kind || txKind(t) === V2S.kind)
    && (!q || `${t.description} ${t.category} ${acctName(t.account_id)} ${t.amount}`.toLowerCase().includes(q)))
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  for (const id of [...V2S.sel]) if (!list.some((t) => t.id === id)) V2S.sel.delete(id);
  const days = new Map(); for (const t of list) { if (!days.has(t.date)) days.set(t.date, []); days.get(t.date).push(t); }
  const dayTotal = (ts) => { const i = ts.filter((t) => t.direction === "in").reduce((x, t) => x + +t.amount, 0), o = ts.filter((t) => t.direction === "out").reduce((x, t) => x + +t.amount, 0); return [i ? `In ${inr(i)}` : "", o ? `Out ${inr(o)}` : ""].filter(Boolean).join(" · "); };
  const sums = [...ps].map((p) => E.summarize(d, p));
  const tot = (k) => sums.reduce((x, s) => x + (s[k] || 0), 0);
  const accts = store.ofType("account").filter((a) => !a.data.closed_from || a.data.closed_from > S.period).map((a) => ({ id: a.id, name: a.data.name }));
  const cats = [...new Set(all.map((t) => t.category || "Other"))].sort();
  const kinds = ["Regular", "Commitment", "Yearly", "One-off", "Investment", "Income", "Transfer"];
  const opt = (arr, cur, none) => `<option value="">${none}</option>` + arr.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`).join("");
  const selTotal = list.filter((t) => V2S.sel.has(t.id)).reduce((x, t) => x + (+t.amount || 0), 0);
  html(`<div class="v2-notebook">
    <div class="v2-toolbar">
      <h1>Notebook</h1>
      <div class="v2-seg" role="group" aria-label="Period">${[["cycle", "This cycle"], ["quarter", "Quarter"], ["year", "Year"]].map(([k, l]) => `<button type="button" data-scope="${k}" class="${V2S.nbScope === k ? "on" : ""}" aria-pressed="${V2S.nbScope === k}">${l}</button>`).join("")}</div>
      <select id="nb-acct" class="v2-sel" aria-label="Account">${opt(accts.map((a) => [a.id, a.name]), V2S.acct === "all" ? "" : V2S.acct, "All accounts")}</select>
      <select id="nb-cat" class="v2-sel" aria-label="Category">${opt(cats.map((c) => [c, c]), V2S.cat, "Category")}</select>
      <select id="nb-kind" class="v2-sel" aria-label="Kind">${opt(kinds.map((k) => [k, k]), V2S.kind, "Kind")}</select>
      <input id="nb-q" class="v2-search" type="search" placeholder="Search notes…" value="${esc(V2S.q)}" aria-label="Search">
      <span class="spacer"></span>
      <div class="v2-menu-wrap"><button type="button" class="primary v2-new" id="nb-new" aria-haspopup="menu" aria-expanded="false">＋ New ▾</button>
        <div class="v2-menu" id="nb-menu" role="menu" hidden>
          <button type="button" role="menuitem" data-new="row">New row</button><button type="button" role="menuitem" data-new="paste">Paste from Excel</button>
          <button type="button" role="menuitem" data-new="import">Import file (.xlsx, .csv)</button><button type="button" role="menuitem" data-new="bill">Mark card billed</button></div></div>
    </div>
    ${V2S.sel.size ? `<div class="v2-bulk"><b>${V2S.sel.size} selected · ${inr(selTotal)}</b>
      <select id="bk-cat" aria-label="Set category"><option value="">Set category ▾</option>${E.CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join("")}</select>
      <select id="bk-kind" aria-label="Set kind"><option value="">Set kind ▾</option>${NATURE_LABELS.filter(([k]) => !k.startsWith("income")).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>
      <select id="bk-acct" aria-label="Move to account"><option value="">Move to account ▾</option>${accts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join("")}</select>
      <span class="spacer"></span><button type="button" id="bk-clear" class="v2-bulk-x">Clear</button><button type="button" id="bk-del" class="v2-bulk-del">Delete</button></div>` : ""}
    <section class="card v2-nbtable">
      <div class="v2-row v2-head"><span></span><span>Date</span><span>Note</span><span>Account</span><span>Category</span><span>Kind</span><span class="v2-c-amt">Amount</span></div>
      <div class="v2-nbbody">${days.size ? [...days].map(([day, ts]) => `<div class="v2-day"><span>${esc(dLong(day))}</span><small>${dayTotal(ts)}</small></div>${ts.map((t) => v2Row(t, { check: true, kind: true, sel: V2S.sel.has(t.id) })).join("")}`).join("")
        : `<p class="v2-empty"><span class="v2-hand">a fresh page</span><br>${q || V2S.cat || V2S.kind || V2S.acct !== "all" ? "Nothing matches these filters." : "Type your first entry below."}</p>`}</div>
      ${v2Entry("nb-entry", "Type a note and amount… e.g. petrol 1800 hdfc")}
      <div class="v2-totals"><span>${V2S.acct === "all" ? "All accounts" : esc(acctName(V2S.acct))}</span>
        <span>Started with <b>${inr(sums[0] ? sums[0].opening : 0)}</b></span><span>In <b class="good">${inr(tot("regular_inflow") + tot("oneoff_inflow"))}</b></span>
        <span>Out <b>${inr(tot("monthly_expense") + tot("annual_expense"))}</b></span><span>Invested <b>${inr(tot("investments"))}</b></span><span>Now <b>${inr(sums.length ? sums[sums.length - 1].closing : 0)}</b></span></div>
    </section></div>`);
  $$("[data-scope]").forEach((b) => (b.onclick = () => { V2S.nbScope = b.dataset.scope; v2Notebook(); }));
  $("#nb-acct").onchange = (e) => { V2S.acct = e.target.value || "all"; v2Notebook(); };
  $("#nb-cat").onchange = (e) => { V2S.cat = e.target.value; v2Notebook(); };
  $("#nb-kind").onchange = (e) => { V2S.kind = e.target.value; v2Notebook(); };
  let qt; $("#nb-q").oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { V2S.q = e.target.value; v2Notebook(); const i = $("#nb-q"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  const menu = $("#nb-menu"), nb = $("#nb-new");
  nb.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; nb.setAttribute("aria-expanded", String(!menu.hidden)); };
  document.addEventListener("click", () => { if (menu.isConnected) menu.hidden = true; }, { once: true });
  menu.querySelectorAll("[data-new]").forEach((b) => (b.onclick = () => {
    menu.hidden = true;
    const k = b.dataset.new;
    if (k === "row") return txSheet(null, V2S.acct !== "all" ? V2S.acct : (mainAccount() || {}).id);
    if (k === "paste" || k === "import") return openImportModal();
    if (k === "bill") {
      const cs = E.monthStatus(db(), S.period).pending || [];
      if (!cs.length) { alert("Every card is already billed for this cycle."); return; }
      const pick = cs.length === 1 ? cs[0] : cs[(+prompt(cs.map((c, i) => `${i + 1}. ${acctName(c.id)} · ${inr(c.computed)}`).join("\n") + "\n\nWhich card? (number)", "1") || 1) - 1];
      if (!pick) return;
      const v = prompt(`Amount on your ${acctName(pick.id)} statement`, String(Math.round(pick.computed)));
      if (v == null) return;
      markBilled(pick.id, +String(v).replace(/[,\s₹]/g, "")).then(() => v2Notebook()).catch(showError);
    }
  }));
  $$("[data-sel]").forEach((c) => (c.onclick = (e) => { e.stopPropagation(); if (c.checked) V2S.sel.add(c.dataset.sel); else V2S.sel.delete(c.dataset.sel); v2Notebook(); }));
  $$(".v2-check").forEach((l) => l.addEventListener("click", (e) => e.stopPropagation()));
  $$("[data-tx]").forEach((r) => (r.onclick = () => txSheet(r.dataset.tx)));
  wireEntry("nb-entry");
  const bulk = async (patch) => {
    const recs = [...V2S.sel].map((id) => store.rows.get(id)).filter(Boolean);
    try { await store.save(recs.map((r) => ({ id: r.id, type: "transaction", period: r.data.period || r.period, data: { ...r.data, ...patch } }))); saves++; track("v2:bulk"); } catch (e) { showError(e); }
    v2Notebook();
  };
  if ($("#bk-cat")) {
    $("#bk-cat").onchange = (e) => e.target.value && bulk({ category: e.target.value });
    $("#bk-kind").onchange = (e) => e.target.value && bulk({ nature: e.target.value });
    $("#bk-acct").onchange = (e) => e.target.value && bulk({ account_id: e.target.value });
    $("#bk-clear").onclick = () => { V2S.sel.clear(); v2Notebook(); };
    $("#bk-del").onclick = async () => {
      if (!confirm(`Delete ${V2S.sel.size} row${V2S.sel.size > 1 ? "s" : ""}? This can't be undone.`)) return;
      try { await store.save([...V2S.sel].map((id) => ({ id, type: "transaction", deleted: true }))); saves++; } catch (e) { showError(e); }
      V2S.sel.clear(); v2Notebook();
    };
  }
}

// ---------- Review ----------
function v2Review() {
  root.dataset.view = "review";
  const d = db(), y = S.period.slice(0, 4), cur = E.currentPeriod(d, today());
  const ps = V2S.rvScope === "year" ? Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`).filter((p) => p <= cur)
    : V2S.rvScope === "cycle" ? [S.period] : Array.from({ length: V2S.rvScope === "3m" ? 3 : 6 }, (_, i) => E.shiftPeriod(S.period, -i)).reverse();
  const chartPs = V2S.rvScope === "year" ? Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`) : Array.from({ length: Math.max(6, ps.length) }, (_, i) => E.shiftPeriod(S.period, -i)).reverse();
  const sr = N.savingsRate(d, ps), split = N.natureSplit(d, ps), trends = N.categoryTrends(d, S.period).filter((t) => t.before != null).slice(0, 4);
  const merchants = N.topMerchants(d, ps, 3), rw = E.runway(d, S.period);
  const bars = N.savingsRate(d, chartPs).rows, max = Math.max(1, ...bars.map((r) => Math.max(r.income, r.spend)));
  const scopeName = V2S.rvScope === "year" ? y : V2S.rvScope === "cycle" ? monthName(S.period) : `the last ${V2S.rvScope === "3m" ? 3 : 6} months`;
  const up = trends.filter((t) => t.flag === "up").sort((a, b) => b.diff - a.diff)[0], down = trends.filter((t) => t.flag === "down").sort((a, b) => a.diff - b.diff)[0];
  const kept = sr.saved >= 0;
  const line1 = sr.income ? `${scopeName} in a sentence: you ${kept ? "kept" : "spent"} ${inr(Math.abs(sr.saved))}${kept && sr.rate != null ? `, about ${sr.rate}% of what came in` : " more than came in"}.` : `${scopeName}: add income to see how much you keep.`;
  const line2 = [up ? `${up.category} is up ${inr(up.diff)} a month.` : "", down ? `${down.category} is down ${inr(-down.diff)} a month.` : "", !up && !down ? "Spending is steady across categories." : ""].join(" ").trim();
  const sticky = !sr.income ? "just getting started" : sr.rate >= 20 ? "a steady stretch" : sr.rate >= 0 ? "room to breathe" : "worth a closer look";
  const G = ["#F6D9C8", "#DCE5D0", "#E3DBF0", "#F5E6B8", "#D6E6EE"];
  html(`<div class="v2-review">
    <div class="v2-toolbar"><h1>Review</h1>
      <div class="v2-seg" role="group" aria-label="Scope">${[["cycle", "Cycle"], ["3m", "3 months"], ["6m", "6 months"], ["year", "Year"]].map(([k, l]) => `<button type="button" data-rv="${k}" class="${V2S.rvScope === k ? "on" : ""}" aria-pressed="${V2S.rvScope === k}">${l}</button>`).join("")}</div>
      <span class="v2-muted">${esc(V2S.rvScope === "year" ? y : monthName(S.period))}</span><span class="spacer"></span>
      <button type="button" class="v2-ghost" id="rv-older">More analysis ▾</button></div>
    <section class="card v2-sentence"><svg width="44" height="44" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="6" fill="#F2C46B" stroke="#8A5A3C" stroke-width="1.3"/><g stroke="#8A5A3C" stroke-width="1.5" stroke-linecap="round"><path d="M13 2.5v3M13 20.5v3M2.5 13h3M20.5 13h3M5.6 5.6l2 2M18.4 18.4l2 2M20.4 5.6l-2 2M7.6 18.4l-2 2"/></g></svg>
      <div><div class="v2-s1">${esc(line1)}</div><div class="v2-s2">${esc(line2)}</div></div><span class="v2-hand v2-s-note">${sticky}</span></section>
    <div class="v2-rgrid">
      <section class="card v2-r7"><div class="v2-ch"><h2>In vs out, same scale</h2><small>click a month to open it in Notebook</small></div>
        <div class="v2-bars">${bars.map((r) => `<button type="button" class="v2-bar" data-month="${r.period}" title="${esc(monthName(r.period))}: in ${inr(r.income)}, out ${inr(r.spend)}">
          <span style="height:${(r.income / max) * 100}%" class="i"></span><span style="height:${(r.spend / max) * 100}%" class="o"></span></button>`).join("")}</div>
        <div class="v2-barl">${bars.map((r) => `<span>${new Date(r.period + "-01T00:00").toLocaleString("en-IN", { month: "short" })[0]}</span>`).join("")}</div>
        <div class="v2-legend"><span><i class="i"></i> Came in</span><span><i class="o"></i> Went out</span></div></section>
      <section class="card v2-r5"><h2>Where it goes</h2>
        <div class="v2-stack">${split.groups.filter((g) => g.pct > 0).map((g, i) => `<span style="width:${g.pct}%;background:${G[i % 5]}"></span>`).join("") || '<span style="width:100%;background:var(--surface-2)"></span>'}</div>
        <div class="v2-split">${split.groups.map((g, i) => `<div><span><i style="background:${G[i % 5]}"></i>${esc(g.label)}</span><b>${g.pct}%</b></div>`).join("")}</div>
        <div class="v2-two"><div><small>Savings would last</small><b>${rw.burn > 0 && rw.savings > 0 ? `${rw.months} months` : rw.savings > 0 ? "not drawing down" : "—"}</b></div><div><small>Kept</small><b>${sr.rate != null ? sr.rate + "%" : "—"}</b></div></div></section>
      <section class="card v2-r4"><h2>Categories over time</h2>${trends.length ? trends.map((t) => `<div class="v2-kv"><span>${esc(t.category)}</span><span class="${t.flag === "up" ? "up" : t.flag === "down" ? "down" : ""}">${t.flag === "up" ? `up ${inr(t.diff)} a month` : t.flag === "down" ? `down ${inr(-t.diff)} a month` : "steady"}</span></div>`).join("") : '<p class="v2-muted">Needs a few months of entries.</p>'}</section>
      <section class="card v2-r4"><h2>Where you spend most often</h2>${merchants.length ? merchants.map((m, i) => `<div class="v2-merch"><span>${esc(m.label)}</span><div><i style="width:${(m.count / merchants[0].count) * 100}%;background:${G[(i + 1) % 5]}"></i></div><small>${m.count} times</small></div>`).join("") : '<p class="v2-muted">Nothing yet.</p>'}</section>
      <section class="card v2-r4 v2-pinned"><h2>Pinned from chat</h2><div id="rv-pins"></div></section>
    </div></div>`);
  $$("[data-rv]").forEach((b) => (b.onclick = () => { V2S.rvScope = b.dataset.rv; v2Review(); }));
  $$("[data-month]").forEach((b) => (b.onclick = () => { S.period = b.dataset.month; V2S.nbScope = "cycle"; goTab("ledger"); }));
  $("#rv-older").onclick = () => { S.sub = { ...S.sub, review: "insights" }; V2S.older = true; viewInsights(); };
  const pins = $("#rv-pins");
  if (pinsList().length) mountPins(pins, { max: 1, period: S.period, rows: 4 });
  else pins.innerHTML = `<p class="v2-muted">Ask the assistant something like “food vs last month”, then pin the answer here.</p>`;
}

// ================= Sheets (loaded on demand; see static/js/sheets/) =================
let SHEETS = null;
async function viewSheets() {
  root.dataset.view = "sheets";
  if (!SHEETS) html(`<div class="skel" aria-busy="true"><span class="sr-only">Loading Sheets…</span><i class="s-hero"></i><i class="s-row"></i><i class="s-row"></i></div>`);
  try { SHEETS = SHEETS || await import("./sheets/index.js"); }
  catch (e) { html(`<p class="error">Couldn't load Sheets. Check your connection and reload.</p>`); return; }
  if (S.tab !== "sheets") return;
  SHEETS.mountSheets(root, { store, ent: ENT, track, readXlsx, api, signedIn: !!ENT.signed_in && !store.isDemo && !noAccount() });
}

/** Phones: tables of records (one row per category, item…) become stacked rows — name and first figure, then the
 *  other columns with their labels. Tables with a column per month keep scrolling sideways, with a fade at the edge. */
function phoneTables(scope) {
  scope.querySelectorAll(".yt-wrap").forEach((wrap) => {
    const t = wrap.querySelector("table"); if (!t || wrap.dataset.pt) return;
    wrap.dataset.pt = "1";
    const heads = [...t.querySelectorAll("thead th")].map((th) => th.textContent.trim());
    const monthCols = !t.classList.contains("ins-t") || /^(month|year|date|)$/i.test(heads[0] || "");
    if (!monthCols) {
      t.classList.add("yt-stack");
      t.querySelectorAll("tbody tr, tfoot tr").forEach((tr) => [...tr.children].forEach((cell, i) => { if (i > 0 && heads[i]) cell.dataset.label = heads[i]; }));
      return;
    }
    const edge = () => {
      wrap.classList.toggle("yt-more-r", wrap.scrollLeft + wrap.clientWidth < wrap.scrollWidth - 4);
      wrap.classList.toggle("yt-more-l", wrap.scrollLeft > 4);
    };
    wrap.addEventListener("scroll", edge, { passive: true });
    requestAnimationFrame(edge);
  });
}

// ================= pins (answers pinned from the assistant) =================
const pinsList = () => settingsRec()?.data.pins || [];
async function removePin(id) {
  await store.save({ id: settingsRec().id, type: "settings", data: { ...settingsRec().data, pins: pinsList().filter((p) => p.id !== id) } });
  render();
}
async function markPinViewed(ids) {
  const s = settingsRec(); if (!s) return;
  const nowIso = new Date().toISOString();
  const pins = (s.data.pins || []).map((p) => (ids.includes(p.id) ? { ...p, last_viewed_at: nowIso } : p));
  await store.save({ id: s.id, type: "settings", data: { ...s.data, pins } }).catch(() => {});
}
/** Pinned answers as small cards, each re-run for the month in view. */
function mountPins(host, { max = 99, period, rows = 6 } = {}) {
  const pins = pinsList().slice(0, max);
  if (!host || !pins.length) { if (host) host.hidden = true; return; }
  host.hidden = false;
  const staleMs = 60 * 86400e3;
  host.innerHTML = pins.map((p) => {
    const stale = p.last_viewed_at && (Date.now() - new Date(p.last_viewed_at).getTime() > staleMs);
    return `<div class="pin-card" data-pid="${p.id}">
      <div class="pin-head"><strong>${esc(p.title)}</strong><span class="spacer"></span>
        ${stale ? `<button type="button" class="link small" data-unpin="${p.id}" title="Not viewed in 60+ days">Remove unused?</button>` : ""}
        <button type="button" class="pin-x" data-unpin="${p.id}" title="Unpin" aria-label="Unpin ${esc(p.title)}">✕</button></div>
      <div class="pin-body muted">…</div><small class="pin-src">“${esc(p.cmd)}”</small></div>`;
  }).join("");
  host.querySelectorAll("[data-unpin]").forEach((b) => (b.onclick = () => removePin(b.dataset.unpin)));
  markPinViewed(pins.map((p) => p.id));
  for (const p of pins) {
    const body = host.querySelector(`[data-pid="${p.id}"] .pin-body`);
    runPinned(p.cmd, period).then((r) => {
      if (!r || r.err) { body.textContent = r?.text || "This question no longer works. Unpin it or ask again."; return; }
      const t = r.table;
      body.classList.remove("muted");
      body.innerHTML = `${r.text ? `<p class="pin-text">${esc(r.text)}</p>` : ""}${t && t.rows.length ? `<table class="msg-table"><tbody>${t.rows.slice(0, rows).map(([l, v]) => `<tr><td>${esc(l)}</td><td class="num">${esc(v)}</td></tr>`).join("")}</tbody>${t.total ? `<tfoot><tr><td>${esc(t.total[0])}</td><td class="num">${esc(t.total[1])}</td></tr></tfoot>` : ""}</table>${t.rows.length > rows ? `<small class="muted">+${t.rows.length - rows} more</small>` : ""}` : ""}${r.chart ? '<div class="msg-chart"></div>' : ""}`;
      if (r.chart) try { r.chart(body.querySelector(".msg-chart")); } catch (e) { /* ignore */ }
    }).catch(() => { body.textContent = "Couldn't work this out."; });
  }
}

// ================= destinations =================
function viewHome() {
  root.dataset.view = "home";
  viewMonth();
  $("#cats").hidden = true;
  const host = document.createElement("div");
  host.className = isPhone() ? "pins pins-home pins-chip-row" : "pins pins-home";
  host.setAttribute("aria-label", "Pinned answers");
  $("#summary").after(host);
  mountSetup();
  // Nothing entered yet: pinned answers would all say "no data". Show how to add the first entry instead.
  const su = setupInfo();
  if (su && su.su.state !== "done" && !store.ofType("transaction").length) { firstEntryCard(host); return; }
  mountPins(host, { max: 3, period: S.period, rows: 3 });
  if (!pinsList().length && !settingsRec().data.pins_intro_done) pinsIntro(host);
  if (isPhone()) {
    const askBar = document.createElement("button");
    askBar.type = "button";
    askBar.className = "m-ask-bar";
    askBar.innerHTML = `<span>${CHAT_ICON} Ask about your money…</span><span aria-hidden="true">›</span>`;
    askBar.onclick = () => openChat({ accountId: viewAccount(), mode: "ask", focus: true });
    host.after(askBar);
  }
}
function firstEntryCard(host) {
  host.className = "card first-entry";
  host.removeAttribute("aria-label");
  const EX = ["groceries 1240 today", "rent 25000 on 5th", "salary 85000 on 1st", "swiggy 450 yesterday"];
  host.innerHTML = `<h2 style="margin:0 0 4px">Add your first expense</h2>
    <p class="muted" style="margin:0 0 10px">Type it the way you'd say it. Your pinned answers (free to spend, did I save, where money goes) fill in from here.</p>
    <div class="msg-chips">${EX.map((x) => `<button type="button" class="chat-chip" data-fe="${esc(x)}">${esc(x)}</button>`).join("")}</div>
    <p style="margin:10px 0 0"><button type="button" class="primary" id="fe-go">Add an entry</button> <button type="button" class="link-btn" id="fe-grid">or type into the sheet</button></p>`;
  host.querySelector("#fe-go").onclick = () => focusFirstEntry();
  host.querySelector("#fe-grid").onclick = () => goTab("ledger");
  host.querySelectorAll("[data-fe]").forEach((b) => (b.onclick = () => { track("setup:example"); focusFirstEntry(); prefillChat(b.dataset.fe); }));
}
// First visit: ask what to keep on Home, and pin those questions. Never blocks; ✕ dismisses for good.
const STARTER_PINS = [["Where my money goes", "totals by category"], ["Spending trend", "spend trend"], ["What's left to pay", "what's left to pay"], ["Savings rate", "savings rate"], ["How long savings last", "runway"]];
function pinsIntro(after) {
  const box = document.createElement("div");
  box.className = "card pins-intro";
  box.innerHTML = `<div class="row"><strong>What do you want to see every time you open PlannedOut?</strong><span class="spacer"></span><button type="button" class="pin-x" id="pi-x" aria-label="Not now">✕</button></div>
    <p class="muted small" style="margin:4px 0 8px">Pick up to three. They stay on Home and update each month. You can pin any other answer from the assistant later.</p>
    <div class="msg-chips">${STARTER_PINS.map(([l, c], i) => `<button type="button" class="chat-chip" data-sp="${i}" aria-pressed="false">${esc(l)}</button>`).join("")}</div>
    <p style="margin:10px 0 0"><button type="button" class="primary" id="pi-go" disabled>Add to Home</button></p>`;
  after.after(box);
  const picked = new Set(), go = box.querySelector("#pi-go");
  box.querySelectorAll("[data-sp]").forEach((b) => (b.onclick = () => {
    const i = +b.dataset.sp;
    if (picked.has(i)) picked.delete(i); else if (picked.size < 3) picked.add(i);
    box.querySelectorAll("[data-sp]").forEach((x) => { const on = picked.has(+x.dataset.sp); x.classList.toggle("on", on); x.setAttribute("aria-pressed", on); });
    go.disabled = !picked.size;
  }));
  const finish = async (pins) => {
    const d = settingsRec().data;
    await store.save({ id: settingsRec().id, type: "settings", data: { ...d, pins_intro_done: true, pins: [...(d.pins || []), ...pins] } });
    render();
  };
  box.querySelector("#pi-x").onclick = () => { track("pin:intro-skip"); finish([]); };
  go.onclick = () => { track("pin:intro-" + picked.size); finish([...picked].map((i) => ({ id: Math.random().toString(36).slice(2, 9), cmd: STARTER_PINS[i][1], title: STARTER_PINS[i][0] }))); };
}
// ---- v2 Home: a calm greeting, what's already handled, what's coming up, and (once) "how should money feel?".
const FEELINGS = [["bills", "No surprise bills", "Rent, EMIs, yearly bills ahead"], ["spend", "Know what I can spend", "One clear number till payday"],
  ["savings", "Stop dipping into savings", "Keep my cushion untouched"], ["goal", "Save for something", "A trip, a gadget, a fund"], ["see", "Just see where it goes", "Start noting, no setup"]];
function viewLedger() { root.dataset.view = "ledger"; viewMonth(); $("#summary").hidden = true; }
/** A row of sub-view buttons at the top of a destination. */
function subNav(tab, items, cur) {
  const el = document.createElement("div");
  el.className = "seg subnav"; el.setAttribute("role", "group"); el.setAttribute("aria-label", "View");
  el.innerHTML = items.map(([k, l]) => `<button type="button" data-sub="${k}" class="${k === cur ? "on" : ""}" aria-pressed="${k === cur}">${l}</button>`).join("");
  root.prepend(el);
  el.querySelectorAll("[data-sub]").forEach((b) => (b.onclick = () => { S.sub = { ...S.sub, [tab]: b.dataset.sub }; track(`sub:${tab}:${b.dataset.sub}`); render(); }));
}
function viewReview() {
  root.dataset.view = "review";
  viewInsights();
}
function viewPlanHub() {
  root.dataset.view = "plan";
  const cur = (S.sub && S.sub.plan) || "plan";
  if (cur === "savings") viewSavings();
  else if (cur === "annual") viewAnnualPlan();
  else viewPlan();
  subNav("plan", [["plan", "Commitments & recurring"], ["annual", "Annual items"], ["savings", "Projection & checkpoints"]], cur);
}

const accountOptions = (filter = () => true) => store.ofType("account").filter((a) => filter(a.data)).map((a) => [a.id, a.data.name]);
const opts = (arr) => arr.map((x) => [x, x]);
const NATURE_LABELS = [["variable", "Day to day"], ["recurring", "Monthly fixed"], ["annual", "Annual"], ["oneoff", "One-off"], ["emergency", "Emergency"], ["investment", "Investment"], ["income", "Regular income"], ["income_oneoff", "One-off income"]];
const rowsOf = (type, filter = () => true) => store.ofType(type).filter((r) => filter(r.data)).map((r) => ({ id: r.id, ...r.data }));
const saveRec = (type) => async (id, data) => (await store.save({ id: id || undefined, type, period: data.period || "", data }))[0];
const removeRec = async (id) => { await store.remove(id); };

// Learn descriptions from every transaction; rebuilt only when data changes.
let suggestCache = null, suggestKey = "";
const suggest = {
  get() {
    const key = store.rows.size + ":" + store.lastSync + ":" + saves;
    if (key !== suggestKey) { suggestCache = buildSuggest(store.ofType("transaction").map((r) => r.data)); suggestKey = key; }
    return suggestCache;
  },
  complete: (p) => suggest.get().complete(p),
  list: (p, n) => suggest.get().list(p, n),
  infer: (d) => suggest.get().infer(d),
};
let saves = 0;

const SHORTCUTS = `<p class="xl-help">Type to replace a cell · <kbd>F2</kbd> edit · <kbd>Enter</kbd>/<kbd>Tab</kbd>/arrows move · <kbd>Enter</kbd> on ✕ deletes the row ·
  <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo · <kbd>Ctrl</kbd>+<kbd>C</kbd>/<kbd>V</kbd> copy &amp; paste (from Excel too) · <kbd>Ctrl</kbd>+<kbd>D</kbd> fill down ·
  <kbd>Ctrl</kbd>+<kbd>;</kbd> today · <kbd>Del</kbd> clear · <kbd>Alt</kbd>+<kbd>↓</kbd> open list · amounts accept <kbd>=120+340</kbd></p>`;

// ================= account icons =================
// Generic line icons per account type (drawn here, no external images).
const ICONS = {
  bank: '<path d="M3 10h18L12 4 3 10Zm2 0v7m4-7v7m6-7v7m4-7v7M3 20h18"/>',
  card: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h4"/>',
  cash: '<rect x="3" y="7" width="18" height="10" rx="1.5"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4m12-4v4"/>',
  savings: '<path d="M5 11a7 6 0 0 1 13-2h2v4l-2 1-1 3h-3v-2H9v2H6l-1-3a5 5 0 0 1 0-3Z"/><circle cx="15" cy="10.5" r=".6"/><path d="M10 6.5h3"/>',
  investment: '<path d="M4 19h16M6 15l4-4 3 3 5-6m0 0h-4m4 0v4"/>',
  long_term: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v2"/>',
  receivable: '<path d="M4 12h12m0 0-4-4m4 4-4 4M20 5v14"/>',
};
// Banks recognised from the account name. Shown as a neutral text badge — we don't copy banks' logos or colours;
// people can upload their own image for any account.
const BANKS = [["HDFC", /hdfc/i], ["ICICI", /icici/i], ["AXIS", /axis/i], ["SBI", /\bsbi\b|state bank/i], ["KOTAK", /kotak/i],
  ["AMEX", /amex|american express/i], ["IDFC", /idfc/i], ["YES", /\byes\b/i], ["INDUS", /indusind/i], ["RBL", /\brbl\b/i], ["AU", /\bau\b/i],
  ["HSBC", /hsbc/i], ["CITI", /citi/i], ["SC", /standard chartered|\bsc\b/i], ["BOB", /baroda|\bbob\b/i], ["PNB", /\bpnb\b|punjab national/i],
  ["FED", /federal/i], ["CANARA", /canara/i], ["UNION", /union bank/i], ["ONE", /onecard/i]];
const bankCode = (name) => (BANKS.find(([, re]) => re.test(name || "")) || [null])[0];
function acctIcon(a) {
  const d = a.data || a;
  if (d.logo) return `<span class="acct-ico"><img src="${esc(d.logo)}" alt=""></span>`;
  const kind = d.role === "card" ? "card" : d.role === "spending" ? (d.kind === "cash" ? "cash" : "bank") : d.role || "bank";
  const svg = `<span class="acct-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[kind] || ICONS.bank}</svg></span>`;
  const code = (d.role === "card" || d.role === "spending" || d.role === "savings") && bankCode(d.name);
  return svg + (code ? `<span class="bank-badge" aria-hidden="true">${code}</span>` : "");
}

// ================= Month =================
const ALL = "__all";
function selectedAccount() {
  const accts = store.ofType("account");
  if (S.account === ALL) return ALL;
  if (!S.account || !store.rows.get(S.account) || store.rows.get(S.account).deleted) {
    let saved = null; try { saved = localStorage.getItem("account"); } catch (e) { /* ignore */ }
    if (saved === ALL || !saved) { S.account = ALL; return ALL; }
    const def = accts.find((a) => a.id === saved) || accts.find((a) => a.data.is_default_spending) || accts[0];
    S.account = def ? def.id : null;
  }
  return S.account;
}

// Change month without the page jumping: keep the clicked control at the same spot on screen.
function goPeriod(p, anchor) {
  const id = anchor && anchor.id, top = anchor ? anchor.getBoundingClientRect().top : 0;
  root.style.minHeight = root.offsetHeight + "px"; // stop the page shrinking mid-render
  const dir = p >= S.period ? "m-fwd" : "m-back";
  S.period = p; render(); periodEnter(dir);
  const fix = () => { const el = (id && document.getElementById(id)) || document.getElementById("mpick"); if (el) window.scrollBy(0, el.getBoundingClientRect().top - top); };
  fix(); requestAnimationFrame(() => { fix(); root.style.minHeight = ""; fix(); });
}

function viewMonth() {
  const settings = settingsRec().data;
  const dd = db();
  const curPeriod = E.currentPeriod(dd, today());
  const [y, m] = S.period.split("-").map(Number);
  const label = new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });
  const nav = `<div class="row month-nav"><button id="prev" aria-label="Previous month">←</button><div class="month-pick"><button id="mpick" class="month-title" aria-haspopup="true" aria-expanded="false"><h1 style="margin:0">${esc(label)}<sup id="mlock" class="mlock"></sup> <span class="caret" aria-hidden="true">▾</span></h1></button><div id="mmenu" class="month-menu" hidden>${Array.from({ length: 12 }, (_, i) => { const p = `${y}-${String(i + 1).padStart(2, "0")}`; const cl = E.closeOf(dd, p)?.closed; return `<button data-p="${p}" class="${p === S.period ? "on" : ""}${cl ? " closed" : ""}"${cl ? ' title="Closed"' : ""}>${new Date(y, i, 1).toLocaleString("en-IN", { month: "short" })}${cl ? LOCK : ""}</button>`; }).join("")}</div></div><span id="mclose" class="mclose"></span>${settings.period_mode === "pay_cycle" ? ` <span class="muted" style="font-size:14px">cycle from day ${settings.cycle_day}</span>` : ""}<button id="next" aria-label="Next month">→</button>${S.period !== curPeriod ? '<button id="today" class="link-btn">This month</button>' : ""}</div>`;
  const cockpit = homeLayout() === "cockpit";
  const acctbar = `<div class="acct-bar" id="acctbar" role="group" aria-label="Account"></div>`;
  // The account chips are the ledger's filter strip (the to-do sits beside the hero).
  const txcard = `<div class="card" id="txcard"><div class="tx-head"><h2>Transactions</h2><span class="spacer"></span>${cockpit ? "" : `<div id="acct-tools" class="acct-tools"></div>`}</div>${acctbar}<div id="acctsum" class="acct-sum" aria-live="polite"></div><div id="ltools"></div><div id="billbox"></div><div id="rollask"></div><div id="txgrid"></div></div>`;
  root.dataset.layout = homeLayout();
  if (homeLayout() === "cockpit") html(`<div class="ck"><aside class="card ck-side">${nav}<div id="cockside"></div></aside>
    <div class="ck-main"><div id="summary"></div>${txcard}<div id="cats"></div></div></div>`);
  else html(`
    ${nav}
    <div id="summary" style="margin-top:12px"></div>
    ${txcard}
    <div id="cats"></div>`);
  $("#prev").onclick = (e) => goPeriod(E.shiftPeriod(S.period, -1), e.currentTarget);
  $("#next").onclick = (e) => goPeriod(E.shiftPeriod(S.period, 1), e.currentTarget);
  if ($("#today")) $("#today").onclick = (e) => goPeriod(curPeriod, e.currentTarget);
  const menu = $("#mmenu"), pick = $("#mpick");
  const closeMenu = () => { menu.hidden = true; pick.setAttribute("aria-expanded", "false"); document.removeEventListener("click", outside); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") { closeMenu(); pick.focus(); } };
  const outside = (e) => { if (!e.target.closest(".month-pick")) closeMenu(); };
  pick.onclick = () => {
    if (!menu.hidden) return closeMenu();
    menu.hidden = false; pick.setAttribute("aria-expanded", "true"); document.addEventListener("click", outside); document.addEventListener("keydown", onKey);
  };
  menu.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => { closeMenu(); goPeriod(b.dataset.p, pick); }));
  monthCloseBar();
  monthSummary();
  mountTxGrid();
}

/** Tidy a transaction before saving, the same way for the grid and the chat box. */
function prepTx(x) {
  const data = { ...x };
  if (data.direction === "in" && data.nature === "variable") data.nature = "income";
  if (data.direction !== "in" && /^income/.test(data.nature || "")) data.nature = "variable";
  if (data.direction !== "transfer") data.to_account_id = "";
  data.period = E.periodForDate(db(), data.date, S.period);
  if (data.period !== E.periodOf(data.date, settingsRec().data)) data.early_close = true; else delete data.early_close;
  return data;
}

const barAccounts = (d) => store.ofType("account").filter((a) => a.data.role !== "long_term" && a.data.role !== "receivable" && E.accountVisible(d, { id: a.id, ...a.data }, S.period));

function accountBar() {
  const d = db();
  const accts = barAccounts(d);
  if (S.account && S.account !== ALL && !accts.some((a) => a.id === S.account)) S.account = (accts.find((a) => a.data.is_default_spending) || accts[0] || {}).id || null;
  const sel = selectedAccount();
  const info = (a) => {
    const m = E.accountMonth(d, a.id, S.period);
    const n = m.spent + m.received + m.transfer_in + m.transfer_out;
    return { n, hint: a.data.role === "card" ? m.spent : a.data.role === "spending" ? m.closing : m.transfer_in };
  };
  // Group by kind so the bar reads as Bank accounts / Cards / Savings & investments.
  const status = E.monthStatus(d, S.period);
  const billOf = (a) => status.cards.find((c) => c.id === a.id && c.billed);
  const groups = [
    ["Bank accounts", accts.filter((a) => a.data.role === "spending")],
    ["Cards", accts.filter((a) => a.data.role === "card")],
    ["Savings & investments", accts.filter((a) => a.data.role !== "spending" && a.data.role !== "card")],
  ].filter(([, list]) => list.length);
  const chip = (a) => {
    const { n, hint } = info(a);
    const b = billOf(a);
    const mark = b ? `<span class="bill-mark${b.stale ? " stale" : ""}" title="${b.stale ? "Billed, but transactions changed since" : "Billed"}">${CHECK}</span>` : "";
    // Card spend is already shown in To-do and the summary line, so card chips carry no amount.
    const showHint = n && a.data.role !== "card";
    return `<button type="button" data-acct="${a.id}" class="${a.id === sel ? "on" : ""}${b ? " billed" : ""}" aria-pressed="${a.id === sel}" aria-label="${esc(a.data.name)}${b ? " (billed)" : ""}">${acctIcon(a)}${esc(a.data.name)}${showHint ? `<small>${money(hint)}</small>` : ""}${mark}</button>`;
  };
  const opt = (a) => {
    const { n, hint } = info(a);
    return `<option value="${a.id}"${a.id === sel ? " selected" : ""}>${esc(a.data.name)}${n ? ` · ${money(hint)}` : ""}</option>`;
  };
  // Desktop: chips only, with Shortcuts / New row / Import in the empty space of the first line. Phone: dropdown only.
  const tools = `<button type="button" class="icon-btn" id="jump-new" title="New row" aria-label="Jump to new entry row">＋</button><button type="button" class="icon-btn" id="imp-open" title="Import .csv / .xlsx" aria-label="Import a .csv or .xlsx file">⇪</button><button type="button" class="icon-btn" id="sc-open" title="Keyboard shortcuts" aria-label="Keyboard shortcuts">?</button>`;
  const toolHost = $("#acct-tools");
  if (toolHost) toolHost.innerHTML = isPhone() ? "" : tools;
  const allChip = `<div class="acct-group acct-first"><div class="acct-chips"><button type="button" data-acct="${ALL}" class="${sel === ALL ? "on" : ""}" aria-pressed="${sel === ALL}">All accounts</button></div></div>`;
  const chipRows = groups.map(([label, list]) => `<div class="acct-group"><span class="acct-group-label">${label}</span><div class="acct-chips">${list.map(chip).join("")}</div></div>`).join("");
  const select = `<select class="acct-select" id="acctselect" aria-label="Account" style="display:block"><option value="${ALL}"${sel === ALL ? " selected" : ""}>All accounts</option>${groups.map(([label, list]) => `<optgroup label="${label}">${list.map(opt).join("")}</optgroup>`).join("")}</select>`;
  $("#acctbar").innerHTML = groups.length
    ? (isPhone() ? select : allChip + chipRows)
    : '<span class="muted">Add an account on the Accounts tab first.</span>';
  if ($("#sc-open")) $("#sc-open").onclick = showShortcutsModal;
  if ($("#jump-new")) $("#jump-new").onclick = () => S.grid && S.grid.jumpToBlank && S.grid.jumpToBlank();
  if ($("#imp-open")) $("#imp-open").onclick = openImportModal;
  const pick = (id) => {
    S.account = id; try { localStorage.setItem("account", S.account); } catch (e) { /* ignore */ }
    mountTxGrid();
  };
  $$("[data-acct]").forEach((b) => (b.onclick = () => pick(b.dataset.acct)));
  const selEl = $("#acctselect"); if (selEl) selEl.onchange = () => pick(selEl.value);
  accountSummary(d, sel);
  billBox(d, sel);
}

function showShortcutsModal() {
  const back = document.createElement("div");
  back.className = "ml-back";
  back.innerHTML = `<div class="ml-sheet" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts"><div class="ml-grab" aria-hidden="true"></div>
    <div class="row"><h3>Keyboard shortcuts</h3><span class="spacer"></span><button type="button" class="pin-x sheet-x" id="sc-x" aria-label="Close">✕</button></div>
    ${SHORTCUTS}</div>`;
  const { close } = openSheet(back);
  back.querySelector("#sc-x").onclick = () => close();
}

/** Totals for the selected account, shown above its grid. */
function accountSummary(d, sel) {
  const scBtn = "";
  const wire = () => {};
  if (sel === ALL && $("#acctsum")) {
    const s = E.summarize(d, S.period), it = (k, v, cls = "") => `<span><span class="k">${k}</span><strong class="${cls}">${money(v)}</strong></span>`;
    $("#acctsum").innerHTML = `<strong>All accounts</strong>${it("Money in", s.regular_inflow + s.oneoff_inflow, "good")}${it("Spent", s.monthly_expense + s.annual_expense)}${it("Invested", s.investments)}${it("Bank opening", s.opening)}${it("Bank closing", s.closing, s.closing < 0 ? "bad" : "")}${scBtn}`;
    wire();
    if ($("#rollask")) $("#rollask").innerHTML = "";
    return;
  }
  const a = store.rows.get(sel); if (!a || !$("#acctsum")) return;
  const m = E.accountMonth(d, sel, S.period), role = a.data.role;
  const item = (k, v, cls = "") => `<span><span class="k">${k}</span><strong class="${cls}">${money(v)}</strong></span>`;
  let parts;
  if (role === "spending") parts = [item("Opening", m.opening), item("Money in", m.received + m.transfer_in, "good"), item("Spent", m.spent),
    item("Transfers out", m.transfer_out), ...(m.rolled ? [item("Card totals", m.rolled)] : []), item("Closing", m.closing, m.closing < 0 ? "bad" : "")];
  else if (role === "card") parts = [item("Spent this month", m.spent), ...(m.received ? [item("Refunds", m.received, "good")] : []), item("Paid", m.transfer_in, "good"), item("Outstanding", m.outstanding, m.outstanding > 0 ? "bad" : "")];
  else parts = [item("Added this month", m.transfer_in, "good"), item("Taken out", m.transfer_out + m.spent), ...(m.balance !== undefined ? [item("Balance", m.balance)] : [])];
  $("#acctsum").innerHTML = `<strong>${esc(a.data.name)}</strong>${parts.join("")}${scBtn}`;
  wire();

  // Offer the card roll-up once, on the main account, when cards have unpaid spending this month.
  const ask = $("#rollask"); if (!ask) return;
  const settings = settingsRec().data, isMain = a.data.is_default_spending;
  const unpaid = isMain && settings.card_rollup === undefined
    ? E.cardRollups(E.index([...store.records().filter((r) => r.type !== "settings"), { id: "x", type: "settings", data: { ...settings, card_rollup: true } }]), S.period) : [];
  ask.innerHTML = unpaid.length ? `<div class="notice rollup-ask" style="margin-bottom:10px"><span>Your cards spent <strong>${money(unpaid.reduce((x, r) => x + r.amount, 0))}</strong> this month with no bill payment recorded. Count each card's monthly total against ${esc(a.data.name)}? It shows as a read-only row and reduces this account's balance. Months where you record the bill payment aren't counted twice.</span>
    <button class="primary" id="roll-yes">Yes, count card totals</button><button id="roll-no">No</button></div>` : "";
  const setRoll = async (v) => { await store.save({ id: settingsRec().id, type: "settings", data: { ...settingsRec().data, card_rollup: v } }); saves++; monthSummary(); mountTxGrid(); };
  if ($("#roll-yes")) { $("#roll-yes").onclick = () => setRoll(true); $("#roll-no").onclick = () => setRoll(false); }
}

// ================= card billing & month close =================
// Labels only: closing a month or billing a card never blocks edits.
const LOCK = '<svg class="ico-lock" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7.5 11V7.5a4.5 4.5 0 0 1 9 0V11" fill="none" stroke="#475a66" stroke-width="2.8"/><rect x="4" y="10" width="16" height="12" rx="3" fill="#ffc107"/><circle cx="12" cy="15" r="2" fill="#475a66"/><path d="M11 16h2l.5 3.5h-3z" fill="#475a66"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7"/></svg>';
const monthName = (p) => { const [y, m] = p.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" }); };

/** Last date of a period (the day before the next period starts). */
function periodEnd(p) {
  const st = settingsRec().data;
  const [ny, nm] = E.shiftPeriod(p, 1).split("-").map(Number);
  const day = st.period_mode === "pay_cycle" && st.cycle_day ? +st.cycle_day : 1;
  return new Date(Date.UTC(ny, nm - 1, day) - 864e5).toISOString().slice(0, 10);
}

/** Change the month_close record of a period. */
async function saveClose(period, fn) {
  const r = store.ofType("month_close").find((x) => x.data.period === period);
  const data = { period, closed: false, ...(r ? r.data : {}) };
  data.cards = { ...(data.cards || {}) };
  fn(data);
  await store.save({ id: r ? r.id : undefined, type: "month_close", period, data });
  saves++;
}

const liveRow = (id) => { const r = id && store.rows.get(id); return r && !r.deleted ? r : null; };

/** Mark a card billed at the statement amount; any difference from the grid becomes an adjustment row under Other. */
async function markBilled(cardId, amount, period = S.period) {
  const c = E.monthStatus(db(), period).cards.find((x) => x.id === cardId);
  const adj = liveRow(c.adj_id);
  const adjEffect = adj && adj.data.period === period ? (adj.data.direction === "in" ? -1 : 1) * (+adj.data.amount || 0) : 0;
  const base = Math.round(c.computed - adjEffect);
  if (amount == null) amount = base;
  const diff = Math.round(amount - base);
  let adjId = null;
  if (diff) {
    adjId = (await store.save({ id: adj ? adj.id : undefined, type: "transaction", period, data: {
      date: periodEnd(period), period, account_id: cardId, direction: diff > 0 ? "out" : "in", amount: Math.abs(diff), to_account_id: "",
      description: "Statement adjustment", category: "Other", nature: diff > 0 ? "variable" : "income_oneoff", statement_adj: true } }))[0];
  } else if (adj) await store.remove(adj.id);
  await saveClose(period, (d) => { d.cards[cardId] = { amount: Math.round(amount), computed: base, adj_id: adjId, at: new Date().toISOString() }; });
  track("bill:card");
  return { base, diff, adjId, amount: Math.round(amount) };
}

async function unmarkBilled(cardId, period = S.period) {
  const c = E.monthStatus(db(), period).cards.find((x) => x.id === cardId);
  if (liveRow(c.adj_id)) await store.remove(c.adj_id);
  await saveClose(period, (d) => { delete d.cards[cardId]; d.closed = false; });
}

const refreshMonth = () => { monthSummary(); mountTxGrid(); monthCloseBar(); };

/** Billing strip above a card's grid. */
function billBox(d, sel) {
  const host = $("#billbox"); if (!host) return;
  const a = store.rows.get(sel);
  const c = a && a.data.role === "card" ? E.monthStatus(d, S.period).cards.find((x) => x.id === sel) : null;
  if (!c) { host.innerHTML = ""; return; }
  if (c.billed) {
    host.innerHTML = `<div class="bill-box billed"><span class="bill-tag">${CHECK} Billed</span>
      <span>Statement <strong class="num">${money(c.amount)}</strong>${liveRow(c.adj_id) ? ' <span class="muted">· includes a statement adjustment</span>' : ""}</span>
      ${c.stale ? `<span class="bad">Transactions now total ${money(c.computed)}</span><button type="button" id="bill-redo">Bill again</button>` : ""}
      <span class="spacer"></span><button type="button" class="link-btn" id="bill-undo">Unmark</button></div>`;
    if ($("#bill-redo")) $("#bill-redo").onclick = () => openBillForm(c);
    $("#bill-undo").onclick = async () => {
      if (liveRow(c.adj_id) && !confirm("Unmark this bill? Its statement adjustment row will be removed.")) return;
      try { await unmarkBilled(sel); refreshMonth(); } catch (err) { showError(err); }
    };
  } else {
    // Unbilled cards are billed from the To-do queue, which opens openBillForm here.
    host.innerHTML = "";
  }
}

function openBillForm(c) {
  const host = $("#billbox");
  const adj = liveRow(c.adj_id);
  const base = c.computed - (adj && adj.data.period === S.period ? (adj.data.direction === "in" ? -1 : 1) * (+adj.data.amount || 0) : 0);
  host.innerHTML = `<form class="bill-box bill-form" id="bill-form">
    <span>Transactions total <strong class="num">${money(base)}</strong>${adj ? " (before adjustment)" : ""}.</span>
    <label for="bill-amt">Amount on your statement</label>
    <input id="bill-amt" type="text" inputmode="decimal" autocomplete="off" value="${c.billed ? c.amount : base}">
    <span id="bill-diff" class="muted"></span><span class="spacer"></span>
    <button class="primary" type="submit">Confirm</button><button type="button" id="bill-cancel">Cancel</button></form>`;
  const inp = $("#bill-amt"), diffEl = $("#bill-diff");
  const upd = () => { const v = Math.round(+inp.value.replace(/[,\s]/g, "") || 0) - base; diffEl.textContent = v ? `${v > 0 ? "+" : "−"}${money(Math.abs(v))} will be added as an adjustment under Other` : "Matches your transactions"; };
  inp.oninput = upd; upd(); inp.focus(); inp.select();
  $("#bill-cancel").onclick = () => billBox(db(), S.account);
  $("#bill-form").onsubmit = async (e) => {
    e.preventDefault();
    inp.value = inp.value.replace(/[,\s]/g, "");
    if (inp.value === "" || !Number.isFinite(+inp.value)) { inp.focus(); return; }
    try { await markBilled(c.id, +inp.value); refreshMonth(); } catch (err) { showError(err); }
  };
}

/** Close state next to the month title. */
function monthCloseBar() {
  const host = $("#mclose"), lock = $("#mlock"); if (!host) return;
  if (lock) lock.innerHTML = "";
  const st = E.monthStatus(db(), S.period);
  if (st.closed) {
    const tip = `Month closed${st.closed_at ? " on " + st.closed_at.slice(0, 10) : ""}. This is only a marker so you know what's in the past. You can still make changes.`;
    host.innerHTML = "";
    if (lock) lock.innerHTML = `<span class="close-tag" role="img" aria-label="${tip}" title="${tip}">${LOCK}</span>`;
  } else if (S.period > E.currentPeriod(db(), today())) {
    host.innerHTML = "";
  } else if (st.allBilled) {
    host.innerHTML = `<button type="button" id="mclose-btn" class="close-btn" title="Marks this month done. The next month becomes your current month.">${LOCK} Close month</button>`;
    $("#mclose-btn").onclick = async (e) => {
      const next = E.shiftPeriod(S.period, 1);
      if (!confirm(`Close ${monthName(S.period)} and move to ${monthName(next)}?\n\nYou can still edit or reopen it later.`)) return;
      try {
        await saveClose(S.period, (d) => { d.closed = true; d.closed_at = new Date().toISOString(); });
        track("close:month");
        goPeriod(next, e.currentTarget);
      } catch (err) { showError(err); }
    };
  } else {
    const billed = st.cards.filter((c) => c.billed).length, total = billed + st.pending.length;
    host.innerHTML = root.dataset.view === "home" ? "" : `<span class="close-hint" title="Mark every card billed to close this month">${billed} of ${total} cards billed</span>`;
  }
}

function openImportModal() {
  const back = document.createElement("div");
  back.className = "ml-back";
  back.innerHTML = `<div class="ml-sheet" style="max-width:640px" role="dialog" aria-modal="true" aria-label="Import file"><div class="ml-grab" aria-hidden="true"></div>
    <div class="row"><h3>Import a file</h3><span class="spacer"></span><button type="button" class="pin-x sheet-x" id="im-x" aria-label="Close">✕</button></div>
    <p class="muted">Drop a .csv or .xlsx file, or pick one below.</p>
    <input type="file" id="im-file" accept=".csv,.xlsx,text/csv">
    <p style="margin-top:12px"><button type="button" class="link" id="im-full">Open full importer →</button></p></div>`;
  const { close } = openSheet(back);
  back.querySelector("#im-x").onclick = () => close();
  back.querySelector("#im-full").onclick = async () => { await close(); goTab("import"); };
  back.querySelector("#im-file").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    await close(); goTab("import");
    setTimeout(() => loadFile(f).catch(showError), 80);
  };
}

function mountLedgerToolbar() {
  const host = $("#ltools"); if (!host) return;
  // The filter/range/bulk/Action row was dropped: Import and New row live in the account bar, billing in To-do.
  host.innerHTML = "";
  wireLedgerDrop();
}

function wireLedgerDrop() {
  const card = $("#txcard");
  if (card && !card.dataset.dropWired) {
    card.dataset.dropWired = "1";
    card.addEventListener("dragover", (e) => { e.preventDefault(); card.classList.add("drop-hover"); });
    card.addEventListener("dragleave", () => card.classList.remove("drop-hover"));
    card.addEventListener("drop", (e) => {
      e.preventDefault(); card.classList.remove("drop-hover");
      const f = e.dataTransfer?.files?.[0];
      if (f) { goTab("import"); setTimeout(() => loadFile(f).catch(showError), 80); }
    });
  }
}

function mountTxGrid() {
  accountBar();
  mountLedgerToolbar();
  const sel = selectedAccount(), host = $("#txgrid");
  if (!sel) { host.innerHTML = ""; return; }
  const d = db();
  const all = sel === ALL;
  const incoming = (t) => !all && t.direction === "transfer" && t.to_account_id === sel && t.account_id !== sel;
  const rng = S.tab === "ledger" ? (S.ledgerRange || "1") : "1";
  const allowedPeriods = rng === "all" ? null : new Set(Array.from({ length: +rng }, (_, i) => E.shiftPeriod(S.period, -i)));
  const rows = d.transaction.filter((t) => (!allowedPeriods || allowedPeriods.has(t.period)) && (all ? store.rows.has(t.account_id) : (t.account_id === sel || t.to_account_id === sel)))
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""))
    .map(({ period, ...t }) => t);
  const name = (id) => (store.rows.get(id)?.data?.name) || "";
  const isMain = !all && store.rows.get(sel)?.data?.is_default_spending;
  const rolled = isMain ? E.cardRollups(d, S.period).map((r) => ({ date: today().slice(0, 7) === S.period ? today() : `${S.period}-${String(new Date(+S.period.slice(0, 4), +S.period.slice(5), 0).getDate()).padStart(2, "0")}`, description: `${r.name} — card total for the month`, _card: true, to_account_id: r.card_id, amount: r.amount })) : [];
  const openAccts = () => accountOptions().filter(([v]) => { const a = store.rows.get(v)?.data || {}; return (all || v !== sel) && (!a.closed_from || S.period < a.closed_from); });
  if (isPhone() && !S.sheetView) { S.grid = null; return mountTxList(host, rows, { all, sel, incoming, rolled, homePreview: S.tab === "month" }); }
  const grid = mountGrid(host, {
    id: all ? "tx-all" : "tx", label: all ? "Transactions, all accounts" : `Transactions for ${name(sel)}`, readonlyRows: rolled,
    rows, blankRows: 10, period: () => S.period, suggest,
    newRow: () => ({ date: E.periodForDate(db(), today(), S.period) === S.period ? today() : S.period + "-01", account_id: all ? (mainAccount() || {}).id : sel, direction: "out", to_account_id: "", category: "Other", nature: "variable" }),
    meaningful: (x) => !!(String(x.description || "").trim() || (x.amount !== null && x.amount !== undefined && x.amount !== "")),
    columns: [
      { key: "date", label: "Date", type: "date", width: 96 },
      { key: "description", label: "Description", type: "text", width: 210, autocomplete: true },
      ...(all ? [{ key: "account_id", label: "Account", type: "select", width: 140, options: () => accountOptions((a) => !a.closed_from || S.period < a.closed_from) }] : []),
      { key: "direction", label: "Type", type: "select", width: 96, options: () => [["out", "Spent"], ["in", "Received"], ["transfer", "Transfer"]],
        readonlyIf: incoming, display: (x) => (x._card ? "Card total" : incoming(x) ? "Transfer in" : null) },
      { key: "to_account_id", label: "To / from", type: "select", width: 140, options: () => [["", ""], ...openAccts()],
        readonlyIf: incoming, display: (x) => (x._card ? name(x.to_account_id) : incoming(x) ? "from " + name(x.account_id) : x.direction === "transfer" ? (name(x.to_account_id) || "") : "") },
      { key: "category", label: "Category", type: "select", width: 130, options: () => opts(E.CATEGORIES), icon: catIcon, display: (x) => (x._card ? "" : null) },
      { key: "nature", label: "Kind", type: "select", width: 124, options: () => NATURE_LABELS, display: (x) => (x._card ? "" : null) },
      { key: "amount", label: "Amount", type: "number", width: 112 },
    ],
    async save(id, x) {
      const data = prepTx(x);
      const newId = await saveRec("transaction")(id, data);
      saves++;
      if (data.nature !== x.nature || data.to_account_id !== x.to_account_id) grid.refreshRow(newId, data);
      return newId;
    },
    remove: removeRec,
    onChange: () => { monthSummary(); accountBar(); monthCloseBar(); },
  });
  S.grid = grid;
  if (isPhone()) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "ml-sheetbtn ml-back-list"; b.textContent = "☰ Back to list";
    b.onclick = () => { S.sheetView = false; mountTxGrid(); };
    host.prepend(b);
  }
}

// ================= phone: transactions as a list, edited in a sheet =================
const signed = (t, sel, incoming) => (t.direction === "in" || incoming(t) ? 1 : -1) * Math.abs(+t.amount || 0) * (+t.amount < 0 ? -1 : 1);
function mountTxList(host, rows, { all, sel, incoming, rolled, homePreview }) {
  const sorted = [...rows].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const listRows = homePreview ? sorted.slice(0, 3) : sorted;
  const byDay = {};
  for (const t of listRows) (byDay[t.date] = byDay[t.date] || []).push(t);
  const dayLabel = (d) => new Date(d + "T00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  const meta = (t) => [t.direction === "transfer" ? `→ ${acctName(t.to_account_id) || "?"}` : t.category, all || incoming(t) ? acctName(t.account_id) : ""].filter(Boolean).join(" · ");
  host.innerHTML = `<div class="ml-list" role="list">
    <div class="ml-tools"><button type="button" class="ml-add" id="ml-add">＋ Add a row</button><button type="button" class="ml-sheetbtn" id="ml-sheet" title="Spreadsheet view — best in landscape">⊞ Sheet</button></div>
    ${Object.entries(byDay).map(([d, list]) => {
      const tot = list.reduce((x, t) => x + (t.direction === "transfer" && !incoming(t) ? 0 : signed(t, sel, incoming)), 0);
      return `<div class="ml-day"><span>${esc(dayLabel(d))}</span><span class="num ${tot < 0 ? "" : "good"}">${tot ? (tot > 0 ? "+" : "−") + money(Math.abs(tot)) : ""}</span></div>`
        + list.map((t) => { const v = signed(t, sel, incoming); return `<div class="ml-row-wrap"><button type="button" class="ml-row" role="listitem" data-tx="${t.id}">
          <span class="ml-main"><span class="ml-desc">${catIcon(t.direction === "transfer" ? "Other" : t.category)}${esc(t.description || "(no description)")}${t.note ? ` <em class="muted">· ${esc(t.note)}</em>` : ""}</span><small>${esc(meta(t))}</small></span>
          <span class="num ml-amt ${v > 0 ? "good" : ""}">${v > 0 ? "+" : t.direction === "transfer" ? "⇄ " : "−"}${money(Math.abs(+t.amount || 0))}</span></button>
          <button type="button" class="ml-qdel" data-qdel="${t.id}" title="Delete row" aria-label="Delete row">✕</button></div>`; }).join("");
    }).join("") || '<p class="muted" style="padding:12px">Nothing this month yet. Tap ＋ or use Add below.</p>'}
    ${homePreview && sorted.length > 3 ? `<button type="button" class="ml-add" id="ml-all-ledger" style="margin-top:8px">See all ${sorted.length} in Ledger →</button>` : ""}
    ${rolled.length ? `<p class="muted small" style="padding:8px 4px">Card totals counted on this account: ${rolled.map((r) => `${esc(acctName(r.to_account_id))} ${money(r.amount)}`).join(", ")}</p>` : ""}
  </div>`;
  host.querySelector("#ml-sheet").onclick = () => { S.sheetView = true; track("list:sheet"); mountTxGrid(); };
  host.querySelector("#ml-add").onclick = () => txSheet(null, all ? (mainAccount() || {}).id : sel);
  if (host.querySelector("#ml-all-ledger")) host.querySelector("#ml-all-ledger").onclick = () => goTab("ledger");
  host.querySelectorAll("[data-tx]").forEach((b) => (b.onclick = () => txSheet(b.dataset.tx)));
  host.querySelectorAll("[data-qdel]").forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation();
    if (!confirm("Delete this row?")) return;
    await removeRec(b.dataset.qdel);
    afterChatChange();
  }));
}
/** Edit one transaction (or add one) in a bottom sheet. */
function txSheet(id, accountId) {
  const r = id && store.rows.get(id), t = r ? { ...r.data } : { date: E.periodForDate(db(), today(), S.period) === S.period ? today() : S.period + "-01", account_id: accountId, direction: "out", category: "Other", nature: "variable", description: "", amount: "", note: "" };
  const selOpts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`).join("");
  const accts = accountOptions((a) => !a.closed_from || S.period < a.closed_from);
  const back = document.createElement("div");
  back.className = "ml-back";
  back.innerHTML = `<form class="ml-sheet tx-sheet has-head" role="dialog" aria-modal="true" aria-labelledby="tx-title" novalidate><div class="ml-grab" aria-hidden="true"></div>
    <header class="sheet-head"><button type="button" class="sheet-x" id="tx-cancel" aria-label="Close">✕</button><h2 id="tx-title">${r ? "Edit" : "Add"} transaction</h2><button type="submit" class="primary sheet-go">Save</button></header>
    <div class="sheet-body">
    <div class="tx-sheet-top"><input name="description" placeholder="Description" value="${esc(t.description || "")}" aria-label="Description" autocomplete="off">
      <input name="amount" inputmode="decimal" placeholder="₹ 0" value="${esc((!hasRefs(t.amount_formula) && t.amount_formula) || t.amount || "")}" aria-label="Amount (you can type 120+340)"></div>
    <div class="seg tx-dir" role="group" aria-label="Type">${[["out", "Spent"], ["in", "Received"], ["transfer", "Transfer"]].map(([v, l]) => `<button type="button" data-dir="${v}" class="${t.direction === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <label>Date<input type="date" name="date" value="${esc(t.date || "")}"></label>
    <label>Account<select name="account_id">${selOpts(accts, t.account_id)}</select></label>
    <label class="tx-to"${t.direction === "transfer" ? "" : " hidden"}>To<select name="to_account_id"><option value=""></option>${selOpts(accts, t.to_account_id)}</select></label>
    <label>Category<select name="category">${selOpts(opts(E.CATEGORIES), t.category)}</select></label>
    <label>Kind<select name="nature">${selOpts(NATURE_LABELS, t.nature)}</select></label>
    <label>Note<input name="note" placeholder="Optional note…" value="${esc(t.note || "")}" autocomplete="off"></label>
    ${r ? `<div class="row" style="gap:6px"><button type="button" class="link small" id="tx-recur">↻ Make recurring</button> · <button type="button" class="link small" id="tx-split">✂ Split row</button></div>` : ""}
    <p class="error" id="tx-err" role="alert"></p>
    ${r ? '<div class="tx-sheet-btns"><button type="button" id="tx-del" class="danger-link">Delete this row</button></div>' : ""}</div></form>`;
  const { close } = openSheet(back, { full: true });
  const f = back.querySelector("form");
  let dir = t.direction;
  f.querySelectorAll("[data-dir]").forEach((b) => (b.onclick = () => {
    dir = b.dataset.dir; f.querySelectorAll("[data-dir]").forEach((x) => x.classList.toggle("on", x === b));
    f.querySelector(".tx-to").hidden = dir !== "transfer";
  }));
  f.querySelector("#tx-cancel").onclick = () => close();
  if (r) {
    f.querySelector("#tx-del").onclick = async () => { if (!confirm("Delete this row?")) return; await removeRec(id); close(); afterChatChange(); };
    f.querySelector("#tx-recur").onclick = async () => {
      const label = f.description.value.trim() || t.description || "Recurring payment";
      const amt = Math.abs(+f.amount.value || +t.amount || 0);
      const day = +(f.date.value || t.date || today()).slice(8, 10) || 1;
      await store.save({ type: "commitment", data: { label, category: f.category.value || "Other", day, amount: amt } });
      f.nature.value = "recurring";
      alert(`Added “${label}” (${inr(amt)} on day ${day}) to monthly commitments.`);
    };
    f.querySelector("#tx-split").onclick = async () => {
      const curAmt = Math.abs(+t.amount || 0);
      const s = prompt(`Split ${inr(curAmt)} — enter amount for the new split row:`, String(Math.round(curAmt / 2)));
      const part = s ? +s : NaN;
      if (!part || part <= 0 || part >= curAmt) return alert("Enter an amount between 0 and " + curAmt);
      await saveRec("transaction")(id, prepTx({ ...t, amount: Math.round((curAmt - part) * 100) / 100 }));
      await saveRec("transaction")(null, prepTx({ ...t, description: (t.description || "") + " (split)", amount: Math.round(part * 100) / 100 }));
      close(); afterChatChange();
    };
  }
  f.onsubmit = async (e) => {
    e.preventDefault();
    const raw0 = f.amount.value.trim(), raw = /\d\s*[+*/-]\s*\d/.test(raw0) && !raw0.startsWith("=") ? "=" + raw0 : raw0;
    const keepRefs = hasRefs(t.amount_formula) && raw0 === String(t.amount ?? "");
    let pa = null; try { pa = keepRefs ? { value: +t.amount, formula: t.amount_formula } : parseAmountInput(raw); } catch (err) { /* shown below */ }
    const amt = pa ? pa.value : NaN;
    if (!raw || !isFinite(amt)) { f.querySelector("#tx-err").textContent = "Enter an amount."; return; }
    if (dir === "transfer" && !f.to_account_id.value) { f.querySelector("#tx-err").textContent = "Pick where the money went."; return; }
    const data = prepTx({ ...t, description: f.description.value.trim(), note: f.note.value.trim(), amount: Math.round(amt * 100) / 100, amount_formula: pa && typeof pa === "object" && pa.formula ? pa.formula : null, direction: dir, date: f.date.value, account_id: f.account_id.value, to_account_id: f.to_account_id.value, category: f.category.value, nature: f.nature.value });
    try { await saveRec("transaction")(id, data); close(); afterChatChange(); track(r ? "list:edit" : "list:add"); }
    catch (err) { f.querySelector("#tx-err").textContent = err.message || String(err); }
  };
  setTimeout(() => (r ? null : f.description.focus()), 50);
}

function monthSummary() {
  const d = db(), s = E.summarize(d, S.period), v = s.verdict;
  const r = E.runway(d, S.period);
  const st = E.monthStatus(d, S.period);
  const pending = s.commitments.filter((c) => !c.paid);
  const unbilledCards = st.pending || [];
  const uncatCount = d.transaction.filter((t) => t.period === S.period && t.direction === "out" && (!t.category || t.category === "Other") && !t.statement_adj).length;
  const canClose = !st.closed && st.allBilled && S.period <= E.currentPeriod(d, today()) && d.transaction.some((t) => t.period === S.period);
  const [py, pm] = S.period.split("-").map(Number);
  const daysInMonth = new Date(py, pm, 0).getDate();
  const curDay = today().slice(0, 7) === S.period ? +today().slice(8, 10) : S.period < today().slice(0, 7) ? daysInMonth : 1;
  const progPct = Math.min(100, Math.round((curDay / daysInMonth) * 100));
  const inv = s.investments ? ` after investing ${inr(s.investments)}` : "";
  const totIn = s.regular_inflow + s.oneoff_inflow, totOut = s.monthly_expense + s.annual_expense;
  const scale = Math.max(totIn, totOut, 1), perDay = Math.round(totOut / Math.max(1, curDay));
  const drawing = v.kind !== "ahead";
  // Early in the month rent, EMIs and SIPs land first, so "drawing from savings" on day 2 is normal.
  // Only sound the alarm when the month is heading below zero (see E.projection).
  const isCur = S.period === today().slice(0, 7);
  const pj = isCur ? E.projection(d, S.period, curDay, daysInMonth) : null;
  const calm = drawing && pj && pj.early && pj.projected_end >= 0;
  // Salary set up but not received yet this month: drawing from savings is expected, not an alarm.
  const expectedInc = store.ofType("income").reduce((x, r) => x + (+r.data.amount || 0), 0);
  const salaryNotIn = isCur && drawing && s.regular_inflow === 0 && expectedInc > 0;
  const badge = salaryNotIn ? `<span class="hero-badge neutral">Income not recorded yet this month</span>`
    : !drawing ? `<span class="hero-badge good">✓ Within income</span>`
    : calm ? `<span class="hero-badge neutral">Early month${pj.fixed_share >= 0.6 ? ": fixed bills landed" : ""}</span>`
    : `<span class="hero-badge bad">⚠ Spends exceed income</span>`;
  const pace = pj && !salaryNotIn ? `<div class="hero-pace ${pj.projected_end >= 0 ? "good" : "bad"}">On pace to end the month ${pj.projected_end >= 0 ? `${inr(pj.projected_end)} ahead` : `${inr(-pj.projected_end)} short`}</div>` : "";
  const rwLine = r.burn > 0 && r.savings > 0 ? `<span class="${r.months < 3 && !calm ? "bad" : ""}">≈${r.months} months of savings at the recent pace</span>`
    : r.burn != null && r.burn <= 0 ? `<span>Not drawing down over the last 3 months</span>` : "";
  const notes = [salaryNotIn ? `${inr(expectedInc)} expected; add it when it arrives` : "", curDay >= 7 && totIn > 0 && totOut > totIn ? `Spending is ${(totOut / totIn).toFixed(1)}× income` : "", curDay >= 7 ? `${inr(perDay)} a day so far` : "", rwLine].filter(Boolean);
  const heroLeft = `<div class="card verdict hero-l">
      ${badge}
      ${drawing
        ? `<span class="big ${calm || salaryNotIn ? "" : "bad"}" data-count="${v.amount}">${inr(v.amount)}</span><div class="muted">drawn from savings so far this month${s.commitments_pending ? ` · ${inr(s.commitments_pending)} of commitments still due` : ""}</div>`
        : `<span class="big good" data-count="${Math.max(0, s.headroom)}">${inr(Math.max(0, s.headroom))}</span><div class="muted">free to spend this month${inv}${s.commitments_pending ? ` and ${inr(s.commitments_pending)} of commitments still due` : ""}</div>`}
      ${pace}
      <div class="hero-day"><div class="hero-prog"><span style="width:${progPct}%"></span></div><span>Day ${curDay} of ${daysInMonth}</span></div>
      <div class="io-bars">
        <span class="io-l">In</span><div class="io-bar"><span class="in" style="width:${(totIn / scale) * 100}%"></span></div><span class="num">${inr(totIn)}</span>
        <span class="io-l">Out</span><div class="io-bar"><span class="out" style="width:${(totOut / scale) * 100}%"></span></div><span class="num">${inr(totOut)}</span>
      </div>
      <div class="hero-note muted">${notes.join(" · ")}${notes.length ? " · " : ""}<button type="button" class="link-btn" id="how-open" aria-controls="how">How? ⓘ</button></div>
    </div>`;
  const neededCards = st.cards.filter((c) => c.active || c.billed);
  const toBill = unbilledCards.reduce((x, c) => x + c.computed, 0);
  // To-do as one connected flow: bill cards → pay commitments → close the month.
  const salaryDue = pj && s.regular_inflow === 0 && pj.expected_income > 0 && curDay <= 10;
  const billRows = unbilledCards.map((c) => `<div class="todo-row"><span>${esc(acctName(c.id))}</span><span class="num">${inr(c.computed)}</span><button type="button" data-todobill="${c.id}" title="Mark card billed">Bill card</button></div>`);
  const payRows = [
    ...(salaryDue ? [`<div class="todo-row"><span>Salary expected</span><span class="num">~${inr(pj.expected_income)}</span><button type="button" id="todo-salary" title="Add it in the ledger">Add</button></div>`] : []),
    ...pending.map((c) => `<div class="todo-row"><span>${esc(c.label)}</span><span class="num">${inr(c.amount)}</span><button type="button" data-pay="${c.id}" title="Mark paid">✓ Paid</button></div>`),
  ];
  const closeRows = canClose ? [`<div class="todo-row"><span>Everything is billed</span><span></span><button type="button" id="todo-close" class="primary">${LOCK} Close month</button></div>`] : [];
  const openCount = unbilledCards.length + payRows.length + (uncatCount ? 1 : 0) + (canClose ? 1 : 0);
  let stepNo = 0;
  const step = (title, done, rows, empty) => `<li class="ts-step${done ? " done" : ""}"><div class="ts-head"><span class="ts-n" aria-hidden="true">${done ? "✓" : ++stepNo}</span><span>${title}</span></div>${rows.join("") || `<div class="ts-empty">${empty}</div>`}</li>`;
  const todoCard = `<div class="card todo-card" aria-label="To-do this month"><h2>To do <span class="todo-count">${openCount ? `${openCount} open` : "all done"}</span></h2>
    <ol class="todo-steps">
      ${neededCards.length ? step(`Bill cards <small>${neededCards.length - unbilledCards.length} of ${neededCards.length}</small>`, !unbilledCards.length, billRows, "All cards billed") : ""}
      ${step(salaryDue ? "Salary and commitments" : "Pay commitments", !payRows.length, payRows, "All paid")}
      ${step("Close the month", st.closed, closeRows, st.closed ? "Closed" : "Opens once every card is billed")}
    </ol>
    ${uncatCount ? `<div class="todo-row todo-uncat"><span class="muted">${uncatCount} under Other need a category</span><span></span><button type="button" id="todo-uncat" class="link-btn">Review →</button></div>` : ""}
    ${toBill ? `<div class="muted todo-foot">${inr(toBill)} to bill across ${unbilledCards.length} card${unbilledCards.length > 1 ? "s" : ""}</div>` : ""}</div>`;
  if (homeLayout() === "cockpit") {
    $("#cockside").innerHTML = cockpitSide(d, st, unbilledCards, pending, uncatCount, canClose, curDay, daysInMonth, progPct);
    $("#summary").innerHTML = cockpitSummary(s, r, drawing, totIn, totOut, scale);
  } else {
    // Numbers that depend on something nobody entered yet show a prompt, never ₹0 (see mountSetup).
    const su = setupInfo(), noTx = !d.transaction.some((t) => t.period === S.period);
    const hero = (noTx && missingHero(su)) || heroLeft;
    const balMissing = su && su.su.state !== "done" && su.missing("balance");
    $("#summary").innerHTML = `
    <div class="hero-grid">${hero}${todoCard}</div>
    <details class="card how-card" id="how"${S.howOpen ? " open" : ""}><summary><span class="how-t">How your balance moved</span><span class="muted">${balMissing
      ? `Starting balance not set · <button type="button" class="link-btn" id="set-bal">Set balance</button>` : `Opening ${inr(s.opening)} → closing ${inr(s.closing)}`}</span></summary>${balanceFlow(s)}</details>
    ${noTx && su && su.su.state !== "done" ? "" : extraMetrics(s, r)}`;
    wireMissingHero(su);
    const sb = $("#set-bal");
    if (sb) sb.onclick = async (e) => { e.preventDefault(); S.setupOpen = "balance"; if (su.su.hidden) await saveSetup({ hidden: false }); render(); document.getElementById("setup")?.scrollIntoView({ block: "start", behavior: "smooth" }); };
  }
  const how = $("#how");
  if (how) how.ontoggle = () => { S.howOpen = how.open; };
  if ($("#how-open")) $("#how-open").onclick = () => { how.open = true; how.scrollIntoView({ behavior: "smooth", block: "nearest" }); };
  if ($("#todo-salary")) $("#todo-salary").onclick = () => $("#jump-new")?.click();
  rollCounts($("#summary"));
  cardCategoryChart(d);
  const saveMx = async (on) => { await saveMxLayout({ month_metrics: on }); monthSummary(); };
  const curMx = () => mxParts("").on;
  $$("[data-mx-hide]").forEach((b) => (b.onclick = () => saveMx(curMx().filter((k) => k !== b.dataset.mxHide))));
  mxDrag($(".mx-grid"), (rows) => {
    track(`metric:${rows.length > 1 ? "rows" : "reorder"}`);
    saveMxLayout({ month_metric_rows: rows, month_metrics: rows.flat() }).catch((e) => alert(e.message));
  });
  $$("[data-mx-show]").forEach((b) => (b.onclick = () => saveMx([...curMx(), b.dataset.mxShow])));
  $$("[data-mx-edit]").forEach((b) => (b.onclick = () => customMetricSheet(customMetrics().find((m) => m.id === b.dataset.mxEdit), s, r)));
  $$("[data-mx-del]").forEach((b) => (b.onclick = async () => {
    const m = customMetrics().find((x) => x.id === b.dataset.mxDel);
    if (!m || !confirm(`Delete "${m.label}"? It will be removed from your list for good.`)) return;
    const on = curMx().filter((k) => k !== "c:" + m.id);
    try { await saveCustomMetrics(customMetrics().filter((x) => x.id !== m.id)); } catch (e) { showError(e); return; }
    saveMx(on);
  }));
  const mxNew = $("#mx-new");
  if (mxNew) mxNew.onclick = () => customMetricSheet(null, s, r);
  const mxAdd = $("#mx-add");
  if (mxAdd) mxAdd.onclick = (e) => {
    e.stopPropagation();
    const pop = $("#mx-pop"); pop.hidden = !pop.hidden; mxAdd.setAttribute("aria-expanded", String(!pop.hidden));
    if (!pop.hidden) document.addEventListener("click", function close(ev) {
      if (!pop.contains(ev.target) || ev.target.closest("[data-mx-edit], [data-mx-del], #mx-new")) { pop.hidden = true; mxAdd.setAttribute("aria-expanded", "false"); document.removeEventListener("click", close); }
    });
  };
  $$("[data-pay]").forEach((b) => (b.onclick = async () => {
    const c = store.rows.get(b.dataset.pay).data;
    const acct = c.account_id || (mainAccount() || {}).id;
    // Ticking off a to-do should feel like clearing it: the row slides away while the save runs.
    const row = b.closest(".todo-row"); b.disabled = true;
    const gone = row && motion() !== "none" ? (row.classList.add("m-done"), wait(200)) : null;
    await store.save({ type: "transaction", period: S.period, data: { date: S.period + "-" + String(Math.min(c.day || 1, 28)).padStart(2, "0"), period: S.period, description: c.label, account_id: acct, direction: "out", category: c.category || "Other", nature: "recurring", amount: +c.amount, recurring_id: b.dataset.pay } });
    if (gone) await gone;
    saves++; monthSummary(); mountTxGrid();
  }));
  $$("[data-todobill]").forEach((b) => (b.onclick = () => {
    S.account = b.dataset.todobill;
    try { localStorage.setItem("account", S.account); } catch (e) { /* ignore */ }
    mountTxGrid();
    const c = E.monthStatus(db(), S.period).cards.find((x) => x.id === S.account);
    if (c) openBillForm(c);
  }));
  if ($("#todo-uncat")) $("#todo-uncat").onclick = () => {
    S.account = ALL;
    mountTxGrid();
    if (S.grid && S.grid.setQuickFilter) S.grid.setQuickFilter("category", "Other");
  };
  if ($("#todo-close")) $("#todo-close").onclick = () => $("#mclose-btn")?.click();
  $$("[data-ckacct]").forEach((b) => (b.onclick = () => {
    S.account = b.dataset.ckacct;
    try { localStorage.setItem("account", S.account); } catch (e) { /* ignore */ }
    $$(".ck-acct").forEach((x) => x.classList.toggle("on", x.contains(b)));
    mountTxGrid();
  }));
  if ($("#ck-new")) $("#ck-new").onclick = () => S.grid && S.grid.jumpToBlank && S.grid.jumpToBlank();
  if ($("#ck-imp")) $("#ck-imp").onclick = openImportModal;
  if ($("#ck-sc")) $("#ck-sc").onclick = showShortcutsModal;
}

/** Cockpit layout (Pro): left sidebar with the month's progress, accounts and what needs doing. */
function cockpitSide(d, st, unbilled, pending, uncatCount, canClose, curDay, daysInMonth, progPct) {
  const accts = barAccounts(d), sel = selectedAccount();
  const needed = st.cards.filter((c) => c.active || c.billed);
  const row = (a, amt, extra = "") => `<div class="ck-acct${a.id === sel ? " on" : ""}"><button type="button" data-ckacct="${a.id}"><span>${esc(a.data.name)}</span>${amt != null ? `<span class="num">${money(amt)}</span>` : ""}</button>${extra}</div>`;
  const spend = accts.filter((a) => a.data.role === "spending"), cards = accts.filter((a) => a.data.role === "card"),
    saves = accts.filter((a) => a.data.role !== "spending" && a.data.role !== "card");
  const m = (a) => E.accountMonth(d, a.id, S.period);
  return `<div class="ck-prog"><div class="hero-prog"><span style="width:${progPct}%"></span></div>
      <div class="ck-prog-t"><span>Day ${curDay} of ${daysInMonth}</span>${needed.length ? `<span>${needed.length - unbilled.length} of ${needed.length} cards billed</span>` : ""}</div></div>
    <div class="ck-acct${sel === ALL ? " on" : ""}"><button type="button" data-ckacct="${ALL}"><span>All accounts</span></button></div>
    ${spend.map((a) => row(a, m(a).closing)).join("")}
    ${cards.length ? `<div class="ck-sec"><span>Cards</span>${unbilled.length ? `<span class="ck-pill">${unbilled.length} to bill</span>` : ""}</div>
      ${cards.map((a) => { const u = unbilled.find((c) => c.id === a.id); return row(a, u ? u.computed : m(a).spent || null, u ? `<button type="button" class="ck-bill" data-todobill="${a.id}">Bill</button>` : ""); }).join("")}` : ""}
    ${saves.length ? `<div class="ck-sec"><span>Savings & investments</span></div>${saves.map((a) => row(a, null)).join("")}` : ""}
    ${pending.length ? `<div class="ck-sec"><span>Due this month</span></div>${pending.map((c) => `<div class="ck-acct"><button type="button" disabled><span>${esc(c.label)}</span><span class="num">${money(c.amount)}</span></button><button type="button" class="ck-bill" data-pay="${c.id}">✓</button></div>`).join("")}` : ""}
    ${uncatCount ? `<div class="ck-note"><span>${uncatCount} item${uncatCount > 1 ? "s" : ""} need review</span><button type="button" id="todo-uncat" class="link-btn">Review →</button></div>` : ""}
    ${canClose ? `<div class="ck-note"><span>All cards billed</span><button type="button" id="todo-close" class="link-btn">${LOCK} Close month</button></div>` : ""}
    <div class="ck-tools"><button type="button" class="link small" id="ck-new">+ New row</button><button type="button" class="link small" id="ck-imp">Import</button><button type="button" class="link small" id="ck-sc">Shortcuts</button></div>`;
}

/** Cockpit layout (Pro): banner, waterfall of the balance, runway and "vs average" side by side. */
function cockpitSummary(s, r, drawing, totIn, totOut, scale) {
  const v = s.verdict;
  const banner = `<div class="card ck-banner ${drawing ? "bad" : "good"}">
      <div><div class="ck-big"><strong>${inr(drawing ? v.amount : Math.max(0, s.headroom))}</strong> <span>${drawing ? "from savings" : "free to spend"}</span></div>
        <div class="ck-sub">${drawing ? `⚠ Spends exceed income${totIn > 0 ? ` · ${(totOut / totIn).toFixed(1)}×` : ""}` : `✓ Within income${s.commitments_pending ? ` · ${inr(s.commitments_pending)} still due` : ""}`}</div></div>
      <div class="io-bars">
        <span class="io-l">In</span><div class="io-bar"><span class="in" style="width:${(totIn / scale) * 100}%"></span></div><span class="num">${inr(totIn)}</span>
        <span class="io-l">Out</span><div class="io-bar"><span class="out" style="width:${(totOut / scale) * 100}%"></span></div><span class="num">${inr(totOut)}</span>
      </div></div>`;
  const exact = r.burn > 0 ? r.savings / r.burn : null;
  const runway = `<div class="card ck-card"><div class="rw-head">Runway</div>
      ${exact == null ? `<div class="rw-big good">Not drawing down</div>` : !(r.savings > 0) ? `<p class="muted">Add your bank and savings balances.</p>`
        : `<div class="rw-big"><strong class="${r.months < 3 ? "bad" : ""}">~${r.months}</strong> <span class="muted">months left</span></div>
        <div class="rw-segs ck-segs">${Array.from({ length: 6 }, (_, i) => `<div class="rw-track"><span style="width:${Math.max(0, Math.min(1, exact - i)) * 100}%"></span></div>`).join("")}</div>`}
      <div class="ck-kv"><span>Total savings</span><strong>${inr(r.savings)}</strong></div>
      <div class="ck-kv"><span>Burn (3-mo avg)</span><strong>${r.burn > 0 ? `${inr(r.burn)} /mo` : "—"}</strong></div></div>`;
  return `${banner}<div class="ck-grid">${waterfall(s)}<div class="ck-col">${runway}${cockpitMetrics(s, r)}</div></div>`;
}

/** Waterfall: opening → each flow → closing. The axis starts above zero when every level is well above it, so the flows stay readable. */
function waterfall(s) {
  const steps = balanceSteps(s);
  let lvl = s.opening;
  const bars = [{ l: "Opening", from: 0, to: s.opening, kind: "end" }];
  for (const [l, n, hint] of steps) { bars.push({ l, from: lvl, to: lvl + n, n, hint, kind: n > 0 ? "in" : "out" }); lvl += n; }
  bars.push({ l: "Closing", from: 0, to: s.closing, kind: "close" });
  const levels = bars.flatMap((b) => (b.kind === "in" || b.kind === "out" ? [b.from, b.to] : [b.to]));
  const hi = Math.max(...levels, 1), lo = Math.min(...levels, 0);
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1, hi))));
  const floor = lo >= 0 ? Math.max(0, Math.floor((Math.min(...levels) * 0.8) / mag) * mag) : lo;
  const y = (n) => ((n - floor) / (hi - floor || 1)) * 100;
  const net = s.closing - s.opening;
  return `<div class="card ck-card ck-wf"><h2>How your balance moved ${floor > 0 ? `<small class="muted">Scale starts at ${compact(floor)}</small>` : ""}</h2>
    <div class="wf">${bars.map((b) => {
      const a = y(Math.max(floor, Math.min(b.from, b.to))), z = y(Math.max(b.from, b.to));
      const val = b.kind === "in" || b.kind === "out" ? `${b.n > 0 ? "+" : "−"}${inr(Math.abs(b.n))}` : compact(b.to);
      return `<div class="wf-col" ${b.hint ? `title="${esc(b.hint)}"` : ""}><div class="wf-plot"><div class="wf-bar wf-${b.kind}" style="bottom:${a}%;height:${Math.max(1, z - a)}%"><span class="wf-v">${val}</span></div></div><div class="wf-l">${esc(b.l)}</div></div>`;
    }).join("")}</div>
    <div class="ck-wf-foot"><span>Opening <strong>${inr(s.opening)}</strong></span><span>Closing <strong>${inr(s.closing)}</strong></span><span class="${net < 0 ? "bad" : "good"}"><strong>${net < 0 ? "−" : "+"} ${inr(Math.abs(net))}</strong> this month</span></div></div>`;
}

/** The user's chosen numbers as a compact list, each with a bar against this year's average. */
/** Bar of this month against the average: fill = this month, tick = average. Works for zero and negative numbers too. */
function avgBar(v, a, fmt, label) {
  if (v == null || a == null || !isFinite(v) || !isFinite(a)) return "";
  const mx = Math.max(Math.abs(v), Math.abs(a)) || 1, neg = v < 0;
  const d = a ? Math.round((Math.abs(v) / Math.abs(a) - 1) * 100) : null;
  const p = a ? (d === 0 ? "same as " + label : `${Math.abs(d)}% ${d > 0 ? "above" : "below"} ${label}`) : v ? "avg was 0" : "same as avg";
  return `<div class="mx-bar"><span class="${neg ? "neg" : ""}" style="width:${(Math.abs(v) / mx) * 100}%"></span><i style="left:${(Math.abs(a) / mx) * 100}%"></i></div><div class="mx-avg2"><span>${p}</span><span>avg ${fmtValue(fmt, a)}</span></div>`;
}
function cockpitMetrics(s, r) {
  const { shown, add } = mxParts("+ Add");
  const avg = yearAverages(shown), yr = S.period.slice(0, 4);
  return `<div class="card ck-card ck-mx"><div class="ck-mx-head"><span class="rw-head">vs ${yr} average</span>${add}</div>
    ${shown.map(([k, l, f, hint, , fmt = inr]) => {
      const v = f(s, r), a = avg[k];
      return `<div class="ck-mrow" ${hint ? `title="${esc(hint)}"` : ""}><div class="ck-kv"><span>${esc(l)}</span><strong class="${v < 0 ? "bad" : ""}">${fmtValue(fmt, v)}</strong></div>
        ${avgBar(v, a, fmt, "avg")}</div>`;
    }).join("") || '<p class="muted">Add numbers to compare with your average.</p>'}</div>`;
}

/** Opening balance → what came in and went out → closing balance. Always adds up exactly. */
function balanceSteps(s) {
  return [
    ["Regular income", s.regular_inflow, "Salary, rent and other regular money in"],
    ["One-off income", s.oneoff_inflow, "Bonuses, refunds, gifts"],
    ["From savings", s.drawn_from_savings, "Moved in from savings or investment accounts"],
    ["Regular expense", -s.regular_expense, "Day-to-day and monthly fixed spending"],
    ["One-off expense", -s.oneoff_expense, "Spending that won't repeat"],
    ["Annual items", -s.annual_expense, "Insurance, school fees, taxes"],
    ["Investments", -s.investments, "Moved to savings or investments — not spending"],
    ["Card timing & other", s.other_movement, "Card spending not yet paid, card bills for earlier months, and money on other accounts"],
  ].filter(([, n]) => n);
}
function balanceFlow(s) {
  const steps = balanceSteps(s);
  const sign = (n) => (n > 0 ? "+" : "−");
  const net = s.closing - s.opening;
  const base = Math.max(1, s.opening + steps.filter(([, n]) => n > 0).reduce((x, [, n]) => x + n, 0));
  const pct = (n) => Math.max(0, (n / base) * 100);
  const keep = Math.max(0, s.closing), outs = steps.filter(([, n]) => n < 0);
  const bar = `<div class="flow-bar">
      <span class="fb-keep" style="width:${pct(keep)}%">${pct(keep) >= 14 ? `Still in balance · ${Math.round(pct(keep))}%` : ""}</span>
      ${outs.map(([l, n], i) => `<span class="fb-out fb-o${i % 4}" style="width:${pct(-n)}%" title="${esc(l)} ${inr(-n)}">${pct(-n) >= 12 ? `${esc(l.split(" ")[0])} · ${Math.round(pct(-n))}%` : ""}</span>`).join("")}
    </div>`;
  return `<div class="card flow"><h2>How your balance moved <small class="muted flow-hint">Bar is to scale: opening balance + money in</small></h2>
    <div class="flow-row">
      <div class="flow-end"><div class="label">Opening</div><div class="value">${inr(s.opening)}</div></div>
      <div class="flow-steps">${steps.map(([l, n, hint]) => `<div class="flow-step ${n > 0 ? "in" : `out fs-o${outs.findIndex(([ol]) => ol === l) % 4}`}" title="${esc(hint)}"><span class="label">${l}</span><span class="value">${sign(n)} ${inr(Math.abs(n))}</span></div>`).join("") || '<p class="muted">No money moved this month.</p>'}</div>
      <div class="flow-end flow-close"><div class="label">Closing</div><div class="value ${s.closing < 0 ? "bad" : ""}">${inr(s.closing)}</div><div class="sub ${net < 0 ? "bad" : "good"}">${sign(net || 1)} ${inr(Math.abs(net))} this month</div></div>
    </div>${steps.length ? bar : ""}</div>`;
}

/** Numbers that sit outside the balance math. The user picks which ones show. */
// [key, label, value(s, r) → number|null, hint, better: 1 = higher is better, -1 = lower is better, 0 = no trend, fmt?]
const months = (n) => `${n} months`;
const MONTH_METRICS = [
  ["regular_expense", "Regular expense", (s) => s.regular_expense, "Spending without one-offs, annual items or investments", -1],
  ["regular_net", "Regular income − regular expense", (s) => s.regular_net, "What a normal month leaves over (or takes from savings)", 1],
  ["total_spend", "All spending", (s) => s.monthly_expense + s.annual_expense, "Regular + one-off + annual items", -1],
  ["oneoff_net", "One-off income − one-off expense", (s) => s.oneoff_inflow - s.oneoff_expense, "", 1],
  ["fixed_total", "Total monthly fixed", (s) => s.commitments_total, "All monthly commitments, paid or not", -1],
  ["pending", "Commitments still due", (s) => s.commitments_pending, "Monthly commitments not yet marked paid", 0],
  ["card_payments", "Card bills paid", (s) => s.card_payments, "Payments from the bank to credit cards", 0],
  ["burn", "3-month average burn", (s, r) => r.burn, "Spending incl. annual items minus regular income", -1],
  ["runway", "Runway", (s, r) => r.months, "How long bank balance + liquid savings last at the 3-month average burn", 1, months],
];
// Values a custom formula can use: [variable, label, value(s, r)].
const FORMULA_VARS = [
  ["regular_income", "Regular income", (s) => s.regular_inflow],
  ["oneoff_income", "One-off income", (s) => s.oneoff_inflow],
  ["from_savings", "From savings", (s) => s.drawn_from_savings],
  ["regular_expense", "Regular expense", (s) => s.regular_expense],
  ["oneoff_expense", "One-off expense", (s) => s.oneoff_expense],
  ["annual_items", "Annual items", (s) => s.annual_expense],
  ["investments", "Investments", (s) => s.investments],
  ["all_spending", "All spending", (s) => s.monthly_expense + s.annual_expense],
  ["regular_net", "Regular income − regular expense", (s) => s.regular_net],
  ["monthly_fixed", "Total monthly fixed", (s) => s.commitments_total],
  ["commitments_due", "Commitments still due", (s) => s.commitments_pending],
  ["card_bills_paid", "Card bills paid", (s) => s.card_payments],
  ["opening", "Opening balance", (s) => s.opening],
  ["closing", "Closing balance", (s) => s.closing],
  ["burn", "3-month average burn", (s, r) => r.burn],
  ["savings", "Bank + liquid savings", (s, r) => r.savings],
  ["runway", "Runway (months)", (s, r) => r.months],
];
const FORMULA_VAR_NAMES = FORMULA_VARS.map(([k]) => k);
const formulaVars = (s, r) => Object.fromEntries(FORMULA_VARS.map(([k, , f]) => [k, f(s, r)]));
const METRIC_FORMATS = {
  money: ["Amount", inr],
  percent: ["Percent", (n) => `${n}%`],
  number: ["Plain number", (n) => n.toLocaleString("en-IN")],
  months: ["Months", months],
};

/** The user's own formulas, kept in their (encrypted) settings record so they follow the account. */
const customMetrics = () => (settingsRec()?.data.custom_metrics || []);
async function saveCustomMetrics(list) {
  const rec = settingsRec();
  await store.save({ id: rec.id, type: "settings", data: { ...rec.data, custom_metrics: list } });
  saves++;
}
/** Built-in and custom metrics in one shape: [key, label, value, hint, better, fmt, custom?]. */
function allMetrics() {
  return [...MONTH_METRICS, ...customMetrics().map((m) => [
    "c:" + m.id, m.label, (s, r) => F.evaluate(m.formula, formulaVars(s, r)), m.formula, +m.better || 0, (METRIC_FORMATS[m.format] || METRIC_FORMATS.money)[1], m,
  ])];
}
const fmtValue = (fmt, n) => (n == null ? "–" : fmt(fmt === inr ? Math.round(n) : Math.round(n * 10) / 10));

/** Add or edit a custom number. */
function customMetricSheet(m, s, r) {
  const isNew = !m;
  m = m || { label: "", formula: "", format: "money", better: 0 };
  const vars = formulaVars(s, r);
  const FUNCS = [["pct(a, b)", "pct(", "a as a percent of b"], ["avg(a, b, …)", "avg(", "Average"], ["min(a, b)", "min(", "Smaller of"], ["max(a, b)", "max(", "Larger of"], ["abs(a)", "abs(", "Ignore the sign"], ["round(a, 1)", "round(", "Round to decimals"]];
  const back = document.createElement("div");
  back.className = "ml-back mx-sheet-back";
  back.innerHTML = `<form class="ml-sheet mx-sheet" role="dialog" aria-modal="true" aria-label="${isNew ? "Create" : "Edit"} custom number">
    <div class="ml-grab" aria-hidden="true"></div><div class="row"><h3>${isNew ? "Create a custom number" : "Edit custom number"}</h3><span class="spacer"></span><button type="button" class="pin-x sheet-x ml-x" aria-label="Close">✕</button></div>
    <div class="ml-field"><label class="ml-lbl" for="cm-label">Name</label><input id="cm-label" value="${esc(m.label)}" placeholder="e.g. Savings rate" autocomplete="off"></div>
    <div class="ml-field"><label class="ml-lbl" for="cm-formula">Formula</label><textarea id="cm-formula" rows="2" spellcheck="false" placeholder="e.g. pct(regular_net, regular_income)">${esc(m.formula)}</textarea>
      <div class="mx-preview" id="cm-preview" aria-live="polite"></div></div>
    <div class="mx-chips"><span class="ml-lbl">Numbers (tap to insert)</span>${FORMULA_VARS.map(([k, l]) => `<button type="button" class="mx-chip" data-ins="${k}" title="${k} · this month ${vars[k] == null ? "–" : esc(inr(Math.round(vars[k])))}">${esc(l)}</button>`).join("")}</div>
    <div class="mx-chips"><span class="ml-lbl">Maths</span>${[["+", "+"], ["−", "-"], ["×", "*"], ["÷", "/"], ["(", "("], [")", ")"]].map(([l, ins]) => `<button type="button" class="mx-chip op" data-ins="${ins}">${l}</button>`).join("")}${FUNCS.map(([l, ins, t]) => `<button type="button" class="mx-chip op" data-ins="${ins}" title="${t}">${l}</button>`).join("")}</div>
    <div class="row mx-opts">
      <div class="ml-field"><label class="ml-lbl" for="cm-format">Show as</label><select id="cm-format">${Object.entries(METRIC_FORMATS).map(([k, [l]]) => `<option value="${k}" ${m.format === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="ml-field"><label class="ml-lbl" for="cm-better">Compared with year average</label><select id="cm-better">${[[1, "Higher is better"], [-1, "Lower is better"], [0, "No trend arrow"]].map(([v, l]) => `<option value="${v}" ${(+m.better || 0) === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    </div>
    <p class="error ml-err" role="alert"></p>
    <div class="ml-actions"><span class="spacer"></span><button type="button" class="ml-cancel">Cancel</button><button type="submit" class="primary">${isNew ? "Create and show" : "Save"}</button></div></form>`;
  const { close } = openSheet(back);
  const form = back.querySelector("form"), $f = (sel) => form.querySelector(sel), fx = $f("#cm-formula"), err = $f(".ml-err");
  $f(".ml-cancel").onclick = () => close();
  $f(".ml-x").onclick = () => close();
  const preview = () => {
    const out = $f("#cm-preview");
    if (!fx.value.trim()) { out.textContent = ""; return; }
    try {
      F.parse(fx.value, FORMULA_VAR_NAMES);
      const v = F.evaluate(fx.value, vars);
      out.className = "mx-preview"; out.textContent = `This month: ${v == null ? "– (no data yet)" : fmtValue(METRIC_FORMATS[$f("#cm-format").value][1], v)}`;
    } catch (e) { out.className = "mx-preview bad"; out.textContent = e.message; }
  };
  fx.addEventListener("input", preview);
  $f("#cm-format").addEventListener("change", preview);
  form.querySelectorAll("[data-ins]").forEach((b) => (b.onclick = () => {
    const ins = b.dataset.ins, a = fx.selectionStart ?? fx.value.length, z = fx.selectionEnd ?? a;
    const before = fx.value.slice(0, a), pad = before && !/[\s(]$/.test(before) ? " " : "";
    const text = pad + ins + (/^[a-z_]+$/.test(ins) || "+-*/".includes(ins) ? " " : "");
    fx.value = before + text + fx.value.slice(z);
    fx.focus(); fx.selectionStart = fx.selectionEnd = a + text.length; preview();
  }));
  preview();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const label = $f("#cm-label").value.trim();
    if (!label) { err.textContent = "Give it a name."; return; }
    try { F.parse(fx.value, FORMULA_VAR_NAMES); } catch (e2) { err.textContent = e2.message; return; }
    const next = { id: m.id || crypto.randomUUID().slice(0, 8), label, formula: fx.value.trim(), format: $f("#cm-format").value, better: +$f("#cm-better").value };
    const on = $$("[data-mx-hide]").map((b) => b.dataset.mxHide);
    try {
      const list = customMetrics();
      await saveCustomMetrics(isNew ? [...list, next] : list.map((x) => (x.id === next.id ? next : x)));
    } catch (e2) { err.textContent = e2.message; return; }
    close();
    track(isNew ? "metric:custom_create" : "metric:custom_edit");
    if (isNew) await saveMxLayout({ month_metrics: [...on, "c:" + next.id] }).catch(() => {});
    monthSummary();
  };
  $f("#cm-label").focus();
}

/** Average of each shown metric over the other months of this year (up to the current month) that have data. */
function yearAverages(metrics) {
  const d = db(), year = S.period.slice(0, 4);
  const ps = [...new Set(d.transaction.map((t) => t.period))].filter((p) => p.startsWith(year) && p < S.period);
  const out = {};
  if (!ps.length || !metrics.length) return out;
  const rows = ps.map((p) => [E.summarize(d, p), E.runway(d, p)]);
  for (const [k, , f] of metrics) {
    const vals = rows.map(([s, r]) => f(s, r)).filter((v) => v != null && isFinite(v));
    if (vals.length) out[k] = vals.reduce((a, b) => a + b, 0) / vals.length;
  }
  return out;
}
const PENCIL = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const BIN = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
const MX_PER_ROW = 4;
/** Which "Other numbers" are shown and how they're arranged live in the settings record; older layouts saved in this browser are still read. */
function mxSetting(key, legacyKey) {
  const v = settingsRec().data[key];
  if (Array.isArray(v)) return v;
  try { const old = JSON.parse(localStorage.getItem(legacyKey)); if (Array.isArray(old)) return old; } catch (e) { /* ignore */ }
  return null;
}
async function saveMxLayout(patch) {
  const rec = settingsRec();
  await store.save({ id: rec.id, type: "settings", data: { ...rec.data, ...patch } });
  saves++;
}
/** Split the shown metric keys into the rows the user arranged; new keys fill the last row. */
function mxRows(keys) {
  let saved = [];
  const v = mxSetting("month_metric_rows", "monthMetricRows"); if (v) saved = v;
  const left = new Set(keys), rows = [];
  for (const r of saved) {
    const row = (Array.isArray(r) ? r : []).filter((k) => left.has(k) && left.delete(k)).slice(0, MX_PER_ROW);
    if (row.length) rows.push(row);
  }
  for (const k of keys) {
    if (!left.has(k)) continue;
    if (!rows.length || rows[rows.length - 1].length >= MX_PER_ROW) rows.push([]);
    rows[rows.length - 1].push(k);
  }
  return rows;
}
/** Which numbers are shown, and the "add a number" button + popover (shared by both layouts). */
function mxParts(addLabel) {
  let on = ["regular_expense", "regular_net", "pending"];
  const v = mxSetting("month_metrics", "monthMetrics"); if (v) on = v;
  const all = allMetrics();
  const shown = on.map((k) => all.find(([x]) => x === k)).filter(Boolean);
  const hidden = all.filter(([k, , , , , , c]) => !c && !on.includes(k));
  const customs = all.filter(([, , , , , , c]) => c);
  const customRows = customs.map(([k, l, , hint, , , c]) => {
    const isOn = on.includes(k);
    return `<div class="mx-crow"><button type="button" class="mx-opt" ${isOn ? "disabled" : `data-mx-show="${esc(k)}"`}><span>${esc(l)}${isOn ? ' <em class="mx-on">shown</em>' : ""}</span><small class="mx-code">${esc(hint)}</small></button>`
      + `<button type="button" class="mx-ico" data-mx-edit="${esc(c.id)}" aria-label="Edit ${esc(l)}" title="Edit">${PENCIL}</button>`
      + `<button type="button" class="mx-ico del" data-mx-del="${esc(c.id)}" aria-label="Delete ${esc(l)}" title="Delete">${BIN}</button></div>`;
  }).join("");
  const add = `<div class="mx-add-wrap"><button class="mx-add" id="mx-add" type="button" aria-expanded="false">${addLabel}</button>
    <div class="mx-pop" id="mx-pop" hidden>${hidden.map(([k, l, , hint]) => `<button type="button" class="mx-opt" data-mx-show="${k}"><span>${l}</span>${hint ? `<small>${esc(hint)}</small>` : ""}</button>`).join("")}
      ${customs.length ? `<div class="mx-sec">Your numbers</div>${customRows}` : ""}
      <button type="button" class="mx-opt mx-new" id="mx-new"><span>+ Create a custom number</span><small>Your own formula on these numbers: a percent, average, difference…</small></button></div></div>`;
  return { on, shown, add };
}
function extraMetrics(s, r) {
  const { shown, add } = mxParts("+ Add custom number");
  const avg = yearAverages(shown);
  const tileHtml = shown.map(([k, l, f, hint, better, fmt = inr]) => {
    // An average already smooths months out, so comparing it to the year average adds noise.
    const isAvg = /\b(average|avg)\b/i.test(l) || /\bavg\s*\(/i.test(hint || "");
    const v = f(s, r), a = isAvg ? null : avg[k]; // no trend arrow for averages, but the bar still shows
    let arrow = "";
    if (better && v != null && a != null && Math.round(v) !== Math.round(a)) {
      const good = (v > a) === (better > 0);
      arrow = `<span class="mx-trend ${good ? "good" : "bad"}" title="Compared with this year's average">${good ? "better" : "worse"}</span>`;
    }
    const avgHtml = avgBar(v, avg[k], fmt, S.period.slice(0, 4) + " avg");
    return `<div class="card metric mx-tile" data-mx-key="${esc(k)}" ${hint ? `title="${esc(hint)}"` : ""}><button class="mx-x" data-mx-hide="${esc(k)}" type="button" aria-label="Hide ${esc(l)}">×</button><div class="label">${esc(l)}</div><div class="value">${fmtValue(fmt, v)}${arrow}</div>${avgHtml}</div>`;
  });
  const rows = mxRows(shown.map(([k]) => k)), byKey = Object.fromEntries(shown.map(([k], i) => [k, tileHtml[i]]));
  if (rows.length && rows[rows.length - 1].length < MX_PER_ROW) rows[rows.length - 1].push(null); else rows.push([null]);
  return `<h2 class="mx-head">Other numbers</h2><div class="mx-grid">${rows.map((r) => `<div class="mx-row">${r.map((k) => (k ? byKey[k] : add)).join("")}</div>`).join("")}<div class="mx-row mx-newrow">Drop here for a new row</div></div>`;
}

/** Drag tiles to reorder them or move them between rows (mouse and touch). "Add a number" stays last.
 *  The tile floats under the pointer (kept inside the grid), a placeholder marks where it will land,
 *  and the other tiles slide and resize into place (FLIP animation). */
function mxDrag(grid, onSave) {
  if (!grid) return;
  const newRow = grid.querySelector(".mx-newrow"), addBox = grid.querySelector(".mx-add-wrap");
  const ANIM = "transform 180ms cubic-bezier(.2,.8,.2,1)";
  const realRows = () => [...grid.querySelectorAll(".mx-row:not(.mx-newrow)")];
  const items = () => [...grid.querySelectorAll(".mx-row > *")];
  // Drop empty rows and keep "Add a number" at the end of the last row (or alone on a new row if that one is full).
  const tidy = () => {
    realRows().forEach((r) => { if (!r.querySelector(".mx-tile, .mx-add-wrap, .mx-ph") || (r.children.length === 1 && r.contains(addBox))) r.remove(); });
    const rows = realRows(), last = rows[rows.length - 1];
    if (last && last.querySelectorAll(".mx-tile, .mx-ph").length < MX_PER_ROW) last.appendChild(addBox);
    else { const r = document.createElement("div"); r.className = "mx-row"; r.appendChild(addBox); grid.insertBefore(r, newRow); }
  };
  // Run a DOM change and animate every tile from where it was to where it ends up.
  const flip = (change) => {
    const first = new Map(items().map((el) => [el, el.getBoundingClientRect()]));
    change();
    const moved = [];
    for (const el of items()) {
      const a = first.get(el); if (!a) continue;
      el.style.transition = "none"; el.style.transform = "";
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const dx = a.left - b.left, dy = a.top - b.top, sx = a.width / b.width, sy = a.height / b.height;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
      el.style.transformOrigin = "0 0";
      el.style.transform = `translate(${dx}px,${dy}px) scale(${sx},${sy})`;
      moved.push(el);
    }
    if (!moved.length) return;
    void grid.offsetWidth; // commit the starting positions before animating to the new ones
    for (const el of moved) { el.style.transition = ANIM; el.style.transform = ""; }
  };
  grid.querySelectorAll(".mx-tile").forEach((tile) => tile.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    const x0 = e.clientX, y0 = e.clientY;
    let dragging = false, ph = null, offX = 0, offY = 0, px = x0, py = y0, raf = 0, w = 0, h = 0;
    const start = () => {
      dragging = true;
      const r = tile.getBoundingClientRect();
      offX = x0 - r.left; offY = y0 - r.top; w = r.width; h = r.height;
      ph = document.createElement("div"); ph.className = "mx-ph"; ph.style.minHeight = h + "px";
      flip(() => { tile.replaceWith(ph); grid.classList.add("mx-sorting"); });
      tile.classList.add("dragging");
      Object.assign(tile.style, { position: "fixed", left: "0", top: "0", width: w + "px", height: h + "px", margin: "0", zIndex: "50",
        pointerEvents: "none", transition: "none", transformOrigin: "50% 50%", transform: `translate3d(${r.left}px,${r.top}px,0)` });
      grid.appendChild(tile);
      try { tile.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    };
    // Where the floating tile sits, clamped so it never leaves the grid.
    const pos = () => {
      const g = grid.getBoundingClientRect();
      return {
        x: Math.min(Math.max(px - offX, g.left), Math.max(g.left, g.right - w)),
        y: Math.min(Math.max(py - offY, g.top), Math.max(g.top, g.bottom - h)),
      };
    };
    const place = (cx, cy) => {
      let row = null, best = Infinity;
      for (const r of grid.querySelectorAll(".mx-row")) {
        const b = r.getBoundingClientRect();
        const d = cy < b.top - 11 ? b.top - 11 - cy : cy > b.bottom + 11 ? cy - b.bottom - 11 : 0;
        if (d < best) { best = d; row = r; }
      }
      if (!row) return;
      if (row === newRow) {
        const cur = ph.parentNode;
        if (!cur.querySelector(".mx-tile") && cur.nextElementSibling === newRow) return; // already alone in the last row
        flip(() => { const r = document.createElement("div"); r.className = "mx-row"; grid.insertBefore(r, newRow); r.appendChild(ph); tidy(); });
        return;
      }
      const others = [...row.querySelectorAll(".mx-tile")];
      if (ph.parentNode !== row && others.length >= MX_PER_ROW) return; // row is full
      // Equal slots across the row keep the target stable while tiles resize, so nothing jitters.
      const slots = others.length + 1 + (row.contains(addBox) ? 1 : 0);
      const b = row.getBoundingClientRect();
      const idx = Math.max(0, Math.min(others.length, Math.floor(((cx - b.left) / b.width) * slots)));
      const before = others[idx] || (row.contains(addBox) ? addBox : null);
      if (ph.parentNode === row && ph.nextElementSibling === before) return;
      flip(() => { row.insertBefore(ph, before); tidy(); });
    };
    const frame = () => {
      raf = 0;
      const { x, y } = pos();
      tile.style.transform = `translate3d(${x}px,${y}px,0) scale(1.03)`;
      place(x + w / 2, y + h / 2);
    };
    const move = (ev) => {
      px = ev.clientX; py = ev.clientY;
      if (!dragging) { if (Math.hypot(px - x0, py - y0) < 6) return; start(); }
      ev.preventDefault();
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const up = () => {
      tile.removeEventListener("pointermove", move); tile.removeEventListener("pointerup", up); tile.removeEventListener("pointercancel", up);
      if (!dragging) return;
      if (raf) cancelAnimationFrame(raf);
      const t = ph.getBoundingClientRect();
      tile.style.transition = "transform 160ms ease-out";
      tile.style.transform = `translate3d(${t.left}px,${t.top}px,0)`;
      let done = false;
      const finish = () => {
        if (done) return; done = true;
        tile.removeAttribute("style"); tile.classList.remove("dragging");
        flip(() => { ph.replaceWith(tile); grid.classList.remove("mx-sorting"); tidy(); });
        onSave([...grid.querySelectorAll(".mx-row")].map((r) => [...r.querySelectorAll(".mx-tile")].map((x) => x.dataset.mxKey)).filter((r) => r.length));
      };
      tile.addEventListener("transitionend", finish, { once: true });
      setTimeout(finish, 220);
    };
    tile.addEventListener("pointermove", move); tile.addEventListener("pointerup", up); tile.addEventListener("pointercancel", up);
  }));
}

/** Card spending this month by category — only transactions on credit-card accounts. */
function cardCategoryChart(d) {
  const host = $("#cats"); if (!host) return;
  const cards = new Set(d.account.filter((a) => a.role === "card").map((a) => a.id));
  const by = {}, count = {};
  for (const t of d.transaction) {
    if (t.period !== S.period || !cards.has(t.account_id) || t.direction === "transfer") continue;
    const c = t.nature === "annual" ? "Annual" : t.category || "Other";
    by[c] = (by[c] || 0) + (t.direction === "in" ? -1 : 1) * (+t.amount || 0); // refunds reduce their category
    count[c] = (count[c] || 0) + 1;
  }
  const items = Object.entries(by).filter(([, v]) => Math.round(v) !== 0).sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label: label === "Annual" ? "Annual items" : label, value: Math.round(value), icon: catIcon(label), count: count[label] }));
  const total = items.reduce((x, i) => x + i.value, 0);
  const [y, m] = S.period.split("-").map(Number);
  const month = new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "long" });
  if (!cards.size) { host.innerHTML = ""; return; }
  host.innerHTML = `<div class="card"><h2>Card spending by category · ${month}</h2>
    <p class="muted">Breakdown of <strong>credit card spending only</strong> (${cards.size} card${cards.size > 1 ? "s" : ""}): ${money(total)} this month. Cash and bank payments such as rent, family transfers and household help aren't included. Refunds reduce their category.</p>
    <div id="catchart"></div></div>`;
  if (items.length) hbars($("#catchart"), { items, title: `Card spending by category, ${month}` });
  else $("#catchart").innerHTML = '<p class="muted">No card spending recorded this month.</p>';
}

// ================= phone: spreadsheets as lists =================
// Phones get a list (tap a row to edit it full screen); "⊞ Sheet" switches to the grid, "☰ Back to list" returns.
S.sheetViews = {};
function mountEditable(host, cfg) {
  if (!host) return null;
  if (isPhone() && !S.sheetViews[cfg.id]) {
    const keepY = () => { const y = scrollY; render(); requestAnimationFrame(() => scrollTo(0, y)); };
    mountRecordList(host, { ...cfg, refresh: keepY, onSheet: () => { S.sheetViews[cfg.id] = true; track("list:sheet:" + cfg.id); mountEditable(host, cfg); } });
    return null;
  }
  const g = mountGrid(host, cfg);
  if (isPhone()) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "ml-sheetbtn ml-back-list"; b.textContent = "☰ Back to list";
    b.onclick = () => { S.sheetViews[cfg.id] = false; mountEditable(host, cfg); };
    host.prepend(b);
  }
  return g;
}
const MON_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ================= Plan =================
function viewPlan() {
  const reg = P.averageRegularExpense(db(), S.period, 6);
  const fixedTotal = store.ofType("commitment").reduce((x, c) => x + (+c.data.amount || 0), 0);
  html(`
    ${reg.avg != null ? `<div class="kpis">
      <div class="metric"><div class="label">Regular expense</div><div class="value">${money(reg.avg)}</div><div class="sub">average of last ${reg.rows.length} months</div></div>
      <div class="metric"><div class="label">Fixed commitments</div><div class="value">${money(fixedTotal)}</div><div class="sub">planned below</div></div>
      <div class="metric"><div class="label">Day to day</div><div class="value">${money(Math.max(0, reg.avg - fixedTotal))}</div><div class="sub">regular expense − commitments</div></div>
    </div>` : ""}
    <div class="card"><h2>Monthly commitments</h2><p class="muted">Rent, help, tuition, family transfers. They show as "still to pay" each month until marked paid.</p><div id="g-cm"></div></div>
    <div class="card"><h2>Regular income</h2><div id="g-in"></div></div>
    <div class="card"><h2>Coming up (next 3 months)</h2><div id="upcoming"></div></div>`);
  const common = { blankRows: 3, remove: removeRec, period: () => S.period, onChange: planSummary };
  mountEditable($("#g-cm"), { ...common, id: "cm", label: "Monthly commitments", itemName: "commitment", rows: rowsOf("commitment"), save: saveRec("commitment"),
    listSub: (r) => [r.category, r.day ? `day ${r.day}` : ""].filter(Boolean).join(" · "),
    newRow: () => ({ category: "Household" }), meaningful: (x) => !!String(x.label || "").trim(),
    columns: [{ key: "label", label: "What", type: "text", width: 240 }, { key: "category", label: "Category", type: "select", width: 140, options: () => opts(E.CATEGORIES), icon: catIcon },
      { key: "day", label: "Day", type: "number", width: 60 }, { key: "amount", label: "Amount", type: "number", width: 120 }] });
  mountEditable($("#g-in"), { ...common, id: "in", label: "Regular income", itemName: "income source", rows: rowsOf("income"), save: saveRec("income"),
    listSub: (r) => [{ salary: "Salary", rent: "Rent", interest: "Interest", other: "Other" }[r.kind] || "", r.day ? `around day ${r.day}` : ""].filter(Boolean).join(" · "),
    newRow: () => ({ kind: "other" }), meaningful: (x) => !!String(x.label || "").trim(),
    columns: [{ key: "label", label: "Source", type: "text", width: 220 }, { key: "kind", label: "Kind", type: "select", width: 110, options: () => [["salary", "Salary"], ["rent", "Rent"], ["interest", "Interest"], ["other", "Other"]] },
      { key: "day", label: "Usual day", type: "number", width: 84 }, { key: "amount", label: "Amount", type: "number", width: 120 }] });
  planSummary();
}

function viewAnnualPlan() {
  const year = +S.period.slice(0, 4);
  html(`
    <div class="card"><h2>Annual items for ${year}</h2><p class="muted">School fees, insurance, taxes.</p><div id="g-an"></div><div id="annsum"></div></div>
    <div class="card"><h2>Coming up (next 3 months)</h2><div id="upcoming"></div></div>`);
  const common = { blankRows: 3, remove: removeRec, period: () => S.period, onChange: planSummary };
  const annStatus = (r) => { const a = E.annualStatus(db(), year).find((x) => x.id === r.id); return a ? `Paid ${inr(a.paid)} · <span class="${a.unpaid ? "bad" : "good"}">${a.unpaid ? inr(a.unpaid) + " left" : "fully paid"}</span>` : ""; };
  mountEditable($("#g-an"), { ...common, id: "an", label: "Annual items", itemName: "annual item", rows: rowsOf("annual", (x) => +x.year === year), save: saveRec("annual"),
    listSub: (r) => [r.due_month ? `Due ${MON_SHORT[(+r.due_month - 1) % 12] || r.due_month}` : "", r.mode === "cash" ? "Bank / cash" : "Card"].filter(Boolean).join(" · "), listExtra: annStatus,
    newRow: () => ({ year, mode: "card" }), meaningful: (x) => !!String(x.label || "").trim(),
    columns: [{ key: "label", label: "What", type: "text", width: 220 }, { key: "due_month", label: "Due month", type: "number", width: 84 },
      { key: "mode", label: "Paid by", type: "select", width: 110, options: () => [["card", "Card"], ["cash", "Bank / cash"]] },
      { key: "total", label: "Total", type: "number", width: 110 },
      { key: "_status", label: "Paid / unpaid", type: "readonly", width: 170, render: (row) => {
        const a = E.annualStatus(db(), year).find((x) => x.id === row.id); if (!a) return "";
        return `${inr(a.paid)} / <span class="${a.unpaid ? "bad" : "good"}">${inr(a.unpaid)}</span>`; } }] });
  planSummary();
}

function planSummary() {
  const d = db(), year = +S.period.slice(0, 4), annual = E.annualStatus(d, year), up = E.upcoming(d, S.period, 3);
  if ($("#annsum")) $("#annsum").innerHTML = `
    ${annual.some((a) => a.unpaid) ? `<h3 style="margin-top:16px">Record a payment</h3><div class="row"><select id="ap" style="width:auto">${annual.filter((a) => a.unpaid).map((a) => `<option value="${a.id}">${esc(a.label)} (${inr(a.unpaid)} left)</option>`).join("")}</select>
      <input id="apamt" type="number" placeholder="Amount" style="width:140px"><select id="apacc" style="width:auto">${accountOptions().map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select><button id="apgo">Add payment</button></div>` : ""}
    <p class="muted">Set aside each month for the rest of the year: <strong>${inr(annual.reduce((x, a) => x + a.unpaid, 0) / Math.max(1, 13 - (+S.period.slice(5))))}</strong></p>`;
  if ($("#upcoming")) $("#upcoming").innerHTML = up.length ? up.map((u) => `<div class="up-row"><span class="muted up-date">${u.period}</span><span class="up-label">${esc(u.label)}</span><span class="muted up-kind">${u.kind}</span><span class="num up-amt">${inr(u.amount)}</span></div>`).join("") : '<p class="muted">Nothing due.</p>';
  if ($("#apgo")) $("#apgo").onclick = async () => {
    const a = store.rows.get($("#ap").value).data, amt = +$("#apamt").value;
    if (!amt) return alert("Enter an amount.");
    const p = E.periodOf(today(), settingsRec().data);
    await store.save({ type: "transaction", period: p, data: { date: today(), period: p, description: a.label, account_id: $("#apacc").value, direction: "out", category: "Other", nature: "annual", amount: amt, annual_id: $("#ap").value } });
    saves++; render();
  };
}

// ================= Accounts =================
function viewAccounts() {
  html(`<div class="card"><h2>Accounts</h2>
    <p class="muted">Spending accounts make up your monthly opening and closing balance. Cards collect spending until you pay the bill (a transfer from a spending account). Savings and investments count towards runway.</p>
    <p class="muted">To retire an account, enter the month it closed in "Closed from". It then only appears in months where it has transactions.</p>
    <div id="g-ac"></div></div>
    <div class="card"><h2>Account icons</h2><p class="muted">Each account gets an icon for its type, and a name badge when we recognise the bank. You can upload your own image instead, such as your card's logo. It's encrypted with the rest of your data.</p>
    <div id="logos" class="logo-list"></div></div>`);
  const ROLE = { spending: "Spending", card: "Credit card", savings: "Savings", investment: "Investment", long_term: "Long-term", receivable: "Money lent" };
  mountEditable($("#g-ac"), { id: "ac", label: "Accounts", itemName: "account", onChange: logoList, blankRows: 3, rows: rowsOf("account"), save: saveRec("account"), period: () => S.period,
    listSub: (r) => [ROLE[r.role] || r.role, r.last4 ? `•••• ${r.last4}` : "", r.closed_from ? `closed from ${r.closed_from}` : ""].filter(Boolean).join(" · "),
    listAmount: (r) => (r.balance !== null && r.balance !== undefined && r.balance !== "" ? { value: +r.balance, label: "current" } : r.opening_balance !== null && r.opening_balance !== undefined && r.opening_balance !== "" ? { value: +r.opening_balance, label: `opening${r.opening_period ? " " + r.opening_period : ""}` } : null),
    newRow: () => ({ role: "spending", kind: "bank", opening_period: S.period }), meaningful: (x) => !!String(x.name || "").trim(),
    async remove(id) {
      if (store.ofType("transaction").some((t) => t.data.account_id === id || t.data.to_account_id === id)) throw new Error("This account has transactions. Delete or move them first.");
      await store.remove(id);
    },
    columns: [{ key: "name", label: "Name", type: "text", width: 200 },
      { key: "role", label: "Role", type: "select", width: 170, options: () => [["spending", "Spending"], ["card", "Credit card"], ["savings", "Savings"], ["investment", "Investment"], ["long_term", "Long-term (PPF, property)"], ["receivable", "Money lent"]] },
      { key: "opening_balance", label: "Opening balance", type: "number", width: 130 },
      { key: "opening_period", label: "From (YYYY-MM)", type: "text", width: 120 },
      { key: "balance", label: "Current balance (savings)", type: "number", width: 170 },
      { key: "closed_from", label: "Closed from (YYYY-MM)", type: "text", width: 150 },
      { key: "last4", label: "Last 4 digits (for SMS)", type: "text", width: 160 }] });
  logoList();
}

// ================= Year =================
function viewYear() {
  const year = S.year || +S.period.slice(0, 4);
  const d = db(), yv = P.yearView(d, year), ms = yv.months, t = yv.totals;
  const v = (m, k) => (m.hasData ? m[k] : null);
  const ROWS = [
    ["Opening balance", "opening"], ["Regular income", "regular_inflow"], ["Additional inflow", "oneoff_inflow"],
    ["Monthly spending", "monthly_expense"], ["Regular expense", "regular_expense", "sub", "Monthly spending without one-offs"], ["One-off expense", "oneoff_expense", "sub"],
    ["Annual items", "annual_expense"],
    ["Net monthly burn", "net_burn", "em", "Monthly spending − regular income"],
    ["Total out (burn + annual)", "total_out", "em", "What the month took from savings before investments and extra inflows"],
    ["Invested", "investments"], ["Closing balance", "closing"],
  ];
  const totalCol = (k) => (["opening", "closing"].includes(k) ? "" : money(t[k]));
  html(`
    <div class="row"><button id="py" aria-label="Previous year">←</button><h1 style="margin:0">${year}</h1><button id="ny" aria-label="Next year">→</button>
      <span class="muted">${yv.months_with_data} month${yv.months_with_data === 1 ? "" : "s"} with data</span></div>
    <div class="kpis" style="margin-top:12px">
      <div class="metric"><div class="label">Average regular expense</div><div class="value">${money(yv.avg_regular_expense)}</div><div class="sub">per month, no one-offs or annual items</div></div>
      <div class="metric"><div class="label">Average net burn</div><div class="value">${money(yv.avg_net_burn)}</div><div class="sub">per month, before annual items</div></div>
      <div class="metric"><div class="label">Annual items</div><div class="value">${money(t.annual_expense)}</div><div class="sub">paid this year</div></div>
      <div class="metric"><div class="label">Total out</div><div class="value">${money(t.total_out)}</div><div class="sub">burn + annual items</div></div>
      <div class="metric"><div class="label">Additional inflow</div><div class="value">${money(t.oneoff_inflow)}</div><div class="sub">one-off money in</div></div>
      <div class="metric"><div class="label">Invested</div><div class="value">${money(t.investments)}</div><div class="sub">not counted as spending</div></div>
    </div>
    <div class="card"><h2>Spending and money in, by month</h2>
      <p class="muted">Bars are what went out; the line is what came in. Where the line sits above a bar, that month added to savings.</p>
      <div id="ychart"></div>
      <h3 class="chart-h">Net monthly burn</h3><div id="bchart"></div></div>
    <div class="card"><h2>Year at a glance</h2><p class="muted">Click a month to open it. Notes save as you type.</p>
      <div class="yt-wrap"><table class="yt"><thead><tr><th class="rowh"></th>${ms.map((m) => `<th><a href="#" data-goto="${m.period}">${m.label}</a></th>`).join("")}<th>${year}</th></tr></thead><tbody>
      ${ROWS.map(([label, k, cls, hint]) => `<tr class="${cls || ""}"><th class="rowh" ${hint ? `title="${esc(hint)}"` : ""}>${label}</th>${ms.map((m) => {
        const x = v(m, k); return `<td class="${x == null ? "nodata" : x < 0 && (k === "net_burn" || k === "total_out") ? "neg" : ""}">${x == null ? "–" : money(x)}</td>`; }).join("")}<td>${totalCol(k)}</td></tr>`).join("")}
      <tr><th class="rowh">Notes</th>${ms.map((m) => `<td class="note"><textarea data-note="${m.period}" aria-label="Note for ${m.label}">${esc(m.note)}</textarea></td>`).join("")}<td></td></tr>
      </tbody></table></div></div>`);
  $("#py").onclick = () => { S.year = year - 1; render(); periodEnter("m-back"); };
  $("#ny").onclick = () => { S.year = year + 1; render(); periodEnter("m-fwd"); };
  $$("[data-goto]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); S.period = a.dataset.goto; S.tab = "month"; renderTabs(); render(); }));
  const timers = {};
  $$("[data-note]").forEach((ta) => (ta.oninput = () => {
    clearTimeout(timers[ta.dataset.note]);
    timers[ta.dataset.note] = setTimeout(async () => {
      const period = ta.dataset.note, existing = store.ofType("note").find((n) => n.data.period === period);
      const text = ta.value.trim();
      if (!text && existing) await store.remove(existing.id);
      else if (text) await store.save({ id: existing ? existing.id : undefined, type: "note", period, data: { period, text } });
    }, 600);
  }));
  // One chart, one scale: spending stacked as bars, money in as a line, so the gap between them is the month's surplus.
  stackedBars($("#ychart"), {
    title: `Spending against money in, ${year}`, height: 280,
    labels: ms.map((m) => m.label.slice(0, 3)),
    stacks: [{ name: "Regular expense", color: "var(--series-1)", values: ms.map((m) => v(m, "regular_expense")) },
             { name: "One-off expense", color: "var(--series-4)", values: ms.map((m) => v(m, "oneoff_expense")) },
             { name: "Annual items", color: "var(--series-2)", values: ms.map((m) => v(m, "annual_expense")) }],
    line: { name: "Money in (regular + additional)", color: "var(--series-3)", values: ms.map((m) => { const a = v(m, "regular_inflow"), b = v(m, "oneoff_inflow"); return a == null && b == null ? null : (a || 0) + (b || 0); }) },
  });
  // Net burn bars + running average. Months after the last one with data are projected:
  // a straight-line trend of the actual burns fills them in, and the average carries on (dashed).
  const burn = ms.map((m) => v(m, "net_burn"));
  const last = burn.reduce((a, x, i) => (x != null ? i : a), -1);
  const pts = burn.map((x, i) => [i, x]).filter(([, x]) => x != null);
  const n = pts.length, mx = pts.reduce((a, [i]) => a + i, 0) / (n || 1), my = pts.reduce((a, [, y]) => a + y, 0) / (n || 1);
  const den = pts.reduce((a, [i]) => a + (i - mx) ** 2, 0);
  const slope = den ? pts.reduce((a, [i, y]) => a + (i - mx) * (y - my), 0) / den : 0;
  let sum = 0, cnt = 0;
  const avg = burn.map((x, i) => {
    if (last < 0) return null;
    const val = i <= last ? x : my + slope * (i - mx);
    if (val == null) return cnt ? sum / cnt : null;
    sum += val; cnt++; return sum / cnt;
  });
  stackedBars($("#bchart"), {
    title: `Net monthly burn and running average, ${year}`, height: 220,
    labels: ms.map((m) => m.label.slice(0, 3)),
    stacks: [{ name: "Net monthly burn", color: "var(--series-2)", negColor: "var(--series-3)", values: burn }],
    line: { name: "Running average", color: "var(--series-1)", values: avg, projectFrom: last + 1 },
  });
}

function logoList() {
  const host = $("#logos"); if (!host) return;
  host.innerHTML = store.ofType("account").map((a) => `<div class="row"><span class="row" style="gap:6px;color:var(--text)">${acctIcon(a)} ${esc(a.data.name)}</span><span class="spacer"></span>
    <label class="link" style="margin:0;cursor:pointer;color:var(--accent)">Upload image<input type="file" accept="image/*" data-logo="${a.id}" hidden></label>
    ${a.data.logo ? `<button class="link" data-nologo="${a.id}">Remove</button>` : ""}</div>`).join("") || '<p class="muted">No accounts yet.</p>';
  host.querySelectorAll("[data-logo]").forEach((inp) => (inp.onchange = async () => {
    const file = inp.files[0]; if (!file) return;
    try {
      const img = await createImageBitmap(file);
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const k = Math.min(64 / img.width, 64 / img.height), w = img.width * k, h = img.height * k;
      c.getContext("2d").drawImage(img, (64 - w) / 2, (64 - h) / 2, w, h);
      const a = store.rows.get(inp.dataset.logo);
      await store.save({ id: a.id, type: "account", data: { ...a.data, logo: c.toDataURL("image/png") } });
      logoList();
    } catch (e) { alert("That image couldn't be read. Try a PNG or JPG."); }
  }));
  host.querySelectorAll("[data-nologo]").forEach((b) => (b.onclick = async () => {
    const a = store.rows.get(b.dataset.nologo); const { logo, ...rest } = a.data;
    await store.save({ id: a.id, type: "account", data: rest }); logoList();
  }));
}

const REVIEW_CARDS_META = [
  ["headlines", "Headlines", "L", true],
  ["in_vs_out", "Money in vs money out", "M", true],
  ["where_it_goes", "Where your money goes", "M", true],
  ["trends", "Category trends", "M", true],
  ["merchants", "Top places", "M", true],
  ["regular", "Regular expense", "M", true],
  ["runway", "Runway: what if…", "L", true],
  ["savings_rate", "Savings rate", "M", true],
  ["annual", "Annual items", "M", true],
  ["year_table", "Year at a glance (12-month table)", "L", false],
];

function getReviewBoard() {
  const st = settingsRec().data;
  const key = isPhone() ? "review_board_phone" : "review_board";
  let board = Array.isArray(st[key]) && st[key].length ? st[key].map((c) => ({ ...c })) : REVIEW_CARDS_META.filter(([, , , defOn]) => defOn).map(([type, , size]) => ({ type, size }));
  for (const p of pinsList()) {
    const pType = "pin:" + p.id;
    if (!board.some((c) => c.type === pType) && !(st.review_hidden_pins || []).includes(p.id)) {
      board.unshift({ type: pType, size: "M", pin: p });
    } else {
      const hit = board.find((c) => c.type === pType);
      if (hit) hit.pin = p;
    }
  }
  return board.filter((c) => !c.type.startsWith("pin:") || c.pin);
}

async function saveReviewBoard(board) {
  const s = settingsRec();
  const key = isPhone() ? "review_board_phone" : "review_board";
  const cleanBoard = board.map(({ type, size }) => ({ type, size }));
  const hiddenPins = pinsList().map((p) => p.id).filter((id) => !cleanBoard.some((c) => c.type === "pin:" + id));
  await store.save({ id: s.id, type: "settings", data: { ...s.data, [key]: cleanBoard, review_hidden_pins: hiddenPins } });
  saves++;
}

// ================= Insights / Customizable Review Board =================
function viewInsights() {
  const d = db();
  const last = N.latestPeriod(d);
  if (!last) { html('<div class="card"><h1>Review</h1><p class="muted">Add or import a few months of transactions and your review board will appear here.</p></div>'); return; }
  const now = E.periodOf(today(), settingsRec().data);
  const end = last < now ? last : now;
  const win = S.insWin || 12;
  const ps = N.windowPeriods(d, end, win);
  const split = N.natureSplit(d, ps), trends = N.categoryTrends(d, end), merchants = N.topMerchants(d, ps, 8);
  const year = S.year || +end.slice(0, 4), annual = N.annualCalendar(d, year, end), commits = N.commitmentsYearly(d, end);
  const heads = N.headlines({ split, trends, merchants, annual });
  const COLORS = { fixed: "var(--series-1)", flexible: "var(--series-3)", annual: "var(--series-2)", oneoff: "var(--series-4)" };
  const fromLabel = P.periodLabel(ps[0]), toLabel = P.periodLabel(end);
  const arrow = (t) => (t.change === null ? "–" : `${t.diff > 0 ? "▲" : t.diff < 0 ? "▼" : ""} ${money(Math.abs(t.diff))}${t.before >= 2000 ? ` (${t.change > 0 ? "+" : ""}${t.change}%)` : ""}`);
  const board = getReviewBoard();
  const editing = !!S.editReview;
  const allPossible = [
    ...pinsList().map((p) => ["pin:" + p.id, `📌 ${p.title}`, "M"]),
    ...REVIEW_CARDS_META.map(([k, l, sz]) => [k, l, sz]),
  ];
  const hiddenCards = allPossible.filter(([k]) => !board.some((c) => c.type === k));

  const cardCtrl = (c, idx) => editing ? `<div class="rv-ctrl">
    ${["S", "M", "L"].map((sz) => `<button type="button" class="rv-sz ${c.size === sz ? "on" : ""}" data-rsz="${idx}:${sz}" title="Size ${sz}">${sz}</button>`).join("")}
    <button type="button" class="rv-mv" data-rmv="${idx}:-1" title="Move earlier" ${idx === 0 ? "disabled" : ""}>←</button>
    <button type="button" class="rv-mv" data-rmv="${idx}:1" title="Move later" ${idx === board.length - 1 ? "disabled" : ""}>→</button>
    <button type="button" class="rv-x" data-rhid="${idx}" title="Hide card">✕</button>
  </div>` : "";

  html(`
    <div class="row" style="margin-bottom:6px"><h1 style="margin:0">Review</h1><span class="spacer"></span>
      <div class="seg" role="group" aria-label="Scope">${[[1, "Month"], [3, "3M"], [6, "6M"], [12, "Year"]].map(([n, l]) => `<button type="button" data-win="${n}" class="${n === win ? "on" : ""}" aria-pressed="${n === win}">${l}</button>`).join("")}</div>
      <button type="button" id="rv-edit" class="${editing ? "primary" : ""}">${editing ? "✓ Done editing" : "✎ Edit board"}</button>
    </div>
    <p class="muted" style="margin-top:0">${fromLabel} to ${toLabel} · ${ps.length} month${ps.length > 1 ? "s" : ""}. ${editing ? "Resize cards (S/M/L), reorder with arrows, or hide/add cards below." : "Customise which cards appear with Edit board."}</p>
    ${editing && hiddenCards.length ? `<div class="card rv-add-bar"><strong>+ Add card to board:</strong> <div class="msg-chips" style="margin-top:6px">${hiddenCards.map(([k, l, sz]) => `<button type="button" class="chat-chip" data-radd="${esc(k)}:${sz}">+ ${esc(l)}</button>`).join("")}</div></div>` : ""}
    <div class="rv-board" id="rv-board">
      ${board.map((c, idx) => `<div class="rv-card" data-size="${c.size || "M"}" data-rctype="${esc(c.type)}" data-rcidx="${idx}">${cardCtrl(c, idx)}<div class="rv-body" id="rvb-${idx}"></div></div>`).join("")}
    </div>`);

  $$("[data-win]").forEach((b) => (b.onclick = () => { S.insWin = +b.dataset.win; render(); }));
  $("#rv-edit").onclick = () => { S.editReview = !S.editReview; render(); };
  $$("[data-rsz]").forEach((b) => (b.onclick = async () => {
    const [i, sz] = b.dataset.rsz.split(":");
    board[+i].size = sz;
    await saveReviewBoard(board); render();
  }));
  $$("[data-rmv]").forEach((b) => (b.onclick = async () => {
    const [i, d] = b.dataset.rmv.split(":").map(Number);
    const j = i + d;
    if (j < 0 || j >= board.length) return;
    [board[i], board[j]] = [board[j], board[i]];
    await saveReviewBoard(board); render();
  }));
  $$("[data-rhid]").forEach((b) => (b.onclick = async () => {
    board.splice(+b.dataset.rhid, 1);
    await saveReviewBoard(board); render();
  }));
  $$("[data-radd]").forEach((b) => (b.onclick = async () => {
    const idx = b.dataset.radd.lastIndexOf(":");
    const type = b.dataset.radd.slice(0, idx), size = b.dataset.radd.slice(idx + 1);
    board.push({ type, size });
    await saveReviewBoard(board); render();
  }));

  board.forEach((c, idx) => {
    const host = $("#rvb-" + idx); if (!host) return;
    if (c.type.startsWith("pin:") && c.pin) {
      const p = c.pin;
      host.innerHTML = `<div class="card"><div class="pin-head"><strong>📌 ${esc(p.title)}</strong><span class="spacer"></span><button type="button" class="pin-x" data-unpin="${p.id}" title="Unpin">✕</button></div><div class="pin-body muted">…</div><small class="pin-src">“${esc(p.cmd)}”</small></div>`;
      host.querySelector("[data-unpin]").onclick = () => removePin(p.id);
      const body = host.querySelector(".pin-body");
      runPinned(p.cmd, end).then((r) => {
        if (!r || r.err) { body.textContent = r?.text || "This question no longer works."; return; }
        const t = r.table; body.classList.remove("muted");
        body.innerHTML = `${r.text ? `<p class="pin-text">${esc(r.text)}</p>` : ""}${t && t.rows.length ? `<table class="msg-table"><tbody>${t.rows.slice(0, 6).map(([l, v]) => `<tr><td>${esc(l)}</td><td class="num">${esc(v)}</td></tr>`).join("")}</tbody>${t.total ? `<tfoot><tr><td>${esc(t.total[0])}</td><td class="num">${esc(t.total[1])}</td></tr></tfoot>` : ""}</table>` : ""}${r.chart ? '<div class="msg-chart"></div>' : ""}`;
        if (r.chart) try { r.chart(body.querySelector(".msg-chart")); } catch (e) { /* ignore */ }
      });
      return;
    }
    if (c.type === "headlines") {
      if (!heads.length) { host.closest(".rv-card").hidden = !editing; host.innerHTML = `<div class="card"><p class="muted">No headline alerts for this period.</p></div>`; return; }
      host.innerHTML = `<div class="ins-heads" style="margin:0">${heads.map((h) => `<div class="ins-head ${h.tone}"><strong>${esc(h.title)}</strong><span>${esc(h.body)}</span></div>`).join("")}</div>`;
    } else if (c.type === "in_vs_out") {
      const yv = P.yearView(d, year), ms = yv.months;
      const v = (m, k) => (m.hasData ? m[k] : null);
      host.innerHTML = `<div class="card"><h2>Money in vs money out · ${year}</h2>
        <p class="muted">Bars are spending; line is money in.</p>
        <div class="rv-ychart"></div></div>`;
      const chHost = host.querySelector(".rv-ychart");
      if (isPhone()) {
        const items = ms.filter((m) => m.hasData).map((m) => ({ label: m.label.slice(0, 3), value: (m.regular_expense || 0) + (m.oneoff_expense || 0) + (m.annual_expense || 0), count: m.regular_inflow ? `In ${money(m.regular_inflow)}` : "" }));
        if (items.length) hbars(chHost, { items, title: `Spending by month, ${year}` });
        else chHost.innerHTML = '<p class="muted">No data yet.</p>';
      } else {
        stackedBars(chHost, {
          title: `Spending against money in, ${year}`, height: 220,
          labels: ms.map((m) => m.label.slice(0, 3)),
          stacks: [{ name: "Regular expense", color: "var(--series-1)", values: ms.map((m) => v(m, "regular_expense")) },
                   { name: "One-off expense", color: "var(--series-4)", values: ms.map((m) => v(m, "oneoff_expense")) },
                   { name: "Annual items", color: "var(--series-2)", values: ms.map((m) => v(m, "annual_expense")) }],
          line: { name: "Money in", color: "var(--series-3)", values: ms.map((m) => { const a = v(m, "regular_inflow"), b = v(m, "oneoff_inflow"); return a == null && b == null ? null : (a || 0) + (b || 0); }) },
        });
      }
    } else if (c.type === "where_it_goes") {
      host.innerHTML = `<div class="card"><h2>Where your money goes</h2>
        <p class="muted">${money(split.total)} over ${ps.length} month${ps.length > 1 ? "s" : ""} (~${money(Math.round(split.total / Math.max(1, ps.length)))}/mo).</p>
        <div class="segbar" role="img" aria-label="${split.groups.map((g) => `${g.label} ${g.pct}%`).join(", ")}">${split.groups.filter((g) => g.amount > 0).map((g) => `<span style="flex:${g.amount};background:${COLORS[g.key]}" title="${esc(g.label)} ${g.pct}%"></span>`).join("")}</div>
        <div class="yt-wrap"><table class="yt ins-t"><thead><tr><th class="rowh">Type</th><th>Per month</th><th>Share</th><th>Total</th></tr></thead><tbody>
        ${split.groups.map((g) => `<tr><th class="rowh"><i class="swatch" style="--c:${COLORS[g.key]}"></i>${g.label}</th><td>${money(g.monthly)}</td><td>${g.pct}%</td><td>${money(g.amount)}</td></tr>`).join("")}
        </tbody></table></div></div>`;
    } else if (c.type === "trends") {
      host.innerHTML = `<div class="card"><h2>Category trends</h2>
        <p class="muted">Last 3 months vs 6 months before.</p>
        <div class="yt-wrap"><table class="yt ins-t"><thead><tr><th class="rowh">Category</th><th>Recent</th><th>Before</th><th>Change</th></tr></thead><tbody>
        ${trends.map((t) => `<tr class="${t.flag ? "flag-" + t.flag : ""}"><th class="rowh">${catIcon(t.category)}${esc(t.category)}</th><td>${money(t.recent)}</td><td>${t.before === null ? "–" : money(t.before)}</td><td class="${t.flag === "up" ? "bad" : t.flag === "down" ? "good" : ""}">${arrow(t)}</td></tr>`).join("")}
        </tbody></table></div></div>`;
    } else if (c.type === "merchants") {
      host.innerHTML = `<div class="card"><h2>Top day-to-day places</h2><div class="rv-merch"></div></div>`;
      const mHost = host.querySelector(".rv-merch");
      if (merchants.length) hbars(mHost, { title: "Top day-to-day merchants", items: merchants.map((m) => ({ label: `${m.label}`, value: m.amount, count: m.count, icon: catIcon(m.category) })) });
      else mHost.innerHTML = '<p class="muted">No day-to-day spending in this period.</p>';
    } else if (c.type === "regular") {
      host.id = "ins-regular";
      regularSection(d, ps);
    } else if (c.type === "runway") {
      host.id = "ins-runway";
      runwaySection(d, now, ps);
      if (!host.innerHTML.trim() && !editing) host.closest(".rv-card").hidden = true;
    } else if (c.type === "savings_rate") {
      host.id = "ins-rate";
      savingsRateSection(d, ps);
      if (!host.innerHTML.trim() && !editing) host.closest(".rv-card").hidden = true;
    } else if (c.type === "annual") {
      host.innerHTML = `<div class="card"><h2>Annual items in ${year}</h2>
        <p class="muted">${money(annual.total)} this year · set aside <strong>${money(annual.setAside)}</strong>/mo.</p>
        <div class="rv-annchart"></div></div>`;
      stackedBars(host.querySelector(".rv-annchart"), { title: `Annual items by month, ${year}`, height: 180,
        labels: annual.months.map((m) => P.periodLabel(`${year}-${String(m.month).padStart(2, "0")}`).slice(0, 3)),
        stacks: [{ name: "Paid", color: "var(--series-2)", values: annual.months.map((m) => m.paid) }, { name: "Still due", color: "var(--series-4)", values: annual.months.map((m) => m.due) }] });
    } else if (c.type === "year_table") {
      const yHost = document.createElement("div");
      host.appendChild(yHost);
      renderYearTableInto(yHost, d, year);
    }
  });
  // Phones: the first few cards, the rest one tap away (the full board is ~17,000px tall on a phone).
  const SHOW = 4, shown = $$(".rv-card").filter((el) => !el.hidden);
  if (isPhone() && !editing && !S.rvAll && shown.length > SHOW + 1) {
    const extra = shown.slice(SHOW);
    extra.forEach((el) => { el.hidden = true; });
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "ml-add rv-showmore";
    btn.textContent = `Show ${extra.length} more card${extra.length > 1 ? "s" : ""}`;
    btn.onclick = () => { S.rvAll = true; extra.forEach((el) => { el.hidden = false; }); btn.hidden = true; root.querySelectorAll(".yt-wrap").forEach((w) => w.dispatchEvent(new Event("scroll"))); };
    $("#rv-board").after(btn);
  }
}

function renderYearTableInto(host, d, year) {
  const yv = P.yearView(d, year), ms = yv.months, t = yv.totals;
  const v = (m, k) => (m.hasData ? m[k] : null);
  const ROWS = [
    ["Opening balance", "opening"], ["Regular income", "regular_inflow"], ["Additional inflow", "oneoff_inflow"],
    ["Monthly spending", "monthly_expense"], ["Regular expense", "regular_expense", "sub"], ["One-off expense", "oneoff_expense", "sub"],
    ["Annual items", "annual_expense"], ["Net monthly burn", "net_burn", "em"], ["Total out (burn + annual)", "total_out", "em"],
    ["Invested", "investments"], ["Closing balance", "closing"],
  ];
  const totalCol = (k) => (["opening", "closing"].includes(k) ? "" : money(t[k]));
  host.innerHTML = `<div class="card"><div class="row"><h2 style="margin:0">Year at a glance · ${year}</h2><span class="spacer"></span><button type="button" id="py2">← ${year - 1}</button><button type="button" id="ny2">${year + 1} →</button></div>
    <div class="yt-wrap" style="margin-top:8px"><table class="yt"><thead><tr><th class="rowh"></th>${ms.map((m) => `<th><a href="#" data-goto="${m.period}">${m.label}</a></th>`).join("")}<th>${year}</th></tr></thead><tbody>
    ${ROWS.map(([label, k, cls]) => `<tr class="${cls || ""}"><th class="rowh">${label}</th>${ms.map((m) => {
      const x = v(m, k); return `<td class="${x == null ? "nodata" : x < 0 && (k === "net_burn" || k === "total_out") ? "neg" : ""}">${x == null ? "–" : money(x)}</td>`; }).join("")}<td>${totalCol(k)}</td></tr>`).join("")}
    </tbody></table></div></div>`;
  host.querySelector("#py2").onclick = () => { S.year = year - 1; render(); };
  host.querySelector("#ny2").onclick = () => { S.year = year + 1; render(); };
  host.querySelectorAll("[data-goto]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); S.period = a.dataset.goto; S.tab = "month"; renderTabs(); render(); }));
}

const monthsText = (m) => (m === Infinity ? "doesn't run out" : `${m >= 10 ? Math.round(m) : Math.round(m * 10) / 10} months`);
const untilText = (now, m) => (m === Infinity ? "income covers spending" : `until about ${P.periodLabel(E.shiftPeriod(now, Math.floor(m)))}`);
/** A runway gain in plain words: "+2.4 months", or "+17 days" when under a month. */
const gainText = (g) => (g >= 1 ? `+${Math.round(g * 10) / 10} months` : g > 0 ? `+${Math.max(1, Math.round(g * 30.4))} days` : "no change");

/** Runway what-ifs, biggest levers, drawdown and actual-vs-plan. For people drawing on savings. */
function runwaySection(d, now, ps) {
  const host = $("#ins-runway"), settings = settingsRec().data;
  const opts = { ...P.defaultProjection(d, now), ...(settings.projection || {}) };
  if (!(opts.burn > 0)) { host.innerHTML = ""; return; }
  const info = P.currentLiquid(d, now), start = opts.start_override != null ? opts.start_override : info.amount;
  const flex = N.categoryMonthly(d, ps.slice(-6)).reduce((x, c) => x + c.monthly, 0);
  const fixed = N.commitmentsYearly(d, now).reduce((x, c) => x + c.monthly, 0);
  const base = N.runwayMonths(d, opts, now, start), dd = N.drawdown(opts, start);
  const levers = N.biggestLevers(d, opts, now, start, ps.slice(-6), 20).slice(0, 10);
  const plan = N.burnVsPlan(d, ps.slice(-6), opts.burn), avgActual = Math.round(plan.reduce((x, r) => x + r.actual, 0) / Math.max(1, plan.length));
  host.innerHTML = `<div class="card"><h2>Runway: what if…</h2>
    <p class="muted">From ${money(start)} of liquid savings (${esc(opts.start_override != null ? "as entered" : info.source)}), at your planned burn of ${money(opts.burn)} a month plus ${money(opts.annual_base)} of annual items a year. Change the plan on the Savings tab.</p>
    <div class="kpis">
      <div class="metric"><div class="label">Runway now</div><div class="value">${monthsText(base)}</div><div class="sub">${untilText(now, base)}</div></div>
      <div class="metric"><div class="label">Yearly drawdown</div><div class="value">${money(dd.yearly)}</div><div class="sub">${dd.pct === null ? "" : `${dd.pct}% of liquid savings a year`}</div></div>
      <div class="metric"><div class="label">Break-even</div><div class="value">${money(dd.breakEvenExtra)}</div><div class="sub">more income a month would stop the drawdown</div></div>
    </div>
    <div class="whatif">
      <label for="wf-flex">Cut day-to-day spending by <strong id="wf-flex-o">0%</strong> <span class="muted">(you average ${money(flex)} a month)</span></label>
      <input id="wf-flex" type="range" min="0" max="50" step="5" value="0">
      <label for="wf-fixed">Cut fixed commitments by <strong id="wf-fixed-o">${money(0)}</strong> a month <span class="muted">(currently ${money(fixed)})</span></label>
      <input id="wf-fixed" type="range" min="0" max="${Math.max(1000, Math.ceil(fixed / 1000) * 1000)}" step="1000" value="0">
      <label for="wf-inc">Add income of <strong id="wf-inc-o">${money(0)}</strong> a month</label>
      <input id="wf-inc" type="range" min="0" max="${Math.max(50000, Math.ceil((dd.breakEvenExtra * 1.2) / 5000) * 5000)}" step="5000" value="0">
      <p class="whatif-out" id="wf-out" aria-live="polite"></p>
    </div>
    <h3 style="margin-top:18px">Biggest levers</h3>
    <p class="muted">What a 20% cut in each would save, and the runway it buys on its own. Day-to-day amounts are your 6-month averages.</p>
    <div class="yt-wrap"><table class="yt ins-t"><thead><tr><th class="rowh">Spending</th><th>Type</th><th>Per month</th><th>20% cut saves</th><th>Per year</th><th>Runway gained</th></tr></thead><tbody>
    ${levers.map((l) => `<tr><th class="rowh">${catIcon(l.category)}${esc(l.label)}</th><td>${l.kind}</td><td>${money(l.monthly)}</td><td>${money(l.saving)}</td><td>${money(l.yearly)}</td><td>${l.gained === null ? "–" : `<strong class="${l.gained > 0 ? "good" : ""}">${gainText(l.gained)}</strong>`}</td></tr>`).join("")}
    </tbody></table></div>
    <h3 style="margin-top:18px">Actual burn against your plan</h3>
    <p class="muted">Spending minus regular income each month (before annual items), against the ${money(opts.burn)} you planned. Last 6 months average: <strong>${money(avgActual)}</strong>.</p>
    <div class="yt-wrap"><table class="yt ins-t"><thead><tr><th class="rowh">Month</th>${plan.map((r) => `<th>${P.periodLabel(r.period)}</th>`).join("")}</tr></thead><tbody>
      <tr><th class="rowh">Actual</th>${plan.map((r) => `<td>${money(r.actual)}</td>`).join("")}</tr>
      <tr><th class="rowh">Against plan</th>${plan.map((r) => `<td class="${r.diff > 0 ? "bad" : "good"}">${r.diff > 0 ? "+" : r.diff < 0 ? "−" : ""}${money(Math.abs(r.diff))}</td>`).join("")}</tr>
    </tbody></table></div></div>`;
  const upd = () => {
    const pct = +$("#wf-flex").value, cut = +$("#wf-fixed").value, inc = +$("#wf-inc").value;
    $("#wf-flex-o").textContent = pct + "%"; $("#wf-fixed-o").textContent = money(cut); $("#wf-inc-o").textContent = money(inc);
    if (!pct && !cut && !inc) { $("#wf-out").innerHTML = `Move a slider to see the effect. Right now savings last <strong>${monthsText(base)}</strong>, ${untilText(now, base)}.`; return; }
    const w = N.whatIf(d, opts, now, start, { flexCutPct: pct, flexMonthly: flex, fixedCut: cut, extraIncome: inc });
    $("#wf-out").innerHTML = `Saves <strong>${money(w.saving)}</strong> a month (${money(w.saving * 12)} a year). ` + (w.after === Infinity
      ? `<strong class="good">Savings would stop going down</strong> — income would cover spending.`
      : `Runway goes from ${monthsText(w.base)} to <strong>${monthsText(w.after)}</strong>${w.gained > 0 ? ` — <strong class="good">${gainText(w.gained)}</strong>, ${untilText(now, w.after)}` : ""}.`);
  };
  ["#wf-flex", "#wf-fixed", "#wf-inc"].forEach((id) => ($(id).oninput = upd));
  upd();
}

/** Regular expense per month: what a normal month costs, without one-offs, annual items or investments. */
function regularSection(d, ps) {
  const rows = ps.map((p) => { const s = E.summarize(d, p); return { period: p, exp: s.regular_expense, inc: s.regular_inflow, net: s.regular_net }; });
  const avg = Math.round(rows.reduce((x, r) => x + r.exp, 0) / Math.max(1, rows.length));
  const hi = rows.reduce((a, b) => (b.exp > a.exp ? b : a), rows[0]), lo = rows.reduce((a, b) => (b.exp < a.exp ? b : a), rows[0]);
  $("#ins-regular").innerHTML = `<div class="card"><h2>Regular expense</h2>
    <p class="muted">What a normal month costs: day-to-day and fixed monthly spending. One-offs, annual items and investments are left out.</p>
    <div class="kpis">
      <div class="metric"><div class="label">Average</div><div class="value">${money(avg)}</div><div class="sub">per month over ${rows.length} months</div></div>
      <div class="metric"><div class="label">Highest</div><div class="value">${money(hi.exp)}</div><div class="sub">${P.periodLabel(hi.period)}</div></div>
      <div class="metric"><div class="label">Lowest</div><div class="value">${money(lo.exp)}</div><div class="sub">${P.periodLabel(lo.period)}</div></div>
      <div class="metric"><div class="label">Per year at this rate</div><div class="value">${money(avg * 12)}</div><div class="sub">before annual items</div></div>
    </div>
    <div id="regchart"></div></div>`;
  stackedBars($("#regchart"), { title: "Regular expense by month", height: 190, labels: rows.map((r) => P.periodLabel(r.period).slice(0, 3)),
    stacks: [{ name: "Regular expense", color: "var(--series-1)", values: rows.map((r) => r.exp) }] });
}

/** Savings rate for people with a regular income. */
function savingsRateSection(d, ps) {
  const host = $("#ins-rate"), settings = settingsRec().data;
  const sr = N.savingsRate(d, ps);
  if (settings.funding_mode === "savings" || !sr.income) { host.innerHTML = ""; return; }
  host.innerHTML = `<div class="card"><h2>Savings rate</h2>
    <p class="muted">Regular income minus spending (annual items included), as a share of regular income. One-off inflows and investments aren't counted.</p>
    <div class="kpis">
      <div class="metric"><div class="label">Savings rate</div><div class="value ${sr.rate < 0 ? "bad" : "good"}">${sr.rate}%</div><div class="sub">over ${ps.length} months</div></div>
      <div class="metric"><div class="label">Saved</div><div class="value">${money(sr.saved)}</div><div class="sub">of ${money(sr.income)} income</div></div>
      <div class="metric"><div class="label">Best month</div><div class="value">${sr.best ? sr.best.rate + "%" : "–"}</div><div class="sub">${sr.best ? P.periodLabel(sr.best.period) : ""}</div></div>
      <div class="metric"><div class="label">Months spending more than income</div><div class="value ${sr.overspent ? "bad" : ""}">${sr.overspent}</div><div class="sub">of ${ps.length}</div></div>
    </div>
    <div class="yt-wrap"><table class="yt ins-t"><thead><tr><th class="rowh">Month</th>${sr.rows.map((r) => `<th>${P.periodLabel(r.period)}</th>`).join("")}</tr></thead><tbody>
      <tr><th class="rowh">Income</th>${sr.rows.map((r) => `<td>${money(r.income)}</td>`).join("")}</tr>
      <tr><th class="rowh">Spending</th>${sr.rows.map((r) => `<td>${money(r.spend)}</td>`).join("")}</tr>
      <tr class="em"><th class="rowh">Saved</th>${sr.rows.map((r) => `<td class="${r.saved < 0 ? "bad" : "good"}">${money(r.saved)}</td>`).join("")}</tr>
      <tr><th class="rowh">Rate</th>${sr.rows.map((r) => `<td>${r.rate === null ? "–" : r.rate < -100 ? "< −100%" : r.rate + "%"}</td>`).join("")}</tr>
    </tbody></table></div></div>`;
}

// ================= Savings, projections and checkpoints =================
const PROJ_FIELDS = [["burn", "Monthly burn (spending − regular income)", "amt"], ["burn_growth_pct", "Burn grows each year", "%"],
  ["annual_base", "Annual items per year", "amt"], ["annual_growth_pct", "Annual items grow each year", "%"],
  ["holiday_per_year", "Holiday budget per year", "amt"], ["horizon_year", "Plan until (year)", ""], ["start_override", "Starting savings (blank = latest checkpoint)", "amt"]];

function viewSavings() {
  const s = settingsRec(), period = E.periodOf(today(), s.data), d = db();
  const defaults = P.defaultProjection(d, period);
  const opts = { ...defaults, ...(s.data.projection || {}) };
  const ps = N.windowPeriods(d, period, 6);
  const flex = N.categoryMonthly(d, ps).reduce((x, c) => x + c.monthly, 0);
  const fixed = N.commitmentsYearly(d, period).reduce((x, c) => x + c.monthly, 0);
  const start0 = opts.start_override != null ? opts.start_override : P.currentLiquid(d, period).amount;
  const levers = N.biggestLevers(d, opts, period, start0, ps, 20).slice(0, 6);
  html(`
    <h1>Savings and runway</h1>
    <div class="kpis" id="pk"></div>
    <div class="proj-split">
      <div class="card"><h2>Where your savings are heading</h2><div id="pchart"></div>
        <p class="muted" id="pnote"></p></div>
      <div class="card whatif"><h2>What if…</h2>
        <div class="wi-row"><label for="wi-cut">Cut day-to-day spending</label><input id="wi-cut" type="range" min="0" max="50" step="5" value="0"><output id="wi-cut-o">0%</output></div>
        <div class="wi-row"><label for="wi-fix">Cut fixed commitments</label><input id="wi-fix" type="range" min="0" max="${Math.max(10000, Math.ceil(fixed / 1000) * 1000)}" step="1000" value="0"><output id="wi-fix-o">₹0</output></div>
        <div class="wi-row"><label for="wi-inc">Extra income each month</label><input id="wi-inc" type="range" min="0" max="100000" step="5000" value="0"><output id="wi-inc-o">₹0</output></div>
        <p class="muted small" id="wi-msg">Move a slider to see how long your savings last. Nothing is saved.</p>
        ${levers.length ? `<h3 style="margin:12px 0 6px">Biggest levers (20% cut)</h3><div class="yt-wrap"><table class="yt ins-t"><thead><tr><th class="rowh">Item</th><th>Saves/mo</th><th>Runway</th></tr></thead><tbody>
          ${levers.map((l) => `<tr><th class="rowh">${catIcon(l.category)}${esc(l.label)}</th><td>${money(l.saving)}</td><td>${l.gained ? `<strong class="good">${gainText(l.gained)}</strong>` : "–"}</td></tr>`).join("")}
        </tbody></table></div>` : ""}
      </div>
    </div>
    <div class="card"><h2>Assumptions</h2>
      <div class="proj-form">${PROJ_FIELDS.map(([k, l, u]) => `<div><label for="pf-${k}">${l}${u === "%" ? " (%)" : ""}</label><input id="pf-${k}" type="number" step="any" value="${opts[k] ?? ""}" placeholder="${k === "start_override" ? "" : defaults[k] ?? ""}"></div>`).join("")}</div>
      <p class="row" style="margin-top:12px"><button class="primary" id="psave">Save assumptions</button><button id="pdef">Use my recent averages</button><span class="muted" id="pmsg"></span></p>
      <p class="muted">Recent averages: burn ${money(defaults.burn)} a month (last 6 months with data), annual items ${money(defaults.annual_base)} a year.</p></div>
    <div class="card"><h2>Committed spending by year</h2><div id="pyears"></div></div>
    <div class="card"><h2>Checkpoints</h2><p class="muted">A checkpoint records what you hold and what you've committed on a date. Compare them to see whether the gap is closing.</p>
      <div id="snaps"></div><p><button class="primary" id="newsnap">New checkpoint</button></p><div id="snaped"></div></div>`);
  const read = () => Object.fromEntries(PROJ_FIELDS.map(([k]) => [k, $("#pf-" + k).value === "" ? (k === "start_override" ? null : defaults[k]) : +$("#pf-" + k).value]));
  // What-if: adjust burn without touching the saved assumptions.
  const whatif = (o) => {
    const cut = +$("#wi-cut").value, fixCut = +($("#wi-fix")?.value || 0), inc = +$("#wi-inc").value;
    const flexSave = flex ? Math.round((flex * cut) / 100) : Math.round((o.burn * cut) / 100);
    return cut || fixCut || inc ? { ...o, burn: Math.max(0, o.burn - flexSave - fixCut - inc) } : o;
  };
  const draw = () => {
    const base = read(), o = whatif(base);
    $("#wi-cut-o").textContent = $("#wi-cut").value + "%";
    if ($("#wi-fix-o")) $("#wi-fix-o").textContent = money(+$("#wi-fix").value);
    $("#wi-inc-o").textContent = money(+$("#wi-inc").value);
    if (o !== base) {
      const st = base.start_override != null ? base.start_override : P.currentLiquid(db(), period).amount;
      const a = P.project(db(), base, period, st), b = P.project(db(), o, period, st);
      const when = (x) => (x.runs_out ? `until ${P.periodLabel(x.runs_out)}` : `beyond ${base.horizon_year}`);
      $("#wi-msg").innerHTML = `Monthly burn ${money(base.burn)} → <strong>${money(o.burn)}</strong>. Savings last ${when(a)} → <strong>${when(b)}</strong>${!b.runs_out ? `, ending around ${money(b.end)} (vs ${money(a.end)})` : ""}. Nothing is saved.`;
    } else $("#wi-msg").textContent = "Move a slider to see how long your savings last. Nothing is saved.";
    drawProjection(db(), period, o);
  };
  $$(".whatif input").forEach((i) => (i.oninput = () => { track("whatif:slide"); draw(); }));
  $$(".proj-form input").forEach((i) => (i.oninput = draw));
  $("#psave").onclick = async () => { await store.save({ id: s.id, type: "settings", data: { ...settingsRec().data, projection: read() } }); $("#pmsg").textContent = "Saved"; };
  $("#pdef").onclick = () => { PROJ_FIELDS.forEach(([k]) => { $("#pf-" + k).value = k === "start_override" ? "" : defaults[k]; }); draw(); };
  $("#newsnap").onclick = async () => {
    const snap = P.prefillSnapshot(db(), period, read(), today());
    const [id] = await store.save({ type: "snapshot", data: snap });
    snapList(); snapEditor(id); draw();
  };
  draw(); snapList();
}

function drawProjection(d, period, opts) {
  const startInfo = P.currentLiquid(d, period);
  const start = opts.start_override != null ? opts.start_override : startInfo.amount;
  const pr = P.project(d, opts, period, start);
  const snaps = [...d.snapshot].sort((a, b) => a.date.localeCompare(b.date));
  const gapAtHorizon = start - pr.committed;
  const runsOut = pr.runs_out ? P.periodLabel(pr.runs_out) : null;
  $("#pk").innerHTML = `
    <div class="metric"><div class="label">Liquid savings now</div><div class="value">${money(start)}</div><div class="sub">${opts.start_override != null ? "as entered" : "from " + esc(startInfo.source)}</div></div>
    <div class="metric"><div class="label">Monthly burn assumed</div><div class="value">${money(opts.burn)}</div><div class="sub">grows ${opts.burn_growth_pct}% a year</div></div>
    <div class="metric"><div class="label">Committed to Dec ${opts.horizon_year}</div><div class="value">${money(pr.committed)}</div><div class="sub">burn + annual items + holidays</div></div>
    <div class="metric"><div class="label">Gap at Dec ${opts.horizon_year}</div><div class="value ${gapAtHorizon < 0 ? "bad" : "good"}">${money(gapAtHorizon)}</div><div class="sub">${gapAtHorizon < 0 ? "short" : "spare"}</div></div>
    <div class="metric"><div class="label">Money lasts until</div><div class="value ${runsOut ? "bad" : "good"}">${runsOut || "Beyond " + opts.horizon_year}</div><div class="sub">at these assumptions</div></div>`;
  // x axis: from the earliest checkpoint (or now) to the horizon
  const first = snaps.length ? E.periodOf(snaps[0].date) : period;
  const from = first < period ? first : period;
  const labels = [], periods = [];
  for (let p = from; p <= `${opts.horizon_year}-12`; p = E.shiftPeriod(p, 1)) { periods.push(p); labels.push(P.periodLabel(p)); }
  const proj = periods.map((p) => (p === E.shiftPeriod(period, -1) ? start : (pr.series.find((x) => x.period === p) || {}).balance ?? null));
  const snapVals = periods.map((p) => { const sn = snaps.filter((x) => E.periodOf(x.date) === p).pop(); return sn ? P.snapshotTotals(sn).liquid : null; });
  lines($("#pchart"), {
    title: "Projected liquid savings by month, with checkpoints",
    labels, series: [
      { name: "Projected savings", color: "var(--series-1)", values: proj },
      ...(snaps.length ? [{ name: "Checkpoint (actual)", color: "var(--series-2)", values: snapVals, dotsOnly: true }] : []),
    ],
  });
  $("#pnote").textContent = runsOut
    ? `At ${money(opts.burn)} a month plus annual items, liquid savings run out in ${runsOut}. Long-term savings (PPF, property and similar) aren't counted.`
    : `At these assumptions, liquid savings last beyond December ${opts.horizon_year}, ending around ${money(pr.end)}.`;
  $("#pyears").innerHTML = `<div class="yt-wrap"><table class="yt"><thead><tr><th class="rowh">Year</th><th>Monthly spending</th><th>Annual items</th><th>Holidays</th><th>Total</th><th>Savings at year end</th></tr></thead><tbody>
    ${pr.years.map((y) => { const end = pr.series.filter((x) => x.period.startsWith(y.year)).pop(); return `<tr><th class="rowh">${y.year}${y.year === +period.slice(0, 4) ? " (rest of year)" : ""}</th><td>${money(y.monthly)}</td><td>${money(y.annual)}</td><td>${money(y.holiday)}</td><td><strong>${money(y.total)}</strong></td><td class="${end && end.balance < 0 ? "bad" : ""}">${end ? money(end.balance) : "–"}</td></tr>`; }).join("")}
    </tbody></table></div>`;
}

function snapList() {
  const snaps = store.ofType("snapshot").map((r) => ({ id: r.id, ...r.data })).sort((a, b) => b.date.localeCompare(a.date));
  if (!snaps.length) { $("#snaps").innerHTML = '<p class="muted">No checkpoints yet. Create one to record where you stand today.</p>'; return; }
  const tot = snaps.map((s) => P.snapshotTotals(s));
  $("#snaps").innerHTML = `<div class="yt-wrap"><table class="yt"><thead><tr><th class="rowh">Date</th><th>Liquid savings</th><th>Committed</th><th>Gap</th><th>Change in gap</th><th>Long-term</th><th></th></tr></thead><tbody>
    ${snaps.map((s, i) => { const t = tot[i], prev = tot[i + 1]; const ch = prev ? t.gap - prev.gap : null;
      return `<tr><th class="rowh">${esc(s.date)}</th><td>${money(t.liquid)}</td><td>${money(t.committed)}</td><td class="${t.gap < 0 ? "bad" : "good"}">${money(t.gap)}</td>
      <td class="${ch == null ? "nodata" : ch < 0 ? "bad" : "good"}">${ch == null ? "–" : (ch > 0 ? "+" : "") + money(ch)}</td><td>${money(t.illiquid)}</td>
      <td style="text-align:left"><button class="link" data-open="${s.id}">Open</button> · <button class="link" data-delsnap="${s.id}">Delete</button></td></tr>`; }).join("")}
    </tbody></table></div>`;
  $$("[data-open]").forEach((b) => (b.onclick = () => snapEditor(b.dataset.open)));
  $$("[data-delsnap]").forEach((b) => (b.onclick = async () => { if (!confirm("Delete this checkpoint?")) return; await store.remove(b.dataset.delsnap); $("#snaped").innerHTML = ""; snapList(); drawProjection(db(), E.periodOf(today(), settingsRec().data), { ...P.defaultProjection(db(), E.periodOf(today(), settingsRec().data)), ...(settingsRec().data.projection || {}) }); }));
}

function snapEditor(id) {
  const rec = store.rows.get(id); if (!rec) return;
  const snap = JSON.parse(JSON.stringify(rec.data));
  snap.items = (snap.items || []).map((it, i) => ({ _id: it._id || `i${i}-${Math.random().toString(36).slice(2, 8)}`, ...it }));
  const persist = async () => { await store.save({ id, type: "snapshot", data: snap }); snapList(); totals(); };
  $("#snaped").innerHTML = `<h3 style="margin-top:16px">Checkpoint</h3>
    <div class="row"><label for="sn-date" style="margin:0">Date</label><input id="sn-date" type="date" value="${esc(snap.date)}" style="width:auto">
      <input id="sn-note" placeholder="Note (optional)" value="${esc(snap.note || "")}" style="max-width:360px"></div>
    <div id="sn-grid" style="margin-top:8px"></div><p id="sn-tot" class="muted"></p>`;
  const totals = () => { const t = P.snapshotTotals(snap); $("#sn-tot").innerHTML = `Liquid ${money(t.liquid)} − committed ${money(t.committed)} = <strong class="${t.gap < 0 ? "bad" : "good"}">gap ${money(t.gap)}</strong> · long-term ${money(t.illiquid)} (not counted)`; };
  $("#sn-date").onchange = () => { snap.date = $("#sn-date").value || snap.date; persist(); };
  $("#sn-note").onchange = () => { snap.note = $("#sn-note").value; persist(); };
  mountGrid($("#sn-grid"), { id: "sn",
    label: "Checkpoint items", blankRows: 4, rows: snap.items.map(({ _id, ...it }) => ({ id: _id, ...it })),
    newRow: () => ({ group: "liquid" }), meaningful: (x) => !!String(x.label || "").trim(),
    columns: [{ key: "group", label: "Group", type: "select", width: 150, options: () => [["liquid", "Liquid savings"], ["commitment", "Committed spending"], ["illiquid", "Long-term (not counted)"]] },
      { key: "label", label: "Item", type: "text", width: 260 }, { key: "amount", label: "Amount", type: "number", width: 140 }],
    async save(itemId, data) {
      const { group, label, amount } = data;
      if (itemId) Object.assign(snap.items.find((x) => x._id === itemId), { group, label, amount });
      else { itemId = `i${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; snap.items.push({ _id: itemId, group, label, amount }); }
      await persist(); return itemId;
    },
    async remove(itemId) { snap.items = snap.items.filter((x) => x._id !== itemId); await persist(); },
    onChange: () => drawProjection(db(), E.periodOf(today(), settingsRec().data), { ...P.defaultProjection(db(), E.periodOf(today(), settingsRec().data)), ...(settingsRec().data.projection || {}) }),
  });
  totals();
  $("#snaped").scrollIntoView({ block: "nearest" });
}

// ================= Settings =================
function viewSettings() {
  const s = settingsRec();
  const keys = store.vault.keys;
  html(`
    <div class="card row" style="align-items:center"><h2 style="margin:0">Games</h2><span class="muted" style="margin-left:8px">A short break between entries.</span><span class="spacer"></span><span id="gcloud"></span></div>
    <div class="card" data-look><h2>Look</h2>${themePicker(themeKey(s.data.theme || "sky"), s.data.custom_theme)}
      <p><button id="customize">${s.data.custom_theme ? "Edit my theme" : "Create my own theme"}</button></p><div id="themeed"></div>
      <label>Screen transitions</label><div class="motion-pick">${MOTIONS.filter(([k]) => ["fade", "slide", "none"].includes(k)).map(([k, l]) => `<button type="button" data-motion-pick="${k}" class="${motion() === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <details class="motion-more"${["zoom", "blur", "cascade"].includes(motion()) ? " open" : ""}><summary>More styles</summary><div class="motion-pick">${MOTIONS.filter(([k]) => !["fade", "slide", "none"].includes(k)).map(([k, l]) => `<button type="button" data-motion-pick="${k}" class="${motion() === k ? "on" : ""}">${l}</button>`).join("")}</div></details>
      <p class="muted" style="margin:4px 0 0">How screens change when you switch tabs. Saved on this device and with your settings.</p></div>
    <div class="card"><h2>Home layout</h2><div class="layout-pick">${LAYOUTS.map(([k, n, desc, sku]) => {
      const locked = sku && !entitled(sku), on = (s.data.home_layout || "classic") === k;
      return `<button type="button" class="layout-opt${on ? " on" : ""}" data-layout-pick="${k}"${locked ? ' data-locked="1"' : ""}>
        <span class="layout-thumb lt-${k}" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        <span class="layout-name">${n}${sku && PAYWALL ? ` <span class="pro-badge">${locked ? "🔒 Pro" : ENT.preview ? "Pro · free in preview" : "Pro"}</span>` : ""}</span>
        <small class="muted">${desc}</small></button>`;
    }).join("")}</div><p class="muted" style="margin:6px 0 0">On a phone the Classic layout is always used.</p><div id="upsell"></div></div>
    <div class="card"><h2>Months</h2>
      <label for="pm">Months run</label><select id="pm" style="max-width:320px"><option value="calendar">Calendar month (1st to end)</option><option value="pay_cycle">Salary day to salary day</option></select>
      <label for="fm2">Household is funded by</label><select id="fm2" style="max-width:320px"><option value="salary">Salary / regular income</option><option value="savings">Savings (no regular income)</option><option value="both">Both</option></select>
      <label for="cur2">Currency</label><select id="cur2" style="max-width:320px">${currencyOptions(s.data.currency || "INR")}</select>
      <p class="muted" style="margin:4px 0 0">Changes the symbol and number format only. Amounts are not converted.</p>
      <label for="cd">Salary day</label><input id="cd" type="number" min="1" max="31" style="max-width:120px" value="${esc(s.data.cycle_day || "")}">
      <label style="display:flex;gap:8px;align-items:flex-start;color:var(--text);font-size:14px;margin-top:14px"><input type="checkbox" id="rollup" style="width:auto;margin-top:3px" ${s.data.card_rollup ? "checked" : ""}>
        <span>Count each card's monthly spending against my main account, as a read-only row. Months where I record the card bill payment aren't counted twice.</span></label>
      <p><button id="savepm">Save</button></p></div>
    ${store.isLocal ? `<div class="card"><h2>Back up and sync</h2>
      ${store.pendingVault ? `<p>You're signed in, but your entries are kept only on this device until you set a passphrase. Clearing site data or losing this device would lose them.</p>
      <p>Set a passphrase to back them up to your account and use them on your phone. They stay encrypted with a key only you hold.</p>
      <p><button class="primary" type="button" id="protect-settings">Set a passphrase</button></p></div>` : `
      <p>You're using PlannedOut without an account. Your entries are encrypted and kept only in this browser, so clearing site data or switching device loses them.</p>
      <p>Create a free account to keep them safe and use them on your phone. Everything you've entered moves across, still encrypted with a key only you hold.</p>
      <p><a href="/login/"><button class="primary" type="button">Create free account</button></a></p></div>`}
    <div class="card"><h2>Your data</h2>
      <p class="row"><button id="export">Export everything (JSON)</button></p>
      <p><button id="dellocal" style="color:var(--bad)">Erase everything in this browser</button></p></div>` : `
    <div class="card"><h2>Recovery keys</h2><p class="muted">Any one of these unlocks your data. Keep at least one.</p>
      ${keys.map((k) => `<div class="row" style="padding:4px 0"><span>${esc(k.label)}</span><span class="muted">created ${k.created_at.slice(0, 10)}</span><span class="spacer"></span>${keys.length > 1 ? `<button data-revoke="${k.id}">Revoke</button>` : ""}</div>`).join("")}
      ${keys.length < 5 ? `<label for="kp">Your passphrase (to add a key)</label><input id="kp" type="password" style="max-width:320px"><p><button id="addkey">Add a recovery key</button></p>` : ""}
      <div id="newkey"></div></div>
    <div class="card"><h2>Passphrase</h2>
      <label for="op">Current passphrase</label><input id="op" type="password" style="max-width:320px">
      <label for="np">New passphrase</label><input id="np" type="password" style="max-width:320px">
      <p><button id="chpass">Change passphrase</button></p></div>
    <div class="card"><h2>Your data</h2>
      <p class="row"><button id="export">Export everything (JSON)</button><button id="lock">Lock now</button><button id="forget">Forget this device</button></p>
      <p><button id="delacct" style="color:var(--bad)">Delete account and all data</button></p></div>`}
    <p class="error" id="err" role="alert"></p>`);
  mountGamesCloud($("#gcloud"), { track });
  $("#pm").value = s.data.period_mode || "calendar";
  $("#fm2").value = s.data.funding_mode || "both";
  wireThemePicker(async (t) => { await store.save({ id: s.id, type: "settings", data: { ...settingsRec().data, theme: t } }); }, s.data.custom_theme);
  $("#customize").onclick = () => themeEditor();
  $$("[data-layout-pick]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.layoutPick;
    if (b.dataset.locked) { track("upgrade:view:" + k); return upsell(k); }
    $$("[data-layout-pick]").forEach((x) => x.classList.toggle("on", x === b));
    track("layout:" + k);
    await store.save({ id: s.id, type: "settings", data: { ...settingsRec().data, home_layout: k } });
  }));
  $$("[data-motion-pick]").forEach((b) => (b.onclick = async () => {
    const m = b.dataset.motionPick;
    if (m === motion()) return;
    applyMotion(m); track("motion:" + m);
    $$("[data-motion-pick]").forEach((x) => x.classList.toggle("on", x === b));
    await store.save({ id: s.id, type: "settings", data: { ...settingsRec().data, motion: m } });
  }));
  $("#savepm").onclick = async () => {
    const day = +$("#cd").value || null;
    if ($("#pm").value === "pay_cycle" && !day) return showError(new Error("Enter your salary day."));
    const data = { ...settingsRec().data, period_mode: $("#pm").value, funding_mode: $("#fm2").value, currency: $("#cur2").value, cycle_day: day, card_rollup: $("#rollup").checked };
    // Re-file transactions into periods under the new rule.
    const tx = store.ofType("transaction").map((r) => ({ id: r.id, type: "transaction", data: { ...r.data, period: r.data.early_close ? r.data.period : E.periodOf(r.data.date, data) } }));
    await store.save([{ id: s.id, type: "settings", data }, ...tx]);
    setCurrency(data.currency);
    S.period = E.periodOf(today(), data); alert("Saved.");
  };
  $$("[data-revoke]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Revoke this recovery key? It will stop working.")) return;
    if (store.isDemo) { store.vault.keys = store.vault.keys.filter((k) => String(k.id) !== String(b.dataset.revoke)); render(); return; }
    try { store.vault = (await api(`/api/vault/keys/${b.dataset.revoke}`, { method: "DELETE" })).vault; render(); } catch (e) { showError(e); }
  }));
  if ($("#addkey")) $("#addkey").onclick = async () => {
    try {
      if (store.isDemo) {
        const id = Date.now();
        store.vault.keys.push({ id, kind: "recovery", label: `Recovery key ${store.vault.keys.length + 1}`, created_at: new Date().toISOString() });
        render();
        $("#newkey").innerHTML = `<p class="notice">New key (demo mode):</p><div class="keys">DEMO-${id.toString(36).toUpperCase()}-RECOVERY-KEY</div>`;
        return;
      }
      const raw = await C.rawFromPassphrase(store.vault, $("#kp").value).catch(() => { throw new Error("That passphrase isn't right."); });
      const slot = await C.newRecoverySlot(store.vault, raw);
      store.vault = (await api("/api/vault/keys", { method: "POST", body: { label: `Recovery key ${store.vault.keys.length + 1}`, wrapped_key: slot.wrapped_key } })).vault;
      render();
      $("#newkey").innerHTML = `<p class="notice">New key (shown once, save it now):</p><div class="keys">${slot.recoveryKey}</div>`;
    } catch (e) { showError(e); }
  };
  if ($("#dellocal")) $("#dellocal").onclick = async () => {
    if (prompt('This erases everything you entered in this browser. Type "delete" to confirm.') !== "delete") return;
    await clearLocal(); track("local:erased");
    location.href = "/";
  };
  if ($("#chpass")) $("#chpass").onclick = async () => {
    try {
      if ($("#np").value.length < 10) throw new Error("Use at least 10 characters.");
      if (store.isDemo) { $("#op").value = $("#np").value = ""; alert("Passphrase changed (demo mode)."); return; }
      const raw = await C.rawFromPassphrase(store.vault, $("#op").value).catch(() => { throw new Error("Current passphrase isn't right."); });
      store.vault = (await api("/api/vault", { method: "PUT", body: await C.rewrapPassphrase(store.vault, raw, $("#np").value) })).vault;
      $("#op").value = $("#np").value = ""; alert("Passphrase changed.");
    } catch (e) { showError(e); }
  };
  $("#export").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(store.records().filter((r) => !r.deleted).map(({ id, type, data }) => ({ id, type, data })), null, 2)], { type: "application/json" }));
    a.download = `cashflow-export-${today()}.json`; a.click();
  };
  const ps = $("#protect-settings"); if (ps) ps.onclick = () => { track("vault:protect-settings", 1, true); setupVault(); };
  if (store.isLocal) return;
  $("#lock").onclick = () => { store.lock(); tabsEl.hidden = true; unlockScreen(); };
  $("#forget").onclick = async () => { await device.forget(store.email); store.lock(); tabsEl.hidden = true; unlockScreen(); };
  $("#delacct").onclick = async () => {
    if (store.isDemo) {
      if (!confirm("Exit demo mode and return to the homepage?")) return;
      location.href = "/";
      return;
    }
    if (prompt('This deletes your account and every record for good. Type "delete" to confirm.') !== "delete") return;
    await device.forget(store.email);
    await api("/api/account/delete", { method: "POST" });
    location.href = "/";
  };
}

/** Shown when someone picks a Pro layout they haven't unlocked. Payments aren't live yet: this records interest. */
function upsell(k) {
  const l = LAYOUTS.find(([x]) => x === k);
  $("#upsell").innerHTML = `<div class="upsell"><strong>${esc(l[1])} is part of PlannedOut Pro</strong>
    <p class="muted">Pro layouts are coming soon as a one-time unlock. Tap below and we'll turn it on for you as soon as it's available.</p>
    <p class="row"><button type="button" class="primary" id="up-want">I want this</button><button type="button" class="link-btn" id="up-x">Not now</button></p></div>`;
  $("#up-want").onclick = () => { track("upgrade:want:" + k); $("#upsell").innerHTML = '<p class="good">Thanks, noted. We\'ll let you know.</p>'; };
  $("#up-x").onclick = () => { $("#upsell").innerHTML = ""; };
}

// ================= custom theme editor =================
function themeEditor() {
  const s = settingsRec();
  const start = s.data.custom_theme || { base: s.data.theme && s.data.theme !== "custom" ? themeKey(s.data.theme) : "sky", font: "office", radius: 4, vars: {} };
  const draft = JSON.parse(JSON.stringify(start));
  draft.base = themeKey(draft.base);
  const current = (k) => draft.vars[k] || resolveColor(k);
  $("#themeed").innerHTML = `
    <h3>My theme</h3>
    <div class="theme-editor">
      <label>Start from <select id="te-base">${Object.entries(THEMES).map(([k, [n]]) => `<option value="${k}" ${k === draft.base ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label>Font <select id="te-font">${Object.entries(FONTS).map(([k, [n]]) => `<option value="${k}" ${k === draft.font ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label>Corner roundness <input id="te-radius" type="range" min="0" max="16" step="1" value="${draft.radius ?? 6}"></label>
      ${THEME_VARS.map(([k, l]) => `<label>${l} <input type="color" data-var="${k}" value="${current(k)}"></label>`).join("")}
    </div>
    <p class="row"><button class="primary" id="te-save">Save my theme</button><button id="te-reset">Reset colours to "${esc(THEMES[draft.base][0])}"</button><button id="te-cancel">Cancel</button></p>`;
  const preview = () => applyTheme("custom", draft);
  preview();
  $("#te-base").onchange = () => { draft.base = $("#te-base").value; draft.vars = {}; applyTheme("custom", draft); themeEditorRefresh(draft); };
  $("#te-font").onchange = () => { draft.font = $("#te-font").value; preview(); };
  $("#te-radius").oninput = () => { draft.radius = +$("#te-radius").value; preview(); };
  $$("[data-var]").forEach((i) => (i.oninput = () => { draft.vars[i.dataset.var] = i.value; preview(); }));
  $("#te-reset").onclick = () => { draft.vars = {}; applyTheme("custom", draft); themeEditorRefresh(draft); };
  $("#te-cancel").onclick = () => { applyTheme(s.data.theme || "sky", s.data.custom_theme); render(); };
  $("#te-save").onclick = async () => {
    await store.save({ id: s.id, type: "settings", data: { ...settingsRec().data, theme: "custom", custom_theme: draft } });
    applyTheme("custom", draft); render();
  };
}
/** The colour a token currently resolves to, as #rrggbb (handles var() and color-mix()). */
function resolveColor(token) {
  const el = document.createElement("span");
  el.style.color = `var(${token})`; document.body.appendChild(el);
  const rgb = getComputedStyle(el).color; el.remove();
  const m = rgb.match(/[\d.]+/g) || [0, 0, 0];
  if (/^color\(srgb/.test(rgb)) return "#" + m.slice(0, 3).map((x) => Math.round(+x * 255).toString(16).padStart(2, "0")).join("");
  return "#" + m.slice(0, 3).map((x) => Math.round(+x).toString(16).padStart(2, "0")).join("");
}
function themeEditorRefresh(draft) {
  $$("[data-var]").forEach((i) => { i.value = draft.vars[i.dataset.var] || resolveColor(i.dataset.var); });
  $("#te-reset").textContent = `Reset colours to "${THEMES[draft.base][0]}"`;
}

// ================= Import =================
const IMP = { file: null, book: null, rows: null, result: null };
const mainAccount = () => store.ofType("account").find((a) => a.data.is_default_spending) || store.ofType("account").find((a) => a.data.role === "spending");

function importBatches() {
  const by = {};
  for (const r of store.records()) if (!r.deleted && r.data && r.data.import_batch) (by[r.data.import_batch] ||= []).push(r.id);
  return Object.entries(by).map(([batch, ids]) => ({ batch, ids, label: batch.replace(/^\d+-/, ""), when: new Date(+batch.split("-")[0]).toLocaleString("en-IN") }));
}

function viewImport() {
  const batches = importBatches();
  html(`
    <div class="card"><h2>Import</h2>
      <p class="muted">Your file is read on this device and never uploaded. Only the encrypted results are saved.</p>
      <input type="file" id="file" accept=".csv,.xlsx,text/csv">
      <p class="muted" style="margin:10px 0 0;font-size:13px">Want a ready-made template or sample file? <button type="button" class="link" id="imp-sample">Load sample household .xlsx in 1 click</button> · <a href="/static/templates/indian-household-budget-template.xlsx" download>Download .xlsx template</a> · <a href="/static/templates/monthly-budget-template.csv" download>Download .csv template</a></p>
      <div id="imp"></div><p class="error" id="err" role="alert"></p></div>
    ${batches.length ? `<div class="card"><h2>Past imports</h2>${batches.map((b) => `<div class="row" style="padding:4px 0"><span>${esc(b.label)}</span><span class="muted">${esc(b.when)} · ${b.ids.length} records</span><span class="spacer"></span><button data-undo="${esc(b.batch)}">Undo import</button></div>`).join("")}</div>` : ""}`);
  $("#file").onchange = (e) => loadFile(e.target.files[0]).catch(showError);
  $("#imp-sample").onclick = async () => {
    try {
      const res = await fetch("/static/templates/indian-household-budget-template.xlsx");
      if (!res.ok) throw new Error("Couldn't fetch sample template.");
      const blob = await res.blob();
      const file = new File([blob], "indian-household-budget-template.xlsx", { type: blob.type });
      await loadFile(file);
      if ($("#usesheet")) { $("#usesheet").click(); setTimeout(() => { if ($("#prev")) $("#prev").click(); }, 50); }
    } catch (e) { showError(e); }
  };
  $$("[data-undo]").forEach((b) => (b.onclick = async () => {
    const batch = importBatches().find((x) => x.batch === b.dataset.undo);
    if (!confirm(`Remove all ${batch.ids.length} records from this import?`)) return;
    b.disabled = true; b.textContent = "Removing…";
    try { await store.save(batch.ids.map((id) => ({ id, type: store.rows.get(id).type, deleted: true }))); render(); } catch (x) { showError(x); }
  }));
}

async function loadFile(file) {
  if (!file) return;
  IMP.file = file; IMP.book = null; IMP.rows = null;
  const box = $("#imp");
  box.innerHTML = '<p class="muted">Reading…</p>';
  if (/\.xlsx$/i.test(file.name)) {
    IMP.book = await readXlsx(await file.arrayBuffer());
    if (await I.looksLikeFinancesWorkbook(IMP.book)) { track("import:workbook"); return financesForm(); }
    track("import:xlsx");
    return sheetPicker();
  }
  track("import:csv");
  IMP.rows = I.parseCSV(await file.text());
  mappingForm();
}

function sheetPicker() {
  // Workbooks with a "Transactions" sheet (like our own template, whose first sheet is "Start here") open on it.
  const pick = I.pickDataSheet(IMP.book.sheetNames);
  $("#imp").innerHTML = `<label for="sheet">Sheet</label><select id="sheet" style="max-width:320px">${IMP.book.sheetNames.map((n) => `<option${n === pick ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>
    <p><button id="usesheet">Use this sheet</button></p>`;
  $("#usesheet").onclick = async () => { IMP.rows = (await IMP.book.sheet($("#sheet").value)).rows().filter((r) => r.some((c) => c !== null)); mappingForm(); };
}

function mappingForm() {
  const rows = IMP.rows;
  if (!rows || rows.length < 2) return showError(new Error("That file has no rows to import."));
  const headers = rows[0].map((h, i) => clean(h) || `Column ${i + 1}`);
  const g = I.guessMapping(headers);
  const sel = (key, label, optional) => `<label for="m-${key}">${label}</label><select id="m-${key}" style="max-width:320px">
    ${optional ? '<option value="-1">— none —</option>' : ""}${headers.map((h, i) => `<option value="${i}" ${g[key] === i ? "selected" : ""}>${esc(h)}</option>`).join("")}</select>`;
  $("#imp").innerHTML = `
    <p class="muted">${rows.length - 1} rows. Match your columns:</p>
    ${sel("date", "Date")}${sel("description", "Description", true)}${sel("amount", "Amount (one column)", true)}
    ${sel("debit", "…or Debit / withdrawal column", true)}${sel("credit", "…and Credit / deposit column", true)}${sel("category", "Category", true)}
    <label for="sign">In the amount column</label><select id="sign" style="max-width:320px"><option value="spent_positive">Positive = money spent</option><option value="received_positive">Positive = money received</option></select>
    <label for="dord">Dates look like</label><select id="dord" style="max-width:320px"><option value="dmy">Day/Month/Year</option><option value="mdy">Month/Day/Year</option></select>
    <label for="acct">Add to account</label><select id="acct" style="max-width:320px">${accountOptions().map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select>
    <p><button id="prev">Preview</button></p><div id="preview"></div>`;
  if (g.debit >= 0 || g.credit >= 0) $("#m-amount").value = "-1";
  $("#prev").onclick = () => {
    const mapping = Object.fromEntries(["date", "description", "amount", "debit", "credit", "category"].map((k) => [k, +$("#m-" + k).value]));
    const res = I.importTable(rows, mapping, { account_id: $("#acct").value, sign: $("#sign").value, dateOrder: $("#dord").value,
      settings: settingsRec().data, batch: `${Date.now()}-${IMP.file.name}` });
    IMP.result = res;
    $("#preview").innerHTML = `<p>${res.items.length} transactions ready${res.report.skippedRows.length ? `, ${res.report.skippedRows.length} rows skipped (no date or amount: rows ${res.report.skippedRows.slice(0, 10).join(", ")}${res.report.skippedRows.length > 10 ? "…" : ""})` : ""}.</p>
      <div class="sheet-wrap"><table class="sheet"><thead><tr><th>Date</th><th>Description</th><th>Type</th><th>Category</th><th>Amount</th></tr></thead><tbody>
      ${res.items.slice(0, 8).map((i) => `<tr><td class="static">${i.data.date}</td><td class="static">${esc(i.data.description)}</td><td class="static">${i.data.direction === "in" ? "Received" : "Spent"}</td><td class="static">${i.data.category}</td><td class="static num">${inr(i.data.amount)}</td></tr>`).join("")}
      </tbody></table></div>${res.items.length ? '<p><button class="primary" id="doimp">Import</button></p>' : ""}`;
    if ($("#doimp")) $("#doimp").onclick = () => commitImport(res.items);
  };
}

async function financesForm() {
  const months = IMP.book.sheetNames.filter(I.monthSheetPeriod);
  $("#imp").innerHTML = `<p>This looks like a monthly finances workbook with <strong>${months.length} month sheets</strong>. Choose the months to import:</p>
    <div class="row">${months.map((m) => `<label style="margin:0"><input type="checkbox" class="mchk" value="${esc(m)}" checked style="width:auto"> ${esc(m)}</label>`).join("")}</div>
    <p><button id="prev">Check the import</button></p><div id="preview"></div>`;
  $("#prev").onclick = async () => {
    const chosen = $$(".mchk").filter((c) => c.checked).map((c) => c.value);
    if (!chosen.length) return showError(new Error("Choose at least one month."));
    const main = mainAccount();
    $("#preview").innerHTML = '<p class="muted">Checking…</p>';
    const r = await I.importFinancesWorkbook(IMP.book, { mainAccount: main, accounts: store.ofType("account"), months: chosen, batch: `${Date.now()}-${IMP.file.name}` });
    IMP.result = r;
    const ok = r.report.months.every((m) => m.diff === 0);
    $("#preview").innerHTML = `
      <p>${r.report.counts.transaction || 0} transactions, ${r.report.counts.account || 0} new accounts, ${r.report.counts.commitment || 0} monthly commitments, ${r.report.annualCount} annual items${r.report.checkpointCount ? `, ${r.report.checkpointCount} checkpoints` : ""}${r.report.noteCount ? `, ${r.report.noteCount} month notes` : ""}.</p>
      <p class="${ok ? "good" : "bad"}"><strong>${ok ? "Every month's closing balance matches your sheet." : "Some months don't match your sheet — check below before importing."}</strong></p>
      <div class="sheet-wrap"><table class="sheet" style="min-width:0"><thead><tr><th>Month</th><th>Sheet closing</th><th>After import</th><th>Difference</th></tr></thead><tbody>
      ${r.report.months.map((m) => `<tr><td class="static">${esc(m.sheet)}</td><td class="static num">${inr(m.sheetClosing)}</td><td class="static num">${inr(m.closing)}</td><td class="static num ${m.diff ? "bad" : "good"}">${m.diff ? inr(m.diff) : "✓"}</td></tr>`).join("")}
      </tbody></table></div>
      ${r.report.warnings.length ? `<div class="notice" style="margin-top:12px"><strong>In your sheet, these card bills differ from their line items.</strong> The difference is imported as an "unitemised" line so totals still match:<ul>${r.report.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
      <label><input type="checkbox" id="setopen" style="width:auto" checked> Set ${esc(main.data.name)}'s opening balance to ${inr(r.opening.opening_balance)} from ${r.opening.opening_period}</label>
      <p><button class="primary" id="doimp">Import</button></p>`;
    $("#doimp").onclick = () => commitImport(r.items, $("#setopen").checked ? { id: main.id, data: { ...main.data, ...r.opening } } : null);
  };
}

async function commitImport(items, mainUpdate) {
  const btn = $("#doimp"); btn.disabled = true; btn.textContent = `Encrypting and saving ${items.length} records…`;
  try {
    const all = items.map((i) => ({ id: i.id, type: i.type, period: i.data.period || "", data: i.data }));
    if (mainUpdate) all.push({ id: mainUpdate.id, type: "account", data: mainUpdate.data });
    await store.save(all);
    IMP.result = null;
    S.importDone = true; S.importAbandoned = false; funnel("import-done");
    if (mainUpdate && setupInfo()) await saveSetup({ balance_known: true, state: setupInfo().su.state === "new" ? "partial" : setupInfo().su.state }).catch(() => {});
    const latest = items.filter((i) => i.data.period).map((i) => i.data.period).sort().pop();
    if (latest) S.period = latest;
    S.tab = "month"; renderTabs(); render();
    try { history.pushState({ tab: "month" }, "", tabUrl("month")); } catch (e) { /* ignore */ }
  } catch (e) { showError(e); btn.disabled = false; btn.textContent = "Import"; }
}
const clean = (s) => String(s ?? "").trim();

start();
