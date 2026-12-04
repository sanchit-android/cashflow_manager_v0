# v2 design, Sheets and payments: development status

Last updated: 3 Dec 2026. Branch: working tree in `cashflow_manager_v0` (not committed yet).

## Status at a glance

| Area | Status | Verified |
|---|---|---|
| `/appv2` route and admin version switch | Built | Django tests written, not yet run |
| v2 design: Home, Notebook, Review | Built to the wireframes | Build passes; not yet reviewed in a browser |
| v2 design: Plan, Sheets, Settings, Accounts, Import | v1 layouts in v2 colours | — |
| Sheets (both `/app` and `/appv2`) | Built | Formula engine tests pass (9 tests, including speed) |
| Free tier limits (1 workbook × 1 tab) | Built, enforced in the browser and on the server | Django tests written, not yet run |
| Payments: Cashfree (₹) and Dodo (international) | Built | Webhook tests written, not yet run; no sandbox payment made yet |
| Admin: Payments & version page | Built | Not yet clicked through |

## To do before release

1. `npm run build`, `python manage.py migrate`, `python manage.py test core`, `npm test`.
2. Browser check of `/appv2` at 1440×900 and 390×844: Home, Notebook, Review, Sheets. Compare against the Design canvas.
3. Enter Cashfree and Dodo **test** keys in Admin → Payments & version. Add both webhook URLs. Buy once with each, then refund once with each.
4. Decide the India price (currently ₹499; open question ₹499 vs ₹199).
5. Optional: add Nunito and Caveat `.woff2` files to `static/fonts/` and uncomment the `@font-face` rules at the end of `static/css/appv2.css`.
6. Switch both payment providers to `live`, then switch users to v2 when ready.

---

## 1. v2 design (`/appv2`)

### How it's built
- Same app, same data, same logic as `/app`. `templates/appv2.html` sets `data-ui="v2"` and loads `static/css/appv2.css`.
- Code in `static/js/app.js` that only applies to v2 sits behind `V2`. Home, Notebook and Review are separate v2 screens: `v2Home`, `v2Notebook` and `v2Review`.
- One look only: light cream paper, cocoa text, pastel pills. There is no theme picker and no dark mode. The v1 theme choice stays saved for `/app`.

### Screens
- **Top bar**:
  - Pill-shaped tabs: Home · Notebook · Review · Plan · Sheets.
  - Period switcher in the bar: `‹ 1 Dec – 30 Dec ›`.
- **Home (wireframe D1)**:
  - Main card: greeting, "free to spend till …" or "drawn from savings so far", one number, one sentence, a day-of-cycle progress bar, a sticky note, and a "How?" breakdown.
  - "Close the cycle" card in 3 steps: pay commitments, bill cards, close. Each step has working buttons.
  - "Handled" and "Coming up" pills.
  - A short notebook with account chips and a "What did you spend on?" entry box.
  - The first-run setup card and the one-time "how should money feel?" step appear for new users.
- **Notebook (D2)**:
  - Period (this cycle / quarter / year), account, category and kind filters, search, and a "＋ New" menu: New row, Paste from Excel, Import file, Mark card billed.
  - Rows grouped by day under handwritten headings, with checkboxes.
  - Bulk bar: set category, set kind, move to account, delete.
  - Entry row at the bottom, then a totals strip.
  - Clicking a row opens the existing edit form.
- **Review (D3)**:
  - A summary sentence for the period.
  - Cards: in vs out on one scale (click a month to open it in Notebook), where it goes, how long savings last and the share kept, categories over time, where you spend most often, and the answer pinned from chat.
  - Scopes: Cycle, 3 months, 6 months, Year.
- **Entry boxes** send the text through the Assistant, so they understand the same phrases as chat.

### Known gaps against the wireframes
- Plan, Settings, Accounts and Import keep v1 layouts (in v2 colours).
- Review has no "＋ Add card" or "Edit board". "More analysis" opens the v1 detailed review in their place.
- Billing a card from v2 asks for the statement amount in a browser prompt, not an inline form.
- No shareable year card yet (phone wireframe 3).
- The fonts are a rounded system stack until the Nunito and Caveat files are added.

### Version switch
- Admin → Payments & version → "App version for users": v1 or v2.
- Users get only the version that's switched on. The other address returns 404 to them; admins can open both.
- These all follow the switch:
  - public links (`{{ APP }}` in templates)
  - `/login/` and `/demo/`
  - Google sign-in
  - the Cashfree return page

## 2. Sheets (Excel-like tab, both versions)

- Files: `static/js/sheets/`.
  - `formula.js`: the engine
  - `grid.js`: the virtualised grid
  - `index.js`: the screen
  - `export.js`: xlsx and csv export
  - `templates.js`: starter workbooks
  - Styles in `static/css/sheets.css`.
- No outside libraries. The code ships as its own chunk (about 63 KB minified, about 18 KB over the network) and loads only when the Sheets tab opens.
- Features:
  - Workbooks and tabs (rename, duplicate, reorder, delete).
  - About 110 Excel functions: maths, stats, IF family, SUMIF(S) and COUNTIF(S), VLOOKUP, XLOOKUP, INDEX and MATCH, text, dates, PMT, FV, NPV, IRR, plus an `EMI()` helper.
  - Cross-tab references (`=Budget!B4`) and recalculation of only the cells that depend on a change.
  - Formats: ₹, $, %, 1,000, date. Bold. Secret cells (masked; double-click shows the value for 10 s).
  - Copy and paste with Excel and Google Sheets, undo and redo, keyboard navigation, column resize.
  - Import .xlsx (formulas arrive as values) and .csv. Export .xlsx (all tabs, with formulas) and .csv.
  - Templates: Family emergency file, Passwords & IDs, Net worth, Rent ledger, Trip planner, Blank.
- Performance: 20,000 formulas take about 100 ms to calculate the first time, and a recalculation after an edit is faster still.
- Storage: encrypted records, the same as the rest of the app. `sheetbook` holds a workbook; `sheettab` holds one tab, up to 2 MB encrypted. Local (no-account) and demo modes work.
- Free tier: 1 workbook × 1 tab.
  - Enforced in the browser and by `records_push`, which returns 402 with `upgrade: sheets_pro`.
  - Sheets Pro (sku `sheets_pro`) unlocks unlimited workbooks and tabs. The demo previews Pro.
- Not supported in v1: charts, pivot tables, conditional formatting, array formulas, macros. Family sharing, version history and emergency access are deferred.

## 3. Payments

- Code: `core/payments.py`, `core/config_store.py`, migration `0014_siteconfig_payments`.
- **Cashfree (India, ₹)**:
  - The server creates the order, with the amount taken from admin settings.
  - Checkout opens on `/pay/cashfree/<order>`. That page has its own CSP allowing Cashfree's script only, so the app keeps its strict CSP and no app data is on it.
  - The buyer's mobile number is required by Cashfree, so the upgrade box asks for it.
  - Webhooks are HMAC-checked with the secret key: payment success, payment failed, refund.
- **Dodo (international, merchant of record)**:
  - Opens Dodo's hosted checkout session for the configured product.
  - Webhooks are Standard Webhooks signed: `payment.succeeded`, `payment.failed`, `refund.succeeded`.
- **On return**, `/pay/return` asks the provider whether the payment went through, so access unlocks even if the webhook is late. The app then confirms by polling `/api/pay/status`.
- **Idempotent**: a repeated webhook is ignored (`PaymentEvent` is unique per provider and event). A refund expires the entitlement and never deletes data.
- **Keys**: entered in Admin and stored encrypted in `SiteConfig`, with a key derived from `DJANGO_SECRET_KEY`. Nothing is in code. If `DJANGO_SECRET_KEY` is rotated, re-enter the keys.
- **Admin page**: version switch, prices, keys (shown masked), webhook URLs, Sheets Pro users with grant and revoke by email, the latest 30 orders.

### Setting up the providers
1. **Cashfree** → Developers → API keys: paste the App ID and Secret key, with mode `test`. Add the webhook URL shown in Admin for payment success, failed and refund.
2. **Dodo**: create a one-time product, "Sheets Pro", at $9.99. Paste the product id (`pdt_…`), the API key and the webhook secret (`whsec_…`). Add the webhook URL for `payment.succeeded`, `payment.failed` and `refund.succeeded`.
3. Test both, then set both to `live`.

## Files changed

- **New**:
  - `core/payments.py`, `core/config_store.py`, `core/migrations/0014_siteconfig_payments.py`, `core/tests_v2.py`
  - `templates/appv2.html`, `templates/pay_cashfree.html`
  - `static/css/appv2.css`, `static/css/sheets.css`
  - `static/js/sheets/*`, `static/js/paycf.js`
  - `tests/sheets.test.mjs`, this doc
- **Changed**:
  - `static/js/app.js` (v2 screens, Sheets tab), `static/js/admin.js` (Payments & version page), `static/js/login.js`
  - `core/views.py` (version gate, free-tier limits), `core/urls.py`, `core/models.py`, `core/context_processors.py`, `core/google_auth.py`, `core/monitor.py`
  - `config/settings.py`, `build.mjs` (code splitting)
  - `templates/base.html`, `templates/app.html`, and the public templates (links use `{{ APP }}`)
