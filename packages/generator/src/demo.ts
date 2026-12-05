// `pnpm --filter generator demo`: one small scenario mix end to end (thin slice: fan_out_fan_in + payroll).
import { resolve } from "node:path";
import { generateToDisk } from "./generate";

const outDir = resolve(process.cwd(), "../../data/demo");
const summary = await generateToDisk(
  {
    seed: 42,
    nScenarios: 12,
    honestRatio: 0.5,
    patterns: { fan_out_fan_in: 1 },
    difficulty: 1,
    privateMode: false,
    execute: "litesvm",
    outDir,
  },
  { purpose: "practice", scale: 0.5 },
);
console.log(JSON.stringify(summary, null, 2));
