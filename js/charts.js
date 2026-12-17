/* ==========================================================================
   INTERACTIVE SVG CHARTS & MONTHLY P&L CALENDAR (Zero External Dependencies)
   ========================================================================== */
window.TJ = window.TJ || {};

window.TJ.Charts = (function () {
  function renderEquityCurve(container, points, mode = 'USD') {
    if (!container) return;
    if (!points || points.length === 0) {
      container.innerHTML = `<div class="empty-state">暫時未有已平倉交易，匯入 IBKR CSV 或新增交易後就會自動畫出資金曲線。</div>`;
      return;
    }

    const data = [{ date: 'Start', symbol: 'Initial', tradePnl: 0, cumPnl: 0, tradeR: 0, cumR: 0 }, ...points];
    const values = data.map((d) => (mode === 'R' ? d.cumR : d.cumPnl));

    const W = 760;
    const H = 240;
    const padL = 62;
    const padR = 18;
    const padT = 16;
    const padB = 30;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    let minV = Math.min(0, ...values);
    let maxV = Math.max(0, ...values);
    if (maxV === minV) {
      maxV += 100;
      minV -= 100;
    }
    const span = maxV - minV;
    minV -= span * 0.08;
    maxV += span * 0.08;

    const xOf = (i) => padL + (i / Math.max(1, data.length - 1)) * innerW;
    const yOf = (v) => padT + ((maxV - v) / (maxV - minV)) * innerH;

    const lastVal = values[values.length - 1];
    const strokeColor = lastVal >= 0 ? '#10b981' : '#ef4444';
    const gradId = 'eqGrad_' + Math.random().toString(36).slice(2, 7);

    const pathD = data
      .map((d, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(values[i]).toFixed(1)}`)
      .join(' ');
    const areaD = `${pathD} L ${xOf(data.length - 1).toFixed(1)} ${yOf(0).toFixed(1)} L ${xOf(0).toFixed(1)} ${yOf(0).toFixed(1)} Z`;

    // Y-axis ticks (4 levels)
    const yTicks = [];
    for (let i = 0; i <= 4; i++) {
      const v = minV + ((maxV - minV) * i) / 4;
      const label =
        mode === 'R'
          ? `${v >= 0 ? '+' : ''}${v.toFixed(1)}R`
          : `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
      yTicks.push({ y: yOf(v), label });
    }

    const zeroY = yOf(0);

    const dotsHtml = data
      .map((d, i) => {
        if (i === 0) return '';
        const cx = xOf(i).toFixed(1);
        const cy = yOf(values[i]).toFixed(1);
        const dotColor = (mode === 'R' ? d.tradeR : d.tradePnl) >= 0 ? '#10b981' : '#ef4444';
        return `<circle class="eq-dot" data-idx="${i}" cx="${cx}" cy="${cy}" r="4.5" fill="${dotColor}" stroke="#090c12" stroke-width="1.5" style="cursor:pointer;" />`;
      })
      .join('');

    container.innerHTML = `
      <div class="chart-box">
        <svg viewBox="0 0 ${W} ${H}" width="100%" height="240" preserveAspectRatio="none" style="display:block;overflow:visible;">
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.28" />
              <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.01" />
            </linearGradient>
          </defs>
          ${yTicks
            .map(
              (t) => `
            <line x1="${padL}" y1="${t.y.toFixed(1)}" x2="${W - padR}" y2="${t.y.toFixed(1)}" stroke="#192233" stroke-width="1" />
            <text x="${padL - 8}" y="${(t.y + 4).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="10.5" font-family="JetBrains Mono, monospace">${t.label}</text>
          `
            )
            .join('')}
          <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="#334155" stroke-dasharray="4 4" stroke-width="1" />
          <path d="${areaD}" fill="url(#${gradId})" />
          <path d="${pathD}" fill="none" stroke="${strokeColor}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
          ${dotsHtml}
          <text x="${padL}" y="${H - 6}" fill="#64748b" font-size="10.5" font-family="JetBrains Mono, monospace">${data[1] ? data[1].date : ''}</text>
          <text x="${W - padR}" y="${H - 6}" text-anchor="end" fill="#64748b" font-size="10.5" font-family="JetBrains Mono, monospace">${data[data.length - 1].date}</text>
        </svg>
        <div class="chart-tooltip"></div>
      </div>
    `;

    const tooltip = container.querySelector('.chart-tooltip');
    const dots = container.querySelectorAll('.eq-dot');
    dots.forEach((dot) => {
      dot.addEventListener('mouseenter', (e) => {
        const idx = parseInt(dot.getAttribute('data-idx'), 10);
        const item = data[idx];
        const fmt = window.TJ.Analytics.formatMoney;
        tooltip.innerHTML = `
          <div style="font-weight:700;margin-bottom:2px;">${item.symbol} <span class="text-muted" style="font-weight:400;">(${item.date})</span></div>
          <div class="mono">單筆盈虧：<span class="${item.tradePnl >= 0 ? 'pos' : 'neg'}">${fmt(item.tradePnl, true)}</span> (${window.TJ.Analytics.formatR(item.tradeR)})</div>
          <div class="mono">累計盈虧：<span class="${item.cumPnl >= 0 ? 'pos' : 'neg'}">${fmt(item.cumPnl, true)}</span> (${window.TJ.Analytics.formatR(item.cumR)})</div>
        `;
        tooltip.style.display = 'block';
        const rect = container.getBoundingClientRect();
        const x = Math.min(rect.width - 210, Math.max(8, e.clientX - rect.left + 12));
        const y = Math.max(8, e.clientY - rect.top - 64);
        tooltip.style.left = `${x}px`;
        tooltip.style.top = `${y}px`;
      });
      dot.addEventListener('mouseleave', () => {
        tooltip.style.display = 'none';
      });
    });
  }

  function renderHorizontalBars(items) {
    if (!items || items.length === 0) {
      return `<div class="empty-state" style="padding:20px;">未有足夠數據。</div>`;
    }
    const maxAbs = Math.max(1, ...items.map((i) => Math.abs(i.netPnl)));
    const fmt = window.TJ.Analytics.formatMoney;
    return items
      .slice(0, 8)
      .map((item) => {
        const pct = Math.max(4, Math.round((Math.abs(item.netPnl) / maxAbs) * 100));
        const color = item.netPnl >= 0 ? 'var(--green)' : 'var(--red)';
        return `
          <div class="bar-row">
            <div style="font-weight:600;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${item.label}">
              ${item.label}
              <div style="font-size:10.5px;color:var(--text-muted);font-weight:400;">${item.trades} 筆 · 勝率 ${item.winRate}%</div>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width:${pct}%;background:${color};"></div>
            </div>
            <div class="mono ${item.netPnl >= 0 ? 'pos' : 'neg'}" style="text-align:right;font-size:12.5px;font-weight:600;">
              ${fmt(item.netPnl, true)}
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderMonthlyCalendar(trades, year, monthIndex) {
    const byDay = window.TJ.Analytics.getMonthlyCalendarData(trades, year, monthIndex);
    const firstDay = new Date(year, monthIndex, 1).getDay(); // 0=Sun
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const dows = ['日', '一', '二', '三', '四', '五', '六'];

    let html = `<div class="cal-grid">`;
    for (const d of dows) {
      html += `<div class="cal-dow">${d}</div>`;
    }
    for (let i = 0; i < firstDay; i++) {
      html += `<div class="cal-cell empty"></div>`;
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const info = byDay[day];
      if (info) {
        const cls = info.pnl >= 0 ? 'win' : 'loss';
        const sign = info.pnl >= 0 ? '+' : '-';
        const amt = Math.abs(info.pnl) >= 1000
          ? `${sign}$${(Math.abs(info.pnl) / 1000).toFixed(1)}k`
          : `${sign}$${Math.abs(info.pnl).toFixed(0)}`;
        html += `
          <div class="cal-cell ${cls}" title="${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}：${window.TJ.Analytics.formatMoney(info.pnl, true)}（共 ${info.count} 筆交易）">
            <div class="cal-day">${day}</div>
            <div class="cal-pnl mono ${info.pnl >= 0 ? 'pos' : 'neg'}">${amt}</div>
            <div class="cal-cnt">${info.count} 筆</div>
          </div>
        `;
      } else {
        html += `<div class="cal-cell"><div class="cal-day">${day}</div></div>`;
      }
    }
    html += `</div>`;
    return html;
  }

  return {
    renderEquityCurve,
    renderHorizontalBars,
    renderMonthlyCalendar,
  };
})();
