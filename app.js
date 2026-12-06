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
  { name: "Example — atorvastatin 20 mg", quantity: "30 tablets", base: 24.50, days: 30, kind: "adbl" },
  { name: "Example — sitagliptin 100 mg", quantity: "90 tablets", base: 86.00, days: 90, kind: "adbl" },
  { name: "Example — non-ADBL drug", quantity: "30 tablets", base: 12.10, days: 30, kind: "non-adbl" },
];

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
    quantity: row.querySelector(".med-quantity").value.trim(),
    base: parseFloat(row.querySelector(".med-base").value) || 0,
    days: Math.max(0, Math.round(parseFloat(row.querySelector(".med-days").value) || 0)),
    kind: row.querySelector(".med-kind").value,
  }));
}

function medRowTemplate(med) {
  const row = document.createElement("div");
  row.className = "med-row";
  row.innerHTML = `
    <label>Drug name
      <input class="med-name" type="text" placeholder="e.g. atorvastatin 20 mg" value="">
    </label>
    <label>Quantity
      <input class="med-quantity" type="text" placeholder="e.g. 90 tablets" value="">
    </label>
    <label>Base price ($)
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
    <button type="button" class="danger remove-med" aria-label="Remove medication">Remove</button>`;
  if (med) {
    row.querySelector(".med-name").value = med.name || "";
    row.querySelector(".med-quantity").value = med.quantity || "";
    row.querySelector(".med-base").value = med.base ?? "";
    row.querySelector(".med-days").value = med.days ?? "";
    row.querySelector(".med-kind").value = med.kind || "adbl";
  }
  return row;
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
    document.getElementById("sum-per-day").textContent = money(tPerDay) + " / day";
  }
  renderPrint(valid, s, { tBase, tU1, tDrug, tU2, tFee, tTotal, tPerDay });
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
      <td>${escapeHtml(m.quantity || "—")}</td>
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
    p.textContent =
      `${m.name}: ${money(m.base)} base × ${u1Rate}% upcharge 1 = ${money(r.upcharge1)}, ` +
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
  document.getElementById("print-totals").textContent =
    `Grand total for ${valid.length} medication(s): ${money(t.tTotal)} ` +
    `(base prices ${money(t.tBase)} + upcharges ${money(t.tU1 + t.tU2)} + dispensing fees ${money(t.tFee)}). ` +
    `Daily cost of this regimen: ${money(t.tPerDay)} per day.`;
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function toCSV() {
  const s = readSettings();
  const meds = readMeds().filter((m) => m.base > 0 && m.days > 0);
  const lines = [["Drug", "Quantity", "Days supply", "Base price", "Upcharge 1", "Drug cost", "Upcharge 2", "Dispensing fee", "Total per fill", "Cost per day"].join(",")];
  for (const m of meds) {
    const r = calcRow(m.base, m.days, m.kind, s);
    const row = [m.name, m.quantity, m.days, m.base, r.upcharge1, r.drugCost, r.upcharge2, r.fee, r.total, r.perDay]
      .map((v) => (typeof v === "string" ? `"${v.replace(/"/g, '""')}"` : Number(v).toFixed(2)));
    lines.push(row.join(","));
  }
  return lines.join("\n");
}

document.getElementById("med-list").addEventListener("input", render);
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
      `${document.getElementById("sum-per-day").textContent}.`);
    note.textContent = "Summary copied.";
  } catch {
    note.textContent = "Copy didn’t work in this browser — use Download CSV instead.";
  }
});

// Start with two blank rows.
document.getElementById("med-list").appendChild(medRowTemplate());
document.getElementById("med-list").appendChild(medRowTemplate());
render();
