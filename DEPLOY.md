# Putting RedMule live

Three things, each done once from a browser. No laptop terminal needed.

## 0. Merge the pull request first

All three steps read from `main`. Merge https://github.com/Rylie-KIM/red-ledger-app/pull/2 (green **Merge** button at the bottom; mark it ready for review first if GitHub asks).

## 1. Website → Cloudflare Worker

Live at https://redmule.euanb08.workers.dev: the Cloudflare Worker `redmule` serves `demo-ui/` (see `wrangler.jsonc`),
including `/llms.txt` and `/.well-known/mcp.json` so agents can find the MCP. The **Deploy website** workflow deploys it
from this repo on every push to `main`. One-time setup:

1. Cloudflare → avatar (top right) → **My Profile** → **API Tokens** → **Create Token** → **Edit Cloudflare Workers** →
   **Use template**. Under Account Resources pick your account, under Zone Resources pick **All zones**, then
   **Continue to summary** → **Create Token**. Copy it.
2. Cloudflare → **Workers & Pages**: copy the **Account ID** shown on the right.
3. GitHub → this repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
   `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID` (the ID).
4. **Actions** → **Deploy website** → **Run workflow**.
5. In the Worker's **Settings** → **Builds**, click **Disable builds**. It was connected to a one-off copy of this repo
   (`euanbrown08/red-ledger-app`), which never updates.

## 2. Exam server → Render (~5 min, free)

1. Open https://render.com/deploy?repo=https://github.com/Rylie-KIM/red-ledger-app and sign in with GitHub.
2. Click **Apply**. Render reads `render.yaml`, builds, and starts the server.
3. When it's live, copy its URL (e.g. `https://redmule-exam.onrender.com`). Check that `<url>/health` returns `{"ok":true}`.
4. Under the service's **Environment** tab, copy `REDMULE_API_KEYS`. That's the API key testers use.

Testers point the MCP at it:

    claude mcp add redmule -e REDMULE_API_KEY=<key> -- npx -y redmule-mcp

(`redmule-mcp` uses https://redmule-exam.onrender.com by default; set `REDMULE_EXAM_URL` to point elsewhere.)

## 3. MCP → npm + MCP registry (~5 min)

1. On https://www.npmjs.com, sign in (or sign up), then go to avatar → **Access Tokens** → **Generate New Token** →
   **Granular**. Give it read and write access to packages, and turn on "bypass 2FA" if offered.
2. On GitHub, open the repo's **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
   Name it `NPM_TOKEN` and paste the token.
3. Go to **Actions** → **Publish MCP** → **Run workflow**. It publishes `redmule-mcp` to npm, then registers
   `io.github.Rylie-KIM/redmule` in the MCP registry (no extra login: it uses GitHub's OIDC).

After that, anyone can run `claude mcp add redmule -- npx -y redmule-mcp`, and the server is listed in the
MCP registry.
