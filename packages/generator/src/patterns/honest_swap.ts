// Normal users swapping, sometimes right after receiving funds.
import type { ScenarioBuilder } from "../world";

export function honestSwap(s: ScenarioBuilder): void {
  const users = s.rng.int(5, 30);
  for (let i = 0; i < users; i++) {
    const u = s.rng.chance(0.3) ? s.wallet("honest") : s.wallet("honest", { history: true });
    const t = s.start + s.rng.float(0, 8 * 3600);
    const amt = s.rng.logUniform(10, 5000);
    s.transfer(s.poolWallet(), u, amt, t);
    s.cashout(u, amt * s.rng.float(0.3, 1), t + s.rng.fastSkew(1, 3600), "swap");
  }
}
