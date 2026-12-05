// Stretch fraud types (README 8.2 / build plan). Not implemented yet.
import type { ScenarioBuilder } from "../world";

function notYet(name: string) {
  return (_s: ScenarioBuilder): void => {
    throw new Error(`Pattern "${name}" is a stretch goal and isn't implemented yet (packages/generator/src/patterns/stretch.ts).`);
  };
}

// TODO(stretch): token creator wallets sell, consolidate and cash out right after launch.
export const rugPullExit = notYet("rug_pull_exit");
// TODO(stretch): one controller funds hundreds of wallets that act alike.
export const sybilFarming = notYet("sybil_farming");
// TODO(stretch): wallets with a shared funder trade back and forth.
export const washTrading = notYet("wash_trading");
