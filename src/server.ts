import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import Redis from 'ioredis';
import { LimiterManager, Algo } from './algorithms';
import { forward, nodes, lb, LbMode } from './proxy';
import { Metrics } from './metrics';
import { services, startUpstreams } from './simulator/upstreams';

const PORT = Number(process.env.PORT || 3000);
let redis: Redis | null = null;
let store: 'redis' | 'memory' = 'memory';
async function initRedis() {
  if (!process.env.REDIS_URL) return;
  const r = new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, retryStrategy: () => null, enableOfflineQueue: false });
  r.on('error', () => {});
  try { await r.connect(); redis = r; store = 'redis'; } catch { console.warn('[ShieldGate] Redis unavailable -> In-Memory fallback'); }
}
const limiter = new LimiterManager(() => (redis && redis.status === 'ready' ? redis : null));
const metrics = new Metrics();
let blastTimer: NodeJS.Timeout | null = null;
let blastRate = 0;

const app = express();
app.use('/admin', express.json());

// ---- Gateway: rate limit -> load balance -> circuit breaker -> upstream ----
app.use('/api', (req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', c => chunks.push(c));
  req.on('end', async () => {
    const rl = await limiter.consume(req.ip || 'global');
    metrics.remaining = rl.remaining;
    res.setHeader('X-RateLimit-Limit', rl.limit);
    res.setHeader('X-RateLimit-Remaining', rl.remaining);
    if (!rl.allowed) { metrics.blocked++; res.setHeader('Retry-After', '1'); return void res.status(429).json({ error: 'Too Many Requests' }); }
    const r = await forward(req, Buffer.concat(chunks));
    if (!r) { metrics.errors++; return void res.status(503).json({ error: 'No healthy upstream' }); }
    metrics.allowed++;
    const h = { ...r.headers } as Record<string, any>;
    delete h['transfer-encoding']; delete h['connection'];
    res.writeHead(r.status, { ...h, 'x-upstream': r.node });
    res.end(r.data);
  });
});

// ---- Admin / hot config ----
const state = () => ({
  algorithm: limiter.algorithm, limit: limiter.limit, lb: lb.mode, store, blasting: blastRate,
  upstreams: nodes.map(n => ({ name: n.name, port: n.port, weight: n.weight, state: n.breaker.state, down: services.find(s => s.name === n.name)!.down, active: n.active, total: n.total })),
});
app.get('/admin/state', (_q, r) => r.json(state()));
app.post('/admin/config', (q, r) => {
  const { algorithm, limit, lb: mode } = q.body || {};
  if (algorithm && !['token-bucket', 'sliding-window', 'leaky-bucket'].includes(algorithm)) return void r.status(400).json({ error: 'bad algorithm' });
  limiter.configure(algorithm as Algo, Number(limit) || undefined);
  if (mode === 'weighted-round-robin' || mode === 'least-connections') lb.mode = mode as LbMode;
  r.json(state());
});
app.post('/admin/upstreams/:name/down', (q, r) => {
  const s = services.find(x => x.name === q.params.name);
  if (!s) return void r.sendStatus(404);
  s.down = !!q.body.down; r.json(state());
});
app.post('/admin/blast', (q, r) => {
  blastRate = Math.max(0, Math.min(1000, Number(q.body.rate) || 0));
  if (blastTimer) clearInterval(blastTimer);
  blastTimer = null;
  if (blastRate > 0) {
    let acc = 0;
    blastTimer = setInterval(() => {
      acc += blastRate / 10;
      const n = Math.floor(acc); acc -= n;
      for (let i = 0; i < n; i++) fetch(`http://127.0.0.1:${PORT}/api/work`).then(x => x.arrayBuffer()).catch(() => {});
    }, 100);
  }
  r.json(state());
});
app.use(express.static(path.join(__dirname, '..', 'public')));

// ---- WebSocket real-time metrics (1 frame / second) ----
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
setInterval(() => {
  const msg = JSON.stringify({ t: Date.now(), ...metrics.tick(), remaining: metrics.remaining, ...state() });
  for (const c of wss.clients) if (c.readyState === WebSocket.OPEN) c.send(msg);
}, 1000);

(async () => {
  await initRedis();
  startUpstreams();
  server.listen(PORT, () => console.log(`ShieldGate on http://localhost:${PORT}  (store: ${store}, upstreams: 4001-4003)`));
})();
