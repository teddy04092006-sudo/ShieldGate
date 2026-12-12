import { Limiter, Result, RedisGetter } from './types';
const LUA = `
local win=tonumber(ARGV[1]); local max=tonumber(ARGV[2]); local now=tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE',KEYS[1],0,now-win)
local c=redis.call('ZCARD',KEYS[1])
if c<max then redis.call('ZADD',KEYS[1],now,ARGV[4]); redis.call('PEXPIRE',KEYS[1],win); return {1,max-c-1} end
return {0,0}`;
/** Sliding-window log. Exact count. Time O(k) amortised (k = evicted entries), Space O(maxRequests) per key. */
export class SlidingWindowLimiter implements Limiter {
  readonly name = 'sliding-window' as const;
  private mem = new Map<string, number[]>();
  constructor(private windowSizeMs: number, private maxRequests: number, private getRedis: RedisGetter) {}
  async consume(key: string): Promise<Result> {
    const now = Date.now(), r = this.getRedis();
    if (r) {
      try {
        const id = `${now}-${Math.random().toString(36).slice(2)}`;
        const [ok, rem] = (await r.eval(LUA, 1, 'sw:' + key, this.windowSizeMs, this.maxRequests, now, id)) as [number, number];
        return { allowed: ok === 1, remaining: rem, limit: this.maxRequests };
      } catch { /* fall through */ }
    }
    const arr = this.mem.get(key) ?? [];
    const cut = now - this.windowSizeMs;
    let i = 0;
    while (i < arr.length && arr[i] <= cut) i++;
    if (i) arr.splice(0, i);
    const allowed = arr.length < this.maxRequests;
    if (allowed) arr.push(now);
    this.mem.set(key, arr);
    return { allowed, remaining: Math.max(0, this.maxRequests - arr.length), limit: this.maxRequests };
  }
}
