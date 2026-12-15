"""Builds the Client Tracker workbook (backup and check sheet).

  py scripts/make_client_tracker.py                      -> app/templates/client-tracker.xlsx (blank template the
                                                            Practice Hub fills in: Command centre > Export to Excel)
  py scripts/make_client_tracker.py OUT.xlsx --manual    -> 500 ready rows and one made-up example row, to fill by hand

The Hub export (app/js/tracker-export.js) copies row 2 of each sheet for every data row, so keep row 2 as the
formula pattern and keep the column order in step with COLS in that file. No client data belongs in this script.
"""
import sys
import datetime as dt
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import FormulaRule, CellIsRule
from openpyxl.comments import Comment
from openpyxl.utils import get_column_letter as L

import os
MANUAL = "--manual" in sys.argv
args = [a for a in sys.argv[1:] if not a.startswith("--")]
OUT = args[0] if args else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "templates", "client-tracker.xlsx")
LAST = 5001                       # formulas, drop-downs and colours reach this row (5,000 rows per sheet)
PHYS = 501 if MANUAL else 2       # rows written with formulas; the Hub export copies row 2 for each record
EXAMPLE = MANUAL

NAVY = "1F3A5F"
F = "Arial"
hdr_font = Font(name=F, bold=True, color="FFFFFF", size=10)
hdr_fill = PatternFill("solid", fgColor=NAVY)
calc_fill = PatternFill("solid", fgColor="EEF1F5")
ex_font = Font(name=F, italic=True, color="7A7A7A", size=10)
base = Font(name=F, size=10)
thin = Side(style="thin", color="D0D5DD")
box = Border(bottom=thin)
DATE = "yyyy-mm-dd"
MONEY = '$#,##0.00;($#,##0.00);"-"'
PCT = "0%"

wb = Workbook()
wb.remove(wb.active)

# ---------------------------------------------------------------- Lists
lists = {
    "Stage": ["Lead / consult", "Agreement sent", "Agreement signed", "Collecting documents",
              "Preparing application", "Client review", "Submitted", "AOR received",
              "Biometrics / medical", "Additional docs requested (ADR)", "Waiting for decision", "Decision received",
              "Closed", "On hold"],
    "Program": ["Study permit", "Study permit extension", "Work permit (LMIA)", "PGWP",
                "Open work permit (spouse)", "Visitor visa (TRV)", "Visitor record",
                "Super visa", "Express Entry", "PNP", "Spousal sponsorship",
                "Parent / grandparent sponsorship", "Refugee / H&C", "Citizenship",
                "PR card / PRTD", "Restoration", "Consultation only", "Other"],
    "Client status": ["Active", "Lead", "On hold", "Closed"],
    "Staff": ["Owner (RCIC)", "Case manager", "Assistant", "Marketing"],
    "Payment method": ["Trust", "e-Transfer", "Card", "Cash", "Cheque", "Wire"],
    "Yes/No": ["Yes", "No"],
    "Decision": ["Pending", "Approved", "Refused", "Withdrawn", "Returned"],
    "Trust type": ["Deposit", "Paid to invoice", "Refund to client"],
    "Date type": ["Status / permit expiry", "Passport expiry", "PPR / passport request",
                  "ADR / document request", "Biometrics deadline", "Medical deadline",
                  "Procedural fairness reply", "Agreement milestone due", "Follow up", "Other"],
    "Doc status": ["Requested", "Received", "Checked OK", "Needs redo", "Not needed"],
}
tax = [("AB", "Alberta", 0.05, "GST"), ("BC", "British Columbia", 0.05, "GST"),
       ("MB", "Manitoba", 0.05, "GST"), ("NB", "New Brunswick", 0.15, "HST"),
       ("NL", "Newfoundland and Labrador", 0.15, "HST"), ("NS", "Nova Scotia", 0.14, "HST"),
       ("NT", "Northwest Territories", 0.05, "GST"), ("NU", "Nunavut", 0.05, "GST"),
       ("ON", "Ontario", 0.13, "HST"), ("PE", "Prince Edward Island", 0.15, "HST"),
       ("QC", "Quebec", 0.05, "GST"), ("SK", "Saskatchewan", 0.05, "GST"),
       ("YT", "Yukon", 0.05, "GST"), ("OUT", "Outside Canada (zero-rated)", 0.0, "None")]

ws_l = wb.create_sheet("Lists")
ref = {}
col = 1
for name, vals in lists.items():
    c = ws_l.cell(1, col, name); c.font = hdr_font; c.fill = hdr_fill
    for i, v in enumerate(vals, start=2):
        ws_l.cell(i, col, v).font = base
    size = 30 if name == "Staff" else len(vals)   # room for staff names (the Hub export writes your team here)
    ref[name] = f"Lists!${L(col)}$2:${L(col)}${size+1}"
    ws_l.column_dimensions[L(col)].width = 30
    col += 1
col += 1
tcol = col
for j, h in enumerate(["Tax place", "Name", "Rate", "Tax"]):
    c = ws_l.cell(1, tcol + j, h); c.font = hdr_font; c.fill = hdr_fill
for i, (code, nm, rate, lbl) in enumerate(tax, start=2):
    ws_l.cell(i, tcol, code).font = base
    ws_l.cell(i, tcol + 1, nm).font = base
    r = ws_l.cell(i, tcol + 2, rate); r.number_format = PCT; r.font = Font(name=F, size=10, color="0000FF")
    ws_l.cell(i, tcol + 3, lbl).font = base
for j, w in enumerate([10, 30, 8, 8]):
    ws_l.column_dimensions[L(tcol + j)].width = w
TEND = len(tax) + 1
TAXCODE = f"Lists!${L(tcol)}$2:${L(tcol)}${TEND}"
TAXRATE = f"Lists!${L(tcol+2)}$2:${L(tcol+2)}${TEND}"
TAXLBL = f"Lists!${L(tcol+3)}$2:${L(tcol+3)}${TEND}"
ref["Tax place"] = TAXCODE
note = ws_l.cell(TEND + 2, tcol, "Rates as of Dec 2026 (same as the Practice Hub tax table). "
                 "Change a rate here if the government changes it. You can add names to any list.")
note.font = Font(name=F, italic=True, size=9, color="555555")
ws_l.freeze_panes = "A2"


# ---------------------------------------------------------------- helpers
def sheet(title, cols, example, widths=None, tab=None):
    """cols: list of (header, kind, extra). kind: 'in' | 'calc' (extra=formula template with {r}) ;
    extra for 'in' may be a dict(list=..., fmt=..., note=...)"""
    ws = wb.create_sheet(title)
    if tab:
        ws.sheet_properties.tabColor = tab
    for j, (h, kind, ex) in enumerate(cols, start=1):
        c = ws.cell(1, j, h)
        c.font = hdr_font; c.fill = hdr_fill if kind == "in" else PatternFill("solid", fgColor="4A6380")
        c.alignment = Alignment(wrap_text=True, vertical="center")
        ex = ex or {}
        if kind == "calc":
            c.comment = Comment("Automatic - do not type here.", "Tracker")
        elif ex.get("note"):
            c.comment = Comment(ex["note"], "Tracker")
        letter = L(j)
        if kind == "in" and ex.get("list"):
            dv = DataValidation(type="list", formula1="=" + ref[ex["list"]], allow_blank=True)
            dv.error = "Pick from the list (add new choices on the Lists sheet)."
            dv.errorStyle = "warning"
            ws.add_data_validation(dv)
            dv.add(f"{letter}2:{letter}{LAST}")
        if kind == "in" and ex.get("date"):
            dv = DataValidation(type="date", operator="greaterThan", formula1="DATE(2000,1,1)", allow_blank=True)
            dv.error = "Type a date like 2026-12-14."; dv.errorStyle = "warning"
            ws.add_data_validation(dv); dv.add(f"{letter}2:{letter}{LAST}")
        for r in range(2, PHYS + 1):
            cell = ws.cell(r, j)
            cell.font = base
            if kind == "calc":
                cell.value = ex["f"].format(r=r)
                cell.fill = calc_fill
            fmt = ex.get("fmt") or ("yyyy-mm-dd" if ex.get("date") else None)
            if fmt:
                cell.number_format = fmt
    # example row (row 2) values for input columns
    for j, (h, kind, ex) in enumerate(cols, start=1):
        if EXAMPLE and kind == "in" and h in example:
            ws.cell(2, j, example[h])
        if EXAMPLE:
            ws.cell(2, j).font = ex_font
    ws.row_dimensions[1].height = 32
    ws.freeze_panes = "C2" if len(cols) > 6 else "A2"
    ws.auto_filter.ref = f"A1:{L(len(cols))}{LAST}"
    for j, (h, kind, ex) in enumerate(cols, start=1):
        w = (widths or {}).get(h) or max(11, min(28, len(h) + 3))
        ws.column_dimensions[L(j)].width = w
    return ws


def colof(cols, header):
    for j, (h, _, _) in enumerate(cols, start=1):
        if h == header:
            return L(j)
    raise KeyError(header)


def flag_colors(ws, rng, red, amber, green):
    first = rng.split(":")[0]
    for words, colr in ((red, "F8D7DA"), (amber, "FFF3CD"), (green, "D4EDDA")):
        for w in words:
            ws.conditional_formatting.add(rng, FormulaRule(
                formula=[f'{first}="{w}"'], fill=PatternFill("solid", fgColor=colr)))


TODAY = dt.date(2026, 12, 14)
d = lambda days: TODAY + dt.timedelta(days=days)
NAME = "=IF($B{r}=\"\",\"\",IFERROR(INDEX(Clients!$B$2:$B$%d,MATCH($B{r},Clients!$A$2:$A$%d,0)),\"Unknown ID\"))" % (LAST, LAST)

# ---------------------------------------------------------------- Clients
cl_cols = [
    ("Client ID", "in", {"note": "Your own short ID, e.g. C-0001. Use the same ID on every sheet."}),
    ("Full name", "in", {}),
    ("Email", "in", {}),
    ("Phone", "in", {}),
    ("Address", "in", {}),
    ("Client place", "in", {"list": "Tax place", "note": "Province code of the client's address, or OUT if outside Canada."}),
    ("Payer (if not client)", "in", {"note": "Who pays the fees, if someone else pays."}),
    ("Payer place", "in", {"list": "Tax place", "note": "Province of the payer. Leave blank if the client pays."}),
    ("Tax place used", "calc", {"f": '=IF($A{r}="","",IF($H{r}<>"",$H{r},$F{r}))'}),
    ("Tax", "calc", {"f": '=IF($I{r}="","",IFERROR(INDEX(%s,MATCH($I{r},%s,0))&" "&TEXT(INDEX(%s,MATCH($I{r},%s,0)),"0%%"),"Pick a place"))' % (TAXLBL, TAXCODE, TAXRATE, TAXCODE)}),
    ("Status", "in", {"list": "Client status"}),
    ("Assigned to", "in", {"list": "Staff"}),
    ("Date opened", "in", {"date": True}),
    ("Referral / source", "in", {}),
    ("Hub link checked?", "in", {"list": "Yes/No", "note": "Yes once you confirm this client also exists in the Practice Hub."}),
    ("Last contact", "calc", {"f": '=IF($A{r}="","",IF(COUNTIF(\'Activity Log\'!$B$2:$B$%d,$A{r})=0,"",_xlfn.MAXIFS(\'Activity Log\'!$A$2:$A$%d,\'Activity Log\'!$B$2:$B$%d,$A{r})))' % (LAST, LAST, LAST), "fmt": DATE}),
    ("Days since contact", "calc", {"f": '=IF(OR($A{r}="",$P{r}=""),"",TODAY()-$P{r})', "fmt": "0"}),
    ("Open files", "calc", {"f": '=IF($A{r}="","",COUNTIFS(Files!$B$2:$B$%d,$A{r},Files!$E$2:$E$%d,"<>Closed"))' % (LAST, LAST), "fmt": "0"}),
    ("Fees owing", "calc", {"f": '=IF($A{r}="","",SUMIFS(\'Billing & Credit\'!$U$2:$U$%d,\'Billing & Credit\'!$A$2:$A$%d,$A{r},\'Billing & Credit\'!$Q$2:$Q$%d,"<>"))' % (LAST, LAST, LAST), "fmt": MONEY}),
    ("Trust balance", "calc", {"f": '=IF($A{r}="","",SUMIFS(\'Trust Ledger\'!$F$2:$F$%d,\'Trust Ledger\'!$B$2:$B$%d,$A{r}))' % (LAST, LAST), "fmt": MONEY}),
    ("Notes", "in", {}),
]
cl_ex = {"Client ID": "C-0001", "Full name": "Example Client (delete this row)", "Email": "example@email.com",
         "Phone": "613-555-0100", "Address": "123 Sample St, Ottawa, ON K1A 0A1", "Client place": "ON",
         "Status": "Active", "Assigned to": "Owner (RCIC)", "Date opened": d(-60),
         "Referral / source": "Instagram", "Hub link checked?": "Yes", "Notes": "Example only"}
ws = sheet("Clients", cl_cols, cl_ex, {"Full name": 28, "Address": 32, "Email": 24, "Notes": 30, "Tax": 10}, "1F3A5F")
ws.conditional_formatting.add(f"Q2:Q{LAST}", CellIsRule(operator="greaterThan", formula=["30"], fill=PatternFill("solid", fgColor="FFF3CD")))
ws.conditional_formatting.add(f"T2:T{LAST}", CellIsRule(operator="lessThan", formula=["0"], fill=PatternFill("solid", fgColor="F8D7DA")))

# ---------------------------------------------------------------- Files
fi_cols = [
    ("File ID", "in", {"note": "e.g. F-0001. One row per application."}),
    ("Client ID", "in", {}),
    ("Client name", "calc", {"f": NAME}),
    ("Program", "in", {"list": "Program"}),
    ("Stage", "in", {"list": "Stage"}),
    ("Assigned to", "in", {"list": "Staff"}),
    ("Agreement signed?", "in", {"list": "Yes/No"}),
    ("Opened", "in", {"date": True}),
    ("IRCC application no.", "in", {}),
    ("UCI", "in", {}),
    ("Submitted", "in", {"date": True}),
    ("AOR", "in", {"date": True}),
    ("Biometrics done", "in", {"date": True}),
    ("Medical done", "in", {"date": True}),
    ("Decision", "in", {"list": "Decision"}),
    ("Decision date", "in", {"date": True}),
    ("Next step", "in", {"note": "What must happen next on this file."}),
    ("Next step due", "in", {"date": True}),
    ("Days left", "calc", {"f": '=IF(OR($A{r}="",$R{r}=""),"",$R{r}-TODAY())', "fmt": "0"}),
    ("Flag", "calc", {"f": '=IF($A{r}="","",IF(OR($E{r}="Closed",$E{r}="On hold"),"",IF(AND($G{r}<>"Yes",$K{r}<>""),"Submitted without signed agreement",IF($R{r}="","No next step",IF($S{r}<0,"OVERDUE",IF($S{r}<=7,"Due soon","OK"))))))'}),
    ("Days since submitted", "calc", {"f": '=IF(OR($A{r}="",$K{r}="",$P{r}<>""),"",TODAY()-$K{r})', "fmt": "0"}),
    ("Notes", "in", {}),
]
fi_ex = {"File ID": "F-0001", "Client ID": "C-0001", "Program": "Study permit extension",
         "Stage": "Submitted", "Assigned to": "Case manager", "Agreement signed?": "Yes",
         "Opened": d(-60), "IRCC application no.": "W000000000", "Submitted": d(-20), "AOR": d(-19),
         "Decision": "Pending", "Next step": "Check portal for biometrics letter", "Next step due": d(5)}
ws = sheet("Files", fi_cols, fi_ex, {"Client name": 26, "Program": 22, "Stage": 22, "Next step": 32, "Flag": 22, "Notes": 30}, "2E7D32")
flag_colors(ws, f"T2:T{LAST}", ["OVERDUE", "Submitted without signed agreement"], ["Due soon", "No next step"], ["OK"])

# ---------------------------------------------------------------- Billing & Credit
bi_cols = [
    ("Client ID", "in", {}),
    ("Client name", "calc", {"f": NAME.replace("$B{r}", "$A{r}")}),
    ("File ID", "in", {}),
    ("Agreement signed on", "in", {"date": True}),
    ("Milestone #", "in", {"fmt": "0"}),
    ("Milestone / service", "in", {"note": "Must match the milestone name in the signed service agreement."}),
    ("Fee (before tax)", "in", {"fmt": MONEY, "note": "Must match the agreement fee for this milestone."}),
    ("Tax place override", "in", {"list": "Tax place", "note": "Leave blank to use the client's tax place from the Clients sheet."}),
    ("Tax place used", "calc", {"f": '=IF($A{r}="","",IF($H{r}<>"",$H{r},IFERROR(INDEX(Clients!$I$2:$I$%d,MATCH($A{r},Clients!$A$2:$A$%d,0)),"")))' % (LAST, LAST)}),
    ("Tax rate", "calc", {"f": '=IF(OR($A{r}="",$I{r}=""),"",IFERROR(INDEX(%s,MATCH($I{r},%s,0)),0))' % (TAXRATE, TAXCODE), "fmt": PCT}),
    ("GST/HST", "calc", {"f": '=IF(OR($G{r}="",$J{r}=""),"",ROUND($G{r}*$J{r},2))', "fmt": MONEY}),
    ("Total", "calc", {"f": '=IF($G{r}="","",$G{r}+N($K{r}))', "fmt": MONEY}),
    ("Work done on", "in", {"date": True, "note": "Date the work for this milestone was finished."}),
    ("Prepared by", "in", {"list": "Staff"}),
    ("Owner approved?", "in", {"list": "Yes/No", "note": "Nothing goes to the client until the owner says Yes."}),
    ("Approved on", "in", {"date": True}),
    ("Invoice #", "in", {}),
    ("Invoice date", "in", {"date": True}),
    ("Paid", "in", {"fmt": MONEY}),
    ("Paid on", "in", {"date": True}),
    ("Balance", "calc", {"f": '=IF($G{r}="","",$L{r}-N($S{r}))', "fmt": MONEY}),
    ("Paid by", "in", {"list": "Payment method"}),
    ("Status", "calc", {"f": '=IF($G{r}="","",IF($D{r}="","No signed agreement",IF($M{r}="","Work not done yet",IF($O{r}<>"Yes","Waiting owner approval",IF($Q{r}="","Approved - send invoice",IF($U{r}<=0,"Paid",IF(AND($R{r}<>"",TODAY()-$R{r}>30),"Overdue","Invoiced - waiting payment")))))))'}),
    ("Notes", "in", {}),
]
bi_ex = {"Client ID": "C-0001", "File ID": "F-0001", "Agreement signed on": d(-58), "Milestone #": 1,
         "Milestone / service": "Retainer - file opening", "Fee (before tax)": 1500,
         "Work done on": d(-55), "Prepared by": "Assistant", "Owner approved?": "Yes", "Approved on": d(-55),
         "Invoice #": "INV-0001", "Invoice date": d(-55), "Paid": 1695, "Paid on": d(-50), "Paid by": "Trust"}
ws = sheet("Billing & Credit", bi_cols, bi_ex, {"Client name": 26, "Milestone / service": 28, "Status": 26, "Notes": 30}, "B8860B")
flag_colors(ws, f"W2:W{LAST}", ["Overdue", "No signed agreement"], ["Waiting owner approval", "Approved - send invoice", "Invoiced - waiting payment"], ["Paid"])

# ---------------------------------------------------------------- Trust Ledger
tr_cols = [
    ("Date", "in", {"date": True}),
    ("Client ID", "in", {}),
    ("Client name", "calc", {"f": NAME}),
    ("Type", "in", {"list": "Trust type"}),
    ("Amount", "in", {"fmt": MONEY, "note": "Always type a positive amount. The Type decides in or out."}),
    ("In (+) / Out (-)", "calc", {"f": '=IF(OR($E{r}="",$D{r}=""),"",IF($D{r}="Deposit",$E{r},-$E{r}))', "fmt": MONEY}),
    ("Client balance after", "calc", {"f": '=IF($F{r}="","",SUMIFS($F$2:$F{r},$B$2:$B{r},$B{r}))', "fmt": MONEY}),
    ("Invoice #", "in", {"note": "For 'Paid to invoice' rows: which invoice the money paid."}),
    ("Bank reference", "in", {"note": "e-Transfer ref, cheque no., or bank statement line."}),
    ("Matched to bank statement?", "in", {"list": "Yes/No", "note": "Only Yes after you see it on the trust bank statement."}),
    ("Check", "calc", {"f": '=IF($F{r}="","",IF($G{r}<0,"Trust below zero",IF(AND($D{r}="Paid to invoice",$H{r}=""),"Add invoice #",IF($J{r}<>"Yes","Match to bank",""))))'}),
    ("Notes", "in", {}),
]
tr_ex = {"Date": d(-57), "Client ID": "C-0001", "Type": "Deposit", "Amount": 3000,
         "Bank reference": "e-Transfer ref", "Matched to bank statement?": "Yes", "Notes": "Example only"}
ws = sheet("Trust Ledger", tr_cols, tr_ex, {"Client name": 26, "Check": 18, "Notes": 30}, "6A1B9A")
# second example row: payment from trust
for j, v in ({} if not EXAMPLE else  {1: d(-50), 2: "C-0001", 4: "Paid to invoice", 5: 1695, 8: "INV-0001", 9: "Internal transfer", 10: "Yes"}).items():
    ws.cell(3, j, v)
for j in range(1, len(tr_cols) + 1 if EXAMPLE else 1):
    ws.cell(3, j).font = ex_font
flag_colors(ws, f"K2:K{LAST}", ["Trust below zero"], ["Add invoice #", "Match to bank"], [])

# ---------------------------------------------------------------- Key Dates
kd_cols = [
    ("Date type", "in", {"list": "Date type"}),
    ("Client ID", "in", {}),
    ("Client name", "calc", {"f": NAME}),
    ("File ID", "in", {}),
    ("Date", "in", {"date": True}),
    ("Days left", "calc", {"f": '=IF($E{r}="","",$E{r}-TODAY())', "fmt": "0"}),
    ("Warn me (days before)", "in", {"fmt": "0", "note": "Blank = 90 days for expiries, 7 days for others."}),
    ("Done?", "in", {"list": "Yes/No"}),
    ("Flag", "calc", {"f": '=IF($E{r}="","",IF($H{r}="Yes","Done",IF($F{r}<0,"PASSED",IF($F{r}<=IF($G{r}<>"",$G{r},IF(ISNUMBER(SEARCH("expiry",$A{r})),90,7)),"Coming up","OK"))))'}),
    ("Notes", "in", {}),
]
kd_ex = {"Date type": "Status / permit expiry", "Client ID": "C-0001", "File ID": "F-0001",
         "Date": d(45), "Done?": "No", "Notes": "Maintained status applies after expiry if submitted on time"}
ws = sheet("Key Dates", kd_cols, kd_ex, {"Date type": 24, "Client name": 26, "Notes": 40}, "C62828")
flag_colors(ws, f"I2:I{LAST}", ["PASSED"], ["Coming up"], ["OK", "Done"])

# ---------------------------------------------------------------- Documents
do_cols = [
    ("File ID", "in", {}),
    ("Client ID", "in", {}),
    ("Client name", "calc", {"f": NAME}),
    ("Document", "in", {}),
    ("Requested on", "in", {"date": True}),
    ("Received on", "in", {"date": True}),
    ("Status", "in", {"list": "Doc status"}),
    ("Days waiting", "calc", {"f": '=IF(OR($E{r}="",$F{r}<>"",$G{r}="Not needed"),"",TODAY()-$E{r})', "fmt": "0"}),
    ("Expires on", "in", {"date": True, "note": "For passports, police certificates, medicals, language tests."}),
    ("Notes", "in", {}),
]
do_ex = {"File ID": "F-0001", "Client ID": "C-0001", "Document": "Letter of enrolment",
         "Requested on": d(-40), "Received on": d(-35), "Status": "Checked OK"}
ws = sheet("Documents", do_cols, do_ex, {"Client name": 26, "Document": 30, "Notes": 30}, "00838F")
ws.conditional_formatting.add(f"H2:H{LAST}", CellIsRule(operator="greaterThan", formula=["14"], fill=PatternFill("solid", fgColor="FFF3CD")))

# ---------------------------------------------------------------- Activity Log
ac_cols = [
    ("Date", "in", {"date": True}),
    ("Client ID", "in", {}),
    ("Client name", "calc", {"f": NAME}),
    ("File ID", "in", {}),
    ("What was done", "in", {"note": "Calls, emails, meetings, forms filled, submissions - everything."}),
    ("By", "in", {"list": "Staff"}),
    ("Minutes", "in", {"fmt": "0"}),
    ("Billable?", "in", {"list": "Yes/No"}),
    ("Billed on invoice #", "in", {}),
    ("Notes", "in", {}),
]
ac_ex = {"Date": d(-20), "Client ID": "C-0001", "File ID": "F-0001", "What was done": "Submitted extension online; sent AOR to client next day",
         "By": "Case manager", "Minutes": 45, "Billable?": "No"}
ws = sheet("Activity Log", ac_cols, ac_ex, {"Client name": 26, "What was done": 44, "Notes": 30}, "455A64")

# ---------------------------------------------------------------- Dashboard
db = wb.create_sheet("Dashboard", 0)
db.sheet_properties.tabColor = "1F3A5F"
db.column_dimensions["A"].width = 46
db.column_dimensions["B"].width = 16
db.column_dimensions["C"].width = 4
db.column_dimensions["D"].width = 34
db.column_dimensions["E"].width = 12
t = db["A1"]; t.value = "Graceful Immigration - Client Tracker"; t.font = Font(name=F, bold=True, size=16, color=NAVY)
db["A2"].value = '="Updated "&TEXT(TODAY(),"yyyy-mm-dd")&"  -  everything below counts by itself"'
db["A2"].font = Font(name=F, italic=True, size=9, color="555555")

R = lambda s, c: f"'{s}'!${c}$2:${c}${LAST}" if " " in s else f"{s}!${c}$2:${c}${LAST}"


def section(row, title):
    c = db.cell(row, 1, title); c.font = Font(name=F, bold=True, size=11, color="FFFFFF"); c.fill = hdr_fill
    db.cell(row, 2).fill = hdr_fill


def kpi(row, label, formula, fmt="0", warn=False):
    a = db.cell(row, 1, label); a.font = base; a.border = box
    b = db.cell(row, 2, formula); b.font = Font(name=F, size=11, bold=True); b.number_format = fmt; b.border = box
    if warn:
        db.conditional_formatting.add(f"B{row}", CellIsRule(operator="greaterThan", formula=["0"],
                                      fill=PatternFill("solid", fgColor="F8D7DA"), font=Font(name=F, bold=True, color="9C0006")))


r = 4
section(r, "Needs attention today"); r += 1
kpi(r, "File next steps OVERDUE", f'=COUNTIF({R("Files","T")},"OVERDUE")', warn=True); r += 1
kpi(r, "File next steps due within 7 days", f'=COUNTIF({R("Files","T")},"Due soon")'); r += 1
kpi(r, "Open files with no next step", f'=COUNTIF({R("Files","T")},"No next step")', warn=True); r += 1
kpi(r, "Submitted without a signed agreement", f'=COUNTIF({R("Files","T")},"Submitted without signed agreement")', warn=True); r += 1
kpi(r, "Key dates PASSED and not done", f'=COUNTIF({R("Key Dates","I")},"PASSED")', warn=True); r += 1
kpi(r, "Key dates coming up", f'=COUNTIF({R("Key Dates","I")},"Coming up")'); r += 1
kpi(r, "Documents waiting more than 14 days", f'=COUNTIF({R("Documents","H")},">14")'); r += 1
kpi(r, "Active clients not contacted in 30+ days", f'=COUNTIFS({R("Clients","K")},"Active",{R("Clients","Q")},">30")'); r += 1
r += 1
section(r, "Billing & credit"); r += 1
kpi(r, "Work done - waiting owner approval", f'=COUNTIF({R("Billing & Credit","W")},"Waiting owner approval")'); r += 1
kpi(r, "Approved - invoice not sent yet", f'=COUNTIF({R("Billing & Credit","W")},"Approved - send invoice")', warn=True); r += 1
kpi(r, "Invoices overdue (30+ days)", f'=COUNTIF({R("Billing & Credit","W")},"Overdue")', warn=True); r += 1
kpi(r, "Charges with no signed agreement", f'=COUNTIF({R("Billing & Credit","W")},"No signed agreement")', warn=True); r += 1
kpi(r, "All fees listed (before tax)", f'=SUM({R("Billing & Credit","G")})', MONEY); r += 1
kpi(r, "Billed (incl. tax)", f'=SUMIFS({R("Billing & Credit","L")},{R("Billing & Credit","Q")},"<>")', MONEY); r += 1
kpi(r, "Paid", f'=SUM({R("Billing & Credit","S")})', MONEY); r += 1
kpi(r, "Owing on sent invoices", f'=SUMIFS({R("Billing & Credit","U")},{R("Billing & Credit","Q")},"<>")', MONEY); r += 1
kpi(r, "GST/HST charged on sent invoices", f'=SUMIFS({R("Billing & Credit","K")},{R("Billing & Credit","Q")},"<>")', MONEY); r += 1
r += 1
section(r, "Trust account"); r += 1
kpi(r, "Total held in trust (all clients)", f'=SUM({R("Trust Ledger","F")})', MONEY); r += 1
kpi(r, "Clients with trust below zero", f'=COUNTIF({R("Clients","T")},"<0")', warn=True); r += 1
kpi(r, "Trust lines not matched to bank statement", f'=COUNTIF({R("Trust Ledger","K")},"Match to bank")', warn=True); r += 1
kpi(r, "Payments from trust missing invoice #", f'=COUNTIF({R("Trust Ledger","K")},"Add invoice #")', warn=True); r += 1

# right column: files by stage + clients
r2 = 4
c = db.cell(r2, 4, "Open files by stage"); c.font = Font(name=F, bold=True, size=11, color="FFFFFF"); c.fill = hdr_fill
db.cell(r2, 5).fill = hdr_fill
r2 += 1
for i in range(len(lists["Stage"])):
    a = db.cell(r2, 4, f"=Lists!$A${i+2}"); a.font = base; a.border = box
    b = db.cell(r2, 5, f'=COUNTIF({R("Files","E")},D{r2})'); b.font = Font(name=F, bold=True, size=10); b.border = box
    r2 += 1
r2 += 1
c = db.cell(r2, 4, "Clients"); c.font = Font(name=F, bold=True, size=11, color="FFFFFF"); c.fill = hdr_fill
db.cell(r2, 5).fill = hdr_fill
r2 += 1
for s in lists["Client status"]:
    db.cell(r2, 4, s).font = base; db.cell(r2, 4).border = box
    b = db.cell(r2, 5, f'=COUNTIF({R("Clients","K")},D{r2})'); b.font = Font(name=F, bold=True, size=10); b.border = box
    r2 += 1
db.freeze_panes = "A4"

# ---------------------------------------------------------------- Start Here
sh = wb.create_sheet("Start Here", 0)
sh.sheet_properties.tabColor = "B8860B"
sh.column_dimensions["A"].width = 24
sh.column_dimensions["B"].width = 100
sh["A1"].value = "Client Tracker - backup and check sheet"
sh["A1"].font = Font(name=F, bold=True, size=16, color=NAVY)
rows = [
    ("What this is", "A second record of what you do for each client, so you can check the Practice Hub against it and keep working if the Hub is down. Keep it on OneDrive (it is private client data - never put it in the website repo or email it unencrypted)."),
    ("", ""),
    ("How to fill it", "Dark navy headers = you type. Grey-blue headers and grey cells = automatic formulas, do not type there. Columns with a drop-down: pick from the list."),
    ("", "Row 2 on every sheet (grey italic) is a made-up example. Type over it or delete it when you add your first real client." if EXAMPLE
         else "Exported from the Practice Hub."),
    ("", "Use the same Client ID (C-0001...) and File ID (F-0001...) on every sheet - that is how the sheets link together."),
    ("", "Dates: type like 2026-12-14. Money: type numbers only (1500, not $1,500)."),
    ("", ""),
    ("Sheets", ""),
    ("Dashboard", "Counts everything by itself: overdue steps, dates coming up, work waiting for your approval, money owing, trust problems. Red = act on it."),
    ("Clients", "One row per client: contact info, where they pay from (sets GST/HST), status, who is assigned. Shows last contact, open files, fees owing and trust balance automatically."),
    ("Files", "One row per application: program, stage, IRCC numbers, key steps, decision, and the NEXT STEP with a due date. Flag column shows OVERDUE / Due soon / No next step."),
    ("Billing & Credit", "One row per agreement milestone or extra service - must match the signed service agreement. Work done -> owner approves -> invoice -> paid. GST/HST is picked from the payer's or client's place (override per row if needed)."),
    ("Trust Ledger", "Every dollar into or out of the trust account, with a running balance per client. Mark each line Matched only after you see it on the bank statement."),
    ("Key Dates", "Permit/status expiries, passport expiries, PPR/ADR deadlines, procedural fairness replies. Warns 90 days before an expiry and 7 days before other dates."),
    ("Documents", "What you asked each client for, when, and whether it came in. Shows how many days you have been waiting."),
    ("Activity Log", "Every call, email, meeting and submission - your record if anything is ever questioned (CICC file-keeping). Feeds 'Last contact' on the Clients sheet."),
    ("Lists", "Drop-down choices and the GST/HST rate table. Add staff names, programs, stages here."),
    ("", ""),
    ("Weekly check (15 min)", "1. Dashboard: clear every red number.  2. Files: every open file has a next step and date.  3. Billing: approve or chase each 'Waiting owner approval'.  4. Trust: match new lines to the bank statement.  5. Compare a few clients with the Practice Hub (same stage, same amounts)."),
    ("Monthly", "Save a dated copy (Graceful-Client-Tracker-2026-12.xlsx) in a Backups folder on OneDrive. Check trust total on the Dashboard equals the trust bank balance."),
]
for i, (a, b) in enumerate(rows, start=3):
    ca = sh.cell(i, 1, a); ca.font = Font(name=F, bold=True, size=10, color=NAVY); ca.alignment = Alignment(vertical="top")
    cb = sh.cell(i, 2, b); cb.font = base; cb.alignment = Alignment(wrap_text=True, vertical="top")
sh.cell(len(rows) + 4, 1, "Colour key").font = Font(name=F, bold=True, size=10, color=NAVY)
k = len(rows) + 5
for fill, txt in (("F8D7DA", "Red - overdue, passed, or a problem to fix now"), ("FFF3CD", "Amber - coming up soon or waiting on someone"),
                  ("D4EDDA", "Green - OK / paid / done"), ("EEF1F5", "Grey - automatic formula, do not type")):
    sh.cell(k, 1).fill = PatternFill("solid", fgColor=fill)
    sh.cell(k, 2, txt).font = base
    k += 1

wb.active = 0
wb.save(OUT)
print("saved", OUT)
