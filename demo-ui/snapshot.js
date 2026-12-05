// When no workspace API is reachable (the deployed site), answer GET /api/* from snapshot.json. Read-only.
(function () {
  const real = window.fetch.bind(window);
  let snap = null;
  const load = () => snap || (snap = real('snapshot.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async function (input, opts) {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return real(input, opts);
    let res = null, error = null;
    try { res = await real(input, opts); if (res.status !== 404) return res; } catch (e) { error = e; }
    const s = await load();
    if (!s) { if (res) return res; throw error; }
    window.__snapshot = s.exported_at;
    document.documentElement.classList.add('snapshot');
    if (opts && opts.method && opts.method !== 'GET') return json({ detail: 'This is a read-only snapshot. Run the app locally to start new exams.' }, 405);
    const body = s.routes[url.pathname];
    return body === undefined ? json({ detail: 'Not in the snapshot' }, 404) : json(body, 200);
  };
  addEventListener('DOMContentLoaded', () => setTimeout(() => {
    const note = document.getElementById('snapNote');
    if (!note || !window.__snapshot) return;
    note.textContent = 'Saved results · exported ' + new Date(window.__snapshot).toLocaleString() + ' · read-only';
    note.hidden = false;
  }, 2500));
})();
