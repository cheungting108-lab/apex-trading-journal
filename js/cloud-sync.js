/* ==========================================================================
   GITHUB PRIVATE GIST CLOUD SYNC ENGINE (PC <-> Mobile Sync, $0/month)
   ========================================================================== */
window.TJ = window.TJ || {};

window.TJ.CloudSync = (function () {
  const CFG_KEY = 'apex_cloud_sync_cfg_v1';
  const GIST_FILENAME = 'apex-trading-journal-data.json';

  let syncTimer = null;
  let status = 'idle'; // 'idle' | 'syncing' | 'synced' | 'error'
  let lastError = '';
  let onStatusChangeCb = null;

  function loadConfig() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      if (!raw) return { token: '', gistId: '', autoSync: true, lastSyncedAt: '' };
      return Object.assign({ token: '', gistId: '', autoSync: true, lastSyncedAt: '' }, JSON.parse(raw));
    } catch {
      return { token: '', gistId: '', autoSync: true, lastSyncedAt: '' };
    }
  }

  function saveConfig(cfg) {
    localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
    emitStatus();
  }

  function isConfigured() {
    const c = loadConfig();
    return Boolean(c.token && c.gistId);
  }

  function setStatus(nextStatus, errMsg = '') {
    status = nextStatus;
    lastError = errMsg;
    emitStatus();
  }

  function emitStatus() {
    if (typeof onStatusChangeCb === 'function') {
      onStatusChangeCb({ status, lastError, config: loadConfig() });
    }
  }

  function onStatusChange(cb) {
    onStatusChangeCb = cb;
    emitStatus();
  }

  function authHeaders(token) {
    return {
      Authorization: `Bearer ${token.trim()}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    };
  }

  /**
   * Creates a brand-new SECRET (private) Gist with current journal data.
   */
  async function createPrivateGist(token) {
    if (!token || !token.trim()) {
      throw new Error('請先貼上 GitHub Personal Access Token（需勾選 gist 權限）。');
    }
    setStatus('syncing');
    try {
      window.TJ.Store.touchUpdatedAt();
      // Compact JSON saves ~55% bandwidth and avoids GitHub Gist 1MB truncation
      const content = JSON.stringify(window.TJ.Store.get());
      const resp = await fetch('https://api.github.com/gists', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          description: 'APEX 美股交易日誌 — 私人雲端同步資料庫 (自動管理，請勿公開)',
          public: false,
          files: {
            [GIST_FILENAME]: { content },
          },
        }),
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.message || `GitHub API 錯誤 (${resp.status})`);
      }
      const gist = await resp.json();
      const cfg = loadConfig();
      cfg.token = token.trim();
      cfg.gistId = gist.id;
      cfg.lastSyncedAt = new Date().toISOString();
      saveConfig(cfg);
      setStatus('synced');
      return gist.id;
    } catch (e) {
      setStatus('error', e.message);
      throw e;
    }
  }

  /**
   * Pushes local store state to the configured Private Gist.
   */
  async function pushToCloud(silent = false) {
    const cfg = loadConfig();
    if (!cfg.token || !cfg.gistId) {
      if (!silent) throw new Error('尚未設定 GitHub Token 或 Gist ID。');
      return false;
    }
    setStatus('syncing');
    try {
      window.TJ.Store.touchUpdatedAt();
      // Compact JSON saves ~55% bandwidth and avoids GitHub Gist 1MB truncation
      const content = JSON.stringify(window.TJ.Store.get());
      const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId.trim())}`, {
        method: 'PATCH',
        headers: authHeaders(cfg.token),
        body: JSON.stringify({
          files: {
            [GIST_FILENAME]: { content },
          },
        }),
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.message || `上傳失敗 (${resp.status})`);
      }
      cfg.lastSyncedAt = new Date().toISOString();
      saveConfig(cfg);
      setStatus('synced');
      return true;
    } catch (e) {
      setStatus('error', e.message);
      if (!silent) throw e;
      return false;
    }
  }

  /**
   * Pulls journal JSON from the configured Private Gist.
   * If force=false, only overwrites local when cloud updatedAt > local updatedAt.
   */
  async function pullFromCloud({ force = false, silent = false } = {}) {
    const cfg = loadConfig();
    if (!cfg.token || !cfg.gistId) {
      if (!silent) throw new Error('尚未設定 GitHub Token 或 Gist ID。');
      return { updated: false };
    }
    setStatus('syncing');
    try {
      const url = `https://api.github.com/gists/${encodeURIComponent(cfg.gistId.trim())}?t=${Date.now()}`;
      const resp = await fetch(url, {
        method: 'GET',
        headers: authHeaders(cfg.token),
        cache: 'no-store',
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.message || `拉取失敗 (${resp.status})`);
      }
      const gist = await resp.json();
      const fileObj = gist.files && gist.files[GIST_FILENAME];
      if (!fileObj || !fileObj.content) {
        throw new Error(`喺 Gist 入面搵唔到 ${GIST_FILENAME}。`);
      }

      let rawContent = fileObj.content;
      if (fileObj.truncated && fileObj.raw_url) {
        const rawResp = await fetch(`${fileObj.raw_url}?t=${Date.now()}`, { cache: 'no-store' });
        rawContent = await rawResp.text();
      }

      const cloudState = JSON.parse(rawContent);
      const localState = window.TJ.Store.get();
      const cloudJsonTs = cloudState.updatedAt ? new Date(cloudState.updatedAt).getTime() : 0;
      const gistTs = gist.updated_at ? new Date(gist.updated_at).getTime() : 0;
      const cloudTs = Math.max(cloudJsonTs, gistTs);
      const localTs = localState.updatedAt ? new Date(localState.updatedAt).getTime() : 0;

      if (force || cloudTs > localTs) {
        window.TJ.Store.importBackupJSON(rawContent, { fromCloud: true });
        if (cloudTs > 0) {
          window.TJ.Store.touchUpdatedAt(new Date(cloudTs).toISOString());
        }
        cfg.lastSyncedAt = new Date().toISOString();
        saveConfig(cfg);
        setStatus('synced');
        return { updated: true, cloudTs, localTs };
      }

      cfg.lastSyncedAt = new Date().toISOString();
      saveConfig(cfg);
      setStatus('synced');
      return { updated: false, cloudTs, localTs };
    } catch (e) {
      setStatus('error', e.message);
      if (!silent) throw e;
      return { updated: false, error: e.message };
    }
  }

  /**
   * Debounced auto-push triggered after any local save.
   */
  function scheduleAutoPush() {
    const cfg = loadConfig();
    if (!cfg.autoSync || !cfg.token || !cfg.gistId) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      pushToCloud(true);
    }, 1500);
  }

  /**
   * One-line pairing code for quick phone setup (copy on PC -> paste on phone).
   */
  function buildPairingCode() {
    const cfg = loadConfig();
    if (!cfg.token || !cfg.gistId) {
      throw new Error('請先設定並完成首次雲端同步。');
    }
    const payload = JSON.stringify({ t: cfg.token, g: cfg.gistId });
    return 'APEXSYNC:' + btoa(unescape(encodeURIComponent(payload)));
  }

  function applyPairingCode(code) {
    const clean = String(code || '').trim();
    if (!clean.startsWith('APEXSYNC:')) {
      throw new Error('無效嘅配對碼（必須以 APEXSYNC: 開頭）。');
    }
    const decoded = decodeURIComponent(escape(atob(clean.slice('APEXSYNC:'.length))));
    const parsed = JSON.parse(decoded);
    if (!parsed.t || !parsed.g) {
      throw new Error('配對碼內容不完整。');
    }
    const cfg = loadConfig();
    cfg.token = parsed.t;
    cfg.gistId = parsed.g;
    cfg.autoSync = true;
    saveConfig(cfg);
    return cfg;
  }

  function clearConfig() {
    localStorage.removeItem(CFG_KEY);
    setStatus('idle');
  }

  return {
    loadConfig,
    saveConfig,
    isConfigured,
    createPrivateGist,
    pushToCloud,
    pullFromCloud,
    scheduleAutoPush,
    buildPairingCode,
    applyPairingCode,
    clearConfig,
    onStatusChange,
  };
})();
