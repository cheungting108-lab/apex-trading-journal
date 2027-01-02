/* ==========================================================================
   DATA STORE (LocalStorage Persistence + Martin Luk US Stock Presets)
   ========================================================================== */
window.TJ = window.TJ || {};

window.TJ.Store = (function () {
  const STORAGE_KEY = 'apex_us_trading_journal_v1';

  function getDefaultState() {
    const today = new Date().toISOString().slice(0, 10);
    const dAgo = (days) => {
      const dt = new Date(Date.now() - days * 86400000);
      return dt.toISOString().slice(0, 10);
    };

    return {
      version: 1,
      updatedAt: '',
      settings: {
        defaultRiskPct: 0.75,
        currency: 'USD',
      },
      accounts: [
        { id: 'acc_ibkr_main', name: 'IBKR 主保證金帳戶', broker: 'Interactive Brokers', startingBalance: 50000 },
        { id: 'acc_ibkr_swing', name: 'IBKR 波段現金帳戶', broker: 'Interactive Brokers', startingBalance: 25000 },
      ],
      strategies: [
        {
          id: 'strat_pullback',
          name: '10/21 EMA 回踩買點（Martin Luk）',
          description: '強勢領漲成長股在上升趨勢中縮量有序回踩至上升中的 10/21 EMA 或 Anchored VWAP。',
          criteria: [
            '屬於強勢板塊／主流題材中的高相對強度（RS）領漲股',
            '股價處於明確上升趨勢，企穩上升中的 10 EMA 及 21 EMA 上方',
            '回踩期間成交量明顯萎縮，低於 50 日均量',
            '突破日內整理區間／開市區間高點（ORH）時入場，止蝕緊湊（< 1 倍 ADR）',
          ],
        },
        {
          id: 'strat_breakout',
          name: '收窄區間突破（VCP）',
          description: '強勢股經歷多日振幅收窄或波動收縮後，配合放量向上突破。',
          criteria: [
            '此前已有強勁升浪動能（升幅達 +30% 或以上）',
            '在高位形成 2–3 次波幅逐步收窄的日線整理平台',
            '開市首 30 分鐘突破成交量節奏 > 150% RVOL',
            '止蝕清晰設於當日低點（LOD）',
          ],
        },
        {
          id: 'strat_avwap',
          name: '收復 Anchored VWAP',
          description: '業績裂口或關鍵轉折點拉出的 Anchored VWAP，經過洗盤後重新強勢收復。',
          criteria: [
            '從關鍵催化劑起點錨定（業績裂口 / IPO / 重要波段高低點）',
            '在 15 分鐘或 65 分鐘圖形成墊高底部（Higher Low）',
            '機構資金買盤推動，日線強勢收市企穩 AVWAP 上方',
          ],
        },
        {
          id: 'strat_ep',
          name: '催化劑跳空突破（Episodic Pivot）',
          description: '業績驚喜或重大利好消息引發跳空高開（+10% 以上）並伴隨巨量成交。',
          criteria: [
            '具備重大基本面驚喜或大幅上調業績指引',
            '盤前及開市成交量極度活躍（> 2 倍日均量）',
            '於 1 分鐘／5 分鐘開市區間高點（ORH）入場，以當日低點（LOD）作止蝕',
          ],
        },
      ],
      rules: [
        // Before (盤前)
        { id: 'r_b1', phase: 'Before', text: '開市前檢查 QQQ / SPY / IWO 大市趨勢及市場寬度', checked: true },
        { id: 'r_b2', phase: 'Before', text: '檢視精選觀察名單（Top 5 領漲股）並標好突破位與止蝕位', checked: true },
        { id: 'r_b3', phase: 'Before', text: '確認每筆注碼風險嚴格控制在總資金 0.75%（1R）以內', checked: false },
        { id: 'r_b4', phase: 'Before', text: '嚴禁追高：股價偏離 10 EMA 超過 2 倍 ADR 絕不入場', checked: false },
        // During (盤中)
        { id: 'r_d1', phase: 'During', text: '成交後立即在 IBKR 掛好硬止蝕單（Hard Stop Loss）', checked: false },
        { id: 'r_d2', phase: 'During', text: '動態減倉：🟢 綠燈強市初步止盈拉去 +5R 至 +7R 拉開空間；🟡/🔴 震盪市縮至 +3R 至 +4R 先鎖定利潤並推保本', checked: false },
        { id: 'r_d3', phase: 'During', text: '剩餘核心倉位以日線收市跌穿 10 EMA / 21 EMA 作為移動止賺', checked: false },
        // After (盤後)
        { id: 'r_a1', phase: 'After', text: '收市後匯入 IBKR CSV，為每筆交易填寫 Initial Stop、Setup 與標籤', checked: false },
        { id: 'r_a2', phase: 'After', text: '截圖保存買賣點圖表，並誠實寫低盤後覆盤反思', checked: false },
        { id: 'r_a3', phase: 'After', text: '逢星期日整理下週觀察名單（Watchlist）及撰寫每週大市分析', checked: false },
      ],
      psychology: [
        { id: 'psy_1', title: '耐性重於頻率', note: '持現金本身就是一種倉位。只有當市場配合、Setup 連續奏效時才逐步加大曝險（Progressive Exposure）。' },
        { id: 'psy_2', title: '嚴守初始止蝕', note: '絕對唔好拉闊止蝕位。控制喺 1R 以內嘅小虧損，只係交易生意嘅正常成本。' },
        { id: 'psy_3', title: '拒絕報復式交易', note: '連續止蝕 2 筆之後，立即離開螢幕冷靜，當日不再開新倉。' },
      ],
      tags: [
        { id: 't_1', name: 'A+ 頂級形態', category: '形態', color: 'green' },
        { id: 't_2', name: '緊湊止蝕 (<1 ADR)', category: '形態', color: 'cyan' },
        { id: 't_3', name: '分批止盈', category: '執行', color: 'indigo' },
        { id: 't_4', name: '強勢領漲板塊', category: '大市', color: 'purple' },
        { id: 't_5', name: 'FOMO 追高', category: '錯誤', color: 'red' },
        { id: 't_6', name: '衝動入場', category: '錯誤', color: 'red' },
        { id: 't_7', name: '違反止蝕紀律', category: '錯誤', color: 'red' },
        { id: 't_8', name: '過早止賺', category: '錯誤', color: 'amber' },
        { id: 't_9', name: '業績催化劑', category: '形態', color: 'cyan' },
      ],
      trades: [
        {
          id: 'demo_tr_1',
          fingerprint: 'DEMO|NVDA|1',
          accountId: 'acc_ibkr_main',
          symbol: 'NVDA',
          side: 'Long',
          status: 'Closed',
          entryDate: dAgo(18),
          exitDate: dAgo(12),
          holdDays: 6,
          shares: 150,
          maxShares: 150,
          avgEntryPrice: 132.40,
          avgExitPrice: 144.80,
          initialStopLoss: 129.40,
          takeProfit: 145.00,
          mfeR: 6.8,
          adr20Pct: 4.8,
          entrySetup: '9/21 EMA 回調',
          scannerSource: 'Leader',
          grossPnl: 1860.00,
          commission: 3.15,
          netPnl: 1856.85,
          returnPct: 9.35,
          strategyId: 'strat_pullback',
          tags: ['A+ 頂級形態', '緊湊止蝕 (<1 ADR)', '分批止盈', '強勢領漲板塊'],
          marketContext: '🟢 綠燈（進攻模式 / 主做強勢回調做多）',
          tradingViewUrl: 'https://www.tradingview.com/chart/?symbol=NASDAQ:NVDA',
          screenshot: '',
          notesBefore: '業績後整理縮量回踩上升中的 10 EMA。止蝕緊湊設於當日低點 $129.40（風險 $450 = 0.9%）。',
          notesDuring: '升至 +3R（$141.50）先分批止盈 50%，並將止蝕推至保本位；剩餘倉位沿 10 EMA 移動止賺。',
          notesAfter: '標準 Martin Luk 風格執行，留半倉食趨勢尾段額外賺多 +$500。',
          reviewed: true,
          source: 'IBKR CSV',
          executions: [
            { dateTime: dAgo(18) + 'T09:42:10', date: dAgo(18), action: '買入開倉', quantity: 100, price: 132.00, commission: 1.05 },
            { dateTime: dAgo(18) + 'T10:15:04', date: dAgo(18), action: '加倉', quantity: 50, price: 133.20, commission: 1.00 },
            { dateTime: dAgo(15) + 'T11:20:33', date: dAgo(15), action: '分批平倉 #1', quantity: 75, price: 141.50, commission: 0.55 },
            { dateTime: dAgo(12) + 'T15:48:12', date: dAgo(12), action: '最終平倉', quantity: 75, price: 148.10, commission: 0.55 },
          ],
        },
        {
          id: 'demo_tr_2',
          fingerprint: 'DEMO|PLTR|2',
          accountId: 'acc_ibkr_main',
          symbol: 'PLTR',
          side: 'Long',
          status: 'Closed',
          entryDate: dAgo(14),
          exitDate: dAgo(9),
          holdDays: 5,
          shares: 200,
          maxShares: 200,
          avgEntryPrice: 64.50,
          avgExitPrice: 71.90,
          initialStopLoss: 62.50,
          takeProfit: 72.00,
          mfeR: 5.4,
          adr20Pct: 5.2,
          entrySetup: 'Inside Day 跳空',
          scannerSource: 'Potent',
          grossPnl: 1480.00,
          commission: 2.80,
          netPnl: 1477.20,
          returnPct: 11.45,
          strategyId: 'strat_breakout',
          tags: ['A+ 頂級形態', '分批止盈', '強勢領漲板塊'],
          marketContext: '🟢 綠燈（進攻模式 / 主做強勢回調做多）',
          tradingViewUrl: 'https://www.tradingview.com/chart/?symbol=NASDAQ:PLTR',
          screenshot: '',
          notesBefore: '高位連續 3 日縮量收窄內包旗形整理。',
          notesDuring: '開市放量突破，第 3 日急升延伸時先分批減半倉鎖定利潤。',
          notesAfter: '好有耐性等到 5 分鐘開市區間高點（ORH）突破先出手。',
          reviewed: true,
          source: 'IBKR CSV',
          executions: [
            { dateTime: dAgo(14) + 'T09:36:18', date: dAgo(14), action: '買入開倉', quantity: 200, price: 64.50, commission: 1.40 },
            { dateTime: dAgo(11) + 'T10:05:40', date: dAgo(11), action: '分批平倉 #1', quantity: 100, price: 69.80, commission: 0.70 },
            { dateTime: dAgo(9) + 'T14:55:02', date: dAgo(9), action: '最終平倉', quantity: 100, price: 74.00, commission: 0.70 },
          ],
        },
        {
          id: 'demo_tr_3',
          fingerprint: 'DEMO|TSLA|3',
          accountId: 'acc_ibkr_main',
          symbol: 'TSLA',
          side: 'Long',
          status: 'Closed',
          entryDate: dAgo(10),
          exitDate: dAgo(10),
          holdDays: 0,
          shares: 40,
          maxShares: 40,
          avgEntryPrice: 348.00,
          avgExitPrice: 339.20,
          initialStopLoss: 339.50,
          takeProfit: 375.00,
          mfeR: 0.4,
          adr20Pct: 5.5,
          entrySetup: '非計畫爛單 / 情緒單',
          scannerSource: 'Premarket',
          grossPnl: -352.00,
          commission: 2.00,
          netPnl: -354.00,
          returnPct: -2.54,
          strategyId: 'strat_breakout',
          tags: ['FOMO 追高', '衝動入場'],
          marketContext: '🟡 黃燈（謹慎精選 / 嚴守半倉與高流動性）',
          tradingViewUrl: 'https://www.tradingview.com/chart/?symbol=NASDAQ:TSLA',
          screenshot: '',
          notesBefore: '連升三日之後再追早市急升。',
          notesDuring: '入場後即刻回吐，跌穿當日低點觸發止蝕。',
          notesAfter: '教訓：股價偏離 10 EMA 超過 2 倍 ADR 絕對唔可以追高。幸好嚴守硬止蝕（-1.04R）。',
          reviewed: true,
          source: 'IBKR CSV',
          executions: [
            { dateTime: dAgo(10) + 'T09:48:00', date: dAgo(10), action: '買入開倉', quantity: 40, price: 348.00, commission: 1.00 },
            { dateTime: dAgo(10) + 'T10:32:15', date: dAgo(10), action: '全數平倉', quantity: 40, price: 339.20, commission: 1.00 },
          ],
        },
        {
          id: 'demo_tr_4',
          fingerprint: 'DEMO|APP|4',
          accountId: 'acc_ibkr_swing',
          symbol: 'APP',
          side: 'Long',
          status: 'Closed',
          entryDate: dAgo(7),
          exitDate: dAgo(3),
          holdDays: 4,
          shares: 30,
          maxShares: 30,
          avgEntryPrice: 312.50,
          avgExitPrice: 336.00,
          initialStopLoss: 302.50,
          takeProfit: 342.00,
          mfeR: 4.1,
          adr20Pct: 6.0,
          entrySetup: 'AVWAP 多重共振',
          scannerSource: 'Leader',
          grossPnl: 705.00,
          commission: 2.10,
          netPnl: 702.90,
          returnPct: 7.50,
          strategyId: 'strat_avwap',
          tags: ['A+ 頂級形態', '強勢領漲板塊', '過早止賺'],
          marketContext: '🟢 綠燈（進攻模式 / 主做強勢回調做多）',
          tradingViewUrl: 'https://www.tradingview.com/chart/?symbol=NASDAQ:APP',
          screenshot: '',
          notesBefore: '緊湊止蝕收復業績後 AVWAP。',
          notesDuring: '未跌穿 10 EMA 就喺 +2.3R 全數平倉。',
          notesAfter: '應該留返 1/3 底倉沿 10 EMA 繼續食趨勢。',
          reviewed: false,
          source: 'IBKR CSV',
          executions: [
            { dateTime: dAgo(7) + 'T09:50:11', date: dAgo(7), action: '買入開倉', quantity: 30, price: 312.50, commission: 1.05 },
            { dateTime: dAgo(3) + 'T13:12:44', date: dAgo(3), action: '全數平倉', quantity: 30, price: 336.00, commission: 1.05 },
          ],
        },
        {
          id: 'demo_tr_5',
          fingerprint: 'DEMO|RDDT|5',
          accountId: 'acc_ibkr_main',
          symbol: 'RDDT',
          side: 'Long',
          status: 'Open',
          entryDate: dAgo(2),
          exitDate: '',
          holdDays: 2,
          shares: 60,
          maxShares: 60,
          avgEntryPrice: 158.20,
          avgExitPrice: null,
          initialStopLoss: 152.20,
          takeProfit: 178.00,
          grossPnl: 0,
          commission: 1.05,
          netPnl: 0,
          returnPct: 0,
          strategyId: 'strat_ep',
          tags: ['業績催化劑', '緊湊止蝕 (<1 ADR)'],
          marketContext: '🟢 綠燈（進攻模式 / 主做強勢回調做多）',
          tradingViewUrl: 'https://www.tradingview.com/chart/?symbol=NYSE:RDDT',
          screenshot: '',
          notesBefore: '業績後旗形突破，相對強度（RS）極強。',
          notesDuring: '穩守 10 EMA 上方，止蝕已推高至保本位。',
          notesAfter: '',
          reviewed: false,
          source: '手動輸入',
          executions: [
            { dateTime: dAgo(2) + 'T09:38:22', date: dAgo(2), action: '買入開倉', quantity: 60, price: 158.20, commission: 1.05 },
          ],
        },
      ],
      dailyEntries: [
        {
          id: 'day_1',
          date: today,
          marketRegime: '🟢 綠燈（進攻模式 / 主做強勢回調做多）',
          mood: '冷靜專注',
          tradedToday: true,
          bedtimeDiscipline: true,
          gamePlan: '只專注最強 RS 領漲股回踩 10 EMA 嘅機會（NVDA、RDDT、ALAB）。每筆交易嚴格控制風險在 0.75%（1R）以內。',
          review: '有嚴格跟足計劃，冇亂追開市裂口。收市後匯入 IBKR CSV 做覆盤。',
        },
        {
          id: 'day_2',
          date: dAgo(4),
          marketRegime: '🟡 黃燈（謹慎精選 / 嚴守半倉與高流動性）',
          mood: '保持耐性',
          tradedToday: false,
          bedtimeDiscipline: true,
          gamePlan: '觀察名單未見 A+ Setup，今日選擇空倉觀望、保護近期利潤。',
          review: '全日零交易——好滿意自己喺低勝率市況下忍到手，冇夾硬出手。',
        },
      ],
      analyses: [
        {
          id: 'an_1',
          date: dAgo(2),
          title: '每週大市覆盤 — AI 與軟件領漲股',
          marketBias: '🟢 綠燈（進攻模式 / 主做強勢回調做多）',
          qqqStatus: '高於 50 EMA',
          iwmStatus: '高於 50 EMA',
          leadingRatio: 64.2,
          asiaSemi: 'SK海力士 & 台積電 企穩 50 EMA',
          leaders: 'NVDA, PLTR, APP, RDDT, ALAB',
          content: 'QQQ 及 SPY 穩守上升中的 10 EMA 與 21 EMA 上方，AI 基建及高增長 SaaS 板塊寬度持續擴張。下週重點：耐心等待 3–5 日縮量有序回踩，切忌追高已過度延伸的突破股，初始止蝕保持緊湊（< 1 倍 ADR）。',
        },
      ],
      goals: [
        { id: 'g_1', title: '每月淨盈利目標', metric: 'netPnl', target: 5000, unit: '$' },
        { id: 'g_2', title: '每月累計 R 倍數目標', metric: 'totalR', target: 10, unit: 'R' },
        { id: 'g_3', title: '交易覆盤紀律', metric: 'reviewedPct', target: 100, unit: '%' },
        { id: 'g_4', title: '勝率穩定度', metric: 'winRate', target: 50, unit: '%' },
      ],
      positionManager: {
        account_config: {
          peak_equity: 270000,
          realized_equity: 270000,
          weekly_base: 229500,
          weekly_base_locked_at: today,
          discount_rate: 0.85,
          fx_rate: 7.78,
          consec_losses: 0,
        },
        open_positions: [],
      },
      routine: {
        date: today,
        steps: [
          // 盤前 (Pre-market)
          { id: 'sop_pre1', stage: 'pre', text: '睇 Telegram J.A.R.V.I.S. 今日紅黃綠燈同建議單筆風險 %，將 Focus 名單貼入 TradingView', checked: false, action: '' },
          { id: 'sop_pre2', stage: 'pre', text: '下載 Telegram 嘅 jarvis-briefing.json 並匯入 APEX 生成今日「每日日誌」', checked: false, action: 'jarvis' },
          { id: 'sop_pre3', stage: 'pre', text: '過一次「盤前交易規則檢查表」，確認止蝕位同 1R 股數、絕不追高', checked: false, action: '' },
          // 盤中 (Intraday)
          { id: 'sop_in1', stage: 'intra', text: '開市首 30–60 分鐘只專注 Focus 名單，成交後即時喺 IBKR 掛硬止蝕單', checked: false, action: '' },
          { id: 'sop_in2', stage: 'intra', text: '動態減倉：🟢 綠燈強市初步止盈拉去 +5R 至 +7R；🟡/🔴 震盪市縮返去 +3R 至 +4R 先鎖定少少利潤同保本，餘倉沿 10/21 EMA 移動止賺', checked: false, action: '' },
          { id: 'sop_in3', stage: 'intra', text: '如當日冇符合條件嘅 A+ Setup，保持空倉並在每日日誌打卡「冇開倉日」', checked: false, action: 'daily' },
          // 盤後 (Post-market)
          { id: 'sop_post1', stage: 'post', text: '由 IBKR 下載最新 CSV 並拖入 APEX 匯入原始成交紀錄', checked: false, action: 'ibkr' },
          { id: 'sop_post2', stage: 'post', text: '打開每筆「待覆盤」交易：補填初始止蝕價 ($) 計 R 倍數、揀紅黃綠燈、策略與標籤', checked: false, action: 'tradelog' },
          { id: 'sop_post3', stage: 'post', text: '編輯今日「每日日誌」補寫盤後反思與情緒，確認右上角顯示 ☁️ 已同步', checked: false, action: 'daily' },
          // 週末 (Weekend)
          { id: 'sop_wk1', stage: 'weekend', text: '去「數據洞察」檢視本週勝率、平均 R 倍數，以及最賺錢策略與最蝕錢錯誤標籤', checked: false, action: 'insights' },
          { id: 'sop_wk2', stage: 'weekend', text: '去「大市分析」撰寫本週大市覆盤與下週領漲板塊計劃', checked: false, action: 'analysis' },
          { id: 'sop_wk3', stage: 'weekend', text: '（可選）匯出 Notion CSV 或下載一次本地 JSON 雙重備份', checked: false, action: 'settings' },
        ],
      },
    };
  }

  let state = load();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const defaults = getDefaultState();
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      const merged = Object.assign(defaults, parsed);

      // Migrate default English rules (r_b1..r_a3) to Traditional Chinese while preserving checked state & custom rules
      if (Array.isArray(merged.rules)) {
        const defaultRuleMap = Object.fromEntries(defaults.rules.map((r) => [r.id, r.text]));
        let migrated = false;
        merged.rules = merged.rules.map((r) => {
          if (defaultRuleMap[r.id] && /^[A-Za-z0-9\s/().&<>=%+,:-]+$/.test(r.text)) {
            migrated = true;
            return { ...r, text: defaultRuleMap[r.id] };
          }
          return r;
        });
        if (migrated) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        }
      }

      // Migrate default English daily entries (day_1, day_2) to Traditional Chinese
      if (Array.isArray(merged.dailyEntries)) {
        const defaultDailyMap = Object.fromEntries(defaults.dailyEntries.map((d) => [d.id, d]));
        let dailyMigrated = false;
        merged.dailyEntries = merged.dailyEntries.map((d) => {
          if (defaultDailyMap[d.id] && /^[A-Za-z0-9\s/().&<>=%+,:'"—-]+$/.test(d.gamePlan || '')) {
            dailyMigrated = true;
            return { ...defaultDailyMap[d.id], date: d.date };
          }
          return d;
        });
        if (dailyMigrated) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        }
      }

      // Migrate default English Trading Lab items (strategies, psychology, tags) to Traditional Chinese
      let labMigrated = false;
      const isAsciiOnly = (str) => /^[A-Za-z0-9\s/().&<>=%+,:'"—-]+$/.test(str || '');

      if (Array.isArray(merged.strategies)) {
        const defStratMap = Object.fromEntries(defaults.strategies.map((s) => [s.id, s]));
        merged.strategies = merged.strategies.map((s) => {
          if (defStratMap[s.id] && isAsciiOnly(s.name)) {
            labMigrated = true;
            return defStratMap[s.id];
          }
          return s;
        });
      }

      if (Array.isArray(merged.psychology)) {
        const defPsyMap = Object.fromEntries(defaults.psychology.map((p) => [p.id, p]));
        merged.psychology = merged.psychology.map((p) => {
          if (defPsyMap[p.id] && isAsciiOnly(p.title)) {
            labMigrated = true;
            return defPsyMap[p.id];
          }
          return p;
        });
      }

      const tagRenameMap = {
        'A+ Setup': 'A+ 頂級形態',
        'Tight Stop (<1 ADR)': '緊湊止蝕 (<1 ADR)',
        'Scaled Partial Exits': '分批止盈',
        'Leading Sector': '強勢領漲板塊',
        'FOMO / Chased Extended': 'FOMO 追高',
        'Impulsive Entry': '衝動入場',
        'Broke Stop Rule': '違反止蝕紀律',
        'Sold Too Early': '過早止賺',
        'Earnings Catalyst': '業績催化劑',
      };

      if (Array.isArray(merged.tags)) {
        const defTagMap = Object.fromEntries(defaults.tags.map((tg) => [tg.id, tg]));
        merged.tags = merged.tags.map((tg) => {
          if (defTagMap[tg.id] && isAsciiOnly(tg.name)) {
            labMigrated = true;
            return defTagMap[tg.id];
          }
          return tg;
        });
      }

      if (Array.isArray(merged.trades)) {
        merged.trades = merged.trades.map((tr) => {
          if (!Array.isArray(tr.tags)) return tr;
          let changed = false;
          const nextTags = tr.tags.map((name) => {
            if (tagRenameMap[name]) {
              changed = true;
              return tagRenameMap[name];
            }
            return name;
          });
          if (changed) {
            labMigrated = true;
            return { ...tr, tags: nextTags };
          }
          return tr;
        });
      }

      if (labMigrated) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      }

      // Migrate default accounts, goals, analyses, and demo trade text to Traditional Chinese
      let fullZhMigrated = false;
      const accNameMap = { 'IBKR Margin Main': 'IBKR 主保證金帳戶', 'IBKR Cash Swing': 'IBKR 波段現金帳戶' };
      if (Array.isArray(merged.accounts)) {
        merged.accounts = merged.accounts.map((a) => {
          if (accNameMap[a.name]) {
            fullZhMigrated = true;
            return { ...a, name: accNameMap[a.name] };
          }
          return a;
        });
      }
      if (Array.isArray(merged.goals)) {
        const defGoalMap = Object.fromEntries(defaults.goals.map((g) => [g.id, g.title]));
        merged.goals = merged.goals.map((g) => {
          if (defGoalMap[g.id] && isAsciiOnly(g.title)) {
            fullZhMigrated = true;
            return { ...g, title: defGoalMap[g.id] };
          }
          return g;
        });
      }
      if (Array.isArray(merged.analyses)) {
        const defAnMap = Object.fromEntries(defaults.analyses.map((a) => [a.id, a]));
        merged.analyses = merged.analyses.map((a) => {
          if (defAnMap[a.id] && isAsciiOnly(a.title)) {
            fullZhMigrated = true;
            return { ...defAnMap[a.id], date: a.date };
          }
          return a;
        });
      }
      if (Array.isArray(merged.trades)) {
        const defTradeMap = Object.fromEntries(defaults.trades.map((tr) => [tr.id, tr]));
        const actionMap = {
          'Entry (Buy)': '買入開倉',
          'Entry (Short)': '沽空開倉',
          'Scale In': '加倉',
          'Full Exit': '全數平倉',
          'Final Exit': '最終平倉',
          'Close & Flip': '平倉反手',
        };
        merged.trades = merged.trades.map((tr) => {
          let next = tr;
          if (defTradeMap[tr.id] && isAsciiOnly(tr.notesBefore || '')) {
            const d = defTradeMap[tr.id];
            fullZhMigrated = true;
            next = {
              ...next,
              marketContext: d.marketContext,
              notesBefore: d.notesBefore,
              notesDuring: d.notesDuring,
              notesAfter: d.notesAfter,
              source: d.source,
            };
          }
          if (Array.isArray(next.executions)) {
            let exChanged = false;
            const exList = next.executions.map((ex) => {
              if (actionMap[ex.action]) {
                exChanged = true;
                return { ...ex, action: actionMap[ex.action] };
              }
              if (typeof ex.action === 'string' && ex.action.startsWith('Partial Exit #')) {
                exChanged = true;
                return { ...ex, action: ex.action.replace('Partial Exit #', '分批平倉 #') };
              }
              return ex;
            });
            if (exChanged) {
              fullZhMigrated = true;
              next = { ...next, executions: exList };
            }
          }
          return next;
        });
      }
      if (fullZhMigrated) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      }

      // Migrate legacy text market context/regime/bias to Traffic Light system (🟢/🟡/🔴)
      let lightMigrated = false;
      const toLight = (val) => {
        if (!val || val.includes('🟢') || val.includes('🟡') || val.includes('🔴')) return val;
        if (/上升|uptrend|bullish|偏多/i.test(val)) return '🟢 綠燈（進攻模式 / 主做強勢回調做多）';
        if (/震盪|延伸|choppy|整理|謹慎|cautious/i.test(val)) return '🟡 黃燈（謹慎精選 / 嚴守半倉與高流動性）';
        if (/下跌|bearish|偏空|防禦|弱勢/i.test(val)) return '🔴 紅燈（防禦觀望 / 優先反彈做空）';
        return val;
      };
      if (Array.isArray(merged.trades)) {
        merged.trades = merged.trades.map((tr) => {
          const nextCtx = toLight(tr.marketContext);
          if (nextCtx !== tr.marketContext) {
            lightMigrated = true;
            return { ...tr, marketContext: nextCtx };
          }
          return tr;
        });
      }
      if (Array.isArray(merged.dailyEntries)) {
        merged.dailyEntries = merged.dailyEntries.map((d) => {
          const nextReg = toLight(d.marketRegime);
          if (nextReg !== d.marketRegime) {
            lightMigrated = true;
            return { ...d, marketRegime: nextReg };
          }
          return d;
        });
      }
      if (Array.isArray(merged.analyses)) {
        merged.analyses = merged.analyses.map((a) => {
          const nextBias = toLight(a.marketBias);
          if (nextBias !== a.marketBias) {
            lightMigrated = true;
            return { ...a, marketBias: nextBias };
          }
          return a;
        });
      }
      if (lightMigrated) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      }

      // Ensure routine exists and auto-reset daily (pre/intra/post) on a new calendar day
      const todayStr = new Date().toISOString().slice(0, 10);
      if (!merged.routine || !Array.isArray(merged.routine.steps) || merged.routine.steps.length === 0) {
        merged.routine = defaults.routine;
      } else if (merged.routine.date !== todayStr) {
        merged.routine.date = todayStr;
        merged.routine.steps = merged.routine.steps.map((st) =>
          st.stage === 'weekend' ? st : { ...st, checked: false }
        );
      }

      // Migrate legacy +2R/+3R trim rule text to dynamic Traffic-Light trim guidance (+5R-7R vs +3R-4R)
      let trimRuleMigrated = false;
      const newRuleD2 = '動態減倉：🟢 綠燈強市初步止盈拉去 +5R 至 +7R 拉開空間；🟡/🔴 震盪市縮至 +3R 至 +4R 先鎖定利潤並推保本';
      const newSopIn2 = '動態減倉：🟢 綠燈強市初步止盈拉去 +5R 至 +7R；🟡/🔴 震盪市縮返去 +3R 至 +4R 先鎖定少少利潤同保本，餘倉沿 10/21 EMA 移動止賺';
      if (Array.isArray(merged.rules)) {
        merged.rules = merged.rules.map((r) => {
          if (r.id === 'r_d2' && r.text.includes('+2R 至 +3R')) {
            trimRuleMigrated = true;
            return { ...r, text: newRuleD2 };
          }
          return r;
        });
      }
      if (merged.routine && Array.isArray(merged.routine.steps)) {
        merged.routine.steps = merged.routine.steps.map((st) => {
          if (st.id === 'sop_in2' && st.text.includes('+2R 至 +3R')) {
            trimRuleMigrated = true;
            return { ...st, text: newSopIn2 };
          }
          return st;
        });
      }
      if (trimRuleMigrated) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      }

      // Ensure positionManager (account_config + open_positions) exists for existing users
      if (!merged.positionManager || typeof merged.positionManager !== 'object') {
        merged.positionManager = defaults.positionManager;
      } else {
        merged.positionManager.account_config = Object.assign(
          {},
          defaults.positionManager.account_config,
          merged.positionManager.account_config || {}
        );
        if (!Array.isArray(merged.positionManager.open_positions)) {
          merged.positionManager.open_positions = [];
        }
      }

      return merged;
    } catch (e) {
      console.error('Failed to load store:', e);
      return getDefaultState();
    }
  }

  function save(options = {}) {
    try {
      if (!options.fromCloud) {
        state.updatedAt = new Date().toISOString();
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      if (!options.fromCloud && window.TJ.CloudSync && typeof window.TJ.CloudSync.scheduleAutoPush === 'function') {
        window.TJ.CloudSync.scheduleAutoPush();
      }
    } catch (e) {
      console.error('Failed to save store:', e);
    }
  }

  function get() {
    return state;
  }

  function update(mutator) {
    mutator(state);
    save();
  }

  function resetToDemo() {
    state = getDefaultState();
    save();
    return state;
  }

  function clearAllTrades() {
    state.trades = [];
    save();
  }

  function importBackupJSON(jsonText, options = {}) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || !Array.isArray(parsed.trades)) {
      throw new Error('無效嘅備份檔案格式（找不到 trades 資料）。');
    }
    state = Object.assign(getDefaultState(), parsed);
    save(options);
    return state;
  }

  function touchUpdatedAt(isoStr) {
    state.updatedAt = isoStr || new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error('Failed to save timestamp:', e);
    }
    return state.updatedAt;
  }

  function exportBackupJSON() {
    if (!state.updatedAt) {
      touchUpdatedAt();
    }
    return JSON.stringify(state, null, 2);
  }

  return {
    get,
    update,
    save,
    touchUpdatedAt,
    resetToDemo,
    clearAllTrades,
    importBackupJSON,
    exportBackupJSON,
  };
})();
