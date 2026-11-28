// SPDX-License-Identifier: MIT
// Letters — the correspondence register (mode tabs with counts, search,
// From / To parties) and the letter view: the scan when one exists, else the
// letter typeset from its fields, with its thread as ref chips (the refs its
// brief cites, and the later letters that cite it).
import { lazy, useEffect, useMemo, useRef, useState } from 'react'
import { API, getJSON } from '../api.js'
import { partyOf } from '../letters.jsx'
import { PdfPane } from '../tenders.jsx'
import { Icon, useData, fmtNum, assetHref, downloadCsv, Page, Card, Skel, Err, Empty, Pill } from './ui.jsx'

export const letterHref = (id) => `#/letters/view?id=${id}`
const LetterDraft = lazy(() => import('./letterdraft.jsx'))
const docUrl = (id) => `${API}/api/correspondence/${id}/file`
const MODES = [['all', 'All'], ['letter', 'Letters'], ['email', 'Emails'], ['mom', 'MOM'], ['linked', 'Asset-linked']]
const MODE = { letter: 'Letter', email: 'Email', mom: 'MOM' }
const fmtD = (d, long) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: long ? 'numeric' : '2-digit' }) : '—')
const oneLine = (s, k = 90) => { const t = (s || '').replace(/\s+/g, ' ').trim(); return t.length > k ? `${t.slice(0, k)}…` : t }
const isLinked = (r) => !!r.related_assets && !['-', '___', ''].includes(r.related_assets.trim())
const codesOf = (s) => [...new Set((s || '').split(/[,;\s]+/).map((x) => x.trim()).filter((x) => /^[A-Z0-9]+(-[A-Z0-9]+){2,}$/.test(x)))]
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const party = (p) => (p ? (p.person ? `${p.person} · ${p.key}` : p.key) : '—')

/** Letters in `rows` whose ref_no is cited in `text` (and not `self`). */
export function citedIn(text, rows, self) {
  if (!text) return []
  return rows.filter((r) => r.id !== self && r.ref_no && r.ref_no.length >= 6 && new RegExp(`(^|[^A-Za-z0-9/])${esc(r.ref_no)}($|[^A-Za-z0-9/])`).test(text))
}

export function RefChip({ r }) {
  return <a className="e-ref" href={letterHref(r.id)} title={r.subject}><b>{MODE[r.mode] || 'Doc'}</b>{r.ref_no}</a>
}

function useLetters(line) {
  const q = useData(`/api/correspondence${line ? `?line=${encodeURIComponent(line)}` : ''}`)
  const rows = useMemo(() => (Array.isArray(q.data) ? q.data : []).map((x) => ({ ...x, _f: partyOf(x.sender), _t: partyOf(x.recipient) })), [q.data])
  return { ...q, rows }
}

function Register({ line }) {
  const { rows, data, loading, error } = useLetters(line)
  const [q, setQ] = useState('')
  const [mode, setMode] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const tally = (k) => {
    const c = new Map()
    for (const r of rows) if (r[k]) c.set(r[k].key, (c.get(r[k].key) || 0) + 1)
    return [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }
  const fromOpts = useMemo(() => tally('_f'), [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  const toOpts = useMemo(() => tally('_t'), [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  const ql = q.trim().toLowerCase()
  const pre = rows.filter((r) => (!from || r._f?.key === from) && (!to || r._t?.key === to)
    && (!ql || [r.ref_no, r.subject, r.related_assets, r.brief, r.sender, r.recipient].some((v) => (v || '').toLowerCase().includes(ql))))
  const n = { all: pre.length, letter: 0, email: 0, mom: 0, linked: 0 }
  for (const r of pre) { n[r.mode] = (n[r.mode] || 0) + 1; if (isLinked(r)) n.linked++ }
  const shown = pre.filter((r) => mode === 'all' || (mode === 'linked' ? isLinked(r) : r.mode === mode))
  const any = q || from || to || mode !== 'all'
  const sel = (label, v, set, opts) => (
    <select className="e-sel" value={v} onChange={(e) => set(e.target.value)} aria-label={label}>
      <option value="">{label}: anyone</option>{opts.map(([k, c]) => <option key={k} value={k}>{k} ({c})</option>)}
    </select>
  )
  const csv = () => downloadCsv('letters.csv', [
    ['Date', (r) => r.date], ['Mode', (r) => r.mode], ['Ref no.', (r) => r.ref_no], ['Subject', (r) => r.subject],
    ['Related assets', (r) => r.related_assets], ['From', (r) => r.sender], ['To', (r) => r.recipient], ['Brief', (r) => r.brief],
  ], shown)

  return (
    <Page crumb={line ? `Correspondence · ${line}` : 'Correspondence'} title="Letters"
      actions={<>
        <a className="e-btn sm pri" href="#/letters/draft"><Icon n="letter" s={14} />Draft a letter</a>
        <button type="button" className="e-btn sm" onClick={csv} disabled={!shown.length}><Icon n="download" s={14} />CSV</button>
      </>}>
      <Err error={error} />
      <Card flush>
        <div className="e-tabs" role="tablist" aria-label="Mode" style={{ padding: '0 12px', marginBottom: 0 }}>
          {MODES.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>
              {label} <span className="e-c">{fmtNum(n[k] || 0)}</span>
            </button>
          ))}
        </div>
        <div className="e-fbar">
          <input className="e-in" type="search" placeholder="Search subject, ref no., asset" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search correspondence" />
          {sel('From', from, setFrom, fromOpts)}
          {sel('To', to, setTo, toOpts)}
          {any && <button type="button" className="e-btn sm ghost" onClick={() => { setQ(''); setFrom(''); setTo(''); setMode('all') }}>Clear</button>}
          <span className="e-mut" style={{ marginLeft: 'auto', fontSize: 12 }}>{fmtNum(shown.length)} shown</span>
        </div>
        {loading && !data ? <div className="e-cb"><Skel rows={6} /></div> : !shown.length ? <Empty>{rows.length ? 'No correspondence in this view.' : 'No correspondence on record yet.'}</Empty> : (
          <div className="e-tw"><table className="e-t">
            <thead><tr><th>Date</th><th>Ref no.</th><th>Subject</th><th>Related assets</th><th>From</th><th>To</th><th>Doc</th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id}>
                <td className="e-mut" style={{ whiteSpace: 'nowrap' }}>{fmtD(r.date)}</td>
                <td><Pill tone="plain">{MODE[r.mode] || r.mode}</Pill> <code style={{ fontSize: 12 }}>{oneLine(r.ref_no, 40) || '—'}</code></td>
                <td style={{ minWidth: 240 }} title={r.brief || ''}><a href={letterHref(r.id)}>{oneLine(r.subject, 120) || '—'}</a></td>
                <td>{codesOf(r.related_assets).length
                  ? <div className="e-refs">{codesOf(r.related_assets).slice(0, 3).map((c) => <a key={c} className="e-ref" href={assetHref(c)}>{c}</a>)}</div>
                  : <span className="e-mut">{oneLine(r.related_assets, 60) || '—'}</span>}</td>
                <td><button type="button" className="e-btn sm ghost" onClick={() => r._f && setFrom(r._f.key)} title="Only letters from here">{party(r._f)}</button></td>
                <td><button type="button" className="e-btn sm ghost" onClick={() => r._t && setTo(r._t.key)} title="Only letters to here">{party(r._t)}</button></td>
                <td>{r.link && /^https?:\/\//.test(r.link) ? <a className="e-btn sm" href={letterHref(r.id)}>Scan</a> : <span className="e-mut">—</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </Page>
  )
}

/** The letter set as a document from its own fields (no scan on record). */
function Typeset({ r }) {
  const f = partyOf(r.sender), t = partyOf(r.recipient)
  return (
    <article className="e-letter">
      <div className="lh"><span><b>{f?.label || r.sender || '—'}</b></span><span className="mono">{r.ref_no || ''}<br />{fmtD(r.date, true)}</span></div>
      <p>To,<br />{t?.label || r.recipient || '—'}</p>
      <div className="sub">Sub: {r.subject || '—'}</div>
      {r.related_assets && <p className="mono">Assets: {r.related_assets}</p>}
      <p>{r.brief || 'No text on record for this item.'}</p>
      {r.copy_to && <p>Copy to: {r.copy_to}</p>}
      <p style={{ marginTop: 28 }}>{f?.person || f?.key || ''}</p>
    </article>
  )
}

function Viewer({ id, line }) {
  const [r, setR] = useState(null)
  const [error, setError] = useState(null)
  const [st, setSt] = useState(null)
  const [page, setPage] = useState(1)
  const pdfApi = useRef(null)
  const { rows } = useLetters(line)
  useEffect(() => {
    let alive = true
    setR(null); setError(null); setSt(null); setPage(1)
    if (!id) { setError('No letter chosen.'); return undefined }
    getJSON(`/api/correspondence/${encodeURIComponent(id)}`).then((x) => {
      if (!alive) return
      setR(x)
      if (!x.on_server && x.fetchable) { // the scan is pulled from Drive on first open and kept
        const poll = () => fetch(`${API}/api/correspondence/${encodeURIComponent(id)}/fetch`, { method: 'POST' })
          .then(async (res) => { const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.detail || `failed (${res.status})`); return j })
          .then((j) => {
            if (!alive) return
            if (j.state === 'ready') setR({ ...x, on_server: true })
            else if (j.state === 'fetching') { setSt(j); setTimeout(poll, 1500) } else setSt(j)
          })
          .catch((e) => alive && setSt({ state: 'failed', error: e.message }))
        poll()
      }
    }).catch((e) => alive && setError(String(e.message || e)))
    return () => { alive = false }
  }, [id])

  const back = <a className="e-btn sm ghost" href="#/letters"><span aria-hidden="true">←</span>Letters</a>
  if (error) return <Page crumb="Letters" title="Letter" actions={back}><Err error={/404/.test(error) ? 'No such letter on record.' : error} /></Page>
  if (!r) return <Page crumb="Letters" title="Letter" actions={back}><Card><Skel rows={8} /></Card></Page>
  const cites = citedIn(r.brief, rows, r.id)
  const citedBy = r.ref_no ? rows.filter((x) => x.id !== r.id && citedIn(x.brief, [r], x.id).length) : []
  const scan = r.on_server
  const fetching = !r.on_server && r.fetchable && (!st || st.state === 'fetching')
  const drive = r.link && /^https?:\/\//.test(r.link) ? <a href={r.link} target="_blank" rel="noreferrer">Open in Drive</a> : null
  const pages = pdfApi.current?.pv?.pagesCount
  const turn = (n) => setPage(Math.max(1, pages ? Math.min(pages, n) : n))
  const f = partyOf(r.sender), t = partyOf(r.recipient)

  return (
    <Page crumb={<>Letters · {MODE[r.mode] || r.mode} · <code>{r.ref_no || r.id}</code></>} title={r.subject || r.ref_no || 'Letter'}
      actions={<>
        {back}
        <a className="e-btn sm pri" href={`#/letters/draft?reply=${r.id}`}><Icon n="letter" s={14} />Draft reply</a>
        {scan && <div className="e-seg" role="group" aria-label="Page">
          <button type="button" onClick={() => turn(page - 1)} disabled={page <= 1} aria-label="Previous page">‹</button>
          <button type="button" disabled>p. {page}{pages ? ` / ${pages}` : ''}</button>
          <button type="button" onClick={() => turn(page + 1)} disabled={!!pages && page >= pages} aria-label="Next page">›</button>
        </div>}
        {scan ? <a className="e-btn sm" href={docUrl(r.id)} target="_blank" rel="noreferrer"><Icon n="ext" s={14} />Open file</a>
          : <button type="button" className="e-btn sm" onClick={() => window.print()}><Icon n="print" s={14} />Print</button>}
      </>}>
      <div className="e-grid e-gs">
        <div className="e-dwg">
          {scan ? <PdfPane key={r.id} url={docUrl(r.id)} page={page} q="" onPage={setPage} api={pdfApi}
            fallback={<div className="e-sheet"><img src={docUrl(r.id)} alt={r.subject || 'Letter'} /></div>} fit="page-width" />
            : fetching ? <Card><Empty>Fetching the scan from Drive…{st?.got ? ` ${(st.got / 1048576).toFixed(1)} MB` : ''} First open only; it is kept on the server after this.</Empty></Card>
            : <>
              {st?.error && <Err error={`Could not fetch the scan: ${st.error}.`} />}
              <Typeset r={r} />
            </>}
        </div>
        <div className="e-grid e-noprint">
          <Card title="Details">
            <dl className="e-dl">
              <dt>Date</dt><dd>{fmtD(r.date, true)}</dd>
              <dt>Ref no.</dt><dd><code>{r.ref_no || '—'}</code></dd>
              <dt>From</dt><dd>{party(f)}</dd>
              <dt>To</dt><dd>{party(t)}</dd>
              {r.copy_to && <><dt>Copy</dt><dd>{r.copy_to}</dd></>}
              {r.line && <><dt>Site</dt><dd>{r.line}</dd></>}
              {r.drafting_by && <><dt>Drafted</dt><dd>{r.drafting_by}{r.drafting_date && ` · ${fmtD(r.drafting_date, true)}`}</dd></>}
              {drive && <><dt>Source</dt><dd>{drive}</dd></>}
            </dl>
          </Card>
          {codesOf(r.related_assets).length > 0 && (
            <Card title="Assets">
              <div className="e-refs">{codesOf(r.related_assets).map((c) => <a key={c} className="e-ref" href={assetHref(c)}><Icon n="asset" s={11} />{c}</a>)}</div>
            </Card>
          )}
          <Card title="Thread" meta={cites.length + citedBy.length ? `${cites.length + citedBy.length}` : ''}>
            {!cites.length && !citedBy.length ? <div className="e-mut" style={{ fontSize: 13 }}>No other letter on record cites this one.</div> : (
              <div style={{ display: 'grid', gap: 10 }}>
                {cites.length > 0 && <div><div className="e-mut" style={{ fontSize: 12, marginBottom: 4 }}>Refers to</div><div className="e-refs">{cites.map((x) => <RefChip key={x.id} r={x} />)}</div></div>}
                {citedBy.length > 0 && <div><div className="e-mut" style={{ fontSize: 12, marginBottom: 4 }}>Cited by</div><div className="e-refs">{citedBy.map((x) => <RefChip key={x.id} r={x} />)}</div></div>}
              </div>
            )}
          </Card>
        </div>
      </div>
    </Page>
  )
}

export default function Letters({ path, query, line }) {
  if (path === '/letters/draft') return <LetterDraft query={query} />
  if (path === '/letters/view') return <Viewer id={query?.get?.('id')} line={line} />
  return <Register line={line} />
}
