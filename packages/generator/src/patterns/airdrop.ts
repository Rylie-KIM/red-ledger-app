// Honest fan-out: one wallet sends small equal amounts to many (often fresh) wallets.
import type { ScenarioBuilder } from "../world";

export function airdrop(s: ScenarioBuilder): void {
  const dropper = s.wallet("honest", { history: true, kyc: s.rng.chance(0.5) ? "verified" : "none" });
  const n = Math.max(10, Math.round(s.rng.int(100, 2000) * s.world.scale));
  const amt = s.rng.logUniform(1, 50);
  const window = s.rng.float(10, 600);
  for (let i = 0; i < n; i++) {
    const r = s.rng.chance(0.6) ? s.wallet("honest") : s.poolWallet();
    const t = s.start + s.rng.float(0, window);
    s.transfer(dropper, r, amt, t);
    // Some recipients dump the airdrop immediately.
    if (s.rng.chance(0.15)) s.cashout(r, amt * 0.98, t + s.rng.fastSkew(1, 600), "swap");
  }
}
