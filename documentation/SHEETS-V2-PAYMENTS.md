# Sheets, payments and the v2 design: full plan and status

Last updated: 8 Dec 2026 (browser check). Branch: `main` in `cashflow_manager_v0`, all work committed (latest `4c17112`).

This is the single tracker for everything planned for **Sheets**, **payments** and the **v2 "calm money" design**: what was planned, what's built, and what's left. It replaces the earlier copy of `DEV-STATUS.md` that was in this file.

On 4 Dec the statuses below were checked against the code: `static/js/sheets/*`, `core/views.py`, `core/models.py` and `core/payments.py`. On 8 Dec the automated tests were run, and all of them pass: `npm test` 108/108, `python manage.py test core` 36/36. Rows covered by those tests are now ✅. Also on 8 Dec, `/appv2` was browser-checked in headless Chromium at 1440×900 and 390×844. Rows that check confirmed are now ✅; see §1.1 for what was found and fixed. Anything it didn't reach stays 🧪.

**Status key**
| Mark | Meaning |
|---|---|
| ✅ | Built and verified (tests pass or checked in a browser) |
| 🧪 | Built; not yet verified |
| 🟡 | Partly built; see notes |
| ⬜ | Not started |
| ⏸ | Deferred on purpose (later release) |
| 🔁 | Built differently from the plan; see notes |

---

## 0. Decisions made

| Date | Decision |
|---|---|
| 2 Dec | Sheets is a paid feature inside PlannedOut. Goal: move people's Excel work (and their files) into the app, always saved, on every device, end-to-end encrypted. |
| 2 Dec | Free plan: 1 workbook with 1 tab. Sheets Pro: unlimited workbooks, unlimited tabs, formulas across tabs. |
| 2 Dec | One-time lifetime unlock, not a subscription. |
| 2 Dec | International launches together with India. International price **$9.99**. |
| 2 Dec | Gateways: **Cashfree** for ₹ (UPI, cards, netbanking). **Dodo Payments** for international; as merchant of record it handles VAT and sales tax. Razorpay is the backup for ₹. |
| 2 Dec | Positioning: "Private Google Sheets". Hero use case: the family emergency file and secrets vault. |
| 3 Dec | v2 visual direction: "calm money" (cream paper, cocoa text, pastel pills, Nunito + Caveat, light only). Wireframes in `documentation/wireframes/`. |
| 3 Dec | Built our own spreadsheet engine instead of Univer (see §4, 🔁). |
| — | **Open:** India price. Code default is ₹499; ₹199 is still being considered. |

---

## 1. Release checklist (do these in order)

| # | Step | Status |
|---|---|---|
| 1 | `npm run build`, `python manage.py migrate`, `python manage.py test core`, `npm test` | 🟡 8 Dec: build OK; `npm test` 108/108 pass; `test core` 36/36 pass (migrations 0012–0014 apply cleanly in the test DB). Local `migrate` done (0012–0014 applied 8 Dec). Still to do: `migrate` on production. Running locally needs `DJANGO_DEBUG=1`, because settings refuse the dev secret key otherwise. |
| 2 | Browser check of `/appv2` at 1440×900 and 390×844 (Home, Notebook, Review, Sheets), compared against the wireframes in §8 | 🟡 Headless pass done 8 Dec (§1.1); 2 bugs found and fixed. Still to check: the signed-in paywall (price, phone field, India switch), the "🔒 End-to-end encrypted" chip, Freeze/Sort/Filter by hand, and a real phone. |
| 3 | Enter Cashfree and Dodo **test** keys in Admin → Payments & version. Add both webhook URLs. | ⬜ |
| 4 | Sandbox: buy once with each provider, then refund once with each. Confirm the unlock, then read-only after the refund. | ⬜ |
| 5 | Call the API directly with a free account and confirm a 2nd workbook or tab returns `402` | ⬜ |
| 6 | Decide the India price (₹499 vs ₹199) and set it in Admin | ⬜ |
| 7 | KYC: decide the entity (individual now, or wait for Pravaha.AI), then complete Cashfree and Dodo onboarding. Needs live pricing, refund, terms and privacy pages. | ⬜ |
| 8 | Add the Nunito and Caveat `.woff2` files to `static/fonts/` and uncomment the `@font-face` rules at the end of `static/css/appv2.css` | ⬜ (8 Dec: `static/fonts/` doesn't exist yet) |
| 9 | Switch both providers to `live`, then switch users to v2 | ⬜ |
| 10 | Commit the working tree | ✅ Done; everything up to `4c17112` is on `main` |

### 1.1 Browser check, 8 Dec

Headless Chromium against the local dev server, in demo mode (sample data, Pro) and signed-out mode (`?local=1`, free plan). No JS errors, no failed requests and no sideways scrolling on any screen, at either size.

**Fixed**
1. **The ribbon was cut off on desktop.** At 1440 px with the Assistant panel open, the Home tab still needed 1,072 px of a 1,023 px space after all four shrink steps (c1–c4), so the Editing group ran past the edge behind a thin scrollbar. `fit()` in `ribbon.js` now has a last step, as in Excel: groups that still don't fit fold into a single icon ▾ button, rightmost first, and the button opens that group's controls in a popup. Once groups are folded, labels come back if there's room. Checked: everything fits from 1920 down to 820 px; commands and menus work from inside the popup; Escape and clicking outside close it. At 390 px it still scrolls a little even with every group folded.
2. **The phone bottom bar highlighted Home while on Sheets.** Sheets isn't in the phone bar, so no tab was active and `syncTabIndicator` left the highlight where it was. The bar now gets a `no-current` class that hides the highlight.

**Confirmed working**
- Feeling step: max 3 picks; the button reads "Continue with N picked"; "Skip for now" is there.
- Free gate in the browser: "＋ tab" and a second workbook both open the paywall; Escape closes it. The signed-out copy asks the user to create an account and promises nothing unbuilt.
- Sheets home: the "Free plan · 1 workbook · 1 tab" chip and the "1 tab · just now" line on workbook cards; the founding strip no longer mentions history or sharing.
- Editor: "Saved in this browser ✓", masked secret cells, formulas calculate, locked ＋ on the tab bar.
- Notebook and Review are close to D2/D3: handwritten day headings with day totals, the full set of Review cards.

**Gaps against the wireframes (not fixed)**
- Desktop pages scroll at 1440×900: Home is 1,375 px tall in the demo (the demo bar takes about 100 px of that) and Review is 1,140 px. The wireframe wants Home to fit.
- Top bar: no "Ask, log or go… ⌘K" box and no avatar.
- Feeling cards: no icons; the order and tints differ from §8.1 (sage and lavender instead of butter, sky and sun).
- Phone: the logo is cut to "PlannedOut.i"; on Home the "Coming up" label sits at the end of the Handled pill row instead of on its own line; in the editor the ribbon fills most of the screen and about 6 rows show.
- The "Family emergency file" template has no sample amounts (every value and the total show ₹0), and the "Filled with sample rows you can clear" subtitle is missing.

---

## 2. Master tracker

### 2.1 Sheets: engine and editor

The editor's Excel-style ribbon (toolbar redesign, all tabs and buttons, phases P0–P7) is tracked separately in [SHEETS-RIBBON-PLAN.md](SHEETS-RIBBON-PLAN.md).

| Item | Status | Notes |
|---|---|---|
| Excel-style ribbon toolbar | 🟡 | P0 + P1 built (🧪). P2 (Home tab) partly built: fill down/right, AutoSum, clear, transpose, decimals, font sizes, insert/delete rows and columns, find/replace; engine tests pass. Formula editor: function-name autocomplete, argument hints and point-to-select references. Fit-to-width: four shrink steps, then groups fold into icon ▾ buttons with a popup (added 8 Dec, browser-checked). P3–P6 ⬜. See [SHEETS-RIBBON-PLAN.md](SHEETS-RIBBON-PLAN.md). |
| Spreadsheet engine | 🔁 🧪 | Plan: Univer (Apache-2.0). Built: own engine in `formula.js`, no outside libraries, about 63 KB minified (about 18 KB over the network), lazy-loaded. Engine tests pass (8 Dec). |
| Excel functions | 🟡 | About 110 built (maths, stats, IF family, SUMIF(S)/COUNTIF(S), VLOOKUP, XLOOKUP, INDEX/MATCH, text, dates, PMT, FV, NPV, IRR, `EMI()`). The plan said "complete Excel functions" (Univer has 500+). Add functions as users ask for them; the `ChatMiss`-style logging idea applies here too. |
| Recalculation | ✅ | Only dependent cells are recalculated. 20,000 formulas take about 100 ms on first load. |
| Cross-tab references (`=Budget!B4`, `'My tab'!A1:B2`) | ✅ | Engine test passes, including references that follow row/column inserts on other tabs. Free users can't reach this because they only have one tab. |
| 3-D ranges (`SUM(Jan:Dec!C10)`) | ⬜ | Was in the plan's examples |
| Array formulas, named ranges | ⬜ | |
| Formats: ₹, $, %, 1,000, date, bold | 🧪 | |
| Italic | 🧪 | Toolbar **I** button and Ctrl+I. Stored as `cell.i`. |
| Sort | 🧪 | Sort ▾: A→Z or Z→A by the selected column. Row 1 stays as the header; if several rows are selected, only those are sorted. Numbers come before text and blanks go last. Relative references in moved formulas shift with their row. When a filter is on, only the visible rows are reordered; hidden rows stay in place (as in Excel). Code in `sort.js`; 1 engine test. Tracked as `sheets:sort`. |
| Freeze panes | 🧪 | Freeze ▾: top row, top 2 rows, first column, up to the selected cell, or none. Saved per tab as `freeze: {r, c}` inside the encrypted tab record. Tracked as `sheets:freeze`. Needs a browser check (scrolling, clicks and editing in frozen cells). |
| Filter | 🧪 | **Filter** button: tick which values of the current column to show (search, select all / clear, counts, "(blank)"). Several columns can be filtered at once. Row 1 is the header. Saved per tab as `filter: {col: {hide: [...]}}` in the encrypted tab record. Like Excel: formulas still count hidden rows, the Sum/Count bar counts only visible ones, and an edit doesn't re-hide its row until the filter is applied again. Secret cells show as •••••• in the list, never their value. Filtered columns get a ▾ in their header and an accent line marks hidden-row gaps. Code in `filter.js`; 1 test. Tracked as `sheets:filter`. |
| Conditional formatting, data validation, charts, pivots | ⏸ | |
| Macros / VBA | ⏸ | Not planned. State it on the pricing page. |
| Copy/paste with Excel and Google Sheets, undo/redo, keyboard navigation, column resize | 🧪 | |
| Status bar with Sum and Count of the selection | 🧪 | |
| Workbooks: create, open, rename | 🧪 | |
| Tabs: add, rename, duplicate, reorder, delete | 🧪 | |
| Tabs: hide, colour | ⬜ | Part of the plan's "everything you do in Excel" |
| Mobile editing | 🟡 | Works, but cramped: at 390 px the ribbon fills most of the screen and about 6 rows show (8 Dec check). Planned: a "best on desktop / landscape" hint ⬜, and perhaps starting the ribbon collapsed on phones. |

### 2.2 Sheets: storage and sync
| Item | Status | Notes |
|---|---|---|
| Encrypted records: `sheetbook` per workbook, `sheettab` per tab | 🧪 | Same browser-side encryption as the rest of the app. The server counts rows without decrypting them. |
| Size cap per tab: 2 MB encrypted | 🧪 | `SHEET_RECORD_MAX_BYTES`, with a friendly error |
| Autosave with a "Saved ✓" indicator | 🧪 | Debounced saves; `#sh-status` |
| Local (no-account) and demo modes | 🧪 | Demo previews Pro |
| Stale-write protection when two tabs or devices edit | ⬜ | Plan: send a version number and reject stale writes. Check whether `records_push` already does this. |
| Offline editing cache (IndexedDB) with "Offline — will sync" | ⬜ | |
| Version history (24 h free, 90 days Pro) | ⏸ | Promised in the D4/D5 wireframe copy. **Don't advertise it until it's built.** |
| Per-user fair-use storage cap for lifetime buyers (about 50 MB) | ⬜ | Protects the free hosting tier |
| Workbook search, folders | ⬜ / ⏸ | Search ⬜, folders ⏸ |

### 2.3 Sheets: secrets and security
| Item | Status | Notes |
|---|---|---|
| Secret cells (masked ••••) | 🧪 | "Make secret" button. Double-click reveals the value for 10 s. |
| Copying a secret cell | 🔁 | Built: copying gives an empty value. Plan: copy the real value, then clear the clipboard after 30 s. Decide which to keep. |
| Secret cells never shown in previews or search | 🟡 | No search exists yet. Re-check when search is built. |
| Auto-lock after idle, unlock with PIN or passkey (WebAuthn) | ⬜ | |
| Vault workbooks excluded from every opt-in data-visibility option (analytics, support bundles, category training) | ⬜ | Hard rule from the plan. Add the exclusion and say so in the UI. |
| Independent security review of the crypto code | ⬜ | Until it's done, marketing says "end-to-end encrypted", never "bank-grade" or "unhackable". |

### 2.4 Sheets: sharing and family (all ⏸, planned for after launch)
| Item | Status | Design |
|---|---|---|
| Per-workbook key (DEK) | ⏸ | Random AES-GCM key per workbook; all tabs and versions encrypted with it |
| User keypair (X25519) | ⏸ | Public key on the server; private key wrapped by the user's master key |
| Share = wrap the DEK for a member | ⏸ | `WorkbookMember(workbook, user, role, wrapped_key)`; roles owner / editor / viewer |
| Invite someone not on PlannedOut | ⏸ | One-time secret in the URL fragment (`#…`), which browsers never send to the server |
| Safety code to verify a family member | ⏸ | 6 words or emoji compared on a call |
| Revoke = rotate the key and re-wrap for the others | ⏸ | UI warns that anything already seen may have been copied |
| Free: share view-only with 1 person. Pro: edit, up to 6 members | ⏸ | Free sharing is the growth loop |
| Emergency access ("if something happens to me") | ⏸ | Trusted member + waiting period (e.g. 7 days). The owner can deny; otherwise the key is released. |
| Live refresh when a member edits | ⏸ | Not Google-style live cursors in v1 |
| Footer on shared sheets: "Shared securely with PlannedOut — make your own" | ⏸ | |

### 2.5 Sheets: import, export and templates
| Item | Status | Notes |
|---|---|---|
| Import .xlsx and .csv | 🧪 | Formulas arrive as values. Free: first tab only, with a notice saying how many tabs were dropped. Pro: every tab. |
| Import keeps formulas | ⬜ | |
| Bulk import of a folder of files (Pro) | ⬜ | Promised in the D4 wireframe copy |
| Export .xlsx (all tabs, with formulas) and .csv (this tab) | 🧪 | Free and Pro, so nobody feels locked in |
| Templates: Family emergency file, Passwords & IDs, Net worth, Rent ledger, Trip planner, Blank | 🧪 | `templates.js` |
| More templates: Parents' details, Kids, Investments, Loan/EMI, Tax folder, Subscriptions & warranties, Wedding, Renovation, Invoices & GST, Shop inventory, Tuition fees, Society maintenance | ⬜ | |
| Each template as a public SEO page (`/templates/<key>`) with a sample preview and "Use this template — free" | ⬜ | The main long-term traffic engine |
| Formulas that read PlannedOut data (`=PO.SPENT("Food","Nov")`) | ⏸ | Open question; v2 item |

### 2.6 Free vs paid enforcement
| Item | Status | Notes |
|---|---|---|
| Browser gate: "New workbook", "＋ tab" and "Duplicate" open the paywall | ✅ | Lock icon on the Pro actions. "＋ tab" and a second workbook checked in the browser on 8 Dec; "Duplicate" not clicked. |
| Server gate: `records_push` returns `402 {upgrade: "sheets_pro"}` when a free user creates a 2nd `sheetbook` or `sheettab` | ✅ | Django tests `test_free_tier_one_book_one_tab` and `test_pro_unlimited` pass (8 Dec) |
| Refund or revoke: nothing deleted; extras become read-only; the user picks which workbook stays editable | 🟡 | A refund expires the entitlement and never deletes data. The read-only behaviour and the "pick one" step in the UI need checking. |
| Paywall modal ("Need another workbook?" / "Need another tab?" / "Sheets Pro") | 🧪 | Shows the local price; a "Paying from outside India?" switch; a mobile number field for Cashfree. Signed-out users are asked to create a free account first. 8 Dec: the signed-out version was checked in the browser; the signed-in version (price, switch, phone field) still needs checking. |
| Paywall shown only on a paid action, never on a timer | ✅ | By design |
| Founding-member strip on the Sheets home | 🧪 | |
| Founding-member price rule ("goes up after the first 1,000") | ⬜ | Copy and counter not built |

### 2.7 Payments
| Item | Status | Notes |
|---|---|---|
| `Entitlement` (sku `sheets_pro`, `expires_at=None` = lifetime) | 🧪 | `core/models.py` |
| `PaymentOrder` (created / paid / failed / refunded), `PaymentEvent` (unique per provider and event) | 🧪 | Migration `0014_siteconfig_payments` |
| Cashfree checkout on `/pay/cashfree/<order>` with its own CSP | 🧪 | Server sets the amount (default ₹499, from Admin) |
| Cashfree webhooks (HMAC): success, failed, refund | 🧪 | `test_cashfree_paid_and_refund` passes against a simulated webhook. Still needs a sandbox run. |
| Dodo hosted checkout for the "Sheets Pro" product at $9.99 | 🧪 | |
| Dodo webhooks (Standard Webhooks): `payment.succeeded`, `payment.failed`, `refund.succeeded` | 🧪 | `test_dodo_standard_webhook` passes against a simulated webhook. Still needs a sandbox run. |
| `/pay/return` asks the provider directly, then polls `/api/pay/status` | 🧪 | Unlocks even if the webhook is late |
| Idempotent webhooks | 🧪 | |
| Keys encrypted in `SiteConfig`, key derived from `DJANGO_SECRET_KEY` | ✅ | `test_secrets_are_encrypted_and_masked` passes. Re-enter the keys if the secret is rotated. |
| Admin page: version switch, prices, masked keys, webhook URLs, grant/revoke Pro by email, latest 30 orders | 🧪 | Not yet clicked through |
| Rail chosen by time zone (India → ₹), with a manual switch | 🧪 | |
| Sandbox purchase and refund on both rails | ⬜ | Release checklist step 4 |
| Live mode | ⬜ | |

**Expected fees per sale**
| Sale | Rail | Fee |
|---|---|---|
| ₹499 | Cashfree, during its 0% new-merchant offer (till 31 Mar 2027, up to ₹20 lakh) | about ₹0 (GST may still apply to the waived fee) |
| ₹499 | Cashfree, standard 1.95% + GST | about ₹11.5 |
| $9.99, US card | Dodo, 4% + $0.40 | about $0.80 |
| $9.99, non-US card | Dodo, +1.5% | about $0.95 |

### 2.8 v2 design (`/appv2`)
| Item | Status | Notes |
|---|---|---|
| `/appv2` route, `data-ui="v2"`, `appv2.css` | 🧪 | |
| Admin version switch (v1 or v2 for users; admins see both) | 🧪 | Public links, `/login/`, `/demo/`, Google sign-in and the Cashfree return page all follow it |
| Top bar: pill tabs Home · Notebook · Review · Plan · Sheets, period switcher | 🟡 | Tabs and period switcher ✅ (8 Dec). Missing the wireframe's "Ask, log or go… ⌘K" box and avatar. |
| Phone 1: feeling step | 🟡 | Max 3 picks and "Continue with N picked" work (8 Dec). Still differs: no icons, and the card order and tints don't match §8.1. |
| Phone 2: Home | 🟡 | Checked 8 Dec. The hero card, Handled and Coming up are there. Issues: the logo is cut to "PlannedOut.i", and the "Coming up" label wraps onto the end of the Handled pill row. The bottom bar is Home · Notebook · Add · Review · Plan (no Sheets); its highlight on Sheets was fixed. |
| Phone 3: shareable year card | ⬜ | |
| D1 Home | 🟡 | Checked 8 Dec: close to the wireframe (hero, Close the cycle, Handled/Coming up, short notebook, Assistant column). The page scrolls at 1440×900 (1,375 px in the demo); there's no ⌘K box or avatar. |
| D2 Notebook | 🟡 | Checked 8 Dec: period segment, filters, search, "＋ New", day headings with totals, checkboxes. The bulk bar and footer strip weren't exercised. |
| D3 Review | 🟡 | No "＋ Add card" or "Edit board" yet ("More analysis" opens the v1 review instead) |
| D4 Sheets home | 🟡 | Checked 8 Dec. The plan chip and workbook meta line are built, and the strip no longer promises history or sharing. Left: the template subtitle, a price in the strip, sample amounts in the Family emergency file template, folder import. |
| D5 Sheets editor | 🟡 | Missing History and Share (both ⏸). Italic, Sort, Freeze, Filter and the encrypted chip were added on 4 Dec (🧪). The paywall copy is close. |
| Plan, Settings, Accounts, Import screens | 🟡 | v1 layouts in v2 colours. No wireframes yet |
| Billing a card from v2 | 🟡 | Uses a browser prompt; should be an inline form |
| Fonts | 🟡 | System rounded stack until the font files are added |

### 2.9 Marketing and growth
| Item | Status | Notes |
|---|---|---|
| Positioning line: "Private Google Sheets. Every Excel function, always saved, on every device — encrypted so even we can't read it." | ✅ (decided) | Used on the Sheets home |
| Hook 1: "If something happened to you tomorrow, would your family know where everything is?" | ⬜ | Proof point: ₹86,917 crore of unclaimed deposits in RBI's DEA Fund (30 Jun 2026) |
| Hook 2: "Stop emailing yourself Excel files" (before/after of `final_v7.xlsx`) | ⬜ | |
| Hook 3: "Google can read your Sheets. We can't read ours." | ⬜ | After the security review |
| Hook 4: "Every Excel formula. No Excel licence." | ⬜ | Careful: about 110 functions today |
| Template SEO pages | ⬜ | See §2.5 |
| Short videos and carousels via Metricool / Typefully | ⬜ | One template per post |
| Free downloadable checklist: "25 things your family needs to know" | ⬜ | |
| Launch on 1 Jan 2027 with the founding-member offer | ⬜ | |
| Seasonal pushes: tax season, Diwali clean-up, wedding season | ⬜ | |
| Pricing page that states the limits honestly: no macros, live refresh rather than live cursors, losing all recovery keys means data is lost | ⬜ | |

---

## 3. Free vs Pro, as planned (with status)

| Feature | Free | Pro | Status |
|---|---|---|---|
| Workbooks | 1 | Unlimited (fair-use storage cap) | 🧪 (cap ⬜) |
| Tabs per workbook | 1 | Unlimited | 🧪 |
| All functions and formatting | ✓ | ✓ | 🧪 |
| Formulas across tabs | — | ✓ | 🧪 |
| Import xlsx | First tab | Whole workbook, or a folder | 🧪 / folder ⬜ |
| Export xlsx and csv | ✓ | ✓ | 🧪 |
| Secret cells | ✓ | ✓ | 🧪 |
| Auto-lock | ✓ | ✓ | ⬜ |
| Version history | 24 h | 90 days | ⏸ |
| Sharing | View-only, 1 person | Edit, up to 6 | ⏸ |
| Emergency access | — | ✓ | ⏸ |
| Price | Free | $9.99 once · ₹499 once (open) | 🧪 |

---

## 4. Where the build differs from the plan

1. **Engine (🔁).** The plan was Univer: 500+ functions, but a heavy bundle, and xlsx support is a paid add-on. The build is a custom engine: about 110 functions, about 18 KB over the network, no licence risk. That's a fine trade for launch. Keep the function list growing, and don't claim "every Excel function" in ads until coverage is wider.
2. **Copying secret cells (🔁).** The build copies an empty value; the plan copied the real value and cleared it after 30 s. Pick one. The current behaviour is safer but less useful for passwords.
3. **Wireframe copy promises unbuilt features.** The D4 founding strip and the D5 paywall mention "90-day history, family sharing", but the live paywall correctly leaves them out. Keep the live copy that way until those ship.

---

## 5. Current build: details

### 5.1 v2 design
- Same app, data and logic as `/app`. `templates/appv2.html` sets `data-ui="v2"` and loads `static/css/appv2.css`.
- Code in `static/js/app.js` that only applies to v2 sits behind `V2`. Home, Notebook and Review are separate v2 screens: `v2Home`, `v2Notebook` and `v2Review`.
- One look: cream paper, cocoa text, pastel pills. No theme picker and no dark mode. The v1 theme choice stays saved for `/app`.
- **Home:**
  - Main card: greeting, "free to spend till …" or "drawn from savings so far", one number, one sentence, a day-of-cycle bar, a sticky note, and a "How?" breakdown.
  - 3-step "Close the cycle" card.
  - "Handled" and "Coming up" pills.
  - A short notebook with an entry box.
  - First-run setup card and the feeling step.
- **Notebook:**
  - Period, account, category and kind filters, search, and a "＋ New" menu.
  - Rows grouped by day under handwritten headings.
  - Bulk bar: set category, set kind, move to account, delete.
  - Entry row, then a totals strip.
- **Review:** a summary sentence; cards for in vs out on one scale, where it goes, how long savings last and the share kept, categories over time, where you spend most often, and the answer pinned from chat. Scopes: Cycle, 3 months, 6 months, Year.
- Entry boxes send their text through the Assistant.

### 5.2 Sheets files
- `static/js/sheets/`:
  - `formula.js`: the engine
  - `grid.js`: the virtualised grid
  - `index.js`: the screen and paywall
  - `export.js`: xlsx and csv export
  - `templates.js`: starter workbooks
- `static/css/sheets.css`.

### 5.3 Payment setup
1. **Cashfree** → Developers → API keys: paste the App ID and Secret key with mode `test`. Add the webhook URL shown in Admin for payment success, failed and refund.
2. **Dodo**: create a one-time product, "Sheets Pro", at $9.99. Paste the product id (`pdt_…`), the API key and the webhook secret (`whsec_…`). Add the webhook URL for `payment.succeeded`, `payment.failed` and `refund.succeeded`.
3. Test both, then set both to `live`.

### 5.4 Files changed
- **New**:
  - `core/payments.py`, `core/config_store.py`, `core/migrations/0014_siteconfig_payments.py`, `core/tests_v2.py`
  - `templates/appv2.html`, `templates/pay_cashfree.html`
  - `static/css/appv2.css`, `static/css/sheets.css`
  - `static/js/sheets/*`, `static/js/paycf.js`
  - `tests/sheets.test.mjs`
  - `documentation/wireframes/*`, this doc
- **Changed**:
  - `static/js/app.js`, `static/js/admin.js`, `static/js/login.js`
  - `core/views.py`, `core/urls.py`, `core/models.py`, `core/context_processors.py`, `core/google_auth.py`, `core/monitor.py`
  - `config/settings.py`, `build.mjs`
  - `templates/base.html`, `templates/app.html`, and the public templates

---

## 6. Design tokens (from the wireframes)

- Background `#F6F0E7` · card `#FFFBF5` · lines `#E6DACB` / `#EFE5D8` · text `#4A3B32` · muted `#75645A` · primary `#6B4F3F` (white text)
- Pastels: peach `#F6D9C8` · sage `#DCE5D0` · butter `#F5E6B8` · lavender `#E3DBF0` · sky `#D6E6EE` · sun `#FBE7C2` · blank `#EDE3D6`
- Good `#4F6B3F` · progress `#9DB08C` · in-bars `#E7C97A` · out-bars `#C9A78F`
- Fonts: Nunito for UI and numbers (tabular figures); Caveat for handwritten notes and day headings only
- Radii: cards 20–24px, pills 999px, sticky notes 6px rotated 2–4°. Light theme only.

---

## 7. Open questions

1. India price: ₹499 or ₹199?
2. KYC entity: individual now, or wait for Pravaha.AI incorporation?
3. Copying secret cells: empty value (current) or real value with a 30 s clipboard clear?
4. Fair-use storage cap for lifetime buyers: 50 MB?
5. Sheets formulas reading PlannedOut data: v2, or sooner?

---

## 8. Wireframe mockups (target design)

The source of truth is the editable canvas, https://claude.ai/artifact/RkGhQ3UEV5wFkGwtBLAzX9, and the `.dc.html` files in `documentation/wireframes/`. The mockups below copy their layout and wording so this doc can be built from on its own. Each mockup has an implementation checklist.

### 8.1 Phone 1: feeling step (`Main.dc.html`) — status 🟡
```
┌──────────────────────────────┐
│ PlannedOut                   │
│ hey, welcome in  (Caveat)    │
│                              │
│ What would make money feel   │
│ calmer for you?              │
│ Pick up to 3. We'll set      │
│ things up around them.       │
│ ┌──────────────────────────┐ │
│ │ ⌂ No surprise bills      │ │ peach
│ │   Rent, EMIs, yearly…    │ │
│ ├──────────────────────────┤ │
│ │ ◎ Know what I can spend  │ │ butter
│ │   One clear number till  │ │
│ │   payday                 │ │
│ ├──────────────────────────┤ │
│ │ ❦ Stop dipping into      │ │ sky
│ │   savings                │ │
│ │   Keep my cushion        │ │
│ │   untouched              │ │
│ ├──────────────────────────┤ │
│ │ ▲ Save for something     │ │ sage
│ │   A trip, a gadget, a    │ │
│ │   fund                   │ │
│ ├──────────────────────────┤ │
│ │ ☀ Just see where it goes │ │ sun
│ │   Start noting, no setup │ │
│ └──────────────────────────┘ │
│ no budgets to fail.          │
│ just a clearer picture.      │
│ [ Continue with 2 picked ]   │
│         Skip for now         │
└──────────────────────────────┘
```
- [ ] Five cards with these titles, subtitles, icons and tints
- [x] Maximum of 3 picks; the button reads "Continue" or "Continue with N picked" (checked 8 Dec)
- [ ] Picks seed the Home pins and the Review board
- [x] Skippable ("Skip for now"); "shown once" not re-checked

### 8.2 Phone 2: Home (`Home.dc.html`) — status 🟡
```
┌──────────────────────────────┐
│ Good evening, Asterisk       │
│ Wed, 2 Dec · day 2 of your   │
│ cycle                        │
│ ┌──────────────────────────┐ │
│ │ you're doing fine ✎      │ │ (sticky note, rotated)
│ │ Free to spend till 30 Dec│ │
│ │ ₹12,400                  │ │
│ │ Rent and your EMI are    │ │
│ │ handled. You're covered  │ │
│ │ till payday.             │ │
│ │ ▓░░░░░░░░░ 28 days to go │ │
│ └──────────────────────────┘ │
│ Already handled ₹37,500 this │
│ cycle                        │
│ (✓ Rent ₹25,000)             │
│ (✓ Home loan EMI ₹7,500)     │
│ (✓ SIP ₹5,000)               │
│ Coming up                    │
│  8 Dec Electricity    ₹1,800 │
│ 12 Dec HDFC card bill ₹14,200│
│ 15 Dec Netflix          ₹649 │
│ ┌ 5 days noted this week ──┐ │
│ │ Food spends are lower    │ │
│ │ than last month.         │ │
│ └──────────────────────────┘ │
│ Groceries ₹1,240 noted.      │
│ Still ₹12,400 free.          │
│ ┌──────────────────────────┐ │
│ │ What did you spend on?   │ │
│ └──────────────────────────┘ │
│ [chai 30] [auto 120]         │
│ [dinner with Riya 860]       │
├──────────────────────────────┤
│  Home    Notebook    Sheets  │
└──────────────────────────────┘
```
- [ ] Greeting, plus date and day of cycle
- [ ] Hero card with the sticky note, one number, one sentence and the day bar
- [ ] "Already handled" total with ✓ pills
- [ ] "Coming up" list with a day badge
- [ ] Weekly streak card with one insight sentence
- [ ] Confirmation line after an entry
- [ ] Entry box with suggestion chips from history
- [ ] Bottom bar: Home · Notebook · Sheets. The wireframe shows 3 tabs; decide whether Review and Plan sit behind the avatar on phones.

### 8.3 Phone 3: shareable year card (`ShareCard.dc.html`) — status ⬜
```
┌──────────────────────────────┐
│            2027              │ (big, clay-style digits)
│       my money,              │
│       minus the worry        │ (Caveat)
│ ┌──────────────────────────┐ │
│ │ ⌂ no surprise bills      │ │ peach pill
│ ├──────────────────────────┤ │
│ │ ◎ knowing what's free to │ │ butter pill
│ │   spend                  │ │
│ ├──────────────────────────┤ │
│ │ ❦ a cushion I don't touch│ │ sky pill
│ ├──────────────────────────┤ │
│ │ ▲ Goa trip by March      │ │ sage pill
│ └──────────────────────────┘ │
│ a little clearer             │
│ every month.                 │
│                 plannedout.in│
└──────────────────────────────┘
```
- [ ] Built from the user's feeling picks plus one goal they write themselves
- [ ] Exports as a PNG at 1080×1350 (portrait social size)
- [ ] Share sheet on phones, download on desktop
- [ ] No amounts on the card (privacy)

### 8.4 D1: Desktop Home (`DeskHome.dc.html`) — status 🟡
```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ PlannedOut  (Home) Notebook Review Plan Sheets    ‹ 1 Dec – 30 Dec ›  [Ask, log or go… ⌘K] (A)│
├─────────────────────────────────────────────────────────────────┬─────────────────────────┤
│ ┌ HERO ───────────────────────────────────────┐ ┌ Close the month┐│ Assistant               │
│ │ you're doing fine ✎ (sticky)                │ │ ✓ Pay rent,    ││ Type a spend, a         │
│ │ Good evening, Asterisk · free to spend      │ │   EMI, SIP     ││ question, or "help".    │
│ │ till 30 Dec                                 │ │ 2 Bill HDFC    ││ [bill HDFC card]        │
│ │ ₹12,400                         How?        │ │   card ·       ││ [what's left to pay]    │
│ │ Rent and your EMI are handled. You're       │ │   ₹14,200      ││ [food vs Nov]           │
│ │ covered till payday.                        │ │   [Do it]      ││ Recent                  │
│ │ ▓▓░░░░░░░░░░░░ day 2 · 28 to go             │ │ 3 Close        ││ ✓ Groceries·HDFC·₹1,240 │
│ └─────────────────────────────────────────────┘ │   December     ││   Undo                  │
│ Handled  (✓ Rent ₹25,000) (✓ Home loan EMI      └────────────────┘│ ✓ Auto·Cash·₹120 Undo   │
│          ₹7,500) (✓ SIP ₹5,000)                                   │ ✓ Salary·Main·₹1,00,500 │
│ Coming up (8 Dec · Electricity ₹1,800) (15 Dec · Netflix ₹649)    │   Undo                  │
│ ┌ Notebook  [All accounts] Main  HDFC card  Cash  Open full → ──┐ │ ┌ Pinned · Food vs     ┐│
│ │ 1 Dec  Salary         Main      Income         +₹1,00,500     │ │ │ last month           ││
│ │ 2 Dec  Groceries      HDFC card Grocery          ₹1,240       │ │ │ Nov ▇▇▇▇▇▇ ₹6,210    ││
│ │ 2 Dec  Auto           Cash      Travel             ₹120       │ │ │ Dec ▇ ₹1,360         ││
│ │ 2 Dec  [New entry……………………………………………]  Enter to save · Tab for  │ │ │ 2 of 30 days in      ││
│ │                                                columns        │ │ └──────────────────────┘│
│ └───────────────────────────────────────────────────────────────┘ │ [Ask, log or go…     ⏎]│
│                                                                   │ Runs on your device     │
└───────────────────────────────────────────────────────────────────┴─────────────────────────┘
```
- [ ] Top bar: pill tabs, period switcher, global "Ask, log or go… ⌘K", avatar
- [ ] Hero card: sticky note, greeting with "free to spend till …", the number, "How?", the sentence and the day bar
- [ ] "Close the month" card in 3 steps: ✓ done, numbered pending steps, "Do it" on the next one
- [ ] Handled and Coming up pill rows
- [ ] Short notebook with account chips and "Open full notebook →"; entry row at the bottom with the hint "Enter to save · Tab for columns"
- [ ] Assistant column: idle line, 3 suggestion chips, Recent with Undo, one pinned card, input, "Runs on your device"
- [ ] The page itself never scrolls at 1440×900 (8 Dec: Home is 1,375 px tall in the demo)

### 8.5 D2: Notebook (`DeskLedger.dc.html`) — status 🟡
```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ PlannedOut  Home (Notebook) Review Plan Sheets    ‹ 1 Dec – 30 Dec ›  [Ask, log or go… ⌘K] (A)│
├───────────────────────────────────────────────────────────────────────────────────────────┤
│ Notebook  (This cycle) Quarter Year Custom   All accounts ▾  Category ▾  Kind ▾            │
│           [Search notes…]                                                       [＋ New ▾]│
│                                         ┌ New row / Paste from Excel / Import file (.xlsx,│
│                                         │ .csv) / Mark card billed ┘                      │
│ ┌ 2 selected · ₹1,360   Set category ▾  Set kind ▾  Move to account ▾  Delete ───────────┐ │
│ Date    Note              Account     Category    Kind       Amount                       │
│ Tuesday, 1 December (Caveat)        In ₹1,00,500 · Out ₹32,500 · Invested ₹5,000          │
│ ☐ 1 Dec  Salary            Main        Income      Regular    +₹1,00,500                   │
│ ☐ 1 Dec  Rent              Main        Housing     Fixed        ₹25,000                    │
│ ☐ 1 Dec  Home loan EMI     Main        Loan        Fixed         ₹7,500                    │
│ ☐ 1 Dec  SIP               Main        —           Invest        ₹5,000                    │
│ Wednesday, 2 December (Caveat)                               Out ₹3,880                    │
│ ☑ 2 Dec  Groceries         HDFC card   Grocery     Everyday      ₹1,240                    │
│ ☑ 2 Dec  Auto              Cash        Travel      Everyday        ₹120                    │
│ ☐ 2 Dec  [New entry………………………………]               Enter saves · ? for shortcuts             │
├───────────────────────────────────────────────────────────────────────────────────────────┤
│ All accounts  Started with ₹84,200 · In ₹1,00,500 · Out ₹36,380 · Invested ₹5,000 ·        │
│ Now ₹1,43,320                                                                         ✦   │
└───────────────────────────────────────────────────────────────────────────────────────────┘
```
(The rows are illustrative; the day totals and footer figures are the wireframe's.)
- [ ] Period segment (This cycle / Quarter / Year / Custom) plus account, category and kind dropdowns and search
- [ ] "＋ New ▾" menu with 4 items
- [ ] Day groups with handwritten headings and a per-day total
- [ ] Checkboxes, and a bulk bar showing the count and selected total
- [ ] Entry row at the bottom: "Enter saves · ? for shortcuts"
- [ ] Footer strip: started with / in / out / invested / now
- [ ] ✦ button (opens the Assistant)

### 8.6 D3: Review (`DeskReview.dc.html`) — status 🟡
```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ PlannedOut  Home Notebook (Review) Plan Sheets                    [Ask, log or go… ⌘K] (A)│
├───────────────────────────────────────────────────────────────────────────────────────────┤
│ Review   Cycle  3 months  6 months  (Year)  2026 ▾                ＋ Add card   Edit board  │
│ ┌ a steady year (sticky) ──────────────────────────────────────────────────────────────┐  │
│ │ 2026 in a sentence: you kept ₹2.6 lakh, about 18% of what came in.                    │  │
│ │ Food rose 12% since summer. Shopping fell. Car insurance (₹24,000) is due in March.   │  │
│ └───────────────────────────────────────────────────────────────────────────────────────┘  │
│ ┌ In vs out, same scale ──────────────────────────┐ ┌ Where it goes ──────────────────┐   │
│ │ ▇▒ ▇▒ ▇▒ ▇▒ ▇▒ ▇▒ ▇▒ ▇▒ ▇▒ ▇▒ ▇▒ ▇▒              │ │ Fixed (rent, EMI, bills)  52%   │   │
│ │ J  F  M  A  M  J  J  A  S  O  N  D               │ │ Everyday (food, travel,   31%   │   │
│ │ ■ Came in  ■ Went out                           │ │   fun)                          │   │
│ │ click a month to open it in Notebook            │ │ Yearly (insurance, fees)  17%   │   │
│ └─────────────────────────────────────────────────┘ │ Savings would last  41 months   │   │
│                                                     │ Kept this year      18%         │   │
│                                                     └─────────────────────────────────┘   │
│ ┌ Categories over time ────────┐ ┌ Where you spend most ┐ ┌ Pinned from chat ───────────┐ │
│ │ Food up ₹2,100 a month       │ │ often                │ │ "compare oct vs sep"        │ │
│ │ Travel down ₹800 a month     │ │ Swiggy  48 times     │ │ October ₹41,200 vs          │ │
│ │ Shopping down ₹1,200 a month │ │ Amazon  29 times     │ │ September ₹46,900           │ │
│ │ Bills steady                 │ │ Uber    21 times     │ │ ₹5,700 less, mostly         │ │
│ └──────────────────────────────┘ └──────────────────────┘ │ shopping. Re-runs for the   │ │
│                                                           │ scope you pick.             │ │
│                                                           │ See the rows →              │ │
│                                                           └─────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────────────────────┘
```
- [ ] Scope segment, a year dropdown, "＋ Add card", "Edit board"
- [ ] Sentence card with a sticky-note mood word
- [ ] In vs out bars on a shared scale (in `#E7C97A`, out `#C9A78F`); clicking a month opens Notebook
- [ ] Where it goes: 3 splits, savings runway, share kept
- [ ] Categories over time as sentences, not a table
- [ ] Top merchants by count
- [ ] Pinned-from-chat card with "See the rows →"

### 8.7 D4: Sheets home, free user (`DeskSheetsFiles.dc.html`) — status 🟡
```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ PlannedOut  Home Notebook Review Plan (Sheets)                    [Ask, log or go… ⌘K] (A)│
├───────────────────────────────────────────────────────────────────────────────────────────┤
│ Sheets                                                      (Free plan · 1 workbook · 1 tab)│
│ Every Excel function, always saved, encrypted on your device. Not even we can read them.  │
│                                                                                           │
│ Your workbooks                                                                            │
│ ┌─────────────────────────────┐  ┌ - - - - - - - - - - - - ┐                               │
│ │ ▦ Family emergency file     │  ╎ ＋ New workbook  🔒 Pro  ╎                               │
│ │ 1 tab · edited 2 hours ago  │  └ - - - - - - - - - - - - ┘                               │
│ │ · Saved ✓                   │                                                           │
│ └─────────────────────────────┘                                                           │
│ ┌ Bring your Excel here ───────────────────────────────────────────────────────────────┐  │
│ │ ╭ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - ╮           │  │
│ │ ╎ Drop a .xlsx or .csv here                                    [Choose file]╎         │  │
│ │ ╎ Free: first tab of one file. Pro: whole workbooks, or a folder of files. ╎          │  │
│ │ ╰ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - ╯           │  │
│ └───────────────────────────────────────────────────────────────────────────────────────┘  │
│ Start from a template   Filled with sample rows you can clear                             │
│ ┌──────────────┐┌──────────────┐┌──────────────┐┌──────────────┐┌──────────────┐┌───────┐ │
│ │▒ peach       ││▒ lavender    ││▒ butter      ││▒ sage        ││▒ sky         ││▒      │ │
│ │Family        ││Passwords &   ││Net worth     ││Rent ledger   ││Trip planner  ││Blank  │ │
│ │emergency file││IDs           ││FDs, funds,   ││Tenant,       ││Budget,       ││An     │ │
│ │Accounts,     ││Secret cells  ││gold,         ││deposit,      ││bookings,     ││empty  │ │
│ │policies,     ││stay masked   ││property      ││receipts      ││packing       ││grid   │ │
│ │nominees      ││              ││              ││              ││              ││       │ │
│ └──────────────┘└──────────────┘└──────────────┘└──────────────┘└──────────────┘└───────┘ │
│ ┌ founding member (Caveat) · Unlimited workbooks and tabs, formulas across tabs,  [See Pro]┐│
│ │ 90-day history, family sharing. $9.99 once (₹ price in India).                          ││
│ └──────────────────────────────────────────────────────────────────────────────────────────┘│
└───────────────────────────────────────────────────────────────────────────────────────────┘
```
- [x] Workbook cards; "New workbook" with a 🔒 Pro badge for free users
- [x] Drop zone and file picker, with the free/Pro line
- [x] 6 template cards with tints
- [x] Founding-member strip with "See Pro"
- [x] "Free plan · 1 workbook · 1 tab" chip in the header
- [x] "1 tab · edited 2 hours ago" meta line on each workbook card (shows "1 tab · just now"; no "Saved ✓")
- [ ] "Filled with sample rows you can clear" subtitle (also: the Family emergency file template has no sample amounts)
- [x] Strip copy: "90-day history, family sharing" dropped
- [ ] Strip copy: add the price
- [ ] Folder import for Pro (§2.5)

### 8.8 D5: Sheets editor with the paywall (`DeskSheetsEditor.dc.html`) — status 🟡
```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ PlannedOut  Home Notebook Review Plan (Sheets)                    [Ask, log or go… ⌘K] (A)│
├───────────────────────────────────────────────────────────────────────────────────────────┤
│ ← All workbooks   Family emergency file   Saved ✓  🔒 End-to-end encrypted                 │
│                                                       History   Export ▾   [Share]        │
│ [B] [I] [₹] [%]  [Make secret]  Sort ▾  Filter  Freeze ▾                                  │
│ F11 │ fx │ =SUM(F2:F5, F8)                                                                │
│ ┌───┬──────────────┬────────────┬──────────┬─────────────┬────────────┬──────────────┐   │
│ │   │ A            │ B          │ C        │ D           │ E          │ F            │   │
│ │ 1 │ Account      │ Bank       │ Number   │ Nominee     │ Login      │ Balance      │   │
│ │ 2 │ Savings      │ HDFC       │ ••••••   │ Spouse      │ ••••••     │ ₹4,20,000    │   │
│ │ 3 │ FD           │ SBI        │ ••••••   │ Spouse      │            │ ₹6,00,000    │   │
│ │ 4 │ PPF          │ SBI        │ ••••••   │ Child       │ ••••••     │ ₹5,40,000    │   │
│ │ 5 │ Demat        │ Zerodha    │ ••••••   │ Spouse      │ ••••••     │ ₹3,05,000    │   │
│ │ … │              │            │          │             │            │              │   │
│ │11 │ Total        │            │          │             │            │[₹20,15,000]  │   │
│ └───┴──────────────┴────────────┴──────────┴─────────────┴────────────┴──────────────┘   │
│ (Accounts) [＋🔒]                                          Sum ₹20,15,000 · Count 5         │
│                       ┌──────────────────────────────────────────────┐                    │
│                       │ Need another tab?                            │                    │
│                       │ Your first workbook is free forever. Pro     │                    │
│                       │ adds unlimited workbooks and tabs, formulas  │                    │
│                       │ across tabs, 90-day history and family       │                    │
│                       │ sharing.                                     │                    │
│                       │ $9.99 once · yours for life                  │                    │
│                       │ ₹ price shown in India                       │                    │
│                       │ [ Unlock ]  [ Not now ]                      │                    │
│                       │ Encrypted on your device. Only you and the   │                    │
│                       │ people you share with can read your sheets.  │                    │
│                       └──────────────────────────────────────────────┘                    │
└───────────────────────────────────────────────────────────────────────────────────────────┘
```
(The cell values are illustrative; the formula, total and status-bar figures are the wireframe's.)
- [x] Back link, workbook name, "Saved ✓"
- [x] Export ▾ (xlsx all tabs, csv this tab)
- [x] Bold, ₹, %, "Make secret"
- [x] Formula bar showing the cell address
- [x] Masked secret cells
- [x] Tab bar with a locked ＋ for free users
- [x] Sum · Count status bar
- [x] Paywall modal: title, copy, price, Unlock / Not now, encryption line
- [x] "🔒 End-to-end encrypted" chip next to Saved (hidden in demo and browser-only mode)
- [x] Italic button
- [x] Sort ▾, Freeze ▾
- [x] Filter
- [ ] History button (needs version history, ⏸)
- [ ] Share button (needs sharing, ⏸)
- [ ] Paywall copy: keep "90-day history and family sharing" out until they ship; the live copy already does this
