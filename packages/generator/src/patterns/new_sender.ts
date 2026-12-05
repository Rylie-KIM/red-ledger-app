// Brand-new wallets with no history receive scam payments once, cash out, then go quiet.
// The learnable signal is the controller that funds them (funder clusters), not history.
import type { ScenarioBuilder } from "../world";

export function newSender(s: ScenarioBuilder): void {
  const controller = s.wallet("source", { history: s.rng.chance(0.5) });
  const scammers = s.randomise ? s.rng.int(1, 6) : 3;
  let firstVictimT = s.start;

  for (let i = 0; i < scammers; i++) {
    const scammer = s.wallet("scammer", { kyc: "none" });
    // Tiny fee-funding transfer from the controller just before the scam.
    const tFund = s.start + (s.randomise ? s.rng.float(0, 600) : i);
    s.transfer(controller, scammer, s.randomise ? s.rng.float(0.01, 0.2) : 0.1, tFund);

    const victims = s.randomise ? s.rng.int(1, 10) : 4;
    let received = 0;
    let lastIn = tFund;
    for (let v = 0; v < victims; v++) {
      const victim = s.rng.chance(0.6) ? s.wallet("victim", { history: true }) : s.poolWallet();
      const amt = s.amount(50, 5_000);
      const t = tFund + s.hopDelay() + (s.randomise ? s.rng.float(1, 900) : v * 10);
      s.transfer(victim, scammer, amt, t);
      received += amt;
      lastIn = Math.max(lastIn, t);
      firstVictimT = Math.min(firstVictimT, t);
    }
    s.cashout(scammer, received * 0.99, lastIn + s.cashoutDelay(), s.rng.chance(0.5) ? "swap" : "offramp");
    s.addFraudValue(received);
  }
}
