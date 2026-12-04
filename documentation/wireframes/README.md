# PlannedOut v2 wireframes ("calm money")

The live, editable canvas: https://claude.ai/artifact/RkGhQ3UEV5wFkGwtBLAzX9

These are the source files of that canvas, kept here as the target for the v2 UI. The `/appv2` build does not match them yet (see `../DEV-STATUS.md`).

| File | Screen |
|---|---|
| Main.dc.html | Phone 1: "What would make money feel calmer?" (first-run feeling step) |
| Home.dc.html | Phone 2: Home |
| ShareCard.dc.html | Phone 3: shareable year card |
| DeskHome.dc.html | Desktop D1: Home |
| DeskLedger.dc.html | Desktop D2: Notebook (ledger) |
| DeskReview.dc.html | Desktop D3: Review |
| DeskSheetsFiles.dc.html | Desktop D4: Sheets workbook home (free user) |
| DeskSheetsEditor.dc.html | Desktop D5: Sheets editor with the "Need another tab?" paywall |
| canvas.json | Board positions on the canvas |

The `.dc.html` files need the canvas runtime (`support.js`), so they don't open standalone. View them on the canvas link above; read the markup here for exact colours, sizes and copy.

## Design tokens used
- Background #F6F0E7 · card #FFFBF5 · lines #E6DACB / #EFE5D8 · text #4A3B32 · muted #75645A · primary #6B4F3F (white text)
- Pastels: peach #F6D9C8 · sage #DCE5D0 · butter #F5E6B8 · lavender #E3DBF0 · sky #D6E6EE
- Good #4F6B3F · progress #9DB08C · in-bars #E7C97A · out-bars #C9A78F
- Fonts: Nunito (UI and numbers, tabular figures), Caveat (handwritten notes only)
- Radii: cards 20–24px, pills 999px, sticky notes 6px rotated 2–4°; light theme only
