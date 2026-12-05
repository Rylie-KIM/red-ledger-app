import { describe, expect, it } from "vitest";
import { HttpHarness, HarnessNotConnectedError, normalisePredictions, profileDetector, sampleDataset } from "../src";

describe("predictions", () => {
  it("rejects scores outside [0, 1] with a fix the agent can act on", () => {
    const r = normalisePredictions(JSON.stringify([{ wallet: "A", score: 87 }]));
    expect(r.errors[0]).toMatch(/outside \[0, 1\]/);
  });
});

describe("profileDetector", () => {
  it("spots an XGBoost model", () => {
    const p = profileDetector({ sources: [{ path: "detect.py", content: "import xgboost as xgb\nm.predict_proba(X)" }] });
    expect(p.method).toBe("ml_tabular");
  });
  it("spots rules from yes/no scores and thresholds", () => {
    const p = profileDetector({ sources: [{ path: "r.py", content: "if amt > 1000 and velocity_limit > 5:" }], scores: Array.from({ length: 50 }, (_, i) => i % 2) });
    expect(p.method).toBe("rules");
  });
  it("spots a hybrid and a vendor", () => {
    expect(profileDetector({ sources: [{ path: "a.py", content: "import lightgbm\nrules:\n  - when: x" }] }).method).toBe("hybrid");
    expect(profileDetector({ sources: [{ path: "v.py", content: "requests.post('https://api.chainalysis.com/x')" }] }).method).toBe("external_vendor");
  });
  it("trusts a declared method but reports conflicts", () => {
    const p = profileDetector({ declared: "rules", sources: [{ path: "a.py", content: "import xgboost" }] });
    expect(p.method).toBe("rules");
    expect(p.conflicts.length).toBe(1);
  });
});

describe("http harness placeholder", () => {
  it("builds the request in company format but doesn't send it yet", async () => {
    const h = new HttpHarness({ endpoint: "https://example.invalid/score", auth_env: "TOKEN" });
    const ds = sampleDataset();
    expect(h.buildRequest(ds).body.transactions.length).toBe(ds.transactions.length);
    await expect(h.predict(ds)).rejects.toBeInstanceOf(HarnessNotConnectedError);
  });
});
