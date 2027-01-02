/* ==========================================================================
   MODALS & DRAWERS (IBKR CSV Import, Trade Editor, Daily Entry, Analysis)
   ========================================================================== */
window.TJ = window.TJ || {};

window.TJ.Modals = (function () {
  const modalRoot = () => document.getElementById('modalRoot');

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(msg, isError = false) {
    const root = document.getElementById('toastRoot');
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  const MARKET_LIGHTS = [
    '🟢 綠燈（進攻模式 / 主做強勢回調做多）',
    '🟡 黃燈（謹慎精選 / 嚴守半倉與高流動性）',
    '🔴 紅燈（防禦觀望 / 優先反彈做空）',
  ];

  const ENTRY_SETUPS = [
    '9/21 EMA 回調',
    'AVWAP 多重共振',
    'Inside Day 跳空',
    '非計畫爛單 / 情緒單',
  ];

  const SCANNER_SOURCES = [
    'Premarket',
    'Potent',
    'Leader',
    '其他 / 手動觀察',
  ];

  function buildMarketLightOptions(currentVal, allowEmpty = false) {
    const opts = [];
    if (allowEmpty) {
      opts.push(`<option value="" ${!currentVal ? 'selected' : ''}>— 選擇紅黃綠燈 —</option>`);
    }
    const matched = MARKET_LIGHTS.some((x) => x === currentVal);
    for (const light of MARKET_LIGHTS) {
      const sel = currentVal === light || (!matched && currentVal && currentVal.startsWith(light.slice(0, 4)));
      opts.push(`<option value="${esc(light)}" ${sel ? 'selected' : ''}>${esc(light)}</option>`);
    }
    if (currentVal && !matched && !MARKET_LIGHTS.some((x) => currentVal.startsWith(x.slice(0, 4)))) {
      opts.push(`<option value="${esc(currentVal)}" selected>${esc(currentVal)}</option>`);
    }
    return opts.join('');
  }

  function close() {
    const root = modalRoot();
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  function openHTML(html, wide = false) {
    const root = modalRoot();
    root.innerHTML = `<div class="modal-panel ${wide ? 'wide' : ''}">${html}</div>`;
    root.classList.remove('hidden');
    root.onclick = (e) => {
      if (e.target === root) close();
    };
  }

  /* ------------------------------------------------------------------------
     1. IBKR CSV IMPORT MODAL
     ------------------------------------------------------------------------ */
  const SAMPLE_IBKR_CSV = `Statement,Header,Field Name,Field Value
Statement,Data,BrokerName,Interactive Brokers LLC
Statement,Data,Title,Activity Statement
Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee,Basis,Realized P/L,MTM P/L,Code
Trades,Data,Order,Stocks,USD,ALAB,"2026-12-02, 09:38:15",120,118.50,122.10,-14220,-1.20,14221.20,0,432,O
Trades,Data,Order,Stocks,USD,ALAB,"2026-12-02, 10:12:40",60,120.00,122.10,-7200,-1.00,7201.00,0,126,O
Trades,Data,Order,Stocks,USD,ALAB,"2026-12-04, 11:05:22",-90,129.80,128.90,11682,-1.05,-10711.10,969.85,81,C;P
Trades,Data,Order,Stocks,USD,ALAB,"2026-12-08, 15:40:10",-90,136.40,136.10,12276,-1.05,-10711.10,1563.85,27,C
Trades,Data,SubTotal,Stocks,USD,ALAB,,0,,,2538,-4.30,0,2533.70,666,
Trades,Data,Order,Stocks,USD,CRWD,"2026-12-03, 09:45:00",30,362.00,355.00,-10860,-1.00,10861.00,0,-210,O
Trades,Data,Order,Stocks,USD,CRWD,"2026-12-03, 14:22:18",-30,353.50,355.00,10605,-1.00,-10861.00,-257.00,-45,C
Trades,Data,Order,Stocks,USD,META,"2026-12-09, 09:34:50",25,612.40,620.00,-15310,-1.05,15311.05,0,190,O
Trades,Data,Order,Stocks,USD,META,"2026-12-11, 10:25:10",-10,634.00,631.00,6340,-1.00,-6124.42,214.58,30,C;P
Trades,Data,Order,Stocks,USD,META,"2026-12-14, 15:10:05",-15,642.50,641.00,9637.50,-1.00,-9186.63,449.87,22.50,C
Open Positions,Header,DataDiscriminator,Asset Category,Currency,Symbol,Quantity,Mult,Cost Price,Cost Basis,Close Price,Value,Unrealized P/L,Code
Open Positions,Data,Summary,Stocks,USD,NVDA,100,1,135.50,13550,138.90,13890,340,
Open Positions,Data,Summary,Stocks,USD,PLTR,150,1,72.40,10860,74.10,11115,255,`;

  function openIBKRImportModal(onComplete) {
    const state = window.TJ.Store.get();
    let parsedResult = null;
    let newTradesOnly = [];
    let duplicateCount = 0;
    let lastCsvText = '';
    let mergePositions = true; // 預設：自動合併配對買賣計平倉盈虧

    const accOptions = state.accounts
      .map((a) => `<option value="${esc(a.id)}">${esc(a.name)} (${esc(a.broker)})</option>`)
      .join('');

    openHTML(
      `
      <div class="modal-header">
        <div>
          <div style="font-size:16px;font-weight:700;">匯入 Interactive Brokers (IBKR) CSV</div>
          <div class="card-subtitle">自動識別 Activity Statement &amp; Flex Query (Trades)，預設自動配對買賣與分批止盈計平倉盈虧（亦可切換原始成交）</div>
        </div>
        <button class="btn btn-ghost btn-sm" id="btnCloseModal">✕</button>
      </div>
      <div class="modal-body">
        <div class="flex-between mb-16">
          <div class="flex-row" style="gap:12px;">
            <div class="form-field" style="min-width:220px;">
              <label>匯入至帳戶</label>
              <select id="impAccount" class="input">${accOptions}</select>
            </div>
            <div class="form-field" style="min-width:230px;">
              <label>匯入模式</label>
              <select id="impMode" class="input">
                <option value="merged" selected>合併成完整波段（自動配對買賣計平倉盈虧）</option>
                <option value="raw">原始成交（不合併，逐筆匯入）</option>
              </select>
            </div>
          </div>
          <div class="flex-row" style="margin-top:18px;">
            <button class="btn btn-ghost btn-sm" id="btnLoadSampleCSV">試用範例 IB CSV</button>
            <button class="btn btn-ghost btn-sm" id="btnDownloadSampleCSV">下載範例 CSV</button>
          </div>
        </div>

        <div class="dropzone" id="csvDropzone">
          <div style="font-size:28px;margin-bottom:6px;">📄</div>
          <div style="font-weight:600;margin-bottom:4px;">拖放 IBKR CSV 檔案到這裡，或點擊選擇檔案</div>
          <div class="card-subtitle">支援 IBKR Client Portal → Performance &amp; Reports → Statements (Activity CSV) 或 Flex Queries (Trades CSV)</div>
          <input type="file" id="csvFileInput" accept=".csv,text/csv" style="display:none;" />
        </div>

        <div id="importPreviewArea" class="mt-16"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-ghost" id="btnCancelImport">取消</button>
        <button class="btn btn-accent" id="btnConfirmImport" disabled>確認匯入交易</button>
      </div>
    `,
      true
    );

    const dropzone = document.getElementById('csvDropzone');
    const fileInput = document.getElementById('csvFileInput');
    const previewArea = document.getElementById('importPreviewArea');
    const btnConfirm = document.getElementById('btnConfirmImport');

    document.getElementById('btnCloseModal').onclick = close;
    document.getElementById('btnCancelImport').onclick = close;

    function processCSVText(text) {
      lastCsvText = text;
      try {
        const accountId = document.getElementById('impAccount').value;
        mergePositions = document.getElementById('impMode').value === 'merged';
        parsedResult = window.TJ.IBKRParser.parseAndMerge(text, accountId, { mergePositions });
        const existingFps = new Set(window.TJ.Store.get().trades.map((t) => t.fingerprint));

        newTradesOnly = [];
        duplicateCount = 0;
        for (const t of parsedResult.trades) {
          if (existingFps.has(t.fingerprint)) {
            duplicateCount++;
          } else {
            newTradesOnly.push(t);
          }
        }

        const fmt = window.TJ.Analytics.formatMoney;
        const modeSummary = mergePositions
          ? `原始成交 ${parsedResult.rawExecutionsCount} 筆 → 合併為 ${parsedResult.trades.length} 筆波段`
          : `原始成交共 ${parsedResult.rawExecutionsCount} 筆（不合併，逐筆匯入）`;

        const detectedOpen = parsedResult.openPositions || [];
        const hasOpenSection = Boolean(parsedResult.hasOpenPositionsSection);
        const showOpenSyncCard = detectedOpen.length > 0 || hasOpenSection;

        const openSyncHtml = showOpenSyncCard
          ? `
            <div class="card mb-16" style="background:rgba(16,185,129,0.06);border-color:rgba(16,185,129,0.35);padding:12px 14px;">
              <div class="flex-between" style="flex-wrap:wrap;gap:8px;">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:700;color:var(--text-primary);margin:0;">
                  <input type="checkbox" id="chkSyncOpenPos" checked />
                  🛡️ 自動同步持倉至「倉位管理 → 持倉監控表」（偵測到 ${detectedOpen.length} 隻持倉 · ${esc(parsedResult.openPositionsSource || '')}）
                </label>
                <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;color:var(--text-secondary);margin:0;">
                  <input type="checkbox" id="chkRemoveClosedPos" ${hasOpenSection ? 'checked' : ''} />
                  自動移除已平倉舊持倉
                </label>
              </div>
              ${
                detectedOpen.length > 0
                  ? `<div class="flex-row" style="flex-wrap:wrap;gap:6px;margin-top:8px;">
                      ${detectedOpen
                        .map(
                          (p) =>
                            `<span class="badge ${p.side === 'LONG' ? 'badge-green' : 'badge-red'}" style="font-size:11.5px;">${esc(p.ticker)} ${p.side === 'LONG' ? '做多' : '做空'} ${p.shares}股 @ $${p.entry_price}</span>`
                        )
                        .join('')}
                    </div>`
                  : `<div style="font-size:12px;color:var(--text-muted);margin-top:6px;">IBKR Open Positions 報表目前為空倉（0 隻持倉）；勾選上方「自動移除已平倉舊持倉」可一鍵清空持倉監控表。</div>`
              }
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:6px;">
                💡 已存在嘅持倉會自動更新股數與均價，並<strong>保留你填好嘅 RTH 止損價</strong>；新持倉會先以 <strong>-2.5%</strong> 作保守預設止損，匯入後可到「持倉監控表」改成實際止損價。
              </div>
            </div>
          `
          : '';

        previewArea.innerHTML = `
          <div class="flex-between mb-16">
            <div class="flex-row">
              <span class="badge badge-cyan">${esc(parsedResult.format)}</span>
              <span class="badge badge-indigo">${modeSummary}</span>
              ${duplicateCount > 0 ? `<span class="badge badge-amber">已自動略過重複 ${duplicateCount} 筆</span>` : ''}
              ${parsedResult.skippedNonStock > 0 ? `<span class="badge badge-neutral">略過非股票 ${parsedResult.skippedNonStock} 筆</span>` : ''}
            </div>
          </div>
          ${openSyncHtml}
          ${
            newTradesOnly.length === 0
              ? `<div class="empty-state" style="padding:20px;">沒有需要匯入的新交易紀錄（所有成交紀錄均已存在或檔案只含持倉）。</div>`
              : `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>股票代號</th>
                    <th>方向 / 狀態</th>
                    <th>${mergePositions ? '入場 → 出場' : '成交時間'}</th>
                    <th>${mergePositions ? '股數與分段' : '股數'}</th>
                    <th>${mergePositions ? '均價買 / 賣' : '成交價'}</th>
                    <th>手續費</th>
                    <th>淨盈虧</th>
                  </tr>
                </thead>
                <tbody>
                  ${newTradesOnly
                    .map((t) => {
                      const legsCount = (t.executions || []).length;
                      const partialBadge = mergePositions && legsCount > 2 ? `<span class="badge badge-purple">${legsCount} 段成交</span>` : '';
                      const timeText = mergePositions
                        ? `${t.entryDate} → ${t.exitDate || '持倉中'} <span class="text-muted">(${t.holdDays}日)</span>`
                        : esc((t.executions[0] && t.executions[0].dateTime) || t.entryDate);
                      const priceText = mergePositions
                        ? `$${t.avgEntryPrice} → ${t.avgExitPrice ? '$' + t.avgExitPrice : '—'}`
                        : `$${t.avgEntryPrice}`;
                      const sideLabel = mergePositions
                        ? t.side === 'Long' ? '做多' : '做空'
                        : t.side === 'Long' ? '買入' : '賣出';
                      return `
                        <tr>
                          <td class="ticker-cell">${esc(t.symbol)}</td>
                          <td>
                            <span class="badge ${t.side === 'Long' ? 'badge-green' : 'badge-red'}">${sideLabel}</span>
                            <span class="badge ${t.status === 'Closed' ? 'badge-neutral' : 'badge-amber'}">${t.status === 'Closed' ? '已平倉' : '開倉/持倉'}</span>
                          </td>
                          <td class="mono" style="font-size:12px;">${timeText}</td>
                          <td class="mono">${t.shares} ${partialBadge}</td>
                          <td class="mono">${priceText}</td>
                          <td class="mono muted">$${t.commission.toFixed(2)}</td>
                          <td class="mono ${t.netPnl >= 0 ? 'pos' : 'neg'}" style="font-weight:700;">${t.netPnl !== 0 ? fmt(t.netPnl, true) : '—'}</td>
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          `
          }
        `;

        const updateConfirmBtnState = () => {
          const chkSync = document.getElementById('chkSyncOpenPos');
          const willSyncOpen = Boolean(chkSync && chkSync.checked && showOpenSyncCard);
          const canProceed = newTradesOnly.length > 0 || willSyncOpen;
          btnConfirm.disabled = !canProceed;

          if (newTradesOnly.length > 0 && willSyncOpen) {
            btnConfirm.textContent = `確認匯入 ${newTradesOnly.length} 筆交易 ＋ 同步 ${detectedOpen.length} 隻持倉`;
          } else if (newTradesOnly.length > 0) {
            btnConfirm.textContent = `確認匯入 ${newTradesOnly.length} 筆新交易`;
          } else if (willSyncOpen) {
            btnConfirm.textContent = `確認同步 ${detectedOpen.length} 隻持倉至「持倉監控表」`;
          } else {
            btnConfirm.textContent = '確認匯入交易';
          }
        };

        const chkSyncEl = document.getElementById('chkSyncOpenPos');
        if (chkSyncEl) chkSyncEl.onchange = updateConfirmBtnState;
        updateConfirmBtnState();
      } catch (err) {
        previewArea.innerHTML = `<div class="badge badge-red" style="padding:10px 14px;font-size:13px;">解析失敗：${esc(err.message)}</div>`;
        btnConfirm.disabled = true;
      }
    }

    document.getElementById('impMode').onchange = () => {
      if (lastCsvText) processCSVText(lastCsvText);
    };

    dropzone.onclick = () => fileInput.click();
    dropzone.ondragover = (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    };
    dropzone.ondragleave = () => dropzone.classList.remove('dragover');
    dropzone.ondrop = (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const file = e.dataTransfer.files[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = () => processCSVText(reader.result);
        reader.readAsText(file);
      }
    };
    fileInput.onchange = (e) => {
      const file = e.target.files[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = () => processCSVText(reader.result);
        reader.readAsText(file);
      }
    };

    document.getElementById('btnLoadSampleCSV').onclick = () => processCSVText(SAMPLE_IBKR_CSV);
    document.getElementById('btnDownloadSampleCSV').onclick = () => {
      window.TJ.NotionExport.downloadFile('sample-ibkr-activity.csv', SAMPLE_IBKR_CSV, 'text/csv;charset=utf-8');
      toast('已下載範例 IBKR Activity Statement CSV');
    };

    btnConfirm.onclick = () => {
      const chkSync = document.getElementById('chkSyncOpenPos');
      const chkRemove = document.getElementById('chkRemoveClosedPos');
      const willSyncOpen = Boolean(chkSync && chkSync.checked && parsedResult);
      if (newTradesOnly.length === 0 && !willSyncOpen) return;

      const targetAcc = document.getElementById('impAccount').value;
      if (newTradesOnly.length > 0) {
        window.TJ.Store.update((s) => {
          for (const t of newTradesOnly) {
            t.accountId = targetAcc;
            s.trades.unshift(t);
          }
        });
      }

      let syncRes = null;
      if (willSyncOpen && window.TJ.PositionManager && window.TJ.PositionManager.syncOpenPositionsFromIBKR) {
        syncRes = window.TJ.PositionManager.syncOpenPositionsFromIBKR(parsedResult.openPositions || [], {
          removeClosed: Boolean(chkRemove && chkRemove.checked),
        });
      }

      const parts = [];
      if (newTradesOnly.length > 0) parts.push(`匯入 ${newTradesOnly.length} 筆交易`);
      if (syncRes) {
        const sub = [];
        if (syncRes.added > 0) sub.push(`新增 ${syncRes.added}`);
        if (syncRes.updated > 0) sub.push(`更新 ${syncRes.updated}`);
        if (syncRes.removed > 0) sub.push(`移除已平倉 ${syncRes.removed}`);
        parts.push(`持倉監控表已同步（${sub.length > 0 ? sub.join(' / ') : `現有 ${syncRes.total} 隻`}）`);
      }
      toast(`✅ ${parts.join('，')}！`);
      close();
      if (onComplete) onComplete();
    };
  }

  /* ------------------------------------------------------------------------
     2. ADD / EDIT TRADE MODAL (with Live R-Multiple & Execution Legs)
     ------------------------------------------------------------------------ */
  function openTradeModal(tradeId, onComplete) {
    const state = window.TJ.Store.get();
    const existing = tradeId ? state.trades.find((t) => t.id === tradeId) : null;
    const t = existing
      ? JSON.parse(JSON.stringify(existing))
      : {
          id: 'tr_' + Date.now().toString(36),
          fingerprint: 'MANUAL_' + Date.now(),
          accountId: state.accounts[0]?.id || 'acc_ibkr_main',
          symbol: '',
          side: 'Long',
          status: 'Closed',
          entryDate: new Date().toISOString().slice(0, 10),
          exitDate: new Date().toISOString().slice(0, 10),
          holdDays: 0,
          shares: 100,
          maxShares: 100,
          avgEntryPrice: '',
          avgExitPrice: '',
          initialStopLoss: '',
          takeProfit: '',
          mfeR: '',
          adr20Pct: '',
          entrySetup: '',
          scannerSource: '',
          grossPnl: 0,
          commission: 2.0,
          netPnl: 0,
          returnPct: 0,
          strategyId: state.strategies[0]?.id || '',
          tags: [],
          marketContext: '🟢 綠燈（進攻模式 / 主做強勢回調做多）',
          tradingViewUrl: '',
          screenshot: '',
          notesBefore: '',
          notesDuring: '',
          notesAfter: '',
          reviewed: false,
          source: '手動輸入',
          partialExits: [],
          executions: [],
        };

    // Prepare 3 partial take-profit slots (TP1 / TP2 / TP3); auto-prefill from IBKR exit legs if not manually set yet
    const existingExits =
      Array.isArray(t.partialExits) && t.partialExits.length > 0
        ? t.partialExits
        : (t.executions || [])
            .filter((l) => /平倉|Exit/i.test(l.action || ''))
            .slice(0, 3)
            .map((l) => ({
              date: l.date || '',
              shares: l.quantity ?? '',
              price: l.price ?? '',
              note: l.action || '',
            }));
    const tpSlots = [0, 1, 2].map((i) => ({
      date: existingExits[i]?.date || '',
      shares: existingExits[i]?.shares ?? '',
      price: existingExits[i]?.price ?? '',
      note: existingExits[i]?.note || '',
    }));
    const tpPlaceholders = [
      '例：+3R–+5R 減 15% 推保本',
      '例：+7R 逢強鎖利潤',
      '例：收市跌穿 9/21 EMA 清倉',
    ];

    const selectedTags = new Set(t.tags || []);

    openHTML(
      `
      <div class="modal-header">
        <div>
          <div style="font-size:16px;font-weight:700;">${existing ? `編輯交易 — ${esc(t.symbol)}` : '新增美股交易'}</div>
          <div class="card-subtitle">輸入 Initial Stop Loss 即時計算 1R 風險金額與 R-Multiple</div>
        </div>
        <div class="flex-row">
          ${existing ? `<button class="btn btn-notion btn-sm" id="btnCopyTradeNotion">複製 Notion Markdown</button>` : ''}
          <button class="btn btn-ghost btn-sm" id="btnCloseModal">✕</button>
        </div>
      </div>
      <div class="modal-body">
        <!-- Live Risk & R-Multiple Banner -->
        <div id="liveRiskBanner" class="card mb-16" style="background:var(--bg-surface-2);padding:12px 16px;"></div>

        <div class="form-grid-4 mb-16">
          <div class="form-field">
            <label>美股代號（Ticker）</label>
            <input id="fSymbol" class="input mono" placeholder="例如：NVDA" value="${esc(t.symbol)}" style="text-transform:uppercase;font-weight:700;" />
          </div>
          <div class="form-field">
            <label>交易帳戶</label>
            <select id="fAccount" class="input">
              ${state.accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === t.accountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label>買賣方向</label>
            <select id="fSide" class="input">
              <option value="Long" ${t.side === 'Long' ? 'selected' : ''}>做多（Long）</option>
              <option value="Short" ${t.side === 'Short' ? 'selected' : ''}>做空（Short）</option>
            </select>
          </div>
          <div class="form-field">
            <label>持倉狀態</label>
            <select id="fStatus" class="input">
              <option value="Closed" ${t.status === 'Closed' ? 'selected' : ''}>已平倉</option>
              <option value="Open" ${t.status === 'Open' ? 'selected' : ''}>持倉中</option>
            </select>
          </div>
        </div>

        <div class="form-grid-4 mb-16">
          <div class="form-field">
            <label>入場日期</label>
            <input id="fEntryDate" type="date" class="input mono" value="${esc(t.entryDate)}" />
          </div>
          <div class="form-field">
            <label>出場日期</label>
            <input id="fExitDate" type="date" class="input mono" value="${esc(t.exitDate)}" />
          </div>
          <div class="form-field">
            <label>總股數</label>
            <input id="fShares" type="number" step="any" class="input mono" value="${esc(t.shares)}" />
          </div>
          <div class="form-field">
            <label>手續費 ($)</label>
            <input id="fComm" type="number" step="any" class="input mono" value="${esc(t.commission)}" />
          </div>
        </div>

        <div class="form-grid-4 mb-16">
          <div class="form-field">
            <label>平均買入價 ($)</label>
            <input id="fEntry" type="number" step="any" class="input mono" value="${esc(t.avgEntryPrice)}" />
          </div>
          <div class="form-field">
            <label>平均賣出價 ($)</label>
            <input id="fExit" type="number" step="any" class="input mono" value="${esc(t.avgExitPrice ?? '')}" />
          </div>
          <div class="form-field">
            <label style="color:var(--amber);">初始止蝕價 ($) ★</label>
            <input id="fStop" type="number" step="any" class="input mono" placeholder="自動計 R 倍數" value="${esc(t.initialStopLoss ?? '')}" />
          </div>
          <div class="form-field">
            <label>目標止賺價 ($)</label>
            <input id="fTP" type="number" step="any" class="input mono" placeholder="選填" value="${esc(t.takeProfit ?? '')}" />
          </div>
        </div>

        <!-- 3-Tier Partial Take-Profit Slots (TP1 / TP2 / TP3) -->
        <div class="card mb-16" style="background:var(--bg-surface-2);padding:12px 14px;border-color:rgba(6, 182, 212, 0.3);">
          <div class="flex-between" style="margin-bottom:10px;gap:8px;">
            <div>
              <div style="font-size:13px;font-weight:700;">🎯 分批止盈紀錄（第 1–3 次）</div>
              <div id="tpSummaryText" class="card-subtitle mono" style="margin-top:2px;">可填寫最多 3 次分批止盈，自動計算每次 R 倍數與加權平均賣出價</div>
            </div>
            <button type="button" class="btn btn-ghost btn-xs" id="btnApplyTpAvg">套用均價至「平均賣出價」</button>
          </div>
          ${tpSlots
            .map(
              (slot, i) => `
            <div class="form-grid-4" style="gap:8px;${i < 2 ? 'margin-bottom:8px;' : ''}">
              <div class="form-field">
                <label>第 ${i + 1} 次日期 <span id="tpR${i}" class="mono" style="margin-left:4px;"></span></label>
                <input id="tpDate${i}" type="date" class="input mono" value="${esc(slot.date)}" />
              </div>
              <div class="form-field">
                <label>第 ${i + 1} 次賣出股數</label>
                <input id="tpShares${i}" type="number" step="any" class="input mono" placeholder="股數" value="${esc(slot.shares)}" />
              </div>
              <div class="form-field">
                <label>第 ${i + 1} 次賣出價 ($)</label>
                <input id="tpPrice${i}" type="number" step="any" class="input mono" placeholder="成交價" value="${esc(slot.price)}" />
              </div>
              <div class="form-field">
                <label>備註 / 觸發條件</label>
                <input id="tpNote${i}" class="input" placeholder="${tpPlaceholders[i]}" value="${esc(slot.note)}" />
              </div>
            </div>
          `
            )
            .join('')}
        </div>

        <div class="form-grid-4 mb-16">
          <div class="form-field">
            <label>最高浮盈 MFE (R)</label>
            <input id="fMfeR" type="number" step="0.1" class="input mono" placeholder="例：4.5（供 7R vs 3-5R 模擬）" value="${esc(t.mfeR ?? '')}" />
          </div>
          <div class="form-field">
            <label>20D ADR (%)</label>
            <input id="fAdr20" type="number" step="0.1" class="input mono" placeholder="例：4.8（自動檢核止損寬度）" value="${esc(t.adr20Pct ?? '')}" />
          </div>
          <div class="form-field">
            <label>進場形態（Martin 3 大形態）</label>
            <select id="fEntrySetup" class="input">
              <option value="">— 選擇進場形態 —</option>
              ${ENTRY_SETUPS.map((x) => `<option value="${esc(x)}" ${t.entrySetup === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label>掃描器來源</label>
            <select id="fScannerSource" class="input">
              <option value="">— 選擇掃描器 —</option>
              ${SCANNER_SOURCES.map((x) => `<option value="${esc(x)}" ${t.scannerSource === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="form-grid mb-16">
          <div class="form-field">
            <label>交易策略（Playbook）</label>
            <select id="fStrategy" class="input">
              <option value="">— 選擇交易策略 —</option>
              ${state.strategies.map((s) => `<option value="${esc(s.id)}" ${s.id === t.strategyId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label>大市環境（紅黃綠燈）</label>
            <select id="fMarket" class="input">
              ${buildMarketLightOptions(t.marketContext, true)}
            </select>
          </div>
        </div>

        <!-- Tags Picker -->
        <div class="form-field mb-16">
          <label>交易標籤（點擊選取形態 / 執行 / 錯誤標籤）</label>
          <div id="tagPicker" class="flex-row" style="gap:6px;">
            ${state.tags
              .map((tg) => {
                const active = selectedTags.has(tg.name);
                return `<span class="tag-pill badge-${tg.color}" data-tag="${esc(tg.name)}" style="opacity:${active ? 1 : 0.42};border-color:${active ? 'currentColor' : 'transparent'};">${active ? '✓ ' : ''}${esc(tg.name)}</span>`;
              })
              .join('')}
          </div>
        </div>

        <!-- IBKR Execution Legs (if imported or multi-leg) -->
        ${
          t.executions && t.executions.length > 0
            ? `
          <div class="mb-16">
            <label style="display:block;font-size:11.5px;font-weight:600;color:var(--text-secondary);margin-bottom:6px;">成交明細（加倉 / 分批止盈記錄）</label>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>成交時間</th><th>操作類型</th><th>股數</th><th>成交價</th><th>手續費</th></tr></thead>
                <tbody>
                  ${t.executions
                    .map(
                      (l) => `
                    <tr>
                      <td class="mono" style="font-size:12px;">${esc(l.dateTime || l.date)}</td>
                      <td><span class="badge ${String(l.action).includes('平倉') || String(l.action).includes('Exit') ? 'badge-indigo' : 'badge-cyan'}">${esc(l.action)}</span></td>
                      <td class="mono">${l.quantity}</td>
                      <td class="mono">$${l.price}</td>
                      <td class="mono muted">$${l.commission || 0}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
        `
            : ''
        }

        <!-- Chart Link & Screenshot -->
        <div class="form-grid mb-16">
          <div class="form-field">
            <label>TradingView 圖表連結</label>
            <input id="fTV" class="input" placeholder="https://www.tradingview.com/chart/..." value="${esc(t.tradingViewUrl)}" />
          </div>
          <div class="form-field">
            <label>圖表截圖（上傳保存買賣點）</label>
            <input id="fShot" type="file" accept="image/*" class="input" style="padding:5px;" />
          </div>
        </div>
        <div id="shotPreviewWrap" class="mb-16">
          ${t.screenshot ? `<img src="${t.screenshot}" class="screenshot-thumb" alt="圖表截圖" />` : ''}
        </div>

        <!-- Reflection Notes -->
        <div class="form-grid-3 mb-16">
          <div class="form-field">
            <label>入場前計劃（選股理由與止蝕位）</label>
            <textarea id="fNotesBefore" class="input" placeholder="點解選呢隻股？相對強度 / 成交量 / 止蝕位置...">${esc(t.notesBefore)}</textarea>
          </div>
          <div class="form-field">
            <label>持倉管理（加倉 / 分批止盈）</label>
            <textarea id="fNotesDuring" class="input" placeholder="點樣分批減倉同推高移動止賺？">${esc(t.notesDuring)}</textarea>
          </div>
          <div class="form-field">
            <label>平倉後覆盤反思</label>
            <textarea id="fNotesAfter" class="input" placeholder="今次邊度做得好？下次有咩要改善？">${esc(t.notesAfter)}</textarea>
          </div>
        </div>

        <label class="flex-row" style="cursor:pointer;">
          <input type="checkbox" id="fReviewed" ${t.reviewed ? 'checked' : ''} style="accent-color:var(--green);width:16px;height:16px;" />
          <span style="font-weight:600;">標記為已完成覆盤</span>
        </label>
      </div>
      <div class="modal-footer" style="justify-content:space-between;">
        <div>
          ${existing ? `<button class="btn btn-danger btn-sm" id="btnDeleteTrade">刪除交易</button>` : ''}
        </div>
        <div class="flex-row">
          <button class="btn btn-ghost" id="btnCancelTrade">取消</button>
          <button class="btn btn-primary" id="btnSaveTrade">儲存交易</button>
        </div>
      </div>
    `,
      true
    );

    document.getElementById('btnCloseModal').onclick = close;
    document.getElementById('btnCancelTrade').onclick = close;

    // Tag toggling
    document.querySelectorAll('#tagPicker .tag-pill').forEach((el) => {
      el.onclick = () => {
        const tagName = el.getAttribute('data-tag');
        if (selectedTags.has(tagName)) {
          selectedTags.delete(tagName);
          el.style.opacity = '0.42';
          el.style.borderColor = 'transparent';
          el.textContent = tagName;
        } else {
          selectedTags.add(tagName);
          el.style.opacity = '1';
          el.style.borderColor = 'currentColor';
          el.textContent = '✓ ' + tagName;
        }
      };
    });

    // Screenshot upload
    let screenshotData = t.screenshot || '';
    document.getElementById('fShot').onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        screenshotData = reader.result;
        document.getElementById('shotPreviewWrap').innerHTML = `<img src="${screenshotData}" class="screenshot-thumb" alt="Chart screenshot" />`;
      };
      reader.readAsDataURL(file);
    };

    // Live Risk & P&L calculator
    function updateLiveBanner() {
      const side = document.getElementById('fSide').value;
      const status = document.getElementById('fStatus').value;
      const shares = parseFloat(document.getElementById('fShares').value) || 0;
      const entry = parseFloat(document.getElementById('fEntry').value) || 0;
      const exit = parseFloat(document.getElementById('fExit').value) || 0;
      const stop = parseFloat(document.getElementById('fStop').value) || 0;
      const tp = parseFloat(document.getElementById('fTP').value) || 0;
      const comm = parseFloat(document.getElementById('fComm').value) || 0;
      const adr20 = parseFloat(document.getElementById('fAdr20').value) || 0;
      const mktVal = document.getElementById('fMarket').value || '';

      let gross = 0;
      if (status === 'Closed' && entry > 0 && exit > 0 && shares > 0) {
        gross = side === 'Long' ? (exit - entry) * shares : (entry - exit) * shares;
      }
      const net = status === 'Closed' ? gross - comm : 0;
      const retPct = entry > 0 && shares > 0 && status === 'Closed' ? (net / (entry * shares)) * 100 : 0;

      const rm = window.TJ.Analytics.getTradeRiskMetrics({
        avgEntryPrice: entry,
        initialStopLoss: stop,
        takeProfit: tp,
        adr20Pct: adr20,
        maxShares: shares,
        shares,
        status,
        netPnl: net,
      });
      const fmt = window.TJ.Analytics.formatMoney;

      let stopBadge = '';
      if (rm.stopPct !== undefined && rm.stopPct !== null) {
        const pctOk = rm.stopPct <= 2.5;
        const adrOk = rm.stopAdrRatio === null ? true : rm.stopAdrRatio <= 0.5;
        stopBadge =
          pctOk && adrOk
            ? `<span class="badge badge-green">✅ 極窄止損合格</span>`
            : `<span class="badge badge-red">⚠️ 止損過闊</span>`;
      }

      // Dynamic Trim Guidance based on Traffic Light + exact target price range
      const isGreen = mktVal.includes('🟢');
      const isYellowOrRed = mktVal.includes('🟡') || mktVal.includes('🔴');
      let trimHintHtml = '';
      if (isGreen || isYellowOrRed) {
        const lowR = isGreen ? 5 : 3;
        const highR = isGreen ? 7 : 4;
        let priceHint = '';
        if (rm.riskPerShare && rm.riskPerShare > 0 && entry > 0) {
          const dirMul = side === 'Short' ? -1 : 1;
          const pLow = (entry + dirMul * rm.riskPerShare * lowR).toFixed(2);
          const pHigh = (entry + dirMul * rm.riskPerShare * highR).toFixed(2);
          priceHint = `（參考價位：<strong class="mono">$${pLow} – $${pHigh}</strong>）`;
        }
        trimHintHtml = isGreen
          ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border-subtle);font-size:12px;color:#6ee7b7;">🎯 減倉提示：🟢 綠燈強市（龍頭股順風）可將初步止盈拉去 <strong>+5R 至 +7R</strong>，等盈利空間真正拉開 ${priceHint}</div>`
          : `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border-subtle);font-size:12px;color:#fcd34d;">🎯 減倉提示：🟡 黃燈／🔴 紅燈震盪市縮返去 <strong>+3R 至 +4R</strong> 先鎖定少少利潤同推保本 ${priceHint}</div>`;
      } else {
        trimHintHtml = `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border-subtle);font-size:12px;color:var(--text-secondary);">🎯 減倉提示：🟢 綠燈強市初步止盈拉去 <strong>+5R–+7R</strong>；🟡 黃燈／🔴 紅燈震盪市縮至 <strong>+3R–+4R</strong> 先鎖利潤同保本</div>`;
      }

      document.getElementById('liveRiskBanner').innerHTML = `
        <div class="flex-between" style="gap:10px;">
          <div>
            <span class="kpi-label" style="margin-right:8px;">預估淨盈虧</span>
            <span class="mono ${net >= 0 ? 'pos' : 'neg'}" style="font-size:17px;font-weight:700;">${fmt(net, true)}</span>
            <span class="mono muted" style="font-size:12px;margin-left:6px;">(${retPct >= 0 ? '+' : ''}${retPct.toFixed(2)}%)</span>
          </div>
          <div class="flex-row" style="gap:14px;">
            <div><span class="text-muted" style="font-size:11.5px;">1R 風險：</span> <strong class="mono">${rm.initialRisk ? fmt(rm.initialRisk) : '—'}</strong></div>
            <div><span class="text-muted" style="font-size:11.5px;">止損幅：</span> <strong class="mono">${rm.stopPct !== undefined ? rm.stopPct + '%' : '—'}</strong>${rm.stopAdrRatio !== null ? ` <span class="text-muted mono" style="font-size:11px;">(${rm.stopAdrRatio}×ADR)</span>` : ''}</div>
            ${stopBadge}
            <div><span class="text-muted" style="font-size:11.5px;">實際 R：</span> <strong class="mono ${rm.rMultiple >= 0 ? 'pos' : 'neg'}" style="font-size:15px;">${window.TJ.Analytics.formatR(rm.rMultiple)}</strong></div>
          </div>
        </div>
        ${trimHintHtml}
      `;

      // Update per-TP R-multiples & weighted average summary
      let tpTotalShares = 0;
      let tpNotional = 0;
      let tpFilledCount = 0;
      const riskPerSh = entry > 0 && stop > 0 ? Math.abs(entry - stop) : 0;
      for (let i = 0; i < 3; i++) {
        const sVal = parseFloat(document.getElementById(`tpShares${i}`).value);
        const pVal = parseFloat(document.getElementById(`tpPrice${i}`).value);
        const rBadgeEl = document.getElementById(`tpR${i}`);
        if (Number.isFinite(pVal) && pVal > 0) {
          tpFilledCount++;
          const w = Number.isFinite(sVal) && sVal > 0 ? sVal : 1;
          tpTotalShares += Number.isFinite(sVal) && sVal > 0 ? sVal : 0;
          tpNotional += w * pVal;
          if (riskPerSh > 1e-6 && entry > 0) {
            const diff = side === 'Short' ? entry - pVal : pVal - entry;
            const rVal = diff / riskPerSh;
            rBadgeEl.innerHTML = `<span class="${rVal >= 0 ? 'pos' : 'neg'}">(${rVal >= 0 ? '+' : ''}${rVal.toFixed(1)}R)</span>`;
          } else {
            rBadgeEl.innerHTML = '';
          }
        } else {
          rBadgeEl.innerHTML = '';
        }
      }
      const tpSumEl = document.getElementById('tpSummaryText');
      if (tpFilledCount > 0) {
        const denom = tpTotalShares > 0 ? tpTotalShares : tpFilledCount;
        const wAvg = tpNotional / denom;
        tpSumEl.innerHTML = `已填 <strong>${tpFilledCount}</strong> 次分批止盈${tpTotalShares > 0 ? ` · 合計 <strong>${tpTotalShares}</strong> 股` : ''} · 加權均價 <strong class="pos">$${wAvg.toFixed(2)}</strong>`;
      } else {
        tpSumEl.textContent = '可填寫最多 3 次分批止盈，自動計算每次 R 倍數與加權平均賣出價';
      }
    }

    ['fSide', 'fStatus', 'fShares', 'fEntry', 'fExit', 'fStop', 'fTP', 'fComm', 'fAdr20', 'fMarket',
      'tpShares0', 'tpPrice0', 'tpShares1', 'tpPrice1', 'tpShares2', 'tpPrice2'].forEach((id) => {
      document.getElementById(id).addEventListener('input', updateLiveBanner);
      document.getElementById(id).addEventListener('change', updateLiveBanner);
    });
    document.getElementById('btnApplyTpAvg').onclick = () => {
      let totS = 0;
      let notl = 0;
      let cnt = 0;
      let lastDate = '';
      for (let i = 0; i < 3; i++) {
        const dVal = document.getElementById(`tpDate${i}`).value;
        const sVal = parseFloat(document.getElementById(`tpShares${i}`).value);
        const pVal = parseFloat(document.getElementById(`tpPrice${i}`).value);
        if (Number.isFinite(pVal) && pVal > 0) {
          cnt++;
          const w = Number.isFinite(sVal) && sVal > 0 ? sVal : 1;
          totS += Number.isFinite(sVal) && sVal > 0 ? sVal : 0;
          notl += w * pVal;
          if (dVal && dVal > lastDate) lastDate = dVal;
        }
      }
      if (cnt === 0) {
        toast('請先填寫至少一次止盈賣出價', true);
        return;
      }
      const avgP = notl / (totS > 0 ? totS : cnt);
      document.getElementById('fExit').value = Number(avgP.toFixed(4));
      if (totS > 0 && !(parseFloat(document.getElementById('fShares').value) > 0)) {
        document.getElementById('fShares').value = totS;
      }
      if (lastDate) document.getElementById('fExitDate').value = lastDate;
      updateLiveBanner();
      toast(`已套用分批加權均價 $${avgP.toFixed(2)} 至平均賣出價！`);
    };
    updateLiveBanner();

    if (existing) {
      document.getElementById('btnCopyTradeNotion').onclick = () => {
        const md = window.TJ.NotionExport.buildTradeMarkdown(existing);
        navigator.clipboard.writeText(md).then(() => toast('已複製 Notion Markdown 到剪貼簿！'));
      };
      document.getElementById('btnDeleteTrade').onclick = () => {
        if (!confirm(`確定要刪除 ${existing.symbol} 呢筆交易？`)) return;
        window.TJ.Store.update((s) => {
          s.trades = s.trades.filter((x) => x.id !== existing.id);
        });
        toast('已刪除交易');
        close();
        if (onComplete) onComplete();
      };
    }

    document.getElementById('btnSaveTrade').onclick = () => {
      const symbol = document.getElementById('fSymbol').value.trim().toUpperCase();
      if (!symbol) {
        toast('請輸入美股 Ticker 代號（例如 NVDA）', true);
        return;
      }
      const side = document.getElementById('fSide').value;
      const status = document.getElementById('fStatus').value;
      const entryDate = document.getElementById('fEntryDate').value;
      const exitDate = status === 'Closed' ? document.getElementById('fExitDate').value : '';
      const shares = parseFloat(document.getElementById('fShares').value) || 0;
      const avgEntryPrice = parseFloat(document.getElementById('fEntry').value) || 0;

      // Collect partial take-profit records (TP1–TP3)
      const partialExits = [];
      let tpWeightSum = 0;
      let tpNotionalSum = 0;
      for (let i = 0; i < 3; i++) {
        const dVal = document.getElementById(`tpDate${i}`).value;
        const sVal = parseFloat(document.getElementById(`tpShares${i}`).value);
        const pVal = parseFloat(document.getElementById(`tpPrice${i}`).value);
        const nVal = document.getElementById(`tpNote${i}`).value.trim();
        if (dVal || (Number.isFinite(sVal) && sVal > 0) || (Number.isFinite(pVal) && pVal > 0) || nVal) {
          partialExits.push({
            label: `TP${i + 1}`,
            date: dVal || '',
            shares: Number.isFinite(sVal) && sVal > 0 ? sVal : null,
            price: Number.isFinite(pVal) && pVal > 0 ? pVal : null,
            note: nVal,
          });
          if (Number.isFinite(pVal) && pVal > 0) {
            const w = Number.isFinite(sVal) && sVal > 0 ? sVal : 1;
            tpWeightSum += w;
            tpNotionalSum += w * pVal;
          }
        }
      }

      const avgExitRaw = parseFloat(document.getElementById('fExit').value);
      let avgExitPrice = Number.isFinite(avgExitRaw) && avgExitRaw > 0 ? avgExitRaw : null;
      if (avgExitPrice === null && tpWeightSum > 0) {
        avgExitPrice = Number((tpNotionalSum / tpWeightSum).toFixed(4));
      }
      const stopRaw = parseFloat(document.getElementById('fStop').value);
      const tpRaw = parseFloat(document.getElementById('fTP').value);
      const mfeRaw = parseFloat(document.getElementById('fMfeR').value);
      const adrRaw = parseFloat(document.getElementById('fAdr20').value);
      const commission = parseFloat(document.getElementById('fComm').value) || 0;

      let grossPnl = 0;
      if (status === 'Closed' && avgEntryPrice > 0 && avgExitPrice > 0) {
        grossPnl = side === 'Long' ? (avgExitPrice - avgEntryPrice) * shares : (avgEntryPrice - avgExitPrice) * shares;
      }
      const netPnl = status === 'Closed' ? grossPnl - commission : 0;
      const cost = avgEntryPrice * shares;
      const returnPct = cost > 0 && status === 'Closed' ? (netPnl / cost) * 100 : 0;

      const holdDays =
        entryDate && (exitDate || status === 'Open')
          ? Math.max(0, Math.round(((exitDate ? new Date(exitDate).getTime() : Date.now()) - new Date(entryDate).getTime()) / 86400000))
          : 0;

      const updated = {
        ...t,
        symbol,
        accountId: document.getElementById('fAccount').value,
        side,
        status,
        entryDate,
        exitDate,
        holdDays,
        shares,
        maxShares: Math.max(shares, t.maxShares || shares),
        avgEntryPrice,
        avgExitPrice,
        partialExits,
        initialStopLoss: Number.isFinite(stopRaw) && stopRaw > 0 ? stopRaw : null,
        takeProfit: Number.isFinite(tpRaw) && tpRaw > 0 ? tpRaw : null,
        mfeR: Number.isFinite(mfeRaw) && mfeRaw >= 0 ? mfeRaw : null,
        adr20Pct: Number.isFinite(adrRaw) && adrRaw > 0 ? adrRaw : null,
        entrySetup: document.getElementById('fEntrySetup').value,
        scannerSource: document.getElementById('fScannerSource').value,
        grossPnl: Number(grossPnl.toFixed(2)),
        commission: Number(commission.toFixed(2)),
        netPnl: Number(netPnl.toFixed(2)),
        returnPct: Number(returnPct.toFixed(2)),
        strategyId: document.getElementById('fStrategy').value,
        tags: Array.from(selectedTags),
        marketContext: document.getElementById('fMarket').value.trim(),
        tradingViewUrl: document.getElementById('fTV').value.trim(),
        screenshot: screenshotData,
        notesBefore: document.getElementById('fNotesBefore').value.trim(),
        notesDuring: document.getElementById('fNotesDuring').value.trim(),
        notesAfter: document.getElementById('fNotesAfter').value.trim(),
        reviewed: document.getElementById('fReviewed').checked,
      };

      // Auto-update Position Manager consec_losses rule (-0.5R => +1, >= +2.0R => 0, between => unchanged) once per closed trade with R
      let consecNote = '';
      const rmSaved = window.TJ.Analytics.getTradeRiskMetrics(updated);
      const shouldCountConsec =
        updated.status === 'Closed' &&
        rmSaved.rMultiple !== null &&
        !updated.consecCounted &&
        window.TJ.PositionManager &&
        typeof window.TJ.PositionManager.stepConsecLosses === 'function';

      window.TJ.Store.update((s) => {
        if (shouldCountConsec && s.positionManager && s.positionManager.account_config) {
          const cur = Math.max(0, parseInt(s.positionManager.account_config.consec_losses, 10) || 0);
          const stepped = window.TJ.PositionManager.stepConsecLosses(cur, rmSaved.rMultiple);
          s.positionManager.account_config.consec_losses = stepped.next;
          updated.consecCounted = true;
          if (stepped.action === 'increment') {
            consecNote = `（R=${rmSaved.rMultiple}R，連蝕 +1 → ${stepped.next} 單）`;
          } else if (stepped.action === 'reset') {
            consecNote = `（R=+${rmSaved.rMultiple}R ≥ 2R，連蝕已歸零！）`;
          }
        }
        if (existing) {
          const idx = s.trades.findIndex((x) => x.id === existing.id);
          if (idx !== -1) s.trades[idx] = updated;
        } else {
          s.trades.unshift(updated);
        }
      });
      toast((existing ? `已更新 ${symbol} 交易紀錄` : `已新增 ${symbol} 交易紀錄`) + consecNote);
      close();
      if (onComplete) onComplete();
    };
  }

  /* ------------------------------------------------------------------------
     3. ADD / EDIT DAILY JOURNAL ENTRY MODAL
     ------------------------------------------------------------------------ */
  function openDailyEntryModal(entryIdOrCb, maybeCb) {
    let entryId = null;
    let onComplete = null;
    if (typeof entryIdOrCb === 'function') {
      onComplete = entryIdOrCb;
    } else {
      entryId = entryIdOrCb || null;
      onComplete = maybeCb;
    }

    const state = window.TJ.Store.get();
    const existing = entryId ? state.dailyEntries.find((d) => d.id === entryId) : null;
    const today = new Date().toISOString().slice(0, 10);
    const d = existing
      ? JSON.parse(JSON.stringify(existing))
      : {
          id: 'day_' + Date.now().toString(36),
          date: today,
          marketRegime: MARKET_LIGHTS[0],
          mood: '冷靜專注',
          tradedToday: true,
          bedtimeDiscipline: true,
          gamePlan: '',
          review: '',
        };

    openHTML(`
      <div class="modal-header">
        <div>
          <div style="font-size:16px;font-weight:700;">${existing ? `編輯每日交易日誌 — ${esc(d.date)}` : '新增每日交易日誌'}</div>
          <div class="card-subtitle">記錄盤前作戰計劃、情緒狀態，就算冇開倉日都要記錄紀律！</div>
        </div>
        <button class="btn btn-ghost btn-sm" id="btnCloseModal">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-grid-3 mb-16">
          <div class="form-field">
            <label>日期</label>
            <input id="dDate" type="date" class="input mono" value="${esc(d.date)}" />
          </div>
          <div class="form-field">
            <label>大市環境（紅黃綠燈）</label>
            <select id="dRegime" class="input">
              ${buildMarketLightOptions(d.marketRegime, false)}
            </select>
          </div>
          <div class="form-field">
            <label>心態 / 情緒</label>
            <input id="dMood" class="input" placeholder="例如：冷靜專注、有耐性、FOMO" value="${esc(d.mood)}" />
          </div>
        </div>
        <div class="form-field mb-16">
          <label>盤前作戰計劃與大市體檢</label>
          <textarea id="dPlan" class="input" style="min-height:140px;" placeholder="今日大市紅綠燈、風險上限、執行紀律或重點觀察...">${esc(d.gamePlan)}</textarea>
        </div>
        <div class="form-field mb-16">
          <label>盤後覆盤與情緒反思</label>
          <textarea id="dReview" class="input" style="min-height:110px;" placeholder="今日有冇嚴格遵守交易規則？有冇衝動出手或追高？">${esc(d.review)}</textarea>
        </div>
        <div class="flex-row" style="gap:20px;flex-wrap:wrap;">
          <label class="flex-row" style="cursor:pointer;">
            <input type="checkbox" id="dTraded" ${d.tradedToday ? 'checked' : ''} style="accent-color:var(--accent);width:15px;height:15px;" />
            <span>今日有開倉交易（取消勾選代表「冇開倉日」）</span>
          </label>
          <label class="flex-row" style="cursor:pointer;">
            <input type="checkbox" id="dBedtime" ${d.bedtimeDiscipline !== false ? 'checked' : ''} style="accent-color:var(--green);width:15px;height:15px;" />
            <span style="color:var(--green);font-weight:600;">🌙 睡前紀律：已於 11:30 PM 前掛好 OCO / 硬性止損單並準時離場</span>
          </label>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-ghost" id="btnCancelDaily">取消</button>
        <button class="btn btn-primary" id="btnSaveDaily">${existing ? '儲存修改' : '儲存日誌'}</button>
      </div>
    `);

    document.getElementById('btnCloseModal').onclick = close;
    document.getElementById('btnCancelDaily').onclick = close;
    document.getElementById('btnSaveDaily').onclick = () => {
      const updatedEntry = {
        ...d,
        date: document.getElementById('dDate').value || today,
        marketRegime: document.getElementById('dRegime').value.trim(),
        mood: document.getElementById('dMood').value.trim(),
        tradedToday: document.getElementById('dTraded').checked,
        bedtimeDiscipline: document.getElementById('dBedtime').checked,
        gamePlan: document.getElementById('dPlan').value.trim(),
        review: document.getElementById('dReview').value.trim(),
      };
      window.TJ.Store.update((s) => {
        if (existing) {
          const idx = s.dailyEntries.findIndex((x) => x.id === existing.id);
          if (idx !== -1) s.dailyEntries[idx] = updatedEntry;
        } else {
          s.dailyEntries.unshift(updatedEntry);
        }
        s.dailyEntries.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      });
      toast(existing ? '已更新每日日誌' : '已儲存每日日誌');
      close();
      if (onComplete) onComplete();
    };
  }

  /* ------------------------------------------------------------------------
     4. ADD WEEKLY MARKET ANALYSIS MODAL
     ------------------------------------------------------------------------ */
  function openAnalysisModal(onComplete) {
    const today = new Date().toISOString().slice(0, 10);
    openHTML(`
      <div class="modal-header">
        <div>
          <div style="font-size:16px;font-weight:700;">新增每週大市 / 覆盤分析</div>
          <div class="card-subtitle">記錄指數趨勢、強勢板塊與下週焦點領漲股，支援一鍵匯出至 Notion</div>
        </div>
        <button class="btn btn-ghost btn-sm" id="btnCloseModal">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-grid mb-16">
          <div class="form-field">
            <label>標題</label>
            <input id="aTitle" class="input" placeholder="例如：每週大市覆盤 — 第 50 週" />
          </div>
          <div class="form-field">
            <label>日期</label>
            <input id="aDate" type="date" class="input mono" value="${today}" />
          </div>
        </div>
        <div class="form-grid mb-16">
          <div class="form-field">
            <label>大市環境（紅黃綠燈）</label>
            <select id="aBias" class="input">
              ${buildMarketLightOptions(MARKET_LIGHTS[0], false)}
            </select>
          </div>
          <div class="form-field">
            <label>焦點領漲股 / 觀察名單</label>
            <input id="aLeaders" class="input mono" placeholder="NVDA, PLTR, APP, RDDT" />
          </div>
        </div>
        <div class="form-grid-4 mb-16">
          <div class="form-field">
            <label>QQQ vs 50 EMA</label>
            <select id="aQqq" class="input">
              <option value="高於 50 EMA">🟢 高於 50 EMA</option>
              <option value="低於 50 EMA">🔴 低於 50 EMA</option>
            </select>
          </div>
          <div class="form-field">
            <label>IWM vs 50 EMA</label>
            <select id="aIwm" class="input">
              <option value="高於 50 EMA">🟢 高於 50 EMA</option>
              <option value="低於 50 EMA">🔴 低於 50 EMA</option>
            </select>
          </div>
          <div class="form-field">
            <label>強勢股佔比 Leading %</label>
            <input id="aLeading" type="number" step="0.1" class="input mono" placeholder="例：62.5" />
          </div>
          <div class="form-field">
            <label>亞盤半導體 (海力士/台積電)</label>
            <input id="aAsiaSemi" class="input" placeholder="例：雙雙企穩 50 EMA" value="雙雙企穩 50 EMA" />
          </div>
        </div>
        <div class="form-field">
          <label>每週分析與作戰計劃</label>
          <textarea id="aContent" class="input" style="min-height:140px;" placeholder="QQQ/SPY 趨勢結構、市場寬度、強勢板塊與本週重點教訓..."></textarea>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-ghost" id="btnCancelAn">取消</button>
        <button class="btn btn-primary" id="btnSaveAn">儲存分析</button>
      </div>
    `);

    document.getElementById('btnCloseModal').onclick = close;
    document.getElementById('btnCancelAn').onclick = close;
    document.getElementById('btnSaveAn').onclick = () => {
      const title = document.getElementById('aTitle').value.trim() || `Weekly Market Analysis (${today})`;
      window.TJ.Store.update((s) => {
        s.analyses.unshift({
          id: 'an_' + Date.now().toString(36),
          date: document.getElementById('aDate').value || today,
          title,
          marketBias: document.getElementById('aBias').value.trim(),
          qqqStatus: document.getElementById('aQqq').value,
          iwmStatus: document.getElementById('aIwm').value,
          leadingRatio: parseFloat(document.getElementById('aLeading').value) || null,
          asiaSemi: document.getElementById('aAsiaSemi').value.trim(),
          leaders: document.getElementById('aLeaders').value.trim(),
          content: document.getElementById('aContent').value.trim(),
        });
      });
      toast('已儲存每週市場分析');
      close();
      if (onComplete) onComplete();
    };
  }

  /* ------------------------------------------------------------------------
     5. IMPORT J.A.R.V.I.S. v3.1 DAILY BRIEFING JSON MODAL
     ------------------------------------------------------------------------ */
  const SAMPLE_JARVIS_JSON = {
    source: 'JARVIS_v3.1',
    date: new Date().toISOString().slice(0, 10),
    date_hkt: new Date().toISOString().slice(0, 10) + ' 21:00 HKT',
    account_size_usd: 20000,
    market_health: {
      light: '🟢 綠燈：【進攻模式 / 主做強勢回調做多】',
      mode: 'BULLISH',
      risk_per_trade_pct: 0.5,
      leading_ratio_pct: 64.2,
      qqq: { symbol: 'QQQ', close: 522.4, chg_pct: 0.85, ema50: 505.1, above_ema50: true },
      iwm: { symbol: 'IWM', close: 234.1, chg_pct: 0.62, ema50: 226.8, above_ema50: true },
    },
    top_strong_industries: [
      { industry: 'Semiconductors', count: 14, share_pct: 18.2, avg_1m_pct: 16.4, leader_ticker: 'NVDA' },
      { industry: 'Packaged Software', count: 11, share_pct: 14.3, avg_1m_pct: 14.1, leader_ticker: 'PLTR' },
    ],
    theme_one_liners: [
      '• [🔥🚀 雙重共振] Semiconductors（NVDA, ALAB）：AI 伺服器需求與大行上調指引共振，屬具持續性主線。',
      '• [🔥 強勢板塊] Packaged Software（PLTR, APP）：高增長軟件業績支撐，留意回踩 9/21 EMA 買點。',
    ],
    top_weak_industries: [
      { industry: 'Oil & Gas Production', count: 6, share_pct: 9.1, avg_1m_pct: -8.2, leader_ticker: 'XOM' },
    ],
    focus_tickers: ['NVDA', 'PLTR', 'ALAB', 'RDDT'],
    briefing_text:
      '🌍 大市紅綠燈體檢\n🟢 綠燈：【進攻模式 / 主做強勢回調做多】\nQQQ 企穩 50 EMA 上方，IWM 同步走強，Leader 領漲比例達 64.2%，單筆風險建議 0.5%。\n\n🎯 今晚精選 Focus 股\n• NVDA（做多｜Semiconductors）：貼近 9 EMA，建議最大止損 2.2%，動態股數 32 股\n• PLTR（做多｜Packaged Software）：縮量回踩 21 EMA，建議最大止損 2.5%，動態股數 58 股\n• ALAB（做多｜Semiconductors）：高相對強度領漲股，建議最大止損 2.5%，動態股數 28 股\n\n🛡️ 今晚執行紀律\n嚴守 0.5% 單筆風險，成交即掛硬止蝕，切忌追高偏離 10 EMA 過遠之延伸股。',
  };

  /**
   * Unifies APEX Daily Journal format in strict 4-section order:
   * 1. 🌍 大市紅綠燈體檢
   * 2. 🚀 早期主題簇群 & Top 強勢板塊（一句點評）
   * 3. 🎯 今晚精選 Focus 股（代號、方向、點評）
   * 4. 🛡️ 今晚執行紀律
   */
  function filterJarvisBriefingForJournal(rawText, marketHealth, extraData = {}) {
    const MARKET_HEADING_RE = /大市紅綠燈|大市體檢/i;
    const FOCUS_HEADING_RE = /今晚精選|Focus\s*股/i;
    const DISCIPLINE_HEADING_RE = /執行紀律|今晚紀律/i;
    const EXCLUDE_SUBBLOCK_RE = /四大指數|五大指數|五大標竿|標竿體檢/i;
    const EXCLUDE_SINGLE_LINE_RE = /^(?:[-•*]\s*)?(?:領導股佔比|領漲股佔比|領漲股比例|領漲比例)\s*[：:]/i;
    const EXCLUDE_INDEX_BULLET_RE = /^(?:[-•*]\s*)?(?:QQQ|IWM|SOXX|SK\s*海力士|台積電|000660\.KS|2330\.TW)\b/i;
    const GREETING_RE = /^(?:👋|你好|我是\s*Martin\s*Luk|以下為你準備)/i;
    const SECTION_START_RE = /^(?:[🌍🚀🔥⚡🎯⏳🛡️📊📋💡❄️🧭📌🔹🔸]|#{1,3}\s|【)/;

    const lines = String(rawText || '').split(/\r?\n/);
    const secMarket = [];
    const secFocusRaw = [];
    const secDiscipline = [];
    let currentSec = null; // 'market' | 'focus' | 'discipline' | 'skip'
    let skippingSubblock = false;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        skippingSubblock = false;
        continue;
      }
      if (currentSec === null && (GREETING_RE.test(trimmed) || /交易助理\s*J\.A\.R\.V\.I\.S\.|開市前精算簡報/i.test(trimmed))) {
        continue;
      }

      if (SECTION_START_RE.test(trimmed)) {
        skippingSubblock = false;
        if (MARKET_HEADING_RE.test(trimmed)) {
          currentSec = 'market';
          continue;
        }
        if (FOCUS_HEADING_RE.test(trimmed)) {
          currentSec = 'focus';
          continue;
        }
        if (DISCIPLINE_HEADING_RE.test(trimmed)) {
          currentSec = 'discipline';
          continue;
        }
        currentSec = 'skip';
        continue;
      }

      if (currentSec === 'market') {
        if (EXCLUDE_SINGLE_LINE_RE.test(trimmed)) continue;
        if (EXCLUDE_SUBBLOCK_RE.test(trimmed)) {
          skippingSubblock = true;
          continue;
        }
        if (skippingSubblock) {
          if (/^[-•*]\s/.test(trimmed) || EXCLUDE_INDEX_BULLET_RE.test(trimmed)) continue;
          skippingSubblock = false;
        }
        if (EXCLUDE_INDEX_BULLET_RE.test(trimmed)) continue;
        secMarket.push(line);
      } else if (currentSec === 'focus') {
        secFocusRaw.push(line);
      } else if (currentSec === 'discipline') {
        secDiscipline.push(line);
      }
    }

    // Condense Focus stocks to "• Ticker（方向）：點評"
    const focusFormatted = [];
    if (secFocusRaw.length > 0) {
      const items = [];
      let current = null;
      const parseDir = (txt) => {
        if (/做空|Short|空單|反彈空/i.test(txt)) return '做空';
        if (/做多|Long|多單|回調多|防守多/i.test(txt)) return '做多';
        return '';
      };
      const DETAIL_SKIP_RE = /^(?:[-•*]\s*)?(?:行業|板塊|流動性|20D\s*ADR|ADR|距\s*9|EMA|均線|建議最大止損|最大止損|止損|止蝕|動態倉位|建議股數|倉位|股數|收報|現價|價格|成交額|市值|Tier\s*[ABC]|Sweet\s*Spot)\b/i;
      const COMMENT_LABEL_RE = /^(?:[-•*]\s*)?(?:一句點評|點評|簡評|評語|備註|邏輯|理由)\s*[：:]\s*/i;
      const DIR_LABEL_RE = /^(?:[-•*]\s*)?(?:方向|操作方向|交易方向)\s*[：:]\s*(.+)$/i;

      for (const rawLine of secFocusRaw) {
        const t = rawLine.trim();
        if (!t) continue;
        const stockMatch = t.match(/^(?:(?:\d+[.)、]|[-•*])\s*)?\$?([A-Z]{1,5})(?=[\s（(｜|：:，,]|$)(.*)$/);
        const isMetaBullet = DETAIL_SKIP_RE.test(t) || COMMENT_LABEL_RE.test(t) || DIR_LABEL_RE.test(t);
        if (stockMatch && !isMetaBullet && !/^(?:EMA|ADR|QQQ|IWM|SOXX|USD|HKT|USIC|TIER)$/i.test(stockMatch[1])) {
          if (current) items.push(current);
          const ticker = stockMatch[1];
          const rest = stockMatch[2] || '';
          const dir = parseDir(rest);
          let comment = '';
          const inlineCommentMatch = rest.match(/(?:一句點評|點評|簡評|評語)\s*[：:]\s*(.+)$/);
          if (inlineCommentMatch) {
            comment = inlineCommentMatch[1].trim();
          } else {
            const colonIdx = Math.max(rest.lastIndexOf('：'), rest.lastIndexOf(':'));
            if (colonIdx !== -1) {
              const afterColon = rest.slice(colonIdx + 1).trim();
              if (afterColon && !/^\d/.test(afterColon) && !/Tier\s*[ABC]/i.test(afterColon)) {
                comment = afterColon;
              }
            }
          }
          current = { ticker, dir, comment };
          continue;
        }
        if (!current) continue;
        const dirLine = t.match(DIR_LABEL_RE);
        if (dirLine) {
          current.dir = parseDir(dirLine[1]) || dirLine[1].trim();
          continue;
        }
        if (COMMENT_LABEL_RE.test(t)) {
          current.comment = t.replace(COMMENT_LABEL_RE, '').trim();
          continue;
        }
        if (DETAIL_SKIP_RE.test(t)) continue;
        if (!current.dir && parseDir(t)) current.dir = parseDir(t);
        const inlineComment2 = t.match(/(?:一句點評|點評|簡評|評語)\s*[：:]\s*(.+)$/);
        if (inlineComment2) current.comment = inlineComment2[1].trim();
      }
      if (current) items.push(current);

      if (items.length > 0) {
        for (const it of items) {
          const dirPart = it.dir ? `（${it.dir}）` : '';
          const commentPart = it.comment ? `：${it.comment}` : '';
          focusFormatted.push(`• ${it.ticker}${dirPart}${commentPart}`);
        }
      } else {
        focusFormatted.push(...secFocusRaw);
      }
    }

    // Build Theme & Strong Sector 1-liners (use theme_one_liners from v3.4 JSON, or fallback from cluster/strong arrays)
    let themeLines = Array.isArray(extraData.theme_one_liners) ? extraData.theme_one_liners.filter(Boolean) : [];
    if (themeLines.length === 0) {
      const seen = new Set();
      for (const c of (extraData.fast_theme_clusters || []).slice(0, 5)) {
        if (!c.industry || seen.has(c.industry)) continue;
        seen.add(c.industry);
        const tks = (c.tickers || []).slice(0, 3).join(', ');
        themeLines.push(`• [🚀 早期簇群] ${c.industry}（${tks}）：近 3 日共振急升 +${c.avg_3d_pct ?? 0}%（${c.count ?? 0} 隻），首注窄止損試水。`);
      }
      for (const s of (extraData.top_strong_industries || []).slice(0, 5)) {
        if (!s.industry || seen.has(s.industry)) continue;
        seen.add(s.industry);
        themeLines.push(`• [🔥 強勢板塊] ${s.industry}（龍頭 ${s.leader_ticker || ''}）：共 ${s.count ?? 0} 隻企穩 50/150 EMA，1M 均升 ${s.avg_1m_pct >= 0 ? '+' : ''}${s.avg_1m_pct ?? 0}%。`);
      }
    }

    // Strict 4-section assembly: Market Health > Themes & Strong Sectors (1-liner) > Focus > Discipline
    const mh = marketHealth || {};
    const sections = [];

    if (secMarket.length > 0) {
      sections.push(`🌍 大市紅綠燈體檢\n${secMarket.join('\n')}`);
    } else {
      const fb = [mh.light || '', mh.breadth_5d_slope || '', mh.extension_warning || ''].filter(Boolean);
      if (fb.length > 0) sections.push(`🌍 大市紅綠燈體檢\n${fb.join('\n')}`);
    }

    if (themeLines.length > 0) {
      sections.push(`🚀 早期主題簇群 & Top 強勢板塊（一句點評）\n${themeLines.join('\n')}`);
    }

    if (focusFormatted.length > 0) {
      sections.push(`🎯 今晚精選 Focus 股\n${focusFormatted.join('\n')}`);
    }

    if (secDiscipline.length > 0) {
      sections.push(`🛡️ 今晚執行紀律\n${secDiscipline.join('\n')}`);
    }

    return sections.join('\n\n').trim() || `🌍 大市紅綠燈體檢\n${mh.light || ''}`;
  }

  function openJarvisImportModal(onComplete) {
    let parsedData = null;

    openHTML(
      `
      <div class="modal-header">
        <div>
          <div style="font-size:16px;font-weight:700;">🤖 匯入 J.A.R.V.I.S. 盤前簡報（日誌精簡版）</div>
          <div class="card-subtitle">與 Telegram 分開：自動移除開場白、板塊集中度、盤前跳空與 Potent 名單，只保留大市紅綠燈體檢、Focus 焦點股與執行紀律</div>
        </div>
        <button class="btn btn-ghost btn-sm" id="btnCloseModal">✕</button>
      </div>
      <div class="modal-body">
        <div class="flex-between mb-16">
          <div class="card-subtitle">直接拖入 Telegram 收到嘅同一份 .json 即可（唔使改 Python 腳本）</div>
          <button class="btn btn-ghost btn-sm" id="btnLoadSampleJarvis">試用範例 J.A.R.V.I.S. JSON</button>
        </div>

        <div class="dropzone" id="jarvisDropzone">
          <div style="font-size:28px;margin-bottom:6px;">🤖</div>
          <div style="font-weight:600;margin-bottom:4px;">拖放 J.A.R.V.I.S. 簡報 .json 檔案到這裡，或點擊選擇檔案</div>
          <div class="card-subtitle">從 Telegram 下載 Bot 每日傳送嘅 jarvis-briefing-YYYY-MM-DD.json 直接拖入</div>
          <input type="file" id="jarvisFileInput" accept=".json,application/json" style="display:none;" />
        </div>

        <div id="jarvisPreviewArea" class="mt-16"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-ghost" id="btnCancelJarvis">取消</button>
        <button class="btn btn-primary" id="btnConfirmJarvis" disabled>同步寫入每日日誌</button>
      </div>
    `,
      true
    );

    const dropzone = document.getElementById('jarvisDropzone');
    const fileInput = document.getElementById('jarvisFileInput');
    const previewArea = document.getElementById('jarvisPreviewArea');
    const btnConfirm = document.getElementById('btnConfirmJarvis');

    document.getElementById('btnCloseModal').onclick = close;
    document.getElementById('btnCancelJarvis').onclick = close;

    function processJarvisJSON(rawText) {
      try {
        let data;
        if (typeof rawText === 'string') {
          // Python json.dumps() may emit bare NaN / Infinity from yfinance; sanitize to null for strict JSON.parse
          const sanitized = rawText
            .replace(/^\uFEFF/, '')
            .replace(/:\s*(-?Infinity|NaN)\b/g, ': null')
            .replace(/([\[,]\s*)(-?Infinity|NaN)\b/g, '$1null');
          data = JSON.parse(sanitized);
        } else {
          data = rawText;
        }
        if (!data || (!data.market_health && !data.briefing_text)) {
          throw new Error('檔案格式不符（搵唔到 market_health 或 briefing_text 欄位）。');
        }
        parsedData = data;

        const mh = data.market_health || {};
        const dateStr = data.date || (data.date_hkt ? String(data.date_hkt).slice(0, 10) : new Date().toISOString().slice(0, 10));
        const filteredBriefing = filterJarvisBriefingForJournal(data.briefing_text, mh, data);
        parsedData._filteredBriefing = filteredBriefing;

        previewArea.innerHTML = `
          <div class="card" style="background:var(--bg-surface-2);">
            <div class="flex-between mb-16">
              <div>
                <div style="font-weight:700;font-size:15px;">${esc(mh.light || 'J.A.R.V.I.S. 盤前體檢')}</div>
                <div class="card-subtitle mono">日期：${esc(dateStr)} · 領漲股比例：${mh.leading_ratio_pct ?? '—'}% · 單筆建議風險：${mh.risk_per_trade_pct ?? '—'}%</div>
              </div>
              <span class="badge badge-cyan">已自動精簡（與 TG 分開）</span>
            </div>
            <div style="font-size:12.5px;color:var(--text-secondary);white-space:pre-wrap;max-height:220px;overflow-y:auto;border-top:1px solid var(--border-subtle);padding-top:10px;">${esc(filteredBriefing)}</div>
          </div>
        `;
        btnConfirm.disabled = false;
      } catch (err) {
        parsedData = null;
        previewArea.innerHTML = `<div class="badge badge-red" style="padding:10px 14px;font-size:13px;">解析失敗：${esc(err.message)}</div>`;
        btnConfirm.disabled = true;
      }
    }

    dropzone.onclick = () => fileInput.click();
    dropzone.ondragover = (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    };
    dropzone.ondragleave = () => dropzone.classList.remove('dragover');
    dropzone.ondrop = (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const file = e.dataTransfer.files[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = () => processJarvisJSON(reader.result);
        reader.readAsText(file);
      }
    };
    fileInput.onchange = (e) => {
      const file = e.target.files[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = () => processJarvisJSON(reader.result);
        reader.readAsText(file);
      }
    };

    document.getElementById('btnLoadSampleJarvis').onclick = () => processJarvisJSON(SAMPLE_JARVIS_JSON);

    btnConfirm.onclick = () => {
      if (!parsedData) return;
      const mh = parsedData.market_health || {};
      const dateStr =
        parsedData.date ||
        (parsedData.date_hkt ? String(parsedData.date_hkt).slice(0, 10) : new Date().toISOString().slice(0, 10));

      const regimeLine = [
        mh.light || 'J.A.R.V.I.S. 盤前體檢',
        mh.leading_ratio_pct !== undefined ? `領漲比 ${mh.leading_ratio_pct}%` : '',
        mh.risk_per_trade_pct !== undefined ? `單筆風險 ${mh.risk_per_trade_pct}%` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      const newEntry = {
        id: 'day_jarvis_' + dateStr,
        date: dateStr,
        marketRegime: regimeLine,
        mood: '跟隨系統紀律',
        tradedToday: true,
        gamePlan: parsedData._filteredBriefing || filterJarvisBriefingForJournal(parsedData.briefing_text, mh, parsedData),
        review: '（待收市後填寫盤後覆盤與情緒反思）',
        jarvisMeta: {
          mode: mh.mode || '',
          riskPct: mh.risk_per_trade_pct ?? null,
        },
      };

      window.TJ.Store.update((s) => {
        const idx = s.dailyEntries.findIndex((d) => d.date === dateStr);
        if (idx !== -1) {
          const oldReview = s.dailyEntries[idx].review;
          if (oldReview && !oldReview.startsWith('（待收市後')) {
            newEntry.review = oldReview;
          }
          s.dailyEntries[idx] = { ...s.dailyEntries[idx], ...newEntry };
        } else {
          s.dailyEntries.unshift(newEntry);
        }
        s.dailyEntries.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      });

      toast(`已將 ${dateStr} 嘅精簡版 J.A.R.V.I.S. 簡報同步至「每日日誌」！`);
      close();
      if (onComplete) onComplete();
    };
  }

  /* ------------------------------------------------------------------------
     6. 5-LOSS COOL-DOWN PROTOCOL MODAL (連輸 5 筆停手冷靜期指引)
     ------------------------------------------------------------------------ */
  function openCooldownGuideModal(onJump) {
    openHTML(
      `
      <div class="modal-header" style="border-bottom-color:rgba(239,68,68,0.35);">
        <div>
          <div style="font-size:16px;font-weight:700;color:#fca5a5;">🛑 連輸 5 筆停手冷靜期 SOP（防範震盪市千刀萬剮）</div>
          <div class="card-subtitle">停手唔係放棄，而係保護本金、等賺錢效應回歸嘅必勝紀律</div>
        </div>
        <button class="btn btn-ghost btn-sm" id="btnCloseModal">✕</button>
      </div>
      <div class="modal-body" style="display:flex;flex-direction:column;gap:14px;">
        <div class="card" style="background:var(--bg-surface-2);padding:14px 16px;">
          <div style="font-weight:700;margin-bottom:6px;color:#f87171;">1️⃣ 頭 24–48 小時：強制停開新倉＋解剖近 5 筆止損單</div>
          <ul style="padding-left:18px;font-size:13px;color:var(--text-secondary);line-height:1.7;">
            <li><strong>情況 A｜大市問題（外因）</strong>：處於 🟡 黃燈／🔴 紅燈，突破股全部「一日遊」即插水 → 唔係你錯，係市況唔俾錢，<strong>坐穩現金唔好同個市鬥氣</strong>。</li>
            <li><strong>情況 B｜執行問題（內因）</strong>：夾雜「非計畫爛單 / 情緒單」、止損過闊（> 2.5% 或 > 0.5×ADR）或追高 → 寫低最大壞習慣，規定復出後<strong>只准做最拿手嘅 1 個形態</strong>。</li>
          </ul>
        </div>

        <div class="card" style="background:var(--bg-surface-2);padding:14px 16px;">
          <div style="font-weight:700;margin-bottom:6px;color:#fcd34d;">2️⃣ 停手期間：零風險觀察（保持手感但唔蝕錢）</div>
          <ul style="padding-left:18px;font-size:13px;color:var(--text-secondary);line-height:1.7;">
            <li>每日照睇 <strong>J.A.R.V.I.S. 紅綠燈</strong>（留意 QQQ / IWM 50 EMA 與強勢股佔比有冇轉強）。</li>
            <li>每日喺 APEX <strong>每日日誌</strong> 打卡 <strong>「冇開倉日」</strong>，鍛鍊用忍手保護本金嘅肌肉。</li>
            <li>每晚揀 2–3 隻 Focus 股<strong>「齋睇唔買」</strong>，觀察突破後有冇持續跟進買盤（Follow-through）。</li>
          </ul>
        </div>

        <div class="card" style="background:var(--bg-surface-2);padding:14px 16px;">
          <div style="font-weight:700;margin-bottom:6px;color:#6ee7b7;">3️⃣ 解禁復出條件：Progressive Exposure 漸進式試水溫</div>
          <ul style="padding-left:18px;font-size:13px;color:var(--text-secondary);line-height:1.7;">
            <li>等到觀察名單開始出現<strong>企得穩嘅真突破</strong>＋自己心態完全冷靜。</li>
            <li>復出頭 2–3 筆將單筆風險<strong>減半（0.20%–0.25%）</strong>做探路單；只有當探路單有浮盈緩衝（Profit Cushion）並推到保本位，先逐步加返去正常注碼！</li>
          </ul>
        </div>

        <div class="card" style="background:var(--bg-surface-2);padding:14px 16px;">
          <div style="font-weight:700;margin-bottom:6px;color:#93c5fd;">4️⃣ 抽離螢幕，重設生活節奏</div>
          <div style="font-size:13px;color:var(--text-secondary);line-height:1.7;">
            趁停手幾日嚴守 <strong>11:30 PM 準時瞓覺</strong>，並重溫數據洞察入面你過去最賺錢嘅 A+ Setup 截圖，記返起真正好機會應有嘅樣貌。
          </div>
        </div>
      </div>
      <div class="modal-footer" style="justify-content:space-between;">
        <div class="flex-row">
          <button class="btn btn-ghost btn-sm" id="btnCoolGoLog">📝 去解剖近 5 筆交易</button>
          <button class="btn btn-ghost btn-sm" id="btnCoolGoDaily">📓 打卡「冇開倉日」</button>
        </div>
        <button class="btn btn-primary btn-sm" id="btnCoolOk">明白，嚴守紀律</button>
      </div>
    `,
      false
    );

    document.getElementById('btnCloseModal').onclick = close;
    document.getElementById('btnCoolOk').onclick = close;
    document.getElementById('btnCoolGoLog').onclick = () => {
      close();
      if (onJump) onJump('tradelog');
    };
    document.getElementById('btnCoolGoDaily').onclick = () => {
      close();
      if (onJump) onJump('daily');
    };
  }

  return {
    openIBKRImportModal,
    openTradeModal,
    openDailyEntryModal,
    openAnalysisModal,
    openJarvisImportModal,
    openCooldownGuideModal,
    toast,
    close,
  };
})();
