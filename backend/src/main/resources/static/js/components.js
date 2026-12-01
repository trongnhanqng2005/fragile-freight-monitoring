(function (global) {
  "use strict";

  const FF = (global.FF = global.FF || {});

  const STATUS_RANK = { IDLE: -1, SAFE: 0, WARNING: 1, DANGER: 2 };

  const STATUS_LABELS = {
    IDLE: "Chờ tín hiệu",
    SAFE: "An toàn",
    WARNING: "Cảnh báo nhẹ",
    DANGER: "Va đập nguy hiểm"
  };

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function setHidden(el, shouldHide) {
    if (!el) return;
    if (shouldHide) {
      el.hidden = true;
      el.setAttribute("hidden", "");
    } else {
      el.hidden = false;
      el.removeAttribute("hidden");
    }
  }

  function setBadgeLabel(el, text) {
    if (!el) return;
    const labelSpan = el.querySelector("[data-badge-label], [data-sync-label], span:not(.status-dot):last-of-type");
    if (labelSpan) {
      labelSpan.textContent = text;
    } else {
      el.textContent = text;
    }
  }

  function statusLabel(status) {
    const key = typeof status === "string" ? status.toUpperCase() : "IDLE";
    return STATUS_LABELS[key] || STATUS_LABELS.IDLE;
  }

  function statusTagClass(status) {
    const key = typeof status === "string" ? status.toLowerCase() : "idle";
    if (key === "danger" || key === "warning" || key === "safe") return key;
    return "idle";
  }

  function formatG(val, decimals) {
    const places = typeof decimals === "number" ? decimals : 2;
    return Number.isFinite(val) ? val.toFixed(places) : "--.--";
  }

  function formatSignedG(val) {
    if (!Number.isFinite(val)) return "--.-- g";
    const sign = val >= 0 ? "+" : "";
    return `${sign}${val.toFixed(2)} g`;
  }

  function formatTime(isoOrDate) {
    if (!isoOrDate) return "—";
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleTimeString("vi-VN", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function formatAge(isoString) {
    if (!isoString) return "Chờ dữ liệu";
    const ts = new Date(isoString).getTime();
    if (Number.isNaN(ts)) return "Không xác định";
    const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
    const timePart = formatTime(isoString);
    if (diffSec < 2) return `${timePart} · vừa xong`;
    if (diffSec < 60) return `${timePart} · ${diffSec} giây trước`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${timePart} · ${diffMin} phút trước`;
    const diffHour = Math.floor(diffMin / 60);
    return `${timePart} · ${diffHour} giờ trước`;
  }

  function resolveSyncStatus(state) {
    const sample = state.latestTelemetry;
    const staleMs = FF.store ? FF.store.constants.STALE_THRESHOLD_MS : 5000;

    if (state.devSimulationEnabled) return { source: "simulated", label: "Giả lập (Dev)" };
    if (state.fetchError || state.endpoints.overview === "ERR") return { source: "error", label: "Mất kết nối" };
    if (!sample) return { source: "awaiting", label: "Chờ tín hiệu" };

    const updatedMs = new Date(sample.updatedAt).getTime();
    const ageMs = Number.isFinite(updatedMs) ? Date.now() - updatedMs : Infinity;
    if (ageMs > staleMs) return { source: "stale", label: "Tín hiệu cũ" };
    return { source: "live", label: "Trực tuyến" };
  }

  function getDangerCount(state) {
    const alerts = Array.isArray(state.alertHistory) ? state.alertHistory : [];
    if (alerts.length > 0) return alerts.length;
    const history = Array.isArray(state.history) ? state.history : [];
    return history.filter((item) => item && item.status === "DANGER").length;
  }

  function updateAxisBar(barEl, valueEl, val, positiveColor, reducedMotion) {
    if (!valueEl && !barEl) return;
    if (!Number.isFinite(val)) {
      if (valueEl) valueEl.textContent = "--.-- g";
      if (barEl) {
        if (reducedMotion) barEl.style.transition = "none";
        barEl.style.left = "50%";
        barEl.style.width = "0%";
      }
      return;
    }

    if (valueEl) valueEl.textContent = formatSignedG(val);
    if (barEl) {
      barEl.style.transition = reducedMotion ? "none" : "";
      const clamped = Math.max(-2, Math.min(2, val));
      const pct = (Math.abs(clamped) / 2) * 50;
      if (clamped >= 0) {
        barEl.style.left = "50%";
        barEl.style.width = `${pct.toFixed(1)}%`;
        barEl.style.background = positiveColor || "var(--chart-line-gforce, #22c55e)";
      } else {
        barEl.style.left = `${(50 - pct).toFixed(1)}%`;
        barEl.style.width = `${pct.toFixed(1)}%`;
        barEl.style.background = "var(--chart-line-az, #a78bfa)";
      }
    }
  }

  function renderHeaderSyncPill(sync) {
    const pill = document.getElementById("sourceStatusPill");
    const text = document.getElementById("sourceStatusText");
    if (pill) pill.setAttribute("data-source", sync.source);
    if (text) text.textContent = sync.label;
  }

  function renderHeroAndKpis(state) {
    const store = FF.store;
    const sample = state.latestTelemetry;
    const sync = resolveSyncStatus(state);

    renderHeaderSyncPill(sync);

    const heroSection = document.getElementById("heroSection");
    const heroBadge = document.getElementById("heroBadge");
    const heroHeadline = document.getElementById("heroHeadline");
    const heroSubcopy = document.getElementById("heroSubcopy");
    const heroPeakText = document.getElementById("heroPeakText");
    const heroLastImpactText = document.getElementById("heroLastImpactText");
    const heroSyncPill = document.getElementById("heroSyncPill");

    const kpiGForce = document.getElementById("kpiCurrentGForce");
    const kpiDev = document.getElementById("kpiDeviation");
    const kpiDangerCount = document.getElementById("kpiDangerCount");
    const kpiNodeStatus = document.getElementById("kpiNodeStatus");
    const kpiLastUpdated = document.getElementById("kpiLastUpdated");

    let resolvedStatus = "IDLE";
    let gForce = NaN;
    let deviation = NaN;

    if (sample) {
      gForce = store ? store.readGForce(sample) : Number(sample.gForce);
      deviation = store ? store.computeDeviation(gForce) : Math.abs(gForce - 1.0);
      resolvedStatus = sample.status || (store ? store.classifyDeviation(deviation, state.thresholds) : "SAFE");
    }

    if (heroSection) heroSection.setAttribute("data-state", resolvedStatus);
    if (heroBadge) {
      heroBadge.setAttribute("data-state", resolvedStatus);
      setBadgeLabel(heroBadge, statusLabel(resolvedStatus));
    }

    if (heroHeadline) {
      if (resolvedStatus === "DANGER") heroHeadline.textContent = "Cảnh báo va đập nguy hiểm trên lô hàng #FF-ESP32-01";
      else if (resolvedStatus === "WARNING") heroHeadline.textContent = "Phát hiện rung lắc nhẹ trên lô hàng #FF-ESP32-01";
      else if (resolvedStatus === "SAFE") heroHeadline.textContent = "Lô hàng #FF-ESP32-01 đang trong trạng thái an toàn";
      else if (state.fetchError && !state.devSimulationEnabled) heroHeadline.textContent = "Mất kết nối máy chủ giám sát lô hàng #FF-ESP32-01";
      else heroHeadline.textContent = "Lô hàng #FF-ESP32-01 đang chờ tín hiệu cảm biến";
    }

    if (heroSubcopy) {
      if (resolvedStatus === "DANGER") heroSubcopy.textContent = "Độ lệch gia tốc vượt ngưỡng nguy hiểm (>= 0.90 g). Hệ thống đã ghi nhận cảnh báo khẩn cấp và kích hoạt còi thiết bị.";
      else if (resolvedStatus === "WARNING") heroSubcopy.textContent = "Độ lệch gia tốc nằm trong vùng cảnh báo (0.40–0.89 g). Cần kiểm tra quy trình bốc xếp và giảm chấn kiện hàng.";
      else if (resolvedStatus === "SAFE") heroSubcopy.textContent = "Lực gia tốc ổn định trong ngưỡng bảo vệ (< 0.40 g). Kiện hàng dễ vỡ không ghi nhận va đập bất thường.";
      else if (state.fetchError && !state.devSimulationEnabled) heroSubcopy.textContent = state.fetchError;
      else if (state.loading && !state.devSimulationEnabled) heroSubcopy.textContent = "Đang đồng bộ dữ liệu gia tốc theo thời gian thực từ cảm biến esp32-01.";
      else heroSubcopy.textContent = "Chưa có gói tin từ cảm biến esp32-01. Vui lòng kiểm tra nguồn thiết bị hoặc kết nối MQTT broker.";
    }

    const latestAlert = state.latestAlert;
    if (heroPeakText) {
      if (latestAlert) {
        const alertG = store ? store.readGForce(latestAlert) : Number(latestAlert.gForce);
        const alertDev = store ? store.computeDeviation(alertG) : Math.abs(alertG - 1.0);
        heroPeakText.textContent = `${formatG(alertG)} g (Δ ${formatG(alertDev)} g)`;
      } else if (Array.isArray(state.history) && state.history.length > 0) {
        let maxG = 0;
        state.history.forEach((pt) => {
          const val = store ? store.readGForce(pt) : Number(pt.gForce);
          if (Number.isFinite(val) && val > maxG) maxG = val;
        });
        heroPeakText.textContent = `${formatG(maxG)} g (đỉnh phiên)`;
      } else {
        heroPeakText.textContent = "--.-- g";
      }
    }

    if (heroLastImpactText) {
      if (latestAlert) {
        const alertDevice = latestAlert.deviceId || state.deviceId;
        heroLastImpactText.textContent = `${formatAge(latestAlert.updatedAt)} (${alertDevice})`;
      } else {
        heroLastImpactText.textContent = "Chưa có";
      }
    }

    if (heroSyncPill) {
      heroSyncPill.setAttribute("data-source", sync.source);
      heroSyncPill.textContent = sync.label;
    }

    if (kpiGForce) kpiGForce.textContent = Number.isFinite(gForce) ? `${formatG(gForce)} g` : "--.-- g";
    if (kpiDev) kpiDev.textContent = Number.isFinite(deviation) ? `Δ ${formatG(deviation)} g` : "Δ --.-- g";
    if (kpiDangerCount) kpiDangerCount.textContent = String(getDangerCount(state));
    if (kpiNodeStatus) kpiNodeStatus.textContent = sync.label;
    if (kpiLastUpdated) kpiLastUpdated.textContent = sample ? `Cập nhật: ${formatAge(sample.updatedAt)}` : "Cập nhật: —";
  }

  function renderChartStates(state) {
    const loadingEl = document.getElementById("chartLoadingState");
    const errorEl = document.getElementById("chartErrorState");
    const emptyEl = document.getElementById("chartEmptyState");

    const hasData = Array.isArray(state.history) && state.history.length > 0;
    const isError = Boolean(state.fetchError) && !hasData && !state.devSimulationEnabled;
    const isLoading = Boolean(state.loading) && !hasData && !isError && !state.devSimulationEnabled;
    const isEmpty = !hasData && !isLoading && !isError;

    setHidden(loadingEl, !isLoading);
    setHidden(errorEl, !isError);
    setHidden(emptyEl, !isEmpty);

    document.querySelectorAll("[data-series-toggle]").forEach((btn) => {
      const key = btn.getAttribute("data-series-toggle");
      if (!key || !state.seriesVisible) return;
      const active = Boolean(state.seriesVisible[key]);
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }

  function describeTimelineRecord(item, deviation) {
    if (item.status === "DANGER") return `Va đập nguy hiểm vượt 0.90 g (Δ ${formatG(deviation)} g)`;
    if (item.status === "WARNING") return `Rung chấn nhẹ vùng cảnh báo (Δ ${formatG(deviation)} g)`;
    return `Gia tốc ổn định an toàn (Δ ${formatG(deviation)} g)`;
  }

  function renderRecentTimeline(state) {
    const list = document.getElementById("recentTimelineList");
    if (!list) return;

    const store = FF.store;
    const rawSource = state.devSimulationEnabled ? state.simEvents : [...state.history].reverse();
    const significant = rawSource.filter((item) => item && (item.status === "DANGER" || item.status === "WARNING"));
    const displayItems = significant.length >= 6 ? significant.slice(0, 6) : rawSource.slice(0, 6);

    if (displayItems.length === 0) {
      list.innerHTML = `<li class="event-empty">Chưa ghi nhận sự kiện bất thường nào trong phiên theo dõi hiện tại.</li>`;
      return;
    }

    list.innerHTML = displayItems
      .map((item) => {
        const g = store ? store.readGForce(item) : Number(item.gForce);
        const dev = store ? store.computeDeviation(g) : Math.abs(g - 1.0);
        const st = item.status || "SAFE";
        const cls = escapeHtml(statusTagClass(st));
        const label = escapeHtml(statusLabel(st));
        const message = escapeHtml(describeTimelineRecord(item, dev));
        const timeText = escapeHtml(formatAge(item.updatedAt));
        return `
          <li class="event-item">
            <div class="event-item-left">
              <span class="zone-tag ${cls}">${label}</span>
              <div class="event-item-meta">
                <span class="event-item-title">${message}</span>
                <span class="event-item-time mono-val">${timeText}</span>
              </div>
            </div>
            <span class="event-item-val mono-val">${formatG(g)} g</span>
          </li>
        `;
      })
      .join("");
  }

  function renderIncidents(state) {
    const store = FF.store;
    const summaryEl = document.getElementById("incidentAlertSummary");
    const tbody = document.getElementById("incidentTableBody");
    const emptyState = document.getElementById("incidentEmptyState");

    if (summaryEl) {
      const dangerCount = getDangerCount(state);
      if (state.latestAlert) {
        const alertG = store ? store.readGForce(state.latestAlert) : Number(state.latestAlert.gForce);
        summaryEl.innerHTML = `
          <div class="flex items-center gap-3">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-danger-surface)] border border-[var(--color-danger-border)] text-[var(--color-danger-text)]">
              <i data-lucide="shield-alert" class="h-5 w-5" aria-hidden="true"></i>
            </span>
            <div>
              <p class="text-sm font-semibold text-[var(--color-danger-text)]">Ghi nhận ${dangerCount} cảnh báo va đập nguy hiểm</p>
              <p class="text-xs text-[var(--color-fg-muted)]">Đỉnh gần nhất ${formatG(alertG)} g lúc ${escapeHtml(formatAge(state.latestAlert.updatedAt))}.</p>
            </div>
          </div>
        `;
      } else {
        summaryEl.innerHTML = `
          <div class="flex items-center gap-3">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--glass-bg)] border border-[var(--glass-border)] text-[var(--color-fg-muted)]">
              <i data-lucide="shield-check" class="h-5 w-5" aria-hidden="true"></i>
            </span>
            <div>
              <p class="text-sm font-semibold text-[var(--color-fg)]">Chưa phát hiện cảnh báo nguy hiểm</p>
              <p class="text-xs text-[var(--color-fg-muted)]">Hệ thống đang giám sát liên tục các sự kiện vượt ngưỡng &ge; 0.90 g.</p>
            </div>
          </div>
        `;
      }
      if (FF.charts) FF.charts.refreshIcons(summaryEl);
    }

    document.querySelectorAll(".filter-pill[data-filter]").forEach((pill) => {
      const filter = pill.getAttribute("data-filter") || "ALL";
      const active = filter === state.eventFilter;
      pill.classList.toggle("is-active", active);
      pill.setAttribute("aria-pressed", String(active));
    });

    const { key, dir } = state.tableSort || { key: "time", dir: "desc" };
    document.querySelectorAll("th[data-sort-key]").forEach((th) => {
      const colKey = th.getAttribute("data-sort-key");
      const active = colKey === key;
      th.setAttribute("aria-sort", active ? (dir === "asc" ? "ascending" : "descending") : "none");
      th.classList.toggle("is-sorted", active);
    });

    if (!tbody || !store) return;

    const query = (state.incidentQuery || "").trim().toLowerCase();
    const source = Array.isArray(state.history) ? state.history : [];

    const filtered = source.filter((item) => {
      if (!item) return false;
      const g = store.readGForce(item);
      const dev = store.computeDeviation(g);
      const st = item.status || store.classifyDeviation(dev, state.thresholds);

      if (state.eventFilter !== "ALL" && st !== state.eventFilter) return false;
      if (!query) return true;

      const haystack = [st, statusLabel(st), item.deviceId || state.deviceId, formatG(g), formatG(dev), formatTime(item.updatedAt)].join(" ").toLowerCase();
      return haystack.includes(query);
    });

    if (filtered.length === 0) {
      tbody.innerHTML = "";
      setHidden(emptyState, false);
      return;
    }

    setHidden(emptyState, true);

    const factor = dir === "asc" ? 1 : -1;
    const sorted = [...filtered].sort((a, b) => {
      if (key === "time") return ((new Date(a.updatedAt).getTime() || 0) - (new Date(b.updatedAt).getTime() || 0)) * factor;
      if (key === "status") return ((STATUS_RANK[a.status] ?? -1) - (STATUS_RANK[b.status] ?? -1)) * factor;
      if (key === "gForce") return ((store.readGForce(a) || 0) - (store.readGForce(b) || 0)) * factor;
      if (key === "deviation") return (store.computeDeviation(store.readGForce(a)) - store.computeDeviation(store.readGForce(b))) * factor;
      return 0;
    });

    tbody.innerHTML = sorted
      .slice(0, 80)
      .map((item) => {
        const g = store.readGForce(item);
        const dev = store.computeDeviation(g);
        const st = item.status || store.classifyDeviation(dev, state.thresholds);
        const cls = escapeHtml(statusTagClass(st));
        const label = escapeHtml(statusLabel(st));
        return `
          <tr>
            <td class="px-4 py-3 mono-val">${escapeHtml(formatTime(item.updatedAt))}</td>
            <td class="px-4 py-3"><span class="zone-tag ${cls}">${label}</span></td>
            <td class="px-4 py-3 mono-val font-semibold">${formatG(g)} g</td>
            <td class="px-4 py-3 mono-val">Δ ${formatG(dev)} g</td>
            <td class="px-4 py-3 mono-val">${formatSignedG(Number(item.ax))}</td>
            <td class="px-4 py-3 mono-val">${formatSignedG(Number(item.ay))}</td>
            <td class="px-4 py-3 mono-val">${formatSignedG(Number(item.az))}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderShipments(state) {
    const store = FF.store;
    const sample = state.latestTelemetry;
    const reduced = store ? store.prefersReducedMotion() : false;

    const badge = document.getElementById("shipmentStatusBadge");
    const gForceEl = document.getElementById("shipmentGForce");
    const axValue = document.getElementById("axValue");
    const ayValue = document.getElementById("ayValue");
    const azValue = document.getElementById("azValue");
    const axBar = document.getElementById("axBar");
    const ayBar = document.getElementById("ayBar");
    const azBar = document.getElementById("azBar");
    const ledSafe = document.getElementById("ledSafe");
    const ledWarning = document.getElementById("ledWarning");
    const ledDanger = document.getElementById("ledDanger");
    const updatedAtEl = document.getElementById("shipmentUpdatedAt");

    if (!sample) {
      if (badge) { badge.setAttribute("data-state", "IDLE"); badge.textContent = statusLabel("IDLE").toUpperCase(); }
      if (gForceEl) gForceEl.textContent = "--.-- g";
      updateAxisBar(axBar, axValue, NaN, "var(--chart-line-ax, #06b6d4)", reduced);
      updateAxisBar(ayBar, ayValue, NaN, "var(--chart-line-ay, #f59e0b)", reduced);
      updateAxisBar(azBar, azValue, NaN, "var(--chart-line-az, #a78bfa)", reduced);
      if (ledSafe) ledSafe.classList.remove("is-lit");
      if (ledWarning) ledWarning.classList.remove("is-lit");
      if (ledDanger) ledDanger.classList.remove("is-lit");
      if (updatedAtEl) updatedAtEl.textContent = "Chờ tín hiệu từ cảm biến";
      return;
    }

    const gForce = store ? store.readGForce(sample) : Number(sample.gForce);
    const dev = store ? store.computeDeviation(gForce) : Math.abs(gForce - 1.0);
    const status = sample.status || (store ? store.classifyDeviation(dev, state.thresholds) : "SAFE");

    if (badge) { badge.setAttribute("data-state", status); badge.textContent = statusLabel(status).toUpperCase(); }
    if (gForceEl) gForceEl.textContent = `${formatG(gForce)} g`;

    updateAxisBar(axBar, axValue, Number(sample.ax), "var(--chart-line-ax, #06b6d4)", reduced);
    updateAxisBar(ayBar, ayValue, Number(sample.ay), "var(--chart-line-ay, #f59e0b)", reduced);
    updateAxisBar(azBar, azValue, Number(sample.az), "var(--chart-line-az, #a78bfa)", reduced);

    if (ledSafe) ledSafe.classList.toggle("is-lit", status === "SAFE");
    if (ledWarning) ledWarning.classList.toggle("is-lit", status === "WARNING");
    if (ledDanger) ledDanger.classList.toggle("is-lit", status === "DANGER");
    if (updatedAtEl) updatedAtEl.textContent = formatAge(sample.updatedAt);
  }

  function applyEndpointBadge(el, code) {
    if (!el) return;
    if (code === "—") { el.textContent = "—"; delete el.dataset.status; return; }
    if (code === "ERR") { el.textContent = "Lỗi kết nối"; el.dataset.status = "err"; return; }
    el.textContent = `HTTP ${code}`;
    if (code === "200") el.dataset.status = "ok";
    else if (code === "404") el.dataset.status = "warn";
    else if (Number(code) >= 500) el.dataset.status = "err";
    else delete el.dataset.status;
  }

  function renderSettingsAndDeveloper(state) {
    const generalPanel = document.getElementById("settingsGeneralPanel");
    const developerPanel = document.getElementById("settingsDeveloperPanel");
    const isDeveloper = state.settingsTab === "developer";

    document.querySelectorAll("[data-settings-tab]").forEach((tabBtn) => {
      const target = (tabBtn.getAttribute("data-settings-tab") || "").toLowerCase();
      const active = target === state.settingsTab;
      tabBtn.classList.toggle("is-active", active);
      tabBtn.setAttribute("aria-selected", String(active));
    });

    setHidden(generalPanel, isDeveloper);
    setHidden(developerPanel, !isDeveloper);

    const pauseBtn = document.getElementById("pauseToggleBtn");
    const pauseLabel = document.getElementById("pauseLabel");
    const pauseIcon = document.getElementById("pauseIcon");
    const playIcon = document.getElementById("playIcon");
    if (pauseBtn) {
      pauseBtn.setAttribute("aria-pressed", String(state.paused));
      pauseBtn.setAttribute("aria-label", state.paused ? "Tiếp tục cập nhật dữ liệu" : "Tạm dừng cập nhật dữ liệu");
    }
    if (pauseLabel) pauseLabel.textContent = state.paused ? "Tiếp tục cập nhật" : "Tạm dừng cập nhật";
    if (pauseIcon) pauseIcon.style.display = state.paused ? "none" : "block";
    if (playIcon) playIcon.style.display = state.paused ? "block" : "none";

    const pollSelect = document.getElementById("pollIntervalSelect");
    if (pollSelect && pollSelect.value !== String(state.pollMs)) pollSelect.value = String(state.pollMs);

    const devToggleBtn = document.getElementById("devSimToggleBtn");
    const devSimControls = document.getElementById("devSimControls");
    const devBadge = document.getElementById("devModeNoticeBadge");
    const simAutoBtn = document.getElementById("simAutoStreamBtn");

    if (devToggleBtn) {
      devToggleBtn.setAttribute("aria-pressed", String(state.devSimulationEnabled));
      devToggleBtn.classList.toggle("is-active", state.devSimulationEnabled);
      setBadgeLabel(devToggleBtn, state.devSimulationEnabled ? "Tắt giả lập" : "Bật giả lập");
    }
    setHidden(devSimControls, !state.devSimulationEnabled);
    setHidden(devBadge, !state.devSimulationEnabled);

    if (simAutoBtn) {
      simAutoBtn.setAttribute("aria-pressed", String(state.simAutoStream));
      simAutoBtn.classList.toggle("is-active", state.simAutoStream);
      simAutoBtn.textContent = `Auto Stream: ${state.simAutoStream ? "On" : "Off"}`;
    }

    const mqttPill = document.getElementById("mqttConnPill");
    const mqttUrl = document.getElementById("mqttBrokerUrl");
    if (mqttPill && mqttUrl) {
      const mqtt = state.mqtt || {};
      if (!mqtt.enabled) {
        mqttPill.dataset.connected = "disabled"; mqttPill.textContent = "Đã tắt"; mqttUrl.textContent = mqtt.brokerUrl || "disabled";
      } else if (mqtt.connected) {
        mqttPill.dataset.connected = "true"; mqttPill.textContent = mqtt.subscribed ? "Đã đăng ký topic" : "Đã kết nối"; mqttUrl.textContent = mqtt.brokerUrl || "tcp://localhost:1883";
      } else {
        mqttPill.dataset.connected = "false"; mqttPill.textContent = "Đang thử lại (5s)"; mqttUrl.textContent = mqtt.brokerUrl || "tcp://localhost:1883";
      }
    }

    applyEndpointBadge(document.getElementById("epLatestStatus"), state.endpoints.latest);
    applyEndpointBadge(document.getElementById("epAlertStatus"), state.endpoints.alert);
    applyEndpointBadge(document.getElementById("epOverviewStatus"), state.endpoints.overview);

    const rawPreview = document.getElementById("rawPayloadPreview");
    if (rawPreview) {
      const previewObj = state.latestTelemetry || {
        status: state.devSimulationEnabled ? "dev_simulation_ready" : "awaiting_telemetry",
        deviceId: state.deviceId,
        topics: ["fragile-freight/esp32-01/telemetry", "fragile-freight/esp32-01/alert"]
      };
      rawPreview.textContent = JSON.stringify(previewObj, null, 2);
    }
  }

  function renderAll(state) {
    if (!state && FF.store) state = FF.store.getState();
    if (!state) return;

    renderHeroAndKpis(state);
    renderChartStates(state);
    renderRecentTimeline(state);
    renderIncidents(state);
    renderShipments(state);
    renderSettingsAndDeveloper(state);
  }

  FF.components = {
    escapeHtml,
    statusLabel,
    renderHeroAndKpis,
    renderChartStates,
    renderRecentTimeline,
    renderIncidents,
    renderShipments,
    renderSettingsAndDeveloper,
    renderAll
  };
})(window);
