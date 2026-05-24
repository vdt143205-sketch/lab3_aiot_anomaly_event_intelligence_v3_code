// ===== AIoT Anomaly Detection Dashboard — App Logic =====

(function () {
  "use strict";

  // --- DOM refs ---
  const $ = (id) => document.getElementById(id);
  const apiInput = $("api-url-input");
  const btnConnect = $("btn-connect");
  const btnDetect = $("btn-detect");
  const btnSample = $("btn-load-sample");
  const btnRefresh = $("btn-refresh-model");
  const btnClear = $("btn-clear-history");
  const connStatus = $("connection-status");
  const textarea = $("telemetry-input");
  const dataCount = $("data-count");
  const resultSection = $("result-section");
  const toastContainer = $("toast-container");
  const chartLine = $("chart-score-line");
  const chartSegments = $("chart-segments");
  const chartPoints = $("chart-points");
  const chartEmpty = $("chart-empty");
  const chartCount = $("chart-count");
  const chartThresholdLine = $("chart-threshold-line");
  const chartThresholdLabel = $("chart-threshold-label");

  let detectionHistory = [];
  let modelThreshold = 0.6091;

  // --- Helpers ---
  function getBase() { return apiInput.value.replace(/\/+$/, ""); }

  function toast(msg, type = "info") {
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.textContent = msg;
    toastContainer.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  function setConnection(state, text) {
    connStatus.className = "connection-status " + state;
    connStatus.querySelector(".status-text").textContent = text;
  }

  function severityBadge(s) {
    const cls = { LOW: "badge-low", MEDIUM: "badge-medium", HIGH: "badge-high" }[s] || "";
    return `<span class="badge ${cls}">${s}</span>`;
  }

  function setChartThreshold(threshold) {
    modelThreshold = Number.isFinite(Number(threshold)) ? Number(threshold) : modelThreshold;
    const y = 158 - Math.max(0, Math.min(1, modelThreshold)) * 134;
    chartThresholdLine.setAttribute("y1", y.toFixed(2));
    chartThresholdLine.setAttribute("y2", y.toFixed(2));
    chartThresholdLabel.setAttribute("y", Math.max(18, y - 6).toFixed(2));
    chartThresholdLabel.textContent = `threshold ${modelThreshold.toFixed(4)}`;
  }

  function renderScoreChart() {
    const points = detectionHistory.slice().reverse();
    const left = 42;
    const right = 334;
    const bottom = 158;
    const height = 134;
    const width = right - left;

    chartCount.textContent = `${points.length} point${points.length !== 1 ? "s" : ""}`;
    chartEmpty.style.display = points.length ? "none" : "flex";

    if (!points.length) {
      chartLine.setAttribute("points", "");
      chartSegments.innerHTML = "";
      chartPoints.innerHTML = "";
      setChartThreshold(modelThreshold);
      return;
    }

    const coords = points.map((item, index) => {
      const score = Math.max(0, Math.min(1, Number(item.mo.anomaly_score) || 0));
      const x = points.length === 1 ? left + width / 2 : left + (index / (points.length - 1)) * width;
      const y = bottom - score * height;
      return { x, y, score, item };
    });

    chartLine.setAttribute("points", coords.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" "));
    chartLine.setAttribute("stroke", "#7dd3fc");
    chartLine.setAttribute("stroke-width", "3");
    chartSegments.innerHTML = coords.slice(1).map((p, index) => {
      const prev = coords[index];
      return `<line x1="${prev.x.toFixed(2)}" y1="${prev.y.toFixed(2)}" x2="${p.x.toFixed(2)}" y2="${p.y.toFixed(2)}" stroke="#7dd3fc" stroke-width="3.5" stroke-linecap="round" opacity="0.95"/>`;
    }).join("");
    chartPoints.innerHTML = coords.map((p, index) => {
      const cls = p.item.mo.is_anomaly ? "chart-point chart-point-anomaly" : "chart-point chart-point-normal";
      const fill = p.item.mo.is_anomaly ? "#ef4444" : "#22d3ee";
      const label = `${index + 1}: ${p.score.toFixed(4)} at ${p.item.ev.timestamp}`;
      return `<circle class="${cls}" cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="5" fill="${fill}" stroke="#0a0e1a" stroke-width="2"><title>${label}</title></circle>`;
    }).join("");
    setChartThreshold(modelThreshold);
  }

  // --- Textarea data point counter ---
  textarea.addEventListener("input", () => {
    try {
      const d = JSON.parse(textarea.value);
      const n = Array.isArray(d) ? d.length : 0;
      dataCount.textContent = `${n} data point${n !== 1 ? "s" : ""}`;
    } catch { dataCount.textContent = "Invalid JSON"; }
  });

  // --- Connect & Health ---
  async function connect() {
    setConnection("", "Connecting...");
    try {
      const r = await fetch(getBase() + "/health", { signal: AbortSignal.timeout(5000) });
      const d = await r.json();
      if (d.model_loaded) {
        setConnection("connected", "Model Loaded");
        $("stat-model-value").textContent = "Active";
        $("stat-model-sub").textContent = "Isolation Forest ready";
        toast("Connected to API", "success");
      } else {
        setConnection("error", "No Model");
        $("stat-model-value").textContent = "No Model";
        $("stat-model-sub").textContent = "Run train_anomaly.py first";
        toast("API reachable but model not loaded", "error");
      }
      await loadModelInfo();
    } catch (e) {
      setConnection("error", "Disconnected");
      $("stat-model-value").textContent = "Offline";
      $("stat-model-sub").textContent = "Cannot reach API";
      toast("Failed to connect: " + e.message, "error");
    }
  }

  // --- Load Model Info ---
  async function loadModelInfo() {
    try {
      const r = await fetch(getBase() + "/model-info", { signal: AbortSignal.timeout(5000) });
      const d = await r.json();
      if (!d.model_loaded) return;

      $("mi-name").textContent = d.model_name || "--";
      $("mi-version").textContent = d.model_version || "--";
      $("mi-threshold").textContent = d.threshold ?? "--";
      $("mi-input").textContent = d.input || "--";
      $("mi-output").textContent = d.output || "--";

      const feats = d.feature_columns || [];
      $("mi-features").innerHTML = feats.map(f =>
        `<span style="display:inline-block;padding:1px 6px;margin:1px;border-radius:4px;background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.2);font-size:0.68rem;">${f}</span>`
      ).join("");

      $("stat-threshold-value").textContent = d.threshold ?? "--";
      setChartThreshold(d.threshold);
      renderScoreChart();

      const m = d.metrics || {};
      if (m.precision !== undefined) {
        $("stat-precision-value").textContent = m.precision;
        $("stat-recall-value").textContent = m.recall;
        $("stat-f1-value").textContent = m.f1_score;

        $("cm-tn").querySelector(".cm-val").textContent = m.tn ?? "--";
        $("cm-fp").querySelector(".cm-val").textContent = m.fp ?? "--";
        $("cm-fn").querySelector(".cm-val").textContent = m.fn ?? "--";
        $("cm-tp").querySelector(".cm-val").textContent = m.tp ?? "--";
      }
    } catch (e) {
      console.error("model-info error:", e);
    }
  }

  // --- Sample Data ---
  function loadSample() {
    const base = 25;
    const pts = [];
    const start = new Date("2013-07-05T00:00:00");
    for (let i = 0; i < 40; i++) {
      const t = new Date(start.getTime() + i * 3600000);
      let v = base + Math.sin(i * 0.3) * 2 + (Math.random() - 0.5) * 0.5;
      if (i === 30) v = base - 12;  // inject anomaly
      if (i === 31) v = base + 8;   // inject anomaly
      pts.push({
        timestamp: t.toISOString().replace("T", " ").slice(0, 19),
        value: parseFloat(v.toFixed(3)),
        device_id: "nab_office_temp_sensor_01"
      });
    }
    textarea.value = JSON.stringify(pts, null, 2);
    dataCount.textContent = `${pts.length} data points`;
    toast("Sample data loaded with injected anomalies", "info");
  }

  function ensureSampleData() {
    if (!textarea.value.trim()) {
      loadSample();
      return true;
    }
    return false;
  }

  // --- Detect Anomaly ---
  async function detect() {
    ensureSampleData();

    let history;
    try {
      history = JSON.parse(textarea.value);
      if (!Array.isArray(history) || history.length === 0) throw new Error();
    } catch {
      toast("JSON không hợp lệ. Bấm Sample Data hoặc nhập mảng telemetry hợp lệ.", "error");
      return;
    }

    btnDetect.disabled = true;
    btnDetect.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Detecting...`;

    // Animate pipeline
    animatePipeline();

    try {
      const r = await fetch(getBase() + "/detect-anomaly", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ history }),
        signal: AbortSignal.timeout(15000)
      });
      const d = await r.json();

      if (d.error) { toast(d.error, "error"); return; }

      showResult(d);
      addHistoryRow(d);
      toast(d.model_output.is_anomaly ? "⚠ Anomaly detected!" : "✓ Normal telemetry", d.model_output.is_anomaly ? "error" : "success");
    } catch (e) {
      toast("Detection failed: " + e.message, "error");
    } finally {
      btnDetect.disabled = false;
      btnDetect.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg> Run Detection`;
    }
  }

  // --- Show Result ---
  function showResult(d) {
    resultSection.style.display = "block";
    const mo = d.model_output;
    const ev = d.event;
    const ac = d.api_check;

    // Latency
    $("result-latency").textContent = `${ac.latency_ms} ms`;

    // Gauge
    const score = mo.anomaly_score;
    const angle = -90 + score * 180;
    $("gauge-needle").setAttribute("transform", `rotate(${angle}, 100, 100)`);
    const gv = $("gauge-value");
    gv.textContent = score.toFixed(4);
    gv.style.color = score >= 0.8 ? "var(--red)" : score >= mo.threshold_used ? "var(--yellow)" : "var(--green)";

    // Anomaly badge
    const isAnom = mo.is_anomaly;
    const anomEl = $("result-is-anomaly");
    anomEl.textContent = isAnom ? "ANOMALY" : "NORMAL";
    anomEl.className = `rc-value badge ${isAnom ? "badge-anomaly" : "badge-normal"}`;

    // Event type
    $("result-event-type").textContent = ev.event_type.replace(/_/g, " ");

    // Severity
    const sevEl = $("result-severity");
    sevEl.innerHTML = severityBadge(ev.severity);

    // Decision
    $("result-decision").textContent = ev.decision.replace(/_/g, " ");

    // Explanation
    const explEl = $("result-explanation");
    explEl.style.display = "flex";
    $("result-explanation-text").textContent = ev.explanation;

    // Raw JSON
    $("raw-json-code").textContent = JSON.stringify(d, null, 2);
  }

  // --- Pipeline Animation ---
  function animatePipeline() {
    const steps = ["pipe-telemetry", "pipe-features", "pipe-model", "pipe-score", "pipe-event"];
    steps.forEach(id => $(id).classList.remove("highlight", "active"));
    steps.forEach((id, i) => {
      setTimeout(() => {
        $(id).classList.add("highlight");
        if (i > 0) steps.slice(0, i).forEach(prev => $(prev).classList.remove("highlight"));
      }, i * 400);
    });
    setTimeout(() => {
      steps.forEach(id => { $(id).classList.remove("highlight"); $(id).classList.add("active"); });
    }, steps.length * 400 + 200);
  }

  // --- History Table ---
  function addHistoryRow(d) {
    const mo = d.model_output;
    const ev = d.event;
    const ac = d.api_check;
    detectionHistory.unshift({ mo, ev, ac });
    setChartThreshold(mo.threshold_used);
    renderScoreChart();

    $("table-empty").style.display = "none";
    $("table-wrapper").style.display = "block";
    $("history-count").textContent = `${detectionHistory.length} detection${detectionHistory.length > 1 ? "s" : ""}`;

    const tbody = $("history-tbody");
    const tr = document.createElement("tr");
    tr.className = mo.is_anomaly ? "row-anomaly" : "";
    tr.style.animation = "fadeIn 0.4s ease";
    tr.innerHTML = `
      <td>${detectionHistory.length}</td>
      <td style="font-family:var(--mono);font-size:0.72rem;">${ev.timestamp}</td>
      <td>${ev.value}</td>
      <td style="font-family:var(--mono);font-weight:700;color:${mo.anomaly_score >= mo.threshold_used ? 'var(--red)' : 'var(--green)'}">${mo.anomaly_score.toFixed(4)}</td>
      <td><span class="badge ${mo.is_anomaly ? 'badge-anomaly' : 'badge-normal'}">${mo.is_anomaly ? 'Yes' : 'No'}</span></td>
      <td style="font-size:0.72rem;">${ev.event_type.replace(/_/g, ' ')}</td>
      <td>${severityBadge(ev.severity)}</td>
      <td style="font-size:0.72rem;">${ev.decision.replace(/_/g, ' ')}</td>
      <td style="font-family:var(--mono);color:var(--text-muted);">${ac.latency_ms}ms</td>
    `;
    tbody.insertBefore(tr, tbody.firstChild);
  }

  function clearHistory() {
    detectionHistory = [];
    $("history-tbody").innerHTML = "";
    $("table-wrapper").style.display = "none";
    $("table-empty").style.display = "flex";
    $("history-count").textContent = "0 detections";
    renderScoreChart();
    toast("History cleared", "info");
  }

  // --- Spin animation for loading ---
  const style = document.createElement("style");
  style.textContent = `.spin { animation: spin 1s linear infinite; } @keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }`;
  document.head.appendChild(style);

  // --- Event bindings ---
  btnConnect.addEventListener("click", connect);
  btnDetect.addEventListener("click", detect);
  btnSample.addEventListener("click", loadSample);
  btnRefresh.addEventListener("click", () => { loadModelInfo(); toast("Model info refreshed", "info"); });
  btnClear.addEventListener("click", clearHistory);
  apiInput.addEventListener("keydown", (e) => { if (e.key === "Enter") connect(); });

  // Auto-connect on load
  renderScoreChart();
  ensureSampleData();
  connect();
})();
