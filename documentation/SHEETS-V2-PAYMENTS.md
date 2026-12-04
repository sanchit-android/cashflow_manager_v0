# Sheets, /appv2 and payments (Dec 2026)

**Status key:** ✅ done and checked in code · ⚠️ partly done or differs from the plan · ❌ not done · ⏳ manual step still to do

_Last checked: 4 Dec 2026. `npm test` passes, and `python manage.py test core` passes (36 tests)._

## What shipped

- ✅ **`/appv2`**: the "calm money" version. It runs the same `static/js/app.js`, the same data and the same logic as `/app`.
  `templates/appv2.html` sets `data-ui="v2"` and loads `static/css/appv2.css`. Everything v2-only in `app.js` sits behind `V2`:
  - ⚠️ one look (`data-theme="calm"`, with an automatic evening mode)
    - The calm look is done. **There is no evening mode**: `appv2.css` says "Light only", and nothing switches the look by time of day. Only the greeting changes ("Good evening").
  - ✅ "Notebook" instead of "Ledger"
  - ✅ the Home greeting with "Handled / Coming up" pills
  - ✅ the one-time "how should money feel?" step (shown as "What would make money feel calmer for you?")
  - ✅ the theme picker hidden (`[data-ui="v2"] [data-look] { display: none; }`)
- ✅ **Version switch**: Admin → *Payments & version*.
  - ✅ Users only get the version that is switched on. The other address returns 404 to them; admins can open both (`core/views.py`).
  - ✅ Public links (`{{ APP }}` in the templates), `/login/`, `/demo/` and the Google sign-in all follow the switch (`core/context_processors.py`).
- ✅ **Sheets** (both versions, under `static/js/sheets/`): workbooks with tabs, about 110 Excel functions, cross-tab references, secret cells, Excel and CSV import and export, and templates.
  - ✅ Stored as encrypted records: `sheetbook` holds a workbook, `sheettab` holds one tab.
  - ⚠️ Loaded only when the Sheets tab opens, as a separate esbuild chunk.
    - The split works, but the chunk is **about 22 KB gzipped**, not 18 KB.
  - ✅ The formula engine and grid are our own code, with no dependencies.
- ✅ **Free tier**: 1 workbook and 1 tab, enforced in the browser (`sheets/index.js`) and on the server (`records_push` returns 402).
  - ✅ Sheets Pro (sku `sheets_pro`) unlocks unlimited workbooks and tabs.
  - ✅ The demo previews Pro.
- ✅ **Payments**: Cashfree for India (₹) and Dodo Payments for international buyers (Dodo is the merchant of record, so it handles VAT/GST).
  - ✅ Keys are entered in Admin and stored encrypted in the `SiteConfig` table. They are never in code.
  - ✅ Both providers' webhooks are signature-checked and idempotent (a retried webhook does nothing).
  - ✅ A refund expires the entitlement.

## After pulling

```
npm run build
python manage.py migrate        # adds SiteConfig, PaymentOrder, PaymentEvent (migration 0014)
python manage.py test core      # locally, set DJANGO_DEBUG=1 or DJANGO_SECRET_KEY first
npm test
```

## Setting up payments (Admin → Payments & version)

These are manual steps in the provider dashboards and in Admin. They can't be checked from the code.

1. ⏳ **Cashfree**: Developers → API keys. Paste the App ID and the Secret key, with mode `test` first.
   - Add the webhook URL shown on the admin page for these events: payment success, payment failed and refund.
   - The webhook is signed with the same secret key.
2. ⏳ **Dodo**: create a one-time product, "Sheets Pro", priced at $9.99. Then paste:
   - the product id (`pdt_…`)
   - the API key
   - the webhook signing secret (`whsec_…`)

   Add the webhook URL for `payment.succeeded`, `payment.failed` and `refund.succeeded`.
3. ⏳ Buy once in test mode with each provider, then switch both to `live`.
   - ✅ You can grant or revoke Pro by email on the same page.
4. ⏳ Once payments are live, set `PRO_PREVIEW=0`. It defaults to `1`, which unlocks paid layouts for everyone (`config/settings.py`).

Notes:

- ✅ Cashfree's checkout script can't run under the app's strict security policy (CSP), so checkout opens on `/pay/cashfree/<order>`.
  That page has a relaxed CSP that allows Cashfree only, and no app data is ever on it.
- ✅ Cashfree requires the buyer's mobile number, so the upgrade box asks for it.
- Secrets are encrypted with a key derived from `DJANGO_SECRET_KEY`. If you rotate that key, re-enter the secrets.

## Fonts

❌ Not done yet. `static/fonts/` doesn't exist, so v2 uses a rounded system font stack.

To get the exact mockup fonts:

1. Add `nunito-variable.woff2` and `caveat-variable.woff2` to `static/fonts/`.
2. Uncomment the `@font-face` rules at the end of `static/css/appv2.css`.

The CSP only allows fonts served from our own site.
