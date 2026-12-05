// PLACEHOLDER integrations: n8n posts the report summary to Slack or a GitHub check.
// ElevenLabs "invigilator" lines live in integrations/ at the repo root.
import type { ExamReport } from "@redmule/shared";

export async function postReportToN8n(url: string | undefined, report: ExamReport): Promise<void> {
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        exam_id: report.exam_id,
        score: report.score,
        verified: report.verified,
        headline: report.remediation.headline,
        coverage: report.coverage.map((c) => ({ pattern: c.pattern, caught: c.caught })),
      }),
    });
  } catch {
    // Reporting is best-effort; never fail an exam because a webhook is down.
  }
}
