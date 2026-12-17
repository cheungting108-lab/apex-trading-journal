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
    filterTrades,
    computeSummary,
    groupBreakdown,
    getMonthlyCalendarData,
    formatMoney,
    formatR,
  };
})();
