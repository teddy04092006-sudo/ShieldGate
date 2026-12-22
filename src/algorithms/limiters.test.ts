import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TokenBucketLimiter } from './tokenBucket';
import { SlidingWindowLimiter } from './slidingWindow';

const noRedis = () => null;

describe('Rate Limiters (in-memory fallback)', () => {
  it('TokenBucketLimiter allows bursts up to capacity and blocks once exhausted', async () => {
    const limiter = new TokenBucketLimiter(2, 1, noRedis);

    const r1 = await limiter.consume('client-a');
    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);

    const r2 = await limiter.consume('client-a');
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);

    const r3 = await limiter.consume('client-a');
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);

    // Separate key has its own independent bucket
    const rOther = await limiter.consume('client-b');
    assert.equal(rOther.allowed, true);
    assert.equal(rOther.remaining, 1);
  });

  it('SlidingWindowLimiter enforces maxRequests within the time window', async () => {
    const limiter = new SlidingWindowLimiter(100, 2, noRedis);

    const r1 = await limiter.consume('ip-1');
    const r2 = await limiter.consume('ip-1');
    const r3 = await limiter.consume('ip-1');

    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);

    await new Promise((resolve) => setTimeout(resolve, 120));
    const rAfterWindow = await limiter.consume('ip-1');
    assert.equal(rAfterWindow.allowed, true);
  });
});
