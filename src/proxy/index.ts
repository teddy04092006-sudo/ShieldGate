import http from 'http';
import { CircuitBreaker } from '../circuit-breaker';
import { services } from '../simulator/upstreams';

export type LbMode = 'weighted-round-robin' | 'least-connections';
export interface Node { name: string; port: number; weight: number; active: number; total: number; cw: number; breaker: CircuitBreaker }
export const nodes: Node[] = services.map(s => ({ name: s.name, port: s.port, weight: s.weight, active: 0, total: 0, cw: 0, breaker: new CircuitBreaker(5, 15000) }));
export const lb = { mode: 'weighted-round-robin' as LbMode };

/** Pick among nodes whose breaker allows traffic. WRR = nginx-style smooth weighted round robin. O(n). */
function pick(exclude: Set<Node>): Node | null {
  const c = nodes.filter(n => !exclude.has(n) && n.breaker.peek());
  if (!c.length) return null;
  if (lb.mode === 'least-connections') return c.reduce((a, b) => (b.active < a.active ? b : a));
  const sum = c.reduce((s, n) => s + n.weight, 0);
  let best = c[0];
  for (const n of c) { n.cw += n.weight; if (n.cw > best.cw) best = n; }
  best.cw -= sum;
  return best;
}

function once(n: Node, method: string, path: string, headers: http.IncomingHttpHeaders, body: Buffer) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; data: Buffer }>((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: n.port, method, path, headers: { ...headers, host: `127.0.0.1:${n.port}` }, timeout: 3000 }, res => {
      const chunks: Buffer[] = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode || 502, headers: res.headers, data: Buffer.concat(chunks) }));
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', reject);
    r.end(body);
  });
}

/** Forward with up to 2 attempts on different upstreams. Returns null if no upstream is available. */
export async function forward(req: http.IncomingMessage, body: Buffer) {
  const tried = new Set<Node>();
  for (let i = 0; i < 2; i++) {
    const n = pick(tried);
    if (!n) return null;
    tried.add(n);
    n.breaker.acquire(); n.active++;
    try {
      const r = await once(n, req.method || 'GET', req.url || '/', req.headers, body);
      if (r.status >= 500) { n.breaker.failure(); continue; }
      n.breaker.success(); n.total++;
      return { ...r, node: n.name };
    } catch { n.breaker.failure(); }
    finally { n.active--; }
  }
  return null;
}
