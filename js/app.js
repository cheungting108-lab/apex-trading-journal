/* ==========================================================================
   MAIN APPLICATION CONTROLLER (8 Tabs Inspired by The DT Journal)
   ========================================================================== */
window.TJ = window.TJ || {};

window.TJ.App = (function () {
  const ui = {
    tab: 'dashboard',
    accountId: 'ALL',
    timeframe: 'ALL',
    rulePhase: 'Before',
    routineStage: 'pre', // 'pre' | 'intra' | 'post' | 'weekend'
    equityMode: 'USD', // 'USD' | 'R'
    labSubTab: 'strategies', // 'strategies' | 'rules' | 'psychology' | 'tags'
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    // Trade Log filters & pagination
    search: '',
    monthFilter: 'ALL',
    statusFilter: 'ALL',
    strategyFilter: 'ALL',
    reviewedFilter: 'ALL',
    page: 1,
    pageSize: 50,
    selectedIds: new Set(),
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderMarketLightBadge(val) {
    if (!val) return '';
    if (val.includes('🟢')) return `<span class="badge badge-green" title="${esc(val)}">🟢 綠燈</span>`;
    if (val.includes('🟡')) return `<span class="badge badge-amber" title="${esc(val)}">🟡 黃燈</span>`;
    if (val.includes('🔴')) return `<span class="badge badge-red" title="${esc(val)}">🔴 紅燈</span>`;
    return `<span class="badge badge-neutral">${esc(val)}</span>`;
  }

  function getFilteredTrades() {
    const state = window.TJ.Store.get();
    const list = window.TJ.Analytics.filterTrades(state.trades, {
      accountId: ui.accountId,
      timeframe: ui.timeframe,
    });
    // Always sort newest to oldest (由近至遠): latest exitDate (or entryDate if Open), then exact execution timestamp
    return list.slice().sort((a, b) => {
      const dateA = a.exitDate || a.entryDate || '';
      const dateB = b.exitDate || b.entryDate || '';
      if (dateB !== dateA) return dateB.localeCompare(dateA);
      const tsA = (a.executions && a.executions[0] && a.executions[0].dateTime) || a.entryDate || '';
      const tsB = (b.executions && b.executions[0] && b.executions[0].dateTime) || b.entryDate || '';
      if (tsB !== tsA) return tsB.localeCompare(tsA);
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
  }

  function syncTopbarFilters() {
    const state = window.TJ.Store.get();
    const accSel = document.getElementById('globalAccountFilter');
    accSel.innerHTML =
      `<option value="ALL">全部帳戶 (${state.accounts.length})</option>` +
      state.accounts
        .map((a) => `<option value="${esc(a.id)}" ${a.id === ui.accountId ? 'selected' : ''}>${esc(a.name)}</option>`)
        .join('');
    document.getElementById('globalTimeframeFilter').value = ui.timeframe;
  }

  function render() {
    syncTopbarFilters();
    document.querySelectorAll('#mainNav .nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === ui.tab);
    });

    const main = document.getElementById('mainContent');
    switch (ui.tab) {
      case 'dashboard':
        renderDashboard(main);
        break;
      case 'sizing':
        if (window.TJ.PositionManager) window.TJ.PositionManager.render(main);
        break;
      case 'tradelog':
        renderTradeLog(main);
        break;
      case 'daily':
        renderDailyJournal(main);
        break;
      case 'insights':
        renderInsights(main);
        break;
      case 'analysis':
        renderAnalysis(main);
        break;
      case 'lab':
        renderTradingLab(main);
        break;
      case 'goals':
        renderGoals(main);
        break;
      case 'settings':
        renderSettings(main);
        break;
      default:
        renderDashboard(main);
    }
  }

  /* ------------------------------------------------------------------------
     TAB 1: DASHBOARD
     ------------------------------------------------------------------------ */
  function renderExitSimCard(sim) {
    const fmt = window.TJ.Analytics.formatMoney;
    const fmtR = window.TJ.Analytics.formatR;
    if (!sim || sim.sampleSize === 0) {
      return `
        <div class="card mb-20" style="border-color:rgba(168, 85, 247, 0.35);">
          <div class="card-header">
            <div>
              <div class="card-title">🧪 7R vs +3R–5R 出場對照模擬（近 30 筆含 MFE 交易）</div>
              <div class="card-subtitle">用你自己嘅真實 MFE（最高浮盈 R）數據驗證：+3R/+5R 減倉 15% 定死等 +7R 總淨值更高</div>
            </div>
            <span class="badge badge-purple">尚無 MFE 樣本</span>
          </div>
          <div class="empty-state" style="padding:18px;">請喺「交易紀錄」點開已平倉交易，填寫 <strong>初始止蝕價</strong> 同 <strong>最高浮盈 MFE (R)</strong>，系統就會自動幫你跑出對照結果！</div>
        </div>
      `;
    }

    const bestStrategy = [
      { name: '實際表現', r: sim.actualR, usd: sim.actualUsd },
      { name: '+3R 減倉 15%', r: sim.trim3R, usd: sim.trim3Usd },
      { name: '+5R 減倉 15%', r: sim.trim5R, usd: sim.trim5Usd },
      { name: '死等 +7R 減倉 15%', r: sim.trim7R, usd: sim.trim7Usd },
    ].sort((a, b) => b.r - a.r)[0];

    return `
      <div class="card mb-20" style="border-color:rgba(168, 85, 247, 0.4);">
        <div class="card-header">
          <div>
            <div class="card-title">🧪 7R vs +3R–5R 出場對照模擬（近 ${sim.sampleSize} 筆含 MFE 交易）</div>
            <div class="card-subtitle">觸及 +3R：${sim.hit3Count} 筆 · 觸及 +5R：${sim.hit5Count} 筆 · 觸及 +7R：${sim.hit7Count} 筆</div>
          </div>
          <span class="badge badge-purple">目前最佳：${esc(bestStrategy.name)} (${fmtR(bestStrategy.r)})</span>
        </div>
        <div class="grid-4">
          <div class="kpi-card" style="background:var(--bg-surface-2);">
            <div class="kpi-label">實際出場結果</div>
            <div class="kpi-value mono ${sim.actualR >= 0 ? 'pos' : 'neg'}">${fmtR(sim.actualR)}</div>
            <div class="kpi-sub mono">${fmt(sim.actualUsd, true)}</div>
          </div>
          <div class="kpi-card" style="background:var(--bg-surface-2);${bestStrategy.name === '+3R 減倉 15%' ? 'border-color:var(--green);' : ''}">
            <div class="kpi-label">模擬：+3R 減倉 15%</div>
            <div class="kpi-value mono ${sim.trim3R >= 0 ? 'pos' : 'neg'}">${fmtR(sim.trim3R)}</div>
            <div class="kpi-sub mono">${fmt(sim.trim3Usd, true)}（差值 ${fmtR(sim.trim3R - sim.actualR)}）</div>
          </div>
          <div class="kpi-card" style="background:var(--bg-surface-2);${bestStrategy.name === '+5R 減倉 15%' ? 'border-color:var(--green);' : ''}">
            <div class="kpi-label">模擬：+5R 減倉 15%</div>
            <div class="kpi-value mono ${sim.trim5R >= 0 ? 'pos' : 'neg'}">${fmtR(sim.trim5R)}</div>
            <div class="kpi-sub mono">${fmt(sim.trim5Usd, true)}（差值 ${fmtR(sim.trim5R - sim.actualR)}）</div>
          </div>
          <div class="kpi-card" style="background:var(--bg-surface-2);${bestStrategy.name === '死等 +7R 減倉 15%' ? 'border-color:var(--green);' : ''}">
            <div class="kpi-label">模擬：死等 +7R 減 15%</div>
            <div class="kpi-value mono ${sim.trim7R >= 0 ? 'pos' : 'neg'}">${fmtR(sim.trim7R)}</div>
            <div class="kpi-sub mono">${fmt(sim.trim7Usd, true)}（差值 ${fmtR(sim.trim7R - sim.actualR)}）</div>
          </div>
        </div>
      </div>
    `;
  }

  function renderDashboard(main) {
    const state = window.TJ.Store.get();
    const trades = getFilteredTrades();
    const stats = window.TJ.Analytics.computeSummary(trades);
    const fmt = window.TJ.Analytics.formatMoney;

    // Multi-Account Balance Cards
    const accountCardsHtml = state.accounts
      .map((acc) => {
        const accClosed = state.trades.filter((t) => t.accountId === acc.id && t.status === 'Closed');
        const pnl = accClosed.reduce((s, t) => s + (t.netPnl || 0), 0);
        const bal = (acc.startingBalance || 0) + pnl;
        const pct = acc.startingBalance > 0 ? (pnl / acc.startingBalance) * 100 : 0;
        return `
          <div class="account-card">
            <div class="account-card-top">
              <span class="account-name">${esc(acc.name)}</span>
              <span class="account-broker">${esc(acc.broker)}</span>
            </div>
            <div class="account-balance mono">${fmt(bal)}</div>
            <div class="flex-between" style="font-size:12px;">
              <span class="mono ${pnl >= 0 ? 'pos' : 'neg'}" style="font-weight:600;">${fmt(pnl, true)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)</span>
              <span class="text-muted">已平倉 ${accClosed.length} 筆</span>
            </div>
          </div>
        `;
      })
      .join('');

    const rulesInPhase = state.rules.filter((r) => r.phase === ui.rulePhase);
    const monthLabel = `${ui.calYear} 年 ${ui.calMonth + 1} 月`;

    // Daily SOP Routine stats (exclude weekend steps from daily progress bar)
    const allRoutine = (state.routine && state.routine.steps) || [];
    const dailySteps = allRoutine.filter((s) => s.stage !== 'weekend');
    const dailyDone = dailySteps.filter((s) => s.checked).length;
    const dailyPct = dailySteps.length > 0 ? Math.round((dailyDone / dailySteps.length) * 100) : 0;
    const stageSteps = allRoutine.filter((s) => s.stage === ui.routineStage);

    const actionBtnLabel = {
      jarvis: '🤖 匯入簡報',
      ibkr: '📥 匯入 IB CSV',
      tradelog: '📝 去交易紀錄',
      daily: '📓 去每日日誌',
      insights: '📊 去數據洞察',
      analysis: '🧭 去大市分析',
      settings: '⚙️ 去系統設定',
    };

    // Risk Guardrails (Anti-December Overtrading & Loss Streak Alert + Dynamic Trim Hint)
    const guard = window.TJ.Analytics.evaluateRiskGuardrails(state.trades, state.accounts, state.dailyEntries);
    const trimTipHtml =
      guard.currentLight === 'GREEN'
        ? `<div class="mt-12" style="padding-top:8px;border-top:1px solid var(--border-subtle);font-size:12.5px;color:#6ee7b7;">🎯 <strong>減倉提示（🟢 綠燈強市）</strong>：龍頭股順風，可試將初步止盈拉去 <strong>+5R 至 +7R</strong>，等盈利空間真正拉開！</div>`
        : guard.currentLight === 'YELLOW' || guard.currentLight === 'RED'
        ? `<div class="mt-12" style="padding-top:8px;border-top:1px solid var(--border-subtle);font-size:12.5px;color:#fcd34d;">🎯 <strong>減倉提示（${guard.currentLight === 'RED' ? '🔴 紅燈防禦市' : '🟡 黃燈震盪市'}）</strong>：縮返去 <strong>+3R 至 +4R</strong> 先鎖定少少利潤同推保本！</div>`
        : `<div class="mt-12" style="padding-top:8px;border-top:1px solid var(--border-subtle);font-size:12.5px;color:var(--text-secondary);">🎯 <strong>動態減倉提示</strong>：🟢 綠燈強市（龍頭股順風）初步止盈拉去 <strong>+5R 至 +7R</strong>；🟡 黃燈／🔴 紅燈震盪市縮返去 <strong>+3R 至 +4R</strong> 先鎖定少少利潤同保本。</div>`;

    const guardBannerHtml = `
      <div class="card mb-16" style="padding:12px 16px;border-color:${guard.alerts.length > 0 ? 'rgba(239, 68, 68, 0.65)' : 'rgba(16, 185, 129, 0.3)'};background:${guard.alerts.length > 0 ? 'rgba(239, 68, 68, 0.08)' : 'var(--bg-surface)'};">
        <div class="flex-between" style="gap:10px;">
          <div class="flex-row" style="gap:10px;">
            <strong style="font-size:13.5px;">🛡️ 紅綠燈風控雷達</strong>
            <span class="badge badge-neutral mono">本月已開倉：${guard.monthCount} 筆</span>
            <span class="badge ${guard.currentLossStreak >= 5 ? 'badge-red' : guard.currentLossStreak >= 3 ? 'badge-amber' : 'badge-green'} mono">當前連輸：${guard.currentLossStreak} 筆</span>
            <span class="badge ${guard.riskViolations.length > 0 ? 'badge-red' : 'badge-green'}">風險違規：${guard.riskViolations.length} 筆</span>
          </div>
          <div class="flex-row" style="gap:8px;">
            <span class="text-muted" style="font-size:11.5px;">紅燈上限 0.25% · 黃燈 0.30% · 綠燈 0.50% · 連輸 5 筆停手</span>
            <button class="btn ${guard.currentLossStreak >= 5 ? 'btn-danger' : 'btn-ghost'} btn-xs" id="btnOpenCooldownGuide">🛑 連輸停手指引</button>
          </div>
        </div>
        ${trimTipHtml}
        ${
          guard.alerts.length > 0
            ? `<div class="mt-12" style="display:flex;flex-direction:column;gap:6px;">
                ${guard.alerts
                  .map(
                    (al) =>
                      `<div style="font-size:13px;font-weight:600;color:${al.level === 'danger' ? '#fca5a5' : '#fcd34d'};">${esc(al.text)}</div>`
                  )
                  .join('')}
              </div>`
            : ''
        }
      </div>
    `;

    main.innerHTML = `
      ${guardBannerHtml}
      <!-- Daily Trading Workflow SOP Card -->
      <div class="card mb-16" style="border-color:rgba(6, 182, 212, 0.35);">
        <div class="card-header">
          <div>
            <div class="card-title">🧭 每日交易實戰流程（跟住做 SOP）</div>
            <div class="card-subtitle">今日日常進度：<strong class="mono">${dailyDone} / ${dailySteps.length}</strong> 步（${dailyPct}%）· 每日自動重置並同步手機</div>
          </div>
          <div class="segmented" id="routineStageToggle">
            <button class="${ui.routineStage === 'pre' ? 'active' : ''}" data-stage="pre">1. 盤前 (20:30)</button>
            <button class="${ui.routineStage === 'intra' ? 'active' : ''}" data-stage="intra">2. 盤中</button>
            <button class="${ui.routineStage === 'post' ? 'active' : ''}" data-stage="post">3. 盤後</button>
            <button class="${ui.routineStage === 'weekend' ? 'active' : ''}" data-stage="weekend">4. 週末覆盤</button>
          </div>
        </div>
        <div class="progress-track mb-16"><div class="progress-fill" style="width:${dailyPct}%;"></div></div>
        <div>
          ${stageSteps
            .map(
              (st) => `
            <div class="rule-item ${st.checked ? 'checked' : ''}" data-sop-id="${esc(st.id)}" style="justify-content:space-between;align-items:center;">
              <label class="flex-row" style="cursor:pointer;flex:1;gap:10px;align-items:flex-start;">
                <input type="checkbox" ${st.checked ? 'checked' : ''} />
                <span style="font-size:13px;">${esc(st.text)}</span>
              </label>
              ${
                st.action && actionBtnLabel[st.action]
                  ? `<button class="btn btn-ghost btn-xs" data-sop-action="${esc(st.action)}" style="margin-left:8px;">${actionBtnLabel[st.action]}</button>`
                  : ''
              }
            </div>
          `
            )
            .join('')}
        </div>
        <div class="mt-12 flex-between">
          <span class="text-muted" style="font-size:11.5px;">提示：點選右側快捷掣可直接開啟對應工具，完成後打勾即自動雲端同步</span>
          <button class="btn btn-ghost btn-xs" id="btnResetRoutine">重置今日流程</button>
        </div>
      </div>

      <!-- Account Cards -->
      <div class="grid-${Math.min(3, Math.max(1, state.accounts.length))} mb-16">
        ${accountCardsHtml}
      </div>

      <!-- 6 Core KPI Cards -->
      <div class="grid-6 mb-20">
        <div class="kpi-card">
          <div class="kpi-label">淨盈虧</div>
          <div class="kpi-value mono ${stats.netPnl >= 0 ? 'pos' : 'neg'}">${fmt(stats.netPnl, true)}</div>
          <div class="kpi-sub">總手續費：${fmt(stats.totalCommissions)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">勝率</div>
          <div class="kpi-value mono">${stats.winRate}%</div>
          <div class="kpi-sub">${stats.winnersCount} 贏 / ${stats.losersCount} 輸</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">平均 R 倍數</div>
          <div class="kpi-value mono ${stats.avgR >= 0 ? 'pos' : 'neg'}">${window.TJ.Analytics.formatR(stats.avgR)}</div>
          <div class="kpi-sub">累計：${window.TJ.Analytics.formatR(stats.totalR)}（${stats.rSampleCount} 筆）</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">平均盈利</div>
          <div class="kpi-value mono pos">${fmt(stats.avgWin)}</div>
          <div class="kpi-sub">平均持倉：${stats.avgHoldWin} 日</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">平均虧損</div>
          <div class="kpi-value mono neg">${fmt(-stats.avgLoss)}</div>
          <div class="kpi-sub">平均持倉：${stats.avgHoldLoss} 日</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">總交易筆數</div>
          <div class="kpi-value mono">${stats.totalTrades}</div>
          <div class="kpi-sub">持倉中 ${stats.openCount} · 已覆盤 ${stats.reviewedPct}%</div>
        </div>
      </div>

      <!-- Equity Curve + Trading Rules Checklist -->
      <div class="grid-dash mb-20">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">累計資金曲線</div>
              <div class="card-subtitle">累計淨盈虧 / 累計 R 倍數走勢（滑鼠懸停查看每筆美股）</div>
            </div>
            <div class="segmented" id="eqModeToggle">
              <button class="${ui.equityMode === 'USD' ? 'active' : ''}" data-mode="USD">美元 ($)</button>
              <button class="${ui.equityMode === 'R' ? 'active' : ''}" data-mode="R">R 倍數</button>
            </div>
          </div>
          <div id="dashEquityChart"></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">交易規則檢查表</div>
              <div class="card-subtitle">盤前 / 盤中 / 盤後紀律檢查</div>
            </div>
            <div class="segmented" id="rulePhaseToggle">
              <button class="${ui.rulePhase === 'Before' ? 'active' : ''}" data-phase="Before">盤前</button>
              <button class="${ui.rulePhase === 'During' ? 'active' : ''}" data-phase="During">盤中</button>
              <button class="${ui.rulePhase === 'After' ? 'active' : ''}" data-phase="After">盤後</button>
            </div>
          </div>
          <div>
            ${
              rulesInPhase.length === 0
                ? `<div class="empty-state" style="padding:20px;">此階段未有規則，可於 Trading Lab 新增。</div>`
                : rulesInPhase
                    .map(
                      (r) => `
                  <label class="rule-item ${r.checked ? 'checked' : ''}" data-rule-id="${esc(r.id)}">
                    <input type="checkbox" ${r.checked ? 'checked' : ''} />
                    <span style="font-size:13px;">${esc(r.text)}</span>
                  </label>
                `
                    )
                    .join('')
            }
          </div>
          <div class="mt-12 flex-between">
            <button class="btn btn-ghost btn-xs" id="btnResetChecklist">重置今日 Checklist</button>
            <button class="btn btn-ghost btn-xs" id="btnGoLabRules">管理規則 →</button>
          </div>
        </div>
      </div>

      <!-- Monthly P&L Calendar + Recent Trades -->
      <div class="grid-dash">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">月度盈虧日曆 — ${monthLabel}</div>
              <div class="card-subtitle">每日平倉紅綠盈虧一覽</div>
            </div>
            <div class="flex-row">
              <button class="btn btn-ghost btn-xs" id="btnCalPrev">◀</button>
              <button class="btn btn-ghost btn-xs" id="btnCalNext">▶</button>
            </div>
          </div>
          ${window.TJ.Charts.renderMonthlyCalendar(trades, ui.calYear, ui.calMonth)}
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">最近交易</div>
              <div class="card-subtitle">點擊任何一筆進入覆盤 / 填寫初始止蝕價</div>
            </div>
            <button class="btn btn-ghost btn-xs" id="btnViewAllTrades">查看全部 →</button>
          </div>
          ${
            trades.length === 0
              ? `<div class="empty-state" style="padding:24px;">未有交易紀錄，按右上角 <strong>匯入 IB CSV</strong> 匯入！</div>`
              : trades
                  .slice(0, 6)
                  .map((t) => {
                    const rm = window.TJ.Analytics.getTradeRiskMetrics(t);
                    return `
                      <div class="flex-between" data-open-trade="${esc(t.id)}" style="padding:10px 8px;border-bottom:1px solid var(--border-subtle);cursor:pointer;">
                        <div>
                          <span class="ticker-cell">${esc(t.symbol)}</span>
                          <span class="badge ${t.side === 'Long' ? 'badge-green' : 'badge-red'}" style="margin-left:6px;">${t.side === 'Long' ? '做多' : '做空'}</span>
                          ${t.status === 'Open' ? `<span class="badge badge-amber">持倉中</span>` : ''}
                          <div class="text-muted" style="font-size:11.5px;">${t.entryDate} · ${t.shares} 股</div>
                        </div>
                        <div style="text-align:right;">
                          <div class="mono ${t.netPnl >= 0 ? 'pos' : 'neg'}" style="font-weight:700;">${t.status === 'Closed' ? fmt(t.netPnl, true) : '持倉中'}</div>
                          <div class="mono text-muted" style="font-size:11.5px;">${window.TJ.Analytics.formatR(rm.rMultiple)}</div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </div>
    `;

    // Render SVG Equity Curve
    window.TJ.Charts.renderEquityCurve(
      document.getElementById('dashEquityChart'),
      stats.equityCurve,
      ui.equityMode
    );

    // Bind Cooldown Guide button
    const btnCooldown = document.getElementById('btnOpenCooldownGuide');
    if (btnCooldown) {
      btnCooldown.onclick = () => {
        window.TJ.Modals.openCooldownGuideModal((targetTab) => {
          ui.tab = targetTab;
          render();
        });
      };
    }

    // Bind Daily SOP Workflow events
    document.querySelectorAll('#routineStageToggle button').forEach((b) => {
      b.onclick = () => {
        ui.routineStage = b.getAttribute('data-stage');
        render();
      };
    });
    document.querySelectorAll('[data-sop-id] input[type="checkbox"]').forEach((chk) => {
      chk.onchange = () => {
        const sid = chk.closest('[data-sop-id]').getAttribute('data-sop-id');
        window.TJ.Store.update((s) => {
          const item = (s.routine && s.routine.steps || []).find((x) => x.id === sid);
          if (item) item.checked = chk.checked;
        });
        render();
      };
    });
    document.querySelectorAll('[data-sop-action]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const act = btn.getAttribute('data-sop-action');
        if (act === 'jarvis') {
          window.TJ.Modals.openJarvisImportModal(() => {
            ui.tab = 'daily';
            render();
          });
        } else if (act === 'ibkr') {
          window.TJ.Modals.openIBKRImportModal(render);
        } else {
          ui.tab = act;
          render();
        }
      };
    });
    document.getElementById('btnResetRoutine').onclick = () => {
      window.TJ.Store.update((s) => {
        if (s.routine && Array.isArray(s.routine.steps)) {
          s.routine.steps.forEach((st) => (st.checked = false));
        }
      });
      render();
    };

    // Bind events
    document.querySelectorAll('#eqModeToggle button').forEach((b) => {
      b.onclick = () => {
        ui.equityMode = b.getAttribute('data-mode');
        render();
      };
    });
    document.querySelectorAll('#rulePhaseToggle button').forEach((b) => {
      b.onclick = () => {
        ui.rulePhase = b.getAttribute('data-phase');
        render();
      };
    });
    document.querySelectorAll('[data-rule-id] input[type="checkbox"]').forEach((chk) => {
      chk.onchange = () => {
        const rid = chk.closest('[data-rule-id]').getAttribute('data-rule-id');
        window.TJ.Store.update((s) => {
          const r = s.rules.find((x) => x.id === rid);
          if (r) r.checked = chk.checked;
        });
        render();
      };
    });
    document.getElementById('btnResetChecklist').onclick = () => {
      window.TJ.Store.update((s) => s.rules.forEach((r) => (r.checked = false)));
      render();
    };
    document.getElementById('btnGoLabRules').onclick = () => {
      ui.tab = 'lab';
      ui.labSubTab = 'rules';
      render();
    };
    document.getElementById('btnCalPrev').onclick = () => {
      ui.calMonth--;
      if (ui.calMonth < 0) {
        ui.calMonth = 11;
        ui.calYear--;
      }
      render();
    };
    document.getElementById('btnCalNext').onclick = () => {
      ui.calMonth++;
      if (ui.calMonth > 11) {
        ui.calMonth = 0;
        ui.calYear++;
      }
      render();
    };
    document.getElementById('btnViewAllTrades').onclick = () => {
      ui.tab = 'tradelog';
      render();
    };
    document.querySelectorAll('[data-open-trade]').forEach((el) => {
      el.onclick = () => window.TJ.Modals.openTradeModal(el.getAttribute('data-open-trade'), render);
    });
  }

  /* ------------------------------------------------------------------------
     TAB 2: TRADE LOG (Filterable + Monthly Filter + Pagination + Bulk Actions)
     ------------------------------------------------------------------------ */
  function renderTradeLog(main) {
    const state = window.TJ.Store.get();
    const baseTrades = getFilteredTrades();
    const fmt = window.TJ.Analytics.formatMoney;

    // Available months from trades (YYYY-MM, newest first)
    const monthsSet = new Set();
    for (const t of baseTrades) {
      const ref = t.exitDate || t.entryDate || '';
      if (ref.length >= 7) monthsSet.add(ref.slice(0, 7));
    }
    const availableMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));

    const filtered = baseTrades.filter((t) => {
      if (ui.search && !t.symbol.toLowerCase().includes(ui.search.toLowerCase()) && !(t.tags || []).some((x) => x.toLowerCase().includes(ui.search.toLowerCase()))) {
        return false;
      }
      if (ui.monthFilter !== 'ALL') {
        const ref = t.exitDate || t.entryDate || '';
        if (!ref.startsWith(ui.monthFilter)) return false;
      }
      if (ui.statusFilter !== 'ALL' && t.status !== ui.statusFilter) return false;
      if (ui.strategyFilter !== 'ALL' && t.strategyId !== ui.strategyFilter) return false;
      if (ui.reviewedFilter === 'YES' && !t.reviewed) return false;
      if (ui.reviewedFilter === 'NO' && t.reviewed) return false;
      return true;
    });

    const totalPages = ui.pageSize === 0 ? 1 : Math.max(1, Math.ceil(filtered.length / ui.pageSize));
    if (ui.page > totalPages) ui.page = totalPages;
    if (ui.page < 1) ui.page = 1;
    const startIdx = ui.pageSize === 0 ? 0 : (ui.page - 1) * ui.pageSize;
    const pageTrades = ui.pageSize === 0 ? filtered : filtered.slice(startIdx, startIdx + ui.pageSize);
    const allOnPageSelected = pageTrades.length > 0 && pageTrades.every((t) => ui.selectedIds.has(t.id));

    const stratMap = Object.fromEntries(state.strategies.map((s) => [s.id, s.name]));
    const tagColorMap = Object.fromEntries(state.tags.map((tg) => [tg.name, tg.color]));

    main.innerHTML = `
      <div class="section-header">
        <div>
          <div class="section-title">交易紀錄（共 ${filtered.length} 筆）</div>
          <div class="card-subtitle">支援月份快速篩選、分頁瀏覽、批量覆盤設紅黃綠燈與一鍵匯出 Notion CSV</div>
        </div>
        <div class="flex-row">
          <button class="btn btn-notion btn-sm" id="btnExportNotionCSV">匯出 Notion CSV</button>
          <button class="btn btn-accent btn-sm" id="btnLogImportIB">匯入 IB CSV</button>
          <button class="btn btn-primary btn-sm" id="btnLogAddTrade">+ 新增交易</button>
        </div>
      </div>

      <div class="card mb-16" style="padding:12px 16px;">
        <div class="flex-between" style="gap:10px;">
          <div class="flex-row" style="gap:8px;">
            <input id="tlSearch" class="input" style="max-width:190px;" placeholder="搜尋股票代號或標籤..." value="${esc(ui.search)}" />
            <select id="tlMonth" class="select-pill">
              <option value="ALL">全部月份</option>
              ${availableMonths.map((m) => `<option value="${esc(m)}" ${ui.monthFilter === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
            <select id="tlStatus" class="select-pill">
              <option value="ALL" ${ui.statusFilter === 'ALL' ? 'selected' : ''}>全部狀態</option>
              <option value="Closed" ${ui.statusFilter === 'Closed' ? 'selected' : ''}>已平倉</option>
              <option value="Open" ${ui.statusFilter === 'Open' ? 'selected' : ''}>持倉中</option>
            </select>
            <select id="tlStrategy" class="select-pill">
              <option value="ALL">全部策略</option>
              ${state.strategies.map((s) => `<option value="${esc(s.id)}" ${ui.strategyFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select>
            <select id="tlReviewed" class="select-pill">
              <option value="ALL" ${ui.reviewedFilter === 'ALL' ? 'selected' : ''}>覆盤狀態：全部</option>
              <option value="YES" ${ui.reviewedFilter === 'YES' ? 'selected' : ''}>已完成覆盤</option>
              <option value="NO" ${ui.reviewedFilter === 'NO' ? 'selected' : ''}>待覆盤</option>
            </select>
          </div>
          <select id="tlPageSize" class="select-pill" title="每頁顯示筆數">
            <option value="50" ${ui.pageSize === 50 ? 'selected' : ''}>每頁 50 筆</option>
            <option value="100" ${ui.pageSize === 100 ? 'selected' : ''}>每頁 100 筆</option>
            <option value="0" ${ui.pageSize === 0 ? 'selected' : ''}>顯示全部</option>
          </select>
        </div>
      </div>

      ${
        ui.selectedIds.size > 0
          ? `
        <div class="card mb-16" style="padding:10px 16px;border-color:rgba(99, 102, 241, 0.5);background:rgba(99, 102, 241, 0.08);">
          <div class="flex-between">
            <div style="font-weight:600;font-size:13px;">已勾選 <span class="mono">${ui.selectedIds.size}</span> 筆交易</div>
            <div class="flex-row" style="gap:6px;">
              <button class="btn btn-primary btn-xs" id="btnBulkReview">✓ 批量標記已覆盤</button>
              <button class="btn btn-ghost btn-xs" data-bulk-light="🟢 綠燈（進攻模式 / 主做強勢回調做多）">🟢 設為綠燈</button>
              <button class="btn btn-ghost btn-xs" data-bulk-light="🟡 黃燈（謹慎精選 / 嚴守半倉與高流動性）">🟡 設為黃燈</button>
              <button class="btn btn-ghost btn-xs" data-bulk-light="🔴 紅燈（防禦觀望 / 優先反彈做空）">🔴 設為紅燈</button>
              <button class="btn btn-ghost btn-xs" id="btnBulkClear">取消選取</button>
            </div>
          </div>
        </div>
      `
          : ''
      }

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:34px;text-align:center;">
                <input type="checkbox" id="chkSelectPage" ${allOnPageSelected ? 'checked' : ''} style="accent-color:var(--accent);cursor:pointer;" title="全選本頁" />
              </th>
              <th>股票代號</th>
              <th>方向 / 狀態</th>
              <th>日期（持倉）</th>
              <th>股數 / 分段</th>
              <th>均價買 → 賣</th>
              <th>初始止蝕 / R</th>
              <th>淨盈虧（%）</th>
              <th>交易策略與標籤</th>
              <th>覆盤狀態</th>
            </tr>
          </thead>
          <tbody>
            ${
              pageTrades.length === 0
                ? `<tr><td colspan="10"><div class="empty-state">搵唔到符合條件嘅交易紀錄。</div></td></tr>`
                : pageTrades
                    .map((t) => {
                      const rm = window.TJ.Analytics.getTradeRiskMetrics(t);
                      const legs = (t.executions || []).length;
                      const isSel = ui.selectedIds.has(t.id);
                      return `
                        <tr data-edit-trade="${esc(t.id)}" style="cursor:pointer;${isSel ? 'background:rgba(99,102,241,0.1);' : ''}">
                          <td style="text-align:center;" data-chk-cell="1">
                            <input type="checkbox" class="row-select-chk" data-id="${esc(t.id)}" ${isSel ? 'checked' : ''} style="accent-color:var(--accent);cursor:pointer;" />
                          </td>
                          <td>
                            <div class="ticker-cell">${esc(t.symbol)}</div>
                            <div class="flex-row" style="gap:4px;margin-top:2px;">
                              <span class="text-muted" style="font-size:10.5px;">${esc(t.source === 'Manual' ? '手動輸入' : t.source || '手動輸入')}</span>
                              ${renderMarketLightBadge(t.marketContext)}
                            </div>
                          </td>
                          <td>
                            <span class="badge ${t.side === 'Long' ? 'badge-green' : 'badge-red'}">${t.side === 'Long' ? '做多' : '做空'}</span>
                            <span class="badge ${t.status === 'Closed' ? 'badge-neutral' : 'badge-amber'}">${t.status === 'Closed' ? '已平倉' : '持倉中'}</span>
                          </td>
                          <td class="mono" style="font-size:12px;">
                            <div>${t.entryDate}</div>
                            <div class="text-muted">${t.exitDate || '持倉中'}（${t.holdDays}日）</div>
                          </td>
                          <td class="mono">
                            <div>${t.shares}</div>
                            ${legs > 2 ? `<span class="badge badge-purple" style="margin-top:2px;">${legs} 段成交</span>` : ''}
                          </td>
                          <td class="mono" style="font-size:12.5px;">
                            <div>$${t.avgEntryPrice}</div>
                            <div class="muted">→ ${t.avgExitPrice ? '$' + t.avgExitPrice : '—'}</div>
                            ${(() => {
                              const tps =
                                Array.isArray(t.partialExits) && t.partialExits.length > 0
                                  ? t.partialExits.filter((p) => p && p.price)
                                  : (t.executions || [])
                                      .filter((l) => /平倉|Exit/i.test(l.action || ''))
                                      .map((l, idx) => ({ label: `TP${idx + 1}`, price: l.price, shares: l.quantity }));
                              if (tps.length <= 1 && !(Array.isArray(t.partialExits) && t.partialExits.length > 0)) return '';
                              return `<div class="flex-row" style="gap:3px;margin-top:3px;">${tps
                                .slice(0, 3)
                                .map(
                                  (p, idx) =>
                                    `<span class="badge badge-cyan" style="font-size:10px;padding:1px 5px;" title="${esc(p.note || '')}">${esc(p.label || `TP${idx + 1}`)} $${p.price}${p.shares ? '×' + p.shares : ''}</span>`
                                )
                                .join('')}</div>`;
                            })()}
                          </td>
                          <td class="mono" style="font-size:12.5px;">
                            <div class="text-muted">
                              ${t.initialStopLoss ? '$' + t.initialStopLoss : '未填止蝕'}
                              ${
                                rm.stopPct !== undefined && rm.stopPct !== null
                                  ? `<span class="badge ${rm.stopPct <= 2.5 && (rm.stopAdrRatio === null || rm.stopAdrRatio <= 0.5) ? 'badge-green' : 'badge-red'}" style="margin-left:4px;">${rm.stopPct}%${rm.stopAdrRatio !== null ? ' / ' + rm.stopAdrRatio + '×ADR' : ''}</span>`
                                  : ''
                              }
                            </div>
                            <div class="${rm.rMultiple >= 0 ? 'pos' : 'neg'}" style="font-weight:700;">
                              ${window.TJ.Analytics.formatR(rm.rMultiple)}
                              ${t.mfeR !== null && t.mfeR !== undefined && t.mfeR !== '' ? `<span class="text-muted" style="font-weight:400;font-size:11px;margin-left:4px;">MFE ${t.mfeR}R</span>` : ''}
                            </div>
                          </td>
                          <td class="mono">
                            <div class="${t.netPnl >= 0 ? 'pos' : 'neg'}" style="font-weight:700;">${t.status === 'Closed' ? fmt(t.netPnl, true) : '—'}</div>
                            <div class="text-muted" style="font-size:11.5px;">${t.status === 'Closed' ? `${t.returnPct >= 0 ? '+' : ''}${t.returnPct}%` : ''}</div>
                          </td>
                          <td style="max-width:260px;">
                            <div style="font-size:12px;font-weight:600;margin-bottom:4px;">
                              ${esc(t.entrySetup || stratMap[t.strategyId] || '—')}
                              ${t.scannerSource ? `<span class="badge badge-cyan" style="margin-left:4px;">📡 ${esc(t.scannerSource)}</span>` : ''}
                            </div>
                            <div class="flex-row" style="gap:4px;">
                              ${(t.tags || [])
                                .slice(0, 3)
                                .map((tg) => `<span class="badge badge-${tagColorMap[tg] || 'neutral'}">${esc(tg)}</span>`)
                                .join('')}
                            </div>
                          </td>
                          <td>
                            <span class="badge ${t.reviewed ? 'badge-green' : 'badge-amber'}">${t.reviewed ? '✓ 已覆盤' : '待覆盤'}</span>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>

      ${
        totalPages > 1
          ? `
        <div class="flex-between mt-16">
          <div class="card-subtitle mono">顯示第 ${startIdx + 1}–${Math.min(startIdx + pageTrades.length, filtered.length)} 筆，共 ${filtered.length} 筆（第 ${ui.page} / ${totalPages} 頁）</div>
          <div class="flex-row">
            <button class="btn btn-ghost btn-sm" id="btnPrevPage" ${ui.page <= 1 ? 'disabled' : ''}>◀ 上一頁</button>
            <button class="btn btn-ghost btn-sm" id="btnNextPage" ${ui.page >= totalPages ? 'disabled' : ''}>下一頁 ▶</button>
          </div>
        </div>
      `
          : ''
      }
    `;

    document.getElementById('btnLogImportIB').onclick = () => window.TJ.Modals.openIBKRImportModal(render);
    document.getElementById('btnLogAddTrade').onclick = () => window.TJ.Modals.openTradeModal(null, render);
    document.getElementById('btnExportNotionCSV').onclick = () => {
      const csv = window.TJ.NotionExport.buildNotionCSV(filtered);
      window.TJ.NotionExport.downloadFile(`apex-trades-notion-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
      window.TJ.Modals.toast(`已匯出 ${filtered.length} 筆交易成 Notion Database CSV！`);
    };

    document.getElementById('tlSearch').oninput = (e) => {
      ui.search = e.target.value;
      ui.page = 1;
      render();
    };
    document.getElementById('tlMonth').onchange = (e) => {
      ui.monthFilter = e.target.value;
      ui.page = 1;
      render();
    };
    document.getElementById('tlStatus').onchange = (e) => {
      ui.statusFilter = e.target.value;
      ui.page = 1;
      render();
    };
    document.getElementById('tlStrategy').onchange = (e) => {
      ui.strategyFilter = e.target.value;
      ui.page = 1;
      render();
    };
    document.getElementById('tlReviewed').onchange = (e) => {
      ui.reviewedFilter = e.target.value;
      ui.page = 1;
      render();
    };
    document.getElementById('tlPageSize').onchange = (e) => {
      ui.pageSize = parseInt(e.target.value, 10) || 0;
      ui.page = 1;
      render();
    };

    // Pagination buttons
    const btnPrev = document.getElementById('btnPrevPage');
    const btnNext = document.getElementById('btnNextPage');
    if (btnPrev) btnPrev.onclick = () => { ui.page = Math.max(1, ui.page - 1); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    if (btnNext) btnNext.onclick = () => { ui.page = Math.min(totalPages, ui.page + 1); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); };

    // Checkbox & Bulk Actions
    const chkAll = document.getElementById('chkSelectPage');
    if (chkAll) {
      chkAll.onchange = () => {
        for (const t of pageTrades) {
          if (chkAll.checked) ui.selectedIds.add(t.id);
          else ui.selectedIds.delete(t.id);
        }
        render();
      };
    }
    document.querySelectorAll('.row-select-chk').forEach((chk) => {
      chk.onclick = (e) => e.stopPropagation();
      chk.onchange = () => {
        const id = chk.getAttribute('data-id');
        if (chk.checked) ui.selectedIds.add(id);
        else ui.selectedIds.delete(id);
        render();
      };
    });
    document.querySelectorAll('[data-chk-cell]').forEach((td) => {
      td.onclick = (e) => e.stopPropagation();
    });

    const btnBulkReview = document.getElementById('btnBulkReview');
    if (btnBulkReview) {
      btnBulkReview.onclick = () => {
        const count = ui.selectedIds.size;
        window.TJ.Store.update((s) => {
          s.trades.forEach((tr) => {
            if (ui.selectedIds.has(tr.id)) tr.reviewed = true;
          });
        });
        ui.selectedIds.clear();
        window.TJ.Modals.toast(`已將 ${count} 筆交易批量標記為「已覆盤」`);
        render();
      };
    }
    document.querySelectorAll('[data-bulk-light]').forEach((btn) => {
      btn.onclick = () => {
        const light = btn.getAttribute('data-bulk-light');
        const count = ui.selectedIds.size;
        window.TJ.Store.update((s) => {
          s.trades.forEach((tr) => {
            if (ui.selectedIds.has(tr.id)) tr.marketContext = light;
          });
        });
        ui.selectedIds.clear();
        window.TJ.Modals.toast(`已將 ${count} 筆交易設為 ${light.slice(0, 4)}`);
        render();
      };
    });
    const btnBulkClear = document.getElementById('btnBulkClear');
    if (btnBulkClear) {
      btnBulkClear.onclick = () => {
        ui.selectedIds.clear();
        render();
      };
    }

    document.querySelectorAll('[data-edit-trade]').forEach((tr) => {
      tr.onclick = () => window.TJ.Modals.openTradeModal(tr.getAttribute('data-edit-trade'), render);
    });
  }

  /* ------------------------------------------------------------------------
     TAB 3: DAILY JOURNAL
     ------------------------------------------------------------------------ */
  function renderDailyJournal(main) {
    const state = window.TJ.Store.get();
    main.innerHTML = `
      <div class="section-header">
        <div>
          <div class="section-title">每日交易日誌</div>
          <div class="card-subtitle">記錄每日盤前作戰計劃、大市狀態同情緒反思（就算冇開倉日都可以記錄紀律）</div>
        </div>
        <div class="flex-row">
          <button class="btn btn-accent btn-sm" id="btnDailyImportJarvis">🤖 匯入 J.A.R.V.I.S. 簡報</button>
          <button class="btn btn-primary btn-sm" id="btnNewDaily">+ 新增每日日誌</button>
        </div>
      </div>
      <div class="grid-2">
        ${
          state.dailyEntries.length === 0
            ? `<div class="card empty-state" style="grid-column:1/-1;">未有每日日誌，點擊右上角新增今日計劃。</div>`
            : state.dailyEntries
                .map(
                  (d) => `
              <div class="card">
                <div class="card-header">
                  <div>
                    <div class="card-title mono">${esc(d.date)} ${renderMarketLightBadge(d.marketRegime)}</div>
                    <div class="card-subtitle">${esc(d.marketRegime)}</div>
                  </div>
                  <div class="flex-row">
                    <span class="badge ${d.bedtimeDiscipline === false ? 'badge-red' : 'badge-green'}">${d.bedtimeDiscipline === false ? '⚠️ 未達睡前紀律' : '🌙 睡前紀律 ✓'}</span>
                    <span class="badge ${d.tradedToday ? 'badge-indigo' : 'badge-cyan'}">${d.tradedToday ? '有開倉' : '冇開倉日'}</span>
                    <span class="badge badge-neutral">${esc(d.mood)}</span>
                    <button class="btn btn-ghost btn-xs" data-edit-daily="${esc(d.id)}">編輯</button>
                    <button class="btn btn-ghost btn-xs" data-del-daily="${esc(d.id)}">✕</button>
                  </div>
                </div>
                <div class="mb-16">
                  <div class="kpi-label">盤前作戰計劃</div>
                  <div style="font-size:13.5px;white-space:pre-wrap;">${esc(d.gamePlan || '—')}</div>
                </div>
                <div>
                  <div class="kpi-label">盤後覆盤與情緒反思</div>
                  <div style="font-size:13.5px;color:var(--text-secondary);white-space:pre-wrap;">${esc(d.review || '—')}</div>
                </div>
              </div>
            `
                )
                .join('')
        }
      </div>
    `;
    document.getElementById('btnNewDaily').onclick = () => window.TJ.Modals.openDailyEntryModal(null, render);
    document.getElementById('btnDailyImportJarvis').onclick = () => window.TJ.Modals.openJarvisImportModal(render);
    document.querySelectorAll('[data-edit-daily]').forEach((b) => {
      b.onclick = () => window.TJ.Modals.openDailyEntryModal(b.getAttribute('data-edit-daily'), render);
    });
    document.querySelectorAll('[data-del-daily]').forEach((b) => {
      b.onclick = () => {
        const id = b.getAttribute('data-del-daily');
        window.TJ.Store.update((s) => (s.dailyEntries = s.dailyEntries.filter((x) => x.id !== id)));
        render();
      };
    });
  }

  /* ------------------------------------------------------------------------
     TAB 4: INSIGHTS (8 Metrics + Breakdown by Ticker, Strategy, Tag)
     ------------------------------------------------------------------------ */
  function renderInsights(main) {
    const state = window.TJ.Store.get();
    const trades = getFilteredTrades();
    const stats = window.TJ.Analytics.computeSummary(trades);
    const fmt = window.TJ.Analytics.formatMoney;
    const stratMap = Object.fromEntries(state.strategies.map((s) => [s.id, s.name]));

    const byLight = window.TJ.Analytics.groupBreakdown(trades, (t) => {
      const ctx = t.marketContext || '';
      if (ctx.includes('🟢')) return '🟢 綠燈';
      if (ctx.includes('🟡')) return '🟡 黃燈';
      if (ctx.includes('🔴')) return '🔴 紅燈';
      return '未標記燈號';
    });
    const byStopWidth = window.TJ.Analytics.groupBreakdown(trades, (t) => {
      const rm = window.TJ.Analytics.getTradeRiskMetrics(t);
      if (rm.stopPct === undefined || rm.stopPct === null) return '未填止蝕價';
      if (rm.stopPct <= 2.0) return '≤ 2% 極窄止損單';
      if (rm.stopPct <= 3.0) return '2%–3% 標準止損單';
      return '> 3% 闊止損單';
    });
    const byEntrySetup = window.TJ.Analytics.groupBreakdown(trades, (t) => t.entrySetup || '未標記進場形態');
    const byScanner = window.TJ.Analytics.groupBreakdown(trades, (t) => t.scannerSource || '未標記掃描器');
    const byTicker = window.TJ.Analytics.groupBreakdown(trades, (t) => t.symbol);
    const byStrategy = window.TJ.Analytics.groupBreakdown(trades, (t) => t.strategyId || 'Unassigned', (k) => stratMap[k] || '未分類策略');
    const byTag = window.TJ.Analytics.groupBreakdown(trades, (t) => t.tags || []);

    const exitSim = window.TJ.Analytics.simulateExitStrategies(trades, 30);
    const bedtimeStats = window.TJ.Analytics.computeBedtimeStats(trades, state.dailyEntries);

    main.innerHTML = `
      <div class="section-header">
        <div>
          <div class="section-title">數據洞察與表現分析</div>
          <div class="card-subtitle">深入拆解 7R vs 3–5R 出場模擬、止損寬度紀律、三大進場形態、掃描器勝率、紅黃綠燈表現與睡前紀律</div>
        </div>
      </div>

      <!-- 8 Core Metric Cards -->
      <div class="grid-4 mb-20">
        <div class="kpi-card">
          <div class="kpi-label">淨盈虧</div>
          <div class="kpi-value mono ${stats.netPnl >= 0 ? 'pos' : 'neg'}">${fmt(stats.netPnl, true)}</div>
          <div class="kpi-sub">已平倉 ${stats.closedCount} 筆交易</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">勝率 / 獲利因子</div>
          <div class="kpi-value mono">${stats.winRate}%</div>
          <div class="kpi-sub">${stats.winnersCount} 贏 / ${stats.losersCount} 輸 · 獲利因子：${Number.isFinite(stats.profitFactor) ? stats.profitFactor : '∞'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">最大回撤 (Max DD)</div>
          <div class="kpi-value mono neg">${stats.maxDrawdown > 0 ? fmt(-stats.maxDrawdown) : '$0.00'}</div>
          <div class="kpi-sub">最長連勝 ${stats.maxWinStreak} · 最長連輸 ${stats.maxLossStreak}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">單筆期望值 / R 倍數</div>
          <div class="kpi-value mono ${stats.expectancy >= 0 ? 'pos' : 'neg'}">${fmt(stats.expectancy, true)}</div>
          <div class="kpi-sub">平均 R：${window.TJ.Analytics.formatR(stats.avgR)} · 累計 ${window.TJ.Analytics.formatR(stats.totalR)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">最佳單筆交易</div>
          <div class="kpi-value mono pos">${stats.bestTrade ? fmt(stats.bestTrade.netPnl, true) : '—'}</div>
          <div class="kpi-sub">${stats.bestTrade ? `${stats.bestTrade.symbol}（${stats.bestTrade.exitDate}）` : '—'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">最差單筆交易</div>
          <div class="kpi-value mono neg">${stats.worstTrade ? fmt(stats.worstTrade.netPnl, true) : '—'}</div>
          <div class="kpi-sub">${stats.worstTrade ? `${stats.worstTrade.symbol}（${stats.worstTrade.exitDate}）` : '—'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">🌙 睡前紀律 (11:30 PM)</div>
          <div class="kpi-value mono ${bedtimeStats.keptPct >= 80 ? 'pos' : 'neg'}">${bedtimeStats.keptPct}%</div>
          <div class="kpi-sub">達標日 ${fmt(bedtimeStats.keptPnl, true)} · 違規日 ${fmt(bedtimeStats.missedPnl, true)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">覆盤紀律完成率</div>
          <div class="kpi-value mono">${stats.reviewedPct}%</div>
          <div class="kpi-sub">已覆盤 ${stats.reviewedCount} / ${stats.totalTrades} 筆</div>
        </div>
      </div>

      ${renderExitSimCard(exitSim)}

      <div class="grid-3 mb-16">
        <div class="card">
          <div class="card-header"><div class="card-title">📏 止損寬度紀律拆解</div></div>
          ${window.TJ.Charts.renderHorizontalBars(byStopWidth)}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">🎯 三大進場形態拆解</div></div>
          ${window.TJ.Charts.renderHorizontalBars(byEntrySetup)}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">📡 掃描器來源勝率拆解</div></div>
          ${window.TJ.Charts.renderHorizontalBars(byScanner)}
        </div>
      </div>

      <div class="grid-2 mb-16">
        <div class="card">
          <div class="card-header"><div class="card-title">🚦 按大市紅黃綠燈拆解</div></div>
          ${window.TJ.Charts.renderHorizontalBars(byLight)}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">📈 按股票代號拆解</div></div>
          ${window.TJ.Charts.renderHorizontalBars(byTicker)}
        </div>
      </div>
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">📘 按交易策略拆解</div></div>
          ${window.TJ.Charts.renderHorizontalBars(byStrategy)}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">🏷️ 按標籤拆解（形態與錯誤）</div></div>
          ${window.TJ.Charts.renderHorizontalBars(byTag)}
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     TAB 5: ANALYSIS (Weekly Market Review)
     ------------------------------------------------------------------------ */
  function renderAnalysis(main) {
    const state = window.TJ.Store.get();
    main.innerHTML = `
      <div class="section-header">
        <div>
          <div class="section-title">大市分析與每週覆盤</div>
          <div class="card-subtitle">記錄每週大市結構、強勢領漲股同下週計劃，支援一鍵複製 Notion Markdown</div>
        </div>
        <button class="btn btn-primary btn-sm" id="btnAddAnalysis">+ 新增每週分析</button>
      </div>
      <div class="grid-2">
        ${
          state.analyses.length === 0
            ? `<div class="card empty-state" style="grid-column:1/-1;">未有每週大市分析。</div>`
            : state.analyses
                .map(
                  (a) => `
              <div class="card">
                <div class="card-header">
                  <div>
                    <div class="card-title">${esc(a.title)}</div>
                    <div class="card-subtitle mono" style="margin-top:3px;">${esc(a.date)} ${renderMarketLightBadge(a.marketBias)}</div>
                  </div>
                  <div class="flex-row">
                    <button class="btn btn-notion btn-xs" data-copy-an="${esc(a.id)}">複製 Notion MD</button>
                    <button class="btn btn-danger btn-xs" data-del-an="${esc(a.id)}">刪除</button>
                  </div>
                </div>
                <div class="flex-row mb-16" style="gap:6px;">
                  ${a.qqqStatus ? `<span class="badge ${a.qqqStatus.includes('高於') ? 'badge-green' : 'badge-red'}">QQQ：${esc(a.qqqStatus)}</span>` : ''}
                  ${a.iwmStatus ? `<span class="badge ${a.iwmStatus.includes('高於') ? 'badge-green' : 'badge-red'}">IWM：${esc(a.iwmStatus)}</span>` : ''}
                  ${a.leadingRatio !== null && a.leadingRatio !== undefined ? `<span class="badge badge-cyan mono">強勢股佔比：${a.leadingRatio}%</span>` : ''}
                  ${a.asiaSemi ? `<span class="badge badge-neutral">亞盤半導體：${esc(a.asiaSemi)}</span>` : ''}
                  <span class="badge badge-indigo">焦點領漲股：${esc(a.leaders || '—')}</span>
                </div>
                <div style="font-size:13.5px;color:var(--text-secondary);white-space:pre-wrap;">${esc(a.content)}</div>
              </div>
            `
                )
                .join('')
        }
      </div>
    `;

    document.getElementById('btnAddAnalysis').onclick = () => window.TJ.Modals.openAnalysisModal(render);
    document.querySelectorAll('[data-copy-an]').forEach((b) => {
      b.onclick = () => {
        const a = state.analyses.find((x) => x.id === b.getAttribute('data-copy-an'));
        if (a) {
          navigator.clipboard.writeText(window.TJ.NotionExport.buildAnalysisMarkdown(a));
          window.TJ.Modals.toast('已複製每週分析 Notion Markdown！');
        }
      };
    });
    document.querySelectorAll('[data-del-an]').forEach((b) => {
      b.onclick = () => {
        const id = b.getAttribute('data-del-an');
        window.TJ.Store.update((s) => (s.analyses = s.analyses.filter((x) => x.id !== id)));
        render();
      };
    });
  }

  /* ------------------------------------------------------------------------
     TAB 6: TRADING LAB (Strategies / Rules / Psychology / Organisation Tags)
     ------------------------------------------------------------------------ */
  function renderTradingLab(main) {
    const state = window.TJ.Store.get();
    let bodyHtml = '';

    if (ui.labSubTab === 'strategies') {
      bodyHtml = `
        <div class="card mb-16">
          <div class="card-title mb-16">新增交易策略（Playbook）</div>
          <div class="form-grid mb-16">
            <div class="form-field"><label>策略名稱</label><input id="newStratName" class="input" placeholder="例如：高緊旗形突破（High Tight Flag）" /></div>
            <div class="form-field"><label>策略簡介</label><input id="newStratDesc" class="input" placeholder="核心交易邏輯與適用大市環境..." /></div>
          </div>
          <div class="form-field mb-16">
            <label>入場條件（每行一項）</label>
            <textarea id="newStratCrit" class="input" placeholder="此前急升 +50% 以上&#10;高位縮量整理 1-2 星期&#10;突破時成交量 > 150% RVOL"></textarea>
          </div>
          <button class="btn btn-primary btn-sm" id="btnAddStrat">+ 新增策略</button>
        </div>
        <div class="grid-2">
          ${state.strategies
            .map(
              (s) => `
            <div class="card">
              <div class="card-header">
                <div class="card-title">${esc(s.name)}</div>
                <button class="btn btn-ghost btn-xs" data-del-strat="${esc(s.id)}">刪除</button>
              </div>
              <div class="card-subtitle mb-16">${esc(s.description)}</div>
              <div class="kpi-label">入場條件</div>
              <ul style="padding-left:18px;font-size:13px;color:var(--text-secondary);">
                ${(s.criteria || []).map((c) => `<li style="margin-bottom:4px;">${esc(c)}</li>`).join('')}
              </ul>
            </div>
          `
            )
            .join('')}
        </div>
      `;
    } else if (ui.labSubTab === 'rules') {
      const phaseLabels = {
        Before: '盤前交易規則',
        During: '盤中交易規則',
        After: '盤後交易規則',
      };
      bodyHtml = `
        <div class="card mb-16">
          <div class="card-title mb-16">新增交易紀律規則</div>
          <div class="flex-row">
            <select id="newRulePhase" class="select-pill">
              <option value="Before">盤前</option>
              <option value="During">盤中</option>
              <option value="After">盤後</option>
            </select>
            <input id="newRuleText" class="input" style="flex:1;" placeholder="輸入規則內容，例如：開市首 5 分鐘唔追高..." />
            <button class="btn btn-primary btn-sm" id="btnAddRule">+ 新增規則</button>
          </div>
        </div>
        <div class="grid-3">
          ${['Before', 'During', 'After']
            .map(
              (ph) => `
            <div class="card">
              <div class="card-title mb-16">${phaseLabels[ph]}</div>
              ${state.rules
                .filter((r) => r.phase === ph)
                .map(
                  (r) => `
                <div class="flex-between" style="padding:8px 0;border-bottom:1px solid var(--border-subtle);">
                  <span style="font-size:13px;">${esc(r.text)}</span>
                  <button class="btn btn-ghost btn-xs" data-del-rule="${esc(r.id)}">✕</button>
                </div>
              `
                )
                .join('')}
            </div>
          `
            )
            .join('')}
        </div>
      `;
    } else if (ui.labSubTab === 'psychology') {
      bodyHtml = `
        <div class="card mb-16">
          <div class="card-title mb-16">新增交易心態原則</div>
          <div class="form-grid mb-16">
            <div class="form-field"><label>原則標題</label><input id="newPsyTitle" class="input" placeholder="例如：大賺之後避免過度交易" /></div>
            <div class="form-field"><label>提醒內容</label><input id="newPsyNote" class="input" placeholder="寫低俾自己睇嘅心態提醒..." /></div>
          </div>
          <button class="btn btn-primary btn-sm" id="btnAddPsy">+ 新增原則</button>
        </div>
        <div class="grid-3">
          ${state.psychology
            .map(
              (p) => `
            <div class="card">
              <div class="card-header">
                <div class="card-title">${esc(p.title)}</div>
                <button class="btn btn-ghost btn-xs" data-del-psy="${esc(p.id)}">✕</button>
              </div>
              <div style="font-size:13px;color:var(--text-secondary);">${esc(p.note)}</div>
            </div>
          `
            )
            .join('')}
        </div>
      `;
    } else if (ui.labSubTab === 'tags') {
      bodyHtml = `
        <div class="card mb-16">
          <div class="card-title mb-16">新增自訂標籤（自動連動至每筆交易選單）</div>
          <div class="flex-row">
            <input id="newTagName" class="input" style="max-width:240px;" placeholder="標籤名稱（例如：AVWAP 反彈）" />
            <select id="newTagCat" class="select-pill">
              <option value="形態">形態</option>
              <option value="執行">執行</option>
              <option value="大市">大市</option>
              <option value="錯誤">錯誤</option>
            </select>
            <select id="newTagColor" class="select-pill">
              <option value="green">綠色</option>
              <option value="cyan">青色</option>
              <option value="indigo">靛藍</option>
              <option value="purple">紫色</option>
              <option value="amber">琥珀黃</option>
              <option value="red">紅色</option>
            </select>
            <button class="btn btn-primary btn-sm" id="btnAddTag">+ 新增標籤</button>
          </div>
        </div>
        <div class="card">
          <div class="flex-row" style="gap:10px;">
            ${state.tags
              .map(
                (tg) => `
              <span class="badge badge-${tg.color}" style="padding:6px 10px;font-size:12.5px;">
                ${esc(tg.name)} <span style="opacity:0.65;font-weight:400;">(${esc(tg.category)})</span>
                <button data-del-tag="${esc(tg.id)}" style="background:none;border:none;color:inherit;cursor:pointer;margin-left:4px;">✕</button>
              </span>
            `
              )
              .join('')}
          </div>
        </div>
      `;
    } else if (ui.labSubTab === 'simulator') {
      const sim = window.TJ.Analytics.simulateExitStrategies(getFilteredTrades(), 30);
      bodyHtml = `
        ${renderExitSimCard(sim)}
        <div class="card">
          <div class="card-title mb-16">📖 點樣用呢個出場模擬器驗證你嘅系統？</div>
          <ul style="padding-left:18px;font-size:13px;color:var(--text-secondary);line-height:1.8;">
            <li>喺 <strong>交易紀錄</strong> 每次平倉覆盤時，順手填低該筆交易持倉期間嘅 <strong>最高浮盈 MFE (R)</strong>（例如最高升到 +4.5R 先回落）。</li>
            <li>系統會自動抽你最近 <strong>30 筆</strong> 有 MFE 同初始止蝕嘅真實交易，並排模擬：<strong>實際出場</strong> vs <strong>+3R 減倉 15%</strong> vs <strong>+5R 減倉 15%</strong> vs <strong>死等 +7R 減倉 15%</strong>。</li>
            <li>唔使靠感覺估，直接用你自己嘅實盤數據睇邊個分批止盈位置令你總淨值同 R 倍數最高！</li>
          </ul>
        </div>
      `;
    }

    main.innerHTML = `
      <div class="section-header">
        <div>
          <div class="section-title">交易實驗室</div>
          <div class="card-subtitle">已內置 Martin Luk 美股動能／回踩策略、出場模擬器、紀律規則、心態原則與標籤</div>
        </div>
        <div class="segmented" id="labSubNav">
          <button class="${ui.labSubTab === 'strategies' ? 'active' : ''}" data-sub="strategies">交易策略</button>
          <button class="${ui.labSubTab === 'simulator' ? 'active' : ''}" data-sub="simulator">🧪 出場模擬 (7R vs 3-5R)</button>
          <button class="${ui.labSubTab === 'rules' ? 'active' : ''}" data-sub="rules">交易規則</button>
          <button class="${ui.labSubTab === 'psychology' ? 'active' : ''}" data-sub="psychology">交易心態</button>
          <button class="${ui.labSubTab === 'tags' ? 'active' : ''}" data-sub="tags">分類標籤</button>
        </div>
      </div>
      ${bodyHtml}
    `;

    document.querySelectorAll('#labSubNav button').forEach((b) => {
      b.onclick = () => {
        ui.labSubTab = b.getAttribute('data-sub');
        render();
      };
    });

    if (ui.labSubTab === 'strategies') {
      document.getElementById('btnAddStrat').onclick = () => {
        const name = document.getElementById('newStratName').value.trim();
        if (!name) return;
        const desc = document.getElementById('newStratDesc').value.trim();
        const criteria = document.getElementById('newStratCrit').value.split('\n').map((x) => x.trim()).filter(Boolean);
        window.TJ.Store.update((s) => s.strategies.push({ id: 'strat_' + Date.now().toString(36), name, description: desc, criteria }));
        window.TJ.Modals.toast(`已新增 Strategy: ${name}`);
        render();
      };
      document.querySelectorAll('[data-del-strat]').forEach((b) => {
        b.onclick = () => {
          const id = b.getAttribute('data-del-strat');
          window.TJ.Store.update((s) => (s.strategies = s.strategies.filter((x) => x.id !== id)));
          render();
        };
      });
    } else if (ui.labSubTab === 'rules') {
      document.getElementById('btnAddRule').onclick = () => {
        const text = document.getElementById('newRuleText').value.trim();
        if (!text) return;
        const phase = document.getElementById('newRulePhase').value;
        window.TJ.Store.update((s) => s.rules.push({ id: 'r_' + Date.now().toString(36), phase, text, checked: false }));
        render();
      };
      document.querySelectorAll('[data-del-rule]').forEach((b) => {
        b.onclick = () => {
          const id = b.getAttribute('data-del-rule');
          window.TJ.Store.update((s) => (s.rules = s.rules.filter((x) => x.id !== id)));
          render();
        };
      });
    } else if (ui.labSubTab === 'psychology') {
      document.getElementById('btnAddPsy').onclick = () => {
        const title = document.getElementById('newPsyTitle').value.trim();
        if (!title) return;
        const note = document.getElementById('newPsyNote').value.trim();
        window.TJ.Store.update((s) => s.psychology.push({ id: 'psy_' + Date.now().toString(36), title, note }));
        render();
      };
      document.querySelectorAll('[data-del-psy]').forEach((b) => {
        b.onclick = () => {
          const id = b.getAttribute('data-del-psy');
          window.TJ.Store.update((s) => (s.psychology = s.psychology.filter((x) => x.id !== id)));
          render();
        };
      });
    } else if (ui.labSubTab === 'tags') {
      document.getElementById('btnAddTag').onclick = () => {
        const name = document.getElementById('newTagName').value.trim();
        if (!name) return;
        const category = document.getElementById('newTagCat').value;
        const color = document.getElementById('newTagColor').value;
        window.TJ.Store.update((s) => s.tags.push({ id: 't_' + Date.now().toString(36), name, category, color }));
        render();
      };
      document.querySelectorAll('[data-del-tag]').forEach((b) => {
        b.onclick = () => {
          const id = b.getAttribute('data-del-tag');
          window.TJ.Store.update((s) => (s.tags = s.tags.filter((x) => x.id !== id)));
          render();
        };
      });
    }
  }

  /* ------------------------------------------------------------------------
     TAB 7: GOALS
     ------------------------------------------------------------------------ */
  function renderGoals(main) {
    const state = window.TJ.Store.get();
    const stats = window.TJ.Analytics.computeSummary(getFilteredTrades());

    const currentOf = (metric) => {
      if (metric === 'netPnl') return stats.netPnl;
      if (metric === 'totalR') return stats.totalR;
      if (metric === 'reviewedPct') return stats.reviewedPct;
      if (metric === 'winRate') return stats.winRate;
      return 0;
    };

    main.innerHTML = `
      <div class="section-header">
        <div>
          <div class="section-title">交易目標追蹤</div>
          <div class="card-subtitle">自動連動你嘅實際交易表現與覆盤紀律</div>
        </div>
      </div>
      <div class="grid-2">
        ${state.goals
          .map((g) => {
            const cur = currentOf(g.metric);
            const pct = g.target > 0 ? Math.max(0, Math.min(100, Math.round((cur / g.target) * 100))) : 0;
            const curDisplay = g.unit === '$' ? window.TJ.Analytics.formatMoney(cur, true) : `${cur}${g.unit}`;
            const tgtDisplay = g.unit === '$' ? window.TJ.Analytics.formatMoney(g.target) : `${g.target}${g.unit}`;
            return `
              <div class="card">
                <div class="flex-between mb-16">
                  <div>
                    <div class="card-title">${esc(g.title)}</div>
                    <div class="card-subtitle">目標：<span class="mono">${tgtDisplay}</span></div>
                  </div>
                  <div class="mono" style="font-size:18px;font-weight:700;">${curDisplay} <span class="text-muted" style="font-size:12px;">(${pct}%)</span></div>
                </div>
                <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     TAB 8: SETTINGS (Accounts, Notion Export, Backup/Restore, Demo Reset)
     ------------------------------------------------------------------------ */
  function renderSettings(main) {
    const state = window.TJ.Store.get();
    const syncCfg = window.TJ.CloudSync ? window.TJ.CloudSync.loadConfig() : { token: '', gistId: '', autoSync: true, lastSyncedAt: '' };
    const lastSyncText = syncCfg.lastSyncedAt
      ? new Date(syncCfg.lastSyncedAt).toLocaleString('zh-HK', { hour12: false })
      : '尚未同步';

    main.innerHTML = `
      <div class="section-header">
        <div>
          <div class="section-title">系統設定與資料管理</div>
          <div class="card-subtitle">管理手機／電腦雲端同步、IBKR 帳戶、匯出 Notion 資料及本地備份</div>
        </div>
      </div>

      <!-- Cloud Sync Card (GitHub Private Gist) -->
      <div class="card mb-20" style="border-color:rgba(99, 102, 241, 0.45);">
        <div class="card-header">
          <div>
            <div class="card-title">☁️ 手機／電腦雲端同步（GitHub 私人 Gist · 免費）</div>
            <div class="card-subtitle">資料儲存在你個人 GitHub 私人 Gist，外人無法查看；電腦改完手機即時睇到</div>
          </div>
          <span class="badge ${syncCfg.token && syncCfg.gistId ? 'badge-green' : 'badge-amber'}">
            ${syncCfg.token && syncCfg.gistId ? `已連線 · 最後同步：${esc(lastSyncText)}` : '未設定雲端同步'}
          </span>
        </div>

        <div class="form-grid mb-16">
          <div class="form-field">
            <label>GitHub Personal Access Token（只需勾選 <code>gist</code> 權限）</label>
            <input id="syncToken" type="password" class="input mono" placeholder="ghp_xxxxxxxxxxxxxxxxxxxx" value="${esc(syncCfg.token)}" />
          </div>
          <div class="form-field">
            <label>私人 Gist ID（首次使用可留空，按下方自動建立）</label>
            <input id="syncGistId" class="input mono" placeholder="首次設定可留空" value="${esc(syncCfg.gistId)}" />
          </div>
        </div>

        <div class="flex-between mb-16">
          <label class="flex-row" style="cursor:pointer;">
            <input type="checkbox" id="syncAuto" ${syncCfg.autoSync ? 'checked' : ''} style="accent-color:var(--green);width:16px;height:16px;" />
            <span style="font-size:13px;">每次新增或修改紀錄時自動上傳雲端（Auto-Sync）</span>
          </label>
          <div class="flex-row">
            ${
              !syncCfg.gistId
                ? `<button class="btn btn-accent btn-sm" id="btnCreateGist">✨ 自動建立私人 Gist 並上傳</button>`
                : ''
            }
            <button class="btn btn-primary btn-sm" id="btnSaveSyncAndPush">⬆️ 儲存並立即上傳</button>
            <button class="btn btn-ghost btn-sm" id="btnPullCloud">⬇️ 從雲端拉取最新</button>
            ${syncCfg.token || syncCfg.gistId ? `<button class="btn btn-danger btn-xs" id="btnClearSync">解除連線</button>` : ''}
          </div>
        </div>

        <div style="border-top:1px solid var(--border-subtle);padding-top:14px;" class="flex-between">
          <div>
            <div style="font-size:13px;font-weight:600;margin-bottom:2px;">📱 手機 3 秒快速配對</div>
            <div class="card-subtitle">電腦設定好後按「複製配對碼」傳去 Telegram，再喺手機網頁貼上即可同步</div>
          </div>
          <div class="flex-row">
            <button class="btn btn-notion btn-sm" id="btnCopyPairing">複製手機配對碼</button>
            <button class="btn btn-ghost btn-sm" id="btnApplyPairing">貼上配對碼連線</button>
          </div>
        </div>
      </div>

      <div class="grid-2 mb-20">
        <div class="card">
          <div class="card-title mb-16">交易帳戶管理</div>
          ${state.accounts
            .map(
              (a) => `
            <div class="flex-between" style="padding:10px 0;border-bottom:1px solid var(--border-subtle);">
              <div>
                <div style="font-weight:600;">${esc(a.name)}</div>
                <div class="card-subtitle">${esc(a.broker)} · 初始本金：<span class="mono">$${Number(a.startingBalance).toLocaleString()}</span></div>
              </div>
              ${state.accounts.length > 1 ? `<button class="btn btn-danger btn-xs" data-del-acc="${esc(a.id)}">刪除</button>` : ''}
            </div>
          `
            )
            .join('')}
          <div class="mt-16">
            <div class="kpi-label">新增交易帳戶</div>
            <div class="form-grid-3 mt-12">
              <input id="accName" class="input" placeholder="帳戶名稱" />
              <input id="accBroker" class="input" value="Interactive Brokers" placeholder="券商名稱" />
              <input id="accStart" type="number" class="input mono" placeholder="初始本金 ($)" value="50000" />
            </div>
            <button class="btn btn-primary btn-sm mt-12" id="btnAddAcc">+ 新增帳戶</button>
          </div>
        </div>

        <div class="card">
          <div class="card-title mb-16">Notion 同步匯出與本地備份</div>
          <div class="card-subtitle mb-16">所有資料 100% 儲存喺你本機瀏覽器，你可以隨時匯出至 Notion 或備份成 JSON 檔案。</div>
          <div class="flex-row mb-16">
            <button class="btn btn-notion" id="btnSetExportNotionCSV">匯出全部交易至 Notion CSV</button>
            <button class="btn btn-ghost" id="btnBackupJSON">下載完整 JSON 備份</button>
            <label class="btn btn-ghost" style="cursor:pointer;">
              還原 JSON 備份
              <input type="file" id="restoreJSONInput" accept=".json" style="display:none;" />
            </label>
          </div>
          <div style="border-top:1px solid var(--border-subtle);padding-top:14px;" class="flex-row">
            <button class="btn btn-danger btn-sm" id="btnClearTrades">清空所有示範交易（開始真實紀錄）</button>
            <button class="btn btn-ghost btn-sm" id="btnResetDemo">恢復預設示範數據</button>
          </div>
        </div>
      </div>
    `;

    // Cloud Sync Event Handlers
    const btnCreateGist = document.getElementById('btnCreateGist');
    if (btnCreateGist) {
      btnCreateGist.onclick = async () => {
        const token = document.getElementById('syncToken').value.trim();
        try {
          btnCreateGist.disabled = true;
          btnCreateGist.textContent = '建立中...';
          const newId = await window.TJ.CloudSync.createPrivateGist(token);
          window.TJ.Modals.toast(`☁️ 已成功建立私人 Gist (${newId.slice(0, 8)}...) 並上傳所有資料！`);
          render();
        } catch (err) {
          window.TJ.Modals.toast('建立失敗：' + err.message, true);
          btnCreateGist.disabled = false;
          btnCreateGist.textContent = '✨ 自動建立私人 Gist 並上傳';
        }
      };
    }

    document.getElementById('btnSaveSyncAndPush').onclick = async () => {
      const token = document.getElementById('syncToken').value.trim();
      const gistId = document.getElementById('syncGistId').value.trim();
      const autoSync = document.getElementById('syncAuto').checked;
      if (!token) {
        window.TJ.Modals.toast('請先輸入 GitHub Token', true);
        return;
      }
      if (!gistId) {
        window.TJ.Modals.toast('未有 Gist ID，請按「✨ 自動建立私人 Gist 並上傳」', true);
        return;
      }
      window.TJ.CloudSync.saveConfig({ ...window.TJ.CloudSync.loadConfig(), token, gistId, autoSync });
      try {
        await window.TJ.CloudSync.pushToCloud(false);
        window.TJ.Modals.toast('☁️ 已成功上傳最新交易紀錄至雲端！');
        render();
      } catch (err) {
        window.TJ.Modals.toast('上傳失敗：' + err.message, true);
      }
    };

    document.getElementById('btnPullCloud').onclick = async () => {
      const token = document.getElementById('syncToken').value.trim();
      const gistId = document.getElementById('syncGistId').value.trim();
      const autoSync = document.getElementById('syncAuto').checked;
      if (!token || !gistId) {
        window.TJ.Modals.toast('請先填寫 GitHub Token 同 Gist ID（或使用手機配對碼）', true);
        return;
      }
      window.TJ.CloudSync.saveConfig({ ...window.TJ.CloudSync.loadConfig(), token, gistId, autoSync });
      try {
        await window.TJ.CloudSync.pullFromCloud({ force: true, silent: false });
        window.TJ.Modals.toast('☁️ 已從雲端成功拉取最新資料！');
        render();
      } catch (err) {
        window.TJ.Modals.toast('拉取失敗：' + err.message, true);
      }
    };

    const btnClearSync = document.getElementById('btnClearSync');
    if (btnClearSync) {
      btnClearSync.onclick = () => {
        if (!confirm('確定要解除本機嘅雲端同步連線？（雲端 Gist 內嘅備份資料唔會被刪除）')) return;
        window.TJ.CloudSync.clearConfig();
        window.TJ.Modals.toast('已解除雲端連線');
        render();
      };
    }

    document.getElementById('btnCopyPairing').onclick = () => {
      try {
        const code = window.TJ.CloudSync.buildPairingCode();
        navigator.clipboard.writeText(code).then(() => {
          window.TJ.Modals.toast('📱 已複製手機配對碼！傳去 Telegram 再喺手機貼上即可');
        });
      } catch (err) {
        window.TJ.Modals.toast(err.message, true);
      }
    };

    document.getElementById('btnApplyPairing').onclick = async () => {
      const code = prompt('請貼上喺電腦複製嘅手機配對碼（APEXSYNC:...）：');
      if (!code) return;
      try {
        window.TJ.CloudSync.applyPairingCode(code);
        await window.TJ.CloudSync.pullFromCloud({ force: true, silent: false });
        window.TJ.Modals.toast('🎉 手機配對成功，已同步所有雲端紀錄！');
        render();
      } catch (err) {
        window.TJ.Modals.toast('配對失敗：' + err.message, true);
      }
    };

    document.getElementById('btnAddAcc').onclick = () => {
      const name = document.getElementById('accName').value.trim();
      if (!name) return;
      const broker = document.getElementById('accBroker').value.trim() || 'Interactive Brokers';
      const startingBalance = parseFloat(document.getElementById('accStart').value) || 0;
      window.TJ.Store.update((s) => s.accounts.push({ id: 'acc_' + Date.now().toString(36), name, broker, startingBalance }));
      window.TJ.Modals.toast(`已新增帳戶: ${name}`);
      render();
    };
    document.querySelectorAll('[data-del-acc]').forEach((b) => {
      b.onclick = () => {
        const id = b.getAttribute('data-del-acc');
        window.TJ.Store.update((s) => (s.accounts = s.accounts.filter((x) => x.id !== id)));
        if (ui.accountId === id) ui.accountId = 'ALL';
        render();
      };
    });
    document.getElementById('btnSetExportNotionCSV').onclick = () => {
      const csv = window.TJ.NotionExport.buildNotionCSV(state.trades);
      window.TJ.NotionExport.downloadFile(`apex-all-trades-notion-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
      window.TJ.Modals.toast('已匯出全部交易至 Notion CSV！');
    };
    document.getElementById('btnBackupJSON').onclick = () => {
      const json = window.TJ.Store.exportBackupJSON();
      window.TJ.NotionExport.downloadFile(`apex-journal-backup-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json');
      window.TJ.Modals.toast('已下載完整 JSON 備份！');
    };
    document.getElementById('restoreJSONInput').onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          window.TJ.Store.importBackupJSON(reader.result);
          window.TJ.Modals.toast('成功還原備份資料！');
          render();
        } catch (err) {
          window.TJ.Modals.toast(err.message, true);
        }
      };
      reader.readAsText(file);
    };
    document.getElementById('btnClearTrades').onclick = () => {
      if (!confirm('確定要清空所有交易紀錄？（你的 Playbook、交易規則與 Tags 會保留）')) return;
      window.TJ.Store.clearAllTrades();
      window.TJ.Modals.toast('已清空所有交易，可以開始匯入你嘅 IBKR CSV！');
      render();
    };
    document.getElementById('btnResetDemo').onclick = () => {
      if (!confirm('確定要恢復預設示範數據？')) return;
      window.TJ.Store.resetToDemo();
      window.TJ.Modals.toast('已恢復預設示範數據');
      render();
    };
  }

  /* ------------------------------------------------------------------------
     INITIALIZE EVENT LISTENERS
     ------------------------------------------------------------------------ */
  function init() {
    document.querySelectorAll('#mainNav .nav-tab').forEach((btn) => {
      btn.onclick = () => {
        ui.tab = btn.getAttribute('data-tab');
        render();
      };
    });

    document.getElementById('globalAccountFilter').onchange = (e) => {
      ui.accountId = e.target.value;
      render();
    };
    document.getElementById('globalTimeframeFilter').onchange = (e) => {
      ui.timeframe = e.target.value;
      render();
    };

    document.getElementById('btnOpenImport').onclick = () => window.TJ.Modals.openIBKRImportModal(render);
    document.getElementById('btnOpenJarvis').onclick = () =>
      window.TJ.Modals.openJarvisImportModal(() => {
        ui.tab = 'daily';
        render();
      });
    document.getElementById('btnQuickAddTrade').onclick = () => window.TJ.Modals.openTradeModal(null, render);
    document.getElementById('btnQuickAddDaily').onclick = () => window.TJ.Modals.openDailyEntryModal(render);
    document.getElementById('btnCloudStatus').onclick = () => {
      ui.tab = 'settings';
      render();
    };

    if (window.TJ.CloudSync) {
      window.TJ.CloudSync.onStatusChange(({ status, config }) => {
        const btn = document.getElementById('btnCloudStatus');
        if (!btn) return;
        if (!config.token || !config.gistId) {
          btn.textContent = '☁️ 未同步';
          btn.style.color = '';
        } else if (status === 'syncing') {
          btn.textContent = '☁️ 同步中...';
          btn.style.color = 'var(--cyan)';
        } else if (status === 'error') {
          btn.textContent = '⚠️ 同步異常';
          btn.style.color = 'var(--red)';
        } else {
          btn.textContent = '☁️ 已同步';
          btn.style.color = 'var(--green)';
        }
      });

      // Auto-pull latest cloud data on startup and when returning to the tab/PWA
      const checkCloudUpdates = () => {
        if (!window.TJ.CloudSync.isConfigured()) return;
        window.TJ.CloudSync.pullFromCloud({ force: false, silent: true }).then((res) => {
          if (res && res.updated) {
            render();
            window.TJ.Modals.toast('☁️ 已自動從雲端同步最新紀錄！');
          }
        });
      };
      checkCloudUpdates();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkCloudUpdates();
      });
    }

    render();
  }

  document.addEventListener('DOMContentLoaded', init);

  return { render };
})();
