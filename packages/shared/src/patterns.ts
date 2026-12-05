// Canonical pattern, modifier and role keys (README sections 8 and 9).
// Use these exactly; never redefine them elsewhere.

export const CORE_FRAUD_PATTERNS = [
  "fan_out_fan_in",
  "multi_layer",
  "peel_chain",
  "round_trip",
  "new_sender",
  "address_poisoning",
  "post_drain_dispersal",
] as const;

export const STRETCH_FRAUD_PATTERNS = ["rug_pull_exit", "sybil_farming", "wash_trading"] as const;

export const FRAUD_PATTERNS = [...CORE_FRAUD_PATTERNS, ...STRETCH_FRAUD_PATTERNS] as const;

export type CoreFraudPatternKey = (typeof CORE_FRAUD_PATTERNS)[number];
export type PatternKey = (typeof FRAUD_PATTERNS)[number];

export const HONEST_PATTERNS = [
  "payroll",
  "exchange_sweep",
  "airdrop",
  "merchant_settlement",
  "p2p",
  "honest_swap",
  "honest_offramp",
] as const;

export type HonestPatternKey = (typeof HONEST_PATTERNS)[number];
export type AnyPatternKey = PatternKey | HonestPatternKey;

export const MODIFIERS = ["slow_drip", "camouflage", "verified_source"] as const;
export type ModifierKey = (typeof MODIFIERS)[number];

export const ROLES = [
  "source",
  "mule",
  "collector",
  "scammer",
  "poisoner",
  "victim",
  "cashout",
  "honest",
] as const;
export type Role = (typeof ROLES)[number];

/** Roles that are attacker-controlled (is_fraud = 1). `source` only counts in laundering patterns. */
export const FRAUD_ROLES: readonly Role[] = ["source", "mule", "collector", "scammer", "poisoner"];

export const KYC_STATUSES = ["verified", "basic", "none"] as const;
export type KycStatus = (typeof KYC_STATUSES)[number];

export const CASHOUT_TYPES = ["swap", "offramp", "bridge"] as const;
export type CashoutType = (typeof CASHOUT_TYPES)[number];

export function isFraudPattern(p: string): p is PatternKey {
  return (FRAUD_PATTERNS as readonly string[]).includes(p);
}

export function isHonestPattern(p: string): p is HonestPatternKey {
  return (HONEST_PATTERNS as readonly string[]).includes(p);
}

/** Plain-language names, used in reports the developer shows to their security lead. */
export const PATTERN_LABELS: Record<AnyPatternKey, string> = {
  fan_out_fan_in: "Routing / fan-out to many wallets",
  multi_layer: "Multi-layer routing",
  peel_chain: "Peel chain",
  round_trip: "Round trip",
  new_sender: "New-sender fraud (fresh wallets, no history)",
  address_poisoning: "Address poisoning",
  post_drain_dispersal: "Post-drain dispersal",
  rug_pull_exit: "Rug-pull exit",
  sybil_farming: "Sybil farming",
  wash_trading: "Wash trading",
  payroll: "Payroll (honest fan-out)",
  exchange_sweep: "Exchange sweep (honest fan-in)",
  airdrop: "Airdrop (honest fan-out)",
  merchant_settlement: "Merchant settlement (honest fan-in)",
  p2p: "Peer-to-peer payments",
  honest_swap: "Honest swaps",
  honest_offramp: "Honest off-ramps",
};
