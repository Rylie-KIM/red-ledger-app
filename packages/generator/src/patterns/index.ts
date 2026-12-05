// Pattern registry: one builder per canonical pattern key.
import type { AnyPatternKey } from "@redmule/shared";
import type { ScenarioBuilder } from "../world";
import { addressPoisoning } from "./address_poisoning";
import { airdrop } from "./airdrop";
import { exchangeSweep } from "./exchange_sweep";
import { fanOutFanIn } from "./fan_out_fan_in";
import { honestOfframp } from "./honest_offramp";
import { honestSwap } from "./honest_swap";
import { merchantSettlement } from "./merchant_settlement";
import { multiLayer } from "./multi_layer";
import { newSender } from "./new_sender";
import { p2p } from "./p2p";
import { payroll } from "./payroll";
import { peelChain } from "./peel_chain";
import { postDrainDispersal } from "./post_drain_dispersal";
import { roundTrip } from "./round_trip";
import { rugPullExit, sybilFarming, washTrading } from "./stretch";

export type PatternBuilderFn = (s: ScenarioBuilder) => void;

export const PATTERN_BUILDERS: Record<AnyPatternKey, PatternBuilderFn> = {
  fan_out_fan_in: fanOutFanIn,
  multi_layer: multiLayer,
  peel_chain: peelChain,
  round_trip: roundTrip,
  new_sender: newSender,
  address_poisoning: addressPoisoning,
  post_drain_dispersal: postDrainDispersal,
  rug_pull_exit: rugPullExit,
  sybil_farming: sybilFarming,
  wash_trading: washTrading,
  payroll,
  exchange_sweep: exchangeSweep,
  airdrop,
  merchant_settlement: merchantSettlement,
  p2p,
  honest_swap: honestSwap,
  honest_offramp: honestOfframp,
};

/** Honest patterns and their default mix. Look-alikes (payroll, sweeps, airdrops) are well represented. */
export const HONEST_WEIGHTS: Record<string, number> = {
  payroll: 1.2,
  exchange_sweep: 1.2,
  airdrop: 0.8,
  merchant_settlement: 1,
  p2p: 1,
  honest_swap: 0.9,
  honest_offramp: 0.9,
};
