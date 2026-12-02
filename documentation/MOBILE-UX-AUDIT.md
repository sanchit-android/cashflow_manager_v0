# Mobile UX audit

December 2026. Covers every public page and every app screen on a phone, with the demo household loaded.

## How this was checked

- **Device:** iPhone 13 emulation (390×844, WebKit, which is Safari's engine, touch on). Default theme (Monsoon Sky).
- **Pages:** 14 public pages (home, features, themes, about, contact, privacy, changelog, login, calculators and two calculators, two guides, demo). App: Home, Ledger, Review (Month / 3M / 6M / Year), Plan (all 3 sub-views), Accounts, Import, Settings, the Add sheet (Type, Keypad, an answer) and the Add / Edit transaction form.
- **Automatic checks on every screen:**
  - the page being wider than the screen
  - tap targets under 32px
  - inputs under 16px, which make iOS zoom in on focus
  - text under 12px
  - fixed bars covering content
- **Not covered:**
  - The real iOS keyboard. An emulator can't open it, so keyboard findings come from the user's screenshots and the code.
  - Other themes, small phones (iPhone SE, 375×667), landscape, and a signed-in non-demo account.

**Verdict:** the public pages are fine. Every problem below is inside the app. Most of them come from six shared causes, so fixing those causes clears most of the list at once.

**Status** (updated as the phases land): ✅ done and checked in the iPhone emulator · 📱 done, needs a check on a real iPhone (keyboard) · 🔄 in progress · ⬜ not started

---

## 1. Shared causes (fix once, many screens improve)

| Status | # | Cause | Where | What the user sees |
|---|---|---|---|---|
| ✅ | C1 | **Items in a `.row` can't shrink.** `.row > * { flex: 0 0 auto }` | [app.css:163](../static/css/app.css#L163) | On Home, the "What do you want to see every time you open PlannedOut?" heading is 452px wide on a 390px screen. The whole page becomes 482px wide, so iOS pans sideways. That's why ✕ and the send button were cut off in the Add sheet. The same rule breaks Plan → "Coming up" (date, name, kind and amount wrap at random) and pushes the month → arrow onto its own line. |
| 📱 | C2 | **Sheets are pinned to the full page, not the visible screen.** | [app.css:409-410](../static/css/app.css#L409-L410), [chat.js:397-399](../static/js/chat.js#L397-L399) | When the keyboard opens, iOS scrolls the page behind and the sheet goes with it. The background shows between the input and the keyboard. `body { overflow: hidden }` doesn't lock the page on iOS. |
| ✅ | C3 | **Sky theme glass on things that sit over content.** The bottom nav, sticky header and every sheet are see-through with a blur. | [app.css:728-739](../static/css/app.css#L728-L739), [app.css:758-764](../static/css/app.css#L758-L764) | Text shows through the tab bar ("Shopping down ₹2,800" readable behind *Home · Ledger*). Ledger rows show *between the fields* of the Add/Edit form. The header logo overlaps scrolled text. Sky is the **default** theme, so most users get this. |
| ✅ | C4 | **No shared sheet behaviour.** Each of the 6 sheets builds its own backdrop. | [chat.js:180](../static/js/chat.js#L180), [app.js:700, 1645, 1815, 1947, 2334](../static/js/app.js#L1947) | Swipe-to-close only exists on the Add sheet, and only on a 40×4px line. The others show the pill but ignore swipes. No sheet closes on phone Back. The page behind stays reachable with the keyboard's ^ ∨ arrows. ✕ is about 24×22px or missing. |
| ✅ | C5 | **Desktop spreadsheet grid used as-is on phones.** | Plan, Accounts | A/B column letters, a formula bar, a "Ready" status bar, column B cut off at the edge, and 16×40px filter buttons. Ledger already has a phone list view. These screens don't. |
| ✅ | C6 | **Small controls with no phone sizes.** | See §3 | Destructive ✕ buttons 22–24px wide sitting next to amounts. A 12px checkbox in Settings. The Type/Keypad toggle has 3px padding. |

---

## 2. Findings by screen

Severity: **P0** broken or blocks a task · **P1** looks broken or is easy to mis-tap · **P2** polish.

### Add sheet (chat): Type and Keypad

| Status | Sev | Finding | Cause |
|---|---|---|---|
| 📱 | P0 | With the keyboard open, the sheet slides off the visible screen. The page shows between the input and the keyboard, and ✕ and send are cut off on the right. | C1 + C2 |
| ✅ | P0 | **Keypad mode: Save / Save + another are below the bottom edge and can't be reached.** The panel is `overflow: hidden` and the keypad area doesn't scroll. On an iPhone SE it will be worse. | [app.css:933](../static/css/app.css#L933), [app.css:1265](../static/css/app.css#L1265) |
| ✅ | P0 | **Keypad CSS doesn't match its HTML.** The CSS targets `.kp-amt`, `.kp-top`, `.kp-acct`, `.kp-cat`. The markup uses `.kp-display`, `.kp-val`, `.kp-dir`, `.kp-row`, `.kp-chips`, `.kp-actions`. As a result the amount "₹0" shows at body-text size, Spent/Received/Transfer doesn't fill the width, and the two Save buttons run together. | [app.css:1266-1272](../static/css/app.css#L1266-L1272) vs [chat.js:309-326](../static/js/chat.js#L309-L326) |
| 📱 | P1 | iOS zooms in when the text box is focused. `.chat-in:focus { font-size: 15px }` is more specific than the phone fix `.chat-in { font-size: 16px }`. | [app.css:928](../static/css/app.css#L928) vs [939](../static/css/app.css#L939) |
| ✅ | P1 | ✕ is about 24×22px. Swipe-down only works on the 4px pill and needs a 60px drag with no visual feedback. Phone Back leaves the app instead of closing the sheet. | C4 |
| ✅ | P1 | The page shows through the top 8px strip and through the translucent sheet: the header buttons behind, the tab bar behind the input bar. | C3, `height: calc(100dvh - 8px)` [app.css:936](../static/css/app.css#L936) |
| ✅ | P1 | The Type/Keypad toggle reads backwards. The selected tab is dark navy and the unselected one is light and bright, so the unselected one looks active. | `.chat-mode-seg` [app.css:1263-1264](../static/css/app.css#L1263-L1264) |
| ✅ | P2 | Keypad: 8 category chips and 7 account chips wrap onto about 6 rows above the number pad. They should each be a single row that scrolls sideways. | |
| ✅ | P2 | The placeholder after tapping SMS is cut off ("Long-press here and tap Paste to pa…"). | [chat.js:290](../static/js/chat.js#L290) |

### Add / Edit transaction form (Ledger → + Add a row, or tap a row)

| Status | Sev | Finding | Cause |
|---|---|---|---|
| ✅ | P0 | **The "To" field shows for Spent and Received.** `.tx-sheet label { display: grid }` beats the `hidden` attribute, and there's no global `[hidden] { display: none }` rule. | [app.css:1287](../static/css/app.css#L1287), [app.js:1953](../static/js/app.js#L1953) |
| ✅ | P1 | The sheet is see-through. Ledger text ("Transactions", "All accounts", "Bank closing ₹3,66,880") is readable between the fields. | C3 |
| ✅ | P1 | No title, no ✕, and the pill does nothing. The only way out is Cancel at the bottom, which goes under the keyboard while typing. | C4 |
| 📱 | P1 | It's a bottom sheet over a half-visible page. The demo banner and header still show above it. | C2 |

### App header and demo banner (all app screens)

| Status | Sev | Finding |
|---|---|---|
| ✅ | P1 | "Sign up free" and "Exit demo" each wrap onto two lines, so the header is crowded and lopsided. |
| ✅ | P1 | The demo banner takes about 30% of the first screen on *every* tab and can't be collapsed. |
| ✅ | P2 | The sticky glass header lets scrolled text show behind the logo (C3). |

### Bottom tab bar

| Status | Sev | Finding |
|---|---|---|
| ✅ | P1 | It's translucent, so content shows through it (C3). The floating Sky version (`left/right: 10px`) also leaves a strip of content visible underneath. |
| ✅ | P2 | Labels are 11px. |

### Home

| Status | Sev | Finding |
|---|---|---|
| ✅ | P0 | The page is 482px wide because of the "pin to Home" card heading (C1). This is the source of the sideways pan in every sheet opened from Home. |
| ✅ | P1 | Small tap targets: the KPI tile "hide" ✕ is 22×22, "Not now" ✕ is 22×40, the Bill card / ✓ Paid buttons are 26px tall, the Account picker is 23px tall. |
| ✅ | P2 | Month header: → can wrap onto its own line when the "1 of 3 cards billed" note is shown (seen on Ledger, C1). |

### Ledger

| Status | Sev | Finding |
|---|---|---|
| ✅ | P1 | The **Delete row ✕ is 24×37px, right next to the amount.** That's a destructive action that's easy to hit by mistake. Use swipe-to-delete or put Delete inside the edit form. |
| ✅ | P2 | The month → arrow wraps under the month name (C1). |

### Review

| Status | Sev | Finding |
|---|---|---|
| ✅ | P1 | Wide tables (Category trends, Biggest levers, Actual vs plan, Savings rate) are up to 807px wide in a 336px box. They scroll sideways but nothing shows that they do. The last column is cut mid-word ("Per mont", "₹34,00"). |
| ✅ | P1 | The page is about 17,000px tall on a phone: every card, all expanded. |
| ✅ | P2 | Chart axis labels are 11px. |

### Plan

| Status | Sev | Finding |
|---|---|---|
| ✅ | P1 | The Commitments and Regular income grids are desktop spreadsheets: column B cut off, A/B letters, formula bar, "Ready" bar, 16px filter buttons (C5). |
| ✅ | P1 | "Coming up (next 3 months)": each entry wraps differently. Amounts land on separate lines and labels run into the next date (C1). [app.js:2666](../static/js/app.js#L2666) |
| ✅ | P2 | Annual items: one dropdown makes the page 396px wide. Projection inputs are 28px tall. |

### Accounts

| Status | Sev | Finding |
|---|---|---|
| ✅ | P1 | Desktop grid: the Role column is cut off, plus 7 tiny filter buttons (C5). |
| ✅ | P2 | Footer links are 19px tall. |

### Settings

| Status | Sev | Finding |
|---|---|---|
| ✅ | P2 | The card-spending checkbox is 12×12. Dropdowns are 23px tall. "More styles" is a 20px-tall tap row. |

### Import

| Status | Sev | Finding |
|---|---|---|
| ✅ | P2 | "Load sample household .xlsx in 1 click" is a 20px-tall link. Otherwise fine. |

### Public pages (home, features, guides, calculators, login…)

| Status | Sev | Finding |
|---|---|---|
| ✅ | — | No overflow, the layout is clean, and the menu works. |
| ✅ | P2 | Calculator "Embed code" box is 12px, so iOS zooms in on focus. Calculator dropdowns are shorter than the inputs next to them. Hero mock-up labels are 11px. |

---

## 3. Recommended changes

### ✅ Phase 1: sheets and the keyboard (fixes everything in the user's screenshots)

1. 📱 **Shared sheet helper** (new `static/js/sheet.js`, `openSheet({ full, title, onClose })`), used by all 6 sheets:
   - Pins the sheet to `visualViewport` (top / left / width / height), so it always fills exactly the area above the keyboard.
   - Locks the page behind properly on iOS (`position: fixed; top: -scrollY` on body, restored on close).
   - Marks everything behind as `inert`, so the keyboard's ^ ∨ arrows, screen readers and focus can't reach it.
   - Swipe down from the header or pill: the sheet follows the finger, closes past about 120px or on a quick flick, and springs back otherwise.
   - Phone Back closes the sheet (`history.pushState` on open).
   - Esc closes it, and focus returns to where it was.
2. ✅ **Full screen on phones for Add (chat) and the Add/Edit form.**
   - Solid background with no glass or backdrop, filling the screen to the safe areas. Nothing from the page shows.
   - Header with a 44×44px ✕ on the left, the title, and the primary action (Save / Done) on the right, so it never goes under the keyboard.
   - Short menus (More, Shortcuts) stay as bottom sheets but use the same helper.
3. ✅ **Fix the Keypad.**
   - Rewrite the `.kp-*` CSS to match the markup, with the amount as the large figure at the top.
   - Make the area above the pad scroll. Pin Save to the bottom.
   - Category and account chips each on one sideways-scrolling row.
4. ✅ **Small fixes in the same area:**
   - Add a global `[hidden] { display: none !important }` (fixes "To").
   - Set `.chat-in:focus` to 16px on phones.
   - Fix the Type/Keypad selected state.
   - Shorten the placeholders.
   - Add `interactive-widget=resizes-content` to the viewport tag in [base.html:5](../templates/base.html#L5) for Android.

### ✅ Phase 2: whole-app issues

5. ✅ **Fix C1:** change `.row > *` to `flex: 0 1 auto; min-width: 0`. Then check the rows that relied on the old rule: the month header, pins-intro, upcoming, chips.
6. ✅ **Solid bars over content on phones** (C3): give the bottom nav, sticky header and sheets solid `var(--surface)` under 640px. Keep the glass on cards, where it's decorative.
7. ✅ **Phone header in demo:** a single short "Sign up" button plus an "Exit" text link. Collapse the demo banner into one line ("Demo · Reset · Sign up") after the first visit.
8. ✅ **44px minimum for every control on phones.**
   - Ledger: replace the inline ✕ with swipe-to-delete, or Delete inside the edit form.
   - Enlarge the tap area of the KPI ✕, Paid / Bill card buttons, the checkbox and the dropdowns.

### ✅ Phase 3: screens built for desktop

9. ✅ **Plan and Accounts:** a phone list view like Ledger's, where each row is a card and tapping it opens the shared full-screen form. Keep the grid behind a "⊞ Sheet" button for landscape or power use.
10. ✅ **Review:** on phones, show the top 3–4 cards and put the rest behind "Show more". Turn wide tables into stacked rows (name and amount on line 1, details on line 2), or at least add a fade at the right edge to show they scroll.
11. ✅ **Plan → Coming up:** a two-line grid per item (date and amount, then label and kind).

### Suggested order

Phase 1 → item 5 → item 6 → the rest. Phase 1 plus items 5 and 6 fix every P0 and most P1s. I'd re-run the same iPhone screenshot pass after each phase and check on a real iPhone for the keyboard.
