"""Builds the downloadable household budget templates in static/templates/:
- indian-household-budget-template.xlsx: a working workbook (Start here, Transactions, Dashboard, Budget vs actual,
  Yearly bills, EMI tracker, Emergency fund). Everything is driven by the Transactions sheet with formulas, so it
  updates itself in Excel, Google Sheets and LibreOffice.
- monthly-budget-template.csv: the sample transactions, ready for Excel, Google Sheets or 1-click import into PlannedOut.

The Transactions sheet must keep "Date, Description, Category, Debit, Credit" headers in row 1: the in-app importer
(static/js/importer.js guessMapping) and the "Load sample" button read it.

Needs openpyxl (dev only, see requirements-dev.txt). Run: python scripts/make_templates.py
"""
import csv
import datetime as dt
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, PieChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "static" / "templates"
PAGE = "https://plannedout.in/indian-household-budget-template/?utm_source=xlsx&utm_medium=template"
APP = "https://plannedout.in/app?local=1&start=import&from=xlsx"

# ₹ with Indian digit grouping: 1,00,000 and 1,00,00,000.
INR = '[>=10000000]"₹"##\\,##\\,##\\,##0;[>=100000]"₹"##\\,##\\,##0;"₹"#,##0'
INR_NEG = '"₹"#,##0;-"₹"#,##0'  # for rows that can go negative (surplus, budget left)
DATE = "dd-mmm-yyyy"
MONTH = "mmm-yy"
PCT = "0%"
ROWS = 1000  # pre-formatted Transactions rows

# App categories (static/js/engine.js CATEGORIES) plus three the template uses for clarity; unknown ones import as "Other".
SPEND_CATS = ["Rent", "EMI", "Household", "Family", "Education", "Grocery", "Utilities", "Vehicle", "Transport", "Food",
              "Health", "Insurance", "Shopping", "Personal", "Entertainment", "Travel", "Holiday", "Gift", "Emergency", "Other"]
CATEGORIES = ["Salary"] + SPEND_CATS + ["Investment"]
BUCKETS = ["Regular income", "Other income", "Monthly fixed", "Day to day", "Yearly bill", "One-off", "Investment"]
MODES = ["UPI", "Credit card", "Debit card", "Cash", "Net banking", "Auto-debit"]

YEAR_START = dt.date(2026, 10, 1)

# (day, description, category, debit, credit, bucket, mode); repeated for each sample month with small changes.
MONTHLY = [
    (1, "Salary (in-hand)", "Salary", None, 100000, "Regular income", "Net banking"),
    (3, "Flat rent", "Rent", 24000, None, "Monthly fixed", "Net banking"),
    (5, "Society maintenance", "Household", 3000, None, "Monthly fixed", "UPI"),
    (5, "Cook & househelp salary", "Household", 5500, None, "Monthly fixed", "Cash"),
    (5, "Car loan EMI", "EMI", 9000, None, "Monthly fixed", "Auto-debit"),
    (7, "Parents' medicines & support", "Family", 6000, None, "Monthly fixed", "UPI"),
    (8, "School tuition & bus", "Education", 6500, None, "Monthly fixed", "Net banking"),
    (10, "Mutual fund SIP (Nifty 50 + flexi-cap)", "Investment", 15000, None, "Investment", "Auto-debit"),
    (10, "PPF / emergency fund transfer", "Investment", 5000, None, "Investment", "Net banking"),
    (11, "BigBasket monthly groceries", "Grocery", 6200, None, "Day to day", "UPI"),
    (12, "Electricity & cooking gas", "Utilities", 2800, None, "Day to day", "UPI"),
    (14, "Broadband & family mobile plans", "Utilities", 1700, None, "Monthly fixed", "Auto-debit"),
    (15, "Petrol", "Vehicle", 3500, None, "Day to day", "Credit card"),
    (17, "Vegetables, milk & fruit", "Grocery", 3800, None, "Day to day", "UPI"),
    (19, "Swiggy / family dinner out", "Food", 2400, None, "Day to day", "Credit card"),
    (21, "Pharmacy & doctor", "Health", 1500, None, "Day to day", "UPI"),
    (24, "Amazon household essentials", "Shopping", 2100, None, "Day to day", "Credit card"),
]
# Day-to-day spending moves a little each month; Diwali lands in November.
DAY_TO_DAY_FACTOR = [1.0, 1.12, 0.95]
EXTRA = {
    1: [(2, "Diwali bonus", "Salary", None, 20000, "Other income", "Net banking"),
        (6, "Diwali gifts, sweets & staff bonus", "Gift", 18000, None, "Yearly bill", "UPI"),
        (8, "New clothes for Diwali", "Shopping", 9500, None, "One-off", "Credit card")],
    2: [(20, "Car insurance renewal", "Insurance", 14000, None, "Yearly bill", "Credit card")],
}

BUDGETS = {"Rent": 24000, "EMI": 9000, "Household": 8500, "Family": 6000, "Education": 6500, "Grocery": 10000,
           "Utilities": 4500, "Vehicle": 4000, "Food": 3000, "Health": 2000, "Insurance": 0, "Shopping": 3000,
           "Gift": 2000, "Personal": 1500, "Entertainment": 1500}

YEARLY = [  # bill, next due, yearly amount, saved so far
    ("Family floater health insurance", dt.date(2027, 6, 15), 36000, 12000),
    ("Term life insurance premium", dt.date(2027, 8, 10), 18000, 6000),
    ("School re-admission, books & uniforms", dt.date(2027, 4, 1), 45000, 10000),
    ("Diwali gifts, staff bonus & festive shopping", dt.date(2027, 10, 25), 30000, 0),
    ("Family trip / native visit", dt.date(2027, 5, 1), 40000, 5000),
    ("Car insurance & servicing", dt.date(2027, 12, 15), 20000, 0),
    ("Property tax", dt.date(2027, 7, 31), 6000, 0),
]

LOANS = [  # name, lender, principal, rate %, tenure months, start
    ("Home loan", "Your bank", 3500000, 8.5, 240, dt.date(2024, 4, 5)),
    ("Car loan", "Your bank", 450000, 9.25, 60, dt.date(2025, 2, 5)),
    ("", "", None, None, None, None),
]


def sample_rows():
    rows = []
    for m in range(3):
        month = dt.date(YEAR_START.year + (YEAR_START.month - 1 + m) // 12, (YEAR_START.month - 1 + m) % 12 + 1, 1)
        for day, desc, cat, debit, credit, bucket, mode in MONTHLY + EXTRA.get(m, []):
            if debit and bucket == "Day to day":
                debit = int(round(debit * DAY_TO_DAY_FACTOR[m], -1))
            rows.append((month.replace(day=day), desc, cat, debit, credit, bucket, mode))
    return sorted(rows, key=lambda r: r[0])


# ---------- styling helpers ----------
INK = "3B2F2A"
HEAD_FILL = PatternFill("solid", fgColor="2F5D50")
SUB_FILL = PatternFill("solid", fgColor="E8F0EC")
INPUT_FILL = PatternFill("solid", fgColor="FFF6DA")
TOTAL_FILL = PatternFill("solid", fgColor="F2EEE8")
WHITE_BOLD = Font(bold=True, color="FFFFFF")
BOLD = Font(bold=True, color=INK)
TITLE = Font(bold=True, size=16, color="2F5D50")
MUTED = Font(italic=True, color="7A6E66")
LINK = Font(color="1A5FB4", underline="single")
THIN = Side(style="thin", color="D9D2C9")
BOX = Border(top=THIN, bottom=THIN, left=THIN, right=THIN)
GOOD_FILL = PatternFill("solid", fgColor="DDF1E3")
BAD_FILL = PatternFill("solid", fgColor="F8D7D3")


def header(ws, row, labels, col=1):
    for i, label in enumerate(labels):
        c = ws.cell(row=row, column=col + i, value=label)
        c.font, c.fill, c.border = WHITE_BOLD, HEAD_FILL, BOX
        c.alignment = Alignment(vertical="center", wrap_text=True)


def widths(ws, ws_widths):
    for col, w in ws_widths.items():
        ws.column_dimensions[col].width = w


def title(ws, text, note=None):
    ws["A1"] = text
    ws["A1"].font = TITLE
    if note:
        ws["A2"] = note
        ws["A2"].font = MUTED


def as_input(cell, fmt=None):
    cell.fill, cell.border = INPUT_FILL, BOX
    if fmt:
        cell.number_format = fmt


def dropdown(ws, rng, source):
    dv = DataValidation(type="list", formula1=source, allow_blank=True, showErrorMessage=False)
    ws.add_data_validation(dv)
    dv.add(rng)


# ---------- sheets ----------
def build_lists(wb):
    ws = wb.create_sheet("Lists")
    for col, (head, values) in enumerate([("Category", CATEGORIES), ("Bucket", BUCKETS), ("Payment mode", MODES),
                                          ("Months of cover", [3, 6, 9, 12])], 1):
        ws.cell(row=1, column=col, value=head).font = BOLD
        for r, v in enumerate(values, 2):
            ws.cell(row=r, column=col, value=v)
    ws.sheet_state = "hidden"
    return {"cat": f"=Lists!$A$2:$A${len(CATEGORIES) + 1}", "bucket": f"=Lists!$B$2:$B${len(BUCKETS) + 1}",
            "mode": f"=Lists!$C$2:$C${len(MODES) + 1}", "cover": "=Lists!$D$2:$D$5"}


def build_start(wb):
    ws = wb.active
    ws.title = "Start here"
    title(ws, "Indian Household Budget Template (₹)", "Free from PlannedOut. Yellow cells are yours to change; everything else updates itself.")
    ws["A4"], ws["A5"], ws["A6"], ws["A7"] = "Household name", "Year starts on", "Monthly take-home pay", "Currency"
    for r in range(4, 8):
        ws[f"A{r}"].font = BOLD
    ws["C4"] = "Our family"
    ws["C5"] = YEAR_START
    ws["C6"] = 100000
    ws["C7"] = "₹ Indian rupee"
    as_input(ws["C4"]); as_input(ws["C5"], DATE); as_input(ws["C6"], INR)
    ws["D5"] = "Pick the first day of any month, e.g. 01-Jan-2027, or 01-Apr for the financial year."
    ws["D6"] = "Used by the EMI tracker to work out your EMI-to-salary share."
    for r in (5, 6):
        ws[f"D{r}"].font = MUTED

    ws["A9"] = "How to use it"
    ws["A9"].font = BOLD
    steps = [
        "1. Transactions: add one row per entry. Use the dropdowns for Category, Bucket and Payment mode. Delete the sample rows when you're ready.",
        "2. Bucket decides where an entry counts: Monthly fixed (rent, EMIs, help, fees), Day to day, Yearly bill (insurance, Diwali), One-off, Investment (SIPs, PPF).",
        "3. Dashboard: 12 months side by side, your savings rate and charts, all worked out from Transactions.",
        "4. Budget vs actual: pick a month and set a budget per category; anything over budget turns red.",
        "5. Yearly bills: list insurance, school fees and festivals with their due dates to see how much to set aside each month.",
        "6. EMI tracker and Emergency fund: fill the yellow cells to see your EMI burden and how big your safety net should be.",
    ]
    for i, s in enumerate(steps, 10):
        ws.cell(row=i, column=1, value=s).alignment = Alignment(wrap_text=False)

    ws["A17"] = "Want the charts without maintaining formulas?"
    ws["A17"].font = BOLD
    ws["A18"] = "Import this file into PlannedOut (free, encrypted in your browser, no sign-up needed to try)"
    ws["A18"].hyperlink, ws["A18"].font = APP, LINK
    ws["A19"] = "Get the latest version of this template"
    ws["A19"].hyperlink, ws["A19"].font = PAGE, LINK
    ws["A21"] = "Works in Microsoft Excel, Google Sheets (File → Import) and LibreOffice. Formulas used: SUMIFS, EDATE, PMT, PV, IF."
    ws["A21"].font = MUTED
    widths(ws, {"A": 26, "B": 2, "C": 22, "D": 70})
    return ws


def build_transactions(wb, lists):
    ws = wb.create_sheet("Transactions")
    # Row 1 must stay the header row (the PlannedOut importer reads it).
    header(ws, 1, ["Date", "Description", "Category", "Debit", "Credit", "Bucket", "Payment mode", "Month", "Notes"])
    for r, (d, desc, cat, debit, credit, bucket, mode) in enumerate(sample_rows(), 2):
        ws.cell(row=r, column=1, value=d)
        ws.cell(row=r, column=2, value=desc)
        ws.cell(row=r, column=3, value=cat)
        ws.cell(row=r, column=4, value=debit)
        ws.cell(row=r, column=5, value=credit)
        ws.cell(row=r, column=6, value=bucket)
        ws.cell(row=r, column=7, value=mode)
    for r in range(2, ROWS + 2):
        ws.cell(row=r, column=1).number_format = DATE
        ws.cell(row=r, column=4).number_format = INR
        ws.cell(row=r, column=5).number_format = INR
        c = ws.cell(row=r, column=8, value=f'=IF(A{r}="","",TEXT(A{r},"mmm-yy"))')
        c.font = MUTED
    dropdown(ws, f"C2:C{ROWS + 1}", lists["cat"])
    dropdown(ws, f"F2:F{ROWS + 1}", lists["bucket"])
    dropdown(ws, f"G2:G{ROWS + 1}", lists["mode"])
    ws.freeze_panes = "B2"
    ws.auto_filter.ref = f"A1:I{ROWS + 1}"
    widths(ws, {"A": 14, "B": 40, "C": 14, "D": 13, "E": 13, "F": 16, "G": 14, "H": 10, "I": 30})
    return ws


T = "Transactions!"
DATES, DEBIT, CREDIT, CAT, BUCKET = f"{T}$A$2:$A${ROWS + 1}", f"{T}$D$2:$D${ROWS + 1}", f"{T}$E$2:$E${ROWS + 1}", \
    f"{T}$C$2:$C${ROWS + 1}", f"{T}$F$2:$F${ROWS + 1}"


def in_month(col):
    """SUMIFS date conditions for the month whose first day is in row 4 of this column."""
    return f'{DATES},">="&{col}$4,{DATES},"<"&EDATE({col}$4,1)'


def build_dashboard(wb):
    ws = wb.create_sheet("Dashboard")
    title(ws, "Household dashboard", "Worked out from the Transactions sheet. Change the start month on 'Start here'.")
    cols = [chr(ord("B") + i) for i in range(12)]  # B..M
    ws["A4"] = "Month"
    ws["A4"].font, ws["A4"].fill = WHITE_BOLD, HEAD_FILL
    for i, col in enumerate(cols):
        c = ws[f"{col}4"]
        c.value = f"=EDATE('Start here'!$C$5,{i})"
        c.number_format, c.font, c.fill = MONTH, WHITE_BOLD, HEAD_FILL
        c.alignment = Alignment(horizontal="center")
    ws["N4"] = "Year total"
    ws["N4"].font, ws["N4"].fill = WHITE_BOLD, HEAD_FILL

    lines = [  # row, label, formula builder (col -> formula) or None for a section label, style
        (5, "Money in", None, "sub"),
        (6, "Regular income", lambda c: f'=SUMIFS({CREDIT},{BUCKET},"Regular income",{in_month(c)})', ""),
        (7, "Other income", lambda c: f'=SUMIFS({CREDIT},{BUCKET},"Other income",{in_month(c)})', ""),
        (8, "Total income", lambda c: f"={c}6+{c}7", "total"),
        (9, "Money out", None, "sub"),
        (10, "Monthly fixed (rent, EMIs, help, fees)", lambda c: f'=SUMIFS({DEBIT},{BUCKET},"Monthly fixed",{in_month(c)})', ""),
        (11, "Day to day", lambda c: f'=SUMIFS({DEBIT},{BUCKET},"Day to day",{in_month(c)})', ""),
        (12, "Yearly bills paid", lambda c: f'=SUMIFS({DEBIT},{BUCKET},"Yearly bill",{in_month(c)})', ""),
        (13, "One-off", lambda c: f'=SUMIFS({DEBIT},{BUCKET},"One-off",{in_month(c)})', ""),
        (14, "Total spending", lambda c: f"=SUM({c}10:{c}13)", "total"),
        (15, "Investments (SIPs, PPF, RD)", lambda c: f'=SUMIFS({DEBIT},{BUCKET},"Investment",{in_month(c)})', ""),
        (16, "Left in the bank (surplus)", lambda c: f"={c}8-{c}14-{c}15", "total"),
        (17, "Savings rate (invested + surplus)", lambda c: f'=IF({c}8=0,"",({c}15+{c}16)/{c}8)', "pct"),
        (18, "Essentials (fixed + day to day)", lambda c: f"={c}10+{c}11", ""),
    ]
    for row, label, f, style in lines:
        a = ws.cell(row=row, column=1, value=label)
        if f is None:
            a.font, a.fill = BOLD, SUB_FILL
            for col in cols + ["N"]:
                ws[f"{col}{row}"].fill = SUB_FILL
            continue
        for col in cols:
            c = ws[f"{col}{row}"]
            c.value = f(col)
            c.number_format = PCT if style == "pct" else (INR_NEG if row == 16 else INR)
        n = ws[f"N{row}"]
        n.value = f'=IF(N8=0,"",(N15+N16)/N8)' if style == "pct" else f"=SUM(B{row}:M{row})"
        n.number_format = PCT if style == "pct" else (INR_NEG if row == 16 else INR)
        n.font = BOLD
        if style == "total":
            a.font = BOLD
            for col in cols + ["N"]:
                ws[f"{col}{row}"].font, ws[f"{col}{row}"].fill = BOLD, TOTAL_FILL
            a.fill = TOTAL_FILL
    ws.conditional_formatting.add("B16:N16", CellIsRule(operator="lessThan", formula=["0"], fill=BAD_FILL))
    ws.conditional_formatting.add("B16:N16", CellIsRule(operator="greaterThan", formula=["0"], fill=GOOD_FILL))

    # Spending by category for the whole year (feeds the pie chart).
    ws["A21"] = "Spending by category (this year)"
    ws["A21"].font = BOLD
    header(ws, 22, ["Category", "Spent"])
    start, end = "'Start here'!$C$5", "EDATE('Start here'!$C$5,12)"
    for i, cat in enumerate(SPEND_CATS, 23):
        ws.cell(row=i, column=1, value=cat)
        c = ws.cell(row=i, column=2, value=f'=SUMIFS({DEBIT},{CAT},A{i},{DATES},">="&{start},{DATES},"<"&{end})')
        c.number_format = INR
    last = 22 + len(SPEND_CATS)

    bar = BarChart()
    bar.type, bar.style, bar.title = "col", 10, "Income, spending and investments by month"
    bar.y_axis.title, bar.y_axis.numFmt = "₹", "#,##0"
    for row in (8, 14, 15):
        bar.add_data(Reference(ws, min_col=1, max_col=13, min_row=row), titles_from_data=True, from_rows=True)
    bar.set_categories(Reference(ws, min_col=2, max_col=13, min_row=4))
    bar.height, bar.width = 8, 22
    ws.add_chart(bar, "D21")

    pie = PieChart()
    pie.title = "Where the money went"
    pie.add_data(Reference(ws, min_col=2, min_row=22, max_row=last), titles_from_data=True)
    pie.set_categories(Reference(ws, min_col=1, min_row=23, max_row=last))
    pie.dataLabels = DataLabelList()
    pie.dataLabels.showPercent = True
    pie.height, pie.width = 9, 12
    ws.add_chart(pie, "D38")

    ws.freeze_panes = "B5"
    widths(ws, {"A": 36, **{c: 12 for c in cols}, "N": 14})
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    return ws


def build_budget(wb):
    ws = wb.create_sheet("Budget vs actual")
    title(ws, "Budget vs actual", "Pick a month (first day of the month) and set your budgets. Over-budget rows turn red.")
    ws["A4"] = "Month"
    ws["A4"].font = BOLD
    ws["B4"] = "=Dashboard!C4"  # the second sample month, which has Diwali in it
    as_input(ws["B4"], MONTH)
    header(ws, 6, ["Category", "Monthly budget", "Actual", "Left (budget − actual)", "Used"])
    cats = [c for c in SPEND_CATS if c in BUDGETS] + [c for c in SPEND_CATS if c not in BUDGETS]
    for i, cat in enumerate(cats, 7):
        ws.cell(row=i, column=1, value=cat)
        b = ws.cell(row=i, column=2, value=BUDGETS.get(cat, 0))
        as_input(b, INR)
        a = ws.cell(row=i, column=3, value=f'=SUMIFS({DEBIT},{CAT},A{i},{DATES},">="&$B$4,{DATES},"<"&EDATE($B$4,1))')
        a.number_format = INR
        ws.cell(row=i, column=4, value=f"=B{i}-C{i}").number_format = INR_NEG
        ws.cell(row=i, column=5, value=f'=IF(B{i}=0,"",C{i}/B{i})').number_format = PCT
    last = 6 + len(cats)
    t = last + 1
    ws.cell(row=t, column=1, value="Total").font = BOLD
    for col in "BCD":
        c = ws[f"{col}{t}"]
        c.value = f"=SUM({col}7:{col}{last})"
        c.number_format, c.font, c.fill = (INR_NEG if col == "D" else INR), BOLD, TOTAL_FILL
    ws[f"E{t}"] = f'=IF(B{t}=0,"",C{t}/B{t})'
    ws[f"E{t}"].number_format = PCT
    ws[f"A{t}"].fill = TOTAL_FILL
    ws.conditional_formatting.add(f"A7:E{last}", FormulaRule(formula=["$C7>$B7"], fill=BAD_FILL))
    ws.conditional_formatting.add(f"A7:E{last}", FormulaRule(formula=["AND($B7>0,$C7<=$B7)"], fill=GOOD_FILL))
    ws.freeze_panes = "A7"
    widths(ws, {"A": 18, "B": 16, "C": 14, "D": 22, "E": 10})
    return ws


def build_yearly(wb):
    ws = wb.create_sheet("Yearly bills")
    title(ws, "Yearly bills (sinking funds)", "Set aside a little every month so insurance, school fees and Diwali don't wreck one month.")
    header(ws, 4, ["Bill", "Next due on", "Amount", "Saved so far", "Months left", "Set aside each month", "Steady ÷ 12"])
    rows = YEARLY + [("", None, None, None)] * 5
    for i, (bill, due, amt, saved) in enumerate(rows, 5):
        ws.cell(row=i, column=1, value=bill or None)
        as_input(ws.cell(row=i, column=1))
        as_input(ws.cell(row=i, column=2, value=due), DATE)
        as_input(ws.cell(row=i, column=3, value=amt), INR)
        as_input(ws.cell(row=i, column=4, value=saved), INR)
        ws.cell(row=i, column=5, value=f'=IF(B{i}="","",MAX(1,(YEAR(B{i})-YEAR(TODAY()))*12+MONTH(B{i})-MONTH(TODAY())))')
        ws.cell(row=i, column=6, value=f'=IF(B{i}="","",MAX(0,C{i}-D{i})/E{i})').number_format = INR
        ws.cell(row=i, column=7, value=f'=IF(C{i}="","",C{i}/12)').number_format = INR
    last = 4 + len(rows)
    t = last + 1
    ws.cell(row=t, column=1, value="Total").font = BOLD
    for col in "CDFG":
        c = ws[f"{col}{t}"]
        c.value = f"=SUM({col}5:{col}{last})"
        c.number_format, c.font, c.fill = INR, BOLD, TOTAL_FILL
    ws[f"A{t + 2}"] = "Set aside each month = (amount − saved so far) ÷ months left. Keep it in a separate savings account, sweep-in FD or liquid fund."
    ws[f"A{t + 2}"].font = MUTED
    widths(ws, {"A": 42, "B": 14, "C": 13, "D": 14, "E": 12, "F": 20, "G": 13})
    ws.freeze_panes = "A5"
    return ws


def build_emi(wb):
    ws = wb.create_sheet("EMI tracker")
    title(ws, "EMI tracker", "EMI is worked out from amount, rate and tenure. Keep all EMIs under 30–35% of take-home pay.")
    header(ws, 4, ["Loan", "Lender", "Loan amount", "Interest % a year", "Tenure (months)", "Started on",
                   "EMI", "EMIs paid", "Still owed (approx.)", "Ends on"])
    for i, (name, lender, principal, rate, months, start) in enumerate(LOANS, 5):
        for col, v, fmt in ((1, name or None, None), (2, lender or None, None), (3, principal, INR), (4, rate, "0.00"),
                            (5, months, "0"), (6, start, DATE)):
            as_input(ws.cell(row=i, column=col, value=v), fmt)
        ws.cell(row=i, column=7, value=f'=IF(OR(C{i}="",D{i}="",E{i}=""),"",PMT(D{i}/1200,E{i},-C{i}))').number_format = INR
        ws.cell(row=i, column=8, value=f'=IF(F{i}="","",MIN(E{i},MAX(0,(YEAR(TODAY())-YEAR(F{i}))*12+MONTH(TODAY())-MONTH(F{i}))))')
        ws.cell(row=i, column=9, value=f'=IF(G{i}="","",IF(H{i}>=E{i},0,PV(D{i}/1200,E{i}-H{i},-G{i})))').number_format = INR
        ws.cell(row=i, column=10, value=f'=IF(F{i}="","",EDATE(F{i},E{i}))').number_format = DATE
    last = 4 + len(LOANS)
    s = last + 2
    ws[f"A{s}"], ws[f"A{s + 1}"], ws[f"A{s + 2}"], ws[f"A{s + 3}"] = \
        "Monthly take-home pay", "Total EMIs", "EMIs as a share of take-home", "Verdict"
    for r in range(s, s + 4):
        ws[f"A{r}"].font = BOLD
    ws[f"C{s}"] = "='Start here'!C6"
    ws[f"C{s}"].number_format = INR
    ws[f"C{s + 1}"] = f"=SUM(G5:G{last})"
    ws[f"C{s + 1}"].number_format = INR
    ws[f"C{s + 2}"] = f'=IF(C{s}=0,"",C{s + 1}/C{s})'
    ws[f"C{s + 2}"].number_format = PCT
    ws[f"C{s + 3}"] = f'=IF(C{s + 2}="","Add take-home pay on Start here",IF(C{s + 2}<=0.3,"Healthy: under 30%",IF(C{s + 2}<=0.4,"Stretched: 30–40%","Too high: over 40%")))'
    ws[f"C{s + 3}"].font = BOLD
    ws.conditional_formatting.add(f"C{s + 2}", CellIsRule(operator="greaterThan", formula=["0.4"], fill=BAD_FILL))
    ws.conditional_formatting.add(f"C{s + 2}", CellIsRule(operator="lessThanOrEqual", formula=["0.3"], fill=GOOD_FILL))
    widths(ws, {"A": 30, "B": 14, "C": 16, "D": 16, "E": 15, "F": 14, "G": 13, "H": 11, "I": 18, "J": 14})
    return ws


def build_emergency(wb, lists):
    ws = wb.create_sheet("Emergency fund")
    title(ws, "Emergency fund", "3 months with two steady incomes, 6 if one salary pays the bills, 9–12 if you're freelance.")
    rows = [
        ("Essential spending a month", "=IFERROR(AVERAGEIF(Dashboard!B18:M18,\">0\"),0)", INR, False,
         "Average of Monthly fixed + Day to day from the Dashboard (months with entries). Type over it if you prefer."),
        ("Months of cover", 6, "0", True, "Pick 3, 6, 9 or 12."),
        ("Target", "=C4*C5", INR, False, ""),
        ("Already set aside", 150000, INR, True, "Savings account, sweep-in FD or liquid fund you can reach in a day or two."),
        ("Still to save", "=MAX(0,C6-C7)", INR, False, ""),
        ("You can add each month", 15000, INR, True, ""),
        ("Months to get there", '=IF(C8=0,"Done",IF(C9>0,ROUNDUP(C8/C9,0),"Add a monthly amount"))', "0", False, ""),
    ]
    for i, (label, value, fmt, is_input, note) in enumerate(rows, 4):
        ws.cell(row=i, column=1, value=label).font = BOLD
        c = ws.cell(row=i, column=3, value=value)
        c.number_format = fmt
        if is_input:
            as_input(c)
        if note:
            ws.cell(row=i, column=4, value=note).font = MUTED
    dropdown(ws, "C5", lists["cover"])
    ws["C6"].font = BOLD
    widths(ws, {"A": 30, "B": 2, "C": 18, "D": 70})
    return ws


def build_xlsx(path: Path):
    wb = Workbook()
    start = build_start(wb)
    lists = build_lists(wb)
    build_transactions(wb, lists)
    build_dashboard(wb)
    build_budget(wb)
    build_yearly(wb)
    build_emi(wb)
    build_emergency(wb, lists)
    wb.move_sheet("Lists", offset=len(wb.sheetnames))  # keep the hidden list sheet last
    wb.active = wb.sheetnames.index(start.title)
    wb.calculation.fullCalcOnLoad = True  # openpyxl stores no results; ask the app to calculate on open
    wb.properties.title = "Indian Household Budget Template"
    wb.properties.creator = "PlannedOut"
    wb.save(path)


def build_csv(path: Path):
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["Date", "Description", "Category", "Debit", "Credit"])
        for d, desc, cat, debit, credit, _bucket, _mode in sample_rows():
            w.writerow([d.isoformat(), desc, cat, debit or "", credit or ""])


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    xlsx_path = OUT_DIR / "indian-household-budget-template.xlsx"
    csv_path = OUT_DIR / "monthly-budget-template.csv"
    build_xlsx(xlsx_path)
    build_csv(csv_path)
    print(f"Wrote {xlsx_path} ({xlsx_path.stat().st_size} bytes)")
    print(f"Wrote {csv_path} ({csv_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
