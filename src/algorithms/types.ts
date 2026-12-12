import type Redis from 'ioredis';
export type Algo = 'token-bucket' | 'sliding-window' | 'leaky-bucket';
export interface Result { allowed: boolean; remaining: number; limit: number }
export interface Limiter { readonly name: Algo; consume(key: string): Promise<Result> }
/** Returns a ready Redis client, or null => limiter falls back to In-Memory store. */
export type RedisGetter = () => Redis | null;
