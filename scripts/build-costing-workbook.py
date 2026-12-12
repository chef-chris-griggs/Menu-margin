"""Build the formatted Excel download from the existing CSV costing template.

From the repo root: python -m pip install XlsxWriter==3.2.9
Then: python scripts/build-costing-workbook.py
"""
import csv
from datetime import datetime
from decimal import Decimal
from pathlib import Path

import xlsxwriter

marketing = Path(__file__).resolve().parents[1] / "marketing"
with (marketing / "recipe-costing-template.csv").open(newline="", encoding="utf-8") as f:
    rows = list(csv.reader(f))
assert len(rows) == 41 and all(len(row) == 11 for row in rows)
costs = {
    i: Decimal(row[2]) / Decimal(row[3]) * Decimal(row[4])
    for i, row in enumerate(rows[1:], start=1)
    if all(row[1:5])
}
per_portion = sum(costs.values()) / Decimal(rows[1][6])
gp = 1 - per_portion / Decimal(rows[1][8])
with xlsxwriter.Workbook(marketing / "recipe-costing-template.xlsx") as wb:
    wb.set_properties({"title": "Mise en Price recipe costing template", "created": datetime(2026, 12, 12)})
    sheet = wb.add_worksheet("Recipe costing")
    header = wb.add_format({"bold": True, "text_wrap": True, "valign": "vcenter", "bg_color": "#153E35", "font_color": "#FFFFFF"})
    input_ = wb.add_format({"bg_color": "#ECF7F1"})
    money = '£#,##0.00;[Red]-£#,##0.00'
    input_money = wb.add_format({"bg_color": "#ECF7F1", "num_format": money})
    calculated = wb.add_format({"bg_color": "#F2F3F3", "num_format": money})
    percent = wb.add_format({"bg_color": "#F2F3F3", "num_format": "0.00%"})
    numeric_inputs = {2, 3, 4, 6, 8}
    formulas = {5, 7, 9}
    for col, width in enumerate([25, 21, 14, 14, 15, 16, 11, 17, 17, 16, 11]):
        sheet.set_column(col, col, width)
    sheet.set_row(0, 33)
    sheet.write_row(0, 0, rows[0], header)
    sheet.freeze_panes(1, 2)
    for i, row in enumerate(rows[1:], start=1):
        for j, value in enumerate(row):
            if j in formulas:
                if not value:
                    continue
                cached = costs.get(i, "") if j == 5 else per_portion if j == 7 else gp
                sheet.write_formula(i, j, value, percent if j == 9 else calculated,
                                    float(cached) if isinstance(cached, Decimal) else cached)
            elif j in {6, 8} and i != 1:
                continue
            elif value and j in numeric_inputs:
                sheet.write_number(i, j, float(Decimal(value)), input_money if j in {4, 8} else input_)
            elif value:
                sheet.write_string(i, j, value, input_)
            else:
                sheet.write_blank(i, j, None, input_money if j in {4, 8} else input_)
