// Each hop forwards most of the balance on and peels off a small amount.
import type { ScenarioBuilder } from "../world";

export function peelChain(s: ScenarioBuilder): void {
  const source = s.wallet("source", { history: true });
  const hops = s.randomise ? s.rng.int(5, 30) : 10;
  const total = s.amount(5_000, 300_000);
  let balance = total;
  let current = source;
  let t = s.start;

  for (let h = 0; h < hops; h++) {
    const next = s.wallet("mule");
    const peelWallet = s.wallet("mule", { history: s.randomise && s.rng.chance(0.3) });
    const peel = balance * (s.randomise ? s.rng.float(0.02, 0.1) : 0.05);
    t += s.hopDelay();
    s.transfer(current, peelWallet, peel, t);
    balance -= peel;
    t += s.randomise ? s.rng.float(0.5, 5) : 1;
    s.transfer(current, next, balance * 0.998, t);
    balance *= 0.998;
    current = next;
  }

  s.cashout(current, balance * 0.99, t + s.cashoutDelay());
  s.addFraudValue(total);
}
