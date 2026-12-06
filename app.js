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
  { name: "Example — atorvastatin 20 mg", quantity: 30, base: 24.50, days: 30, kind: "adbl" },
  { name: "Example — sitagliptin 100 mg", quantity: 90, base: 86.00, days: 90, kind: "adbl" },
  { name: "Example — non-ADBL drug", quantity: 30, base: 12.10, days: 30, kind: "non-adbl" },
];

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
  return [...document.querySelectorAll(".med-row")].map((row) => ({
    name: row.querySelector(".med-name").value.trim() || "Unnamed drug",
    quantity: parseFloat(row.querySelector(".med-quantity").value) || 0,
    base: parseFloat(row.querySelector(".med-base").value) || 0,
    days: Math.max(0, Math.round(parseFloat(row.querySelector(".med-days").value) || 0)),
    kind: row.querySelector(".med-kind").value,
    din: row.dataset.din || "",
    source: row.dataset.source || "",
    unit: row.dataset.unit || "",
    unitPrice: parseFloat(row.dataset.unitPrice) || null,
    listPrice: parseFloat(row.dataset.listPrice) || null,
    lca: parseFloat(row.dataset.lca) || null,
  }));
}

function medRowTemplate(med) {
  const row = document.createElement("div");
  row.className = "med-row";
  row.innerHTML = `
    <label class="med-search">Drug — type to search the ADBL / ABCDPL
      <input class="med-name" type="text" autocomplete="off" placeholder="e.g. atorvastatin" value="">
      <div class="med-suggest" hidden></div>
    </label>
    <label>Quantity (units)
      <input class="med-quantity" type="number" min="0" step="any" placeholder="e.g. 90" value="">
    </label>
    <label>Base price ($) — auto
      <input class="med-base" type="number" min="0" step="0.01" placeholder="0.00" value="">
    </label>
    <label>Days supply
      <input class="med-days" type="number" min="1" step="1" placeholder="30" value="">
    </label>
    <label>Pricing list
      <select class="med-kind">
        <option value="adbl">ADBL — upcharge 1 is 3%</option>
        <option value="non-adbl">Non-ADBL — upcharge 1 is 7.5%</option>
      </select>
    </label>
    <button type="button" class="danger remove-med" aria-label="Remove medication">Remove</button>
    <div class="med-source" aria-live="polite"></div>`;
  if (med) {
    row.querySelector(".med-name").value = med.name || "";
    row.querySelector(".med-quantity").value = med.quantity ?? "";
    row.querySelector(".med-base").value = med.base ?? "";
    row.querySelector(".med-days").value = med.days ?? "";
    row.querySelector(".med-kind").value = med.kind || "adbl";
  }
  return row;
}

function autoBase(row) {
  const unitPrice = parseFloat(row.dataset.unitPrice);
  const qty = parseFloat(row.querySelector(".med-quantity").value);
  if (!Number.isFinite(unitPrice) || !Number.isFinite(qty) || qty <= 0) return;
  if (row.dataset.baseOverride === "1") return;
  row.querySelector(".med-base").value = (unitPrice * qty).toFixed(2);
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
  row.dataset.baseOverride = "";
  row.querySelector(".med-kind").value = d.s === "A" ? "adbl" : "non-adbl";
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

  const meds = readMeds();
  const body = document.getElementById("results-body");
  const foot = document.getElementById("results-foot");
  body.innerHTML = "";
  foot.innerHTML = "";

  const valid = meds.filter((m) => m.base > 0 && m.days > 0);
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
  renderPrint(valid, s, { tBase, tU1, tDrug, tU2, tFee, tTotal, tPerDay });
}

function formatDuration(days) {
  if (days === 7) return "1 week (7 days)";
  if (days === 30) return "1 month (30 days)";
  if (days === 90) return "3 months (90 days)";
  if (days === 180) return "6 months (180 days)";
  if (days === 365) return "1 year (365 days)";
  return `${days} days`;
}

// Duration options come from the days supplies entered, plus standard ones.
// The total shown is the regimen's daily cost × the chosen duration.
function updateSummaryDuration(valid, tPerDay) {
  const select = document.getElementById("summary-duration");
  const previous = select.value;
  const entered = [...new Set(valid.map((m) => m.days).filter((d) => d > 0))];
  const days = [...new Set([...entered, 7, 30, 90, 180, 365])].sort((a, b) => a - b);
  select.innerHTML = "";
  for (const d of days) {
    const opt = document.createElement("option");
    opt.value = String(d);
    opt.textContent = formatDuration(d);
    select.appendChild(opt);
  }
  // Keep the user's choice when it is still offered; otherwise default to
  // the first days supply entered, or 30 days.
  if (days.includes(Number(previous))) {
    select.value = previous;
  } else {
    select.value = String(entered[0] || 30);
  }
  const chosen = Number(select.value);
  document.getElementById("sum-period-total").textContent = money(tPerDay * chosen);
}

function renderPrint(valid, s, t) {
  const date = new Date().toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
  document.getElementById("print-meta").textContent =
    `Printed ${date} · Alberta Pharmacy Funding Framework, effective October 1, 2026 (in effect to March 31, 2029) · Rough estimate — not a quote or billing advice.`;
  document.getElementById("print-rates").textContent =
    `Rates used: dispensing fee ${money(s.feeShort)} for a days supply under ${s.feeThreshold} days, ${money(s.feeLong)} for ${s.feeThreshold} days or more; ` +
    `upcharge 1 ${s.u1Adbl}% (ADBL-listed) / ${s.u1NonAdbl}% (non-ADBL); upcharge 2 ${s.u2Rate}% of drug cost, capped at ${money(s.u2Cap)} per fill.`;

  const body = document.getElementById("print-body");
  const foot = document.getElementById("print-foot");
  const workings = document.getElementById("print-workings");
  body.innerHTML = "";
  foot.innerHTML = "";
  workings.innerHTML = "";
  if (valid.length === 0) {
    document.getElementById("print-totals").textContent = "No medications entered.";
    return;
  }
  for (const m of valid) {
    const r = calcRow(m.base, m.days, m.kind, s);
    const u1Rate = m.kind === "non-adbl" ? s.u1NonAdbl : s.u1Adbl;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(m.name)}</td>
      <td>${m.quantity > 0 ? escapeHtml(String(m.quantity) + (m.unit ? " " + m.unit : "")) : "—"}</td>
      <td class="num">${m.days}</td>
      <td class="num">${money(m.base)}</td>
      <td class="num">${money(r.upcharge1)}</td>
      <td class="num">${money(r.drugCost)}</td>
      <td class="num">${money(r.upcharge2)}${r.capped ? " *" : ""}</td>
      <td class="num">${money(r.fee)}</td>
      <td class="num"><strong>${money(r.total)}</strong></td>
      <td class="num">${money(r.perDay)}</td>`;
    body.appendChild(tr);
    const p = document.createElement("p");
    const baseBits = m.unitPrice != null && m.quantity > 0
      ? `Base price ${money(m.base)} = ${m.quantity} × ${money(m.unitPrice)} per ${m.unit || "unit"}` +
        (m.lca != null && m.lca !== m.listPrice ? ` (list price; MAC price ${money(m.lca)})` : "") +
        (m.source ? ` (${m.source}${m.din ? ", DIN " + m.din : ""}). ` : ". ")
      : "";
    p.textContent =
      `${m.name}: ${baseBits}${money(m.base)} base × ${u1Rate}% upcharge 1 = ${money(r.upcharge1)}, ` +
      `so drug cost is ${money(m.base)} + ${money(r.upcharge1)} = ${money(r.drugCost)}; ` +
      `upcharge 2 is ${s.u2Rate}% × ${money(r.drugCost)} = ${money(r.upcharge2)}${r.capped ? " (capped at " + money(s.u2Cap) + ")" : ""}; ` +
      `dispensing fee is ${money(r.fee)} (${m.days} days ${m.days >= s.feeThreshold ? "≥" : "<"} ${s.feeThreshold}); ` +
      `total per fill is ${money(r.drugCost)} + ${money(r.upcharge2)} + ${money(r.fee)} = ${money(r.total)}, ` +
      `or ${money(r.perDay)} per day (${money(r.total)} ÷ ${m.days} days).`;
    workings.appendChild(p);
  }
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td colspan="3"><strong>Grand total</strong></td>
    <td class="num"><strong>${money(t.tBase)}</strong></td>
    <td class="num"><strong>${money(t.tU1)}</strong></td>
    <td class="num"><strong>${money(t.tDrug)}</strong></td>
    <td class="num"><strong>${money(t.tU2)}</strong></td>
    <td class="num"><strong>${money(t.tFee)}</strong></td>
    <td class="num"><strong>${money(t.tTotal)}</strong></td>
    <td class="num"><strong>${money(t.tPerDay)}</strong></td>`;
  foot.appendChild(tr);
  const duration = Number(document.getElementById("summary-duration").value || 30);
  document.getElementById("print-totals").textContent =
    `Grand total for ${valid.length} medication(s): ${money(t.tTotal)} ` +
    `(base prices ${money(t.tBase)} + upcharges ${money(t.tU1 + t.tU2)} + dispensing fees ${money(t.tFee)}). ` +
    `Daily cost of this regimen: ${money(t.tPerDay)} per day; ` +
    `cost over ${formatDuration(duration)}: ${money(t.tPerDay * duration)} (daily cost × ${duration} days, assuming steady refills).`;
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function toCSV() {
  const s = readSettings();
  const meds = readMeds().filter((m) => m.base > 0 && m.days > 0);
  const lines = [["Drug", "DIN", "Source", "Quantity", "Unit", "Days supply", "Unit price", "MAC price", "Base price", "Upcharge 1", "Drug cost", "Upcharge 2", "Dispensing fee", "Total per fill", "Cost per day"].join(",")];
  for (const m of meds) {
    const r = calcRow(m.base, m.days, m.kind, s);
    const row = [m.name, m.din, m.source, m.quantity, m.unit, m.days, m.unitPrice, m.lca, m.base, r.upcharge1, r.drugCost, r.upcharge2, r.fee, r.total, r.perDay]
      .map((v) => (typeof v === "string" ? `"${v.replace(/"/g, '""')}"` : (v == null ? "" : Number(v).toFixed(2))));
    lines.push(row.join(","));
  }
  return lines.join("\n");
}

document.getElementById("med-list").addEventListener("input", (e) => {
  const row = e.target.closest(".med-row");
  if (!row) return;
  if (e.target.classList.contains("med-quantity")) autoBase(row);
  if (e.target.classList.contains("med-base")) row.dataset.baseOverride = "1";
  if (e.target.classList.contains("med-name")) updateSuggest(row);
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
