// A victim wallet is emptied in seconds into many fresh wallets, which swap and bridge out.
// Only the money movement after the drain is simulated (no signature approvals, README 8.2).
import type { ScenarioBuilder } from "../world";

export function postDrainDispersal(s: ScenarioBuilder): void {
  const victim = s.wallet("victim", { history: true, kyc: s.rng.chance(0.6) ? "verified" : "basic" });
  const m = Math.max(5, Math.round(s.muleCount() / (s.randomise ? s.rng.float(4, 20) : 10)));
  const tokens = s.randomise ? s.rng.int(1, 3) : 1;
  let total = 0;

  for (let i = 0; i < m; i++) {
    const mule = s.wallet("mule", { kyc: "none" });
    const mint = s.world.mints[i % tokens];
    const amt = s.amount(500, 50_000);
    const t = s.start + (s.randomise ? s.rng.float(0, 30) : i);
    s.transfer(victim, mule, amt, t, { mint });
    total += amt;
    // Most mules cash out directly; some forward one hop first.
    if (s.rng.chance(0.3)) {
      const hop = s.wallet("mule", { kyc: "none" });
      const t2 = t + s.hopDelay();
      s.transfer(mule, hop, amt * 0.998, t2, { mint });
      s.cashout(hop, amt * 0.99, t2 + s.cashoutDelay(), s.rng.chance(0.5) ? "swap" : "bridge");
    } else {
      s.cashout(mule, amt * 0.99, t + s.cashoutDelay(), s.rng.chance(0.5) ? "swap" : "bridge");
    }
  }
  s.addFraudValue(total);
}
