// Honest fan-in: many customer payments, then one payout to an off-ramp.
import type { ScenarioBuilder } from "../world";

export function merchantSettlement(s: ScenarioBuilder): void {
  const merchant = s.wallet("honest", { history: true, kyc: "verified" });
  const customers = Math.max(5, Math.round(s.rng.int(20, 300) * s.world.scale));
  let total = 0;
  let last = s.start;
  for (let i = 0; i < customers; i++) {
    const c = s.rng.chance(0.7) ? s.poolWallet() : s.wallet("honest", { history: s.rng.chance(0.5) });
    const amt = s.rng.logUniform(5, 800);
    const t = s.start + s.rng.float(0, 20 * 3600);
    s.transfer(c, merchant, amt, t);
    total += amt;
    last = Math.max(last, t);
  }
  s.cashout(merchant, total * 0.97, last + s.rng.float(60, 4 * 3600), "offramp");
}
