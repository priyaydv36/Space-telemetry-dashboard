const METRICS = {
  temperature: ["Temperature", "°C", "#ffd166"],
  voltage: ["Voltage", "V", "#6ecbff"],
  battery: ["Battery", "%", "#5fd6a4"],
};
const $ = id => document.getElementById(id);
const time = ts => new Date(ts).toLocaleTimeString();
const charts = {};
let limits, filled = false;
Chart.defaults.color = "#b9c4e4";

for (const [key, [name, unit, color]] of Object.entries(METRICS)) {
  $("channels").insertAdjacentHTML("beforeend",
    `<div class="channel" id="${key}"><div>${name}<output>–</output></div>
     <div class="chart"><canvas aria-label="${name} graph"></canvas></div></div>`);
  $("fields").insertAdjacentHTML("beforeend",
    `<fieldset><legend>${name} (${unit})</legend>
     <label>Min <input type="number" step="any" name="${key}-low" required></label>
     <label>Max <input type="number" step="any" name="${key}-high" required></label></fieldset>`);
  const line = (label, c, dash) => ({label, data: [], borderColor: c, borderDash: dash, pointRadius: 0, borderWidth: 2});
  charts[key] = new Chart(document.querySelector(`#${key} canvas`), {
    type: "line",
    data: {labels: [], datasets: [line(name, color), line("Min", "#ff6b6b", [5, 5]), line("Max", "#ff6b6b", [5, 5])]},
    options: {maintainAspectRatio: false, animation: false, plugins: {legend: {display: false}},
      scales: {x: {ticks: {maxTicksLimit: 6}}, y: {grid: {color: "#2a3b6c"}}}},
  });
}

const outside = (key, v) => v < limits[key].low || v > limits[key].high;

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

async function refresh() {
  try {
    const data = await getJSON("/api/latest");
    limits = data.limits;
    if (!filled) {
      for (const k in METRICS) for (const side of ["low", "high"])
        $("limits").elements[`${k}-${side}`].value = limits[k][side];
      filled = true;
    }
    const rows = data.readings, last = rows.at(-1);
    if (last) {
      const warnings = [];
      for (const [key, [name, unit]] of Object.entries(METRICS)) {
        const chart = charts[key], value = last[key], bad = outside(key, value);
        chart.data.labels = rows.map(r => time(r.ts));
        chart.data.datasets[0].data = rows.map(r => r[key]);
        chart.data.datasets[1].data = rows.map(() => limits[key].low);
        chart.data.datasets[2].data = rows.map(() => limits[key].high);
        chart.update();
        $(key).classList.toggle("bad", bad);
        $(key).querySelector("output").textContent = `${value.toFixed(1)} ${unit}`;
        if (bad) warnings.push(`${name} ${value < limits[key].low ? "below minimum" : "above maximum"} (${value} ${unit})`);
      }
      $("alert").textContent = warnings.length ? "Warning: " + warnings.join("; ") : "All readings are within limits";
      $("alert").className = warnings.length ? "bad" : "";
      const stale = Date.now() - new Date(last.ts) > 10000;
      $("link").textContent = (stale ? "Data is stale, last reading " : "Last reading ") + time(last.ts);
      await loadHistory();
    }
  } catch {
    $("link").textContent = "Can’t reach the server. Check that app.py is running.";
  }
  setTimeout(refresh, 3000);
}

async function loadHistory() {
  if (!limits) return;
  const params = `minutes=${$("minutes").value}&alerts=${$("only").checked ? 1 : 0}`;
  $("export").href = "/export.csv?" + params;
  const rows = await getJSON("/api/history?" + params);
  $("rows").innerHTML = rows.map(r => `<tr><td>${new Date(r.ts).toLocaleString()}</td>` +
    Object.keys(METRICS).map(k => `<td class="${outside(k, r[k]) ? "bad" : ""}">${r[k].toFixed(2)}</td>`).join("") +
    "</tr>").join("") || '<tr><td colspan="4">No matching readings</td></tr>';
}

$("minutes").onchange = $("only").onchange = loadHistory;
$("limits").onsubmit = async e => {
  e.preventDefault();
  const body = {};
  for (const k in METRICS) body[k] = {low: e.target.elements[`${k}-low`].value, high: e.target.elements[`${k}-high`].value};
  try {
    const res = await fetch("/api/limits", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
    $("saved").textContent = res.ok ? "Limits saved" : (await res.json()).error;
  } catch {
    $("saved").textContent = "Limits not saved. Check that the server is running.";
  }
};
refresh();
