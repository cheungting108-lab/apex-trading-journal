/* ==========================================================================
   POSITION MANAGER (倉位管理模組)
   1. 風控設定表 (account_config)
   2. 持倉監控表 (open_positions) — 多空通用鎖定盈虧、保底淨值、80% 盈利緩衝
   3. 落單計算器 (position_sizer) — L0-L3 雙軌防守 + 0.3% 風險 / 25% 單股雙重封頂
   4. 連蝕計數器自動更新規則 (-0.5R / +2.0R)
   ========================================================================== */
window.TJ = window.TJ || {};

window.TJ.PositionManager = (function () {
  // Local transient UI state for the Position Sizer form (persists across re-renders)
  const sizerState = {
    ticker: '',
    side: 'LONG',
    entry_price: '',
    stop_price: '',
    existing_shares: '',
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtHKD(val, showSign = false) {
    if (val === null || val === undefined || isNaN(val)) return '—';
    const abs = Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    if (val < 0) return `-HK$${abs}`;
    if (val > 0 && showSign) return `+HK$${abs}`;
    return `HK$${abs}`;
  }

  function fmtUSD(val, showSign = false) {
    if (val === null || val === undefined || isNaN(val)) return '—';
    const abs = Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (val < 0) return `-$${abs}`;
    if (val > 0 && showSign) return `+$${abs}`;
    return `$${abs}`;
  }

  function getPM() {
    const st = window.TJ.Store.get();
    if (!st.positionManager) {
      st.positionManager = {
        account_config: {
          peak_equity: 270000,
          realized_equity: 270000,
          weekly_base: 229500,
          weekly_base_locked_at: new Date().toISOString().slice(0, 10),
          discount_rate: 0.85,
          fx_rate: 7.78,
          consec_losses: 0,
        },
        open_positions: [],
      };
    }
    return st.positionManager;
  }

  /* ------------------------------------------------------------------------
     FORMULA 1: 單倉鎖定盈虧 (多空通用) + 保底淨值 + 可動用盈利緩衝 (80%)
     ------------------------------------------------------------------------ */
  function calcLockedPnlHkd(pos, fxRate) {
    const shares = parseFloat(pos.shares) || 0;
    const entry = parseFloat(pos.entry_price) || 0;
    const stop = parseFloat(pos.current_stop) || 0;
    const fx = parseFloat(fxRate) || 7.78;
    if (shares <= 0 || entry <= 0 || stop <= 0) return 0;

    const diff = pos.side === 'SHORT' ? entry - stop : stop - entry;
    return Number((shares * diff * fx).toFixed(2));
  }

  function calcFloorAndBuffer(cfg, positions) {
    const fx = parseFloat(cfg.fx_rate) || 7.78;
    const realized = parseFloat(cfg.realized_equity) || 0;
    const base = parseFloat(cfg.weekly_base) || 0;

    let totalLockedPnlHkd = 0;
    let totalLockedProfitHkd = 0;
    let totalOpenRiskHkd = 0;
    let totalGrossExposureHkd = 0;

    for (const p of positions || []) {
      const lp = calcLockedPnlHkd(p, fx);
      totalLockedPnlHkd += lp;
      if (lp >= 0) totalLockedProfitHkd += lp;
      else totalOpenRiskHkd += lp; // negative number
      totalGrossExposureHkd += (parseFloat(p.shares) || 0) * (parseFloat(p.entry_price) || 0) * fx;
    }

    const guaranteedFloor = realized + totalLockedPnlHkd;
    const usableBuffer = Math.max(0, guaranteedFloor - base) * 0.8;

    return {
      totalLockedPnlHkd: Number(totalLockedPnlHkd.toFixed(2)),
      totalLockedProfitHkd: Number(totalLockedProfitHkd.toFixed(2)),
      totalOpenRiskHkd: Number(totalOpenRiskHkd.toFixed(2)),
      totalGrossExposureHkd: Number(totalGrossExposureHkd.toFixed(2)),
      guaranteedFloor: Number(guaranteedFloor.toFixed(2)),
      usableBuffer: Number(usableBuffer.toFixed(2)),
    };
  }

  /* ------------------------------------------------------------------------
     FORMULA 2: 自動防守級別（L0–L3，雙軌觸發取較嚴格者）
     ------------------------------------------------------------------------ */
  function calcDefenseLevel(cfg, currentTotalEquity) {
    const peak = parseFloat(cfg.peak_equity) || 0;
    const cur = parseFloat(currentTotalEquity) || 0;
    const consec = Math.max(0, parseInt(cfg.consec_losses, 10) || 0);

    const ddPct = peak > 0 ? Math.max(0, ((peak - cur) / peak) * 100) : 0;

    // Evaluate DD track & Consec-Loss track independently, then pick stricter (higher tier)
    const ddTier = ddPct >= 6 ? 3 : ddPct >= 4 ? 2 : ddPct >= 2 ? 1 : 0;
    const lossTier = consec >= 10 ? 3 : consec >= 7 ? 2 : consec >= 4 ? 1 : 0;
    const tier = Math.max(ddTier, lossTier);

    const meta = [
      { code: 'L0', name: 'L0 基準', scale: 1.0, badge: 'badge-green', color: 'var(--green)', desc: '正常全速執行（100% 注碼）' },
      { code: 'L1', name: 'L1 警戒', scale: 0.5, badge: 'badge-amber', color: 'var(--amber)', desc: '自動減半注碼（50% 注碼）' },
      { code: 'L2', name: 'L2 試探', scale: 0.25, badge: 'badge-amber', color: '#fb923c', desc: '縮至四分之一試水（25% 注碼）' },
      { code: 'L3', name: 'L3 熔斷', scale: 0.0, badge: 'badge-red', color: 'var(--red)', desc: '強制停手冷靜（0% 禁止開新倉）' },
    ][tier];

    const triggers = [];
    if (ddTier === tier && tier > 0) triggers.push(`回撤 DD ${ddPct.toFixed(2)}%`);
    if (lossTier === tier && tier > 0) triggers.push(`連蝕 ${consec} 單`);

    return {
      tier,
      ...meta,
      ddPct: Number(ddPct.toFixed(2)),
      consecLosses: consec,
      triggerText: triggers.length > 0 ? `觸發原因：${triggers.join(' ＋ ')}` : '雙軌正常（未觸發防守縮倉）',
    };
  }

  /* ------------------------------------------------------------------------
     FORMULA 3: 雙重封頂股數公式（0.3% 風險 ＋ 25% 單股上限，支援加碼合併）
     ------------------------------------------------------------------------ */
  function calcPositionSize(cfg, defense, input) {
    const base = parseFloat(cfg.weekly_base) || 0;
    const fx = parseFloat(cfg.fx_rate) || 7.78;
    const scale = defense.scale;

    const entry = parseFloat(input.entry_price);
    const stop = parseFloat(input.stop_price);
    const existingShares = Math.max(0, parseFloat(input.existing_shares) || 0);
    const side = input.side === 'SHORT' ? 'SHORT' : 'LONG';

    const riskBudgetHkd = base * 0.003 * scale;
    const riskBudgetUsd = fx > 0 ? riskBudgetHkd / fx : 0;
    const maxStockCapHkd = base * 0.25 * scale;
    const maxStockCapUsd = fx > 0 ? maxStockCapHkd / fx : 0;

    if (!Number.isFinite(entry) || !Number.isFinite(stop) || entry <= 0 || stop <= 0) {
      return {
        valid: false,
        error: '',
        riskBudgetUsd,
        riskBudgetHkd,
        maxStockCapUsd,
        maxStockCapHkd,
      };
    }

    // Direction sanity check
    if (side === 'LONG' && stop >= entry) {
      return {
        valid: false,
        error: '做多（LONG）時，止損價必須低於入場價！',
        riskBudgetUsd,
        riskBudgetHkd,
        maxStockCapUsd,
        maxStockCapHkd,
      };
    }
    if (side === 'SHORT' && stop <= entry) {
      return {
        valid: false,
        error: '做空（SHORT）時，止損價必須高於入場價！',
        riskBudgetUsd,
        riskBudgetHkd,
        maxStockCapUsd,
        maxStockCapHkd,
      };
    }

    const stopDist = Math.abs(entry - stop);
    const stopPct = (stopDist / entry) * 100;

    if (scale === 0) {
      return {
        valid: true,
        halted: true,
        riskBudgetUsd: 0,
        riskBudgetHkd: 0,
        maxStockCapUsd: 0,
        maxStockCapHkd: 0,
        stopDist,
        stopPct,
        riskShares: 0,
        capTotalShares: 0,
        capAddShares: 0,
        finalShares: 0,
        cappedBy25Pct: false,
        investUsd: 0,
        investHkd: 0,
        mergedTotalShares: existingShares,
        mergedInvestUsd: existingShares * entry,
        mergedInvestPct: base > 0 ? ((existingShares * entry * fx) / base) * 100 : 0,
        actualRiskUsd: 0,
        actualRiskHkd: 0,
        actualRiskPct: 0,
      };
    }

    const riskShares = Math.floor(riskBudgetUsd / stopDist);
    const capTotalShares = Math.floor(maxStockCapUsd / entry);
    const capAddShares = Math.max(0, capTotalShares - existingShares);
    const finalShares = Math.min(riskShares, capAddShares);
    const cappedBy25Pct = capAddShares < riskShares;

    const investUsd = finalShares * entry;
    const investHkd = investUsd * fx;
    const mergedTotalShares = existingShares + finalShares;
    const mergedInvestUsd = mergedTotalShares * entry;
    const mergedInvestHkd = mergedInvestUsd * fx;
    const mergedInvestPct = base > 0 ? (mergedInvestHkd / base) * 100 : 0;

    const actualRiskUsd = finalShares * stopDist;
    const actualRiskHkd = actualRiskUsd * fx;
    const actualRiskPct = base > 0 ? (actualRiskHkd / base) * 100 : 0;

    return {
      valid: true,
      halted: false,
      riskBudgetUsd,
      riskBudgetHkd,
      maxStockCapUsd,
      maxStockCapHkd,
      stopDist,
      stopPct,
      riskShares,
      capTotalShares,
      capAddShares,
      finalShares,
      cappedBy25Pct,
      investUsd,
      investHkd,
      mergedTotalShares,
      mergedInvestUsd,
      mergedInvestHkd,
      mergedInvestPct,
      actualRiskUsd,
      actualRiskHkd,
      actualRiskPct,
    };
  }

  /* ------------------------------------------------------------------------
     FORMULA 4: 連蝕計數器自動更新規則（避免假訊號）
     - R_multiple < -0.5  → consec_losses + 1
     - R_multiple >= 2.0  → consec_losses = 0
     - -0.5 <= R < 2.0    → 維持不變
     ------------------------------------------------------------------------ */
  function stepConsecLosses(currentCount, rMultiple) {
    if (rMultiple === null || rMultiple === undefined || isNaN(rMultiple)) {
      return { next: currentCount, action: 'unchanged' };
    }
    if (rMultiple < -0.5) {
      return { next: currentCount + 1, action: 'increment' };
    }
    if (rMultiple >= 2.0) {
      return { next: 0, action: 'reset' };
    }
    return { next: currentCount, action: 'unchanged' };
  }

  function applyClosedTradeToConsecLosses(trade) {
    if (!trade || trade.status !== 'Closed') return null;
    const rm = window.TJ.Analytics.getTradeRiskMetrics(trade);
    if (rm.rMultiple === null) return null;

    let result = null;
    window.TJ.Store.update((s) => {
      if (!s.positionManager || !s.positionManager.account_config) return;
      const cur = Math.max(0, parseInt(s.positionManager.account_config.consec_losses, 10) || 0);
      const stepped = stepConsecLosses(cur, rm.rMultiple);
      s.positionManager.account_config.consec_losses = stepped.next;
      result = { prev: cur, next: stepped.next, action: stepped.action, rMultiple: rm.rMultiple };
    });
    return result;
  }

  function recalcConsecLossesFromHistory(trades) {
    const closedChrono = (trades || [])
      .filter((t) => t.status === 'Closed')
      .slice()
      .sort((a, b) => {
        const dA = a.exitDate || a.entryDate || '';
        const dB = b.exitDate || b.entryDate || '';
        if (dA !== dB) return dA.localeCompare(dB);
        return String(a.id || '').localeCompare(String(b.id || ''));
      });

    let count = 0;
    let evaluated = 0;
    for (const t of closedChrono) {
      const rm = window.TJ.Analytics.getTradeRiskMetrics(t);
      if (rm.rMultiple === null) continue;
      evaluated++;
      count = stepConsecLosses(count, rm.rMultiple).next;
    }
    return { count, evaluated };
  }

  /* ------------------------------------------------------------------------
     RENDER TAB: 倉位管理
     ------------------------------------------------------------------------ */
  function render(main) {
    const pm = getPM();
    const cfg = pm.account_config;
    const positions = pm.open_positions || [];
    const fx = parseFloat(cfg.fx_rate) || 7.78;
    const base = parseFloat(cfg.weekly_base) || 0;

    const floorStats = calcFloorAndBuffer(cfg, positions);
    const defense = calcDefenseLevel(cfg, floorStats.guaranteedFloor);
    const sizing = calcPositionSize(cfg, defense, sizerState);

    // Check if typed ticker already exists in open_positions (helpful for pyramid/add-on)
    const typedTicker = (sizerState.ticker || '').trim().toUpperCase();
    const matchedOpen = typedTicker
      ? positions.find((p) => (p.ticker || '').toUpperCase() === typedTicker && p.side === sizerState.side)
      : null;

    const exposurePctOfBase = base > 0 ? (floorStats.totalGrossExposureHkd / base) * 100 : 0;

    main.innerHTML = `
      <div class="section-header">
        <div>
          <div class="section-title">🛡️ 倉位管理與多空風控引擎</div>
          <div class="card-subtitle">以「已實現淨值＋各倉鎖定盈虧」精算保底淨值與盈利緩衝，支援 L0–L3 自動防守縮倉與 0.3% / 25% 雙重封頂</div>
        </div>
        <div class="flex-row">
          <span class="badge ${defense.badge}" style="font-size:12.5px;padding:5px 12px;">${esc(defense.name)} · 縮倉系數 ${defense.scale.toFixed(2)}×</span>
        </div>
      </div>

      <!-- Top 4 Live KPI Summary Cards -->
      <div class="grid-4 mb-20">
        <div class="kpi-card" style="border-color:${defense.tier >= 3 ? 'var(--red)' : defense.tier >= 1 ? 'var(--amber)' : 'rgba(16,185,129,0.4)'};">
          <div class="kpi-label">自動防守級別（雙軌較嚴格）</div>
          <div class="kpi-value mono" style="color:${defense.color};">${esc(defense.name)} <span style="font-size:14px;">(${defense.scale.toFixed(2)}×)</span></div>
          <div class="kpi-sub">DD：${defense.ddPct.toFixed(2)}% · 連蝕：${defense.consecLosses} 單</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">保底淨值 (Guaranteed Floor)</div>
          <div class="kpi-value mono ${floorStats.guaranteedFloor >= cfg.peak_equity ? 'pos' : ''}">${fmtHKD(floorStats.guaranteedFloor)}</div>
          <div class="kpi-sub">已實現 ${fmtHKD(cfg.realized_equity)} ${floorStats.totalLockedPnlHkd >= 0 ? '+' : ''}${fmtHKD(floorStats.totalLockedPnlHkd)} 鎖定</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">可動用盈利緩衝（預留 20% 跳空邊際）</div>
          <div class="kpi-value mono pos">${fmtHKD(floorStats.usableBuffer)}</div>
          <div class="kpi-sub">max(0, 保底 − 基數) × 0.8 · 約 ${fmtUSD(floorStats.usableBuffer / fx)}</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">本週折讓計倉基數 (Weekly Base)</div>
          <div class="kpi-value mono">${fmtHKD(cfg.weekly_base)}</div>
          <div class="kpi-sub">折讓 ${cfg.discount_rate}× · 匯率 ${fx} · 鎖定日 ${esc(cfg.weekly_base_locked_at || '—')}</div>
        </div>
      </div>

      ${
        defense.tier === 3
          ? `<div class="card mb-20" style="border-color:var(--red);background:rgba(239,68,68,0.12);padding:14px 18px;">
              <div style="font-weight:700;color:#fca5a5;font-size:14.5px;">🛑 L3 熔斷強制停手警報（${esc(defense.triggerText)}）</div>
              <div style="font-size:13px;color:var(--text-secondary);margin-top:4px;">縮倉系數已強制鎖定為 <strong>0.00</strong>，建議股數已歸零。請立即停止開新倉，徹底覆盤並等候市況與心態恢復！</div>
            </div>`
          : ''
      }

      <!-- MODULE 3: POSITION SIZER (10-Second Pre-Order Calculator) -->
      <div class="card mb-20" style="border-color:rgba(99, 102, 241, 0.45);">
        <div class="card-header">
          <div>
            <div class="card-title">🧮 落單計算器（下單前 10 秒核對股數、25% 封頂與合併風險）</div>
            <div class="card-subtitle">${esc(defense.triggerText)} · 基準單筆風險 0.3%（${fmtUSD(sizing.riskBudgetUsd)}）· 單股上限 25%（${fmtUSD(sizing.maxStockCapUsd)}）</div>
          </div>
          <button class="btn btn-ghost btn-xs" id="btnResetSizer">清空輸入</button>
        </div>

        <div class="form-grid-4 mb-16" style="grid-template-columns:repeat(5, minmax(0, 1fr));">
          <div class="form-field">
            <label>美股代號 (Ticker)</label>
            <input id="szTicker" class="input mono" placeholder="例：NVDA" value="${esc(sizerState.ticker)}" style="text-transform:uppercase;font-weight:700;" />
          </div>
          <div class="form-field">
            <label>方向 (LONG / SHORT)</label>
            <select id="szSide" class="input">
              <option value="LONG" ${sizerState.side === 'LONG' ? 'selected' : ''}>做多（LONG）</option>
              <option value="SHORT" ${sizerState.side === 'SHORT' ? 'selected' : ''}>做空（SHORT）</option>
            </select>
          </div>
          <div class="form-field">
            <label>入場價 (USD)</label>
            <input id="szEntry" type="number" step="any" class="input mono" placeholder="例：135.50" value="${esc(sizerState.entry_price)}" />
          </div>
          <div class="form-field">
            <label style="color:var(--amber);">止損價 (USD) ★</label>
            <input id="szStop" type="number" step="any" class="input mono" placeholder="例：132.80" value="${esc(sizerState.stop_price)}" />
          </div>
          <div class="form-field">
            <label>
              現有股數（加碼選填）
              ${matchedOpen ? `<a href="#" id="btnFillExistingSh" style="color:var(--cyan);margin-left:4px;text-decoration:underline;">帶入 ${matchedOpen.shares} 股</a>` : ''}
            </label>
            <input id="szExisting" type="number" step="any" class="input mono" placeholder="0" value="${esc(sizerState.existing_shares)}" />
          </div>
        </div>

        <div id="sizerOutputBox">
          ${renderSizerOutput(sizing, defense, cfg)}
        </div>
      </div>

      <!-- MODULE 2: OPEN POSITIONS MONITOR -->
      <div class="card mb-20">
        <div class="card-header">
          <div>
            <div class="card-title">📊 持倉監控表（${positions.length} 隻持倉 · 總曝險 ${fmtHKD(floorStats.totalGrossExposureHkd)} / 佔基數 ${exposurePctOfBase.toFixed(1)}%）</div>
            <div class="card-subtitle">已鎖定利潤：<span class="pos mono">${fmtHKD(floorStats.totalLockedProfitHkd, true)}</span> · 未平倉風險：<span class="neg mono">${fmtHKD(floorStats.totalOpenRiskHkd)}</span> · 淨鎖定盈虧：<strong class="mono ${floorStats.totalLockedPnlHkd >= 0 ? 'pos' : 'neg'}">${fmtHKD(floorStats.totalLockedPnlHkd, true)}</strong></div>
          </div>
          <button class="btn btn-accent btn-sm" id="btnImportIBToPositions">📥 匯入 IB CSV 自動同步持倉</button>
        </div>

        <!-- Quick Add Open Position Form -->
        <div class="form-grid-4 mb-16" style="grid-template-columns:1.1fr 1fr 1fr 1.1fr 1.2fr auto;align-items:end;background:var(--bg-surface-2);padding:12px;border-radius:var(--radius-md);border:1px solid var(--border-subtle);">
          <div class="form-field">
            <label>Ticker</label>
            <input id="opTicker" class="input mono" placeholder="NVDA" style="text-transform:uppercase;font-weight:700;" />
          </div>
          <div class="form-field">
            <label>方向</label>
            <select id="opSide" class="input">
              <option value="LONG">做多 (LONG)</option>
              <option value="SHORT">做空 (SHORT)</option>
            </select>
          </div>
          <div class="form-field">
            <label>股數</label>
            <input id="opShares" type="number" step="any" class="input mono" placeholder="100" />
          </div>
          <div class="form-field">
            <label>開倉價 (USD)</label>
            <input id="opEntry" type="number" step="any" class="input mono" placeholder="135.50" />
          </div>
          <div class="form-field">
            <label>現時 RTH 止損價 (USD)</label>
            <input id="opStop" type="number" step="any" class="input mono" placeholder="132.80" />
          </div>
          <button class="btn btn-primary btn-sm" id="btnAddOpenPos" style="height:35px;">+ 新增持倉</button>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>股票代號</th>
                <th>方向</th>
                <th>股數</th>
                <th>開倉價 (USD)</th>
                <th>現時 RTH 止損價（可直接修改）</th>
                <th>持倉市值 (USD / 佔基數)</th>
                <th>單倉鎖定盈虧 (HKD)</th>
                <th>風控狀態</th>
                <th style="text-align:right;">操作</th>
              </tr>
            </thead>
            <tbody>
              ${
                positions.length === 0
                  ? `<tr><td colspan="9"><div class="empty-state" style="padding:24px;">目前未有持倉（空倉狀態，保底淨值 = 已實現淨值 ${fmtHKD(cfg.realized_equity)}）。可於上方新增或從落單計算器一鍵加入。</div></td></tr>`
                  : positions
                      .map((p) => {
                        const lp = calcLockedPnlHkd(p, fx);
                        const valUsd = (parseFloat(p.shares) || 0) * (parseFloat(p.entry_price) || 0);
                        const pctBase = base > 0 ? ((valUsd * fx) / base) * 100 : 0;
                        const isFree = lp >= 0;
                        const needsConfirm = Boolean(p.stop_needs_confirm);
                        return `
                          <tr>
                            <td class="ticker-cell">
                              ${esc(p.ticker)}
                              ${p.source === 'IBKR CSV' ? `<span class="badge badge-cyan" style="font-size:10px;padding:1px 5px;margin-left:4px;">IB</span>` : ''}
                            </td>
                            <td><span class="badge ${p.side === 'LONG' ? 'badge-green' : 'badge-red'}">${p.side === 'LONG' ? '做多 LONG' : '做空 SHORT'}</span></td>
                            <td class="mono">${p.shares}</td>
                            <td class="mono">$${p.entry_price}</td>
                            <td>
                              <input type="number" step="any" class="input mono op-stop-edit" data-pos-id="${esc(p.id)}" value="${esc(p.current_stop)}" style="max-width:120px;padding:4px 8px;border-color:${needsConfirm ? 'var(--amber)' : isFree ? 'rgba(16,185,129,0.5)' : 'var(--border)'};" />
                              ${needsConfirm ? `<div style="font-size:10.5px;color:var(--amber);margin-top:2px;">預設 -2.5%，請改為 IB 實際止損</div>` : ''}
                            </td>
                            <td class="mono" style="font-size:12.5px;">
                              <div>${fmtUSD(valUsd)}</div>
                              <div class="text-muted" style="font-size:11px;">${pctBase.toFixed(1)}% 基數</div>
                            </td>
                            <td class="mono ${lp >= 0 ? 'pos' : 'neg'}" style="font-weight:700;">${fmtHKD(lp, true)}</td>
                            <td>
                              ${
                                needsConfirm
                                  ? `<span class="badge badge-amber">✏️ 待填實際止損</span>`
                                  : `<span class="badge ${isFree ? 'badge-green' : 'badge-amber'}">${isFree ? '🛡️ 已保本 / 鎖利' : '⚠️ 尚有風險'}</span>`
                              }
                            </td>
                            <td style="text-align:right;">
                              <button class="btn btn-danger btn-xs" data-del-pos="${esc(p.id)}">平倉移除</button>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- MODULE 1: ACCOUNT CONFIG + DEFENSE RULES REFERENCE -->
      <div class="grid-dash">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">⚙️ 風控設定表 (account_config)</div>
              <div class="card-subtitle">每週五鎖定一次本週折讓基數，避免盤中浮盈浮虧跳動干擾計倉注碼</div>
            </div>
            <button class="btn btn-accent btn-sm" id="btnLockWeeklyBase">🔒 每週五鎖定本週基數</button>
          </div>

          <div class="form-grid-3 mb-16">
            <div class="form-field">
              <label>歷史高點淨值 peak_equity (HKD)</label>
              <input id="cfgPeak" type="number" step="any" class="input mono" value="${esc(cfg.peak_equity)}" />
            </div>
            <div class="form-field">
              <label>已實現淨值 realized_equity (HKD)</label>
              <input id="cfgRealized" type="number" step="any" class="input mono" value="${esc(cfg.realized_equity)}" />
            </div>
            <div class="form-field">
              <label>折讓系數 discount_rate</label>
              <select id="cfgDiscount" class="input mono">
                ${[0.75, 0.85, 0.95, 1.0]
                  .map((r) => `<option value="${r}" ${Number(cfg.discount_rate) === r ? 'selected' : ''}>${r.toFixed(2)}（${Math.round(r * 100)}%）</option>`)
                  .join('')}
              </select>
            </div>
          </div>

          <div class="form-grid-3 mb-16">
            <div class="form-field">
              <label>本週折讓計倉基數 weekly_base (HKD)</label>
              <input id="cfgBase" type="number" step="any" class="input mono" value="${esc(cfg.weekly_base)}" />
            </div>
            <div class="form-field">
              <label>港幣兌美元匯率 fx_rate</label>
              <input id="cfgFx" type="number" step="0.01" class="input mono" value="${esc(cfg.fx_rate)}" />
            </div>
            <div class="form-field">
              <label>連蝕計數器 consec_losses</label>
              <input id="cfgConsec" type="number" min="0" step="1" class="input mono" value="${esc(cfg.consec_losses)}" />
            </div>
          </div>

          <!-- Live 0.5% / 0.3% / 0.25% Risk Reference Table -->
          <div id="cfgRiskTiersBox" class="mb-16">
            ${renderCfgRiskTiers(cfg.weekly_base, cfg.fx_rate, defense.scale)}
          </div>

          <div class="flex-between">
            <div class="flex-row">
              <button class="btn btn-primary btn-sm" id="btnSaveCfg">儲存風控設定</button>
              <button class="btn btn-ghost btn-sm" id="btnSyncPeak">📈 以保底淨值更新高點</button>
              <button class="btn btn-ghost btn-sm" id="btnRecalcConsec">🔄 依交易紀錄重算連蝕</button>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-title mb-16">📐 雙軌防守級別與連蝕規則速查</div>
          <div style="font-size:12.5px;color:var(--text-secondary);display:flex;flex-direction:column;gap:8px;">
            <div class="flex-between" style="padding:7px 10px;border-radius:6px;background:var(--bg-surface-2);border-left:3px solid var(--green);">
              <span><strong class="pos">L0 基準</strong>（DD &lt; 2% 且 連蝕 &lt; 4）</span>
              <span class="mono">scale = 1.00</span>
            </div>
            <div class="flex-between" style="padding:7px 10px;border-radius:6px;background:var(--bg-surface-2);border-left:3px solid var(--amber);">
              <span><strong style="color:var(--amber);">L1 警戒</strong>（DD ≥ 2% 或 連蝕 ≥ 4）</span>
              <span class="mono">scale = 0.50</span>
            </div>
            <div class="flex-between" style="padding:7px 10px;border-radius:6px;background:var(--bg-surface-2);border-left:3px solid #fb923c;">
              <span><strong style="color:#fb923c;">L2 試探</strong>（DD ≥ 4% 或 連蝕 ≥ 7）</span>
              <span class="mono">scale = 0.25</span>
            </div>
            <div class="flex-between" style="padding:7px 10px;border-radius:6px;background:var(--bg-surface-2);border-left:3px solid var(--red);">
              <span><strong class="neg">L3 熔斷</strong>（DD ≥ 6% 或 連蝕 ≥ 10）</span>
              <span class="mono">scale = 0.00</span>
            </div>
          </div>
          <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border-subtle);font-size:12px;color:var(--text-muted);line-height:1.65;">
            <div><strong>連蝕自動更新規則（避免假訊號）：</strong></div>
            <div>• 已平倉虧損 <code>R &lt; -0.5R</code> → 連蝕 <strong>+1</strong></div>
            <div>• 已平倉獲利 <code>R ≥ +2.0R</code> → 連蝕 <strong>歸零 (0)</strong></div>
            <div>• 介乎 <code>-0.5R 至 +2.0R</code>（保本／微蝕／蚊型止盈）→ <strong>維持不變</strong></div>
          </div>
        </div>
      </div>
    `;

    bindEvents(main, cfg, positions, floorStats, defense);
  }

  function renderCfgRiskTiers(weeklyBase, fxRate, scale) {
    const base = parseFloat(weeklyBase) || 0;
    const fx = parseFloat(fxRate) || 7.78;
    const sc = typeof scale === 'number' ? scale : 1.0;

    const tiers = [
      { pct: 0.5, label: '🟢 0.50%（綠燈進攻）', color: 'var(--green)' },
      { pct: 0.3, label: '🟡 0.30%（標準／黃燈）', color: 'var(--amber)' },
      { pct: 0.25, label: '🔴 0.25%（紅燈防禦）', color: '#f87171' },
    ];

    const cap25Hkd = base * 0.25;
    const cap25Usd = fx > 0 ? cap25Hkd / fx : 0;

    return `
      <div style="background:var(--bg-surface-2);border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:12px 14px;">
        <div class="flex-between" style="margin-bottom:10px;">
          <span style="font-size:12px;font-weight:700;color:var(--text-primary);">💵 單筆風險速算（按本週計倉基數 ${fmtHKD(base)} ÷ ${fx}）</span>
          <span class="mono text-muted" style="font-size:11.5px;">25% 單股上限：${fmtHKD(cap25Hkd)}（${fmtUSD(cap25Usd)}）</span>
        </div>
        <div class="grid-3" style="gap:10px;">
          ${tiers
            .map((t) => {
              const hkd = base * (t.pct / 100);
              const usd = fx > 0 ? hkd / fx : 0;
              const scaledUsd = usd * sc;
              return `
                <div style="background:var(--bg-surface);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:10px 12px;">
                  <div style="font-size:11.5px;font-weight:600;color:${t.color};margin-bottom:4px;">${t.label}</div>
                  <div class="mono" style="font-size:15px;font-weight:700;">${fmtUSD(usd)}</div>
                  <div class="mono text-muted" style="font-size:11.5px;">${fmtHKD(hkd)}</div>
                  ${
                    sc < 1
                      ? `<div class="mono" style="font-size:11px;color:var(--amber);margin-top:3px;">縮倉後 (${sc.toFixed(2)}×)：${fmtUSD(scaledUsd)}</div>`
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  function renderSizerOutput(sizing, defense, cfg) {
    if (!sizing.valid) {
      if (sizing.error) {
        return `<div class="badge badge-red" style="padding:10px 14px;font-size:13px;">⚠️ ${esc(sizing.error)}</div>`;
      }
      return `
        <div class="card" style="background:var(--bg-surface-2);padding:14px 16px;">
          <div class="flex-between">
            <span class="text-muted" style="font-size:13px;">輸入 <strong>入場價</strong> 同 <strong>止損價</strong>，即時算出建議股數、投入金額、實際風險與 25% 封頂檢查。</span>
            <span class="mono muted" style="font-size:12px;">單筆風險預算：${fmtUSD(sizing.riskBudgetUsd)} · 單股上限：${fmtUSD(sizing.maxStockCapUsd)}</span>
          </div>
        </div>
      `;
    }

    const capBadge = sizing.halted
      ? `<span class="badge badge-red">🛑 L3 熔斷：禁止開新倉</span>`
      : sizing.cappedBy25Pct
      ? `<span class="badge badge-amber">⚠️ 已觸發 25% 單股倉位封頂（由 ${sizing.riskShares} 股壓至 ${sizing.finalShares} 股）</span>`
      : `<span class="badge badge-green">✅ 未觸發 25% 封頂（按 0.3% 風險精算）</span>`;

    const stopWidthBadge =
      sizing.stopPct <= 2.5
        ? `<span class="badge badge-green">極窄止損 ${sizing.stopPct.toFixed(2)}%</span>`
        : `<span class="badge badge-red">止損偏闊 ${sizing.stopPct.toFixed(2)}%</span>`;

    return `
      <div class="card" style="background:var(--bg-surface-2);padding:16px 18px;border-color:${sizing.halted ? 'var(--red)' : sizing.cappedBy25Pct ? 'rgba(245,158,11,0.5)' : 'rgba(16,185,129,0.4)'};">
        <div class="flex-between mb-16">
          <div class="flex-row" style="gap:8px;">
            <span class="badge ${defense.badge}">${esc(defense.name)} (${defense.scale.toFixed(2)}×)</span>
            ${capBadge}
            ${stopWidthBadge}
          </div>
          ${
            !sizing.halted && sizing.finalShares > 0
              ? `<button class="btn btn-primary btn-xs" id="btnAddSizerToOpen">➕ 將此單加入「持倉監控表」</button>`
              : ''
          }
        </div>

        <div class="grid-4">
          <div class="kpi-card" style="background:var(--bg-surface);">
            <div class="kpi-label">最終建議股數（本次下單）</div>
            <div class="kpi-value mono ${sizing.halted ? 'neg' : 'pos'}" style="font-size:24px;">${sizing.finalShares} 股</div>
            <div class="kpi-sub mono">風險推算 ${sizing.riskShares} 股 · 上限餘額 ${sizing.capAddShares} 股</div>
          </div>

          <div class="kpi-card" style="background:var(--bg-surface);">
            <div class="kpi-label">本次投入金額 (USD / HKD)</div>
            <div class="kpi-value mono">${fmtUSD(sizing.investUsd)}</div>
            <div class="kpi-sub mono">${fmtHKD(sizing.investHkd)}（合併總倉 ${sizing.mergedInvestPct.toFixed(1)}%）</div>
          </div>

          <div class="kpi-card" style="background:var(--bg-surface);">
            <div class="kpi-label">實際風險金額 (Actual Risk)</div>
            <div class="kpi-value mono neg">${fmtUSD(sizing.actualRiskUsd)}</div>
            <div class="kpi-sub mono">${fmtHKD(sizing.actualRiskHkd)}（佔基數 ${sizing.actualRiskPct.toFixed(2)}%）</div>
          </div>

          <div class="kpi-card" style="background:var(--bg-surface);">
            <div class="kpi-label">加碼合併後總持倉</div>
            <div class="kpi-value mono">${sizing.mergedTotalShares} 股</div>
            <div class="kpi-sub mono">合併市值 ${fmtUSD(sizing.mergedInvestUsd)} · 上限 ${fmtUSD(sizing.maxStockCapUsd)}</div>
          </div>
        </div>
      </div>
    `;
  }

  function bindEvents(main, cfg, positions, floorStats, defense) {
    const rerender = () => render(main);

    // Live Sizer Inputs (update output box without losing input focus!)
    const updateSizerLive = () => {
      sizerState.ticker = document.getElementById('szTicker').value.trim().toUpperCase();
      sizerState.side = document.getElementById('szSide').value;
      sizerState.entry_price = document.getElementById('szEntry').value;
      sizerState.stop_price = document.getElementById('szStop').value;
      sizerState.existing_shares = document.getElementById('szExisting').value;

      const curPm = getPM();
      const curFloor = calcFloorAndBuffer(curPm.account_config, curPm.open_positions);
      const curDef = calcDefenseLevel(curPm.account_config, curFloor.guaranteedFloor);
      const nextSizing = calcPositionSize(curPm.account_config, curDef, sizerState);

      document.getElementById('sizerOutputBox').innerHTML = renderSizerOutput(nextSizing, curDef, curPm.account_config);
      bindAddSizerBtn(nextSizing);
    };

    function bindAddSizerBtn(currentSizing) {
      const btn = document.getElementById('btnAddSizerToOpen');
      if (!btn) return;
      btn.onclick = () => {
        const tk = (sizerState.ticker || '').trim().toUpperCase();
        if (!tk) {
          window.TJ.Modals.toast('請先輸入美股代號（Ticker）再加入持倉監控表', true);
          return;
        }
        window.TJ.Store.update((s) => {
          s.positionManager.open_positions.unshift({
            id: 'pos_' + Date.now().toString(36),
            ticker: tk,
            side: sizerState.side,
            shares: currentSizing.finalShares,
            entry_price: parseFloat(sizerState.entry_price),
            current_stop: parseFloat(sizerState.stop_price),
          });
        });
        window.TJ.Modals.toast(`已將 ${tk}（${currentSizing.finalShares} 股）加入持倉監控表！`);
        rerender();
      };
    }

    ['szTicker', 'szSide', 'szEntry', 'szStop', 'szExisting'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', updateSizerLive);
        el.addEventListener('change', updateSizerLive);
      }
    });
    bindAddSizerBtn(calcPositionSize(cfg, defense, sizerState));

    const btnFillEx = document.getElementById('btnFillExistingSh');
    if (btnFillEx) {
      btnFillEx.onclick = (e) => {
        e.preventDefault();
        const tk = (sizerState.ticker || '').trim().toUpperCase();
        const found = positions.find((p) => (p.ticker || '').toUpperCase() === tk && p.side === sizerState.side);
        if (found) {
          sizerState.existing_shares = String(found.shares);
          document.getElementById('szExisting').value = sizerState.existing_shares;
          updateSizerLive();
        }
      };
    }

    document.getElementById('btnResetSizer').onclick = () => {
      sizerState.ticker = '';
      sizerState.side = 'LONG';
      sizerState.entry_price = '';
      sizerState.stop_price = '';
      sizerState.existing_shares = '';
      rerender();
    };

    // Open Positions: Add / Inline Stop Update / Remove
    document.getElementById('btnAddOpenPos').onclick = () => {
      const ticker = document.getElementById('opTicker').value.trim().toUpperCase();
      const side = document.getElementById('opSide').value;
      const shares = parseFloat(document.getElementById('opShares').value);
      const entry_price = parseFloat(document.getElementById('opEntry').value);
      const current_stop = parseFloat(document.getElementById('opStop').value);

      if (!ticker || !Number.isFinite(shares) || shares <= 0 || !Number.isFinite(entry_price) || entry_price <= 0 || !Number.isFinite(current_stop) || current_stop <= 0) {
        window.TJ.Modals.toast('請填寫完整 Ticker、股數、開倉價及 RTH 止損價', true);
        return;
      }
      window.TJ.Store.update((s) => {
        s.positionManager.open_positions.unshift({
          id: 'pos_' + Date.now().toString(36),
          ticker,
          side,
          shares,
          entry_price,
          current_stop,
        });
      });
      window.TJ.Modals.toast(`已新增持倉：${ticker} (${side} ${shares} 股)`);
      rerender();
    };

    const btnImportIBPos = document.getElementById('btnImportIBToPositions');
    if (btnImportIBPos) {
      btnImportIBPos.onclick = () => {
        window.TJ.Modals.openIBKRImportModal(() => rerender());
      };
    }

    document.querySelectorAll('.op-stop-edit').forEach((inp) => {
      inp.onchange = () => {
        const pid = inp.getAttribute('data-pos-id');
        const nextStop = parseFloat(inp.value);
        if (!Number.isFinite(nextStop) || nextStop <= 0) return;
        window.TJ.Store.update((s) => {
          const pos = s.positionManager.open_positions.find((x) => x.id === pid);
          if (pos) {
            pos.current_stop = nextStop;
            pos.stop_needs_confirm = false;
          }
        });
        window.TJ.Modals.toast('已更新止損價並重新計算保底淨值與可用緩衝！');
        rerender();
      };
    });

    document.querySelectorAll('[data-del-pos]').forEach((btn) => {
      btn.onclick = () => {
        const pid = btn.getAttribute('data-del-pos');
        window.TJ.Store.update((s) => {
          s.positionManager.open_positions = s.positionManager.open_positions.filter((x) => x.id !== pid);
        });
        window.TJ.Modals.toast('已移除平倉持倉');
        rerender();
      };
    });

    // Account Config: Save / Lock Weekly Base / Sync Peak / Recalc Consec Losses
    const readCfgInputs = () => ({
      peak_equity: parseFloat(document.getElementById('cfgPeak').value) || 0,
      realized_equity: parseFloat(document.getElementById('cfgRealized').value) || 0,
      discount_rate: parseFloat(document.getElementById('cfgDiscount').value) || 0.85,
      weekly_base: parseFloat(document.getElementById('cfgBase').value) || 0,
      fx_rate: parseFloat(document.getElementById('cfgFx').value) || 7.78,
      consec_losses: Math.max(0, parseInt(document.getElementById('cfgConsec').value, 10) || 0),
    });

    const updateCfgTiersLive = () => {
      const vals = readCfgInputs();
      const box = document.getElementById('cfgRiskTiersBox');
      if (box) {
        box.innerHTML = renderCfgRiskTiers(vals.weekly_base, vals.fx_rate, defense.scale);
      }
    };
    ['cfgBase', 'cfgFx'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', updateCfgTiersLive);
    });

    document.getElementById('btnSaveCfg').onclick = () => {
      const vals = readCfgInputs();
      window.TJ.Store.update((s) => {
        Object.assign(s.positionManager.account_config, vals);
      });
      window.TJ.Modals.toast('已儲存風控設定並自動同步雲端！');
      rerender();
    };

    document.getElementById('btnLockWeeklyBase').onclick = () => {
      const vals = readCfgInputs();
      const lockedBase = Number((vals.realized_equity * vals.discount_rate).toFixed(2));
      const today = new Date().toISOString().slice(0, 10);
      window.TJ.Store.update((s) => {
        Object.assign(s.positionManager.account_config, vals, {
          weekly_base: lockedBase,
          weekly_base_locked_at: today,
        });
      });
      window.TJ.Modals.toast(`🔒 已鎖定本週折讓計倉基數為 ${fmtHKD(lockedBase)}（${vals.discount_rate}×）！`);
      rerender();
    };

    document.getElementById('btnSyncPeak').onclick = () => {
      const vals = readCfgInputs();
      const nextPeak = Math.max(vals.peak_equity, floorStats.guaranteedFloor);
      window.TJ.Store.update((s) => {
        Object.assign(s.positionManager.account_config, vals, { peak_equity: nextPeak });
      });
      window.TJ.Modals.toast(`📈 歷史高點淨值已更新為 ${fmtHKD(nextPeak)}`);
      rerender();
    };

    document.getElementById('btnRecalcConsec').onclick = () => {
      const res = recalcConsecLossesFromHistory(window.TJ.Store.get().trades);
      window.TJ.Store.update((s) => {
        s.positionManager.account_config.consec_losses = res.count;
      });
      window.TJ.Modals.toast(`🔄 已依 ${res.evaluated} 筆含 R 倍數平倉單重算連蝕：目前為 ${res.count} 單`);
      rerender();
    };
  }

  /* ------------------------------------------------------------------------
     IBKR CSV → OPEN POSITIONS AUTO-SYNC
     - Existing ticker+side: updates shares & entry_price, PRESERVES user's current_stop
     - New ticker+side: reuses Open trade's initialStopLoss if present, else conservative -2.5% default
     - removeClosed=true: removes old positions no longer in IB Open Positions
     ------------------------------------------------------------------------ */
  function syncOpenPositionsFromIBKR(incomingPositions, options = {}) {
    const removeClosed = Boolean(options.removeClosed);
    const list = Array.isArray(incomingPositions) ? incomingPositions : [];
    let added = 0;
    let updated = 0;
    let removed = 0;
    let total = 0;

    window.TJ.Store.update((s) => {
      if (!s.positionManager) {
        s.positionManager = getPM();
      }
      const existing = s.positionManager.open_positions || [];
      const existingMap = new Map();
      for (const p of existing) {
        const key = `${String(p.ticker || '').toUpperCase().trim()}|${p.side === 'SHORT' ? 'SHORT' : 'LONG'}`;
        existingMap.set(key, p);
      }

      const incomingKeys = new Set();
      const nextList = [];

      for (const inc of list) {
        const ticker = String(inc.ticker || '').toUpperCase().trim();
        const side = inc.side === 'SHORT' ? 'SHORT' : 'LONG';
        const shares = Number((parseFloat(inc.shares) || 0).toFixed(4));
        const entryPrice = Number((parseFloat(inc.entry_price) || 0).toFixed(4));
        if (!ticker || shares <= 0 || entryPrice <= 0) continue;

        const key = `${ticker}|${side}`;
        incomingKeys.add(key);

        if (existingMap.has(key)) {
          const prev = existingMap.get(key);
          nextList.push({
            ...prev,
            ticker,
            side,
            shares,
            entry_price: entryPrice,
            source: 'IBKR CSV',
          });
          updated++;
        } else {
          // Check if an Open trade in s.trades already has initialStopLoss
          const matchedTrade = (s.trades || []).find(
            (t) =>
              t.status === 'Open' &&
              String(t.symbol || '').toUpperCase() === ticker &&
              (t.side === 'Short' ? 'SHORT' : 'LONG') === side &&
              Number(t.initialStopLoss) > 0
          );
          const hasTradeStop = Boolean(matchedTrade);
          const defaultStop = hasTradeStop
            ? Number(matchedTrade.initialStopLoss)
            : Number((entryPrice * (side === 'LONG' ? 0.975 : 1.025)).toFixed(2));

          nextList.push({
            id: 'pos_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
            ticker,
            side,
            shares,
            entry_price: entryPrice,
            current_stop: defaultStop,
            stop_needs_confirm: !hasTradeStop,
            source: 'IBKR CSV',
          });
          added++;
        }
      }

      // Keep or remove old positions not in incoming list
      for (const [key, prev] of existingMap.entries()) {
        if (!incomingKeys.has(key)) {
          if (removeClosed) {
            removed++;
          } else {
            nextList.push(prev);
          }
        }
      }

      s.positionManager.open_positions = nextList;
      total = nextList.length;
    });

    return { added, updated, removed, total };
  }

  return {
    calcLockedPnlHkd,
    calcFloorAndBuffer,
    calcDefenseLevel,
    calcPositionSize,
    stepConsecLosses,
    applyClosedTradeToConsecLosses,
    recalcConsecLossesFromHistory,
    syncOpenPositionsFromIBKR,
    render,
  };
})();
