// PLACEHOLDER: harness for detectors exposed as an HTTP scoring endpoint (company-hosted or vendor).
//
// What works now: building the request in the company's own format (via the schema mapping), so the
// developer and their agent can see exactly what RedMule would send. What isn't wired yet: actually
// sending it. Until then, wrap the endpoint in a command adapter (see redmule_http_adapter.py from
// `connect_detector`), which works today.
//
// TODO(harness-api): POST the request, enforce timeout_ms, convert the response with
// schema.output (convertCompanyOutput), add retries and request signing.

import { convertRecords, schemaFingerprint } from "@redmule/generator";
import type { DetectorInput, SchemaMapping } from "@redmule/shared";
import { HarnessNotConnectedError, type DetectorHarness, type HarnessResult } from "./types";

export type HttpHarnessOptions = { endpoint: string; auth_env?: string; timeout_ms?: number; schema?: SchemaMapping };

export type HttpHarnessRequest = {
  method: "POST";
  url: string;
  headers: Record<string, string>;
  body: { manifest: Record<string, unknown>; transactions: Record<string, unknown>[]; wallet_features: Record<string, unknown>[] };
};

export class HttpHarness implements DetectorHarness {
  readonly kind = "http" as const;
  constructor(readonly opts: HttpHarnessOptions) {}

  describe(): string {
    return `http (placeholder): POST ${this.opts.endpoint}`;
  }

  buildRequest(input: DetectorInput): HttpHarnessRequest {
    const schema = this.opts.schema;
    return {
      method: "POST",
      url: this.opts.endpoint,
      headers: {
        "content-type": "application/json",
        ...(this.opts.auth_env ? { authorization: `Bearer $${this.opts.auth_env}` } : {}),
      },
      body: {
        manifest: { ...input.manifest, schema_fingerprint: schema ? schemaFingerprint(schema) : undefined },
        transactions: schema ? convertRecords(input.transactions, schema) : input.transactions,
        wallet_features: schema ? convertRecords(input.walletFeatures, schema) : input.walletFeatures,
      },
    };
  }

  async predict(input: DetectorInput): Promise<HarnessResult> {
    const req = this.buildRequest(input);
    throw new HarnessNotConnectedError(
      "The HTTP harness is a placeholder and doesn't send requests yet. Wrap the endpoint in a command adapter " +
        "(redmule_http_adapter.py from connect_detector) and use kind 'command' for now.",
      { ...req, body: { ...req.body, transactions: req.body.transactions.slice(0, 3), wallet_features: req.body.wallet_features.slice(0, 3) } },
    );
  }
}
