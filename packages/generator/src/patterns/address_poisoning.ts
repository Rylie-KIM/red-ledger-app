// Tiny "dust" transfers from a lookalike of a regular counterparty; later the victim pays the
// lookalike by mistake. Lookalikes share the first and last 3 characters (README 8.2).
import { lookalikeAddress } from "../address";
import type { ScenarioBuilder } from "../world";

export function addressPoisoning(s: ScenarioBuilder): void {
  const poisonerFunder = s.wallet("poisoner", { history: s.rng.chance(0.4) });
  const targets = s.randomise ? s.rng.int(3, 15) : 5;
  let fooled = 0;

  for (let i = 0; i < targets; i++) {
    const victim = s.wallet("victim", { history: true });
    const counterparty = s.poolWallet();
    const usual = s.amount(100, 10_000);

    // Normal history: the victim pays their counterparty a few times.
    let t = s.start + (s.randomise ? s.rng.float(0, 3600) : i * 60);
    const regular = s.randomise ? s.rng.int(2, 4) : 2;
    for (let r = 0; r < regular; r++) {
      s.transfer(victim, counterparty, usual * (s.randomise ? s.rng.float(0.8, 1.2) : 1), t);
      t += s.randomise ? s.rng.float(600, 6 * 3600) : 3600;
    }

    // Poisoner creates a lookalike of the counterparty, funds it, and dusts the victim.
    const poisoned = s.wallet("poisoner", { kyc: "none", address: lookalikeAddress(counterparty, s.rng) });

    s.transfer(poisonerFunder, poisoned, s.randomise ? s.rng.float(0.01, 0.1) : 0.05, t - 120);
    s.transfer(poisoned, victim, s.randomise ? s.rng.float(0.000001, 0.001) : 0.0001, t - 60);

    const fallsForIt = i === 0 || s.rng.chance(0.35);
    if (fallsForIt) {
      const tMistake = t + s.hopDelay() + (s.randomise ? s.rng.float(60, 6 * 3600) : 600);
      s.transfer(victim, poisoned, usual, tMistake);
      s.cashout(poisoned, usual * 0.99, tMistake + s.cashoutDelay());
      s.addFraudValue(usual);
      fooled++;
    }
  }
  if (fooled === 0) throw new Error("address_poisoning produced no fraud value");
}
