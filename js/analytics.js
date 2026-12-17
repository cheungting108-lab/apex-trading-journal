/* ==========================================================================
   ANALYTICS ENGINE (R-Multiple, Expectancy, Equity Curve, Breakdowns)
   ========================================================================== */
window.TJ = window.TJ || {};

window.TJ.Analytics = (function () {
  /**
   * Computes Initial Risk ($) and realized R-Multiple for a single trade.
   */
  function getTradeRiskMetrics(trade) {
    const stop = parseFloat(trade.initialStopLoss);
    const entry = parseFloat(trade.avgEntryPrice);
    const shares = parseFloat(trade.maxShares || trade.shares || 0);

    if (!Number.isFinite(stop) || !Number.isFinite(entry) || stop <= 0 || shares <= 0) {
      return { riskPerShare: null, initialRisk: null, rMultiple: null, plannedRR: null };
    }

    const riskPerShare = Math.abs(entry - stop);
    if (riskPerShare < 1e-6) {
      return { riskPerShare: 0, initialRisk: 0, rMultiple: null, plannedRR: null };
    }

    const initialRisk = riskPerShare * shares;
    const rMultiple =
      trade.status === 'Closed' ? Number((trade.netPnl / initialRisk).toFixed(2)) : null;

    let plannedRR = null;
    const tp = parseFloat(trade.takeProfit);
    if (Number.isFinite(tp) && tp > 0) {
      plannedRR = Number((Math.abs(tp - entry) / riskPerShare).toFixed(2));
    }

    return {
      riskPerShare: Number(riskPerShare.toFixed(4)),
      initialRisk: Number(initialRisk.toFixed(2)),
      rMultiple,
      plannedRR,
      stopPct: Number(((riskPerShare / entry) * 100).toFixed(2)),
      stopAdrRatio:
        Number.isFinite(parseFloat(trade.adr20Pct)) && parseFloat(trade.adr20Pct) > 0
          ? Number((((riskPerShare / entry) * 100) / parseFloat(trade.adr20Pct)).toFixed(2))
          : null,
    };
  }

  /**
   * Simulates +3R (15% trim), +5R (15% trim), and +7R (15% trim) vs Actual
   * across the latest N closed trades that have both R-Multiple and MFE (R).
   */
  function simulateExitStrategies(trades, limit = 30) {
    const eligible = trades
      .filter((t) => {
        if (t.status !== 'Closed') return false;
        const rm = getTradeRiskMetrics(t);
        const mfe = parseFloat(t.mfeR);
        return rm.rMultiple !== null && Number.isFinite(mfe) && mfe >= 0;
      })
      .sort((a, b) => (b.exitDate || b.entryDate).localeCompare(a.exitDate || a.entryDate))
      .slice(0, limit);

    let actualR = 0;
    let trim3R = 0;
    let trim5R = 0;
    let trim7R = 0;
    let actualUsd = 0;
    let trim3Usd = 0;
    let trim5Usd = 0;
    let trim7Usd = 0;
    let hit3Count = 0;
    let hit5Count = 0;
    let hit7Count = 0;

    for (const t of eligible) {
      const rm = getTradeRiskMetrics(t);
      const r = rm.rMultiple;
      const mfe = parseFloat(t.mfeR);
      const oneR = rm.initialRisk || 0;

      const s3 = mfe >= 3 ? 0.15 * 3 + 0.85 * r : r;
      const s5 = mfe >= 5 ? 0.15 * 5 + 0.85 * r : r;
      const s7 = mfe >= 7 ? 0.15 * 7 + 0.85 * r : r;

      if (mfe >= 3) hit3Count++;
      if (mfe >= 5) hit5Count++;
      if (mfe >= 7) hit7Count++;

      actualR += r;
      trim3R += s3;
      trim5R += s5;
      trim7R += s7;

      actualUsd += r * oneR;
      trim3Usd += s3 * oneR;
      trim5Usd += s5 * oneR;
      trim7Usd += s7 * oneR;
    }

    return {
      sampleSize: eligible.length,
      hit3Count,
      hit5Count,
      hit7Count,
      actualR: Number(actualR.toFixed(2)),
      trim3R: Number(trim3R.toFixed(2)),
      trim5R: Number(trim5R.toFixed(2)),
      trim7R: Number(trim7R.toFixed(2)),
      actualUsd: Number(actualUsd.toFixed(2)),
      trim3Usd: Number(trim3Usd.toFixed(2)),
      trim5Usd: Number(trim5Usd.toFixed(2)),
      trim7Usd: Number(trim7Usd.toFixed(2)),
    };
  }

  /**
   * Evaluates overtrading & risk guardrails for Dashboard warning banner:
   * - Monthly trade count (anti-December chop overtrading)
   * - Current consecutive losing streak (>= 5 triggers stop warning)
   * - Per-trade risk % violations vs market traffic light (Green 0.50%, Yellow 0.30%, Red 0.25%)
   */
  function evaluateRiskGuardrails(allTrades, accounts, dailyEntries) {
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const monthTrades = allTrades.filter((t) => (t.entryDate || t.exitDate || '').startsWith(thisMonth));
    const totalStarting = (accounts || []).reduce((s, a) => s + (parseFloat(a.startingBalance) || 0), 0);
    const totalClosedPnl = allTrades
      .filter((t) => t.status === 'Closed')
      .reduce((s, t) => s + (t.netPnl || 0), 0);
    const currentEquity = Math.max(1000, totalStarting + totalClosedPnl);

    // Current latest market light from newest Daily Entry
    const sortedDaily = (dailyEntries || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const latestRegime = (sortedDaily[0] && sortedDaily[0].marketRegime) || '';
    const currentLight = latestRegime.includes('🔴')
      ? 'RED'
      : latestRegime.includes('🟡')
      ? 'YELLOW'
      : latestRegime.includes('🟢')
      ? 'GREEN'
      : 'UNKNOWN';

    // Consecutive losing streak at the very end of closed trades
    const closedNewest = allTrades
      .filter((t) => t.status === 'Closed' && t.netPnl !== 0)
      .sort((a, b) => {
        const dA = a.exitDate || a.entryDate || '';
        const dB = b.exitDate || b.entryDate || '';
        if (dB !== dA) return dB.localeCompare(dA);
        return String(b.id || '').localeCompare(String(a.id || ''));
      });
    let currentLossStreak = 0;
    for (const t of closedNewest) {
      if (t.netPnl < 0) currentLossStreak++;
      else break;
    }

    // Check risk % violations this month
    const capForLight = (ctx) => {
      if (ctx.includes('🔴')) return 0.25;
      if (ctx.includes('🟡')) return 0.30;
      if (ctx.includes('🟢')) return 0.50;
      return currentLight === 'RED' ? 0.25 : currentLight === 'YELLOW' ? 0.30 : 0.50;
    };

    const riskViolations = [];
    for (const t of monthTrades) {
      const rm = getTradeRiskMetrics(t);
      if (rm.initialRisk && rm.initialRisk > 0) {
        const riskPct = Number(((rm.initialRisk / currentEquity) * 100).toFixed(2));
        const cap = capForLight(t.marketContext || '');
        if (riskPct > cap + 0.02) {
          riskViolations.push({ symbol: t.symbol, date: t.entryDate, riskPct, cap });
        }
      }
    }

    const alerts = [];
    if (currentLossStreak >= 5) {
      alerts.push({
        level: 'danger',
        text: `🛑 連續 ${currentLossStreak} 筆止損警報！立即停手冷靜，嚴防震盪市不斷多空反手「千刀萬剮」！`,
      });
    }
    if (riskViolations.length > 0) {
      const sample = riskViolations.slice(0, 3).map((v) => `${v.symbol}(${v.riskPct}% > ${v.cap}%)`).join('、');
      alerts.push({
        level: 'danger',
        text: `⚠️ 本月有 ${riskViolations.length} 筆交易超出紅黃綠燈單筆風險上限：${sample}`,
      });
    }
    if ((currentLight === 'RED' || currentLight === 'YELLOW') && monthTrades.length >= 25) {
      alerts.push({
        level: 'warn',
        text: `🟡 震盪／紅黃燈市況下本月已開倉 ${monthTrades.length} 筆，請警惕過度交易（防範 12 月連環細止損耗損本金）！`,
      });
    } else if (monthTrades.length >= 45) {
      alerts.push({
        level: 'warn',
        text: `⚠️ 本月開倉已達 ${monthTrades.length} 筆，請檢查是否夾雜「非計畫爛單 / 情緒單」。`,
      });
    }

    return {
      monthCount: monthTrades.length,
      currentLossStreak,
      currentLight,
      riskViolations,
      alerts,
    };
  }

  /**
   * Computes Bedtime Discipline (11:30 PM OCO / hard stop) correlation with daily P&L.
   */
  function computeBedtimeStats(trades, dailyEntries) {
    const entries = dailyEntries || [];
    const total = entries.length;
    const kept = entries.filter((d) => d.bedtimeDiscipline === true);
    const missed = entries.filter((d) => d.bedtimeDiscipline === false);

    const pnlByDate = {};
    for (const t of trades) {
      if (t.status !== 'Closed') continue;
      const d = t.exitDate || t.entryDate;
      if (!d) continue;
      pnlByDate[d] = (pnlByDate[d] || 0) + (t.netPnl || 0);
    }

    const keptPnl = kept.reduce((s, d) => s + (pnlByDate[d.date] || 0), 0);
    const missedPnl = missed.reduce((s, d) => s + (pnlByDate[d.date] || 0), 0);
    const trackedCount = kept.length + missed.length;

    return {
      total,
      trackedCount,
      keptCount: kept.length,
      missedCount: missed.length,
      keptPct: trackedCount > 0 ? Math.round((kept.length / trackedCount) * 100) : 0,
      keptPnl: Number(keptPnl.toFixed(2)),
      missedPnl: Number(missedPnl.toFixed(2)),
    };
  }

  function filterTrades(trades, { accountId = 'ALL', timeframe = 'ALL' } = {}) {
    const now = new Date();
    const ytdStart = `${now.getFullYear()}-01-01`;
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const d30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const d90 = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);

    return trades.filter((t) => {
      if (accountId !== 'ALL' && t.accountId !== accountId) return false;
      const refDate = t.exitDate || t.entryDate || '';
      if (timeframe === '30D' && refDate < d30) return false;
      if (timeframe === '90D' && refDate < d90) return false;
      if (timeframe === 'YTD' && refDate < ytdStart) return false;
      if (timeframe === 'MONTH' && refDate < monthStart) return false;
      return true;
    });
  }

  function computeSummary(trades) {
    const closed = trades.filter((t) => t.status === 'Closed');
    const open = trades.filter((t) => t.status === 'Open');

    const winners = closed.filter((t) => t.netPnl > 0);
    const losers = closed.filter((t) => t.netPnl < 0);
    const breakeven = closed.filter((t) => t.netPnl === 0);

    const netPnl = closed.reduce((s, t) => s + (t.netPnl || 0), 0);
    const totalCommissions = trades.reduce((s, t) => s + (t.commission || 0), 0);
    const winRate = closed.length > 0 ? (winners.length / closed.length) * 100 : 0;

    const grossWin = winners.reduce((s, t) => s + t.netPnl, 0);
    const grossLoss = Math.abs(losers.reduce((s, t) => s + t.netPnl, 0));

    const avgWin = winners.length > 0 ? grossWin / winners.length : 0;
    const avgLoss = losers.length > 0 ? grossLoss / losers.length : 0;
    const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0;
    const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : 0;
    const expectancy = closed.length > 0 ? netPnl / closed.length : 0;

    // R-Multiple metrics
    const rValues = closed
      .map((t) => getTradeRiskMetrics(t).rMultiple)
      .filter((r) => r !== null);
    const totalR = rValues.reduce((s, r) => s + r, 0);
    const avgR = rValues.length > 0 ? totalR / rValues.length : null;

    // Hold days
    const avgHoldWin =
      winners.length > 0 ? winners.reduce((s, t) => s + (t.holdDays || 0), 0) / winners.length : 0;
    const avgHoldLoss =
      losers.length > 0 ? losers.reduce((s, t) => s + (t.holdDays || 0), 0) / losers.length : 0;

    // Best / Worst / Most Traded
    let bestTrade = null;
    let worstTrade = null;
    const symCounts = {};
    for (const t of closed) {
      if (!bestTrade || t.netPnl > bestTrade.netPnl) bestTrade = t;
      if (!worstTrade || t.netPnl < worstTrade.netPnl) worstTrade = t;
    }
    for (const t of trades) {
      symCounts[t.symbol] = (symCounts[t.symbol] || 0) + 1;
    }
    let mostTraded = null;
    for (const [sym, cnt] of Object.entries(symCounts)) {
      if (!mostTraded || cnt > mostTraded.count) mostTraded = { symbol: sym, count: cnt };
    }

    const reviewedCount = trades.filter((t) => t.reviewed).length;
    const reviewedPct = trades.length > 0 ? (reviewedCount / trades.length) * 100 : 0;

    // Equity curve + Max Drawdown + Win/Loss Streaks (chronological closed trades)
    const chrono = closed.slice().sort((a, b) => (a.exitDate || a.entryDate).localeCompare(b.exitDate || b.entryDate));
    let cumPnl = 0;
    let cumR = 0;
    let peakPnl = 0;
    let maxDrawdown = 0;
    let curWinStreak = 0;
    let curLossStreak = 0;
    let maxWinStreak = 0;
    let maxLossStreak = 0;

    const equityCurve = chrono.map((t) => {
      const p = t.netPnl || 0;
      cumPnl += p;
      if (cumPnl > peakPnl) peakPnl = cumPnl;
      const dd = peakPnl - cumPnl;
      if (dd > maxDrawdown) maxDrawdown = dd;

      if (p > 0) {
        curWinStreak++;
        curLossStreak = 0;
        if (curWinStreak > maxWinStreak) maxWinStreak = curWinStreak;
      } else if (p < 0) {
        curLossStreak++;
        curWinStreak = 0;
        if (curLossStreak > maxLossStreak) maxLossStreak = curLossStreak;
      }

      const r = getTradeRiskMetrics(t).rMultiple || 0;
      cumR += r;
      return {
        date: t.exitDate || t.entryDate,
        symbol: t.symbol,
        tradePnl: p,
        cumPnl: Number(cumPnl.toFixed(2)),
        tradeR: r,
        cumR: Number(cumR.toFixed(2)),
      };
    });

    return {
      totalTrades: trades.length,
      closedCount: closed.length,
      openCount: open.length,
      winnersCount: winners.length,
      losersCount: losers.length,
      breakevenCount: breakeven.length,
      netPnl: Number(netPnl.toFixed(2)),
      totalCommissions: Number(totalCommissions.toFixed(2)),
      winRate: Number(winRate.toFixed(1)),
      avgWin: Number(avgWin.toFixed(2)),
      avgLoss: Number(avgLoss.toFixed(2)),
      payoffRatio: Number(payoffRatio.toFixed(2)),
      profitFactor: Number.isFinite(profitFactor) ? Number(profitFactor.toFixed(2)) : profitFactor,
      expectancy: Number(expectancy.toFixed(2)),
      maxDrawdown: Number(maxDrawdown.toFixed(2)),
      maxWinStreak,
      maxLossStreak,
      totalR: Number(totalR.toFixed(2)),
      avgR: avgR !== null ? Number(avgR.toFixed(2)) : null,
      rSampleCount: rValues.length,
      avgHoldWin: Number(avgHoldWin.toFixed(1)),
      avgHoldLoss: Number(avgHoldLoss.toFixed(1)),
      bestTrade,
      worstTrade,
      mostTraded,
      reviewedCount,
      reviewedPct: Number(reviewedPct.toFixed(0)),
      equityCurve,
    };
  }

  function groupBreakdown(trades, keyFn, labelFn) {
    const map = {};
    const closed = trades.filter((t) => t.status === 'Closed');
    for (const t of closed) {
      const keys = keyFn(t);
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        if (!k) continue;
        if (!map[k]) {
          map[k] = { key: k, label: labelFn ? labelFn(k) : k, trades: 0, wins: 0, netPnl: 0, totalR: 0 };
        }
        map[k].trades += 1;
        if (t.netPnl > 0) map[k].wins += 1;
        map[k].netPnl += t.netPnl || 0;
        map[k].totalR += getTradeRiskMetrics(t).rMultiple || 0;
      }
    }
    return Object.values(map)
      .map((item) => ({
        ...item,
        winRate: item.trades > 0 ? Number(((item.wins / item.trades) * 100).toFixed(1)) : 0,
        netPnl: Number(item.netPnl.toFixed(2)),
        totalR: Number(item.totalR.toFixed(2)),
      }))
      .sort((a, b) => b.netPnl - a.netPnl);
  }

  function getMonthlyCalendarData(trades, year, monthIndex) {
    // monthIndex: 0-11
    const prefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const byDay = {};
    for (const t of trades) {
      if (t.status !== 'Closed') continue;
      const d = t.exitDate || t.entryDate;
      if (!d || !d.startsWith(prefix)) continue;
      const dayNum = parseInt(d.slice(8, 10), 10);
      if (!byDay[dayNum]) byDay[dayNum] = { pnl: 0, count: 0 };
      byDay[dayNum].pnl += t.netPnl || 0;
      byDay[dayNum].count += 1;
    }
    return byDay;
  }

  function formatMoney(val, showSign = false) {
    if (val === null || val === undefined || isNaN(val)) return '—';
    const abs = Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (val < 0) return `-$${abs}`;
    if (val > 0 && showSign) return `+$${abs}`;
    return `$${abs}`;
  }

  function formatR(val, showSign = true) {
    if (val === null || val === undefined || isNaN(val)) return '—';
    const sign = val > 0 && showSign ? '+' : '';
    return `${sign}${val.toFixed(2)}R`;
  }

  return {
    getTradeRiskMetrics,
    simulateExitStrategies,
    evaluateRiskGuardrails,
    computeBedtimeStats,
    filterTrades,
    computeSummary,
    groupBreakdown,
    getMonthlyCalendarData,
    formatMoney,
    formatR,
  };
})();
