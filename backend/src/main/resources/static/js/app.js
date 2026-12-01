(function (global) {
  "use strict";

  const FF = (global.FF = global.FF || {});

  function byId(id) {
    return document.getElementById(id);
  }

  function on(el, eventName, handler, options) {
    if (el && typeof el.addEventListener === "function") {
      el.addEventListener(eventName, handler, options);
    }
  }

  function wireNavigation(store) {
    document.querySelectorAll("[data-nav-view]").forEach((navEl) => {
      on(navEl, "click", (event) => {
        const targetView = (navEl.getAttribute("data-nav-view") || "").toLowerCase();
        if (!targetView) return;
        if (navEl.tagName === "A") event.preventDefault();
        store.setRoute(targetView);
      });
    });

    on(global, "hashchange", () => {
      store.setRoute(store.parseHashRoute(), { updateHash: false });
    });
  }

  function wireThemeAndSettings(store) {
    on(byId("themeToggleBtn"), "click", () => store.toggleTheme());
    on(byId("settingsThemeLightBtn"), "click", () => store.setTheme("light"));
    on(byId("settingsThemeDarkBtn"), "click", () => store.setTheme("dark"));

    document.querySelectorAll("[data-settings-tab]").forEach((tabBtn) => {
      on(tabBtn, "click", () => {
        const tab = tabBtn.getAttribute("data-settings-tab") || "general";
        store.setSettingsTab(tab);
      });
    });

    on(byId("pauseToggleBtn"), "click", () => store.setPaused(!store.getState().paused));
    on(byId("pollIntervalSelect"), "change", (event) => store.setPollInterval(event.target.value));
    on(byId("clearHistoryBtn"), "click", () => store.clearHistory());
  }

  function wireDeveloperSimulation(store) {
    on(byId("devSimToggleBtn"), "click", () => store.toggleDevSimulation());

    document.querySelectorAll("[data-sim-preset]").forEach((btn) => {
      on(btn, "click", () => {
        if (!store.getState().devSimulationEnabled) return;
        const preset = btn.getAttribute("data-sim-preset") || "SAFE";
        store.injectSimulatedSample(preset);
      });
    });

    on(byId("simAutoStreamBtn"), "click", () => {
      if (!store.getState().devSimulationEnabled) return;
      store.setSimAutoStream(!store.getState().simAutoStream);
    });
  }

  function wireIncidentsControls(store) {
    const searchInput = byId("incidentSearchInput");
    if (searchInput) {
      on(searchInput, "input", (event) => store.setIncidentQuery(event.target.value || ""));
    }

    document.querySelectorAll(".filter-pill[data-filter]").forEach((pill) => {
      on(pill, "click", () => store.setEventFilter(pill.getAttribute("data-filter") || "ALL"));
    });

    document.querySelectorAll("th[data-sort-key]").forEach((th) => {
      const sortKey = th.getAttribute("data-sort-key");
      if (!sortKey) return;
      if (!th.querySelector("button") && !th.hasAttribute("tabindex")) th.setAttribute("tabindex", "0");
      on(th, "click", () => store.setTableSort(sortKey));
      on(th, "keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          store.setTableSort(sortKey);
        }
      });
    });
  }

  function wireChartControls(store, charts) {
    on(byId("chartRetryBtn"), "click", () => store.retryFetch());
    on(byId("zoomInBtn"), "click", () => store.zoomIn());
    on(byId("zoomOutBtn"), "click", () => store.zoomOut());
    on(byId("zoomResetBtn"), "click", () => store.zoomReset());

    document.querySelectorAll("[data-series-toggle]").forEach((btn) => {
      const seriesKey = btn.getAttribute("data-series-toggle");
      if (!seriesKey) return;
      const initialPressed = btn.getAttribute("aria-pressed");
      const currentState = store.getState();
      if ((initialPressed === "true" || initialPressed === "false") && Object.prototype.hasOwnProperty.call(currentState.seriesVisible, seriesKey)) {
        currentState.seriesVisible[seriesKey] = initialPressed === "true";
      }
      on(btn, "click", () => store.toggleSeries(seriesKey));
    });

    const chartCanvas = byId("telemetryChart");
    if (chartCanvas && charts) {
      if (!chartCanvas.hasAttribute("tabindex")) chartCanvas.setAttribute("tabindex", "0");
      on(chartCanvas, "mousemove", charts.handlePointerMove);
      on(chartCanvas, "mouseleave", charts.handlePointerLeave);
      on(chartCanvas, "keydown", charts.handleKeyDown);
      on(chartCanvas, "focus", charts.handleFocus);
      on(chartCanvas, "blur", charts.handleBlur);
    }
  }

  function refreshIconsSafely(charts) {
    if (charts && typeof charts.refreshIcons === "function") charts.refreshIcons();
    else if (global.lucide && typeof global.lucide.createIcons === "function") global.lucide.createIcons();
  }

  function init() {
    const store = FF.store;
    const charts = FF.charts;
    const components = FF.components;

    if (!store || !charts || !components) return;

    store.subscribe((nextState) => {
      components.renderAll(nextState);
      charts.drawChart();
    });

    wireNavigation(store);
    wireThemeAndSettings(store);
    wireDeveloperSimulation(store);
    wireIncidentsControls(store);
    wireChartControls(store, charts);

    let resizeRaf = 0;
    on(global, "resize", () => {
      if (resizeRaf) global.cancelAnimationFrame(resizeRaf);
      resizeRaf = global.requestAnimationFrame(() => {
        resizeRaf = 0;
        charts.drawChart();
      });
    });

    on(document, "visibilitychange", () => store.handleVisibilityChange());

    store.boot();
    components.renderAll(store.getState());
    charts.drawChart();
    refreshIconsSafely(charts);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window);
