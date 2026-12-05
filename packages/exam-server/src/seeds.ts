// Exam seeds are derived from a server-only secret, so they can't be predicted or replayed.
import { createHmac, randomBytes } from "node:crypto";

export function newExamId(): string {
  return `ex_${randomBytes(8).toString("hex")}`;
}

export function deriveExamSeed(secret: string, apiKey: string, examId: string): number {
  const h = createHmac("sha256", secret).update(`${apiKey}:${examId}:${Date.now()}`).digest();
  return h.readUInt32BE(0);
}
