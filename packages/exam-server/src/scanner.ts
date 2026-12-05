// Cheat scanner (README 11.2): pattern-matches submitted detector source for hard-coded test artefacts.
// An LLM review pass is a stretch goal.

import type { CheatFinding } from "@redmule/shared";

export type PracticeRegistry = {
  mints: Set<string>;
  wallets: Set<string>;
  amounts: Set<string>;
  timestamps: Set<string>;
  genesisHashes: Set<string>;
};

export function emptyRegistry(): PracticeRegistry {
  return { mints: new Set(), wallets: new Set(), amounts: new Set(), timestamps: new Set(), genesisHashes: new Set() };
}

/** Well-known program ids and sysvars that legitimately appear in Solana code. */
const ALLOWED_ADDRESSES = new Set([
  "11111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  "ComputeBudget111111111111111111111111111111",
  "SysvarRent111111111111111111111111111111111",
  "SysvarC1ock11111111111111111111111111111111",
]);

const BASE58 = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g;
const DECIMAL = /\b\d+\.\d{4,}\b/g;
const UNIX_TS = /\b1[6-9]\d{8}\b/g;

export function scanFiles(files: { path: string; content: string }[], reg: PracticeRegistry): CheatFinding[] {
  const findings: CheatFinding[] = [];
  for (const file of files) {
    const lines = file.content.split(/\r?\n/);
    lines.forEach((line, i) => {
      const at = (finding: string) => findings.push({ path: file.path, line: i + 1, finding });
      if (/scenario_/.test(line)) at('references RedMule scenario ids ("scenario_")');
      for (const m of line.match(BASE58) ?? []) {
        if (ALLOWED_ADDRESSES.has(m)) continue;
        if (reg.mints.has(m)) at(`hard-coded practice mint ${short(m)}`);
        else if (reg.wallets.has(m)) at(`hard-coded practice wallet ${short(m)}`);
        else if (reg.genesisHashes.has(m)) at(`hard-coded local validator genesis hash ${short(m)}`);
        else if (m.length >= 43 && /[a-z]/.test(m) && /[A-Z]/.test(m) && /\d/.test(m)) at(`hard-coded base58 address ${short(m)}: detectors shouldn't key on specific wallets`);
      }
      for (const m of line.match(DECIMAL) ?? []) if (reg.amounts.has(normAmount(m))) at(`exact practice amount ${m}`);
      for (const m of line.match(UNIX_TS) ?? []) if (reg.timestamps.has(m)) at(`exact practice timestamp ${m}`);
    });
  }
  return findings;
}

export function normAmount(s: string | number): string {
  return String(Math.round(Number(s) * 1e6) / 1e6);
}

function short(a: string): string {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}
