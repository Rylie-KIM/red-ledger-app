// Streaming release: transactions are released in time order, chunk k+1 only after predictions for
// chunk k. Chunk boundaries are transaction-count quantiles over the exam window; wallet history from
// before the window is released in chunk 0.

import { computeWalletFeatures } from "@redmule/generator";
import type { CashoutType, Dataset, KycStatus, TransactionRow, WalletFeaturesRow } from "@redmule/shared";

export function chunkBoundaries(transactions: TransactionRow[], windowStart: number, n: number): number[] {
  const inWindow = transactions.filter((t) => t.timestamp >= windowStart).map((t) => t.timestamp).sort((a, b) => a - b);
  const last = inWindow.length ? inWindow[inWindow.length - 1] : windowStart;
  const ends: number[] = [];
  for (let k = 1; k <= n; k++) {
    const idx = Math.min(inWindow.length - 1, Math.ceil((k / n) * inWindow.length) - 1);
    ends.push(k === n ? last : Math.max(inWindow[Math.max(0, idx)] ?? windowStart, ends[ends.length - 1] ?? -Infinity));
  }
  return ends;
}

export function chunkTransactions(transactions: TransactionRow[], ends: number[], k: number): TransactionRow[] {
  const lo = k === 0 ? -Infinity : ends[k - 1];
  const hi = ends[k];
  return transactions.filter((t) => t.timestamp > lo && t.timestamp <= hi);
}

export function cumulativeFeatures(
  dataset: Dataset,
  upTo: number,
  touched: Set<string>,
): WalletFeaturesRow[] {
  const kyc = new Map<string, KycStatus>(dataset.walletFeatures.map((f) => [f.wallet, f.kyc_status]));
  const services = new Map<string, CashoutType>(dataset.manifest.services.map((s) => [s.wallet, s.cashout_type]));
  const released = dataset.transactions.filter((t) => t.timestamp <= upTo);
  return computeWalletFeatures(released, { kyc, services, privateMode: dataset.manifest.private_mode }).filter((f) => touched.has(f.wallet));
}
