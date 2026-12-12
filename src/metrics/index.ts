export class Metrics {
  allowed = 0; blocked = 0; errors = 0; remaining = 0;
  totals = { allowed: 0, blocked: 0, errors: 0 };
  /** Return and reset the per-second counters. */
  tick() {
    const s = { allowed: this.allowed, blocked: this.blocked, errors: this.errors };
    this.totals.allowed += s.allowed; this.totals.blocked += s.blocked; this.totals.errors += s.errors;
    this.allowed = this.blocked = this.errors = 0;
    return s;
  }
}
