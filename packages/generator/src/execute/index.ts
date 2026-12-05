// Execution runners. The dataset is the recorded transaction log of a local Solana run.
//
// PLACEHOLDER: the LiteSVM / solana-test-validator runners are not wired yet. Until they are, every
// dataset is generated in memory and marked `executed: false` in manifest.json (README 8.8 fallback).
// The mainnet lock below is real and runs before anything would be sent.

import type { Dataset, ExecuteMode } from "@redmule/shared";
import { assertLocalRuntime } from "./mainnet-lock";

export * from "./mainnet-lock";

export type ExecutionResult = { executed: boolean; note: string };

export async function executeDataset(dataset: Dataset, mode: ExecuteMode, rpcUrl?: string): Promise<ExecutionResult> {
  if (mode === "none") return { executed: false, note: "execute=none: transaction graph generated in memory only" };

  if (mode === "litesvm") {
    await assertLocalRuntime({ runtime: "litesvm" });
    // TODO(workstream 1): mint a throwaway SPL token, create in-memory keypairs, pack several
    // transfers per transaction, warp the clock per timestamp, and replace tx_id/slot with the real
    // signatures and slots from the LiteSVM run. Keypairs must never touch disk.
    return { executed: false, note: `LiteSVM runner not wired yet; ${dataset.transactions.length} transfers kept in memory` };
  }

  const url = rpcUrl ?? process.env.REDMULE_RPC_URL ?? "http://127.0.0.1:8899";
  await assertLocalRuntime({ runtime: "validator", rpcUrl: url });
  // TODO(workstream 1): same as LiteSVM but against solana-test-validator at `url`.
  return { executed: false, note: `solana-test-validator runner not wired yet (target ${url})` };
}
