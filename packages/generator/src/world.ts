// The simulated world a dataset is generated into: wallets, transfers, cash-out services and the
// labelled scenarios. Pattern files only talk to `ScenarioBuilder`.

import {
  FRAUD_ROLES,
  isFraudPattern,
  type AnyPatternKey,
  type CashoutType,
  type KycStatus,
  type LabelRow,
  type ModifierKey,
  type ParamRanges,
  type Role,
  type ScenarioRow,
  type ServiceWallet,
  type TransactionRow,
} from "@redmule/shared";
import { randomAddress, randomSignature } from "./address";
import type { Rng } from "./rng";

/** Slots are derived from timestamps (~400 ms per slot) relative to this base. */
const SLOT_BASE_TS = 1_700_000_000;

export type WalletMeta = {
  wallet: string;
  kyc: KycStatus;
  role: Role;
  pattern: AnyPatternKey;
  scenarioId: string;
  modifiers: string;
};

export type WorldOptions = {
  rng: Rng;
  t0: number;
  kycShare: { verified: number; basic: number; none: number };
  randomise: boolean;
  scale: number;
};

export class World {
  readonly rng: Rng;
  readonly t0: number;
  readonly kycShare: WorldOptions["kycShare"];
  readonly randomise: boolean;
  readonly scale: number;
  readonly transactions: TransactionRow[] = [];
  readonly wallets = new Map<string, WalletMeta>();
  readonly scenarios: ScenarioRow[] = [];
  readonly services: ServiceWallet[] = [];
  readonly mints: string[];
  /** Exchange hot wallets that pre-fund wallets with history. */
  readonly funders: string[] = [];
  /** Background honest wallets for p2p noise and camouflage. */
  readonly pool: string[] = [];

  constructor(opts: WorldOptions) {
    this.rng = opts.rng;
    this.t0 = opts.t0;
    this.kycShare = opts.kycShare;
    this.randomise = opts.randomise;
    this.scale = opts.scale;
    // Throwaway mints for this run only. Never a real mint (README section 15).
    this.mints = [randomAddress(this.rng), randomAddress(this.rng), randomAddress(this.rng)];

    for (const type of ["swap", "swap", "offramp", "offramp", "bridge"] as CashoutType[]) {
      const wallet = randomAddress(this.rng);
      this.services.push({ wallet, cashout_type: type });
      this.wallets.set(wallet, {
        wallet,
        kyc: "verified",
        role: "cashout",
        pattern: type === "offramp" ? "honest_offramp" : "honest_swap",
        scenarioId: "services",
        modifiers: "",
      });
    }
    for (let i = 0; i < 4; i++) {
      const wallet = randomAddress(this.rng);
      this.funders.push(wallet);
      this.wallets.set(wallet, {
        wallet,
        kyc: "verified",
        role: "honest",
        pattern: "exchange_sweep",
        scenarioId: "background",
        modifiers: "",
      });
    }
    const poolSize = Math.max(20, Math.round(150 * this.scale));
    for (let i = 0; i < poolSize; i++) {
      const wallet = this.addWallet({
        role: "honest",
        pattern: "p2p",
        scenarioId: "background",
        modifiers: "",
        kyc: this.sampleKyc("honest"),
      });
      this.prefund(wallet, this.t0);
      this.pool.push(wallet);
    }
  }

  addWallet(meta: Omit<WalletMeta, "wallet">, address?: string): string {
    const wallet = address ?? randomAddress(this.rng);
    this.wallets.set(wallet, { wallet, ...meta });
    return wallet;
  }

  sampleKyc(role: Role): KycStatus {
    if (FRAUD_ROLES.includes(role) && role !== "source") {
      return this.rng.weighted<KycStatus>({ none: 0.8, basic: 0.15, verified: 0.05 });
    }
    if (role === "victim") return this.rng.weighted<KycStatus>({ verified: 0.5, basic: 0.3, none: 0.2 });
    return this.rng.weighted<KycStatus>(this.kycShare);
  }

  /** Gives a wallet history: an earlier funding transfer from an exchange hot wallet. */
  prefund(wallet: string, before: number, amount?: number): void {
    const ageS = this.randomise ? this.rng.logUniform(86_400, 400 * 86_400) : 30 * 86_400;
    const amt = amount ?? (this.randomise ? this.rng.logUniform(50, 20_000) : 1_000);
    this.transfer(this.rng.pick(this.funders), wallet, amt, before - ageS);
  }

  transfer(from: string, to: string, amount: number, t: number, opts: { mint?: string; feePayer?: string } = {}): void {
    const ts = Math.round(t);
    this.transactions.push({
      tx_id: randomSignature(this.rng),
      slot: Math.max(0, Math.floor((ts - SLOT_BASE_TS) / 0.4)),
      timestamp: ts,
      from_wallet: from,
      to_wallet: to,
      amount: roundAmount(amount),
      mint: opts.mint ?? this.mints[0],
      fee_payer: opts.feePayer ?? from,
    });
  }

  service(type?: CashoutType): ServiceWallet {
    const options = type ? this.services.filter((s) => s.cashout_type === type) : this.services;
    return this.rng.pick(options);
  }

  labels(): LabelRow[] {
    const rows: LabelRow[] = [];
    for (const m of this.wallets.values()) {
      rows.push({
        wallet: m.wallet,
        is_fraud: FRAUD_ROLES.includes(m.role) && isFraudPattern(m.pattern) ? 1 : 0,
        role: m.role,
        pattern: m.pattern,
        modifiers: m.modifiers,
        scenario_id: m.scenarioId,
      });
    }
    return rows;
  }
}

function roundAmount(a: number): number {
  return Math.round(a * 1e6) / 1e6;
}

/** What every pattern file gets. One builder per scenario. */
export class ScenarioBuilder {
  readonly rng: Rng;
  readonly attackers: string[] = [];
  private fraudValue = 0;
  private cashoutTime: number | null = null;
  private lastT: number;

  constructor(
    readonly world: World,
    readonly scenarioId: string,
    readonly pattern: AnyPatternKey,
    readonly modifiers: ModifierKey[],
    readonly ranges: ParamRanges,
    readonly start: number,
  ) {
    this.rng = world.rng.fork(scenarioId);
    this.lastT = start;
  }

  get randomise(): boolean {
    return this.world.randomise;
  }

  has(mod: ModifierKey): boolean {
    return this.modifiers.includes(mod);
  }

  /** Create a wallet for this scenario. `history` pre-funds it well before the scenario starts. */
  wallet(role: Role, opts: { kyc?: KycStatus; history?: boolean; address?: string } = {}): string {
    let kyc = opts.kyc ?? this.world.sampleKyc(role);
    if (role === "source" && this.has("verified_source")) kyc = "verified";
    const w = this.world.addWallet(
      { role, pattern: this.pattern, scenarioId: this.scenarioId, modifiers: this.modifiers.join(","), kyc },
      opts.address,
    );
    if (FRAUD_ROLES.includes(role) && isFraudPattern(this.pattern)) this.attackers.push(w);
    if (opts.history) this.world.prefund(w, this.start);
    return w;
  }

  /** An existing background wallet (honest counterparties, customers, etc.). */
  poolWallet(): string {
    return this.rng.pick(this.world.pool);
  }

  transfer(from: string, to: string, amount: number, t: number, opts: { mint?: string; feePayer?: string } = {}): void {
    // Unrandomised mode leaves a deliberate quirk (round fraud amounts) for the overfit demo.
    const amt = !this.randomise && isFraudPattern(this.pattern) ? Math.max(1, Math.round(amount)) : amount;
    this.world.transfer(from, to, amt, t, opts);
    if (t > this.lastT) this.lastT = t;
  }

  /** Send to a simulated swap / off-ramp / bridge wallet. Records the scenario's first cash-out. */
  cashout(from: string, amount: number, t: number, type?: CashoutType): number {
    const svc = this.world.service(type);
    this.transfer(from, svc.wallet, amount, t);
    if (isFraudPattern(this.pattern) && (this.cashoutTime === null || t < this.cashoutTime)) {
      this.cashoutTime = Math.round(t);
    }
    return t;
  }

  addFraudValue(v: number): void {
    this.fraudValue += v;
  }

  // ── Randomised parameters ────────────────────────────────────────────────

  muleCount(): number {
    const [lo, hi] = this.ranges.mulesPerFanOut;
    const raw = !this.randomise
      ? (lo + hi) / 2
      : this.ranges.mulesSkew === "extremes"
        ? this.rng.extremes(lo, hi)
        : this.rng.float(lo, hi);
    return Math.max(3, Math.round(raw * this.world.scale));
  }

  hopDelay(): number {
    const [lo, hi] = this.ranges.hopDelayS;
    const base = this.randomise ? this.rng.logUniform(lo, hi) : 5;
    return this.has("slow_drip") ? base * this.rng.float(30, 200) + this.rng.float(600, 3600) : base;
  }

  cashoutDelay(): number {
    const [lo, hi] = this.ranges.cashoutDelayS;
    return this.randomise ? this.rng.fastSkew(lo, hi, 3) : 10;
  }

  amount(min: number, max: number): number {
    return this.randomise ? this.rng.logUniform(min, max) : Math.round((min + max) / 2);
  }

  /** Spread for the first fan-out leg. */
  spread(n: number): number {
    const base = this.randomise ? Math.min(n * this.rng.float(0.2, 3), 3600) : n;
    return this.has("slow_drip") ? base * this.rng.float(10, 60) : base;
  }

  /** Camouflage: mix the attacker wallets into ordinary honest traffic. */
  applyCamouflage(): void {
    if (!this.has("camouflage")) return;
    const end = Math.max(this.lastT, this.start + 60);
    for (const w of this.attackers) {
      if (!this.rng.chance(0.4)) continue;
      const n = this.rng.int(1, 4);
      for (let i = 0; i < n; i++) {
        const peer = this.poolWallet();
        const t = this.rng.float(this.start - 3600, end);
        if (this.rng.chance(0.5)) this.world.transfer(peer, w, this.rng.logUniform(5, 300), t);
        else this.world.transfer(w, peer, this.rng.logUniform(5, 300), t);
      }
    }
    // Extra honest background noise around the scenario window.
    const noise = this.rng.int(10, 40);
    for (let i = 0; i < noise; i++) {
      const a = this.poolWallet();
      let b = this.poolWallet();
      if (a === b) b = this.world.pool[(this.world.pool.indexOf(a) + 1) % this.world.pool.length];
      this.world.transfer(a, b, this.rng.logUniform(5, 2000), this.rng.float(this.start - 3600, end + 3600));
    }
  }

  finish(): ScenarioRow {
    this.applyCamouflage();
    const row: ScenarioRow = {
      scenario_id: this.scenarioId,
      pattern: this.pattern,
      modifiers: this.modifiers.join(","),
      fraud_value: Math.round(this.fraudValue * 100) / 100,
      cashout_time: isFraudPattern(this.pattern) ? this.cashoutTime : null,
    };
    this.world.scenarios.push(row);
    return row;
  }
}
