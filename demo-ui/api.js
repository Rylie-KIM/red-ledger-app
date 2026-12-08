// RedMule workspace API client. GET helpers return null on failure so static mode keeps working;
// POST helpers throw an Error carrying the server's detail message (plus status / retryAfter).
(function () {
  const BASE = window.REDMULE_API_BASE || location.origin;
  // Demo auth only: the workspace key is a local demo value, not a secret.
  const DEFAULT_KEY = 'ws_demo_keane_payments';
  const TIMEOUT_MS = 8000;
  const HEALTH_TIMEOUT_MS = 2000;
  const key = () => {
    try { return localStorage.getItem('redmule_key') || DEFAULT_KEY; } catch { return DEFAULT_KEY; }
  };
  const headers = (json) => {
    const h = { 'X-API-Key': key() };
    if (json) h['Content-Type'] = 'application/json';
    return h;
  };
  const canFetch = () => /^https?:$/.test(location.protocol);

  async function timedFetch(url, opts, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      return await fetch(url, { ...opts, signal: ctl.signal });
    } catch (e) {
      if (ctl.signal.aborted) {
        const err = new Error('timed out after ' + Math.round(ms / 1000) + 's');
        err.timeout = true;
        throw err;
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  let availablePromise = null;
  let lastHealth = null;

  async function health() {
    if (!canFetch()) return null;
    try {
      const r = await timedFetch(BASE + '/api/health', { cache: 'no-store' }, HEALTH_TIMEOUT_MS);
      if (!r.ok) return null;
      const j = await r.json();
      lastHealth = j;
      return j;
    } catch {
      return null;
    }
  }

  function available() {
    if (!availablePromise) availablePromise = health().then((j) => !!(j && j.ok === true));
    return availablePromise;
  }

  async function get(path) {
    if (!canFetch()) return null;
    try {
      const r = await timedFetch(BASE + path, { cache: 'no-store', headers: headers(false) }, TIMEOUT_MS);
      if (!r.ok) return null;
      return await r.json();
    } catch {
      return null;
    }
  }

  function detailOf(j, status) {
    const d = j && j.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d)) return d.map((e) => (e && (e.msg || JSON.stringify(e))) || String(e)).join('; ');
    if (d && typeof d.detail === 'string') return d.detail;
    if (d && Array.isArray(d.errors)) {
      const known = Array.isArray(d.known_fields) ? ' (known fields: ' + d.known_fields.join(', ') + ')' : '';
      return d.errors.map(String).join('; ') + known;
    }
    if (d) return JSON.stringify(d);
    return 'Request failed (HTTP ' + status + ')';
  }

  function retryAfterOf(j, r) {
    const cands = [j && j.retry_after, j && j.detail && j.detail.retry_after, r.headers.get('Retry-After')];
    for (const c of cands) {
      const n = Number(c);
      if (c != null && c !== '' && isFinite(n)) return Math.max(0, Math.ceil(n));
    }
    return null;
  }

  async function post(path, body, ms) {
    let r;
    try {
      r = await timedFetch(BASE + path, { method: 'POST', headers: headers(true), body: JSON.stringify(body ?? {}) }, ms || TIMEOUT_MS);
    } catch (e) {
      if (e && e.timeout) {
        const err = new Error('No response ' + e.message + '; the server may still finish the request.');
        err.timeout = true;
        throw err;
      }
      throw new Error('Workspace API unreachable at ' + BASE + ' (start the backend: make dev)');
    }
    let j = null;
    try { j = await r.json(); } catch { j = null; }
    if (!r.ok) {
      const err = new Error((r.status ? r.status + ': ' : '') + detailOf(j, r.status));
      err.status = r.status;
      err.detail = detailOf(j, r.status);
      err.retryAfter = retryAfterOf(j, r);
      throw err;
    }
    return j;
  }

  window.RedMuleAPI = {
    base: BASE,
    timeoutMs: TIMEOUT_MS,
    available,
    health,
    lastHealth: () => lastHealth,
    get,
    post,
    postLong: (path, body) => post(path, body, 90000),
    summary: () => get('/api/summary'),
    devnetLatest: () => get('/api/devnet/latest'),
    runs: () => get('/api/runs'),
    run: (id) => get('/api/runs/' + encodeURIComponent(id)),
    coverageLatest: () => get('/api/coverage/latest'),
    insightsLatest: () => get('/api/insights/latest'),
    datasets: () => get('/api/datasets'),
    models: () => get('/api/models'),
    getSchemaMap: () => get('/api/schema/map'),
    generate: (body) => post('/api/train/generate', body),
    train: (body) => post('/api/models/train', body),
    examRun: (body) => post('/api/exam/run', body),
    schemaMap: (mapping) => post('/api/schema/map', { mapping }),
  };
})();
