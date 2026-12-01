(function (global) {
  "use strict";

  const FF = (global.FF = global.FF || {});

  const DEVICE_ID = "esp32-01";
  const THEME_STORAGE_KEY = "ff-theme";
  const VALID_ROUTES = ["overview", "incidents", "shipments", "settings"];
  const VALID_SETTINGS_TABS = ["general", "developer"];
  const VALID_FILTERS = ["ALL", "DANGER", "WARNING", "SAFE"];
  const VALID_SORT_KEYS = ["time", "status", "gForce", "deviation"];
  const ZOOM_LEVELS = [15, 30, 60, 120];
  const MAX_HISTORY = 120;
  const MAX_ALERTS = 50;
  const MAX_SIM_EVENTS = 50;
  const STALE_THRESHOLD_MS = 5000;
  const DEFAULT_WARNING_DEV_G = 0.4;
  const DEFAULT_DANGER_DEV_G = 0.9;
  const DEFAULT_COOLDOWN_MS = 1000;

  function readStoredTheme() {
    try {
      const saved = global.localStorage.getItem(THEME_STORAGE_KEY);
      return saved === "dark" || saved === "light" ? saved : "dark";
    } catch (_err) {
      return "dark";
    }
  }

  function persistTheme(theme) {
    try { global.localStorage.setItem(THEME_STORAGE_KEY, theme); } catch (_err) {}
  }

  function parseHashRoute(rawHash) {
    const hash = typeof rawHash === "string" ? rawHash : (global.location ? global.location.hash : "");
    const normalized = hash.replace(/^#\/?/, "").trim().toLowerCase();
    return VALID_ROUTES.includes(normalized) ? normalized : "overview";
  }

  function readGForce(sample) {
    if (!sample || typeof sample !== "object") return NaN;
    const raw = sample.gForce !== undefined ? sample.gForce : sample.gforce;
    const num = Number(raw);
    return Number.isFinite(num) ? num : NaN;
  }

  function computeDeviation(gForce) {
    return Math.abs((Number.isFinite(gForce) ? gForce : 1.0) - 1.0);
  }

  function classifyDeviation(deviationG, thresholds) {
    const warn = thresholds && Number.isFinite(thresholds.warningDeviationG) ? thresholds.warningDeviationG : DEFAULT_WARNING_DEV_G;
    const danger = thresholds && Number.isFinite(thresholds.dangerDeviationG) ? thresholds.dangerDeviationG : DEFAULT_DANGER_DEV_G;
    if (deviationG >= danger) return "DANGER";
    if (deviationG >= warn) return "WARNING";
    return "SAFE";
  }

  function normalizeSample(raw, thresholds) {
    if (!raw || typeof raw !== "object") return null;
    const gForce = readGForce(raw);
    const dev = computeDeviation(gForce);
    const status = typeof raw.status === "string" && raw.status.trim() ? raw.status.trim().toUpperCase() : classifyDeviation(dev, thresholds);
    return {
      deviceId: raw.deviceId || DEVICE_ID,
      ax: Number.isFinite(Number(raw.ax)) ? Number(raw.ax) : 0,
      ay: Number.isFinite(Number(raw.ay)) ? Number(raw.ay) : 0,
      az: Number.isFinite(Number(raw.az)) ? Number(raw.az) : 0,
      gForce: Number.isFinite(gForce) ? gForce : 0,
      status,
      updatedAt: raw.updatedAt || new Date().toISOString()
    };
  }

  function prefersReducedMotion() {
    return Boolean(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function setHidden(el, shouldHide) {
    if (!el) return;
    if (shouldHide) { el.hidden = true; el.setAttribute("hidden", ""); }
    else { el.hidden = false; el.removeAttribute("hidden"); }
  }

  function setSvgIconVisibility(el, visible) {
    if (!el) return;
    if (visible) { el.removeAttribute("hidden"); el.style.display = "block"; }
    else { el.setAttribute("hidden", ""); el.style.display = "none"; }
  }

  const state = {
    deviceId: DEVICE_ID,
    theme: readStoredTheme(),
    route: parseHashRoute(),
    settingsTab: "general",
    devSimulationEnabled: false,
    simAutoStream: false,
    paused: false,
    pollMs: 1000,
    loading: true,
    fetchError: null,
    incidentQuery: "",
    eventFilter: "ALL",
    zoomWindow: 60,
    seriesVisible: { gForce: true, deviation: true, axes: false },
    tableSort: { key: "time", dir: "desc" },
    hoverIndex: null,
    latestTelemetry: null,
    latestAlert: null,
    history: [],
    alertHistory: [],
    simEvents: [],
    simAlertArmed: true,
    simLastDangerMs: 0,
    thresholds: { warningDeviationG: DEFAULT_WARNING_DEV_G, dangerDeviationG: DEFAULT_DANGER_DEV_G, cooldownMs: DEFAULT_COOLDOWN_MS },
    endpoints: { latest: "—", alert: "—", overview: "—" },
    mqtt: { enabled: true, connected: false, subscribed: false, brokerUrl: "tcp://localhost:1883", clientId: "fragile-freight-backend" },
    pollTimerId: null,
    simTimerId: null,
    isPolling: false
  };

  const listeners = new Set();

  function notify(reason) {
    listeners.forEach(function (fn) {
      try { fn(state, reason); } catch (err) {
        if (global.console && typeof global.console.error === "function") global.console.error("[FF.store] listener error:", err);
      }
    });
  }

  function subscribe(listener) {
    if (typeof listener !== "function") return function () {};
    listeners.add(listener);
    return function () { listeners.delete(listener); };
  }

  function stopTimers() {
    if (state.pollTimerId) { global.clearInterval(state.pollTimerId); state.pollTimerId = null; }
    if (state.simTimerId) { global.clearInterval(state.simTimerId); state.simTimerId = null; }
  }

  function startPollTimer() {
    stopTimers();
    if (state.paused || state.devSimulationEnabled || document.hidden) return;
    state.pollTimerId = global.setInterval(function () {
      if (!document.hidden && !state.paused && !state.devSimulationEnabled) pollLiveBackend();
    }, state.pollMs);
  }

  function startSimTimer() {
    stopTimers();
    if (state.paused || !state.devSimulationEnabled || !state.simAutoStream || document.hidden) return;
    state.simTimerId = global.setInterval(function () {
      if (!document.hidden && !state.paused && state.devSimulationEnabled && state.simAutoStream) {
        var roll = Math.random();
        if (roll > 0.92) injectSimulatedSample("DANGER");
        else if (roll > 0.74) injectSimulatedSample("WARNING");
        else injectSimulatedSample("SAFE");
      }
    }, state.pollMs);
  }

  function applyThemeToDom(theme) {
    var isLight = theme === "light";
    document.documentElement.setAttribute("data-theme", theme);

    var toggleBtn = document.getElementById("themeToggleBtn");
    var sunIcon = document.getElementById("sunIcon");
    var moonIcon = document.getElementById("moonIcon");
    var themeLabel = document.getElementById("themeLabel");
    var lightBtn = document.getElementById("settingsThemeLightBtn");
    var darkBtn = document.getElementById("settingsThemeDarkBtn");

    if (toggleBtn) {
      toggleBtn.setAttribute("aria-pressed", String(!isLight));
      toggleBtn.setAttribute("aria-label", isLight ? "Chuyển sang giao diện tối" : "Chuyển sang giao diện sáng");
    }
    setSvgIconVisibility(sunIcon, !isLight);
    setSvgIconVisibility(moonIcon, isLight);
    if (themeLabel) themeLabel.textContent = isLight ? "Giao diện tối" : "Giao diện sáng";
    if (lightBtn) { lightBtn.classList.toggle("is-active", isLight); lightBtn.setAttribute("aria-pressed", String(isLight)); }
    if (darkBtn) { darkBtn.classList.toggle("is-active", !isLight); darkBtn.setAttribute("aria-pressed", String(!isLight)); }
  }

  function setTheme(nextTheme) {
    var resolved = nextTheme === "light" ? "light" : "dark";
    state.theme = resolved;
    persistTheme(resolved);
    applyThemeToDom(resolved);
    notify("theme");
  }

  function toggleTheme() { setTheme(state.theme === "light" ? "dark" : "light"); }

  function applyRouteToDom(route) {
    var main = document.getElementById("main-content");
    if (main) main.setAttribute("data-active-view", route);

    document.querySelectorAll("[data-view-panel]").forEach(function (panel) {
      var panelView = (panel.getAttribute("data-view-panel") || "").toLowerCase();
      setHidden(panel, panelView !== route);
    });

    document.querySelectorAll("[data-nav-view]").forEach(function (navEl) {
      var target = (navEl.getAttribute("data-nav-view") || "").toLowerCase();
      var active = target === route;
      navEl.classList.toggle("is-active", active);
      if (active) navEl.setAttribute("aria-current", "page");
      else navEl.removeAttribute("aria-current");
    });
  }

  function setRoute(nextRoute, options) {
    var normalized = typeof nextRoute === "string" ? nextRoute.trim().toLowerCase() : "";
    var resolved = VALID_ROUTES.includes(normalized) ? normalized : "overview";
    state.route = resolved;
    var shouldUpdateHash = !options || options.updateHash !== false;
    if (shouldUpdateHash && global.location) {
      var targetHash = "#" + resolved;
      if (global.location.hash.toLowerCase() !== targetHash) global.location.hash = targetHash;
    }
    applyRouteToDom(resolved);
    notify("route");
    if (resolved === "overview" && FF.charts && typeof FF.charts.drawChart === "function") {
      global.requestAnimationFrame(function () { FF.charts.drawChart(); });
    }
  }

  function setSettingsTab(nextTab) {
    var normalized = typeof nextTab === "string" ? nextTab.trim().toLowerCase() : "";
    state.settingsTab = VALID_SETTINGS_TABS.includes(normalized) ? normalized : "general";
    notify("settingsTab");
  }

  function setDevSimulation(enabled) {
    var nextEnabled = Boolean(enabled);
    if (state.devSimulationEnabled === nextEnabled) return;
    state.devSimulationEnabled = nextEnabled;
    stopTimers();
    if (nextEnabled) {
      state.loading = false; state.fetchError = null;
      if (!state.paused && state.simAutoStream) startSimTimer();
      notify("devSimulation"); return;
    }
    state.simAutoStream = false; state.simEvents = []; state.simAlertArmed = true; state.simLastDangerMs = 0;
    state.latestTelemetry = null; state.latestAlert = null; state.history = []; state.alertHistory = [];
    state.hoverIndex = null; state.fetchError = null; state.loading = true;
    notify("devSimulation");
    if (!state.paused) { pollLiveBackend(); startPollTimer(); }
  }

  function toggleDevSimulation() { setDevSimulation(!state.devSimulationEnabled); }

  function setSimAutoStream(enabled) {
    state.simAutoStream = Boolean(enabled);
    if (state.devSimulationEnabled && !state.paused && !document.hidden) {
      if (state.simAutoStream) startSimTimer(); else stopTimers();
    }
    notify("simAutoStream");
  }

  function injectSimulatedSample(preset) {
    if (!state.devSimulationEnabled) return;
    var ax = 0.02 + (Math.random() - 0.5) * 0.06;
    var ay = -0.01 + (Math.random() - 0.5) * 0.06;
    var az = 1.0 + (Math.random() - 0.5) * 0.04;
    if (preset === "WARNING") { ax = 0.72 + (Math.random() - 0.5) * 0.14; ay = 0.45 + (Math.random() - 0.5) * 0.12; az = 1.24; }
    else if (preset === "DANGER") { ax = 1.28 + Math.random() * 0.35; ay = -0.92 + (Math.random() - 0.5) * 0.2; az = 1.48; }
    var gForce = Math.sqrt(ax * ax + ay * ay + az * az);
    var deviation = computeDeviation(gForce);
    var status = classifyDeviation(deviation, state.thresholds);
    var nowIso = new Date().toISOString();
    var nowMs = Date.now();
    var sample = { deviceId: state.deviceId, ax: Number(ax.toFixed(3)), ay: Number(ay.toFixed(3)), az: Number(az.toFixed(3)), gForce: Number(gForce.toFixed(3)), status: status, updatedAt: nowIso };
    state.loading = false; state.fetchError = null; state.latestTelemetry = sample;
    state.history.push(sample);
    if (state.history.length > MAX_HISTORY) state.history = state.history.slice(-MAX_HISTORY);
    var cooldown = state.thresholds.cooldownMs || DEFAULT_COOLDOWN_MS;
    if (status === "DANGER" && state.simAlertArmed) {
      state.simAlertArmed = false; state.simLastDangerMs = nowMs;
      var alertObj = { deviceId: state.deviceId, status: "DANGER", gForce: sample.gForce, updatedAt: nowIso };
      state.latestAlert = alertObj; state.alertHistory.push(alertObj);
      if (state.alertHistory.length > MAX_ALERTS) state.alertHistory = state.alertHistory.slice(-MAX_ALERTS);
    } else if (status === "SAFE" && !state.simAlertArmed && nowMs - state.simLastDangerMs >= cooldown) {
      state.simAlertArmed = true;
    }
    state.simEvents.unshift(sample);
    if (state.simEvents.length > MAX_SIM_EVENTS) state.simEvents.pop();
    state.hoverIndex = null;
    notify("telemetry");
  }

  function setPaused(nextPaused) {
    state.paused = Boolean(nextPaused); stopTimers();
    if (!state.paused && !document.hidden) {
      if (state.devSimulationEnabled) { if (state.simAutoStream) startSimTimer(); }
      else { pollLiveBackend(); startPollTimer(); }
    }
    notify("paused");
  }

  function setPollInterval(nextMs) {
    var parsed = Number(nextMs);
    if (!Number.isFinite(parsed) || parsed < 250) return;
    state.pollMs = parsed;
    if (!state.paused && !document.hidden) {
      if (state.devSimulationEnabled) { if (state.simAutoStream) startSimTimer(); }
      else startPollTimer();
    }
    notify("pollInterval");
  }

  async function pollLiveBackend() {
    if (state.isPolling || state.devSimulationEnabled) return;
    state.isPolling = true;
    try {
      var results = await Promise.all([
        global.fetch("/api/dashboard/overview?deviceId=" + encodeURIComponent(state.deviceId), { cache: "no-store" }),
        global.fetch("/api/sensor/latest", { cache: "no-store" }),
        global.fetch("/api/sensor/" + encodeURIComponent(state.deviceId) + "/alert", { cache: "no-store" })
      ]);
      var overviewRes = results[0], latestRes = results[1], alertRes = results[2];
      if (state.devSimulationEnabled) return;
      state.endpoints.overview = String(overviewRes.status);
      state.endpoints.latest = String(latestRes.status);
      state.endpoints.alert = String(alertRes.status);
      if (overviewRes.ok) {
        var overview = await overviewRes.json();
        if (state.devSimulationEnabled) return;
        if (overview.mqtt) state.mqtt = overview.mqtt;
        if (overview.thresholds) {
          state.thresholds = {
            warningDeviationG: Number(overview.thresholds.warningDeviationG) || DEFAULT_WARNING_DEV_G,
            dangerDeviationG: Number(overview.thresholds.dangerDeviationG) || DEFAULT_DANGER_DEV_G,
            cooldownMs: Number(overview.thresholds.cooldownMs) || DEFAULT_COOLDOWN_MS
          };
        }
        state.latestTelemetry = overview.latestTelemetry ? normalizeSample(overview.latestTelemetry, state.thresholds) : null;
        state.latestAlert = overview.latestAlert ? normalizeSample(overview.latestAlert, state.thresholds) : null;
        state.history = Array.isArray(overview.history) ? overview.history.map(function (item) { return normalizeSample(item, state.thresholds); }).filter(Boolean).slice(-MAX_HISTORY) : [];
        state.alertHistory = Array.isArray(overview.alertHistory) ? overview.alertHistory.map(function (item) { return normalizeSample(item, state.thresholds); }).filter(Boolean).slice(-MAX_ALERTS) : [];
        if (!state.latestTelemetry && latestRes.ok) state.latestTelemetry = normalizeSample(await latestRes.json(), state.thresholds);
        if (!state.latestAlert && alertRes.ok) state.latestAlert = normalizeSample(await alertRes.json(), state.thresholds);
        state.fetchError = null;
      } else {
        if (latestRes.ok) state.latestTelemetry = normalizeSample(await latestRes.json(), state.thresholds);
        if (alertRes.ok) state.latestAlert = normalizeSample(await alertRes.json(), state.thresholds);
        state.fetchError = "Máy chủ phản hồi mã lỗi HTTP " + overviewRes.status + ".";
      }
    } catch (_err) {
      if (!state.devSimulationEnabled) {
        state.endpoints.overview = "ERR"; state.endpoints.latest = "ERR"; state.endpoints.alert = "ERR";
        state.fetchError = "Không thể kết nối tới máy chủ giám sát backend.";
      }
    } finally {
      state.loading = false; state.isPolling = false;
    }
    if (state.hoverIndex !== null) {
      var visible = getVisibleHistory();
      if (state.hoverIndex >= visible.length) state.hoverIndex = visible.length > 0 ? visible.length - 1 : null;
    }
    notify("telemetry");
  }

  function retryFetch() {
    if (state.devSimulationEnabled) return;
    state.fetchError = null; state.loading = true; notify("retry");
    pollLiveBackend();
    if (!state.paused && !document.hidden) startPollTimer();
  }

  function getVisibleHistory() {
    if (state.history.length <= state.zoomWindow) return state.history;
    return state.history.slice(-state.zoomWindow);
  }

  function setIncidentQuery(nextQuery) { state.incidentQuery = typeof nextQuery === "string" ? nextQuery : ""; notify("incidentQuery"); }
  function setEventFilter(nextFilter) { var n = typeof nextFilter === "string" ? nextFilter.trim().toUpperCase() : "ALL"; state.eventFilter = VALID_FILTERS.includes(n) ? n : "ALL"; notify("eventFilter"); }
  function zoomIn() { var idx = ZOOM_LEVELS.indexOf(state.zoomWindow); if (idx > 0) { state.zoomWindow = ZOOM_LEVELS[idx - 1]; state.hoverIndex = null; notify("zoom"); } }
  function zoomOut() { var idx = ZOOM_LEVELS.indexOf(state.zoomWindow); if (idx !== -1 && idx < ZOOM_LEVELS.length - 1) { state.zoomWindow = ZOOM_LEVELS[idx + 1]; state.hoverIndex = null; notify("zoom"); } }
  function zoomReset() { state.zoomWindow = 60; state.hoverIndex = null; notify("zoom"); }
  function toggleSeries(seriesKey) { if (!Object.prototype.hasOwnProperty.call(state.seriesVisible, seriesKey)) return; state.seriesVisible[seriesKey] = !state.seriesVisible[seriesKey]; notify("series"); }
  function setTableSort(sortKey) { if (!VALID_SORT_KEYS.includes(sortKey)) return; if (state.tableSort.key === sortKey) state.tableSort.dir = state.tableSort.dir === "asc" ? "desc" : "asc"; else { state.tableSort.key = sortKey; state.tableSort.dir = "desc"; } notify("tableSort"); }
  function setHoverIndex(idx) { state.hoverIndex = idx === null || idx < 0 ? null : idx; }
  function clearHistory() { state.history = []; state.simEvents = []; state.hoverIndex = null; var readout = document.getElementById("chartHoverReadout"); if (readout) readout.textContent = "Đã xóa bộ đệm biểu đồ"; notify("clear"); }
  function handleVisibilityChange() { if (document.hidden) { stopTimers(); return; } if (!state.paused) { if (state.devSimulationEnabled) { if (state.simAutoStream) startSimTimer(); } else { pollLiveBackend(); startPollTimer(); } } }

  function boot() {
    applyThemeToDom(state.theme);
    setRoute(state.route, { updateHash: false });
    if (!state.devSimulationEnabled && !state.paused) { pollLiveBackend(); startPollTimer(); }
  }

  FF.store = {
    constants: { DEVICE_ID: DEVICE_ID, VALID_ROUTES: VALID_ROUTES, VALID_SETTINGS_TABS: VALID_SETTINGS_TABS, ZOOM_LEVELS: ZOOM_LEVELS, MAX_HISTORY: MAX_HISTORY, MAX_ALERTS: MAX_ALERTS, STALE_THRESHOLD_MS: STALE_THRESHOLD_MS },
    getState: function () { return state; },
    getVisibleHistory: getVisibleHistory, subscribe: subscribe, prefersReducedMotion: prefersReducedMotion,
    parseHashRoute: parseHashRoute, readGForce: readGForce, computeDeviation: computeDeviation, classifyDeviation: classifyDeviation,
    setTheme: setTheme, toggleTheme: toggleTheme, setRoute: setRoute, setSettingsTab: setSettingsTab,
    setDevSimulation: setDevSimulation, toggleDevSimulation: toggleDevSimulation, setSimAutoStream: setSimAutoStream,
    injectSimulatedSample: injectSimulatedSample, setPaused: setPaused, setPollInterval: setPollInterval,
    pollLiveBackend: pollLiveBackend, retryFetch: retryFetch, setIncidentQuery: setIncidentQuery,
    setEventFilter: setEventFilter, zoomIn: zoomIn, zoomOut: zoomOut, zoomReset: zoomReset,
    toggleSeries: toggleSeries, setTableSort: setTableSort, setHoverIndex: setHoverIndex,
    clearHistory: clearHistory, handleVisibilityChange: handleVisibilityChange, boot: boot
  };
})(window);
