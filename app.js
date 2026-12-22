(function () {
  const SERIES_META = {
    combined: { label: "통합 포트폴리오", color: "#e2e8f0", width: 2.8 },
    kis_allocation: { label: "KIS 자산배분", color: "#818cf8", width: 2.0 },
    binance_futures: { label: "Binance 선물", color: "#10b981", width: 2.0 },
    binance_spot_hold: { label: "Binance 현물 장기", color: "#f59e0b", width: 2.0 },
  };

  const PALETTE = ["#818cf8", "#10b981", "#f59e0b", "#38bdf8", "#f472b6", "#a78bfa", "#34d399", "#fb7185"];

  const activeSeries = new Set(["combined", "kis_allocation", "binance_futures", "binance_spot_hold"]);
  let currentData = null;

  function esc(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function num(val) {
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtPct(val, withSign = true) {
    const n = num(val);
    const sign = withSign && n > 0 ? "+" : "";
    return `${sign}${n.toFixed(2)}%`;
  }

  function fmtDate(iso) {
    if (!iso) return "--";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) {
      return String(iso).replace("T", " ").slice(0, 16) + " UTC";
    }
    const kst = new Date(dt.getTime() + 9 * 3600 * 1000);
    return kst.toISOString().replace("T", " ").slice(0, 16) + " KST";
  }

  function modeLabelKo(raw) {
    switch (String(raw || "").toUpperCase()) {
      case "LIVE": return "실전 운용 (LIVE)";
      case "OBSERVE": return "관찰 전용 (OBSERVE)";
      default: return "모의 운용 (PAPER)";
    }
  }

  function statusLabelKo(raw) {
    switch (String(raw || "").toLowerCase()) {
      case "accepted": return "채택";
      case "hold": return "관망";
      case "rejected": return "거절";
      default: return "메모";
    }
  }

  async function loadSnapshot() {
    try {
      const res = await fetch("./snapshot.json", { cache: "no-store" });
      if (res.status === 404) {
        return loadSampleFallback("실측 snapshot.json이 아직 배포되지 않아 샘플 데이터를 표시하고 있습니다.");
      }
      if (!res.ok) {
        return loadSampleFallback(`snapshot.json 응답 오류(HTTP ${res.status})로 샘플 데이터를 표시하고 있습니다.`);
      }
      const data = await res.json();
      return { data, isDemo: false, bannerText: null };
    } catch (_) {
      return loadSampleFallback("로컬 미리보기 또는 네트워크 제약으로 샘플 데이터를 표시하고 있습니다.");
    }
  }

  async function loadSampleFallback(bannerText) {
    const res = await fetch("./sample_snapshot.json", { cache: "no-store" });
    if (!res.ok) throw new Error(`sample_snapshot.json HTTP ${res.status}`);
    const data = await res.json();
    return { data, isDemo: true, bannerText };
  }

  function renderHero(data) {
    document.getElementById("mode-badge").textContent = modeLabelKo(data.mode_label);
    document.getElementById("updated-at").textContent = fmtDate(data.generated_at_utc);

    const ret = num(data.headline_return_pct);
    const heroRet = document.getElementById("headline-return");
    heroRet.textContent = fmtPct(ret);
    heroRet.className = `hero-return tabular ${ret >= 0 ? "pos" : "neg"}`;

    const rm = data.risk_metrics || {};
    document.getElementById("kpi-cur-dd").textContent = `${num(rm.portfolio_drawdown_pct).toFixed(2)}%`;
    document.getElementById("kpi-mdd").textContent = `${num(rm.max_drawdown_pct).toFixed(2)}%`;
    document.getElementById("kpi-hit-rate").textContent =
      rm.decision_hit_rate_pct != null ? fmtPct(rm.decision_hit_rate_pct, false) : "--";
    document.getElementById("active-sleeves-badge").textContent = `활성 ${rm.active_sleeves ?? 0}개`;
    document.getElementById("eval-meta").textContent =
      rm.evaluated_decisions > 0
        ? `채점 ${rm.evaluated_decisions}건 · 평균 ${fmtPct(rm.avg_decision_return_pct)}`
        : "전진 채점 대기 중";

    if (data.disclaimer_ko) {
      document.getElementById("disclaimer-text").textContent = data.disclaimer_ko;
    }
  }

  function renderPerfChart(data) {
    const stage = document.getElementById("perf-chart");
    const tooltip = document.getElementById("chart-tooltip");
    const seriesList = [];

    if (activeSeries.has("combined") && (data.combined_curve || []).length > 0) {
      seriesList.push({
        key: "combined",
        meta: SERIES_META.combined,
        pts: data.combined_curve.map(p => ({ date: p.date_utc, ts: new Date(p.date_utc).getTime(), val: num(p.index_value) })),
      });
    }

    for (const s of (data.sleeves || [])) {
      if (activeSeries.has(s.sleeve) && (s.curve || []).length > 0) {
        seriesList.push({
          key: s.sleeve,
          meta: SERIES_META[s.sleeve] || { label: s.label_ko, color: "#38bdf8", width: 2 },
          pts: s.curve.map(p => ({ date: p.date_utc, ts: new Date(p.date_utc).getTime(), val: num(p.index_value) })),
        });
      }
    }

    if (seriesList.length === 0) {
      stage.innerHTML = `<div class="empty">표시할 성과 곡선이 없습니다.</div>`;
      stage.appendChild(tooltip);
      return;
    }

    const w = Math.max(stage.clientWidth || 860, 320);
    const h = 290;
    const pad = { top: 20, right: 24, bottom: 32, left: 54 };
    const allPts = seriesList.flatMap(s => s.pts);
    const minTs = Math.min(...allPts.map(p => p.ts));
    const maxTs = Math.max(...allPts.map(p => p.ts));
    const minV = Math.min(98, ...allPts.map(p => p.val));
    const maxV = Math.max(102, ...allPts.map(p => p.val));
    const span = maxV - minV || 1;
    const lo = minV - span * 0.1;
    const hi = maxV + span * 0.1;

    const xOf = ts => maxTs === minTs ? (pad.left + w - pad.right) / 2 : pad.left + ((ts - minTs) / (maxTs - minTs)) * (w - pad.left - pad.right);
    const yOf = v => pad.top + ((hi - v) / (hi - lo)) * (h - pad.top - pad.bottom);

    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const val = lo + ((hi - lo) * i) / 4;
      const y = yOf(val);
      grid += `<line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="rgba(148,163,184,0.12)" stroke-dasharray="3,4" />`;
      grid += `<text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" fill="#64748b" font-size="11">${val.toFixed(1)}</text>`;
    }

    const baseY = yOf(100);
    grid += `<line x1="${pad.left}" y1="${baseY}" x2="${w - pad.right}" y2="${baseY}" stroke="rgba(148,163,184,0.34)" stroke-width="1" />`;

    let area = "";
    const combined = seriesList.find(s => s.key === "combined");
    if (combined && combined.pts.length > 1) {
      const dLine = combined.pts.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.ts).toFixed(1)},${yOf(p.val).toFixed(1)}`).join(" ");
      const firstX = xOf(combined.pts[0].ts).toFixed(1);
      const lastX = xOf(combined.pts[combined.pts.length - 1].ts).toFixed(1);
      area = `<defs><linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#818cf8" stop-opacity="0.22" />
        <stop offset="100%" stop-color="#818cf8" stop-opacity="0.0" />
      </linearGradient></defs>
      <path d="${dLine} L${lastX},${h - pad.bottom} L${firstX},${h - pad.bottom} Z" fill="url(#areaGrad)" />`;
    }

    const paths = seriesList.map(s => {
      const d = s.pts.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.ts).toFixed(1)},${yOf(p.val).toFixed(1)}`).join(" ");
      const last = s.pts[s.pts.length - 1];
      return `<path d="${d}" fill="none" stroke="${s.meta.color}" stroke-width="${s.meta.width}" stroke-linejoin="round" stroke-linecap="round" />` +
        `<circle cx="${xOf(last.ts).toFixed(1)}" cy="${yOf(last.val).toFixed(1)}" r="3.6" fill="${s.meta.color}" />`;
    }).join("");

    const startLabel = allPts.reduce((a, b) => a.ts < b.ts ? a : b).date.slice(0, 10);
    const endLabel = allPts.reduce((a, b) => a.ts > b.ts ? a : b).date.slice(0, 10);

    stage.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">
        ${grid}
        ${area}
        ${paths}
        <line id="crosshair" x1="0" y1="${pad.top}" x2="0" y2="${h - pad.bottom}" stroke="rgba(226,232,240,0.35)" stroke-dasharray="3,3" style="display:none" />
        <text x="${pad.left}" y="${h - 8}" fill="#64748b" font-size="11">${esc(startLabel)}</text>
        <text x="${w - pad.right}" y="${h - 8}" text-anchor="end" fill="#64748b" font-size="11">${esc(endLabel)}</text>
      </svg>
    `;
    stage.appendChild(tooltip);

    const crosshair = stage.querySelector("#crosshair");
    stage.onmousemove = (e) => {
      const rect = stage.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const svgX = (mx / rect.width) * w;
      if (crosshair) {
        crosshair.setAttribute("x1", svgX);
        crosshair.setAttribute("x2", svgX);
        crosshair.style.display = "block";
      }

      let dateStr = "";
      const rows = seriesList.map(s => {
        let best = s.pts[0];
        let bestDist = Infinity;
        for (const p of s.pts) {
          const d = Math.abs(xOf(p.ts) - svgX);
          if (d < bestDist) { bestDist = d; best = p; }
        }
        if (!dateStr) dateStr = best.date.slice(0, 10);
        const pct = best.val - 100;
        return `<div style="display:flex;justify-content:space-between;gap:14px;">
          <span><span style="color:${s.meta.color}">●</span> ${esc(s.meta.label)}</span>
          <strong class="tabular">${best.val.toFixed(2)} (${fmtPct(pct)})</strong>
        </div>`;
      }).join("");

      tooltip.innerHTML = `<div class="tooltip-date">${esc(dateStr)}</div>${rows}`;
      tooltip.style.display = "block";
      tooltip.style.left = Math.min(mx + 14, Math.max(8, rect.width - 220)) + "px";
      tooltip.style.top = "14px";
    };
    stage.onmouseleave = () => {
      tooltip.style.display = "none";
      if (crosshair) crosshair.style.display = "none";
    };
  }

  function renderDonut(items) {
    const donut = document.getElementById("donut-chart");
    const legend = document.getElementById("sleeve-legend");
    if (!items || items.length === 0) {
      donut.innerHTML = `<div class="empty">비중 없음</div>`;
      legend.innerHTML = "";
      return;
    }

    const r = 64;
    const c = 2 * Math.PI * r;
    let offset = 0;

    const slices = items.map((it, idx) => {
      const pct = Math.max(0, num(it.weight_pct));
      const len = (pct / 100) * c;
      const color = SERIES_META[it.category]?.color || PALETTE[idx % PALETTE.length];
      const seg = `<circle cx="88" cy="88" r="${r}" fill="none" stroke="${color}" stroke-width="22" stroke-dasharray="${len.toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 88 88)" />`;
      offset += len;
      return seg;
    }).join("");

    donut.innerHTML = `
      <svg viewBox="0 0 176 176" width="176" height="176" role="img" aria-label="슬리브 비중 도넛 차트">
        <circle cx="88" cy="88" r="${r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="22" />
        ${slices}
        <text x="88" y="84" text-anchor="middle" fill="#94a3b8" font-size="11">실전 비중</text>
        <text x="88" y="103" text-anchor="middle" fill="#f1f5f9" font-size="18" font-weight="700">100%</text>
      </svg>
    `;

    legend.innerHTML = items.map((it, idx) => {
      const color = SERIES_META[it.category]?.color || PALETTE[idx % PALETTE.length];
      const w = Math.max(0, Math.min(100, num(it.weight_pct)));
      return `
        <div class="bar-item">
          <div class="bar-top">
            <span class="bar-name"><span class="swatch" style="background:${color}"></span>${esc(it.label_ko)}</span>
            <strong class="tabular">${w.toFixed(2)}%</strong>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${w}%; background:${color}"></div></div>
        </div>
      `;
    }).join("");
  }

  function renderAssetBars(items) {
    const el = document.getElementById("asset-bars");
    if (!items || items.length === 0) {
      el.innerHTML = `<div class="empty">자산군 비중 데이터가 없습니다.</div>`;
      return;
    }
    el.innerHTML = items.map((it, idx) => {
      const color = PALETTE[idx % PALETTE.length];
      const w = Math.max(0, Math.min(100, num(it.weight_pct)));
      return `
        <div class="bar-item">
          <div class="bar-top">
            <span class="bar-name"><span class="swatch" style="background:${color}"></span>${esc(it.label_ko)}</span>
            <strong class="tabular">${w.toFixed(2)}%</strong>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${w}%; background:${color}"></div></div>
        </div>
      `;
    }).join("");
  }

  function renderSleeveCards(sleeves) {
    const grid = document.getElementById("sleeve-cards");
    grid.innerHTML = (sleeves || []).map(s => {
      const ret = num(s.cumulative_return_pct);
      const color = SERIES_META[s.sleeve]?.color || "#818cf8";
      return `
        <div class="sleeve-card">
          <div class="sleeve-top">
            <strong style="display:flex;align-items:center;gap:8px;">
              <span class="swatch" style="background:${color}"></span>
              ${esc(s.label_ko)}
            </strong>
            <span class="pill pill-muted tabular">비중 ${num(s.weight_pct).toFixed(1)}%</span>
          </div>
          <div class="sleeve-ret tabular ${ret >= 0 ? "pos" : "neg"}">${fmtPct(ret)}</div>
          <div class="sleeve-stats tabular">
            <span>현재 낙폭 ${num(s.current_drawdown_pct).toFixed(2)}%</span>
            <span>최대 낙폭 ${num(s.max_drawdown_pct).toFixed(2)}%</span>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderScorecard(data) {
    const chips = document.getElementById("scorecard-sleeve-rates");
    const rates = data.sleeve_hit_rates || [];
    chips.innerHTML = rates.map(r => {
      const hr = r.hit_rate_pct != null ? fmtPct(r.hit_rate_pct, false) : "--";
      return `<span class="pill pill-muted tabular">${esc(r.label_ko)} <strong>${esc(hr)}</strong> (${esc(r.evaluated)}건)</span>`;
    }).join("");

    const list = document.getElementById("scorecard-list");
    const rows = data.scorecard || [];
    if (rows.length === 0) {
      list.innerHTML = `<div class="empty">아직 채점 대상 의사결정이 없습니다.</div>`;
      return;
    }

    const hPill = (label, val) => {
      if (val == null) return `<span class="horizon-pill">${esc(label)} 대기</span>`;
      const n = num(val);
      return `<span class="horizon-pill tabular ${n >= 0 ? "pos" : "neg"}">${esc(label)} ${fmtPct(n)}</span>`;
    };

    list.innerHTML = rows.map(r => {
      const verdict = r.latest_hit === true
        ? `<span class="badge badge-accepted">적중</span>`
        : r.latest_hit === false
          ? `<span class="badge badge-rejected">빗나감</span>`
          : `<span class="badge badge-note">채점 대기</span>`;
      return `
        <article class="scorecard-row">
          <div class="scorecard-main">
            <div class="journal-meta">
              <div class="journal-badges">
                ${verdict}
                <strong style="color:#e2e8f0;">${esc(r.role_label_ko)}</strong>
                <span>· ${esc(SERIES_META[r.sleeve]?.label || r.sleeve)}</span>
              </div>
              <span class="tabular">${esc(r.date_utc)}</span>
            </div>
            <p class="journal-text">${esc(r.summary)}</p>
          </div>
          <div class="scorecard-horizons">
            ${hPill("T+1일", r.horizon_1d_pct)}
            ${hPill("T+7일", r.horizon_7d_pct)}
            ${hPill("T+30일", r.horizon_30d_pct)}
          </div>
        </article>
      `;
    }).join("");
  }

  function renderJournal(entries) {
    const list = document.getElementById("journal-list");
    if (!entries || entries.length === 0) {
      list.innerHTML = `<div class="empty">공개 가능한 투자 일지가 없습니다.</div>`;
      return;
    }
    list.innerHTML = entries.map(e => `
      <article class="journal-item">
        <div class="journal-meta">
          <div class="journal-badges">
            <span class="badge badge-${esc(e.status)}">${esc(statusLabelKo(e.status))}</span>
            <strong style="color:#e2e8f0;">${esc(e.role_label_ko)}</strong>
            <span>· ${esc(SERIES_META[e.sleeve]?.label || e.sleeve)}</span>
          </div>
          <span class="tabular">${esc(fmtDate(e.date_utc))}</span>
        </div>
        <p class="journal-text">${esc(e.summary)}</p>
      </article>
    `).join("");
  }

  function bindToggles() {
    document.querySelectorAll("#curve-toggles .chip").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.series;
        if (activeSeries.has(key)) {
          if (activeSeries.size === 1) return;
          activeSeries.delete(key);
          btn.classList.remove("active");
        } else {
          activeSeries.add(key);
          btn.classList.add("active");
        }
        if (currentData) renderPerfChart(currentData);
      });
    });
  }

  window.addEventListener("resize", () => {
    if (currentData) renderPerfChart(currentData);
  });

  loadSnapshot().then(({ data, isDemo, bannerText }) => {
    currentData = data;
    if (isDemo) {
      const banner = document.getElementById("demo-banner");
      if (bannerText) banner.textContent = bannerText;
      banner.classList.remove("hidden");
    }
    renderHero(data);
    renderPerfChart(data);
    renderDonut(data.sleeve_allocation);
    renderAssetBars(data.asset_class_allocation);
    renderSleeveCards(data.sleeves);
    renderScorecard(data);
    renderJournal(data.journal);
    bindToggles();
  }).catch(() => {
    document.getElementById("perf-chart").innerHTML = `<div class="empty">스냅샷을 불러오지 못했습니다.</div>`;
  });
})();
