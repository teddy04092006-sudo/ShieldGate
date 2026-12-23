import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LeakyBucketLimiter } from './leakyBucket';

const noRedis = () => null;

describe('LeakyBucketLimiter (in-memory fallback)', () => {
  it('admits requests up to capacity and rejects overflow', async () => {
    const limiter = new LeakyBucketLimiter(2, 1, noRedis);

    const r1 = await limiter.consume('user-1');
    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);

    const r2 = await limiter.consume('user-1');
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);

    const r3 = await limiter.consume('user-1');
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);
  });

  it('drains the bucket at leakRate/s to admit subsequent requests', async () => {
    const limiter = new LeakyBucketLimiter(1, 20, noRedis);

    const r1 = await limiter.consume('user-2');
    assert.equal(r1.allowed, true);

    const rBlocked = await limiter.consume('user-2');
    assert.equal(rBlocked.allowed, false);

    await new Promise((resolve) => setTimeout(resolve, 65));
    const rAfterDrain = await limiter.consume('user-2');
    assert.equal(rAfterDrain.allowed, true);
  });
});
