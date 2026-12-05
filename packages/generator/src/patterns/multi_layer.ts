// Fan-out → several mule layers → fan-in → cash-out.
import type { ScenarioBuilder } from "../world";

export function multiLayer(s: ScenarioBuilder): void {
  const source = s.wallet("source", { history: true });
  const collector = s.wallet("collector");
  const layers = s.randomise ? s.rng.int(2, 4) : 2;
  const total = s.amount(10_000, 800_000);
  const firstLayer = Math.max(3, Math.round(s.muleCount() / layers));

  // Layer 1 funded by the source.
  let current: { wallet: string; amount: number; t: number }[] = [];
  const spread = s.spread(firstLayer);
  for (let i = 0; i < firstLayer; i++) {
    const w = s.wallet("mule");
    const amt = (total / firstLayer) * (s.randomise ? s.rng.float(0.7, 1.3) : 1);
    const t = s.start + (s.randomise ? s.rng.float(0, spread) : i);
    s.transfer(source, w, amt, t);
    current.push({ wallet: w, amount: amt, t });
  }

  // Deeper layers: each wallet forwards to 1–3 next-layer wallets (branching randomised).
  for (let l = 1; l < layers; l++) {
    const next: typeof current = [];
    const nextSize = Math.max(2, Math.round(current.length * (s.randomise ? s.rng.float(0.5, 1.5) : 1)));
    const nextWallets = Array.from({ length: nextSize }, () => s.wallet("mule"));
    for (const node of current) {
      const branches = s.randomise ? s.rng.int(1, 3) : 1;
      for (let b = 0; b < branches; b++) {
        const to = s.rng.pick(nextWallets);
        const amt = (node.amount * 0.995) / branches;
        const t = node.t + s.hopDelay();
        s.transfer(node.wallet, to, amt, t);
        next.push({ wallet: to, amount: amt, t });
      }
    }
    current = next;
  }

  let received = 0;
  let lastIn = s.start;
  for (const node of current) {
    const t = node.t + s.hopDelay();
    s.transfer(node.wallet, collector, node.amount * 0.995, t);
    received += node.amount * 0.995;
    lastIn = Math.max(lastIn, t);
  }
  s.cashout(collector, received * 0.99, lastIn + s.cashoutDelay());
  s.addFraudValue(total);
}
