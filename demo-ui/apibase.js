// Where the RedMule workspace API lives. Locally (make dev) the API serves this page itself;
// on the public site (Cloudflare Worker, static only) the API is the separate Render service.
window.REDMULE_API_BASE = /\.workers\.dev$/.test(location.hostname) ? 'https://redmule-api.onrender.com' : location.origin;
