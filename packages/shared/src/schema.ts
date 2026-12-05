// Company schema mapping (README section 14).
//
// Keys of `input.fields` are canonical RedMule column names (transactions + wallet_features).
// Values are either the company's field name, or an object describing a transform.

export type FieldTransform =
  | "identity"
  | "to_lamports" // token amount (float) → integer base units (decimals, default 9)
  | "iso8601" // unix seconds → ISO 8601 string
  | "unix_ms" // unix seconds → unix milliseconds
  | "string"; // stringify

export type FieldMapping =
  | string
  | {
      field: string;
      transform?: FieldTransform;
      /** Canonical value → company value (e.g. kyc "none" → "0"). Written as company → canonical in README; both accepted. */
      map?: Record<string, string>;
      decimals?: number;
    };

export type PlaceholderKind = "random_uuid" | "constant" | "random_int" | "random_ip" | "null";

export type PlaceholderSpec = PlaceholderKind | { kind: PlaceholderKind; value?: unknown; min?: number; max?: number };

export type OutputMapping = {
  format: "json" | "csv" | "jsonl";
  /** Dot path to the wallet in each output record, e.g. "address" or "alert.subject.wallet" */
  wallet_field: string;
  /** Dot path to a numeric score; omit when the detector returns decisions */
  score_field?: string;
  score_range?: [number, number];
  /** Dot path to a categorical decision, e.g. "action" */
  decision_field?: string;
  /** Decision → score in [0, 1], e.g. { "block": 1, "review": 0.6, "allow": 0 } */
  decision_scores?: Record<string, number>;
  /** Dot path to an array if records are nested, e.g. "data.alerts" */
  records_path?: string;
};

export type SchemaMapping = {
  version: 1;
  input: {
    format: "csv" | "json" | "jsonl";
    fields: Record<string, FieldMapping>;
    /** Company fields RedMule can't simulate, filled with realistic placeholders */
    placeholders?: Record<string, PlaceholderSpec>;
  };
  output: OutputMapping;
};

export type SchemaProposal = {
  mapping: SchemaMapping;
  /** Canonical field → why it was matched (for the developer / agent to confirm) */
  matched: { canonical: string; company: string; confidence: number; reason: string }[];
  /** Company input fields RedMule can't simulate → placeholders */
  unsimulatable: string[];
  /** Canonical fields with no obvious company counterpart */
  unmapped_canonical: string[];
  needs_confirmation: true;
};
