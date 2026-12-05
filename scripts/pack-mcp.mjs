// Builds the publishable npm package `redmule-mcp` into packages/mcp-server/npm/.
//   node scripts/pack-mcp.mjs && (cd packages/mcp-server/npm && npm publish --access public)
// The bundle is self-contained (no runtime dependencies), so `npx -y redmule-mcp` just works.
import { execSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const pkgDir = join(root, "packages/mcp-server");
const out = join(pkgDir, "npm");
const server = JSON.parse(readFileSync(join(root, "server.json"), "utf8"));

execSync("pnpm build", { cwd: pkgDir, stdio: "inherit" });
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(join(pkgDir, "dist/index.js"), join(out, "index.js"));
writeFileSync(
  join(out, "package.json"),
  JSON.stringify(
    {
      name: "redmule-mcp",
      version: server.version,
      description: server.description,
      mcpName: server.name,
      type: "module",
      bin: { "redmule-mcp": "index.js" },
      files: ["index.js", "README.md", "LICENSE"],
      engines: { node: ">=20" },
      keywords: ["mcp", "model-context-protocol", "solana", "fraud-detection", "aml", "security"],
      repository: { type: "git", url: "git+https://github.com/Rylie-KIM/red-ledger-app.git" },
      homepage: server.websiteUrl,
      license: "MIT",
    },
    null,
    2,
  ) + "\n",
);
writeFileSync(
  join(out, "README.md"),
  `# redmule-mcp

${server.description}

\`\`\`bash
claude mcp add redmule -e REDMULE_API_KEY=<key> -- npx -y redmule-mcp
\`\`\`

Then ask your agent: "Connect our fraud detector to RedMule and run the exam." It calls \`connect_detector\`, writes an adapter for your detector, validates it, runs the hidden exam and generates training data for the fraud types it missed.

Docs: ${server.websiteUrl} · Source: ${server.repository.url}
`,
);
copyFileSync(join(root, "LICENSE"), join(out, "LICENSE"));
console.log(`Packed redmule-mcp@${server.version} into ${out}`);
