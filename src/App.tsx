import { useMemo, useState } from 'react';
import { Shell } from './components/Shell';
import { Card, Findings, More, Tabs, Tiles } from './components/ui';
import { cleanHar, duplicates, findings, isFailed, isLarge, isSlow, parseHar, ParseError, type HarReport, type Req } from './lib/har';
import { fmtBytes, fmtMs } from './lib/format';
import { sampleHar } from './lib/sample';
import { track } from './lib/analytics';

interface Loaded {
  name: string;
  raw: unknown;
  report: HarReport;
}

export default function App() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = (raw: unknown, name: string, source: 'file' | 'sample') => {
    setData({ name, raw, report: parseHar(raw) });
    setError(null);
    track('report_loaded', { source, format: 'har' });
  };
  const open = async ([file]: File[]) => {
    try {
      // Some tools save HAR files with a byte order mark, which JSON.parse rejects.
      load(JSON.parse((await file.text()).replace(/^\uFEFF/, '')), file.name, 'file');
    } catch (e) {
      track('report_failed', { source: 'file' });
      setError(e instanceof ParseError ? e.message : `${file.name} is not valid JSON, or is too large for this browser.`);
    }
  };

  return (
    <Shell
      accept=".har,.json,application/json"
      meta={data?.name}
      error={error}
      onDismiss={() => setError(null)}
      onFiles={open}
      onSample={() => load(sampleHar, 'Sample', 'sample')}
      prompt="Drop a HAR file here"
      help={
        <>
          <h3>Recording a HAR file</h3>
          <dl>
            <dt>Chrome, Edge</dt>
            <dd>Open dev tools → Network, reload the page, then choose Export HAR</dd>
            <dt>Firefox</dt>
            <dd>Network → right-click a request → Save All As HAR</dd>
            <dt>Mobile apps</dt>
            <dd>Export a session as HAR from Charles, Proxyman or a similar proxy</dd>
          </dl>
          <p className="muted small">
            HAR files often hold login tokens and personal data. This page hides query values and never shows headers, cookies
            or bodies.
          </p>
        </>
      }
    >
      {data && <Report key={data.name + data.report.requests.length} data={data} />}
    </Shell>
  );
}

function Report({ data }: { data: Loaded }) {
  const { report } = data;
  const { requests } = report;
  const items = useMemo(() => findings(report, fmtBytes, fmtMs), [report]);
  const dupes = useMemo(() => duplicates(requests), [requests]);
  const hosts = useMemo(() => {
    const m = new Map<string, { host: string; count: number; transfer: number; slowest: number }>();
    for (const r of requests) {
      const h = m.get(r.host) ?? { host: r.host, count: 0, transfer: 0, slowest: 0 };
      m.set(r.host, { ...h, count: h.count + 1, transfer: h.transfer + r.transfer, slowest: Math.max(h.slowest, r.time) });
    }
    return [...m.values()].sort((a, b) => b.transfer - a.transfer);
  }, [requests]);

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(cleanHar(data.raw), null, 1)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cleaned.har';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <>
      <Tiles
        items={[
          { label: 'Requests', value: requests.length.toLocaleString(), note: `${hosts.length} hosts` },
          { label: 'Downloaded', value: fmtBytes(report.transfer) },
          { label: 'Total time', value: fmtMs(report.duration), note: 'First request to last response' },
          { label: 'Slow', value: requests.filter(isSlow).length, note: 'Over 1 second' },
          { label: 'Repeated', value: dupes.reduce((s, d) => s + d.count - 1, 0), note: 'Identical requests' },
          { label: 'Failed', value: requests.filter(isFailed).length },
        ]}
      />
      <Findings items={items} empty="No slow, failed, oversized or repeated requests found." />
      <Requests report={report} />
      <Card title="Hosts" note="By download size">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Host</th>
                <th className="num">Requests</th>
                <th className="num">Slowest</th>
                <th className="num">Size</th>
              </tr>
            </thead>
            <tbody>
              {hosts.slice(0, 30).map((h) => (
                <tr key={h.host}>
                  <td className="wrap">{h.host}</td>
                  <td className="num">{h.count}</td>
                  <td className="num">{fmtMs(h.slowest)}</td>
                  <td className="num strong">{fmtBytes(h.transfer)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Share it more safely">
        <p className="muted">
          Download a copy without cookies, request and response bodies, query values or sensitive headers. Host names and
          paths are kept, so look through it before sending it to anyone.
        </p>
        <button type="button" className="btn" onClick={download}>
          Download cleaned HAR
        </button>
      </Card>
    </>
  );
}

type Filter = 'all' | 'slow' | 'large' | 'failed';
const FILTERS: Record<Filter, (r: Req) => boolean> = { all: () => true, slow: isSlow, large: isLarge, failed: isFailed };

function Requests({ report }: { report: HarReport }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<'start' | 'time' | 'transfer'>('start');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(50);
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const list = report.requests.filter((r) => FILTERS[filter](r) && (!q || `${r.method} ${r.url} ${r.status} ${r.type}`.toLowerCase().includes(q)));
    return sort === 'start' ? list : list.sort((a, b) => b[sort] - a[sort]);
  }, [report, filter, sort, q]);
  const total = Math.max(1, report.duration);

  return (
    <Card title="Requests" note={`${rows.length.toLocaleString()} shown`}>
      <div className="toolbar">
        <Tabs label="Filter requests" value={filter} onChange={setFilter} options={[['all', 'All'], ['slow', 'Slow'], ['large', 'Large'], ['failed', 'Failed']]} />
        <input type="search" aria-label="Search requests" placeholder="Filter by host, path, status or type" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Sort requests" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="start">In order</option>
          <option value="time">Slowest first</option>
          <option value="transfer">Largest first</option>
        </select>
      </div>
      <div className="table-wrap">
        <table className="data-table requests">
          <thead>
            <tr>
              <th>Request</th>
              <th className="num">Status</th>
              <th className="num">Size</th>
              <th className="num">Time</th>
              <th className="bar-col">Timeline (dark = waiting for server)</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((r) => (
              <tr key={r.id}>
                <td>
                  <div className="truncate" title={r.url}>
                    <span className="mono muted">{r.method}</span> {r.path}
                  </div>
                  <div className="muted small truncate">
                    {r.host} · {r.type}
                  </div>
                </td>
                <td className={isFailed(r) ? 'num sev-high strong' : 'num'}>{r.status || 'None'}</td>
                <td className="num">{r.cached && !r.transfer ? 'Cached' : fmtBytes(r.transfer)}</td>
                <td className={isSlow(r) ? 'num strong' : 'num'}>{fmtMs(r.time)}</td>
                <td className="bar-col">
                  <div className="lane">
                    <div className="lane-bar" style={{ left: `${(r.start / total) * 100}%`, width: `${(r.time / total) * 100}%` }}>
                      <div style={{ width: `${r.time ? Math.min(100, (r.wait / r.time) * 100) : 0}%` }} />
                    </div>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <More shown={limit} total={rows.length} onMore={() => setLimit(limit + 200)} />
    </Card>
  );
}
