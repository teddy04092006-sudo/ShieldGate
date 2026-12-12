import { Algo, Limiter, Result, RedisGetter } from './types';
import { TokenBucketLimiter } from './tokenBucket';
import { SlidingWindowLimiter } from './slidingWindow';
import { LeakyBucketLimiter } from './leakyBucket';
export * from './types';

/** Holds the active limiter; swapping algorithm/threshold is instant (hot reload, no restart). */
export class LimiterManager {
  algorithm: Algo = 'token-bucket';
  limit = 20; // requests per second
  private limiter!: Limiter;
  constructor(private getRedis: RedisGetter) { this.build(); }
  private build() {
    const l = this.limit, g = this.getRedis;
    this.limiter = this.algorithm === 'token-bucket' ? new TokenBucketLimiter(l, l, g)
      : this.algorithm === 'sliding-window' ? new SlidingWindowLimiter(1000, l, g)
      : new LeakyBucketLimiter(l, l, g);
  }
  configure(algorithm?: Algo, limit?: number) {
    if (algorithm) this.algorithm = algorithm;
    if (limit && limit > 0) this.limit = Math.floor(limit);
    this.build();
  }
  consume(key: string): Promise<Result> { return this.limiter.consume(key); }
}
