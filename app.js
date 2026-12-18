// Alberta community pharmacy cost calculator.
// Formula (Alberta Pharmacy Funding Framework, effective Oct 1, 2026):
//   upcharge1 = base * 3% (ADBL) or 7.5% (non-ADBL / ABCDPL)
//   drugCost  = base + upcharge1
//   upcharge2 = min(7% * drugCost, $100)
//   fee       = $12.35 if days < 84, else $13.50
//   total     = drugCost + upcharge2 + fee
"use strict";

const DEFAULTS = {
  feeShort: 12.35,
  feeLong: 13.50,
  feeThreshold: 84,
  u1Adbl: 3,
  u1NonAdbl: 7.5,
  u2Rate: 7,
  u2Cap: 100,
};

const EXAMPLES = [
  { name: "Example — atorvastatin 20 mg", sig: "qd", base: 24.50, kind: "adbl" },
  { name: "Example — sitagliptin 100 mg", sig: "qd", base: 28.67, kind: "adbl" },
  { name: "Example — non-ADBL drug", sig: "BID", base: 12.10, kind: "non-adbl" },
];

// A "month" for SIG purposes is 30 days, matching the printout.
const SIG_DAYS = 30;

// How a hand-typed drug's price is entered: "base" = full base price for
// the SIG quantity, "unit" = price per unit (base = unit price × quantity).
// Picked drugs show no price input either way. Set by the toggle.
let manualPriceMode = "base";

function baseLabelText() {
  return manualPriceMode === "unit" ? "Price per unit ($)" : "Base price ($)";
}

// Format a converted price without trailing zeros (unit prices can be
// well under a cent, so keep up to 6 decimal places).
function trimNumber(n) {
  return String(Math.round(n * 1e6) / 1e6);
}

// Translate a SIG into a quantity per month (30 days).
// A plain number with no letters is taken as the quantity itself
// ("30" = 30 units a month). Otherwise the frequency is read from the
// SIG, with an optional amount per dose in front of it
// ("2 tabs BID", "1/2 tablet daily", "take 1 capsule q6h").
// Returns { quantity, label } or null when the SIG cannot be read —
// the caller shows a hint rather than guessing.
function parseSig(raw) {
  const text = String(raw || "").trim().toLowerCase().replace(/[.,;]+$/g, "");
  if (!text) return null;
  if (!/[a-z]/.test(text)) {
    const n = parseFloat(text);
    return Number.isFinite(n) && n > 0
      ? { quantity: n, label: "quantity as entered" }
      : null;
  }
  // Normalise: drop filler words and unit words, keep amount + frequency.
  let t = " " + text.replace(/\b(take|give|use|apply|inhale|po|by mouth|orally)\b/g, " ") + " ";
  let amount = 1;
  const amountMatch = t.match(/(\d+)\s*\/\s*(\d+)|\b(\d+(?:\.\d+)?)\s*(?:tabs?|tablets?|caps?|capsules?|puffs?|drops?|ml|units?|patches|sprays?)\b/);
  if (amountMatch) {
    amount = amountMatch[1]
      ? parseInt(amountMatch[1], 10) / parseInt(amountMatch[2], 10)
      : parseFloat(amountMatch[3]);
    t = t.replace(amountMatch[0], " ");
  } else {
    const bare = t.match(/^\s*(\d+(?:\.\d+)?)\s+(?=[a-z])/);
    if (bare) {
      amount = parseFloat(bare[1]);
      t = t.replace(bare[0], " ");
    }
  }
  if (!(amount > 0)) return null;
  t = t.replace(/\b(tabs?|tablets?|caps?|capsules?|puffs?|drops?|ml|units?|patches|sprays?)\b/g, " ");
  t = t.replace(/\s+/g, " ").trim();

  const everyHours = t.match(/^(?:q|every)\s*(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)?$/);
  let perDay = null;
  let label = null;
  if (everyHours) {
    const hours = parseFloat(everyHours[1]);
    if (!(hours > 0)) return null;
    perDay = 24 / hours;
    label = `every ${formatSigNumber(hours)} hours`;
  } else if (/^(qd|daily|once daily|once a day|every day|qhs|at bedtime|nightly|every night|qam|every morning|in the morning|qpm|every evening|in the evening)$/.test(t)) {
    perDay = 1;
    label = /qhs|bedtime|night/.test(t) ? "at bedtime"
      : /qam|morning/.test(t) ? "every morning"
      : /qpm|evening/.test(t) ? "every evening"
      : "daily";
  } else if (/^(bid|twice daily|twice a day|2 times daily|two times daily)$/.test(t)) {
    perDay = 2; label = "twice daily";
  } else if (/^(tid|three times daily|3 times daily|thrice daily)$/.test(t)) {
    perDay = 3; label = "three times daily";
  } else if (/^(qid|four times daily|4 times daily)$/.test(t)) {
    perDay = 4; label = "four times daily";
  } else if (/^(qod|every other day|alternate days?|every second day)$/.test(t)) {
    perDay = 0.5; label = "every other day";
  } else if (/^(weekly|once weekly|once a week|qweekly|q7d)$/.test(t)) {
    perDay = 1 / 7; label = "once weekly";
  } else if (/^(twice weekly|twice a week|2 times weekly)$/.test(t)) {
    perDay = 2 / 7; label = "twice weekly";
  } else if (/^(monthly|once monthly|once a month|qmonthly)$/.test(t)) {
    perDay = 1 / SIG_DAYS; label = "once monthly";
  }
  if (perDay == null) return null;
  const quantity = Math.round(amount * perDay * SIG_DAYS * 100) / 100;
  return { quantity, label: amount === 1 ? label : `${formatSigNumber(amount)} × ${label}` };
}

function formatSigNumber(n) {
  return String(Math.round(n * 100) / 100);
}

// --- Drug lists (ADBL + ABCDPL), loaded lazily on first search ---
// The JSON files list a UNIT price per unit of issue (tablet, capsule, mL…).
// The app multiplies it by the quantity entered to get the base price.
// This is a raw-cost calculator: the unit price is the product's own list
// price (the Manufacturer's List Price). Where the ADBL also gives an
// LCA / MAC price — the price insurance would reimburse per unit — it is
// shown for reference but is NOT used in the math.
let DRUGS = null; // [{s, din, name, gen, str, route, form, mfr, unit, price, lca, label}]
let drugsLoading = null;

async function loadDrugs() {
  if (DRUGS) return DRUGS;
  if (drugsLoading) return drugsLoading;
  drugsLoading = (async () => {
    const [adbl, dpl] = await Promise.all([
      fetch("drugs-adbl.json").then((r) => r.json()),
      fetch("drugs-abcdpl.json").then((r) => r.json()),
    ]);
    const all = [];
    for (const d of adbl.drugs) all.push({ ...d, label: "ADBL", unitPrice: d.price });
    for (const d of dpl.drugs) all.push({ ...d, label: "ABCDPL", unitPrice: d.price });
    DRUGS = all;
    const note = document.getElementById("drug-lists-note");
    if (note) {
      note.textContent =
        `Drug search: ${adbl.meta.title} (${adbl.meta.date}, ${adbl.meta.count.toLocaleString()} products) · ` +
        `${dpl.meta.title} (${dpl.meta.date}, ${dpl.meta.count.toLocaleString()} products). ` +
        `Prices are per unit; check the interactive DBL for the latest.`;
    }
    return DRUGS;
  })().catch((err) => {
    drugsLoading = null;
    const note = document.getElementById("drug-lists-note");
    if (note) note.textContent = "Drug lists could not be loaded — open this page from the live site or a web server to search, or type everything in by hand.";
    throw err;
  });
  return drugsLoading;
}

// Pure search: every query token must appear in name, generic name, or DIN.
// Name matches rank first, then generic-name matches, then DIN matches.
function searchDrugs(query, drugs, limit = 8) {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || !drugs) return [];
  const scored = [];
  for (const d of drugs) {
    const name = d.name.toLowerCase();
    const gen = (d.gen || "").toLowerCase();
    const din = d.din.replace(/^0+/, "");
    const hay = name + " " + gen + " " + d.din + " " + din;
    if (!tokens.every((t) => hay.includes(t))) continue;
    let score = 0;
    if (name.startsWith(tokens[0])) score += 100;
    else if (name.includes(query.toLowerCase())) score += 50;
    if (gen.startsWith(tokens[0])) score += 30;
    if (d.din.includes(tokens[0]) || din === tokens[0]) score += 40;
    scored.push([score, d]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name));
  return scored.slice(0, limit).map(([, d]) => d);
}

function calcRow(base, days, kind, s) {
  const u1Rate = kind === "non-adbl" ? s.u1NonAdbl : s.u1Adbl;
  const upcharge1 = base * (u1Rate / 100);
  const drugCost = base + upcharge1;
  const upcharge2 = Math.min(drugCost * (s.u2Rate / 100), s.u2Cap);
  const fee = days >= s.feeThreshold ? s.feeLong : s.feeShort;
  const total = drugCost + upcharge2 + fee;
  return {
    upcharge1,
    drugCost,
    upcharge2,
    fee,
    total,
    perDay: days > 0 ? total / days : 0,
    capped: drugCost * (s.u2Rate / 100) > s.u2Cap,
  };
}

const money = (n) => "$" + (Number.isFinite(n) ? n : 0).toFixed(2);

function readSettings() {
  const num = (id, fallback) => {
    const v = parseFloat(document.getElementById(id).value);
    return Number.isFinite(v) && v >= 0 ? v : fallback;
  };
  return {
    feeShort: num("fee-short", DEFAULTS.feeShort),
    feeLong: num("fee-long", DEFAULTS.feeLong),
    feeThreshold: Math.max(1, Math.round(parseFloat(document.getElementById("fee-threshold").value) || DEFAULTS.feeThreshold)),
    u1Adbl: num("u1-adbl", DEFAULTS.u1Adbl),
    u1NonAdbl: num("u1-non-adbl", DEFAULTS.u1NonAdbl),
    u2Rate: num("u2-rate", DEFAULTS.u2Rate),
    u2Cap: num("u2-cap", DEFAULTS.u2Cap),
  };
}

function readMeds() {
  return [...document.querySelectorAll(".med-row")].map((row) => {
    const sig = row.querySelector(".med-sig").value.trim();
    const parsed = parseSig(sig);
    return {
    name: row.querySelector(".med-name").value.trim() || "Unnamed drug",
    sig,
    sigLabel: parsed ? parsed.label : "",
    quantity: parsed ? parsed.quantity : 0,
    // A drug picked from the Blue Cross lists shows no price input; its
    // base is list unit price × SIG quantity (kept in dataset.baseValue).
    // A hand-typed drug's price is typed in, as the full base price or as
    // a price per unit, per the Manual price entry toggle.
    base: row.dataset.fromDatabase === "1"
      ? parseFloat(row.dataset.baseValue) || 0
      : manualPriceMode === "unit"
        ? (parseFloat(row.querySelector(".med-base").value) || 0) * (parsed ? parsed.quantity : 0)
        : parseFloat(row.querySelector(".med-base").value) || 0,
    days: SIG_DAYS,
    // Pricing list is not a user input: it is set when a drug is picked
    // from the search (ADBL or ABCDPL). A hand-typed drug defaults to the
    // Drug Price List rate, assuming it is on neither list.
    kind: row.dataset.kind || "non-adbl",
    din: row.dataset.din || "",
    source: row.dataset.source || "",
    unit: row.dataset.unit || "",
    unitPrice: row.dataset.fromDatabase === "1"
      ? parseFloat(row.dataset.unitPrice) || null
      : manualPriceMode === "unit"
        ? parseFloat(row.querySelector(".med-base").value) || null
        : null,
    listPrice: parseFloat(row.dataset.listPrice) || null,
    lca: parseFloat(row.dataset.lca) || null,
    };
  });
}

// Show the SIG translation (or a hint) under each SIG input.
function updateSigNotes() {
  document.querySelectorAll(".med-row").forEach((row) => {
    const note = row.querySelector(".med-sig-note");
    const sig = row.querySelector(".med-sig").value.trim();
    const parsed = parseSig(sig);
    if (!sig) {
      note.textContent = "";
    } else if (parsed) {
      note.textContent = `${parsed.label} — ${formatSigNumber(parsed.quantity)} / month`;
      note.classList.remove("sig-unknown");
    } else {
      note.textContent = "Couldn't read that SIG — try qd, BID, TID, QID, q6h, every 6 hours, or a plain quantity like 30.";
      note.classList.add("sig-unknown");
    }
  });
}

function medRowTemplate(med) {
  const row = document.createElement("div");
  row.className = "med-row";
  row.innerHTML = `
    <label class="med-search">Drug — type to search the ADBL / ABCDPL
      <input class="med-name" type="text" autocomplete="off" placeholder="e.g. atorvastatin" value="">
      <div class="med-suggest" hidden></div>
    </label>
    <label>SIG — or quantity / month
      <input class="med-sig" type="text" autocomplete="off" placeholder="e.g. qd, BID, q6h, or 30" value="">
      <span class="med-sig-note" aria-live="polite"></span>
    </label>
    <label class="med-base-cell"><span class="med-base-label">${baseLabelText()}</span>
      <input class="med-base" type="number" min="0" step="any" placeholder="0.00" value="">
    </label>
    <button type="button" class="danger remove-med" aria-label="Remove medication">Remove</button>
    <div class="med-source" aria-live="polite"></div>`;
  // A fresh row is a hand-typed drug until something is picked from the
  // search, so it starts on the Drug Price List rate.
  row.dataset.kind = med?.kind || "non-adbl";
  if (med) {
    row.querySelector(".med-name").value = med.name || "";
    row.querySelector(".med-sig").value = med.sig ?? "";
    // Example bases are full costs; in per-unit mode show the unit price.
    const parsed = parseSig(med.sig);
    row.querySelector(".med-base").value =
      manualPriceMode === "unit" && parsed && parsed.quantity > 0 && med.base != null
        ? trimNumber(med.base / parsed.quantity)
        : med.base ?? "";
  }
  return row;
}

function autoBase(row) {
  // Only a picked drug has an auto base: list unit price × SIG quantity,
  // kept in dataset.baseValue (no price input is shown for a pick). A
  // hand-typed drug's price is whatever was typed; readMeds derives its
  // base from the toggle mode.
  if (row.dataset.fromDatabase !== "1") return;
  const unitPrice = parseFloat(row.dataset.unitPrice);
  const parsed = parseSig(row.querySelector(".med-sig").value);
  const qty = parsed ? parsed.quantity : NaN;
  row.dataset.baseValue =
    Number.isFinite(unitPrice) && Number.isFinite(qty) && qty > 0
      ? (unitPrice * qty).toFixed(2)
      : "";
}

// A drug picked from the ADBL / ABCDPL: hide the price input entirely —
// the base comes from the list, so there is nothing to show or edit.
function lockBasePrice(row) {
  row.dataset.fromDatabase = "1";
  row.classList.add("picked");
}

// Editing the drug name after a pick means it's a hand-typed drug again:
// bring the price input back (keeping the current price, as a full base
// cost or per unit per the toggle) and clear the database selection.
function unlockBasePrice(row) {
  const input = row.querySelector(".med-base");
  input.value = manualPriceMode === "unit"
    ? row.dataset.unitPrice || ""
    : row.dataset.baseValue || "";
  row.classList.remove("picked");
  row.dataset.fromDatabase = "";
  row.dataset.baseValue = "";
  row.dataset.selectedName = "";
  // Hand-typed again: back to the Drug Price List rate.
  row.dataset.kind = "non-adbl";
  row.dataset.din = "";
  row.dataset.source = "";
  row.dataset.unit = "";
  row.dataset.unitPrice = "";
  row.dataset.listPrice = "";
  row.dataset.lca = "";
  row.querySelector(".med-source").innerHTML = "";
}

function pickDrug(row, d) {
  const input = row.querySelector(".med-name");
  input.value = d.name;
  row.dataset.din = d.din;
  row.dataset.source = d.label;
  row.dataset.unit = d.unit || "";
  row.dataset.unitPrice = String(d.unitPrice);
  row.dataset.listPrice = String(d.price);
  row.dataset.lca = d.lca == null ? "" : String(d.lca);
  row.dataset.selectedName = d.name;
  lockBasePrice(row);
  row.dataset.kind = d.s === "A" ? "adbl" : "non-adbl";
  const priceBits = [`${money(d.unitPrice)} per ${d.unit || "unit"}`];
  if (d.lca != null && d.lca !== d.price) priceBits.push(`MAC ${money(d.lca)}`);
  if (d.lca != null && d.lca === d.price) priceBits.push("LCA price");
  row.querySelector(".med-source").innerHTML =
    `<span class="list-tag ${d.s === "A" ? "adbl" : "abcdpl"}">${d.label}</span> DIN ${escapeHtml(d.din)} · ${priceBits.join(" · ")}${d.mfr ? " · " + escapeHtml(d.mfr) : ""}${d.gen ? " · " + escapeHtml(d.gen) : ""}`;
  hideSuggest(row);
  autoBase(row);
  render();
}

function hideSuggest(row) {
  const box = row.querySelector(".med-suggest");
  box.hidden = true;
  box.innerHTML = "";
  row.dataset.suggestActive = "";
}

function showSuggest(row, matches, loading) {
  const box = row.querySelector(".med-suggest");
  box.innerHTML = "";
  if (loading) {
    box.innerHTML = `<div class="loading">Loading drug lists…</div>`;
  } else if (matches.length === 0) {
    box.innerHTML = `<div class="loading">No match in the ADBL or ABCDPL — you can still type the drug and base price in by hand.</div>`;
  } else {
    matches.forEach((d, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.index = String(i);
      // Green for ADBL, blue for ABCDPL; bold when the list price IS the LCA price.
      b.className = d.s === "A" ? "src-adbl" : "src-abcdpl";
      if (d.s === "A" && d.lca != null && d.lca === d.price) b.classList.add("lca-match");
      const priceBits = `${money(d.unitPrice)} per ${d.unit || "unit"}`;
      const lcaBits = d.lca != null && d.lca !== d.price ? ` (MAC ${money(d.lca)})` : "";
      const lcaTag = d.s === "A" && d.lca != null && d.lca === d.price ? " · LCA" : "";
      b.innerHTML = `<strong>${escapeHtml(d.name)}</strong><br>` +
        `<span class="src"><span class="list-tag ${d.s === "A" ? "adbl" : "abcdpl"}">${d.label}</span> DIN ${escapeHtml(d.din)} · ${priceBits}${lcaBits}${lcaTag}${d.mfr ? " · " + escapeHtml(d.mfr) : ""}${d.gen ? " · " + escapeHtml(d.gen) : ""}</span>`;
      b.addEventListener("mousedown", (e) => {
        e.preventDefault();
        pickDrug(row, d);
      });
      box.appendChild(b);
    });
  }
  box.hidden = false;
}

async function updateSuggest(row) {
  const input = row.querySelector(".med-name");
  const q = input.value.trim();
  if (q.length < 2) {
    hideSuggest(row);
    return;
  }
  showSuggest(row, [], true);
  try {
    const drugs = await loadDrugs();
    if (input.value.trim() !== q) return; // user kept typing
    showSuggest(row, searchDrugs(q, drugs));
  } catch {
    showSuggest(row, [], false);
  }
}

function render() {
  const s = readSettings();
  document.getElementById("threshold-label").textContent = s.feeThreshold;
  document.getElementById("threshold-label-2").textContent = s.feeThreshold;

  updateSigNotes();
  const meds = readMeds();
  const body = document.getElementById("results-body");
  const foot = document.getElementById("results-foot");
  body.innerHTML = "";
  foot.innerHTML = "";

  const valid = meds.filter((m) => m.base > 0 && m.quantity > 0);
  document.getElementById("empty-note").hidden = valid.length > 0;
  document.getElementById("summary").hidden = valid.length === 0;

  let tBase = 0, tU1 = 0, tDrug = 0, tU2 = 0, tFee = 0, tTotal = 0, tPerDay = 0;
  for (const m of valid) {
    const r = calcRow(m.base, m.days, m.kind, s);
    tBase += m.base; tU1 += r.upcharge1; tDrug += r.drugCost;
    tU2 += r.upcharge2; tFee += r.fee; tTotal += r.total; tPerDay += r.perDay;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(m.name)}</td>
      <td class="num">${money(m.base)}</td>
      <td class="num">${money(r.upcharge1)}</td>
      <td class="num">${money(r.drugCost)}</td>
      <td class="num">${money(r.upcharge2)}${r.capped ? " *" : ""}</td>
      <td class="num">${money(r.fee)}</td>
      <td class="num"><strong>${money(r.total)}</strong></td>
      <td class="num">${money(r.perDay)}</td>`;
    body.appendChild(tr);
  }
  if (valid.length > 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>Total</td>
      <td class="num">${money(tBase)}</td>
      <td class="num">${money(tU1)}</td>
      <td class="num">${money(tDrug)}</td>
      <td class="num">${money(tU2)}</td>
      <td class="num">${money(tFee)}</td>
      <td class="num">${money(tTotal)}</td>
      <td class="num">${money(tPerDay)}</td>`;
    foot.appendChild(tr);
    document.getElementById("sum-count").textContent = valid.length;
    document.getElementById("sum-total").textContent = money(tTotal);
    document.getElementById("sum-fees").textContent = money(tFee);
    document.getElementById("sum-upcharges").textContent = money(tU1 + tU2);
  }
  updateSummaryDuration(valid, tPerDay);
  renderPrint(valid, s);
}

function formatDuration(days) {
  if (days === 7) return "1 week (7 days)";
  if (days === 30) return "1 month (30 days)";
  if (days === 90) return "3 months (90 days)";
  if (days === 180) return "6 months (180 days)";
  if (days === 365) return "1 year (365 days)";
  return `${days} days`;
}

// Duration options: standard ones around the 30-day month each SIG gives.
// The total shown is the regimen's daily cost × the chosen duration.
function updateSummaryDuration(valid, tPerDay) {
  const select = document.getElementById("summary-duration");
  const previous = select.value;
  const entered = [...new Set(valid.map((m) => m.days).filter((d) => d > 0))];
  const days = [...new Set([...entered, 7, 30, 90])].sort((a, b) => a - b);
  select.innerHTML = "";
  for (const d of days) {
    const opt = document.createElement("option");
    opt.value = String(d);
    opt.textContent = formatDuration(d);
    select.appendChild(opt);
  }
  // Keep the user's choice when it is still offered; otherwise default to
  // the 30-day month each SIG gives.
  if (days.includes(Number(previous))) {
    select.value = previous;
  } else {
    select.value = String(entered[0] || 30);
  }
  const chosen = Number(select.value);
  document.getElementById("sum-period-total").textContent = money(tPerDay * chosen);
}

// The printout mimics the patient handout template: medication name, the
// quantity for a 30-day supply, and the 30-day cost per drug, with a total.
// Every medication is estimated as a 30-day supply, from its SIG.
const PRINT_DAYS = 30;

// Round a scaled quantity to 2 decimals and trim trailing zeros.
function formatQty30(qty) {
  const n = Math.round(qty * 100) / 100;
  return String(n);
}

// Human-readable unit of issue for the printout ("30 tablets", "60 mL").
// Only the common ADBL/ABCDPL unit codes are mapped; anything else prints
// as a bare number. The quantity is the SIG translator's monthly quantity.
function formatQuantity(qty, unit) {
  const words = { TAB: "tablet", CAP: "capsule", VIAL: "vial", SYR: "syringe", NDL: "needle", PTH: "patch", SUP: "suppository" };
  const noPlural = { ML: "mL", G: "g", MG: "mg", L: "L" };
  const q = formatQty30(qty);
  if (unit in noPlural) return `${q} ${noPlural[unit]}`;
  if (unit in words) {
    const w = words[unit];
    return `${q} ${qty === 1 ? w : w + "s"}`;
  }
  return q;
}

function renderPrint(valid, s) {
  const now = new Date();
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  document.getElementById("print-date").textContent =
    `Date: ${now.getDate()} ${months[now.getMonth()]}, ${now.getFullYear()}`;

  // The ** caveat describes the standard method — unless any rate setting
  // in "How it's calculated" has been changed from the Alberta defaults,
  // in which case it flags the deviation instead of describing a method
  // that was not used.
  const deviated = Object.keys(DEFAULTS).some(
    (k) => Math.abs(s[k] - DEFAULTS[k]) > 1e-9
  );
  document.getElementById("print-method").textContent = deviated
    ? "**Price calculation settings deviated from Albertan standards. Please contact the issuing pharmacist for more information regarding the method of calculation."
    : "**Cost estimated by medication unit base prices as described in the Alberta Blue Cross Drug Benefit List and Alberta Blue Cross Drug Price List as applicable plus upcharge #1, upcharge #2, and a dispensing fee as per the Alberta Blue Cross Pharmaceutical Services Provider Agreement.";

  const body = document.getElementById("print-body");
  const foot = document.getElementById("print-foot");
  body.innerHTML = "";
  foot.innerHTML = "";
  let total30 = 0;
  for (const m of valid) {
    // The SIG already gives a 30-day quantity, so this is the monthly fill.
    const qty30 = m.quantity > 0 ? (m.quantity * PRINT_DAYS) / m.days : 0;
    const base30 = m.unitPrice != null && m.quantity > 0
      ? m.unitPrice * qty30
      : (m.base * PRINT_DAYS) / m.days;
    const r = calcRow(base30, PRINT_DAYS, m.kind, s);
    total30 += r.total;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(m.name)}</td>
      <td>${m.quantity > 0 ? escapeHtml(formatQuantity(qty30, m.unit)) : "—"}</td>
      <td class="num">${r.total.toFixed(2)}</td>`;
    body.appendChild(tr);
  }
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td colspan="2" class="print-total-label">TOTAL</td>
    <td class="num">${total30.toFixed(2)}</td>`;
  foot.appendChild(tr);
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function toCSV() {
  const s = readSettings();
  const meds = readMeds().filter((m) => m.base > 0 && m.quantity > 0);
  const lines = [["Drug", "DIN", "Source", "SIG", "SIG translation", "Quantity per month", "Unit", "Days supply", "Unit price", "MAC price", "Base price", "Upcharge 1", "Drug cost", "Upcharge 2", "Dispensing fee", "Total per fill", "Cost per day"].join(",")];
  for (const m of meds) {
    const r = calcRow(m.base, m.days, m.kind, s);
    const row = [m.name, m.din, m.source, m.sig, m.sigLabel, m.quantity, m.unit, m.days, m.unitPrice, m.lca, m.base, r.upcharge1, r.drugCost, r.upcharge2, r.fee, r.total, r.perDay]
      .map((v) => (typeof v === "string" ? `"${v.replace(/"/g, '""')}"` : (v == null ? "" : Number(v).toFixed(2))));
    lines.push(row.join(","));
  }
  return lines.join("\n");
}

document.getElementById("med-list").addEventListener("input", (e) => {
  const row = e.target.closest(".med-row");
  if (!row) return;
  if (e.target.classList.contains("med-sig")) autoBase(row);
  if (e.target.classList.contains("med-base")) {
    // Typing a price supersedes any value stashed by a mode toggle.
    delete row.dataset.stashBase;
    delete row.dataset.stashUnit;
  }
  if (e.target.classList.contains("med-name")) {
    if (row.dataset.fromDatabase === "1" && e.target.value !== row.dataset.selectedName) {
      unlockBasePrice(row);
    }
    updateSuggest(row);
  }
  render();
});
document.getElementById("med-list").addEventListener("focusin", (e) => {
  if (e.target.classList.contains("med-name")) {
    loadDrugs().catch(() => {});
    if (e.target.value.trim().length >= 2) updateSuggest(e.target.closest(".med-row"));
  }
});
document.getElementById("med-list").addEventListener("focusout", (e) => {
  const row = e.target.closest(".med-row");
  if (row && e.target.classList.contains("med-name")) {
    setTimeout(() => hideSuggest(row), 150);
  }
});
document.getElementById("med-list").addEventListener("keydown", (e) => {
  if (!e.target.classList.contains("med-name")) return;
  const row = e.target.closest(".med-row");
  const box = row.querySelector(".med-suggest");
  const buttons = [...box.querySelectorAll("button")];
  if (e.key === "Escape") {
    hideSuggest(row);
    return;
  }
  if (buttons.length === 0) return;
  let active = parseInt(row.dataset.suggestActive || "-1", 10);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    active = e.key === "ArrowDown"
      ? (active + 1) % buttons.length
      : (active - 1 + buttons.length) % buttons.length;
    row.dataset.suggestActive = String(active);
    buttons.forEach((b, i) => b.classList.toggle("active", i === active));
  } else if (e.key === "Enter" && active >= 0 && buttons[active]) {
    e.preventDefault();
    buttons[active].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  }
});
document.getElementById("med-list").addEventListener("change", render);
document.getElementById("med-list").addEventListener("click", (e) => {
  if (e.target.classList.contains("remove-med")) {
    e.target.closest(".med-row").remove();
    render();
  }
});
document.querySelectorAll(".settings-grid input").forEach((el) => el.addEventListener("input", render));

// Manual price entry toggle: full base price vs price per unit. Switching
// converts each hand-typed row's typed price so the cost stays the same.
// Without a SIG quantity there is nothing to convert with, so the typed
// value is stashed for its mode and restored when toggling back, rather
// than silently reinterpreted as the other kind of price.
function setManualPriceMode(mode) {
  if (mode === manualPriceMode) return;
  manualPriceMode = mode;
  document.getElementById("price-mode-base").setAttribute("aria-pressed", String(mode === "base"));
  document.getElementById("price-mode-unit").setAttribute("aria-pressed", String(mode === "unit"));
  document.querySelectorAll(".med-row").forEach((row) => {
    row.querySelector(".med-base-label").textContent = baseLabelText();
    if (row.dataset.fromDatabase === "1") return; // picked: no price input
    const input = row.querySelector(".med-base");
    const value = parseFloat(input.value);
    const parsed = parseSig(row.querySelector(".med-sig").value);
    const qty = parsed ? parsed.quantity : 0;
    if (Number.isFinite(value) && qty > 0) {
      input.value = mode === "unit" ? trimNumber(value / qty) : (value * qty).toFixed(2);
    } else {
      if (Number.isFinite(value)) {
        if (mode === "unit") row.dataset.stashBase = input.value;
        else row.dataset.stashUnit = input.value;
      }
      input.value = (mode === "base" ? row.dataset.stashBase : row.dataset.stashUnit) || "";
    }
  });
  render();
}
document.getElementById("price-mode-base").addEventListener("click", () => setManualPriceMode("base"));
document.getElementById("price-mode-unit").addEventListener("click", () => setManualPriceMode("unit"));

document.getElementById("add-med").addEventListener("click", () => {
  document.getElementById("med-list").appendChild(medRowTemplate());
  render();
});
document.getElementById("load-examples").addEventListener("click", () => {
  const list = document.getElementById("med-list");
  list.innerHTML = "";
  EXAMPLES.forEach((m) => list.appendChild(medRowTemplate(m)));
  render();
});
document.getElementById("clear-all").addEventListener("click", () => {
  document.getElementById("med-list").innerHTML = "";
  document.getElementById("med-list").appendChild(medRowTemplate());
  render();
});
document.getElementById("reset-rates").addEventListener("click", () => {
  document.getElementById("fee-short").value = DEFAULTS.feeShort.toFixed(2);
  document.getElementById("fee-long").value = DEFAULTS.feeLong.toFixed(2);
  document.getElementById("fee-threshold").value = DEFAULTS.feeThreshold;
  document.getElementById("u1-adbl").value = DEFAULTS.u1Adbl;
  document.getElementById("u1-non-adbl").value = DEFAULTS.u1NonAdbl;
  document.getElementById("u2-rate").value = DEFAULTS.u2Rate;
  document.getElementById("u2-cap").value = DEFAULTS.u2Cap;
  render();
});
document.getElementById("download-csv").addEventListener("click", () => {
  const blob = new Blob([toCSV()], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "alberta-prescription-costs.csv";
  a.click();
  URL.revokeObjectURL(a.href);
});
document.getElementById("summary-duration").addEventListener("change", render);
document.getElementById("print-summary").addEventListener("click", () => {
  render();
  window.print();
});
window.addEventListener("beforeprint", render);
document.getElementById("copy-summary").addEventListener("click", async () => {
  const note = document.getElementById("copy-note");
  try {
    await navigator.clipboard.writeText(
      `Alberta pharmacy estimate — total ${document.getElementById("sum-total").textContent} ` +
      `for ${document.getElementById("sum-count").textContent} medication(s), ` +
      `${document.getElementById("sum-period-total").textContent} over ` +
      `${document.getElementById("summary-duration").selectedOptions[0].textContent}.`);
    note.textContent = "Summary copied.";
  } catch {
    note.textContent = "Copy didn’t work in this browser — use Download CSV instead.";
  }
});

// Start with one blank row; the user adds more with "Add a medication".
document.getElementById("med-list").appendChild(medRowTemplate());
render();
