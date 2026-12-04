// Login rate limit (prompt 15; X-SEC3; 02-STANDARDS.md §S1 abuse limits).
// A per-key failure counter with a sliding window and an injected clock —
// tests never sleep (02-STANDARDS.md §S7). The key is the client IP when
// the platform provides one, else the submitted email (see options.ts).
export interface LoginRateLimiterOptions {
  maxAttempts: number;
  windowMs: number;
  now: () => number;
}

export interface RateLimitVerdict {
  allowed: boolean;
  retryAfterMs: number;
}

export class LoginRateLimiter {
  readonly #options: LoginRateLimiterOptions;
  readonly #failures = new Map<string, number[]>();

  constructor(options: LoginRateLimiterOptions) {
    this.#options = options;
  }

  check(key: string): RateLimitVerdict {
    const now = this.#options.now();
    const failures = this.#prune(key, now);
    if (failures.length < this.#options.maxAttempts) {
      return { allowed: true, retryAfterMs: 0 };
    }
    const oldest = failures[0] ?? now;
    return { allowed: false, retryAfterMs: Math.max(1, this.#options.windowMs - (now - oldest)) };
  }

  recordFailure(key: string): void {
    const now = this.#options.now();
    const failures = this.#prune(key, now);
    failures.push(now);
    this.#failures.set(key, failures);
  }

  // A successful login clears the counter for its key.
  reset(key: string): void {
    this.#failures.delete(key);
  }

  #prune(key: string, now: number): number[] {
    const kept = (this.#failures.get(key) ?? []).filter((at) => now - at < this.#options.windowMs);
    if (kept.length === 0) this.#failures.delete(key);
    else this.#failures.set(key, kept);
    return kept;
  }
}
