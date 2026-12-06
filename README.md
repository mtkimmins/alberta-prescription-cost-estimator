# Alberta Community Pharmacy Cost Calculator

A small static web app that estimates the rough community pharmacy cost for a
list of drugs in Alberta, per fill:

> **Total per fill = (base price + upcharge 1) + upcharge 2 + dispensing fee**

- **Base price** — the Manufacturer's List Price (ADBL) or base price (Alberta
  Blue Cross Drug Price List) for the quantity in the fill.
- **Upcharge 1** — 3% of the base price for ADBL-listed drugs, or 7.5% for
  non-ADBL / Blue Cross Price List drugs.
- **Upcharge 2** — 7% of (base price + upcharge 1), capped at $100 per fill.
- **Dispensing fee** — $12.35 when days supply is under 84 days, $13.50 when
  it is 84 days or more.

Type a drug name and pick a product from the Alberta lists — the app fills in
the unit price and pricing list for you. Enter the quantity (number of units)
and days supply for each medication; the base price is unit price × quantity,
and you can still type a base price in by hand. The app shows the full
breakdown per drug, totals across the list, cost per day, and lets you
download the results as CSV. The summary also shows the regimen cost over a
duration you pick — the options come from the days supplies you entered,
plus a week, a month, 3 months, 6 months and a year. The Print summary button prints a clean page with the full table —
medication, quantity, days supply, base price, upcharge 1, drug cost,
upcharge 2, dispensing fee, total per fill and $/day — plus a grand total,
a worked line of arithmetic for every drug, the rates used, and where each
value came from. All rates are editable in the app, with a reset to the
Alberta defaults.

## Rates used

Alberta Pharmacy Funding Framework, effective October 1, 2026, in effect to
March 31, 2029:

- Dispensing fee: $12.35 (< 84 days) / $13.50 (≥ 84 days) —
  [Alberta.ca, Pharmacy services and fees](https://www.alberta.ca/pharmacy-services-and-fees)
- Allowable upcharge 1: 3% of Manufacturer's List Price (7.5% of base price
  for non-ADBL drugs); allowable upcharge 2: 7% of (base + upcharge 1) to a
  maximum of $100 — Alberta Blue Cross Pharmacy Reference Guide; NPDUIS
  markup policies.

## Drug search

Typing a drug name searches two Alberta Blue Cross price files, loaded
lazily from this repo when you start typing (about 2 MB of JSON, 11,877
products):

- **ADBL price file** (December 1, 2026, 6,007 products) — the Alberta Drug
  Benefit List, Human Services, Palliative Coverage and APHAP price file.
  [Price files page](https://www.ab.bluecross.ca/provider/type/pharmacy/price-files.php)
- **Alberta Blue Cross Drug Price List** (file dated November 5, 2026, 5,870
  products).
  [Price files page](https://www.ab.bluecross.ca/provider/type/pharmacy/price-files.php)

Both files list a **unit price** (per tablet, capsule, mL, …), so the base
price for a fill is unit price × quantity. This is a raw-cost calculator: the
unit price is the product's own list price (the Manufacturer's List Price).
For ADBL products the file also gives an LCA / MAC price where the product is
interchangeable — that is the price insurance would reimburse per unit, so it
is shown alongside the list price for reference but is not used in the math.
In the search dropdown, ADBL products are green and ABCDPL products are blue,
and an option is bold when its list price is the LCA price. The lists are
snapshots: check the interactive DBL for the latest prices.
Note the drug search needs the page served over HTTP — opening `index.html`
straight from disk, the lists cannot load and you type everything in by hand
instead.

## Keeping the drug lists updated

A GitHub Actions workflow (`.github/workflows/update-drug-lists.yml`) runs
every Sunday at 07:00 UTC and checks whether Alberta Blue Cross has published
new price files. It probes the dated file URLs directly (the publications
page itself blocks automated requests), downloads the newest ADBL and ABCDPL
files, rebuilds the JSON with `scripts/check-drug-list-updates.py` and
`scripts/build-drugs-json.py`, and commits the result to `main` only if the
drug data actually changed. You can also run it by hand from the Actions tab
(Run workflow). To refresh the lists yourself, download the new Excel files
into `data/` (not committed) and run `python3 scripts/build-drugs-json.py`.

## Caveats

This is a rough estimate of the maximum allowable under the public plan, not
a quote or billing advice. A pharmacy's usual-and-customary price, a private
plan's caps, frequent-dispensing limits, and compound pricing can change the
amount actually paid. Compounds are not modelled here (in-store compounds
carry an $18.45 dispensing fee). Verify figures against the current Alberta
Drug Benefit List / interactive DBL before relying on them.

## Run locally / deploy

No build step, no backend. Open `index.html` in a browser, or serve the
folder with any static server. All data stays in the browser.

GitHub Pages: enable Pages for this repository (Settings → Pages), either
from the `main` branch, or with the included Actions workflow
(`.github/workflows/deploy-pages.yml`, source: GitHub Actions).
