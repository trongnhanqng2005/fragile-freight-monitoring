(function (global) {
  "use strict";

  const FF = (global.FF = global.FF || {});
  const ZOOM_LEVELS = [15, 30, 60, 120];
  const DEFAULT_READOUT_TEXT = "Di chuột hoặc nhấn phím mũi tên trên biểu đồ để kiểm tra giá trị.";

  const FONT_MONO = '"Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace';
  const FONT_SANS = '"Inter", system-ui, -apple-system, sans-serif';

  const STATUS_LABELS_VI = {
    SAFE: "An toàn",
    WARNING: "Cảnh báo",
    DANGER: "Nguy hiểm",
    IDLE: "Chờ dữ liệu"
  };

  let lastMeta = null;

  function refreshIcons(rootEl) {
    if (global.lucide && typeof global.lucide.createIcons === "function") {
      global.lucide.createIcons({ root: rootEl || document });
    }
  }

  function readCssVar(styles, name, fallback) {
    if (!styles) return fallback;
    const val = styles.getPropertyValue(name);
    const trimmed = val ? val.trim() : "";
    return trimmed || fallback;
  }

  function parseColorChannels(colorStr) {
    if (!colorStr || typeof colorStr !== "string") return null;
    const raw = colorStr.trim();

    if (raw.startsWith("#")) {
      const hex = raw.slice(1);
      if (hex.length === 3) {
        const r = parseInt(hex[0] + hex[0], 16);
        const g = parseInt(hex[1] + hex[1], 16);
        const b = parseInt(hex[2] + hex[2], 16);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
          return { r, g, b };
        }
      } else if (hex.length === 6) {
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
          return { r, g, b };
        }
      }
      return null;
    }

    const rgbMatch = raw.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)/i);
    if (rgbMatch) {
      return {
        r: Math.round(Number(rgbMatch[1])),
        g: Math.round(Number(rgbMatch[2])),
        b: Math.round(Number(rgbMatch[3]))
      };
    }
    return null;
  }

  function colorWithAlpha(colorStr, alpha) {
    const ch = parseColorChannels(colorStr);
    if (!ch) return colorStr;
    return `rgba(${ch.r}, ${ch.g}, ${ch.b}, ${alpha})`;
  }

  function readGForce(sample, store) {
    if (store && typeof store.readGForce === "function") {
      return store.readGForce(sample);
    }
    if (!sample || typeof sample !== "object") return NaN;
    const raw = sample.gForce !== undefined ? sample.gForce : sample.gforce;
    const num = Number(raw);
    return Number.isFinite(num) ? num : NaN;
  }

  function computeDeviation(gForce, store) {
    if (store && typeof store.computeDeviation === "function") {
      return store.computeDeviation(gForce);
    }
    return Math.abs((Number.isFinite(gForce) ? gForce : 1.0) - 1.0);
  }

  function classifyDeviation(deviationG, thresholds, store) {
    if (store && typeof store.classifyDeviation === "function") {
      return store.classifyDeviation(deviationG, thresholds);
    }
    const warn = thresholds && Number.isFinite(Number(thresholds.warningDeviationG))
      ? Number(thresholds.warningDeviationG)
      : 0.4;
    const danger = thresholds && Number.isFinite(Number(thresholds.dangerDeviationG))
      ? Number(thresholds.dangerDeviationG)
      : 0.9;
    if (deviationG >= danger) return "DANGER";
    if (deviationG >= warn) return "WARNING";
    return "SAFE";
  }

  function resolvePointStatus(pt, dev, state, store) {
    const raw = pt && typeof pt.status === "string" ? pt.status.trim().toUpperCase() : "";
    if (raw === "DANGER" || raw === "WARNING" || raw === "SAFE") {
      return raw;
    }
    return classifyDeviation(dev, state ? state.thresholds : null, store);
  }

  function formatTimeShort(isoOrDate) {
    if (!isoOrDate) return "--:--:--";
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return "--:--:--";
    return d.toLocaleTimeString("vi-VN", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }

  function formatReadout(pt) {
    if (!pt) return DEFAULT_READOUT_TEXT;
    const store = FF.store;
    const state = store && typeof store.getState === "function" ? store.getState() : {};
    const g = readGForce(pt, store);
    const dev = computeDeviation(g, store);
    const stKey = resolvePointStatus(pt, dev, state, store);
    const stLabel = STATUS_LABELS_VI[stKey] || stKey;
    const gStr = Number.isFinite(g) ? g.toFixed(2) : "--.--";
    const devStr = Number.isFinite(dev) ? dev.toFixed(2) : "--.--";
    let text = `${formatTimeShort(pt.updatedAt)} · ${stLabel} · ${gStr} g (Δ ${devStr} g)`;

    if (state.seriesVisible && state.seriesVisible.axes) {
      const ax = Number.isFinite(Number(pt.ax)) ? Number(pt.ax).toFixed(2) : "--";
      const ay = Number.isFinite(Number(pt.ay)) ? Number(pt.ay).toFixed(2) : "--";
      const az = Number.isFinite(Number(pt.az)) ? Number(pt.az).toFixed(2) : "--";
      text += ` · X ${ax} · Y ${ay} · Z ${az}`;
    }
    return text;
  }

  function updateHoverReadout(text) {
    const readout = document.getElementById("chartHoverReadout");
    if (readout) {
      readout.textContent = text;
    }
  }

  function resolveZoomWindow(rawZoom) {
    const num = Number(rawZoom);
    return ZOOM_LEVELS.includes(num) ? num : 60;
  }

  function getVisiblePoints(store, state) {
    const zoomWindow = resolveZoomWindow(state && state.zoomWindow);
    if (store && typeof store.getVisibleHistory === "function") {
      const list = store.getVisibleHistory();
      if (Array.isArray(list)) {
        return list.length > zoomWindow ? list.slice(-zoomWindow) : list;
      }
    }
    const history = state && Array.isArray(state.history) ? state.history : [];
    return history.length > zoomWindow ? history.slice(-zoomWindow) : history;
  }

  function updateZoomUi(state) {
    const zoomLabel = document.getElementById("zoomWindowLabel");
    const zoomInBtn = document.getElementById("zoomInBtn");
    const zoomOutBtn = document.getElementById("zoomOutBtn");
    const levels = (FF.store && FF.store.constants && Array.isArray(FF.store.constants.ZOOM_LEVELS))
      ? FF.store.constants.ZOOM_LEVELS
      : ZOOM_LEVELS;
    const currentZoom = resolveZoomWindow(state && state.zoomWindow);

    if (zoomLabel) {
      zoomLabel.textContent = `${currentZoom} mẫu`;
    }
    if (zoomInBtn) {
      zoomInBtn.disabled = currentZoom <= levels[0];
    }
    if (zoomOutBtn) {
      zoomOutBtn.disabled = currentZoom >= levels[levels.length - 1];
    }
  }

  function updateStateOverlays(state, pointCount) {
    const emptyEl = document.getElementById("chartEmptyState");
    const loadingEl = document.getElementById("chartLoadingState");
    const errorEl = document.getElementById("chartErrorState");

    const hasPoints = pointCount > 0;
    const isLoading = Boolean(state && state.loading);
    const hasError = Boolean(state && state.fetchError);

    if (loadingEl) {
      loadingEl.hidden = hasPoints || !isLoading;
    }
    if (errorEl) {
      errorEl.hidden = hasPoints || isLoading || !hasError;
    }
    if (emptyEl) {
      emptyEl.hidden = hasPoints || isLoading || hasError;
    }
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawLineSeries(ctx, points, xAt, yToPx, valueFn, options) {
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = options.color;
    ctx.lineWidth = options.lineWidth || 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (options.dash) {
      ctx.setLineDash(options.dash);
    }

    let started = false;
    for (let i = 0; i < points.length; i += 1) {
      const val = valueFn(points[i]);
      if (!Number.isFinite(val)) continue;
      const x = xAt(i);
      const y = yToPx(val);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawThresholdBandAndLine(ctx, opts) {
    const {
      xStart,
      xEnd,
      yLine,
      yBandTop,
      lineColor,
      textColor,
      bandAlpha,
      pillBgColor,
      label
    } = opts;

    if (Number.isFinite(yBandTop) && yLine > yBandTop) {
      ctx.save();
      ctx.fillStyle = colorWithAlpha(lineColor, bandAlpha);
      ctx.fillRect(xStart, yBandTop, xEnd - xStart, yLine - yBandTop);
      ctx.restore();
    }

    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = lineColor;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(xStart, yLine);
    ctx.lineTo(xEnd, yLine);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.font = `600 10px ${FONT_SANS}`;
    const textW = ctx.measureText(label).width;
    const pillPadX = 6;
    const pillH = 16;
    const pillW = textW + pillPadX * 2;
    const pillX = xEnd - pillW - 4;
    const pillY = Math.max(4, yLine - pillH - 3);

    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 4);
    ctx.fillStyle = colorWithAlpha(pillBgColor, 0.92);
    ctx.fill();
    ctx.strokeStyle = colorWithAlpha(lineColor, 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, pillX + pillPadX, pillY + pillH / 2 + 0.5);
    ctx.restore();
  }

  function drawPeakBadge(ctx, x, y, text, colors, bounds) {
    ctx.save();
    ctx.font = `600 10px ${FONT_MONO}`;
    const textW = ctx.measureText(text).width;
    const padX = 5;
    const badgeH = 16;
    const badgeW = textW + padX * 2;

    const minX = bounds.left + 2;
    const maxX = bounds.right - badgeW - 2;
    const bx = Math.max(minX, Math.min(maxX, x - badgeW / 2));

    let by = y - badgeH - 9;
    if (by < bounds.top + 2) {
      by = Math.min(bounds.bottom - badgeH - 2, y + 10);
    }

    drawRoundedRectPath(ctx, bx, by, badgeW, badgeH, 4);
    ctx.fillStyle = colorWithAlpha(colors.pillBg, 0.96);
    ctx.fill();
    ctx.strokeStyle = colors.dangerAccent;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = colors.dangerText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, bx + badgeW / 2, by + badgeH / 2 + 0.5);
    ctx.restore();
  }

  function drawChart() {
    const store = FF.store;
    if (!store) return;

    const state = store.getState();
    updateZoomUi(state);

    const points = getVisiblePoints(store, state);
    updateStateOverlays(state, points.length);

    const canvas = document.getElementById("telemetryChart");
    const container = document.getElementById("chartContainer");
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = Math.min(global.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    const styles = global.getComputedStyle(document.documentElement);
    const isDark = (document.documentElement.getAttribute("data-theme") || "dark") === "dark";

    const colors = {
      pillBg: isDark ? "#0f172a" : "#ffffff",
      grid: readCssVar(styles, "--chart-grid", isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)"),
      fgMuted: readCssVar(styles, "--color-fg-muted", isDark ? "#94a3b8" : "#475569"),
      fg: readCssVar(styles, "--color-fg", isDark ? "#f1f5f9" : "#0f172a"),
      gForce: readCssVar(styles, "--chart-line-gforce", isDark ? "#22c55e" : "#16a34a"),
      dev: readCssVar(styles, "--chart-line-dev", isDark ? "#94a3b8" : "#64748b"),
      ax: readCssVar(styles, "--chart-line-ax", isDark ? "#06b6d4" : "#0891b2"),
      ay: readCssVar(styles, "--chart-line-ay", isDark ? "#f59e0b" : "#d97706"),
      az: readCssVar(styles, "--chart-line-az", isDark ? "#a78bfa" : "#7c3aed"),
      warningAccent: readCssVar(styles, "--color-warning-accent", isDark ? "#f59e0b" : "#d97706"),
      warningText: readCssVar(styles, "--color-warning-text", isDark ? "#fbbf24" : "#b45309"),
      dangerAccent: readCssVar(styles, "--color-danger-accent", isDark ? "#ef4444" : "#dc2626"),
      dangerText: readCssVar(styles, "--color-danger-text", isDark ? "#fca5a5" : "#b91c1c"),
      safeAccent: readCssVar(styles, "--color-safe-accent", isDark ? "#22c55e" : "#16a34a")
    };

    const pad = { top: 20, right: 16, bottom: 26, left: 50 };
    const plotW = Math.max(10, w - pad.left - pad.right);
    const plotH = Math.max(10, h - pad.top - pad.bottom);

    const stepX = points.length > 1 ? plotW / (points.length - 1) : plotW;
    const xAt = function (i) {
      return points.length === 1 ? pad.left + plotW / 2 : pad.left + i * stepX;
    };

    lastMeta = { pad, plotW, plotH, points, xAt };

    if (points.length === 0) {
      if (state.hoverIndex !== null && typeof store.setHoverIndex === "function") {
        store.setHoverIndex(null);
      }
      return;
    }

    const series = state.seriesVisible || { gForce: true, deviation: true, axes: false };
    const showAxes = Boolean(series.axes);
    const minY = showAxes ? -2.0 : 0.0;
    const maxY = 3.0;
    const spanY = maxY - minY;

    const yToPx = function (val) {
      const clamped = Math.max(minY, Math.min(maxY, val));
      return pad.top + plotH - ((clamped - minY) / spanY) * plotH;
    };

    const warnDev = state.thresholds && Number.isFinite(Number(state.thresholds.warningDeviationG))
      ? Number(state.thresholds.warningDeviationG)
      : 0.4;
    const dangerDev = state.thresholds && Number.isFinite(Number(state.thresholds.dangerDeviationG))
      ? Number(state.thresholds.dangerDeviationG)
      : 0.9;
    const warnThresh = 1.0 + warnDev;
    const dangerThresh = 1.0 + dangerDev;

    // 1. Threshold bands
    drawThresholdBandAndLine(ctx, {
      xStart: pad.left,
      xEnd: w - pad.right,
      yLine: yToPx(warnThresh),
      yBandTop: yToPx(dangerThresh),
      lineColor: colors.warningAccent,
      textColor: colors.warningText,
      bandAlpha: isDark ? 0.08 : 0.06,
      pillBgColor: colors.pillBg,
      label: `Cảnh báo (${warnThresh.toFixed(2)} g)`
    });

    drawThresholdBandAndLine(ctx, {
      xStart: pad.left,
      xEnd: w - pad.right,
      yLine: yToPx(dangerThresh),
      yBandTop: pad.top,
      lineColor: colors.dangerAccent,
      textColor: colors.dangerText,
      bandAlpha: isDark ? 0.10 : 0.07,
      pillBgColor: colors.pillBg,
      label: `Nguy hiểm (${dangerThresh.toFixed(2)} g)`
    });

    // 2. Gridlines & Y labels
    const ticks = showAxes
      ? [-2.0, -1.0, 0.0, 1.0, 2.0, 3.0]
      : [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0];

    ctx.save();
    ctx.font = `500 11px ${FONT_MONO}`;
    ctx.fillStyle = colors.fgMuted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    ticks.forEach((tick) => {
      const y = yToPx(tick);
      ctx.beginPath();
      const isZeroBaseline = tick === 0 && showAxes;
      ctx.strokeStyle = isZeroBaseline ? colors.fgMuted : colors.grid;
      ctx.globalAlpha = isZeroBaseline ? 0.4 : 1;
      ctx.lineWidth = 1;
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillText(`${tick.toFixed(1)} g`, pad.left - 8, y);
    });
    ctx.restore();

    // 3. X-axis time bounds
    ctx.save();
    ctx.font = `500 10px ${FONT_MONO}`;
    ctx.fillStyle = colors.fgMuted;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText(formatTimeShort(points[0].updatedAt), pad.left, pad.top + plotH + 7);
    if (points.length >= 6 && plotW >= 320) {
      const midIdx = Math.floor((points.length - 1) / 2);
      ctx.textAlign = "center";
      ctx.fillText(formatTimeShort(points[midIdx].updatedAt), xAt(midIdx), pad.top + plotH + 7);
    }
    if (points.length > 1) {
      ctx.textAlign = "right";
      ctx.fillText(formatTimeShort(points[points.length - 1].updatedAt), w - pad.right, pad.top + plotH + 7);
    }
    ctx.restore();

    // 4. Optional 3-Axis lines
    if (showAxes) {
      drawLineSeries(ctx, points, xAt, yToPx, (pt) => Number(pt.ax), { color: colors.ax, lineWidth: 1.5, dash: [3, 3] });
      drawLineSeries(ctx, points, xAt, yToPx, (pt) => Number(pt.ay), { color: colors.ay, lineWidth: 1.5, dash: [3, 3] });
      drawLineSeries(ctx, points, xAt, yToPx, (pt) => Number(pt.az), { color: colors.az, lineWidth: 1.5, dash: [3, 3] });
    }

    // 5. gForce streaming area + solid line
    if (series.gForce) {
      ctx.save();
      ctx.beginPath();
      const baseY = yToPx(0);
      let hasArea = false;
      points.forEach((pt, i) => {
        const val = readGForce(pt, store);
        if (!Number.isFinite(val)) return;
        const x = xAt(i);
        const y = yToPx(val);
        if (!hasArea) {
          ctx.moveTo(x, y);
          hasArea = true;
        } else {
          ctx.lineTo(x, y);
        }
      });
      if (hasArea) {
        ctx.lineTo(xAt(points.length - 1), baseY);
        ctx.lineTo(xAt(0), baseY);
        ctx.closePath();

        const areaGrad = ctx.createLinearGradient(0, pad.top, 0, baseY);
        areaGrad.addColorStop(0, colorWithAlpha(colors.gForce, isDark ? 0.28 : 0.18));
        areaGrad.addColorStop(1, colorWithAlpha(colors.gForce, 0.0));
        ctx.fillStyle = areaGrad;
        ctx.fill();
      }
      ctx.restore();

      drawLineSeries(ctx, points, xAt, yToPx, (pt) => readGForce(pt, store), {
        color: colors.gForce,
        lineWidth: 2.2
      });
    }

    // 6. Dashed deviation line
    if (series.deviation) {
      drawLineSeries(ctx, points, xAt, yToPx, (pt) => computeDeviation(readGForce(pt, store), store), {
        color: colors.dev,
        lineWidth: 1.75,
        dash: [6, 4]
      });
    }

    // 7. Anomaly markers
    const bounds = {
      left: pad.left,
      right: w - pad.right,
      top: pad.top,
      bottom: pad.top + plotH
    };

    const dangerPoints = [];
    const warningPoints = [];

    points.forEach((pt, i) => {
      const g = readGForce(pt, store);
      const dev = computeDeviation(g, store);
      const st = resolvePointStatus(pt, dev, state, store);
      if (st !== "DANGER" && st !== "WARNING") return;

      const yVal = series.gForce ? g : (series.deviation ? dev : (showAxes ? Number(pt.az) : g));
      if (!Number.isFinite(yVal)) return;

      const entry = { index: i, x: xAt(i), y: yToPx(yVal), gForce: g, status: st };
      if (st === "DANGER") dangerPoints.push(entry);
      else warningPoints.push(entry);
    });

    warningPoints.forEach((pt) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = colors.warningAccent;
      ctx.fill();
      ctx.strokeStyle = colors.pillBg;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    });

    const dangerPeakLabels = [];
    let currentClusterPeak = null;
    dangerPoints.forEach((pt) => {
      if (!currentClusterPeak || pt.x - currentClusterPeak.x > 46) {
        if (currentClusterPeak) dangerPeakLabels.push(currentClusterPeak);
        currentClusterPeak = pt;
      } else if (pt.gForce >= currentClusterPeak.gForce) {
        currentClusterPeak = pt;
      }
    });
    if (currentClusterPeak) dangerPeakLabels.push(currentClusterPeak);

    dangerPoints.forEach((pt) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 9, 0, Math.PI * 2);
      ctx.fillStyle = colorWithAlpha(colors.dangerAccent, isDark ? 0.28 : 0.18);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = colors.dangerAccent;
      ctx.fill();
      ctx.strokeStyle = colors.pillBg;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    });

    dangerPeakLabels.forEach((pt) => {
      if (Number.isFinite(pt.gForce)) {
        drawPeakBadge(ctx, pt.x, pt.y, `${pt.gForce.toFixed(2)} g`, colors, bounds);
      }
    });

    // 8. Hover / Keyboard crosshair
    if (state.hoverIndex !== null && state.hoverIndex >= 0 && state.hoverIndex < points.length) {
      const pt = points[state.hoverIndex];
      const g = readGForce(pt, store);
      const dev = computeDeviation(g, store);
      const st = resolvePointStatus(pt, dev, state, store);
      const x = xAt(state.hoverIndex);
      const yVal = series.gForce ? g : (series.deviation ? dev : (showAxes ? Number(pt.az) : g));
      const y = yToPx(Number.isFinite(yVal) ? yVal : 0);

      let dotColor = colors.gForce;
      if (st === "DANGER") dotColor = colors.dangerAccent;
      else if (st === "WARNING") dotColor = colors.warningAccent;
      else if (!series.gForce && series.deviation) dotColor = colors.dev;
      else if (st === "SAFE" && !series.gForce && !series.deviation) dotColor = colors.safeAccent;

      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = colors.fgMuted;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + plotH);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = colorWithAlpha(dotColor, 0.25);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
      ctx.strokeStyle = colors.pillBg;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      updateHoverReadout(formatReadout(pt));
    }
  }

  function handlePointerMove(event) {
    const store = FF.store;
    const canvas = document.getElementById("telemetryChart");
    if (!store || !canvas || !lastMeta || lastMeta.points.length === 0) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0) return;

    const { pad, plotW, points } = lastMeta;
    const clientX = event && typeof event.clientX === "number" ? event.clientX : rect.left;
    const relX = Math.max(0, Math.min(1, (clientX - rect.left - pad.left) / Math.max(1, plotW)));
    const idx = points.length === 1 ? 0 : Math.round(relX * (points.length - 1));

    store.setHoverIndex(idx);
    updateHoverReadout(formatReadout(points[idx]));
    drawChart();
  }

  function handlePointerLeave() {
    const store = FF.store;
    if (!store) return;
    store.setHoverIndex(null);
    updateHoverReadout(DEFAULT_READOUT_TEXT);
    drawChart();
  }

  function handleKeyDown(event) {
    const store = FF.store;
    if (!store || !lastMeta || lastMeta.points.length === 0) return;

    const points = lastMeta.points;
    const state = store.getState();
    let idx = state.hoverIndex;

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      idx = idx === null ? points.length - 1 : Math.max(0, idx - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      idx = idx === null ? 0 : Math.min(points.length - 1, idx + 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      idx = 0;
    } else if (event.key === "End") {
      event.preventDefault();
      idx = points.length - 1;
    } else if (event.key === "Escape") {
      event.preventDefault();
      store.setHoverIndex(null);
      updateHoverReadout(DEFAULT_READOUT_TEXT);
      drawChart();
      return;
    } else {
      return;
    }

    store.setHoverIndex(idx);
    updateHoverReadout(formatReadout(points[idx]));
    drawChart();
  }

  function handleFocus() {
    const store = FF.store;
    if (!store || !lastMeta || lastMeta.points.length === 0) return;
    const state = store.getState();
    if (state.hoverIndex === null) {
      const idx = lastMeta.points.length - 1;
      store.setHoverIndex(idx);
      updateHoverReadout(formatReadout(lastMeta.points[idx]));
      drawChart();
    }
  }

  function handleBlur() {
    const store = FF.store;
    if (!store) return;
    store.setHoverIndex(null);
    updateHoverReadout(DEFAULT_READOUT_TEXT);
    drawChart();
  }

  FF.charts = {
    refreshIcons,
    drawChart,
    handlePointerMove,
    handlePointerLeave,
    handleKeyDown,
    handleFocus,
    handleBlur
  };
})(window);
