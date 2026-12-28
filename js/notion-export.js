/* ==========================================================================
   NOTION EXPORT ENGINE (Database CSV + Rich Markdown Page Export)
   ========================================================================== */
window.TJ = window.TJ || {};

window.TJ.NotionExport = (function () {
  function csvEscape(v) {
    if (v === null || v === undefined) return '';
    const s = String(v);
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function getStrategyName(strategyId) {
    const st = window.TJ.Store.get();
    const found = st.strategies.find((s) => s.id === strategyId);
    return found ? found.name : '';
  }

  function getAccountName(accountId) {
    const st = window.TJ.Store.get();
    const found = st.accounts.find((a) => a.id === accountId);
    return found ? found.name : accountId;
  }

  /**
   * Generates a Notion Database-ready UTF-8 CSV (with BOM for Excel/Notion).
   * Multi-select tags are comma-separated as Notion expects.
   */
  function buildNotionCSV(trades) {
    const headers = [
      'Name',
      'Ticker',
      'Account',
      'Status',
      'Side',
      'Entry Date',
      'Exit Date',
      'Hold Days',
      'Shares',
      'Avg Entry',
      'Avg Exit',
      'Partial Exits (TP1-3)',
      'Initial Stop',
      'Initial Risk ($)',
      'R-Multiple',
      'Gross P&L',
      'Commission',
      'Net P&L',
      'Return %',
      'Strategy',
      'Tags',
      'Market Context',
      'Reviewed',
      'Execution Legs',
      'TradingView',
      'Notes',
    ];

    const lines = [headers.map(csvEscape).join(',')];

    for (const t of trades) {
      const rm = window.TJ.Analytics.getTradeRiskMetrics(t);
      const title = `${t.symbol} ${t.side} (${t.entryDate})`;
      const tpsText = (t.partialExits || [])
        .map((p, idx) => `${p.label || 'TP' + (idx + 1)}${p.date ? '(' + p.date + ')' : ''}: ${p.shares ? p.shares + 'sh@' : ''}${p.price ? '$' + p.price : ''}${p.note ? ' [' + p.note + ']' : ''}`)
        .join(' | ');
      const legsText = (t.executions || [])
        .map((l) => `${l.date} ${l.action} ${l.quantity}@$${l.price}`)
        .join(' | ');
      const notesCombined = [
        t.notesBefore ? `[Before] ${t.notesBefore}` : '',
        t.notesDuring ? `[During] ${t.notesDuring}` : '',
        t.notesAfter ? `[After] ${t.notesAfter}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const row = [
        title,
        t.symbol,
        getAccountName(t.accountId),
        t.status,
        t.side,
        t.entryDate,
        t.exitDate || '',
        t.holdDays ?? '',
        t.shares,
        t.avgEntryPrice,
        t.avgExitPrice ?? '',
        tpsText,
        t.initialStopLoss ?? '',
        rm.initialRisk ?? '',
        rm.rMultiple !== null ? rm.rMultiple : '',
        t.grossPnl,
        t.commission,
        t.netPnl,
        t.returnPct,
        getStrategyName(t.strategyId),
        (t.tags || []).join(', '),
        t.marketContext || '',
        t.reviewed ? 'Yes' : 'No',
        legsText,
        t.tradingViewUrl || '',
        notesCombined,
      ];
      lines.push(row.map(csvEscape).join(','));
    }

    return '\uFEFF' + lines.join('\r\n');
  }

  /**
   * Generates a clean Notion-pasteable Markdown page for a single trade.
   */
  function buildTradeMarkdown(t) {
    const rm = window.TJ.Analytics.getTradeRiskMetrics(t);
    const fmt = window.TJ.Analytics.formatMoney;
    const strat = getStrategyName(t.strategyId) || 'Unassigned';
    const tagsStr = (t.tags || []).length ? t.tags.map((x) => `\`${x}\``).join(' ') : 'None';

    let md = `# ${t.symbol} — ${t.side} Trade Review (${t.entryDate})\n\n`;
    md += `| Property | Value |\n| :--- | :--- |\n`;
    md += `| **Account** | ${getAccountName(t.accountId)} |\n`;
    md += `| **Status** | ${t.status} (${t.holdDays}d hold) |\n`;
    md += `| **Strategy / Playbook** | ${strat} |\n`;
    md += `| **Avg Entry / Exit** | $${t.avgEntryPrice} → ${t.avgExitPrice ? '$' + t.avgExitPrice : 'Open'} (${t.shares} shs) |\n`;
    md += `| **Initial Stop / 1R Risk** | ${t.initialStopLoss ? '$' + t.initialStopLoss : '—'} / ${rm.initialRisk ? fmt(rm.initialRisk) : '—'} |\n`;
    md += `| **Net P&L / R-Multiple** | **${fmt(t.netPnl, true)}** (${t.returnPct >= 0 ? '+' : ''}${t.returnPct}%) · **${window.TJ.Analytics.formatR(rm.rMultiple)}** |\n`;
    md += `| **Market Context** | ${t.marketContext || '—'} |\n`;
    md += `| **Tags** | ${tagsStr} |\n`;
    if (t.tradingViewUrl) {
      md += `| **Chart** | [Open in TradingView](${t.tradingViewUrl}) |\n`;
    }

    if (t.partialExits && t.partialExits.length > 0) {
      md += `\n## Partial Take-Profits (分批止盈紀錄)\n\n`;
      md += `| Stage | Date | Shares | Price | Note |\n| :--- | :--- | ---: | ---: | :--- |\n`;
      for (let i = 0; i < t.partialExits.length; i++) {
        const p = t.partialExits[i];
        md += `| ${p.label || 'TP' + (i + 1)} | ${p.date || '—'} | ${p.shares ?? '—'} | ${p.price ? '$' + p.price : '—'} | ${p.note || '—'} |\n`;
      }
    }

    if (t.executions && t.executions.length > 0) {
      md += `\n## Execution Timeline (IBKR Fills)\n\n`;
      md += `| Date/Time | Action | Shares | Price | Comm |\n| :--- | :--- | ---: | ---: | ---: |\n`;
      for (const l of t.executions) {
        md += `| ${l.dateTime || l.date} | ${l.action} | ${l.quantity} | $${l.price} | $${l.commission || 0} |\n`;
      }
    }

    md += `\n## Trade Reflection\n\n`;
    md += `### Before Entry (Setup & Plan)\n${t.notesBefore || '_No notes._'}\n\n`;
    md += `### During Trade (Management & Partials)\n${t.notesDuring || '_No notes._'}\n\n`;
    md += `### After Trade (Lessons & Improvements)\n${t.notesAfter || '_No notes._'}\n`;

    return md;
  }

  function buildAnalysisMarkdown(a) {
    return `# ${a.title}\n\n- **Date:** ${a.date}\n- **Market Bias:** ${a.marketBias}\n- **Focus Leaders:** ${a.leaders}\n\n## Weekly Notes & Game Plan\n\n${a.content}\n`;
  }

  function downloadFile(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return {
    buildNotionCSV,
    buildTradeMarkdown,
    buildAnalysisMarkdown,
    downloadFile,
  };
})();
