import { Limiter, Result, RedisGetter } from './types';
const LUA = `
local cap=tonumber(ARGV[1]); local rate=tonumber(ARGV[2]); local now=tonumber(ARGV[3])
local d=redis.call('HMGET',KEYS[1],'l','ts'); local l=tonumber(d[1]); local ts=tonumber(d[2])
if l==nil then l=0; ts=now end
l=math.max(0,l-(now-ts)/1000*rate)
local ok=0
if l+1<=cap then l=l+1; ok=1 end
redis.call('HSET',KEYS[1],'l',l,'ts',now)
redis.call('PEXPIRE',KEYS[1],math.ceil(cap/rate*1000)+1000)
return {ok,tostring(cap-l)}`;
/**
 * Leaky bucket (as a meter): the bucket "level" drains at a constant `leakRate`/s;
 * a request is admitted only if it fits => output is smoothed to leakRate.
 * Time O(1), Space O(1) per key.
 */
export class LeakyBucketLimiter implements Limiter {
  readonly name = 'leaky-bucket' as const;
  private mem = new Map<string, { l: number; ts: number }>();
  constructor(private capacity: number, private leakRate: number, private getRedis: RedisGetter) {}
  async consume(key: string): Promise<Result> {
    const now = Date.now(), r = this.getRedis();
    if (r) {
      try {
        const [ok, rem] = (await r.eval(LUA, 1, 'lb:' + key, this.capacity, this.leakRate, now)) as [number, string];
        return { allowed: ok === 1, remaining: Math.floor(parseFloat(rem)), limit: this.capacity };
      } catch { /* fall through */ }
    }
    const s = this.mem.get(key) ?? { l: 0, ts: now };
    s.l = Math.max(0, s.l - ((now - s.ts) / 1000) * this.leakRate);
    s.ts = now;
    const allowed = s.l + 1 <= this.capacity;
    if (allowed) s.l += 1;
    this.mem.set(key, s);
    return { allowed, remaining: Math.floor(this.capacity - s.l), limit: this.capacity };
  }
}
