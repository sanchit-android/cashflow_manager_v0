// Starter workbooks. Each row is an array of cells: plain text/numbers, "=formula", or { v, s:1 (secret), b:1 (bold), f: "inr"|"pct"|"date"|"num" }.
const B = (v) => ({ v, b: 1 });
const S = (v) => ({ v, s: 1 });
const INR = (v) => ({ v: String(v), f: "inr" });
const SUMF = (range) => ({ v: `=SUM(${range})`, f: "inr", b: 1 });

export const TEMPLATES = [
  {
    key: "emergency", name: "Family emergency file", sub: "Accounts, policies, nominees", tint: "#F6D9C8",
    tabs: [{
      name: "Accounts", widths: { 1: 180, 2: 140, 3: 120, 4: 130, 5: 120, 6: 130, 7: 220 },
      rows: [
        [B("What"), B("Where"), B("Type"), B("Number"), B("Nominee"), B("Value / cover"), B("Notes")],
        ["Salary account", "Your bank", "Savings", S("XXXX 1234"), "", INR(0), "Net banking user id is in the password list"],
        ["Fixed deposit", "", "FD", S(""), "", INR(0), "Matures on…"],
        ["Mutual funds", "", "Mutual fund", S(""), "", INR(0), "Folio numbers"],
        ["PPF / EPF / NPS", "", "Retirement", S(""), "", INR(0), ""],
        ["Term insurance", "", "Insurance", S(""), "", INR(0), "Cover, not counted in total"],
        ["Health insurance", "", "Insurance", S(""), "", INR(0), "TPA helpline"],
        ["Gold / locker", "", "Gold", "", "", INR(0), "Where the key is"],
        ["Home loan", "", "Loan", S(""), "", INR(0), "Owed"],
        [],
        ["", "", "", "", B("Total assets"), { v: '=SUMIFS(F2:F9,C2:C9,"<>Insurance",C2:C9,"<>Loan")', f: "inr", b: 1 }, ""],
        [],
        [B("Who to call"), B("Name"), B("Phone"), "", "", "", ""],
        ["CA / tax", "", ""], ["Insurance agent", "", ""], ["Lawyer", "", ""],
        [],
        ["Where the will and property papers are kept:", "", ""],
      ],
    }],
  },
  {
    key: "passwords", name: "Passwords & IDs", sub: "Secret cells stay masked", tint: "#E3DBF0",
    tabs: [{
      name: "Vault", widths: { 1: 180, 2: 180, 3: 160, 4: 220 },
      rows: [
        [B("What"), B("User id / number"), B("Password / PIN"), B("Notes")],
        ["Wi-Fi", "Home", S("change-me"), "Router admin on the back of the box"],
        ["Society portal", "", S(""), ""],
        ["Locker", "Branch, locker no.", S(""), "Key in…"],
        ["PAN", S(""), "", ""],
        ["Aadhaar", S(""), "", ""],
        ["Passport", S(""), "", "Expires on…"],
        [],
        ["Double-click a •••••• cell to see it for 10 seconds. Select cells and press “Make secret” to hide more.", "", "", ""],
      ],
    }],
  },
  {
    key: "networth", name: "Net worth", sub: "FDs, funds, gold, property", tint: "#F5E6B8",
    tabs: [{
      name: "Net worth", widths: { 1: 200, 2: 140, 3: 140, 4: 120 },
      rows: [
        [B("Asset or loan"), B("Kind"), B("Value"), B("Share")],
        ["Savings accounts", "Asset", INR(150000), { v: "=C2/$C$12", f: "pct" }],
        ["Fixed deposits", "Asset", INR(500000), { v: "=C3/$C$12", f: "pct" }],
        ["Mutual funds", "Asset", INR(325000), { v: "=C4/$C$12", f: "pct" }],
        ["PPF / EPF", "Asset", INR(650000), { v: "=C5/$C$12", f: "pct" }],
        ["Gold", "Asset", INR(400000), { v: "=C6/$C$12", f: "pct" }],
        ["Home", "Asset", INR(6500000), { v: "=C7/$C$12", f: "pct" }],
        ["Home loan", "Loan", INR(1800000), ""],
        ["Car loan", "Loan", INR(0), ""],
        [],
        [],
        [B("Assets"), "", { v: '=SUMIF(B2:B9,"Asset",C2:C9)', f: "inr", b: 1 }, ""],
        [B("Loans"), "", { v: '=SUMIF(B2:B9,"Loan",C2:C9)', f: "inr", b: 1 }, ""],
        [B("Net worth"), "", { v: "=C12-C13", f: "inr", b: 1 }, ""],
      ],
    }],
  },
  {
    key: "rent", name: "Rent ledger", sub: "Tenant, deposit, receipts", tint: "#DCE5D0",
    tabs: [{
      name: "Rent", widths: { 1: 110, 2: 120, 3: 120, 4: 120, 5: 200 },
      rows: [
        [B("Tenant"), "Name", "", B("Deposit"), INR(100000)],
        [B("Monthly rent"), INR(25000), "", B("Escalation"), { v: "5%", f: "pct" }],
        [],
        [B("Month"), B("Due"), B("Received"), B("Balance"), B("Notes")],
        ["Jan", "=$B$2", INR(25000), { v: "=B5-C5", f: "inr" }, ""],
        ["Feb", "=$B$2", INR(25000), { v: "=B6-C6", f: "inr" }, ""],
        ["Mar", "=$B$2", INR(20000), { v: "=B7-C7", f: "inr" }, "₹5,000 next month"],
        ["Apr", "=$B$2", "", { v: "=B8-C8", f: "inr" }, ""],
        [],
        [B("Total"), SUMF("B5:B8"), SUMF("C5:C8"), SUMF("D5:D8"), ""],
      ],
    }],
  },
  {
    key: "trip", name: "Trip planner", sub: "Budget, bookings, packing", tint: "#D6E6EE",
    tabs: [{
      name: "Trip", widths: { 1: 180, 2: 120, 3: 120, 4: 110 },
      rows: [
        [B("Item"), B("Budget"), B("Spent"), B("Booked?")],
        ["Flights / train", INR(18000), INR(16400), "Yes"],
        ["Stay", INR(24000), INR(0), "No"],
        ["Food", INR(9000), INR(0), ""],
        ["Local travel", INR(5000), INR(0), ""],
        ["Activities", INR(6000), INR(0), ""],
        [],
        [B("Total"), SUMF("B2:B6"), SUMF("C2:C6"), { v: '=COUNTIF(D2:D6,"Yes")&" of "&COUNTA(A2:A6)&" booked"' }],
        [B("Left to spend"), { v: "=B8-C8", f: "inr", b: 1 }, "", ""],
      ],
    }],
  },
  { key: "blank", name: "Blank", sub: "An empty grid", tint: "#EDE3D6", tabs: [{ name: "Sheet1", rows: [] }] },
];
