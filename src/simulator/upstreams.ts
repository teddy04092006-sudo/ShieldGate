import http from 'http';
export interface Service { name: string; port: number; weight: number; down: boolean }
export const services: Service[] = [
  { name: 'Service-Alpha', port: 4001, weight: 3, down: false },
  { name: 'Service-Beta', port: 4002, weight: 2, down: false },
  { name: 'Service-Gamma', port: 4003, weight: 1, down: false },
];
/** Zero-config mock upstreams. `down=true` makes a service answer 500 (to trip the circuit breaker). */
export function startUpstreams() {
  for (const s of services) {
    http.createServer((req, res) => {
      if (s.down) { res.writeHead(500, { 'content-type': 'application/json' }); return void res.end(JSON.stringify({ error: 'service down', service: s.name })); }
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ service: s.name, path: req.url, ts: Date.now() }));
      }, 5 + Math.random() * 25);
    }).listen(s.port);
  }
}
