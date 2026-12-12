import { Limiter, Result, RedisGetter } from './types';
// Atomic refill + consume in one Lua call (no race between GET and SET).
const LUA = `
local cap=tonumber(ARGV[1]); local rate=tonumber(ARGV[2]); local now=tonumber(ARGV[3])
local d=redis.call('HMGET',KEYS[1],'t','ts'); local t=tonumber(d[1]); local ts=tonumber(d[2])
if t==nil then t=cap; ts=now end
t=math.min(cap,t+(now-ts)/1000*rate)
local ok=0
if t>=1 then t=t-1; ok=1 end
redis.call('HSET',KEYS[1],'t',t,'ts',now)
redis.call('PEXPIRE',KEYS[1],math.ceil(cap/rate*1000)+1000)
return {ok,tostring(t)}`;
/** Time O(1), Space O(1) per key. Allows bursts up to `capacity`, long-run rate = refillRate/s. */
export class TokenBucketLimiter implements Limiter {
  readonly name = 'token-bucket' as const;
  private mem = new Map<string, { t: number; ts: number }>();
  constructor(private capacity: number, private refillRate: number, private getRedis: RedisGetter) {}
  async consume(key: string): Promise<Result> {
    const now = Date.now(), r = this.getRedis();
    if (r) {
      try {
        const [ok, t] = (await r.eval(LUA, 1, 'tb:' + key, this.capacity, this.refillRate, now)) as [number, string];
        return { allowed: ok === 1, remaining: Math.floor(parseFloat(t)), limit: this.capacity };
      } catch { /* fall through to memory */ }
    }
    const s = this.mem.get(key) ?? { t: this.capacity, ts: now };
    s.t = Math.min(this.capacity, s.t + ((now - s.ts) / 1000) * this.refillRate);
    s.ts = now;
    const allowed = s.t >= 1;
    if (allowed) s.t -= 1;
    this.mem.set(key, s);
    return { allowed, remaining: Math.floor(s.t), limit: this.capacity };
  }
}
