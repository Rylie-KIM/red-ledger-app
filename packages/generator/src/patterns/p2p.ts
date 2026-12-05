// Ordinary peer-to-peer payments (background noise).
import type { ScenarioBuilder } from "../world";

export function p2p(s: ScenarioBuilder): void {
  const n = s.rng.int(10, 60);
  const locals = Array.from({ length: s.rng.int(3, 12) }, () => s.wallet("honest", { history: s.rng.chance(0.8) }));
  for (let i = 0; i < n; i++) {
    const a = s.rng.chance(0.5) ? s.rng.pick(locals) : s.poolWallet();
    let b = s.rng.chance(0.5) ? s.rng.pick(locals) : s.poolWallet();
    if (a === b) b = s.rng.pick(locals);
    if (a === b) continue;
    s.transfer(a, b, s.rng.logUniform(1, 3000), s.start + s.rng.float(0, 12 * 3600));
  }
}
