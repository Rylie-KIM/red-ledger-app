// RedMule workspace API client. GET helpers return null on failure so static mode keeps working;
// POST helpers throw an Error carrying the server's detail message.
(function () {
  const BASE = location.origin;
  // Demo auth only: the workspace key is a local demo value, not a secret.
  const DEFAULT_KEY = 'ws_demo_keane_payments';
  const key = () => {
    try { return localStorage.getItem('redmule_key') || DEFAULT_KEY; } catch { return DEFAULT_KEY; }
  };
  const headers = (json) => {
    const h = { 'X-API-Key': key() };
    if (json) h['Content-Type'] = 'application/json';
    return h;
  };
  const canFetch = () => /^https?:$/.test(location.protocol);

  let availablePromise = null;
  let lastHealth = null;

  function available() {
    if (!availablePromise) {
      availablePromise = (async () => {
        if (!canFetch()) return false;
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 1500);
        try {
          const r = await fetch(BASE + '/api/health', { cache: 'no-store', signal: ctl.signal });
          if (!r.ok) return false;
          const j = await r.json();
          lastHealth = j;
          return !!(j && j.ok === true);
        } catch {
          return false;
        } finally {
          clearTimeout(timer);
        }
      })();
    }
    return availablePromise;
  }

  async function health() {
    if (!canFetch()) return null;
    try {
      const r = await fetch(BASE + '/api/health', { cache: 'no-store' });
      if (!r.ok) return null;
      lastHealth = await r.json();
      return lastHealth;
    } catch {
      return null;
    }
  }

  async function get(path) {
    if (!canFetch()) return null;
    try {
      const r = await fetch(BASE + path, { cache: 'no-store', headers: headers(false) });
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
    if (d && Array.isArray(d.errors)) {
      const known = Array.isArray(d.known_fields) ? ' (known fields: ' + d.known_fields.join(', ') + ')' : '';
      return d.errors.map(String).join('; ') + known;
    }
    if (d) return JSON.stringify(d);
    return 'Request failed (HTTP ' + status + ')';
  }

  async function post(path, body) {
    let r;
    try {
      r = await fetch(BASE + path, { method: 'POST', headers: headers(true), body: JSON.stringify(body ?? {}) });
    } catch (e) {
      throw new Error('Workspace API unreachable at ' + BASE + ' (start the backend: make dev)');
    }
    let j = null;
    try { j = await r.json(); } catch { j = null; }
    if (!r.ok) {
      const err = new Error((r.status ? r.status + ': ' : '') + detailOf(j, r.status));
      err.status = r.status;
      throw err;
    }
    return j;
  }

  window.RedMuleAPI = {
    base: BASE,
    available,
    health,
    lastHealth: () => lastHealth,
    get,
    post,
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
