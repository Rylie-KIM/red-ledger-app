// Deterministic, seedable PRNG. Every generator parameter is drawn through this so the
// same seed always produces the same dataset (README section 8.6: randomise everything).

export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = (seed >>> 0) ^ 0x9e3779b9;
    if (this.state === 0) this.state = 0x6d2b79f5;
  }

  /** mulberry32 */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Independent stream derived from this one and a label (stable across runs). */
  fork(label: string): Rng {
    let h = Math.floor(this.next() * 2 ** 32) >>> 0;
    for (let i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 2654435761) >>> 0;
    return new Rng(h);
  }

  float(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  int(min: number, max: number): number {
    return Math.floor(this.float(min, max + 1));
  }

  /** Log-uniform: good for delays and amounts spanning orders of magnitude. */
  logUniform(min: number, max: number): number {
    const lo = Math.log(Math.max(min, 1e-9));
    const hi = Math.log(Math.max(max, 1e-9));
    return Math.exp(this.float(lo, hi));
  }

  /** Heavy weight on the low end (e.g. cash-out delay: mostly seconds, sometimes minutes). */
  fastSkew(min: number, max: number, power = 3): number {
    return min + (max - min) * Math.pow(this.next(), power);
  }

  /** Skewed to both extremes of a range (exam: "skewed to extremes"). */
  extremes(min: number, max: number): number {
    const u = this.next();
    const v = u < 0.5 ? Math.pow(u * 2, 3) / 2 : 1 - Math.pow((1 - u) * 2, 3) / 2;
    return min + (max - min) * v;
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(arr: readonly T[]): T {
    if (arr.length === 0) throw new Error("pick from empty array");
    return arr[Math.floor(this.next() * arr.length)];
  }

  weighted<K extends string>(weights: Partial<Record<K, number>>): K {
    const entries = Object.entries(weights).filter(([, w]) => (w as number) > 0) as [K, number][];
    const total = entries.reduce((a, [, w]) => a + w, 0);
    if (total <= 0) throw new Error("weighted pick with no positive weights");
    let r = this.next() * total;
    for (const [k, w] of entries) {
      r -= w;
      if (r <= 0) return k;
    }
    return entries[entries.length - 1][0];
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  bytes(n: number): Uint8Array {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = Math.floor(this.next() * 256);
    return out;
  }
}
