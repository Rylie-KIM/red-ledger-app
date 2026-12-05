// wallet_features computation (README section 9). The exam server runs this same code over the
// data released so far, so training and exam features are always computed identically.

import type { CashoutType, KycStatus, TransactionRow, WalletFeaturesRow } from "@redmule/shared";

export type FeatureContext = {
  kyc: Map<string, KycStatus>;
  services: Map<string, CashoutType>;
  privateMode: boolean;
};

type Acc = {
  inCp: Set<string>;
  outCp: Set<string>;
  txIn: number;
  txOut: number;
  first: number;
  last: number;
  funder: string | null;
  funderT: number;
  inValue: number;
  outValue: number;
  inFromNoKyc: number;
  hopGaps: number[];
  lastInT: number | null;
  cashoutType: CashoutType | null;
  secondsToCashout: number | null;
};

export function computeWalletFeatures(transactions: TransactionRow[], ctx: FeatureContext): WalletFeaturesRow[] {
  const txs = [...transactions].sort((a, b) => a.timestamp - b.timestamp || a.slot - b.slot);
  const acc = new Map<string, Acc>();
  const get = (w: string): Acc => {
    let a = acc.get(w);
    if (!a) {
      a = {
        inCp: new Set(),
        outCp: new Set(),
        txIn: 0,
        txOut: 0,
        first: Infinity,
        last: -Infinity,
        funder: null,
        funderT: Infinity,
        inValue: 0,
        outValue: 0,
        inFromNoKyc: 0,
        hopGaps: [],
        lastInT: null,
        cashoutType: null,
        secondsToCashout: null,
      };
      acc.set(w, a);
    }
    return a;
  };

  for (const tx of txs) {
    const from = get(tx.from_wallet);
    const to = get(tx.to_wallet);
    const amt = tx.amount ?? 0;

    from.outCp.add(tx.to_wallet);
    from.txOut++;
    from.outValue += amt;
    from.first = Math.min(from.first, tx.timestamp);
    from.last = Math.max(from.last, tx.timestamp);
    if (from.lastInT !== null) from.hopGaps.push(tx.timestamp - from.lastInT);

    const svc = ctx.services.get(tx.to_wallet);
    if (svc && from.cashoutType === null) {
      from.cashoutType = svc;
      from.secondsToCashout = from.lastInT !== null ? tx.timestamp - from.lastInT : null;
    }

    to.inCp.add(tx.from_wallet);
    to.txIn++;
    to.inValue += amt;
    if ((ctx.kyc.get(tx.from_wallet) ?? "none") === "none") to.inFromNoKyc += amt;
    to.first = Math.min(to.first, tx.timestamp);
    to.last = Math.max(to.last, tx.timestamp);
    to.lastInT = tx.timestamp;
    if (tx.timestamp < to.funderT) {
      to.funderT = tx.timestamp;
      to.funder = tx.from_wallet;
    }
  }

  const funderCounts = new Map<string, number>();
  for (const a of acc.values()) if (a.funder) funderCounts.set(a.funder, (funderCounts.get(a.funder) ?? 0) + 1);

  const rows: WalletFeaturesRow[] = [];
  for (const [wallet, a] of acc) {
    rows.push({
      wallet,
      kyc_status: ctx.kyc.get(wallet) ?? "none",
      in_degree: a.inCp.size,
      out_degree: a.outCp.size,
      tx_in_count: a.txIn,
      tx_out_count: a.txOut,
      first_seen: a.first,
      last_seen: a.last,
      age_seconds: a.last - a.first,
      funder: a.funder,
      shared_funder_count: a.funder ? funderCounts.get(a.funder)! : 0,
      median_hop_gap_s: median(a.hopGaps),
      pass_through_ratio: ctx.privateMode || a.inValue === 0 ? null : round(a.outValue / a.inValue),
      share_from_no_kyc: ctx.privateMode || a.inValue === 0 ? null : round(a.inFromNoKyc / a.inValue),
      cashout_type: a.cashoutType,
      seconds_to_cashout: a.secondsToCashout,
    });
  }
  return rows;
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function round(x: number): number {
  return Math.round(x * 1e4) / 1e4;
}
