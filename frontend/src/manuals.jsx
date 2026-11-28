// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Arup Biswas
// AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

/* Manuals — the equipment / OEM manual register, the sibling of Drawings.
   One area, "Drawings & Manuals", two tabs. A manual is a PDF (or a scanned
   page image) tagged to a system, an asset class and/or asset-code patterns;
   it opens in the same pdf.js viewer as a drawing, beside its details and the
   assets it covers. Writers upload and edit; viewers read; removal is a
   retract (kept on record). The drawing register's own O&M manuals are listed
   too and open in the drawing viewer. From /api/manuals. */
import { useEffect, useRef, useState } from 'react'
import { API, getJSON, useMe } from './api.js'
import { PdfPane } from './tenders.jsx'
import { DWG_CSS, DrawingsView, ViewControls, viewHref as drawingHref } from './drawings.jsx'

const has = (q, ...vals) => !q || vals.some((v) => String(v ?? '').toLowerCase().includes(q))
const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort()
const size = (b) => !b ? '' : b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`
export const manualHref = (m, p) => m.drawing_id ? drawingHref(m.drawing_id, p)
  : `#/manuals/view?id=${encodeURIComponent(m.id ?? m)}${p && p > 1 ? `&p=${p}` : ''}`
const fileUrl = (id) => `${API}/api/manuals/${encodeURIComponent(id)}/file`
const MTYPES = ['O&M manual', 'Service manual', 'Installation manual', 'User manual', 'Parts catalogue', 'Data sheet', 'Other']

/* fetch → JSON, throwing the server's own `detail` */
export async function send(method, path, body) {
  const form = typeof FormData !== 'undefined' && body instanceof FormData
  const r = await fetch(`${API}${path}`, {
    method, body: body == null ? undefined : form ? body : JSON.stringify(body),
    headers: body == null || form ? undefined : { 'Content-Type': 'application/json' },
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : `failed (${r.status})`)
  return j
}

export const DOCS_CSS = `
.dm-tabs { display: flex; gap: 4px; margin: 0 0 12px; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.dm-tabs a { padding: 7px 14px; border: 1px solid transparent; border-bottom: 0; border-radius: 8px 8px 0 0; color: var(--ink-2); font-weight: 550; margin-bottom: -1px; }
.dm-tabs a:hover { text-decoration: none; color: var(--accent); }
.dm-tabs a.on { color: var(--accent); background: var(--surface); border-color: var(--border); }
.dm-tabs .dm-title { margin-right: auto; align-self: center; font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: var(--ink-2); padding-right: 12px; }
.dm-form { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px 12px; }
.dm-form label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--ink-2); }
.dm-form .wide { grid-column: 1 / -1; }
.dm-form input, .dm-form select, .dm-form textarea { font: inherit; font-size: 13.5px; }
.dm-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 10px; }
.dm-err { color: #b42318; font-size: 13px; }
.dm-type { display: inline-block; font-size: 11px; padding: 1px 6px; border-radius: 9px; background: var(--accent-soft); color: var(--accent); white-space: nowrap; }
.dm-type.reg { background: transparent; border: 1px solid var(--border); color: var(--ink-2); }
.dm-img { max-width: 100%; display: block; margin: 0 auto; background: #fff; }
@media (max-width: 640px) { .dm-tabs a { padding: 6px 10px; } .dm-tabs .dm-title { width: 100%; padding: 0 0 4px; } }
`

/* the tab strip shared by Drawings & Manuals and Checksheets & SOPs */
export function DocTabs({ title, tabs, at }) {
  return (
    <nav className="dm-tabs no-print" aria-label={title}>
      <style>{DOCS_CSS}</style>
      <span className="dm-title">{title}</span>
      {tabs.map(([href, label]) => (
        <a key={href} href={`#${href}`} className={at === href ? 'on' : ''} aria-current={at === href ? 'page' : undefined}>{label}</a>
      ))}
    </nav>
  )
}
const DM_TABS = [['/drawings', 'Drawings'], ['/manuals', 'Manuals']]
export const DrawingsManualsTabs = ({ at }) => <DocTabs title="Drawings & Manuals" tabs={DM_TABS} at={at} />

/* #/drawings and #/manuals: one area, two tabs */
export function DrawingsManuals({ tab = 'drawings' }) {
  return <>
    <DrawingsManualsTabs at={`/${tab}`} />
    {tab === 'manuals' ? <ManualsView /> : <DrawingsView />}
  </>
}

/* ── upload / edit form ──────────────────────────────────────────────────── */
const BLANK = { title: '', mtype: 'O&M manual', doc_no: '', make: '', system: '', asset_class: '', asset_codes: '', version: '', issued: '', remarks: '' }

export function ManualForm({ initial, onDone, onCancel, options = {} }) {
  const edit = !!initial?.id
  const [f, setF] = useState(() => ({ ...BLANK, ...Object.fromEntries(Object.entries(initial || {}).filter(([k, v]) => k in BLANK && v != null)) }))
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const submit = (e) => {
    e.preventDefault()
    setErr('')
    if (!f.title.trim()) return setErr('Give the manual a title.')
    if (!edit && !file) return setErr('Choose the PDF (or a page image) to upload.')
    setBusy(true)
    let p
    if (edit) p = send('PUT', `/api/manuals/${initial.id}`, f)
    else {
      const fd = new FormData()
      Object.entries(f).forEach(([k, v]) => fd.append(k, v))
      fd.append('file', file)
      p = send('POST', '/api/manuals', fd)
    }
    p.then(onDone).catch((x) => setErr(x.message)).finally(() => setBusy(false))
  }
  const list = (id, xs) => <datalist id={id}>{(xs || []).map((x) => <option key={x} value={x} />)}</datalist>
  return (
    <form className="card" onSubmit={submit}>
      <h3 style={{ marginTop: 0 }}>{edit ? 'Edit manual details' : 'Upload a manual'}</h3>
      <div className="dm-form">
        {!edit && <label className="wide">File (PDF, or JPEG / PNG / WebP page image · up to 60 MB)
          <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => {
            const x = e.target.files?.[0] || null
            setFile(x)
            if (x && !f.title) setF((v) => ({ ...v, title: x.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') }))
          }} /></label>}
        <label className="wide">Title<input value={f.title} onChange={set('title')} maxLength={240} required /></label>
        <label>Type<select value={f.mtype} onChange={set('mtype')}>{MTYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label>Document no.<input value={f.doc_no} onChange={set('doc_no')} maxLength={80} /></label>
        <label>Make / OEM<input value={f.make} onChange={set('make')} maxLength={120} list="dm-makes" />{list('dm-makes', options.make)}</label>
        <label>Version / issue<input value={f.version} onChange={set('version')} maxLength={40} placeholder="e.g. Issue 3" /></label>
        <label>Issued<input value={f.issued} onChange={set('issued')} maxLength={20} placeholder="YYYY-MM-DD" /></label>
        <label>System<input value={f.system} onChange={set('system')} maxLength={80} list="dm-systems" />{list('dm-systems', options.system)}</label>
        <label>Asset class<input value={f.asset_class} onChange={set('asset_class')} maxLength={120} list="dm-classes" placeholder="matches the register's class" />{list('dm-classes', options.asset_class)}</label>
        <label className="wide">Asset codes (optional; comma-separated, * wildcard)<input value={f.asset_codes} onChange={set('asset_codes')} maxLength={2000} placeholder="e.g. DG-*, ESC-01" /></label>
        <label className="wide">Remarks<textarea rows={2} value={f.remarks} onChange={set('remarks')} maxLength={2000} /></label>
      </div>
      <div className="dm-actions">
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : edit ? 'Save' : 'Upload'}</button>
        <button className="btn ghost" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        {err && <span className="dm-err">{err}</span>}
      </div>
    </form>
  )
}

/* ── Register: #/manuals ─────────────────────────────────────────────────── */
export function ManualsView() {
  const { canWrite } = useMe()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [q, setQ] = useState('')
  const [f, setF] = useState({ mtype: '', system: '', asset_class: '', make: '' })
  const [adding, setAdding] = useState(false)
  const load = () => getJSON('/api/manuals').then(setData).catch((e) => setError(String(e)))
  useEffect(() => { load() }, [])
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  if (error) return <div className="card offline-note">Sign in to view manuals — {error}.</div>
  if (data === null) return <p className="dim">Loading manuals…</p>
  const all = data.manuals
  const ql = q.trim().toLowerCase()
  const shown = all.filter((m) => Object.entries(f).every(([k, v]) => !v || m[k] === v)
    && has(ql, m.title, m.doc_no, m.make, m.system, m.asset_class, m.asset_codes, m.file, m.remarks))
  const opts = Object.fromEntries(Object.keys(f).map((k) => [k, uniq(all.map((m) => m[k]))]))
  const sel = (k, label) => (
    <select value={f[k]} onChange={set(k)} aria-label={label}>
      <option value="">{label}</option>
      {opts[k].map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  )
  const any = q || Object.values(f).some(Boolean)
  return (
    <>
      <style>{DWG_CSS}</style>
      <div className="page-head">
        <h1>Manuals</h1>
        {canWrite && !adding && <button className="btn" type="button" onClick={() => setAdding(true)}>+ Upload manual</button>}
      </div>
      <p className="dim" style={{ marginTop: -6 }}>
        Equipment and OEM manuals — O&amp;M, service, installation — tagged to the asset classes they cover. Each asset page lists its own.
      </p>
      {adding && <ManualForm options={opts} onCancel={() => setAdding(false)}
                             onDone={(m) => { setAdding(false); location.hash = manualHref(m) }} />}
      {all.length === 0 ? (
        <div className="card">
          <p style={{ margin: 0 }}><b>No manuals yet.</b></p>
          <p className="dim" style={{ marginBottom: 0 }}>{canWrite ? 'Upload the first O&M or service manual — tag it to an asset class and it shows on every asset of that class.'
            : 'Manuals uploaded by your team will be listed here.'}</p>
        </div>
      ) : <>
        <div className="asset-toolbar">
          <input className="asset-search" type="search" value={q} onChange={(e) => setQ(e.target.value)}
                 placeholder="Search title, make, document no., class…" aria-label="Search manuals" />
          <div className="dw-filters">
            {sel('mtype', 'All types')}
            {sel('system', 'All systems')}
            {sel('asset_class', 'All classes')}
            {sel('make', 'All makes')}
          </div>
          {any && <button type="button" className="btn ghost sm" onClick={() => { setQ(''); setF({ mtype: '', system: '', asset_class: '', make: '' }) }}>Clear</button>}
          <span className="asset-count">{shown.length} of {all.length}</span>
        </div>
        <div className="card tbl-wrap">
          <table className="jc-table corr-table">
            <colgroup>
              <col style={{ width: '38%' }} /><col style={{ width: '18%' }} /><col style={{ width: '18%' }} />
              <col style={{ width: '14%' }} /><col style={{ width: '12%' }} />
            </colgroup>
            <thead><tr><th>Manual</th><th>Class · system</th><th>Make · doc no.</th><th>Issue</th><th>File</th></tr></thead>
            <tbody>
              {shown.map((m) => (
                <tr key={m.id}>
                  <td className="wrap-cell" data-l="Manual">
                    <a href={manualHref(m)}>{m.title}</a>
                    <div className="dim" style={{ fontSize: 12 }}>
                      <span className={`dm-type${m.source === 'register' ? ' reg' : ''}`}>{m.mtype}</span>
                      {m.source === 'register' && <> · from the drawing register</>}{m.remarks && <> · {m.remarks}</>}
                    </div>
                  </td>
                  <td className="wrap-cell" data-l="Class · system">{m.asset_class || <span className="dim">—</span>}
                    <div className="dim" style={{ fontSize: 12 }}>{m.system}{m.asset_codes && <> · {m.asset_codes}</>}</div></td>
                  <td className="wrap-cell" data-l="Make · doc no.">{m.make || <span className="dim">—</span>}<div className="dim" style={{ fontSize: 12 }}>{m.source === 'register' && m.doc_no ? `register no. ${m.doc_no}` : m.doc_no}</div></td>
                  <td className="wrap-cell" data-l="Issue">{m.version || <span className="dim">—</span>}<div className="dim" style={{ fontSize: 12 }}>{m.issued}</div></td>
                  <td className="dim" data-l="File" title={m.file}>{String(m.ext || '').toUpperCase()}<div style={{ fontSize: 11 }}>{size(m.size)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}
    </>
  )
}

/* ── Viewer: #/manuals/view?id=<id>&p=3 ──────────────────────────────────── */
export function ManualViewer({ id, page: p0 }) {
  const { canWrite } = useMe()
  const [m, setM] = useState(null)
  const [error, setError] = useState(null)
  const [page, setPage] = useState(Number(p0) || 1)
  const [rot, setRot] = useState(0)
  const [fit, setFit] = useState('page-fit')
  const [editing, setEditing] = useState(false)
  const pdfApi = useRef(null)
  const load = () => getJSON(`/api/manuals/${encodeURIComponent(id)}`).then(setM).catch((e) => setError(String(e)))
  useEffect(() => {
    setM(null); setError(null); setRot(0); setPage(Number(p0) || 1)
    if (String(id || '').startsWith('dwg:')) { location.replace(drawingHref(String(id).slice(4))); return }
    load()
  }, [id])
  useEffect(() => {
    if (!m) return
    const want = manualHref(m, page)
    if (location.hash !== want) history.replaceState(null, '', want)
  }, [page, m])
  useEffect(() => {
    const set = () => { const tb = document.querySelector('.topbar'); if (tb) document.documentElement.style.setProperty('--topbar-h', `${tb.offsetHeight}px`) }
    set(); window.addEventListener('resize', set); return () => window.removeEventListener('resize', set)
  }, [])
  if (error) return <div className="card offline-note">{error.includes('404') ? 'No such manual in the register.' : `Sign in to view manuals — ${error}.`} <a href="#/manuals">Back to manuals</a>.</div>
  if (!m) return <p className="dim">Loading manual…</p>
  const pdf = m.ext === 'pdf'
  const pages = pdfApi.current?.pv?.pagesCount
  const go = (n) => setPage(Math.max(1, pages ? Math.min(pages, n) : n))
  const nofile = <div className="card offline-note">The file is not on the server. <a href="#/manuals">Back to manuals</a>.</div>
  const retract = () => {
    if (!confirm(`Remove “${m.title}” from the register? It is kept on record and can be restored by an admin.`)) return
    send('DELETE', `/api/manuals/${m.id}`).then(() => { location.hash = '#/manuals' }).catch((e) => alert(e.message))
  }
  return (
    <>
      <style>{DWG_CSS}</style>
      <style>{DOCS_CSS}</style>
      <div className="dw-bar no-print">
        <a className="btn ghost sm" href="#/manuals">← Manuals</a>
        <b style={{ marginRight: 'auto' }}>{m.title} <span className="dm-type">{m.mtype}</span></b>
        {pdf && m.on_server && <>
          <button type="button" className="btn ghost sm" onClick={() => go(page - 1)} disabled={page <= 1}>‹ Prev</button>
          <span className="dim">p. {page}{pages ? ` / ${pages}` : ''}</span>
          <button type="button" className="btn ghost sm" onClick={() => go(page + 1)} disabled={!!pages && page >= pages}>Next ›</button>
          <ViewControls rot={rot} setRot={setRot} fit={fit} setFit={setFit} />
        </>}
        {m.on_server && <a className="btn ghost sm" href={fileUrl(m.id)} target="_blank" rel="noreferrer">{pdf ? 'Open PDF' : 'Open file'}</a>}
      </div>
      {editing && <ManualForm initial={m} onCancel={() => setEditing(false)} onDone={() => { setEditing(false); load() }} />}
      <div className="dw">
        <main>
          {!m.on_server ? nofile
            : pdf ? <PdfPane key={m.id} url={fileUrl(m.id)} page={page} q="" onPage={setPage} api={pdfApi} fallback={nofile} rotation={rot} fit={fit} />
            : <div className="card"><img className="dm-img" src={fileUrl(m.id)} alt={m.title} style={{ transform: rot ? `rotate(${rot}deg)` : undefined }} /></div>}
        </main>
        <aside className="card dw-side">
          <h3>Details</h3>
          <dl>
            <dt>Type</dt><dd>{m.mtype}</dd>
            <dt>Doc no.</dt><dd>{m.doc_no || '—'}</dd>
            <dt>Make</dt><dd>{m.make || '—'}</dd>
            <dt>Issue</dt><dd>{m.version || '—'}{m.issued && ` · ${m.issued}`}</dd>
            <dt>System</dt><dd>{m.system || '—'}</dd>
            <dt>Class</dt><dd>{m.asset_class || '—'}</dd>
            {m.asset_codes && <><dt>Codes</dt><dd>{m.asset_codes}</dd></>}
            <dt>File</dt><dd style={{ wordBreak: 'break-all' }}>{m.file} <span className="dim">({size(m.size)})</span></dd>
            <dt>Added</dt><dd>{m.uploaded_by || '—'}{m.uploaded_at && <span className="dim"> · {m.uploaded_at.slice(0, 10)}</span>}</dd>
            {m.remarks && <><dt>Remarks</dt><dd>{m.remarks}</dd></>}
          </dl>
          {canWrite && !editing && <div className="dw-confirm">
            <button type="button" className="btn ghost sm" onClick={() => setEditing(true)}>Edit details</button>
            <button type="button" className="btn ghost sm" onClick={retract}>Remove</button>
          </div>}
          <h3>Assets covered · {m.linked.length}</h3>
          {m.linked.length === 0 ? <p className="dim">Not tied to an asset class or code — a general manual.</p>
            : <ul>{m.linked.slice(0, 200).map((a) => (
                <li key={a.id}><a href={`#/asset/${encodeURIComponent(a.code)}`}><span className="code">{a.code}</span></a> {a.name}
                  <div className="dim" style={{ fontSize: 12 }}>{a.location}</div></li>
              ))}{m.linked.length >= 200 && <li className="dim">…and more</li>}</ul>}
        </aside>
      </div>
    </>
  )
}

/* ── Asset page card: the uploaded manuals that cover this asset ─────────── */
export function AssetManuals({ code, location }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let alive = true
    setRows(null)
    getJSON(`/api/manuals/for-asset?code=${encodeURIComponent(code)}&location=${encodeURIComponent(location || '')}`)
      .then((r) => alive && setRows(r)).catch(() => alive && setRows(false)) // signed out → no card
    return () => { alive = false }
  }, [code, location])
  if (!rows) return null
  return (
    <div className="card">
      <style>{DOCS_CSS}</style>
      <div className="sect">
        <h3>Manuals <span className="dim">· {rows.length}</span></h3>
        {rows.length === 0 ? <p className="dim">No manual covers this asset yet. <a href="#/manuals">Browse manuals</a>.</p>
          : <table className="jc-table corr-table">
              <tbody>{rows.map((m) => (
                <tr key={m.id}>
                  <td className="wrap-cell" data-l="Manual">
                    <a href={manualHref(m)}>{m.title}</a>
                    <div className="dim" style={{ fontSize: 12 }}><span className="dm-type">{m.mtype}</span>{m.make && <> · {m.make}</>}{m.doc_no && <> · {m.doc_no}</>}</div>
                  </td>
                  <td className="dim" data-l="Issue">{m.version || '—'}</td>
                  <td className="dim" data-l="File">{String(m.ext || '').toUpperCase()} · {size(m.size)}</td>
                </tr>
              ))}</tbody>
            </table>}
      </div>
    </div>
  )
}
