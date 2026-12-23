import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Metrics } from './index';

describe('Metrics', () => {
  it('accumulates totals and resets per-second counters on tick()', () => {
    const m = new Metrics();
    m.allowed = 12;
    m.blocked = 3;
    m.errors = 1;

    const first = m.tick();
    assert.deepEqual(first, { allowed: 12, blocked: 3, errors: 1 });
    assert.equal(m.allowed, 0);
    assert.equal(m.blocked, 0);
    assert.equal(m.errors, 0);
    assert.deepEqual(m.totals, { allowed: 12, blocked: 3, errors: 1 });

    m.allowed = 5;
    const second = m.tick();
    assert.deepEqual(second, { allowed: 5, blocked: 0, errors: 0 });
    assert.deepEqual(m.totals, { allowed: 17, blocked: 3, errors: 1 });
  });
});
