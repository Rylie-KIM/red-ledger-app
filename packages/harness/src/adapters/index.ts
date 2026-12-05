import { readFileSync } from "node:fs";
import type { HarnessConfig, SchemaMapping } from "@redmule/shared";
import { CommandHarness } from "./command";
import { HttpHarness } from "./http";
import { PredictionsFileHarness } from "./predictions-file";
import type { DetectorHarness } from "./types";

export * from "./types";
export * from "./command";
export * from "./http";
export * from "./predictions-file";

export function loadSchema(path?: string): SchemaMapping | undefined {
  return path ? (JSON.parse(readFileSync(path, "utf8")) as SchemaMapping) : undefined;
}

export function createHarness(config: HarnessConfig): DetectorHarness {
  const schema = loadSchema(config.schema_path);
  switch (config.kind) {
    case "command":
      return new CommandHarness({ detector_cmd: config.detector_cmd, cwd: config.cwd, timeout_ms: config.timeout_ms, schema });
    case "http":
      return new HttpHarness({ endpoint: config.endpoint, auth_env: config.auth_env, timeout_ms: config.timeout_ms, schema });
    case "predictions_file":
      return new PredictionsFileHarness({ predictions_path: config.predictions_path, schema });
  }
}
