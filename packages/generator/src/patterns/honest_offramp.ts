// Normal users cashing out, so cash-outs alone aren't a giveaway.
import type { ScenarioBuilder } from "../world";

export function honestOfframp(s: ScenarioBuilder): void {
  const users = s.rng.int(5, 30);
  for (let i = 0; i < users; i++) {
    const u = s.wallet("honest", { history: s.rng.chance(0.8) });
    const t = s.start + s.rng.float(0, 8 * 3600);
    const amt = s.rng.logUniform(20, 8000);
    s.transfer(s.poolWallet(), u, amt, t);
    s.cashout(u, amt * s.rng.float(0.5, 1), t + s.rng.fastSkew(2, 6 * 3600), s.rng.chance(0.8) ? "offramp" : "bridge");
  }
}
