# Alberta Community Pharmacy Cost Calculator

A small static web app that estimates the rough community pharmacy cost for a
list of drugs in Alberta, per fill:

> **Total per fill = (base price + upcharge 1) + upcharge 2 + dispensing fee**

- **Base price** — the Manufacturer's List Price (ADBL) or base price (Alberta
  Blue Cross Drug Price List) for the quantity in the fill.
- **Upcharge 1** — 3% of the base price for ADBL-listed drugs, or 7.5% for
  non-ADBL / Blue Cross Price List drugs.
- **Upcharge 2** — 7% of (base price + upcharge 1), capped at $100 per fill.
- **Dispensing fee** — $12.35 for the 30-day supply each SIG works out to
  (the ≥ 84-day rate, $13.50, is still in the editable rates).

Type a drug name and pick a product from the Alberta lists — the app fills in
the unit price and sets the pricing list for you (ADBL or Drug Price List).
Enter the SIG for each medication
(e.g. `qd`, `BID`, `TID`, `QID`, `q6h`, `every 6 hours`), or a plain quantity
per month with no letters (e.g. `30`); the app translates it to a quantity
for a 30-day month, shows the translation under the input, and the base
price is unit price × that quantity. An amount per dose can go in front of
the frequency (`2 tabs BID`, `1/2 tablet daily`). A SIG the app cannot read
shows a hint instead of guessing. For a drug picked from the lists, no
price input is shown at all — the base price comes from the list. A drug
typed in by hand shows a price input: the full base price, or a price per
unit that the app multiplies by the SIG quantity, per the **Manual price
entry** toggle above the medication list (switching the toggle converts
prices already typed). A hand-typed drug is charged the Drug Price List
upcharge (7.5%), on the assumption it is on neither list. The app shows the full breakdown per drug, totals across the list,
cost per day, and lets you download the results as CSV. The summary also
shows the regimen cost over a duration you pick — a week, a month, or
3 months. The Print summary button prints a patient handout in the style
of the template: medication name, the 30-day quantity from the SIG, and the
30-day cost per drug, with a total. The handout has blank Patient Name and
DOB lines, and a "Pharmacy information" section at the bottom with blank
lines for a name, a license number, and contact info. All rates are editable in the app,
with a reset to the Alberta defaults.

## How to use the app

1. Type a drug name in the search box and pick a product from the Alberta
   lists. The app fills in the unit price and sets the pricing list for you
   — ADBL products get the 3% upcharge 1, Drug Price List products 7.5%.
   There is no pricing-list input to set.
2. Enter the **SIG** (e.g. `qd`, `BID`, `q6h`, `every 6 hours`) or a plain
   quantity per month (e.g. `30`). The translation and monthly quantity
   show under the input; the base price is unit price × monthly quantity.
3. You can also type a drug name and price in by hand. The **Manual price
   entry** toggle chooses whether you type the full base price or a price
   per unit (multiplied by the SIG quantity); switching it converts prices
   already typed. A hand-typed drug is charged the Drug Price List
   upcharge (7.5%), on the assumption it is on neither list. Editing the
   name of a drug you picked from the lists turns it back into a hand-typed
   drug, with the price input restored.
4. Add more medications with **+ Add medication**. The table shows the
   breakdown per drug, and the summary shows the grand total, the dispensing
   fees and upcharges within it, and the regimen cost over a duration you
   pick.
5. **Download CSV**, **Copy summary**, or **Print summary** for a patient
   handout — medication, 30-day quantity (from the SIG) and 30-day cost per
   drug, plus a total.

### How it is calculated

For each medication, per fill:

1. **Upcharge 1** = base price × 3% for ADBL-listed drugs, or × 7.5% for
   drugs priced from the Alberta Blue Cross Drug Price List / compounds.
2. **Drug cost** = base price + upcharge 1.
3. **Upcharge 2** = 7% × drug cost, capped at $100 per fill.
4. **Dispensing fee** = $12.35 for the 30-day supply (the ≥ 84-day rate is
   $13.50).
5. **Total per fill** = drug cost + upcharge 2 + dispensing fee.
   **$/day** = total ÷ 30.

The rates are editable in the app under "How it's calculated" → "Rates";
Reset returns to the Alberta defaults.

Found something wrong? Use the **Report a bug** button at the bottom of the
app: https://docs.google.com/forms/d/e/1FAIpQLSd1b0Sbrz0AzG-WETO8tHiqq64nTcQpQo-feyp3qfRh4nxPRw/viewform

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
Drug Benefit List / interactive DBL before relying on them. Example drugs in
the sample list are illustrative only — their base prices are made up, not
ADBL prices.

## Run locally / deploy

No build step, no backend. Open `index.html` in a browser, or serve the
folder with any static server. All data stays in the browser.

GitHub Pages: enable Pages for this repository (Settings → Pages), either
from the `main` branch, or with the included Actions workflow
(`.github/workflows/deploy-pages.yml`, source: GitHub Actions).
