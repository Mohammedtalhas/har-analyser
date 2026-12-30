import { describe, expect, it } from 'vitest';
import { cleanHar, cleanUrl, duplicates, findings, parseHar } from './har';
import { fmtBytes, fmtMs } from './format';
import { sampleHar } from './sample';

const SECRET = 'TOPSECRET';
const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abcDEF_123';
const entry = (over: Record<string, unknown> = {}, url = 'https://a.test/x') => ({
  startedDateTime: '2026-01-01T00:00:00.000Z',
  time: 10,
  request: { method: 'GET', url, headers: [] },
  response: { status: 200, headers: [], content: { size: 5, mimeType: 'application/json' }, bodySize: 5, headersSize: -1 },
  timings: { wait: 5 },
  ...over,
});
const har = (...entries: unknown[]) => ({ log: { entries } });

describe('cleanUrl', () => {
  it('hides every query value, credentials and fragment', () => {
    const u = cleanUrl(`https://user:${SECRET}@a.test/p?q=${SECRET}&page=2#${SECRET}`);
    expect(u).toBe('https://a.test/p?q=[hidden]&page=[hidden]');
  });
  it('hides tokens, emails and long ids in the path but keeps words and hashed assets', () => {
    expect(cleanUrl(`https://a.test/reset/${jwt}`)).toBe('https://a.test/reset/[hidden]');
    expect(cleanUrl('https://a.test/u/me%40mail.test/x')).toBe('https://a.test/u/[hidden]/x');
    expect(cleanUrl('https://a.test/s/9f8e7d6c5b4a39281706f5e4d3c2b1a0')).toBe('https://a.test/s/[hidden]');
    expect(cleanUrl('https://a.test/v1/products/42')).toBe('https://a.test/v1/products/42');
    expect(cleanUrl('https://a.test/assets/main-9f8e7d6c5b4a39281706.js')).toContain('main-9f8e');
  });
  it('drops inline data and unparseable addresses', () => {
    expect(cleanUrl(`data:text/plain,${SECRET}`)).not.toContain(SECRET);
    expect(cleanUrl(SECRET)).not.toContain(SECRET);
  });
});

describe('cleanHar', () => {
  it('leaves no secret anywhere, including in fields it does not know', () => {
    const e = entry({}, `https://u:${SECRET}@a.test/${jwt}?t=${SECRET}#${SECRET}`) as any;
    const h = ['Authorization', 'Cookie', 'X-Api-Key', 'Referer', 'X-Custom'].map((name) => ({ name, value: SECRET }));
    Object.assign(e.request, { headers: h, cookies: [{ name: 's', value: SECRET }], queryString: [{ name: 't', value: SECRET }], postData: { text: SECRET } });
    Object.assign(e.response, { headers: [{ name: 'Set-Cookie', value: SECRET }], cookies: [{ value: SECRET }], redirectURL: SECRET, statusText: SECRET, _error: SECRET });
    e.response.content.text = SECRET;
    Object.assign(e, { serverIPAddress: SECRET, _webSocketMessages: [{ data: SECRET }], _initiator: { url: SECRET }, comment: SECRET });
    const out = JSON.stringify(cleanHar({ log: { entries: [e], pages: [{ title: SECRET }] } }));
    expect(out).not.toContain(SECRET);
    expect(out).not.toContain('eyJ');
  });
  it('can be opened again with the same timings', () => {
    const a = parseHar(sampleHar);
    const b = parseHar(cleanHar(sampleHar));
    expect(b.duration).toBe(a.duration);
    expect(b.transfer).toBe(a.transfer);
  });
});

describe('parseHar', () => {
  it('rejects other JSON', () => {
    expect(() => parseHar({})).toThrow(/not a HAR/);
    expect(() => parseHar(null)).toThrow(/not a HAR/);
    expect(() => parseHar(har())).toThrow(/no requests/);
  });
  it('treats -1 sizes as unknown and cache hits as free', () => {
    const r = entry() as any;
    r.response = { ...r.response, bodySize: -1, content: { size: 900 } };
    expect(parseHar(har(r)).requests[0].transfer).toBe(900);
    expect(parseHar(har({ ...r, _fromCache: 'disk' })).requests[0].transfer).toBe(0);
  });
  it('only calls exact repeats duplicates', () => {
    const { requests } = parseHar(har(entry(), entry(), entry({}, 'https://a.test/x?p=1'), entry({}, 'https://a.test/x?p=2')));
    expect(duplicates(requests)).toMatchObject([{ count: 2, wasted: 10 }]);
  });
  it('finds the problems planted in the sample', () => {
    const text = findings(parseHar(sampleHar), fmtBytes, fmtMs).map((f) => `${f.title} ${f.detail}`).join('\n');
    expect(text).toMatch(/products.*waiting for the server/);
    expect(text).toMatch(/recommendations.*503/);
    expect(text).toMatch(/cart.*3 times/);
    expect(text).toMatch(/app\.css.*without compression/);
    expect(text).not.toContain('sample-secret');
  });
});
