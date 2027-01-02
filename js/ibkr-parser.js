/* ==========================================================================
   IBKR CSV PARSER & POSITION MERGER (Scaling In + Partial Exits Engine)
   Supports:
   1. Interactive Brokers Activity Statement CSV (Trades,Header / Trades,Data)
   2. Interactive Brokers Flex Query (Trades) CSV
   3. Generic US Stock Trade CSV fallback
   ========================================================================== */
window.TJ = window.TJ || {};

window.TJ.IBKRParser = (function () {
  /**
   * RFC-4180 compliant CSV parser handling quoted fields, commas inside quotes,
   * and escaped double-quotes ("").
   */
  function parseCSVText(text) {
    const clean = text.replace(/^\uFEFF/, ''); // Strip UTF-8 BOM
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(field.trim());
          field = '';
        } else if (ch === '\r' && next === '\n') {
          row.push(field.trim());
          if (row.some((c) => c !== '')) rows.push(row);
          row = [];
          field = '';
          i++;
        } else if (ch === '\n' || ch === '\r') {
          row.push(field.trim());
          if (row.some((c) => c !== '')) rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
    }
    return rows;
  }

  function parseNumber(val) {
    if (val === undefined || val === null || val === '') return 0;
    const cleaned = String(val).replace(/[$,\s]/g, '');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  }

  /**
   * Normalizes IBKR timestamps like:
   * - "2026-03-10, 09:35:12"
   * - "20260310;093512"
   * - "2026-03-10 09:35:12"
   * - "2026-03-10"
   */
  function normalizeDateTime(raw) {
    if (!raw) return { iso: new Date().toISOString(), date: new Date().toISOString().slice(0, 10), ts: Date.now() };
    let s = String(raw).trim();

    // Flex Query format: YYYYMMDD;HHMMSS or YYYYMMDD
    const flexMatch = s.match(/^(\d{4})(\d{2})(\d{2})(?:[;T\s](\d{2})(\d{2})(\d{2}))?/);
    if (flexMatch) {
      const [, y, m, d, hh = '09', mm = '30', ss = '00'] = flexMatch;
      const iso = `${y}-${m}-${d}T${hh}:${mm}:${ss}`;
      return { iso, date: `${y}-${m}-${d}`, ts: new Date(iso).getTime() || Date.now() };
    }

    // Activity Statement format: "YYYY-MM-DD, HH:MM:SS"
    s = s.replace(/,\s*/, ' ');
    const stdMatch = s.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}(?::\d{2})?))?/);
    if (stdMatch) {
      const date = stdMatch[1];
      const time = stdMatch[2] ? (stdMatch[2].length === 5 ? `${stdMatch[2]}:00` : stdMatch[2]) : '09:30:00';
      const iso = `${date}T${time}`;
      return { iso, date, ts: new Date(iso).getTime() || Date.now() };
    }

    const parsed = new Date(s);
    if (!isNaN(parsed.getTime())) {
      const iso = parsed.toISOString();
      return { iso, date: iso.slice(0, 10), ts: parsed.getTime() };
    }
    return { iso: s, date: s.slice(0, 10), ts: Date.now() };
  }

  function findColIndex(headers, candidates) {
    const lower = headers.map((h) => h.toLowerCase().trim());
    for (const c of candidates) {
      const idx = lower.indexOf(c.toLowerCase());
      if (idx !== -1) return idx;
    }
    for (const c of candidates) {
      const idx = lower.findIndex((h) => h.includes(c.toLowerCase()));
      if (idx !== -1) return idx;
    }
    return -1;
  }

  /**
   * Detects format and extracts raw stock executions.
   */
  function extractExecutions(csvText) {
    const rows = parseCSVText(csvText);
    if (rows.length < 2) {
      throw new Error('CSV 內容過少，搵唔到交易紀錄。');
    }

    // 1) Detect IBKR Activity Statement CSV (Trades and/or Open Positions section)
    const isActivityStatement = rows.some(
      (r) =>
        r[0] &&
        (r[0].toLowerCase() === 'trades' || r[0].toLowerCase() === 'open positions') &&
        r[1] &&
        r[1].toLowerCase() === 'header'
    );

    if (isActivityStatement) {
      return parseActivityStatement(rows);
    }

    // 2) Detect IBKR Flex Query (Trades or Open Positions) or Generic CSV (first row is header)
    return parseFlexOrGeneric(rows);
  }

  function extractActivityOpenPositions(rows) {
    let headers = null;
    let hasSection = false;
    const map = new Map();

    for (const r of rows) {
      if (!r[0] || r[0].toLowerCase() !== 'open positions') continue;
      const rowType = (r[1] || '').toLowerCase();

      if (rowType === 'header') {
        headers = r;
        hasSection = true;
        continue;
      }

      if (rowType === 'data' && headers) {
        const idxDiscriminator = findColIndex(headers, ['DataDiscriminator']);
        const idxAsset = findColIndex(headers, ['Asset Category', 'AssetClass', '資產類別']);
        const idxSymbol = findColIndex(headers, ['Symbol', '代碼']);
        const idxQty = findColIndex(headers, ['Quantity', 'Position', '數量']);
        const idxCostPrice = findColIndex(headers, ['Cost Price', 'CostBasisPrice', 'OpenPrice', 'Avg Price', '成本價格']);
        const idxCostBasis = findColIndex(headers, ['Cost Basis', 'CostBasisMoney', '成本基礎']);
        const idxClosePrice = findColIndex(headers, ['Close Price', 'MarkPrice', '收盤價']);

        const discriminator = idxDiscriminator !== -1 ? (r[idxDiscriminator] || '').toLowerCase() : 'summary';
        if (discriminator.includes('total') || discriminator.includes('lot')) {
          continue;
        }

        const asset = idxAsset !== -1 ? (r[idxAsset] || '') : 'Stocks';
        if (asset && !/stock|etf|equity|stk|股票/i.test(asset)) {
          continue;
        }

        const ticker = idxSymbol !== -1 ? (r[idxSymbol] || '').toUpperCase().trim() : '';
        if (!ticker) continue;

        const qty = parseNumber(idxQty !== -1 ? r[idxQty] : 0);
        if (Math.abs(qty) < 1e-6) continue;

        const absQty = Math.abs(qty);
        const side = qty > 0 ? 'LONG' : 'SHORT';

        let entryPrice = idxCostPrice !== -1 ? Math.abs(parseNumber(r[idxCostPrice])) : 0;
        if (entryPrice <= 0 && idxCostBasis !== -1) {
          const basis = Math.abs(parseNumber(r[idxCostBasis]));
          if (basis > 0) entryPrice = basis / absQty;
        }
        const closePrice = idxClosePrice !== -1 ? Math.abs(parseNumber(r[idxClosePrice])) : 0;
        if (entryPrice <= 0 && closePrice > 0) {
          entryPrice = closePrice;
        }
        if (entryPrice <= 0) continue;

        const key = `${ticker}|${side}`;
        if (map.has(key)) {
          const prev = map.get(key);
          const totalSh = prev.shares + absQty;
          prev.entry_price = Number(((prev.shares * prev.entry_price + absQty * entryPrice) / totalSh).toFixed(4));
          prev.shares = Number(totalSh.toFixed(4));
          if (closePrice > 0) prev.close_price = Number(closePrice.toFixed(4));
        } else {
          map.set(key, {
            ticker,
            side,
            shares: Number(absQty.toFixed(4)),
            entry_price: Number(entryPrice.toFixed(4)),
            close_price: closePrice > 0 ? Number(closePrice.toFixed(4)) : null,
          });
        }
      }
    }

    return {
      hasSection,
      source: 'IBKR Open Positions 報表（最準確）',
      positions: Array.from(map.values()),
    };
  }

  function deriveOpenPositionsFromExecutions(executions) {
    const bySymbol = {};
    for (const ex of executions || []) {
      if (!bySymbol[ex.symbol]) bySymbol[ex.symbol] = [];
      bySymbol[ex.symbol].push(ex);
    }

    const positions = [];
    for (const symbol of Object.keys(bySymbol)) {
      const fills = bySymbol[symbol].slice().sort((a, b) => a.ts - b.ts);
      let pos = 0;
      let avgCost = 0;

      for (const fill of fills) {
        const codeUpper = String(fill.code || '').toUpperCase();
        const isClosingOnly =
          (codeUpper.includes('C') && !codeUpper.includes('O')) ||
          (fill.ibRealizedPnl !== null && Math.abs(fill.ibRealizedPnl) > 1e-6);

        if (Math.abs(pos) < 1e-6) {
          // Skip closing-only fill from a position opened prior to this CSV's date range
          if (isClosingOnly) continue;
          pos = fill.quantity;
          avgCost = fill.price;
          continue;
        }

        const sameDir = (pos > 0 && fill.quantity > 0) || (pos < 0 && fill.quantity < 0);
        const absPos = Math.abs(pos);
        const absFill = Math.abs(fill.quantity);

        if (sameDir) {
          const newAbs = absPos + absFill;
          avgCost = (absPos * avgCost + absFill * fill.price) / newAbs;
          pos += fill.quantity;
        } else if (absFill < absPos - 1e-6) {
          pos += fill.quantity;
        } else if (Math.abs(absFill - absPos) <= 1e-6) {
          pos = 0;
          avgCost = 0;
        } else {
          // Position flip
          if (isClosingOnly) {
            pos = 0;
            avgCost = 0;
          } else {
            const rem = absFill - absPos;
            pos = fill.quantity > 0 ? rem : -rem;
            avgCost = fill.price;
          }
        }
      }

      if (Math.abs(pos) > 1e-6 && avgCost > 0) {
        positions.push({
          ticker: symbol,
          side: pos > 0 ? 'LONG' : 'SHORT',
          shares: Number(Math.abs(pos).toFixed(4)),
          entry_price: Number(avgCost.toFixed(4)),
          close_price: null,
        });
      }
    }

    positions.sort((a, b) => a.ticker.localeCompare(b.ticker));
    return {
      hasSection: false,
      source: '由成交紀錄推算剩餘持倉',
      positions,
    };
  }

  function parseActivityStatement(rows) {
    let headers = null;
    const executions = [];
    let skippedNonStock = 0;

    for (const r of rows) {
      if (!r[0] || r[0].toLowerCase() !== 'trades') continue;
      const rowType = (r[1] || '').toLowerCase();

      if (rowType === 'header') {
        headers = r;
        continue;
      }

      if (rowType === 'data' && headers) {
        const idxDiscriminator = findColIndex(headers, ['DataDiscriminator']);
        const idxAsset = findColIndex(headers, ['Asset Category']);
        const idxCurrency = findColIndex(headers, ['Currency']);
        const idxSymbol = findColIndex(headers, ['Symbol']);
        const idxDateTime = findColIndex(headers, ['Date/Time', 'Date']);
        const idxQty = findColIndex(headers, ['Quantity']);
        const idxPrice = findColIndex(headers, ['T. Price', 'Trade Price', 'Price']);
        const idxComm = findColIndex(headers, ['Comm/Fee', 'Commission', 'Comm in USD']);
        const idxRealized = findColIndex(headers, ['Realized P/L']);
        const idxCode = findColIndex(headers, ['Code']);

        const discriminator = idxDiscriminator !== -1 ? (r[idxDiscriminator] || '').toLowerCase() : 'order';
        // Skip SubTotal / Total / ClosedLot summary lines; keep Order or Trade rows
        if (discriminator.includes('total') || discriminator.includes('lot') || discriminator.includes('wash')) {
          continue;
        }

        const asset = idxAsset !== -1 ? (r[idxAsset] || '') : 'Stocks';
        if (asset && !/stock|etf|equity|stk/i.test(asset)) {
          skippedNonStock++;
          continue;
        }

        const symbol = idxSymbol !== -1 ? (r[idxSymbol] || '').toUpperCase().trim() : '';
        if (!symbol) continue;

        const qty = parseNumber(r[idxQty]);
        const price = parseNumber(r[idxPrice]);
        if (qty === 0 || price <= 0) continue;

        const comm = Math.abs(parseNumber(idxComm !== -1 ? r[idxComm] : 0));
        const dt = normalizeDateTime(idxDateTime !== -1 ? r[idxDateTime] : '');
        const currency = idxCurrency !== -1 ? r[idxCurrency] || 'USD' : 'USD';

        executions.push({
          symbol,
          assetClass: asset || 'Stocks',
          currency,
          dateTime: dt.iso,
          date: dt.date,
          ts: dt.ts,
          quantity: qty, // positive = buy, negative = sell
          side: qty > 0 ? 'BUY' : 'SELL',
          price,
          commission: comm,
          ibRealizedPnl: idxRealized !== -1 ? parseNumber(r[idxRealized]) : null,
          code: idxCode !== -1 ? r[idxCode] || '' : '',
        });
      }
    }

    const openPosInfo = extractActivityOpenPositions(rows);

    return {
      format: 'IBKR Activity Statement CSV',
      executions,
      skippedNonStock,
      openPosInfo,
    };
  }

  function parseFlexOrGeneric(rows) {
    // Find header row (in case there's a title row before headers)
    let headerIdx = 0;
    for (let i = 0; i < Math.min(rows.length, 5); i++) {
      const joined = rows[i].join(',').toLowerCase();
      if (joined.includes('symbol') && (joined.includes('quantity') || joined.includes('qty'))) {
        headerIdx = i;
        break;
      }
    }

    const headers = rows[headerIdx];
    const idxAsset = findColIndex(headers, ['AssetClass', 'Asset Category', 'Asset']);
    const idxSymbol = findColIndex(headers, ['Symbol', 'Ticker', 'UnderlyingSymbol']);
    const idxDateTime = findColIndex(headers, ['DateTime', 'Date/Time', 'TradeDate', 'ExecutionTime', 'Date']);
    const idxQty = findColIndex(headers, ['Quantity', 'Qty', 'Shares']);
    const idxPrice = findColIndex(headers, ['TradePrice', 'T. Price', 'Price', 'AvgPrice']);
    const idxComm = findColIndex(headers, ['IBCommission', 'Comm/Fee', 'Commission', 'Fee']);
    const idxBuySell = findColIndex(headers, ['Buy/Sell', 'Side', 'Action']);
    const idxCurrency = findColIndex(headers, ['CurrencyPrimary', 'Currency']);
    const idxRealized = findColIndex(headers, ['FifoPnlRealized', 'Realized P/L', 'RealizedPnl', 'RealizedPnL']);
    const idxCode = findColIndex(headers, ['Open/CloseIndicator', 'OpenClose', 'Code']);

    // Check if this is a standalone IBKR Flex Query (Open Positions) CSV (no TradePrice / Buy/Sell)
    const idxPosQty = findColIndex(headers, ['Position', 'Quantity', 'Qty', 'Shares']);
    const idxCostBasisPrice = findColIndex(headers, ['CostBasisPrice', 'Cost Price', 'OpenPrice']);
    const idxMarkPrice = findColIndex(headers, ['MarkPrice', 'Close Price']);
    const hasTradePrice = findColIndex(headers, ['TradePrice', 'T. Price']) !== -1;
    const hasBuySell = findColIndex(headers, ['Buy/Sell', 'Action']) !== -1;

    if (!hasTradePrice && !hasBuySell && idxSymbol !== -1 && idxPosQty !== -1 && idxCostBasisPrice !== -1) {
      const positions = [];
      let skippedNonStock = 0;
      for (let i = headerIdx + 1; i < rows.length; i++) {
        const r = rows[i];
        if (r.length < 3) continue;
        const asset = idxAsset !== -1 ? (r[idxAsset] || '') : 'STK';
        if (asset && !/stk|stock|etf|equity|股票/i.test(asset)) {
          skippedNonStock++;
          continue;
        }
        const ticker = (r[idxSymbol] || '').toUpperCase().trim();
        if (!ticker || ticker === 'SYMBOL') continue;
        const qty = parseNumber(r[idxPosQty]);
        const entryPrice = Math.abs(parseNumber(r[idxCostBasisPrice]));
        const closePrice = idxMarkPrice !== -1 ? Math.abs(parseNumber(r[idxMarkPrice])) : 0;
        if (Math.abs(qty) < 1e-6 || entryPrice <= 0) continue;
        positions.push({
          ticker,
          side: qty > 0 ? 'LONG' : 'SHORT',
          shares: Number(Math.abs(qty).toFixed(4)),
          entry_price: Number(entryPrice.toFixed(4)),
          close_price: closePrice > 0 ? Number(closePrice.toFixed(4)) : null,
        });
      }
      return {
        format: 'IBKR Flex Query (Open Positions) CSV',
        executions: [],
        skippedNonStock,
        openPosInfo: {
          hasSection: true,
          source: 'IBKR Flex Open Positions 報表（最準確）',
          positions,
        },
      };
    }

    if (idxSymbol === -1 || idxQty === -1 || idxPrice === -1) {
      throw new Error('未能識別 CSV 欄位（需要 Symbol、Quantity、Price / TradePrice）。請確認係 IBKR Activity Statement 或 Flex Query Trades CSV。');
    }

    const executions = [];
    let skippedNonStock = 0;

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      if (r.length < 3) continue;

      const asset = idxAsset !== -1 ? (r[idxAsset] || '') : 'STK';
      if (asset && !/stk|stock|etf|equity/i.test(asset)) {
        skippedNonStock++;
        continue;
      }

      const symbol = (r[idxSymbol] || '').toUpperCase().trim();
      if (!symbol || symbol === 'SYMBOL') continue;

      let qty = parseNumber(r[idxQty]);
      const buySell = idxBuySell !== -1 ? (r[idxBuySell] || '').toUpperCase() : '';
      if (buySell.startsWith('SELL') || buySell === 'SLD' || buySell === 'S') {
        qty = -Math.abs(qty);
      } else if (buySell.startsWith('BUY') || buySell === 'BOT' || buySell === 'B') {
        qty = Math.abs(qty);
      }

      const price = parseNumber(r[idxPrice]);
      if (qty === 0 || price <= 0) continue;

      const comm = Math.abs(parseNumber(idxComm !== -1 ? r[idxComm] : 0));
      const dt = normalizeDateTime(idxDateTime !== -1 ? r[idxDateTime] : '');
      const currency = idxCurrency !== -1 ? r[idxCurrency] || 'USD' : 'USD';

      executions.push({
        symbol,
        assetClass: asset || 'STK',
        currency,
        dateTime: dt.iso,
        date: dt.date,
        ts: dt.ts,
        quantity: qty,
        side: qty > 0 ? 'BUY' : 'SELL',
        price,
        commission: comm,
        ibRealizedPnl: idxRealized !== -1 ? parseNumber(r[idxRealized]) : null,
        code: idxCode !== -1 ? r[idxCode] || '' : '',
      });
    }

    const isFlex = headers.some((h) => /ibcommission|tradeprice|assetclass|buy\/sell/i.test(h));
    return {
      format: isFlex ? 'IBKR Flex Query (Trades) CSV' : 'Generic US Stock CSV',
      executions,
      skippedNonStock,
    };
  }

  /**
   * Merges raw executions into consolidated Round-Trip Trades with full
   * Scaling-In and Partial-Exit support.
   */
  function mergeExecutionsToTrades(executions, accountId) {
    // Group by symbol
    const bySymbol = {};
    for (const ex of executions) {
      if (!bySymbol[ex.symbol]) bySymbol[ex.symbol] = [];
      bySymbol[ex.symbol].push(ex);
    }

    const trades = [];

    for (const symbol of Object.keys(bySymbol)) {
      const fills = bySymbol[symbol].slice().sort((a, b) => a.ts - b.ts);
      let active = null;

      const finalizeTrade = (tr, isOpen) => {
        const totalEntryShares = tr.entryQty;
        const totalExitShares = tr.exitQty;
        const avgEntry = totalEntryShares > 0 ? tr.entryNotional / totalEntryShares : 0;
        const avgExit = totalExitShares > 0 ? tr.exitNotional / totalExitShares : 0;

        // Calculate gross P&L on exited shares
        const matchedQty = Math.min(totalEntryShares, totalExitShares);
        let grossPnl = 0;
        if (matchedQty > 0) {
          grossPnl =
            tr.side === 'Long'
              ? (avgExit - avgEntry) * matchedQty
              : (avgEntry - avgExit) * matchedQty;
        }
        const netPnl = isOpen && matchedQty === 0 ? 0 : grossPnl - tr.commission;
        const costBasis = avgEntry * (matchedQty || totalEntryShares);
        const returnPct = costBasis > 0 ? (netPnl / costBasis) * 100 : 0;

        const entryMs = new Date(tr.entryDate).getTime();
        const exitMs = new Date(tr.exitDate || tr.entryDate).getTime();
        const holdDays = isOpen
          ? Math.max(0, Math.round((Date.now() - entryMs) / 86400000))
          : Math.max(0, Math.round((exitMs - entryMs) / 86400000));

        const fingerprint = [
          symbol,
          tr.side,
          tr.entryDate,
          tr.exitDate || 'OPEN',
          totalEntryShares.toFixed(4),
          avgEntry.toFixed(4),
          avgExit.toFixed(4),
        ].join('|');

        trades.push({
          id: 'tr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
          fingerprint,
          accountId: accountId || 'acc_ibkr_main',
          symbol,
          side: tr.side,
          status: isOpen ? 'Open' : 'Closed',
          entryDate: tr.entryDate,
          exitDate: isOpen ? '' : tr.exitDate,
          holdDays,
          shares: Number(totalEntryShares.toFixed(4)),
          maxShares: Number(tr.maxPos.toFixed(4)),
          avgEntryPrice: Number(avgEntry.toFixed(4)),
          avgExitPrice: isOpen && totalExitShares === 0 ? null : Number(avgExit.toFixed(4)),
          initialStopLoss: null,
          takeProfit: null,
          grossPnl: Number(grossPnl.toFixed(2)),
          commission: Number(tr.commission.toFixed(2)),
          netPnl: Number(netPnl.toFixed(2)),
          returnPct: Number(returnPct.toFixed(2)),
          strategyId: '',
          tags: tr.exitLegsCount > 1 ? ['分批止盈'] : [],
          marketContext: '',
          tradingViewUrl: '',
          screenshot: '',
          notesBefore: '',
          notesDuring: '',
          notesAfter: '',
          reviewed: false,
          source: 'IBKR CSV',
          executions: tr.legs,
        });
      };

      const startNew = (fill, qtyToUse, commPortion) => {
        const side = qtyToUse > 0 ? 'Long' : 'Short';
        const absQ = Math.abs(qtyToUse);
        return {
          symbol,
          side,
          pos: qtyToUse,
          maxPos: absQ,
          entryDate: fill.date,
          exitDate: '',
          entryQty: absQ,
          entryNotional: absQ * fill.price,
          exitQty: 0,
          exitNotional: 0,
          commission: commPortion,
          exitLegsCount: 0,
          legs: [
            {
              dateTime: fill.dateTime,
              date: fill.date,
              action: side === 'Long' ? '買入開倉' : '沽空開倉',
              quantity: absQ,
              price: fill.price,
              commission: Number(commPortion.toFixed(2)),
            },
          ],
        };
      };

      for (const fill of fills) {
        if (!active) {
          active = startNew(fill, fill.quantity, fill.commission);
          continue;
        }

        const sameDirection = (active.pos > 0 && fill.quantity > 0) || (active.pos < 0 && fill.quantity < 0);

        if (sameDirection) {
          // Scaling In (Add to position)
          const absQ = Math.abs(fill.quantity);
          active.pos += fill.quantity;
          active.maxPos = Math.max(active.maxPos, Math.abs(active.pos));
          active.entryQty += absQ;
          active.entryNotional += absQ * fill.price;
          active.commission += fill.commission;
          active.legs.push({
            dateTime: fill.dateTime,
            date: fill.date,
            action: '加倉',
            quantity: absQ,
            price: fill.price,
            commission: Number(fill.commission.toFixed(2)),
          });
        } else {
          // Reducing / Closing / Flipping position
          const absPos = Math.abs(active.pos);
          const absFill = Math.abs(fill.quantity);

          if (absFill < absPos - 1e-6) {
            // Partial Exit
            active.pos += fill.quantity;
            active.exitQty += absFill;
            active.exitNotional += absFill * fill.price;
            active.commission += fill.commission;
            active.exitDate = fill.date;
            active.exitLegsCount += 1;
            active.legs.push({
              dateTime: fill.dateTime,
              date: fill.date,
              action: `分批平倉 #${active.exitLegsCount}`,
              quantity: absFill,
              price: fill.price,
              commission: Number(fill.commission.toFixed(2)),
            });
          } else if (Math.abs(absFill - absPos) <= 1e-6) {
            // Exact Full Close
            active.pos = 0;
            active.exitQty += absFill;
            active.exitNotional += absFill * fill.price;
            active.commission += fill.commission;
            active.exitDate = fill.date;
            active.exitLegsCount += 1;
            active.legs.push({
              dateTime: fill.dateTime,
              date: fill.date,
              action: active.exitLegsCount > 1 ? '最終平倉' : '全數平倉',
              quantity: absFill,
              price: fill.price,
              commission: Number(fill.commission.toFixed(2)),
            });
            finalizeTrade(active, false);
            active = null;
          } else {
            // Position Flip (Close current + open opposite side with remainder)
            const closeRatio = absPos / absFill;
            const closeComm = fill.commission * closeRatio;
            const openComm = fill.commission - closeComm;

            active.pos = 0;
            active.exitQty += absPos;
            active.exitNotional += absPos * fill.price;
            active.commission += closeComm;
            active.exitDate = fill.date;
            active.exitLegsCount += 1;
            active.legs.push({
              dateTime: fill.dateTime,
              date: fill.date,
              action: '平倉反手',
              quantity: absPos,
              price: fill.price,
              commission: Number(closeComm.toFixed(2)),
            });
            finalizeTrade(active, false);

            const remainderQty = fill.quantity > 0 ? absFill - absPos : -(absFill - absPos);
            active = startNew(fill, remainderQty, openComm);
          }
        }
      }

      if (active) {
        finalizeTrade(active, true);
      }
    }

    // Sort newest first
    trades.sort((a, b) => (b.exitDate || b.entryDate).localeCompare(a.exitDate || a.entryDate));
    return trades;
  }

  /**
   * Converts each raw IBKR execution into its own standalone trade row (不合併).
   */
  function executionsToRawTrades(executions, accountId) {
    const trades = executions.map((ex, idx) => {
      const absQ = Math.abs(ex.quantity);
      const isBuy = ex.quantity > 0;
      const codeUpper = String(ex.code || '').toUpperCase();
      const hasRealized = ex.ibRealizedPnl !== null && Math.abs(ex.ibRealizedPnl) > 1e-6;
      const isClosing = hasRealized || codeUpper.includes('C');

      // IBKR Activity Statement / Flex Query Realized P/L is already net of commissions
      const netPnl = hasRealized ? Number(ex.ibRealizedPnl.toFixed(2)) : 0;
      const grossPnl = hasRealized ? Number((ex.ibRealizedPnl + ex.commission).toFixed(2)) : 0;
      const notional = absQ * ex.price;
      const returnPct = hasRealized && notional > 0 ? Number(((netPnl / notional) * 100).toFixed(2)) : 0;

      const fingerprint = [
        'RAW',
        ex.symbol,
        ex.dateTime,
        ex.quantity,
        ex.price.toFixed(4),
        ex.commission.toFixed(2),
        idx,
      ].join('|');

      return {
        id: 'tr_' + Date.now().toString(36) + '_' + idx + '_' + Math.random().toString(36).slice(2, 6),
        fingerprint,
        accountId: accountId || 'acc_ibkr_main',
        symbol: ex.symbol,
        side: isBuy ? 'Long' : 'Short',
        status: isClosing ? 'Closed' : 'Open',
        entryDate: ex.date,
        exitDate: isClosing ? ex.date : '',
        holdDays: 0,
        shares: Number(absQ.toFixed(4)),
        maxShares: Number(absQ.toFixed(4)),
        avgEntryPrice: Number(ex.price.toFixed(4)),
        avgExitPrice: isClosing ? Number(ex.price.toFixed(4)) : null,
        initialStopLoss: null,
        takeProfit: null,
        grossPnl,
        commission: Number(ex.commission.toFixed(2)),
        netPnl,
        returnPct,
        strategyId: '',
        tags: [],
        marketContext: '',
        tradingViewUrl: '',
        screenshot: '',
        notesBefore: '',
        notesDuring: '',
        notesAfter: '',
        reviewed: false,
        source: 'IBKR 原始成交',
        executions: [
          {
            dateTime: ex.dateTime,
            date: ex.date,
            action: isBuy ? '買入成交' : '賣出成交',
            quantity: absQ,
            price: ex.price,
            commission: Number(ex.commission.toFixed(2)),
          },
        ],
      };
    });

    // Sort newest to oldest (由近至遠)
    trades.sort((a, b) => {
      const tA = (a.executions[0] && a.executions[0].dateTime) || a.entryDate;
      const tB = (b.executions[0] && b.executions[0].dateTime) || b.entryDate;
      return tB.localeCompare(tA);
    });
    return trades;
  }

  function parseAndMerge(csvText, accountId, options = {}) {
    const mergePositions = options.mergePositions !== false; // 預設 true：自動配對買賣合併成完整波段計平倉盈虧
    const extracted = extractExecutions(csvText);
    const trades = mergePositions
      ? mergeExecutionsToTrades(extracted.executions, accountId)
      : executionsToRawTrades(extracted.executions, accountId);

    const openPosResult =
      extracted.openPosInfo && extracted.openPosInfo.hasSection
        ? extracted.openPosInfo
        : deriveOpenPositionsFromExecutions(extracted.executions);

    return {
      format: extracted.format,
      mode: mergePositions ? 'merged' : 'raw',
      rawExecutionsCount: extracted.executions.length,
      skippedNonStock: extracted.skippedNonStock,
      trades,
      openPositions: openPosResult.positions,
      openPositionsSource: openPosResult.source,
      hasOpenPositionsSection: openPosResult.hasSection,
    };
  }

  return {
    parseCSVText,
    parseAndMerge,
  };
})();
