// SPDX-License-Identifier: MIT
// Drawings — the register (filters, stage, assets covered), the sheet viewer
// (PDF pages / SVG sheet, issue siblings, assets) and DrawingsPanel, the
// "drawings for this asset" card reused on the asset, failure, job card and
// fault-finding screens. The neutral build serves the synthetic register.
import { useEffect, useMemo, useRef, useState } from 'react'
import { API, OPERATOR, getJSON } from '../api.js'
import { PdfPane, TenderDrawings } from '../tenders.jsx'
import { Icon, useData, fmtNum, assetHref, downloadCsv, Page, Card, Skel, Err, Empty, Pill } from './ui.jsx'

export const viewHref = (id, p) => `#/drawings/view?d=${encodeURIComponent(id)}${p && p > 1 ? `&p=${p}` : ''}`
const fileUrl = (id) => `${API}/api/drawings/${encodeURIComponent(id)}/file`
const size = (b) => (!b ? '' : b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)
const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort()
const has = (q, ...vals) => !q || vals.some((v) => String(v ?? '').toLowerCase().includes(q))
const IMG = /^(svg|png|jpe?g|gif|webp)$/i

export function Stage({ d }) {
  if (!d?.stage) return null
  return <Pill tone={d.superseded ? '' : d.latest ? 'good' : 'info'}>{d.stage}{d.superseded ? ' · superseded' : ''}</Pill>
}

function Register() {
  const { data, loading, error } = useData('/api/drawings')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const [sys, setSys] = useState('')
  const [cls, setCls] = useState('')
  const [loc, setLoc] = useState('')
  const [latest, setLatest] = useState(true)
  const all = data?.drawings || []
  const opts = useMemo(() => ({
    kind: uniq(all.map((d) => d.kind)), sys: uniq(all.map((d) => d.system)),
    cls: uniq(all.map((d) => d.cls)), loc: uniq(all.map((d) => d.location)),
  }), [all])
  const s = q.trim().toLowerCase()
  const rows = all.filter((d) => (!kind || d.kind === kind) && (!sys || d.system === sys) && (!cls || d.cls === cls)
    && (!loc || d.location === loc) && (!latest || !d.superseded) && has(s, d.sn, d.title, d.file, d.remarks, d.dtype, d.section))
  const any = q || kind || sys || cls || loc || !latest
  const clear = () => { setQ(''); setKind(''); setSys(''); setCls(''); setLoc(''); setLatest(true) }
  const sel = (label, v, set, xs) => (
    <select className="e-sel" value={v} onChange={(e) => set(e.target.value)} aria-label={label}>
      <option value="">{label}: all</option>{xs.map((x) => <option key={x} value={x}>{x}</option>)}
    </select>
  )
  const csv = () => downloadCsv('drawings.csv', [
    ['S N', (d) => d.sn], ['Title', (d) => d.title], ['Kind', (d) => d.kind], ['Type', (d) => d.dtype], ['System', (d) => d.system],
    ['Class', (d) => d.cls], ['Station', (d) => d.location], ['Stage', (d) => d.stage], ['Date', (d) => d.date], ['Assets', (d) => d.assets], ['File', (d) => d.file],
  ], rows)

  return (
    <Page crumb={data?.line ? `Register · ${data.line}` : 'Register'} title="Drawings"
      actions={<button type="button" className="e-btn sm" onClick={csv} disabled={!rows.length}><Icon n="download" s={14} />CSV</button>}>
      <Err error={error} />
      <Card flush title={`${fmtNum(rows.length)} of ${fmtNum(all.length)} sheets`} meta={data?.built ? `built ${String(data.built).slice(0, 10)}` : ''}>
        <div className="e-fbar">
          <input className="e-in" type="search" placeholder="Search S N, title, file, remarks" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search drawings" />
          {sel('Kind', kind, setKind, opts.kind)}
          {sel('System', sys, setSys, opts.sys)}
          {sel('Class', cls, setCls, opts.cls)}
          {sel('Station', loc, setLoc, opts.loc)}
          <button type="button" className={`e-chip${latest ? ' on' : ''}`} aria-pressed={latest} onClick={() => setLatest(!latest)}>Latest issue only</button>
          {any && <button type="button" className="e-btn sm ghost" onClick={clear}>Clear</button>}
        </div>
        {loading && !data ? <div className="e-cb"><Skel rows={6} /></div> : !rows.length ? <Empty>{all.length ? 'No drawing matches these filters.' : 'The drawing register is empty.'}</Empty> : (
          <div className="e-tw"><table className="e-t">
            <thead><tr><th>S N</th><th>Drawing</th><th>Class · system</th><th>Station</th><th>Stage</th><th className="n">Assets</th><th>File</th></tr></thead>
            <tbody>{rows.slice(0, 500).map((d) => (
              <tr key={d.id}>
                <td><code>{d.sn}</code></td>
                <td style={{ minWidth: 220 }}><a href={viewHref(d.id)}>{d.title}</a><div className="e-mut" style={{ fontSize: 12 }}>{[d.kind, d.dtype, d.remarks].filter(Boolean).join(' · ')}</div></td>
                <td>{[d.cls, d.system].filter(Boolean).join(' · ') || '—'}</td>
                <td>{d.location || '—'}</td>
                <td><Stage d={d} />{d.date && <div className="e-mut" style={{ fontSize: 12 }}>{d.date}</div>}</td>
                <td className="n">{d.assets || '—'}</td>
                <td className="e-mut" style={{ whiteSpace: 'nowrap' }}>{(d.ext || '').toUpperCase()} {size(d.size)}</td>
              </tr>
            ))}</tbody>
          </table>{rows.length > 500 && <div className="e-cb e-mut">Showing the first 500. Narrow the filters to see the rest.</div>}</div>
        )}
      </Card>
      {OPERATOR && <Card title="Tender drawings"><div className="ent-legacy"><TenderDrawings embedded /></div></Card>}
    </Page>
  )
}

function Viewer({ id, page: p0 }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState(null)
  const [fetchErr, setFetchErr] = useState(null)
  const [got, setGot] = useState(0)
  const [page, setPage] = useState(Number(p0) || 1)
  const [rot, setRot] = useState(0)
  const [fit, setFit] = useState('page-fit')
  const pdfApi = useRef(null)
  useEffect(() => {
    let alive = true
    setD(null); setError(null); setFetchErr(null); setGot(0); setRot(0); setPage(Number(p0) || 1)
    if (!id) { setError('No drawing chosen.'); return undefined }
    getJSON(`/api/drawings/${encodeURIComponent(id)}`).then((x) => {
      if (!alive) return
      setD(x)
      if (!x.on_server && x.fetchable) { // first open pulls it from Drive once; kept on the server after
        const poll = () => fetch(`${API}/api/drawings/${encodeURIComponent(id)}/fetch`, { method: 'POST' })
          .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.detail || `failed (${r.status})`); return j })
          .then((j) => {
            if (!alive) return
            if (j.state === 'ready') setD({ ...x, on_server: true })
            else if (j.state === 'fetching') { setGot(j.got || 0); setTimeout(poll, 1500) }
            else throw new Error(j.error || 'no Drive copy noted')
          })
          .catch((e) => alive && setFetchErr(e.message))
        poll()
      }
    }).catch((e) => alive && setError(String(e.message || e)))
    return () => { alive = false }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // keep the page in the hash so a link reopens on it
    if (!d) return
    const want = viewHref(id, page)
    if (location.hash !== want) history.replaceState(null, '', want)
  }, [page, d]) // eslint-disable-line react-hooks/exhaustive-deps

  const back = <a className="e-btn sm ghost" href="#/drawings"><span aria-hidden="true">←</span>Register</a>
  if (error) return <Page crumb="Drawings" title="Drawing" actions={back}><Err error={/404/.test(error) ? 'No such drawing in the register.' : error} /></Page>
  if (!d) return <Page crumb="Drawings" title="Drawing" actions={back}><Card><Skel rows={8} /></Card></Page>
  const pdf = d.ext === 'pdf'
  const pages = pdfApi.current?.pv?.pagesCount
  const turn = (n) => setPage(Math.max(1, pages ? Math.min(pages, n) : n))
  const fetching = !d.on_server && d.fetchable && !fetchErr
  const nofile = fetching
    ? <Empty>Fetching from Drive… {got ? `${size(got)} of ` : ''}{size(d.size)}. First open only; it is kept on the server after this.</Empty>
    : <Empty>{fetchErr ? `Could not fetch the file from Drive: ${fetchErr}.` : 'The file is not on the server yet.'}</Empty>

  return (
    <Page crumb={<>Drawings · <code>{d.sn}</code></>} title={d.title}
      actions={<>
        {back}
        {pdf && d.on_server && <div className="e-seg" role="group" aria-label="Page">
          <button type="button" onClick={() => turn(page - 1)} disabled={page <= 1} aria-label="Previous page">‹</button>
          <button type="button" disabled>p. {page}{pages ? ` / ${pages}` : ''}</button>
          <button type="button" onClick={() => turn(page + 1)} disabled={!!pages && page >= pages} aria-label="Next page">›</button>
        </div>}
        {d.on_server && <>
          <button type="button" className="e-btn sm" onClick={() => setRot((r) => (r + 90) % 360)} title="Rotate (landscape ⇄ portrait)">Rotate</button>
          {pdf && <button type="button" className="e-btn sm" onClick={() => setFit((f) => (f === 'page-fit' ? 'page-width' : 'page-fit'))}>{fit === 'page-fit' ? 'Fit width' : 'Whole page'}</button>}
          <a className="e-btn sm" href={fileUrl(d.id)} target="_blank" rel="noreferrer"><Icon n="ext" s={14} />{pdf ? 'Open PDF' : `Open ${(d.ext || '').toUpperCase()}`}</a>
        </>}
      </>}>
      <div className="e-grid e-gs">
        <div className="e-dwg">
          {!d.on_server ? <Card>{nofile}</Card>
            : pdf ? <PdfPane key={d.id} url={fileUrl(d.id)} page={page} q="" onPage={setPage} api={pdfApi} fallback={nofile} rotation={rot} fit={fit} />
            : IMG.test(d.ext || '') ? <div className="e-sheet"><img src={fileUrl(d.id)} alt={d.title} style={{ transform: rot ? `rotate(${rot}deg)` : undefined }} /></div>
            : <Card><Empty>{d.file} · {(d.ext || '').toUpperCase()} {size(d.size)}. This file type does not open in the browser. <a href={fileUrl(d.id)}>Download it</a>.</Empty></Card>}
        </div>
        <div className="e-grid">
          <Card title="Details">
            <dl className="e-dl">
              <dt>S N</dt><dd><code>{d.sn}</code></dd>
              <dt>Kind</dt><dd>{[d.kind, d.dtype].filter(Boolean).join(' · ') || '—'}</dd>
              <dt>System</dt><dd>{d.system || '—'}</dd>
              <dt>Class</dt><dd>{d.cls || '—'}</dd>
              <dt>Station</dt><dd>{d.location || '—'}</dd>
              {d.section && <><dt>Section</dt><dd>{d.section}</dd></>}
              <dt>Stage</dt><dd><Stage d={d} />{d.date && ` ${d.date}`}</dd>
              <dt>File</dt><dd>{d.file} <span className="e-mut">{size(d.size)}</span></dd>
              {d.remarks && <><dt>Remarks</dt><dd>{d.remarks}</dd></>}
            </dl>
          </Card>
          {d.siblings?.length > 0 && (
            <Card title="Other issues of this set" flush>
              <div className="e-list">{d.siblings.map((x) => (
                <a key={x.id} className="e-li" href={viewHref(x.id)}><span className="e-ell" style={{ flex: 1 }}>{x.title}</span><Stage d={x} /></a>
              ))}</div>
            </Card>
          )}
          <Card title="Assets covered" meta={fmtNum(d.linked?.length || 0)} flush>
            {!d.linked?.length ? <Empty>Not tied to a single asset (general or site-wide sheet).</Empty> : (
              <div className="e-list">{d.linked.slice(0, 200).map((a) => (
                <a key={a.id} className="e-li" href={assetHref(a.code)}><span style={{ flex: 1, minWidth: 0 }}><div className="e-ell"><code>{a.code}</code> {a.name}</div><div className="e-mut e-ell">{a.location}</div></span></a>
              ))}{d.linked.length > 200 && <div className="e-cb e-mut">…and {d.linked.length - 200} more</div>}</div>
            )}
          </Card>
        </div>
      </div>
    </Page>
  )
}

/** Drawings and manuals for one asset: latest issue first, superseded folded. */
export function DrawingsPanel({ code, location, title = 'Drawings', limit = 6 }) {
  const qs = code ? `code=${encodeURIComponent(code)}${location ? `&location=${encodeURIComponent(location)}` : ''}` : null
  const { data, loading, error } = useData(qs && `/api/drawings/for-asset?${qs}`)
  const [all, setAll] = useState(false)
  const rows = Array.isArray(data) ? data : []
  const cur = rows.filter((d) => !d.superseded)
  const shown = all ? rows : cur.slice(0, limit)
  const more = (all ? 0 : rows.length - shown.length)
  return (
    <Card title={title} meta={rows.length ? `${cur.length} current${rows.length > cur.length ? ` · ${rows.length - cur.length} older` : ''}` : ''} flush
      actions={more > 0 && <button type="button" className="e-btn sm ghost" onClick={() => setAll(true)}>All {rows.length}</button>}>
      {error ? <div className="e-cb"><Err error={/401|403/.test(error) ? 'Sign in to see drawings.' : error} /></div>
        : loading && !data ? <div className="e-cb"><Skel rows={3} /></div>
        : !rows.length ? <Empty>No drawing or manual is tagged to {code || 'this asset'}.</Empty> : (
          <div className="e-list">{shown.map((d) => (
            <a key={d.id} className="e-li" href={viewHref(d.id)}>
              <Icon n="drawing" s={15} />
              <span style={{ flex: 1, minWidth: 0 }}><div className="e-ell">{d.title}</div><div className="e-mut e-ell">{[d.kind, d.dtype, d.location].filter(Boolean).join(' · ')}</div></span>
              <Stage d={d} />
            </a>
          ))}</div>
        )}
    </Card>
  )
}

export default function Drawings({ path, query }) {
  if (path === '/drawings/view') return <Viewer id={query?.get?.('d')} page={query?.get?.('p')} />
  return <Register />
}
