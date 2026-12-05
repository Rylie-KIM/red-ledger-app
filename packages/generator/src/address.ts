// Simulated Solana-style identifiers.
//
// In `execute: "none"` mode wallets are random 32-byte values rendered as base58, exactly like
// public keys, but there is no private key anywhere. When the LiteSVM runner is wired in, it will
// generate in-memory keypairs instead (never written to disk, README section 15).

import type { Rng } from "./rng";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let n = 0n;
  for (const b of bytes) n = (n << 8n) + BigInt(b);
  let out = "";
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  return "1".repeat(zeros) + out;
}

export function randomAddress(rng: Rng): string {
  return base58Encode(rng.bytes(32));
}

export function randomSignature(rng: Rng): string {
  return base58Encode(rng.bytes(64));
}

/**
 * Lookalike address for address poisoning: shares the first and last `keep` characters with the
 * target. On a real runtime this would be found by grinding keypairs (README 8.2); in simulation
 * we construct the string directly.
 */
export function lookalikeAddress(target: string, rng: Rng, keep = 3): string {
  const middleLen = target.length - keep * 2;
  let middle = "";
  for (let i = 0; i < middleLen; i++) middle += ALPHABET[Math.floor(rng.next() * 58)];
  return target.slice(0, keep) + middle + target.slice(target.length - keep);
}

export function isBase58Address(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}
