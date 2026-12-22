import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CircuitBreaker } from './index';

describe('CircuitBreaker', () => {
  it('starts in CLOSED state and allows requests', () => {
    const cb = new CircuitBreaker(3, 100);
    assert.equal(cb.state, 'CLOSED');
    assert.equal(cb.peek(), true);
  });

  it('transitions to OPEN after reaching the failure threshold', () => {
    const cb = new CircuitBreaker(3, 5000);
    cb.failure();
    cb.failure();
    assert.equal(cb.state, 'CLOSED');

    cb.failure();
    assert.equal(cb.state, 'OPEN');
    assert.equal(cb.peek(), false);
  });

  it('transitions to HALF_OPEN after openMs elapses and closes on success', async () => {
    const cb = new CircuitBreaker(2, 25);
    cb.failure();
    cb.failure();
    assert.equal(cb.state, 'OPEN');

    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(cb.peek(), true);

    cb.acquire();
    assert.equal(cb.state, 'HALF_OPEN');
    assert.equal(cb.peek(), false);

    cb.success();
    assert.equal(cb.state, 'CLOSED');
    assert.equal(cb.peek(), true);
  });

  it('re-opens immediately if probe fails in HALF_OPEN', async () => {
    const cb = new CircuitBreaker(1, 20);
    cb.failure();
    assert.equal(cb.state, 'OPEN');

    await new Promise((resolve) => setTimeout(resolve, 35));
    cb.acquire();
    assert.equal(cb.state, 'HALF_OPEN');

    cb.failure();
    assert.equal(cb.state, 'OPEN');
  });
});
