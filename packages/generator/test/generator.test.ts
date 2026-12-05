import { describe, expect, it } from "vitest";
import { CORE_FRAUD_PATTERNS } from "@redmule/shared";
import { assertLocalRuntime, convertCompanyOutput, convertRecords, generateDataset, lookalikeAddress, MainnetLockError, PUBLIC_CLUSTER_GENESIS, Rng } from "../src";

const base = { seed: 1, nScenarios: 30, honestRatio: 0.5, difficulty: 1 as const, privateMode: false, execute: "none" as const, outDir: "" };

describe("generator", () => {
  it("is deterministic for a seed", () => {
    const a = generateDataset(base, { scale: 0.2 });
    const b = generateDataset(base, { scale: 0.2 });
    expect(a.transactions.map((t) => t.tx_id)).toEqual(b.transactions.map((t) => t.tx_id));
  });

  it("covers every core fraud pattern plus honest look-alikes", () => {
    const ds = generateDataset(base, { scale: 0.2 });
    const patterns = new Set(ds.scenarios.map((s) => s.pattern));
    for (const p of CORE_FRAUD_PATTERNS) expect(patterns.has(p)).toBe(true);
    expect(patterns.has("payroll") || patterns.has("exchange_sweep")).toBe(true);
  });

  it("labels victims and cash-out services as not fraud, and every fraud scenario cashes out", () => {
    const ds = generateDataset(base, { scale: 0.2 });
    for (const l of ds.labels) if (l.role === "victim" || l.role === "cashout") expect(l.is_fraud).toBe(0);
    for (const s of ds.scenarios.filter((s) => s.fraud_value > 0)) expect(s.cashout_time).not.toBeNull();
  });

  it("hides amounts in private mode", () => {
    const ds = generateDataset({ ...base, privateMode: true }, { scale: 0.2 });
    expect(ds.transactions.every((t) => t.amount === null)).toBe(true);
    expect(ds.walletFeatures.every((f) => f.pass_through_ratio === null)).toBe(true);
  });

  it("makes lookalike addresses sharing first and last 3 chars", () => {
    const target = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
    const l = lookalikeAddress(target, new Rng(3));
    expect(l).not.toBe(target);
    expect(l.slice(0, 3)).toBe(target.slice(0, 3));
    expect(l.slice(-3)).toBe(target.slice(-3));
  });
});

describe("mainnet lock", () => {
  it("refuses a mainnet RPC URL", async () => {
    await expect(assertLocalRuntime({ runtime: "validator", rpcUrl: "https://api.mainnet-beta.solana.com" })).rejects.toBeInstanceOf(MainnetLockError);
  });
  it("refuses devnet too", async () => {
    await expect(assertLocalRuntime({ runtime: "validator", rpcUrl: "https://api.devnet.solana.com" })).rejects.toThrow(/refusing RPC host/);
  });
  it("refuses a localhost RPC that reports the mainnet genesis hash", async () => {
    const fetchGenesisHash = async () => PUBLIC_CLUSTER_GENESIS["mainnet-beta"];
    await expect(assertLocalRuntime({ runtime: "validator", rpcUrl: "http://127.0.0.1:8899", fetchGenesisHash })).rejects.toThrow(/mainnet-beta/);
  });
  it("allows LiteSVM and a genuine local validator", async () => {
    await expect(assertLocalRuntime({ runtime: "litesvm" })).resolves.toBeUndefined();
    await expect(assertLocalRuntime({ runtime: "validator", rpcUrl: "http://localhost:8899", fetchGenesisHash: async () => "LocalGenesis111" })).resolves.toBeUndefined();
  });
});

describe("schema mapping", () => {
  const schema = {
    version: 1 as const,
    input: {
      format: "csv" as const,
      fields: {
        from_wallet: "sender_pubkey",
        amount: { field: "amount_lamports", transform: "to_lamports" as const },
        timestamp: { field: "ts", transform: "iso8601" as const },
        kyc_status: { field: "kyc_tier", map: { "0": "none", "1": "basic", "2": "verified" } },
      },
      placeholders: { device_id: "random_uuid" as const },
    },
    output: { format: "json" as const, wallet_field: "address", score_field: "risk", score_range: [0, 100] as [number, number] },
  };
  it("converts canonical rows into the company format", () => {
    const [row] = convertRecords([{ from_wallet: "A", amount: 1.5, timestamp: 0, kyc_status: "verified" }], schema);
    expect(row).toMatchObject({ sender_pubkey: "A", amount_lamports: 1_500_000_000, ts: "1970-01-01T00:00:00.000Z", kyc_tier: "2" });
    expect(typeof row.device_id).toBe("string");
  });
  it("converts company output back to { wallet, score }", () => {
    expect(convertCompanyOutput([{ address: "A", risk: 80 }], schema.output)).toEqual([{ wallet: "A", score: 0.8 }]);
    expect(convertCompanyOutput([{ a: { w: "B" }, action: "BLOCK" }], { format: "json", wallet_field: "a.w", decision_field: "action" })).toEqual([{ wallet: "B", score: 1 }]);
  });
});
