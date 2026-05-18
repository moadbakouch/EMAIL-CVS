"""KL-teams selection export — builds an .xlsx replicating
``export_template.xlsx`` plus a mirrored .csv.

Layout (sheet "Candidats"):
  - C3                : report title (entered by the user per export)
  - row 7  (B..H)     : header row
  - row 8+ (B..H)     : one row per selected candidate

Column A is intentionally left as an empty left margin, exactly like the
source template.
"""
from __future__ import annotations

import csv
import io

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.models.schema import Candidate

# Exact header labels from the template (the typo "postionnement" and the
# embedded newline in the experience header are preserved deliberately).
HEADERS = [
    "Code",
    "Nom",
    "Diplôme",
    "NB années \nexpérience",
    "Recommandation KL-teams (postionnement)",
    "Description détaillée du Profile",
    "compétences clés",
]

# B..H
_FIRST_COL = 2
_HEADER_ROW = 7
_DATA_START = 8
_COL_WIDTHS = [6, 26, 20, 12, 46, 60, 52]  # B..H


def _full_name(c: Candidate) -> str:
    return " ".join(p for p in (c.first_name, c.last_name) if p) or ""


def _years(c: Candidate) -> str:
    if c.years_of_experience is None:
        return ""
    return str(round(c.years_of_experience))


def _row_values(idx: int, c: Candidate) -> list[str]:
    """One export row (B..H) for a candidate. idx is the 1-based Code."""
    return [
        str(idx),
        _full_name(c),
        c.diploma or "",
        _years(c),
        c.positioning or "",
        c.profile_summary or "",
        c.key_competencies or "",
    ]


_FONT = "Calibri"
_BRAND = "1F4E78"
_ZEBRA = "F2F4F7"
_NAME_COL_OFFSET = 1  # "Nom" is the 2nd export column (after "Code")


def _estimate_row_height(values: list[str]) -> float:
    """Approximate the wrapped height (in points) so long Description /
    Compétences cells aren't cramped. Excel only auto-fits wrapped rows on
    some platforms, so we pre-size based on the longest column's content."""
    lines = 1
    for i, text in enumerate(values):
        if not text:
            continue
        width = max(8, _COL_WIDTHS[i] - 2)  # usable chars per line
        col_lines = 0
        for segment in str(text).split("\n"):
            col_lines += max(1, -(-len(segment) // width))  # ceil division
        lines = max(lines, col_lines)
    return max(22.0, min(360.0, lines * 15.0 + 4))


def build_xlsx(candidates: list[Candidate], title: str) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Candidats"

    thin = Side(style="thin", color="BFBFBF")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    header_fill = PatternFill("solid", fgColor=_BRAND)
    zebra_fill = PatternFill("solid", fgColor=_ZEBRA)
    title_font = Font(name=_FONT, bold=True, size=16, color=_BRAND)
    header_font = Font(name=_FONT, bold=True, size=12, color="FFFFFF")
    body_font = Font(name=_FONT, size=12)
    name_font = Font(name=_FONT, size=12, bold=True)
    wrap_top = Alignment(wrap_text=True, vertical="top")
    header_align = Alignment(wrap_text=True, vertical="center", horizontal="center")

    last_col = _FIRST_COL + len(HEADERS) - 1

    # Title at C3, merged across the data columns.
    ws.cell(row=3, column=3, value=title).font = title_font
    ws.merge_cells(
        start_row=3, start_column=3, end_row=3, end_column=last_col
    )
    ws.cell(row=3, column=3).alignment = Alignment(
        vertical="center", wrap_text=True
    )
    ws.row_dimensions[3].height = 34

    # Header row.
    for i, label in enumerate(HEADERS):
        col = _FIRST_COL + i
        cell = ws.cell(row=_HEADER_ROW, column=col, value=label)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = header_align
        cell.border = border
    ws.row_dimensions[_HEADER_ROW].height = 38

    # Data rows: zebra striping, bold Nom, Calibri 12, auto-tall.
    for r, c in enumerate(candidates, start=_DATA_START):
        values = _row_values(r - _DATA_START + 1, c)
        striped = (r - _DATA_START) % 2 == 1
        for i, val in enumerate(values):
            cell = ws.cell(row=r, column=_FIRST_COL + i, value=val)
            cell.alignment = wrap_top
            cell.border = border
            cell.font = name_font if i == _NAME_COL_OFFSET else body_font
            if striped:
                cell.fill = zebra_fill
        ws.row_dimensions[r].height = _estimate_row_height(values)

    # Column widths (A is the empty left margin).
    ws.column_dimensions["A"].width = 3
    for i, w in enumerate(_COL_WIDTHS):
        ws.column_dimensions[get_column_letter(_FIRST_COL + i)].width = w

    # Freeze title + header so they stay visible; auto-filter on the header.
    ws.freeze_panes = ws.cell(row=_DATA_START, column=_FIRST_COL)
    last_row = max(_DATA_START, _DATA_START + len(candidates) - 1)
    ws.auto_filter.ref = (
        f"{get_column_letter(_FIRST_COL)}{_HEADER_ROW}:"
        f"{get_column_letter(last_col)}{last_row}"
    )

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_csv(candidates: list[Candidate], title: str) -> str:
    """Mirror of the xlsx. ';' delimiter + a UTF-8 BOM is added by the caller
    so French Excel opens accented multi-line cells correctly."""
    out = io.StringIO()
    w = csv.writer(out, delimiter=";", quoting=csv.QUOTE_MINIMAL)
    w.writerow([title])
    w.writerow([])
    w.writerow(HEADERS)
    for idx, c in enumerate(candidates, start=1):
        w.writerow(_row_values(idx, c))
    return out.getvalue()
