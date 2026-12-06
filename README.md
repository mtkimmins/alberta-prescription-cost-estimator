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

Enter a drug name, base price, days supply, and optional quantity (e.g.
"90 tablets") for each medication. The app shows the full breakdown per drug,
totals across the list, cost per day, and lets you download the results as
CSV. The Print summary button prints a clean page with the full table —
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
