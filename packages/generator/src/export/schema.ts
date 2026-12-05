// Company schema mapping: convert RedMule's canonical tables into a company's own format and
// convert their detector's output back to { wallet, score } (README section 14).
//
// The canonical exam is identical for every company; only its representation changes. That's what
// makes scores comparable across teams. The developer's coding agent can either:
//   (a) write an adapter that reads the canonical files directly (recommended, `connect_detector`), or
//   (b) describe a declarative mapping here (`configure_schema`) and let RedMule convert both ways.

import { createHash } from "node:crypto";
import {
  TRANSACTION_COLUMNS,
  WALLET_FEATURE_COLUMNS,
  type FieldMapping,
  type OutputMapping,
  type PlaceholderSpec,
  type Prediction,
  type SchemaMapping,
  type SchemaProposal,
} from "@redmule/shared";
import { parseCsv } from "./csv";
import type { Rng } from "../rng";

export const CANONICAL_FIELDS: string[] = [...new Set([...TRANSACTION_COLUMNS, ...WALLET_FEATURE_COLUMNS])];

// ── Input: canonical → company ──────────────────────────────────────────────

export function convertRecords(
  rows: Record<string, unknown>[],
  mapping: SchemaMapping,
  rng?: Rng,
): Record<string, unknown>[] {
  const fields = mapping.input.fields;
  const mapped = new Set(Object.keys(fields));
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [canonical, value] of Object.entries(row)) {
      const fm = fields[canonical];
      if (!fm) {
        if (!mapped.has(canonical)) out[canonical] = value; // unmapped columns pass through unchanged
        continue;
      }
      const spec = typeof fm === "string" ? { field: fm } : fm;
      out[spec.field] = applyTransform(value, spec);
    }
    for (const [field, ph] of Object.entries(mapping.input.placeholders ?? {})) {
      out[field] = placeholderValue(ph, rng);
    }
    return out;
  });
}

function applyTransform(value: unknown, spec: Exclude<FieldMapping, string>): unknown {
  if (value === null || value === undefined) return value ?? null;
  let v: unknown = value;
  switch (spec.transform ?? "identity") {
    case "to_lamports":
      v = Math.round(Number(v) * 10 ** (spec.decimals ?? 9));
      break;
    case "iso8601":
      v = new Date(Number(v) * 1000).toISOString();
      break;
    case "unix_ms":
      v = Number(v) * 1000;
      break;
    case "string":
      v = String(v);
      break;
  }
  if (spec.map) {
    const key = String(v);
    if (key in spec.map) return spec.map[key];
    // README examples write the map as company → canonical; accept that direction too.
    const reverse = Object.entries(spec.map).find(([, canon]) => canon === key);
    if (reverse) return reverse[0];
  }
  return v;
}

function placeholderValue(ph: PlaceholderSpec, rng?: Rng): unknown {
  const spec = typeof ph === "string" ? { kind: ph } : ph;
  const r = () => (rng ? rng.next() : Math.random());
  switch (spec.kind) {
    case "random_uuid": {
      const hex = Array.from({ length: 32 }, () => Math.floor(r() * 16).toString(16)).join("");
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
    }
    case "random_int": {
      const min = "min" in spec && spec.min !== undefined ? spec.min : 0;
      const max = "max" in spec && spec.max !== undefined ? spec.max : 1000;
      return Math.floor(min + r() * (max - min + 1));
    }
    case "random_ip":
      return [10, Math.floor(r() * 255), Math.floor(r() * 255), Math.floor(r() * 255)].join(".");
    case "constant":
      return "value" in spec ? spec.value : null;
    default:
      return null;
  }
}

// ── Output: company → { wallet, score } ─────────────────────────────────────

const DEFAULT_DECISION_SCORES: Record<string, number> = {
  block: 1,
  deny: 1,
  reject: 1,
  fraud: 1,
  alert: 1,
  freeze: 1,
  review: 0.6,
  hold: 0.6,
  manual_review: 0.6,
  flag: 0.6,
  allow: 0,
  approve: 0,
  pass: 0,
  ok: 0,
  clear: 0,
};

export function convertCompanyOutput(raw: unknown, out: OutputMapping): Prediction[] {
  let data: unknown = raw;
  if (typeof raw === "string") {
    if (out.format === "csv") data = parseCsv(raw);
    else if (out.format === "jsonl") data = raw.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    else data = JSON.parse(raw);
  }
  const records = out.records_path ? getPath(data, out.records_path) : data;
  if (!Array.isArray(records)) throw new Error(`Detector output is not an array${out.records_path ? ` at "${out.records_path}"` : ""}`);

  const [lo, hi] = out.score_range ?? [0, 1];
  const decisionScores = { ...DEFAULT_DECISION_SCORES, ...(out.decision_scores ?? {}) };
  const preds: Prediction[] = [];
  for (const rec of records) {
    const wallet = getPath(rec, out.wallet_field);
    if (typeof wallet !== "string" || !wallet) continue;
    let score: number;
    if (out.score_field) {
      const v = Number(getPath(rec, out.score_field));
      if (!Number.isFinite(v)) continue;
      score = (v - lo) / (hi - lo);
    } else if (out.decision_field) {
      const d = String(getPath(rec, out.decision_field) ?? "").toLowerCase();
      if (!(d in decisionScores)) throw new Error(`Unknown decision "${d}"; add it to output.decision_scores`);
      score = decisionScores[d];
    } else {
      throw new Error("Output mapping needs score_field or decision_field");
    }
    preds.push({ wallet, score: Math.min(1, Math.max(0, score)) });
  }
  return preds;
}

function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}

// ── Validation and fingerprint ──────────────────────────────────────────────

export function validateSchemaMapping(m: unknown): string[] {
  const errors: string[] = [];
  const s = m as Partial<SchemaMapping>;
  if (!s || typeof s !== "object") return ["mapping must be an object"];
  if (s.version !== 1) errors.push("version must be 1");
  if (!s.input || !["csv", "json", "jsonl"].includes(s.input.format)) errors.push("input.format must be csv, json or jsonl");
  for (const k of Object.keys(s.input?.fields ?? {})) {
    if (!CANONICAL_FIELDS.includes(k)) errors.push(`input.fields: "${k}" is not a canonical RedMule column`);
  }
  if (!s.input?.fields?.wallet && !s.input?.fields?.from_wallet) {
    // Unmapped columns pass through, so this is fine; nothing to report.
  }
  if (!s.output) errors.push("output is required");
  else {
    if (!s.output.wallet_field) errors.push("output.wallet_field is required");
    if (!s.output.score_field && !s.output.decision_field) errors.push("output needs score_field or decision_field");
    if (s.output.score_range && !(s.output.score_range[0] < s.output.score_range[1])) errors.push("output.score_range must be [low, high]");
  }
  return errors;
}

export function schemaFingerprint(m: SchemaMapping): string {
  return createHash("sha256").update(stableStringify(m)).digest("hex").slice(0, 16);
}

function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

// ── Proposal (heuristic; the agent / developer confirms) ────────────────────

const SYNONYMS: Record<string, string[]> = {
  tx_id: ["tx_id", "txid", "signature", "sig", "tx_hash", "hash", "transaction_id", "tx"],
  slot: ["slot", "block", "block_number", "height"],
  timestamp: ["timestamp", "ts", "time", "block_time", "created_at", "datetime", "date"],
  from_wallet: ["from_wallet", "from", "sender", "sender_pubkey", "source", "src", "payer", "from_address"],
  to_wallet: ["to_wallet", "to", "recipient", "receiver", "destination", "dest", "dst", "to_address", "payee"],
  amount: ["amount", "value", "qty", "quantity", "amount_lamports", "lamports", "amount_usd", "amt"],
  mint: ["mint", "token", "token_mint", "asset", "currency"],
  fee_payer: ["fee_payer", "feepayer", "payer_of_fees"],
  wallet: ["wallet", "address", "account", "pubkey", "owner", "subject"],
  kyc_status: ["kyc_status", "kyc", "kyc_tier", "kyc_level", "verification", "verified"],
};

type SampleField = { name: string; sample: unknown };

export function proposeSchemaMapping(inputSample: string | unknown, outputSample?: string | unknown): SchemaProposal {
  const { format, fields } = parseSample(inputSample);
  const matched: SchemaProposal["matched"] = [];
  const used = new Set<string>();
  const mappingFields: Record<string, FieldMapping> = {};

  for (const [canonical, syns] of Object.entries(SYNONYMS)) {
    let best: { f: SampleField; conf: number; reason: string } | null = null;
    for (const f of fields) {
      if (used.has(f.name)) continue;
      const n = norm(f.name);
      let conf = 0;
      let reason = "";
      if (n === norm(canonical)) [conf, reason] = [1, "same name"];
      else if (syns.map(norm).includes(n)) [conf, reason] = [0.85, "known synonym"];
      else if (syns.some((sy) => n.includes(norm(sy)) && norm(sy).length >= 3)) [conf, reason] = [0.6, "name contains a synonym"];
      if (conf > (best?.conf ?? 0)) best = { f, conf, reason };
    }
    if (best && best.conf >= 0.6) {
      used.add(best.f.name);
      matched.push({ canonical, company: best.f.name, confidence: best.conf, reason: best.reason });
      mappingFields[canonical] = inferTransform(canonical, best.f);
    }
  }

  const unsimulatable = fields.filter((f) => !used.has(f.name)).map((f) => f.name);
  const placeholders: Record<string, PlaceholderSpec> = {};
  for (const name of unsimulatable) placeholders[name] = /uuid|id$/i.test(name) ? "random_uuid" : /ip/i.test(name) ? "random_ip" : "null";

  const output = proposeOutput(outputSample);
  const unmapped_canonical = ["tx_id", "timestamp", "from_wallet", "to_wallet", "amount"].filter((c) => !(c in mappingFields));

  return {
    mapping: { version: 1, input: { format, fields: mappingFields, placeholders }, output },
    matched,
    unsimulatable,
    unmapped_canonical,
    needs_confirmation: true,
  };
}

function inferTransform(canonical: string, f: SampleField): FieldMapping {
  const s = f.sample;
  if (canonical === "timestamp") {
    if (typeof s === "string" && /\d{4}-\d{2}-\d{2}T/.test(s)) return { field: f.name, transform: "iso8601" };
    if (Number(s) > 1e12) return { field: f.name, transform: "unix_ms" };
  }
  if (canonical === "amount" && /lamport/i.test(f.name)) return { field: f.name, transform: "to_lamports" };
  return f.name;
}

function proposeOutput(sample: unknown): OutputMapping {
  const fallback: OutputMapping = { format: "json", wallet_field: "wallet", score_field: "score", score_range: [0, 1] };
  if (sample === undefined || sample === null || sample === "") return fallback;
  const { format, fields } = parseSample(sample);
  const find = (re: RegExp) => fields.find((f) => re.test(f.name));
  const wallet = find(/wallet|address|account|pubkey|subject/i);
  const score = find(/score|risk|prob|likelihood/i);
  const decision = find(/decision|action|verdict|outcome|status/i);
  const out: OutputMapping = { format: format === "csv" ? "csv" : format === "jsonl" ? "jsonl" : "json", wallet_field: wallet?.name ?? "wallet" };
  if (score) {
    out.score_field = score.name;
    out.score_range = Number(score.sample) > 1 ? [0, 100] : [0, 1];
  } else if (decision) out.decision_field = decision.name;
  else out.score_field = "score";
  return out;
}

function parseSample(sample: unknown): { format: "csv" | "json" | "jsonl"; fields: SampleField[] } {
  if (typeof sample === "string") {
    const t = sample.trim();
    if (t.startsWith("{") || t.startsWith("[")) {
      try {
        return parseSample(JSON.parse(t));
      } catch {
        const lines = t.split(/\r?\n/).filter(Boolean);
        return { format: "jsonl", fields: objectFields(JSON.parse(lines[0])) };
      }
    }
    if (/create\s+table/i.test(t)) {
      const body = t.slice(t.indexOf("(") + 1, t.lastIndexOf(")"));
      const names = body.split(",").map((c) => c.trim().split(/\s+/)[0]).filter((n) => n && !/^(primary|key|constraint)$/i.test(n));
      return { format: "csv", fields: names.map((name) => ({ name: name.replace(/[`"]/g, ""), sample: null })) };
    }
    const rows = parseCsv(t);
    if (rows.length) return { format: "csv", fields: Object.entries(rows[0]).map(([name, v]) => ({ name, sample: v })) };
    return { format: "csv", fields: t.split(/[,\n]/).map((n) => ({ name: n.trim(), sample: null })).filter((f) => f.name) };
  }
  if (Array.isArray(sample)) return { format: "json", fields: objectFields(sample[0] ?? {}) };
  if (sample && typeof sample === "object") return { format: "json", fields: objectFields(sample) };
  return { format: "json", fields: [] };
}

function objectFields(obj: unknown, prefix = ""): SampleField[] {
  if (!obj || typeof obj !== "object") return [];
  const out: SampleField[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (v && typeof v === "object" && !Array.isArray(v)) out.push(...objectFields(v, `${prefix}${k}.`));
    else out.push({ name: `${prefix}${k}`, sample: v });
  }
  return out;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}
