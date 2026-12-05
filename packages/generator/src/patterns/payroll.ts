// Honest fan-out: one employer pays many staff. Looks like routing; must not be flagged.
import type { ScenarioBuilder } from "../world";

export function payroll(s: ScenarioBuilder): void {
  const employer = s.wallet("honest", { history: true, kyc: "verified" });
  const staff = Math.max(5, Math.round(s.rng.int(30, 400) * s.world.scale));
  const window = s.rng.float(10, 900);
  for (let i = 0; i < staff; i++) {
    const w = s.rng.chance(0.85) ? s.wallet("honest", { history: true }) : s.wallet("honest");
    const t = s.start + s.rng.float(0, window);
    const pay = s.rng.logUniform(1_500, 8_000);
    s.transfer(employer, w, pay, t);
    // Some staff spend or cash out soon after payday, so fast cash-out isn't fraud-only.
    if (s.rng.chance(0.2)) s.cashout(w, pay * s.rng.float(0.2, 0.9), t + s.rng.fastSkew(5, 7200), "offramp");
    else if (s.rng.chance(0.2)) s.transfer(w, s.poolWallet(), pay * s.rng.float(0.05, 0.3), t + s.rng.float(60, 86_400));
  }
}
