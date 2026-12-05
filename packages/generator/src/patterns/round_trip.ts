// Money leaves the source and returns to it through intermediaries, then cashes out.
import type { ScenarioBuilder } from "../world";

export function roundTrip(s: ScenarioBuilder): void {
  const source = s.wallet("source", { history: true });
  const loop = s.randomise ? s.rng.int(3, 8) : 4;
  const total = s.amount(5_000, 200_000);
  let current = source;
  let amt = total;
  let t = s.start;

  for (let i = 0; i < loop; i++) {
    const next = s.wallet("mule", { history: s.randomise && s.rng.chance(0.25) });
    t += s.hopDelay();
    s.transfer(current, next, amt, t);
    amt *= s.randomise ? s.rng.float(0.97, 0.999) : 0.99;
    current = next;
  }
  t += s.hopDelay();
  s.transfer(current, source, amt, t);
  s.cashout(source, amt * 0.99, t + s.cashoutDelay());
  s.addFraudValue(total);
}
