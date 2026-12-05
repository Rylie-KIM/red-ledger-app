// Mainnet lock (README section 15). Build requirement: refuse to send anything unless the runtime
// is in-process LiteSVM, or a localhost RPC whose genesis hash is not mainnet-beta, devnet or testnet.

/**
 * Public cluster genesis hashes. Verify once against the public RPCs (`getGenesisHash`) before the
 * demo and keep them hard-coded; never fetch them at runtime from a remote host.
 */
export const PUBLIC_CLUSTER_GENESIS: Record<string, string> = {
  "mainnet-beta": "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  testnet: "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY",
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export class MainnetLockError extends Error {
  constructor(message: string) {
    super(`Mainnet lock: ${message}`);
    this.name = "MainnetLockError";
  }
}

export type RuntimeTarget =
  | { runtime: "litesvm" }
  | { runtime: "validator"; rpcUrl: string; fetchGenesisHash?: (rpcUrl: string) => Promise<string> };

/** Throws MainnetLockError unless the target is a local, non-public runtime. */
export async function assertLocalRuntime(target: RuntimeTarget): Promise<void> {
  if (target.runtime === "litesvm") return;

  let url: URL;
  try {
    url = new URL(target.rpcUrl);
  } catch {
    throw new MainnetLockError(`invalid RPC URL "${target.rpcUrl}"`);
  }
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new MainnetLockError(
      `refusing RPC host "${url.hostname}". Only localhost / 127.0.0.1 are allowed; sending on mainnet or devnet is blocked outright.`,
    );
  }

  const fetchHash = target.fetchGenesisHash ?? defaultFetchGenesisHash;
  const hash = await fetchHash(target.rpcUrl);
  for (const [cluster, known] of Object.entries(PUBLIC_CLUSTER_GENESIS)) {
    if (hash === known) {
      throw new MainnetLockError(`localhost RPC reports the ${cluster} genesis hash; refusing (is it a proxy to a public cluster?).`);
    }
  }
}

/** Synchronous pre-check for callers that only have a URL (no genesis check). */
export function isLocalRpcUrl(rpcUrl: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(rpcUrl).hostname);
  } catch {
    return false;
  }
}

async function defaultFetchGenesisHash(rpcUrl: string): Promise<string> {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getGenesisHash" }),
  });
  const body = (await res.json()) as { result?: string };
  if (!body.result) throw new MainnetLockError("could not read genesis hash from local RPC");
  return body.result;
}
