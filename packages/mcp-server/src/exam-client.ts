// HTTP client for the remote exam server (README 11.1).
import type {
  CheatFinding,
  ExamChunk,
  ExamData,
  ExamReport,
  ExamStartRequest,
  ExamStartResponse,
  Insights,
  Prediction,
} from "@redmule/shared";

export class ExamClient {
  constructor(
    readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(new URL(path, this.baseUrl.endsWith("/") ? this.baseUrl : this.baseUrl + "/"), {
      method,
      headers: { authorization: `Bearer ${this.apiKey}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(`Exam server ${method} ${path} → ${res.status}: ${json?.error ?? text}`);
    return json as T;
  }

  start(body: ExamStartRequest) {
    return this.call<ExamStartResponse>("POST", "exam/start", body);
  }
  chunk(id: string, k: number) {
    return this.call<ExamChunk>("GET", `exam/${id}/chunk/${k}`);
  }
  predictions(id: string, k: number, preds: Prediction[]) {
    return this.call<{ ok: true }>("POST", `exam/${id}/predictions/${k}`, preds);
  }
  finish(id: string) {
    return this.call<ExamReport>("POST", `exam/${id}/finish`);
  }
  data(id: string) {
    return this.call<ExamData>("GET", `exam/${id}/data`);
  }
  submit(id: string, preds: Prediction[]) {
    return this.call<ExamReport>("POST", `exam/${id}/submit`, preds);
  }
  scan(files: { path: string; content: string }[]) {
    return this.call<CheatFinding[]>("POST", "scan", { files });
  }
  insights(id: string, featureImportances?: Record<string, number>) {
    return featureImportances
      ? this.call<Insights>("POST", `insights/${id}`, { feature_importances: featureImportances })
      : this.call<Insights>("GET", `insights/${id}`);
  }
  history() {
    return this.call<ExamReport[]>("GET", "history");
  }
  registerPractice(body: { mints?: string[]; wallets?: string[]; amounts?: number[]; timestamps?: number[] }) {
    return this.call<{ ok: true }>("POST", "practice/register", body);
  }
}
