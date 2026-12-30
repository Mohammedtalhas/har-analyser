/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Finding } from '../components/ui';

export class ParseError extends Error {}
type Json = any;

export interface Req {
  id: number;
  method: string;
  /** URL with every query value, password and token-like part hidden. Safe to show. */
  url: string;
  host: string;
  path: string;
  status: number;
  type: string;
  /** Milliseconds from the first request. */
  start: number;
  time: number;
  wait: number;
  /** Bytes over the network. */
  transfer: number;
  /** Bytes after decompression. */
  size: number;
  compressed: boolean;
  cached: boolean;
  /** Identifies an identical request. Holds raw values, so never display it. */
  key: string;
}

export interface HarReport {
  requests: Req[];
  duration: number;
  transfer: number;
}

const HIDDEN = '[hidden]';
const JWT = /eyJ[\w-]{5,}\.[\w-]{5,}(\.[\w-]*)?/g;
/** Header values that are useful for debugging and carry no identity. Everything else is hidden. */
const SAFE_HEADERS = new Set([
  'accept', 'accept-encoding', 'accept-language', 'accept-ranges', 'age', 'cache-control', 'connection',
  'content-encoding', 'content-length', 'content-type', 'date', 'expires', 'host', 'last-modified', 'pragma',
  'transfer-encoding', 'vary',
]);

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** A path part that looks like a secret or an identifier rather than a word. */
const looksSecret = (part: string) =>
  part.length >= 24 && /\d/.test(part) && /[a-z]/i.test(part) && !/\.(js|mjs|css|png|jpe?g|svg|webp|woff2?|json|html)$/i.test(part);

/** Hide credentials, query values, fragments and token-like path parts. */
export function cleanUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return HIDDEN;
  }
  if (u.protocol === 'data:' || u.protocol === 'blob:') return `${u.protocol}${HIDDEN}`;
  const path = u.pathname
    .split('/')
    .map((p) => {
      let plain = p;
      try {
        plain = decodeURIComponent(p);
      } catch {
        /* keep as is */
      }
      return plain.search(JWT) !== -1 || plain.includes('@') || looksSecret(plain) ? HIDDEN : p;
    })
    .join('/');
  const names = [...u.searchParams.keys()].map((k) => `${looksSecret(k) || k.search(JWT) !== -1 ? HIDDEN : k}=${HIDDEN}`);
  return `${u.protocol}//${u.host}${path}${names.length ? `?${names.join('&')}` : ''}`;
}

function entriesOf(raw: unknown): Json[] {
  const entries = (raw as Json)?.log?.entries;
  if (!Array.isArray(entries)) throw new ParseError('This is not a HAR file: it has no log.entries list.');
  const ok = entries.filter((e) => e && typeof e.request?.url === 'string' && e.response);
  if (!ok.length) throw new ParseError('This HAR file has no requests in it.');
  return ok;
}

const header = (list: Json, name: string): string =>
  String((Array.isArray(list) ? list : []).find((h: Json) => String(h?.name).toLowerCase() === name)?.value ?? '');

function kind(mime: string, url: string): string {
  const m = mime.toLowerCase();
  if (/json|graphql/.test(m)) return 'API';
  if (/javascript|ecmascript/.test(m)) return 'Script';
  if (/css/.test(m)) return 'Style';
  if (/^image\//.test(m)) return 'Image';
  if (/font/.test(m) || /\.(woff2?|ttf|otf)(\?|$)/.test(url)) return 'Font';
  if (/html/.test(m)) return 'Page';
  if (/^(audio|video)\//.test(m)) return 'Media';
  return 'Other';
}

export function parseHar(raw: unknown): HarReport {
  const entries = entriesOf(raw);
  const started = entries.map((e) => Date.parse(e.startedDateTime));
  const first = started.reduce((m, t) => (Number.isFinite(t) ? Math.min(m, t) : m), Infinity);
  const requests = entries.map((e, id): Req => {
    const { request: q, response: r } = e;
    const url = cleanUrl(q.url);
    const m = /^[a-z]+:\/\/([^/]*)(.*)$/.exec(url);
    const size = num(r.content?.size);
    const cached = Boolean(e._fromCache) || Boolean(r._fromDiskCache) || r.status === 304;
    // Chrome records the exact transfer size; elsewhere it is headers plus body, where -1 means unknown.
    const known = typeof r._transferSize === 'number' && r._transferSize >= 0;
    const transfer = known ? r._transferSize : r.bodySize >= 0 ? num(r.bodySize) + num(r.headersSize) : cached ? 0 : size;
    return {
      id,
      method: String(q.method ?? 'GET').toUpperCase(),
      url,
      host: m?.[1] ?? 'inline data',
      path: m?.[2] || '/',
      status: num(r.status),
      type: kind(String(r.content?.mimeType ?? ''), q.url),
      start: Number.isFinite(started[id]) ? started[id] - first : 0,
      time: num(e.time),
      wait: num(e.timings?.wait),
      transfer,
      size,
      compressed: /gzip|br|zstd|deflate/.test(header(r.headers, 'content-encoding')),
      cached,
      key: `${q.method} ${q.url} ${q.postData?.text ?? ''}`,
    };
  });
  return {
    requests: requests.sort((a, b) => a.start - b.start),
    duration: requests.reduce((d, r) => Math.max(d, r.start + r.time), 0),
    transfer: requests.reduce((s, r) => s + r.transfer, 0),
  };
}

export interface Duplicate {
  request: Req;
  count: number;
  /** Time spent on every copy after the first. */
  wasted: number;
}

export function duplicates(requests: Req[]): Duplicate[] {
  const groups = new Map<string, Req[]>();
  for (const r of requests) {
    if (r.method === 'OPTIONS' || r.host === 'inline data') continue;
    const g = groups.get(r.key);
    if (g) g.push(r);
    else groups.set(r.key, [r]);
  }
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({ request: g[0], count: g.length, wasted: g.slice(1).reduce((s, r) => s + r.time, 0) }))
    .sort((a, b) => b.count - a.count || b.wasted - a.wasted);
}

const SLOW = 1000;
const LARGE = 500 * 1024;
const TEXT = new Set(['API', 'Script', 'Style', 'Page']);

export const isSlow = (r: Req) => r.time >= SLOW;
export const isLarge = (r: Req) => r.transfer >= LARGE;
export const isFailed = (r: Req) => r.status === 0 || r.status >= 400;

export function findings(report: HarReport, fmtBytes: (n: number) => string, fmtMs: (n: number) => string): Finding[] {
  const out: Finding[] = [];
  const name = (r: Req) => `${r.method} ${r.host}${r.path.split('?')[0]}`;
  for (const r of report.requests) {
    if (isFailed(r))
      out.push({
        severity: r.status >= 500 ? 'high' : 'medium',
        title: name(r),
        detail: r.status ? `Failed with status ${r.status}.` : 'No response. It was blocked, cancelled or lost its connection.',
      });
    if (isSlow(r))
      out.push({
        severity: r.time >= SLOW * 3 ? 'high' : 'medium',
        title: name(r),
        detail:
          r.wait > r.time * 0.6
            ? `Took ${fmtMs(r.time)}, of which ${fmtMs(r.wait)} was waiting for the server. Look at the backend first.`
            : `Took ${fmtMs(r.time)}, mostly connecting, queueing or downloading rather than waiting for the server.`,
      });
    if (isLarge(r))
      out.push({ severity: 'medium', title: name(r), detail: `Downloaded ${fmtBytes(r.transfer)}. Check whether all of it is needed.` });
    if (TEXT.has(r.type) && !r.compressed && !r.cached && r.status === 200 && r.size > 10 * 1024 && r.transfer >= r.size * 0.9)
      out.push({ severity: 'medium', title: name(r), detail: `${fmtBytes(r.size)} of text sent without compression. Turn on gzip or Brotli.` });
  }
  for (const d of duplicates(report.requests))
    out.push({
      severity: d.count > 3 ? 'medium' : 'low',
      title: name(d.request),
      detail: `The same request was sent ${d.count} times. Repeats took ${fmtMs(d.wasted)} in total. Expected if you were polling.`,
    });
  return out;
}

/**
 * Copy of a HAR that keeps only timings, sizes, statuses, known-safe headers and cleaned URLs.
 * It is built up from allowed fields, so anything unexpected is left out rather than leaked.
 */
export function cleanHar(raw: unknown): object {
  const headers = (list: Json) =>
    (Array.isArray(list) ? list : []).map((h: Json) => {
      const name = String(h?.name);
      return { name, value: SAFE_HEADERS.has(name.toLowerCase()) ? String(h?.value) : HIDDEN };
    });
  const n = (v: unknown) => (typeof v === 'number' ? v : -1);
  const TIMINGS = ['blocked', 'dns', 'connect', 'ssl', 'send', 'wait', 'receive'];
  return {
    log: {
      version: '1.2',
      creator: { name: 'HAR Analyser (cleaned)', version: '1' },
      entries: entriesOf(raw).map((e) => {
        const { request: q, response: r } = e;
        const url = cleanUrl(q.url);
        return {
          startedDateTime: String(e.startedDateTime),
          time: n(e.time),
          request: {
            method: String(q.method),
            url,
            httpVersion: String(q.httpVersion ?? ''),
            headers: headers(q.headers),
            queryString: [],
            cookies: [],
            headersSize: n(q.headersSize),
            bodySize: n(q.bodySize),
          },
          response: {
            status: n(r.status),
            statusText: '',
            httpVersion: String(r.httpVersion ?? ''),
            headers: headers(r.headers),
            cookies: [],
            content: { size: n(r.content?.size), mimeType: String(r.content?.mimeType ?? '') },
            redirectURL: '',
            headersSize: n(r.headersSize),
            bodySize: n(r.bodySize),
            ...(typeof r._transferSize === 'number' ? { _transferSize: r._transferSize } : {}),
          },
          cache: {},
          timings: Object.fromEntries(TIMINGS.map((k) => [k, n(e.timings?.[k])])),
        };
      }),
    },
  };
}
