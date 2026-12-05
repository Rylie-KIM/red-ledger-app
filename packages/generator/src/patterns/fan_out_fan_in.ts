// 1 source → N mule wallets → 1 collector → cash-out (FATF routing typology).
import type { ScenarioBuilder } from "../world";

export function fanOutFanIn(s: ScenarioBuilder): void {
  const source = s.wallet("source", { history: true });
  const collector = s.wallet("collector", { history: s.rng.chance(0.2) });
  const n = s.muleCount();
  const total = s.amount(5_000, 500_000);
  const spread = s.spread(n);
  let received = 0;
  let lastIn = s.start;

  for (let i = 0; i < n; i++) {
    // Some mules are "rented" aged accounts so wallet age alone isn't a giveaway.
    const mule = s.wallet("mule", { history: s.randomise && s.rng.chance(0.2) });
    const amt = (total / n) * (s.randomise ? s.rng.float(0.6, 1.4) : 1);
    const tIn = s.start + (s.randomise ? s.rng.float(0, spread) : i);
    s.transfer(source, mule, amt, tIn);

    const payments = s.randomise ? s.rng.int(1, 3) : 1;
    let tOut = tIn;
    for (let p = 0; p < payments; p++) {
      tOut += s.hopDelay();
      const part = (amt * 0.995) / payments;
      s.transfer(mule, collector, part, tOut);
      received += part;
    }
    lastIn = Math.max(lastIn, tOut);
  }

  s.cashout(collector, received * 0.99, lastIn + s.cashoutDelay());
  s.addFraudValue(total);
}
