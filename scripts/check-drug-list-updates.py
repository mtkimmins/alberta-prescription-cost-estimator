#!/usr/bin/env python3
"""Weekly check for updated Alberta Blue Cross price files.

Alberta Blue Cross publishes new ADBL and ABCDPL Excel files about monthly,
under filenames dated by file date, e.g.
  ADBL_HSDBS_PCDBS_APHAP_2026_11_26.xlsx   (the December 1, 2026 list)
  ABCDPL_2026_11_05.xlsx                   (published November 13, 2026)

The publications page itself is behind a bot challenge, so this script does
not scrape it. Instead it probes candidate dated URLs — direct .xlsx
downloads are not challenged: a real file returns 200 with an xlsx content
type, a missing one redirects to the site's 404 page. Candidates are tried
newest-first over the last 60 days, so a new file is found within days of
publication.

For each list, the newest file found is downloaded into data/ and the JSON
rebuilt with scripts/build-drugs-json.py. If the rebuilt drug data is
identical to what is already committed, the old JSON is restored (so a
date-label change alone never creates a commit). If the data changed, the new
JSON is kept and the GitHub Actions workflow commits it.

Exit code 0 even when nothing changed; exit 1 only if neither list's file
could be found at all.
"""
import json
import subprocess
import sys
import urllib.request
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
DATA = HERE / "data"
DATA.mkdir(exist_ok=True)

BASE = "https://www.ab.bluecross.ca/dbl/pdfs/"
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
WINDOW_DAYS = 60

MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]


def fmt_date(d):
    return f"{MONTHS[d.month - 1]} {d.day}, {d.year}"


def probe(url):
    """Download a URL; return bytes only if it is really an .xlsx file."""
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            if resp.status != 200:
                return None
            if XLSX_TYPE not in resp.headers.get("Content-Type", ""):
                return None
            data = resp.read()
            return data if data[:2] == b"PK" and len(data) > 10_000 else None
    except Exception:
        return None


def find_latest(pattern):
    """Try dated filenames newest-first; return (date, url, bytes) or None."""
    today = date.today()
    for delta in range(WINDOW_DAYS + 1):
        d = today - timedelta(days=delta)
        fname = pattern.format(y=d.year, m=d.month, day=d.day)
        data = probe(BASE + fname)
        if data is not None:
            return d, BASE + fname, data
    return None


def load_drugs(path):
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))["drugs"]


def main():
    found = {}

    adbl = find_latest("ADBL_HSDBS_PCDBS_APHAP_{y}_{m:02d}_{day:02d}.xlsx")
    if adbl:
        d, url, data = adbl
        (DATA / "adbl-price-file.xlsx").write_bytes(data)
        print(f"ADBL: found {url} ({len(data) // 1024} KB)")
        found["adbl"] = d
    else:
        print("ADBL: no file found in the last 60 days — keeping current data")

    dpl = find_latest("ABCDPL_{y}_{m:02d}_{day:02d}.xlsx")
    if dpl:
        d, url, data = dpl
        (DATA / "abcdpl.xlsx").write_bytes(data)
        print(f"ABCDPL: found {url} ({len(data) // 1024} KB)")
        found["dpl"] = d
    else:
        print("ABCDPL: no file found in the last 60 days — keeping current data")

    if len(found) < 2:
        missing = [n for n in ("adbl", "dpl") if n not in found]
        print(f"ERROR: could not find a current file for: {', '.join(missing)}. "
              "The filename patterns may have changed — check the price-files page. "
              "Nothing was rebuilt.")
        return 1

    old_bytes = {}
    old = {}
    for name in ("drugs-adbl.json", "drugs-abcdpl.json"):
        p = HERE / name
        old_bytes[name] = p.read_bytes() if p.exists() else None
        old[name] = load_drugs(p)

    cmd = [sys.executable, str(HERE / "scripts" / "build-drugs-json.py")]
    if "dpl" in found:
        cmd += ["--dpl-date", fmt_date(found["dpl"])]
    subprocess.run(cmd, check=True, cwd=HERE)

    changed = []
    for name in ("drugs-adbl.json", "drugs-abcdpl.json"):
        new = load_drugs(HERE / name)
        if old[name] is not None and new == old[name]:
            # Data identical — restore the previous file bytes so a
            # date-label change alone never creates a commit.
            (HERE / name).write_bytes(old_bytes[name])
            print(f"{name}: data unchanged")
        else:
            changed.append(name)
            print(f"{name}: data changed")
    print("Changed files:", changed or "none")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
