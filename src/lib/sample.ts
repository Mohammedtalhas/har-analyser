type Row = [start: number, time: number, wait: number, method: string, url: string, status: number, mime: string, size: number, transfer: number, gzip?: boolean];

const S = 'https://shop.example.com';
const A = 'https://api.example.com';
const rows: Row[] = [
  [0, 320, 260, 'GET', `${S}/`, 200, 'text/html', 18400, 5200, true],
  [340, 410, 90, 'GET', `${S}/assets/app.js`, 200, 'application/javascript', 1840000, 612000, true],
  [345, 120, 60, 'GET', `${S}/assets/app.css`, 200, 'text/css', 64000, 64300],
  [350, 95, 40, 'GET', `${S}/assets/logo.svg`, 200, 'image/svg+xml', 4200, 1900, true],
  [780, 240, 210, 'GET', `${A}/v1/me`, 200, 'application/json', 1200, 900, true],
  [785, 3650, 3590, 'GET', `${A}/v1/products?page=1&token=sample-secret`, 200, 'application/json', 412000, 412600],
  [790, 260, 230, 'GET', `${A}/v1/cart`, 200, 'application/json', 2600, 1100, true],
  [1080, 255, 220, 'GET', `${A}/v1/cart`, 200, 'application/json', 2600, 1100, true],
  [1390, 248, 215, 'GET', `${A}/v1/cart`, 200, 'application/json', 2600, 1100, true],
  [1400, 180, 150, 'GET', `${A}/v1/recommendations`, 503, 'application/json', 90, 400],
  [4460, 1320, 240, 'GET', 'https://images.example.net/hero.jpg', 200, 'image/jpeg', 2350000, 2350400],
  [4465, 210, 120, 'GET', 'https://images.example.net/thumb-1.webp', 200, 'image/webp', 24000, 24300],
  [4470, 190, 115, 'GET', 'https://images.example.net/thumb-2.webp', 200, 'image/webp', 22100, 22400],
  [4700, 90, 80, 'POST', 'https://metrics.example.org/collect', 204, '', 0, 200],
];

export const sampleHar = {
  log: {
    version: '1.2',
    entries: rows.map(([start, time, wait, method, url, status, mimeType, size, transfer, gzip]) => ({
      startedDateTime: new Date(Date.UTC(2026, 0, 1) + start).toISOString(),
      time,
      request: { method, url, headers: [{ name: 'Authorization', value: 'Bearer sample-secret' }] },
      response: {
        status,
        headers: gzip ? [{ name: 'content-encoding', value: 'gzip' }] : [],
        content: { size, mimeType },
        _transferSize: transfer,
      },
      timings: { blocked: 1, dns: -1, connect: -1, send: 1, wait, receive: Math.max(0, time - wait - 2) },
    })),
  },
};
