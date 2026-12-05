// Dataset export. Every dataset is a folder of tables plus manifest.json (README section 9).
// Exam data never includes labels or scenarios.
//
// TODO(workstream 1): Parquet output (e.g. via parquet-wasm). CSV + JSON for now; manifest.formats
// says which formats are present.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  LABEL_COLUMNS,
  SCENARIO_COLUMNS,
  TRANSACTION_COLUMNS,
  WALLET_FEATURE_COLUMNS,
  type Dataset,
  type DetectorInput,
  type SchemaMapping,
} from "@redmule/shared";
import { toCsv } from "./csv";
import { convertRecords, schemaFingerprint } from "./schema";

export type WriteOptions = {
  includeLabels: boolean;
  schema?: SchemaMapping;
};

export type WrittenDataset = { dir: string; files: Record<string, string> };

export function writeTable(dir: string, name: string, rows: Record<string, unknown>[], columns?: string[]): Record<string, string> {
  const csvPath = join(dir, `${name}.csv`);
  const jsonPath = join(dir, `${name}.json`);
  writeFileSync(csvPath, toCsv(rows, columns));
  writeFileSync(jsonPath, JSON.stringify(rows));
  return { [`${name}_csv`]: csvPath, [`${name}_json`]: jsonPath };
}

/** Writes what a detector may see (transactions + wallet_features + manifest). */
export function writeDetectorInput(dir: string, input: DetectorInput, schema?: SchemaMapping): WrittenDataset {
  mkdirSync(dir, { recursive: true });
  const files: Record<string, string> = {};
  let tx: Record<string, unknown>[] = input.transactions;
  let wf: Record<string, unknown>[] = input.walletFeatures;
  let txCols: string[] | undefined = TRANSACTION_COLUMNS;
  let wfCols: string[] | undefined = WALLET_FEATURE_COLUMNS;
  const manifest = { ...input.manifest, formats: ["csv", "json"] };
  if (schema) {
    tx = convertRecords(tx, schema);
    wf = convertRecords(wf, schema);
    txCols = wfCols = undefined;
    manifest.schema_fingerprint = schemaFingerprint(schema);
  }
  Object.assign(files, writeTable(dir, "transactions", tx, txCols));
  Object.assign(files, writeTable(dir, "wallet_features", wf, wfCols));
  const manifestPath = join(dir, "manifest.json");
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  files.manifest = manifestPath;
  return { dir, files };
}

/** Writes a full training / practice dataset, optionally with labels. */
export function writeDataset(dir: string, dataset: Dataset, opts: WriteOptions): WrittenDataset {
  const written = writeDetectorInput(dir, dataset, opts.schema);
  if (opts.includeLabels) {
    Object.assign(written.files, writeTable(dir, "labels", dataset.labels, LABEL_COLUMNS));
    Object.assign(written.files, writeTable(dir, "scenarios", dataset.scenarios, SCENARIO_COLUMNS));
  }
  return written;
}
