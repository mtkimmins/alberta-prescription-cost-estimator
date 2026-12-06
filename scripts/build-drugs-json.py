#!/usr/bin/env python3
"""Build the searchable drug lists for the Alberta prescription cost estimator.

Reads the two Alberta Blue Cross Excel price files (downloaded by hand into
data/ — they are NOT committed to the repo) and writes compact JSON the web
app loads lazily when the user starts typing a drug name.

Sources (update the filenames/dates below when a new monthly list comes out):
  ADBL price file:
    https://www.ab.bluecross.ca/dbl/pdfs/ADBL_HSDBS_PCDBS_APHAP_2026_11_26.xlsx
    (ADBL, HSDBS, PCDBS and APHAP price file, December 1, 2026)
  ABCDPL:
    https://www.ab.bluecross.ca/dbl/pdfs/ABCDPL_2026_11_05.xlsx
    (Alberta Blue Cross Drug Price List, November 13, 2026)

Both price files list a UNIT price (per tablet, capsule, mL, etc.), not a
price per fill. The app multiplies the unit price by the quantity the user
enters to get the base price for the fill.

For ADBL products the file gives both the product's own Price (the
Manufacturer's List Price per unit) and, where the product is interchangeable,
an LCA / MAC Price — the price the plan actually reimburses per unit. The app
uses the LCA / MAC price when one exists, otherwise the Price, and shows both
so the choice is visible. ADBL rows with no price at all (47, mostly devices
and supplies) are left out of the search.

Output:
  drugs-adbl.json    {"meta": {...}, "drugs": [...]}
  drugs-abcdpl.json  {"meta": {...}, "drugs": [...]}
Entry fields: s (list: "A" or "D"), din, name, gen (generic, ADBL only),
str (strength, ADBL only), route, form, mfr, unit (unit of issue; for ADBL
the Form is used as the unit), price (unit price), lca (LCA/MAC unit price
or null, ADBL only).
"""
import json
import openpyxl
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
DATA = HERE / "data"

ADBL_FILE = DATA / "adbl-price-file.xlsx"
ADBL_SHEET = "December 1, 2026"
ADBL_DATE = "December 1, 2026"

DPL_FILE = DATA / "abcdpl.xlsx"
DPL_SHEET = "ABCDPL_Complete"
DPL_DATE = "November 13, 2026"


def fnum(v):
    if v is None:
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def build_adbl():
    wb = openpyxl.load_workbook(ADBL_FILE, read_only=True, data_only=True)
    ws = wb[ADBL_SHEET]
    rows = list(ws.iter_rows(values_only=True))
    hdr = rows[0]
    drugs, skipped = [], 0
    for r in rows[1:]:
        d = dict(zip(hdr, r))
        if not d.get("DIN/ NPN /PIN") or not d.get("Product Name"):
            continue
        price = fnum(d.get("Price"))
        if price is None:
            skipped += 1
            continue
        drugs.append({
            "s": "A",
            "din": str(d["DIN/ NPN /PIN"]).strip(),
            "name": str(d["Product Name"]).strip(),
            "gen": str(d["Generic Name"]).strip() if d.get("Generic Name") else None,
            "str": str(d["Strength"]).strip() if d.get("Strength") else None,
            "route": str(d["Route"]).strip() if d.get("Route") else None,
            "form": str(d["Form"]).strip() if d.get("Form") else None,
            "mfr": str(d["MFR"]).strip() if d.get("MFR") else None,
            "unit": str(d["Form"]).strip() if d.get("Form") else None,
            "price": price,
            "lca": fnum(d.get("LCA / MAC Price")),
        })
    return {
        "meta": {
            "list": "ADBL",
            "title": "Alberta Drug Benefit List price file",
            "date": ADBL_DATE,
            "source": "https://www.ab.bluecross.ca/provider/type/pharmacy/price-files.php",
            "count": len(drugs),
            "note": "Unit price per unit of issue. LCA/MAC price used when present.",
        },
        "drugs": drugs,
    }, skipped


def build_dpl():
    wb = openpyxl.load_workbook(DPL_FILE, read_only=True, data_only=True)
    ws = wb[DPL_SHEET]
    rows = list(ws.iter_rows(values_only=True))
    hdr = rows[0]
    drugs = []
    for r in rows[1:]:
        d = dict(zip(hdr, r))
        if not d.get("DIN/PIN/NPN") or not d.get("Product Description"):
            continue
        price = fnum(d.get("Base Price"))
        if price is None:
            continue
        drugs.append({
            "s": "D",
            "din": str(d["DIN/PIN/NPN"]).strip(),
            "name": str(d["Product Description"]).strip(),
            "gen": None,
            "str": None,
            "route": str(d["Route"]).strip() if d.get("Route") else None,
            "form": str(d["Form"]).strip() if d.get("Form") else None,
            "mfr": str(d["MFR"]).strip() if d.get("MFR") else None,
            "unit": str(d["Unit of Issue"]).strip() if d.get("Unit of Issue") else None,
            "price": price,
            "lca": None,
        })
    return {
        "meta": {
            "list": "ABCDPL",
            "title": "Alberta Blue Cross Drug Price List",
            "date": DPL_DATE,
            "source": "https://www.ab.bluecross.ca/provider/type/pharmacy/price-files.php",
            "count": len(drugs),
            "note": "Base price per unit of issue.",
        },
        "drugs": drugs,
    }


def main():
    adbl, skipped = build_adbl()
    dpl = build_dpl()
    for name, payload in [("drugs-adbl.json", adbl), ("drugs-abcdpl.json", dpl)]:
        out = HERE / name
        out.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
        print(f"{name}: {payload['meta']['count']} drugs, {out.stat().st_size // 1024} KB")
    print(f"ADBL rows skipped (no price): {skipped}")


if __name__ == "__main__":
    main()
