export type BreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';
/** CLOSED -> (5 consecutive failures) -> OPEN -> (15s) -> HALF_OPEN -> probe ok -> CLOSED / probe fails -> OPEN */
export class CircuitBreaker {
  state: BreakerState = 'CLOSED';
  private fails = 0; private openedAt = 0; private probing = false;
  constructor(private threshold = 5, private openMs = 15000) {}
  /** Non-mutating: can this upstream be considered by the load balancer? */
  peek(): boolean {
    if (this.state === 'CLOSED') return true;
    if (this.state === 'OPEN') return Date.now() - this.openedAt >= this.openMs;
    return !this.probing;
  }
  /** Called for the chosen upstream right before forwarding. */
  acquire() {
    if (this.state === 'OPEN') this.state = 'HALF_OPEN';
    if (this.state === 'HALF_OPEN') this.probing = true;
  }
  success() { this.fails = 0; this.probing = false; this.state = 'CLOSED'; }
  failure() {
    this.probing = false;
    if (this.state === 'HALF_OPEN' || ++this.fails >= this.threshold) { this.state = 'OPEN'; this.openedAt = Date.now(); this.fails = 0; }
  }
}
