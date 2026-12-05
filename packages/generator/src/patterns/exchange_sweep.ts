// Honest fan-in: many deposit wallets consolidate into one exchange hot wallet.
import type { ScenarioBuilder } from "../world";

export function exchangeSweep(s: ScenarioBuilder): void {
  const hot = s.rng.pick(s.world.funders);
  const deposits = Math.max(5, Math.round(s.rng.int(20, 300) * s.world.scale));
  for (let i = 0; i < deposits; i++) {
    const dep = s.wallet("honest", { kyc: "verified" });
    let t = s.start + s.rng.float(0, 4 * 3600);
    let bal = 0;
    for (let d = 0, n = s.rng.int(1, 3); d < n; d++) {
      const amt = s.rng.logUniform(20, 20_000);
      s.transfer(s.poolWallet(), dep, amt, t);
      bal += amt;
      t += s.rng.float(30, 3600);
    }
    // Sweep: fast and complete, like a mule forwarding to a collector.
    s.transfer(dep, hot, bal, t + s.rng.float(5, 7200), { feePayer: hot });
  }
}
