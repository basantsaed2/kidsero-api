/**
 * Fixed-window counter for Socket.IO handshakes per client IP.
 *
 * In memory and per instance, exactly like the express-rate-limit memory store
 * the HTTP limiters use today (docs/SCALING.md: move both to a shared store
 * before running a second instance). Expired windows are pruned as it goes, so
 * memory stays bounded by the number of IPs seen in one window.
 */
export class HandshakeLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  private nextPruneAt = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now
  ) {}

  /** Counts one attempt; false when the IP is over the limit in the current window. */
  take(key: string): boolean {
    const t = this.now();
    this.prune(t);
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= t) {
      this.hits.set(key, { count: 1, resetAt: t + this.windowMs });
      return true;
    }
    entry.count++;
    return entry.count <= this.limit;
  }

  get size(): number {
    return this.hits.size;
  }

  private prune(t: number): void {
    if (t < this.nextPruneAt) return;
    for (const [key, entry] of this.hits) if (entry.resetAt <= t) this.hits.delete(key);
    this.nextPruneAt = t + this.windowMs;
  }
}
