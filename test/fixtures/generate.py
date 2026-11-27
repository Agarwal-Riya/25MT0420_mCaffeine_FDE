"""Generates extra test PDFs (run: python3 test/fixtures/generate.py). Requires reportlab + Pillow."""
import os
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = A4

def variant_template():
    # Different template: boxed header grid with the value *below* the label, Sr. column,
    # "Rs." amounts, slash date, "Supplier Name", "Grand Total".
    c = canvas.Canvas(os.path.join(HERE, "variant_template.pdf"), pagesize=A4)
    c.setFont("Helvetica-Bold", 14); c.drawString(220, H - 60, "PURCHASE ORDER")
    c.setFont("Helvetica", 9)
    grid = [("Purchase Order No.", "HY/PO/2026/0417"), ("Order Date", "03/12/2026"), ("Supplier Name", "Sunrise Packaging Co.")]
    x = 50
    for label, value in grid:
        c.rect(x, H - 130, 160, 40)
        c.drawString(x + 5, H - 105, label)
        c.drawString(x + 5, H - 122, value)
        x += 165
    y = H - 170
    cols = [(50, "Sr."), (80, "Item Code"), (160, "Description"), (360, "Qty"), (410, "Rate"), (490, "Amount")]
    for cx, t in cols: c.drawString(cx, y, t)
    rows = [("1", "HY-PK-01", "Carton 3-ply 30x20x15", "1,200", "Rs. 18.50", "Rs. 22,200.00"),
            ("2", "HY-PK-07", "Label roll 50mm", "40", "Rs. 350", "Rs. 14,000"),
            ("3", "HY-PK-11", "Pump bottle 200ml white", "2,500", "Rs. 7.25", "Rs. 18,125.00")]
    for r in rows:
        y -= 18
        for (cx, _), v in zip(cols, r): c.drawString(cx, y, v)
    y -= 30
    c.drawString(380, y, "Grand Total"); c.drawString(490, y, "Rs. 54,325.00")
    c.save()

def no_lines():
    c = canvas.Canvas(os.path.join(HERE, "no_lines.pdf"), pagesize=A4)
    c.setFont("Helvetica", 10)
    c.drawString(50, H - 60, "PURCHASE ORDER")
    c.drawString(50, H - 90, "Order No. : PO-2026-900"); c.drawString(380, H - 90, "Date : 1 Dec 2026")
    c.drawString(50, H - 110, "Vendor : Lotus Labs Pvt Ltd")
    c.drawString(50, H - 140, "Supply of assorted raw materials as per quotation Q-55. Quantity and price as agreed.")
    c.drawString(350, H - 180, "Total Amount : INR 75,000")
    c.save()

def scanned():
    img = Image.new("L", (1240, 1754), 255)
    d = ImageDraw.Draw(img)
    for i, line in enumerate(["PURCHASE ORDER", "PO Number : PO-2026-777", "Vendor : Scan Co", "PO TOTAL : 10,000.00"]):
        d.text((100, 100 + 40 * i), line, fill=0)
    c = canvas.Canvas(os.path.join(HERE, "scanned.pdf"), pagesize=A4)
    c.drawImage(ImageReader(img), 0, 0, W, H)
    c.save()

def ascii_garbled():
    # Letters are plain ASCII but shifted (a broken font map): character counts look fine, words don't.
    def shift(s): return "".join(chr((ord(ch) - 97 + 3) % 26 + 97) if ch.islower() else chr((ord(ch) - 65 + 3) % 26 + 65) if ch.isupper() else ch for ch in s)
    c = canvas.Canvas(os.path.join(HERE, "ascii_garbled.pdf"), pagesize=A4)
    c.setFont("Helvetica", 10)
    for i, line in enumerate(["PURCHASE ORDER", "PO Number : PO-2026-555", "Vendor : Shifted Industries", "SKU Description Qty Unit Price Amount",
                              "MC-001 Body Wash 200ml 500 120.00 60,000.00", "PO TOTAL : 60,000.00", "Terms: Prices are inclusive of freight."]):
        c.drawString(50, H - 60 - 18 * i, shift(line))
    c.save()

variant_template(); no_lines(); scanned(); ascii_garbled()
print("ok")
