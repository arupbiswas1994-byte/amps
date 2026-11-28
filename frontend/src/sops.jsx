// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Arup Biswas
// AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

/* SOPs — standard operating procedures, the sibling of Checksheets. Their own
   page (#/sops, under Documents below Checksheets); every checksheet carries an
   "SOP" button that opens its procedure (view, PDF, print). An SOP is numbered steps (each with an
   optional caution / hold point), safety & PPE, tools, references to a manual
   or drawing, a version, who approved it and when it takes effect. It is tied
   to an asset class (or code patterns) and a task, prints as an A4 sheet, and
   a checksheet format can follow it. Writers draft; an in-charge approves
   (publishing it and archiving the older version); viewers read published
   SOPs only. Editing a published SOP opens a new draft version. From /api/sops. */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { API, getJSON, useMe } from './api.js'
import { DOCS_CSS, manualHref, send } from './manuals.jsx'
import { viewHref as drawingHref } from './drawings.jsx'
import { LangPick, useDictation, useVoiceLang } from './voice.jsx'

const has = (q, ...vals) => !q || vals.some((v) => String(v ?? '').toLowerCase().includes(q))
const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort()
export const sopHref = (id) => `#/sops/view?id=${encodeURIComponent(id)}`
const printUrl = (id, q = '') => `${API}/api/sops/${encodeURIComponent(id)}/print${q}`
export const pdfUrl = (id) => `${API}/api/sops/${encodeURIComponent(id)}/pdf`
const paras = (s) => String(s || '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean)

const SOP_CSS = `
.sop-st { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 9px; white-space: nowrap; font-weight: 600; }
.sop-st.published { background: #e9f7ef; color: #1e7a46; }
.sop-st.draft { background: #fff4e0; color: #8a5a00; }
.sop-st.archived { background: var(--accent-soft); color: var(--ink-2); font-weight: 500; }
.sop-grid { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 12px; align-items: start; }
.sop-grid h3 { font-size: 12px; text-transform: uppercase; letter-spacing: .5px; margin: 14px 0 6px; color: var(--accent); }
.sop-grid h3:first-child { margin-top: 0; }
.sop-safety { border: 2px solid #c0392b; border-radius: 8px; padding: 8px 12px; background: color-mix(in srgb, #c0392b 6%, var(--surface)); }
.sop-safety h3 { color: #c0392b !important; }
.sop-ai { border: 1px dashed var(--border); border-radius: 10px; padding: 10px 12px; margin: 0 0 14px; }
.sop-ai textarea { width: 100%; margin: 8px 0; box-sizing: border-box; }
.sop-ai .btn.on { background: #c0392b; color: #fff; }
.sop-ai-note { font-size: 12px; background: #fff7e0; color: #7a5b00; border-radius: 8px; padding: 6px 10px; }
.sop-safety ul, .sop-tools ul { margin: 0; padding-left: 18px; }
.sop-steps { counter-reset: s; list-style: none; padding: 0; margin: 0; }
.sop-steps li { counter-increment: s; display: grid; grid-template-columns: 30px 1fr; gap: 6px; padding: 7px 0; border-bottom: 1px solid var(--border); }
.sop-steps li::before { content: counter(s); font-weight: 700; color: var(--accent); text-align: right; padding-right: 4px; }
.sop-note { font-size: 12.5px; color: #8a5a00; margin-top: 2px; }
.sop-side dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; margin: 0; font-size: 13px; }
.sop-side dt { opacity: .65; } .sop-side dd { margin: 0; }
.sop-side ul { list-style: none; padding: 0; margin: 0; font-size: 13px; }
.sop-side li { padding: 3px 0; border-bottom: 1px solid var(--border); }
.sop-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 10px; }
.sop-step-row { display: grid; grid-template-columns: 26px minmax(0, 2fr) minmax(0, 1fr) auto; gap: 6px; align-items: start; margin-bottom: 6px; }
.sop-step-row b { padding-top: 6px; text-align: right; color: var(--accent); }
.sop-step-row textarea, .sop-step-row input { font: inherit; font-size: 13.5px; width: 100%; box-sizing: border-box; }
.sop-step-row .ctl { display: flex; gap: 2px; }
.sop-links label { display: flex; gap: 6px; align-items: center; padding: 3px 0; font-size: 13px; }
.sop-btn { display: inline-flex; align-items: center; gap: 4px; }
.sop-btn .dot { width: 7px; height: 7px; border-radius: 50%; background: #1e7a46; }
.sop-btn .dot.draft { background: #d08a00; }
.sop-btn .dot.none { background: transparent; border: 1px solid currentColor; opacity: .5; }
.sop-pick { font: inherit; font-size: 10.5px; font-weight: 600; letter-spacing: .3px; padding: 1px 6px; margin: 0 4px 0 0;
  border: 1px solid var(--border); border-radius: 6px; background: var(--surface); color: var(--ink-2); cursor: pointer; align-self: center; }
.sop-pick:hover, .sop-pick:focus-visible { color: var(--accent); border-color: var(--accent); }
.sop-modal-bg { position: fixed; inset: 0; z-index: 1000; background: rgba(10, 14, 22, .55); display: flex; align-items: center; justify-content: center; padding: 16px; }
.sop-modal { background: var(--surface, #fff); color: var(--ink, #111); border-radius: 12px; width: min(920px, 100%); height: min(92vh, 1100px);
  display: flex; flex-direction: column; box-shadow: 0 20px 60px rgba(0, 0, 0, .35); overflow: hidden; }
.sop-modal .sm-head { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; padding: 10px 14px; border-bottom: 1px solid var(--border); }
.sop-modal .sm-head .t { flex: 1 1 260px; min-width: 0; }
.sop-modal .sm-head .t b { display: block; font-size: 15px; line-height: 1.3; }
.sop-modal .sm-head .t small { color: var(--ink-2); font-size: 12px; }
.sop-modal .sm-head .acts { display: flex; flex-wrap: wrap; gap: 6px; }
.sop-modal iframe { flex: 1; width: 100%; border: 0; background: #fff; }
.sop-modal .empty { padding: 20px; }
.sop-st.pending { background: #fff4e0; color: #8a5a00; }
@media (max-width: 640px) { .sop-modal-bg { padding: 0; } .sop-modal { height: 100%; border-radius: 0; } }
@media (max-width: 900px) { .sop-grid { grid-template-columns: 1fr; } }
@media (max-width: 640px) { .sop-step-row { grid-template-columns: 22px 1fr; } .sop-step-row > :nth-child(3), .sop-step-row .ctl { grid-column: 2; } }
`

export const Status = ({ s, long = false }) => <span className={`sop-st ${s}`}>{s === 'published' ? 'Published' : s === 'draft' ? (long ? 'Draft · pending in-charge approval' : 'Draft') : 'Archived'}</span>

/* #/sops — the SOP library, its own page (Checksheets stays its own page) */
export const SopsPage = () => <SopsView />

/* ── Library: #/sops ─────────────────────────────────────────────────────── */
export function SopsView() {
  const { canWrite } = useMe()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [q, setQ] = useState('')
  const [f, setF] = useState({ system: '', asset_class: '', status: '' })
  const [adding, setAdding] = useState(false)
  useEffect(() => { getJSON('/api/sops').then(setRows).catch((e) => setError(String(e))) }, [])
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  if (error) return <div className="card offline-note">Could not load SOPs — {error}.</div>
  if (rows === null) return <p className="dim">Loading SOPs…</p>
  if (adding) return <SopEditor onCancel={() => setAdding(false)} onSaved={(s) => { location.hash = sopHref(s.id) }} />
  const ql = q.trim().toLowerCase()
  const shown = rows.filter((s) => Object.entries(f).every(([k, v]) => !v || s[k] === v)
    && has(ql, s.number, s.title, s.task, s.system, s.asset_class, s.purpose, ...(s.checksheets || [])))
  const sel = (k, label, opts, fmt = (x) => x) => (
    <select value={f[k]} onChange={set(k)} aria-label={label}>
      <option value="">{label}</option>
      {opts.map((o) => <option key={o} value={o}>{fmt(o)}</option>)}
    </select>
  )
  const any = q || Object.values(f).some(Boolean)
  return (
    <>
      <style>{SOP_CSS}</style>
      <div className="page-head">
        <h1>SOPs</h1>
        {canWrite && <button className="btn" type="button" onClick={() => setAdding(true)}>+ New SOP</button>}
      </div>
      <p className="dim" style={{ marginTop: -6 }}>
        Standard operating procedures — the safe, step-by-step way to do a job. Each one prints for the work site, and a checksheet can follow it.
      </p>
      {rows.length === 0 ? (
        <div className="card">
          <p style={{ margin: 0 }}><b>No SOPs yet.</b></p>
          <p className="dim" style={{ marginBottom: 0 }}>{canWrite ? 'Write the first one — steps, safety and PPE, tools — and an in-charge approves it.'
            : 'Approved SOPs will be listed here.'}</p>
        </div>
      ) : <>
        <div className="asset-toolbar">
          <input className="asset-search" type="search" value={q} onChange={(e) => setQ(e.target.value)}
                 placeholder="Search number, title, task, class…" aria-label="Search SOPs" />
          <div className="dw-filters">
            {sel('system', 'All systems', uniq(rows.map((s) => s.system)))}
            {sel('asset_class', 'All classes', uniq(rows.map((s) => s.asset_class)))}
            {canWrite && sel('status', 'Any status', uniq(rows.map((s) => s.status)), (x) => x[0].toUpperCase() + x.slice(1))}
          </div>
          {any && <button type="button" className="btn ghost sm" onClick={() => { setQ(''); setF({ system: '', asset_class: '', status: '' }) }}>Clear</button>}
          <span className="asset-count">{shown.length} of {rows.length}</span>
        </div>
        <div className="card tbl-wrap">
          <table className="jc-table corr-table">
            <colgroup>
              <col style={{ width: '12%' }} /><col style={{ width: '36%' }} /><col style={{ width: '20%' }} />
              <col style={{ width: '16%' }} /><col style={{ width: '16%' }} />
            </colgroup>
            <thead><tr><th>No.</th><th>SOP</th><th>Class · system</th><th>Status</th><th>Checksheet</th></tr></thead>
            <tbody>
              {shown.map((s) => (
                <tr key={s.id}>
                  <td data-l="No."><b>{s.number || '—'}</b></td>
                  <td className="wrap-cell" data-l="SOP">
                    <a href={sopHref(s.id)}>{s.title}</a>
                    <div className="dim" style={{ fontSize: 12 }}>{s.task}{s.task && ' · '}{s.steps.length} steps</div>
                  </td>
                  <td className="wrap-cell" data-l="Class · system">{s.asset_class || <span className="dim">—</span>}<div className="dim" style={{ fontSize: 12 }}>{s.system}</div></td>
                  <td data-l="Status"><Status s={s.status} /><div className="dim" style={{ fontSize: 12 }}>v{s.version}{s.effective_date && ` · from ${s.effective_date}`}</div></td>
                  <td className="wrap-cell" data-l="Checksheet">{s.checksheets?.length ? s.checksheets.join(', ') : <span className="dim">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}
    </>
  )
}

/* ── Detail: #/sops/view?id=<id> ─────────────────────────────────────────── */
export function SopDetail({ id }) {
  const { me, canWrite } = useMe()
  const approver = me && (me.role === 'incharge' || me.role === 'admin' || me.auth_enabled === false)
  const [s, setS] = useState(null)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(false)
  const [linking, setLinking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [allAssets, setAllAssets] = useState(false)
  const load = () => getJSON(`/api/sops/${encodeURIComponent(id)}`).then(setS).catch((e) => setError(String(e)))
  useEffect(() => { setS(null); setError(null); setEditing(false); setLinking(false); load() }, [id])
  if (error) return <div className="card offline-note">{error.includes('404') ? 'No such SOP (or it is a draft you cannot see).' : `Could not load the SOP — ${error}.`} <a href="#/sops">Back to SOPs</a>.</div>
  if (!s) return <p className="dim">Loading SOP…</p>
  if (editing) return <SopEditor initial={s} onCancel={() => setEditing(false)}
                                 onSaved={(x) => { setEditing(false); if (x.id !== s.id) location.hash = sopHref(x.id); else load() }} />
  const act = (fn) => { setBusy(true); fn().catch((e) => alert(e.message)).finally(() => setBusy(false)) }
  const approve = () => act(() => send('POST', `/api/sops/${s.id}/approve`, {}).then(load))
  const remove = () => {
    const draft = s.status === 'draft'
    if (!confirm(draft ? 'Delete this draft?' : 'Withdraw this SOP? It is archived and stays on record.')) return
    act(() => send('DELETE', `/api/sops/${s.id}`).then(() => { location.hash = '#/sops' }))
  }
  const refHref = (r) => r.kind === 'manual' && r.id && !r.missing ? manualHref(r.id) : r.kind === 'drawing' && r.id ? drawingHref(r.id) : null
  return (
    <>
      <style>{SOP_CSS}</style>
      <div className="sop-bar">
        <a className="btn ghost sm" href="#/sops">← SOPs</a>
        <b style={{ marginRight: 'auto' }}>{s.number && `${s.number} · `}{s.title} <Status s={s.status} long /></b>
        <a className="btn sm" href={printUrl(s.id, '?autoprint=1')} target="_blank" rel="noreferrer">Print</a>
        <a className="btn ghost sm" href={pdfUrl(s.id)} download>Download PDF</a>
        {canWrite && s.status !== 'archived' && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setEditing(true)}
          title={s.status === 'published' ? 'Opens a new draft version; this one stays in force until it is approved' : ''}>
          {s.status === 'published' ? 'Revise' : 'Edit'}</button>}
        {approver && s.status === 'draft' && <button type="button" className="btn sm" disabled={busy || !s.steps.length} onClick={approve}
          title={s.steps.length ? 'Publish this version' : 'Add steps first'}>✓ Approve</button>}
        {canWrite && s.status !== 'archived' && <button type="button" className="btn ghost sm" disabled={busy} onClick={remove}>{s.status === 'draft' ? 'Delete draft' : 'Withdraw'}</button>}
      </div>
      <div className="sop-grid">
        <main className="card">
          {s.purpose && <><h3>Purpose</h3>{paras(s.purpose).map((x, i) => <p key={i} style={{ marginTop: 0 }}>{x}</p>)}</>}
          {s.safety.length > 0 && <div className="sop-safety"><h3>Safety &amp; PPE</h3><ul>{s.safety.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
          {s.tools.length > 0 && <div className="sop-tools"><h3>Tools &amp; materials</h3><ul>{s.tools.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
          <h3>Steps · {s.steps.length}</h3>
          {s.steps.length === 0 ? <p className="dim">No steps yet.</p> : (
            <ol className="sop-steps">{s.steps.map((x, i) => (
              <li key={i}><div>{x.text}{x.note && <div className="sop-note">⚠ {x.note}</div>}</div></li>
            ))}</ol>
          )}
        </main>
        <aside className="card sop-side">
          <h3>Details</h3>
          <dl>
            <dt>Number</dt><dd>{s.number || '—'}</dd>
            <dt>Version</dt><dd>v{s.version}</dd>
            <dt>Task</dt><dd>{s.task || '—'}</dd>
            <dt>System</dt><dd>{s.system || '—'}</dd>
            <dt>Class</dt><dd>{s.asset_class || '—'}</dd>
            {s.asset_codes && <><dt>Codes</dt><dd>{s.asset_codes}</dd></>}
            <dt>Effective</dt><dd>{s.effective_date || '—'}</dd>
            <dt>Approved</dt><dd>{s.approved_by ? `${s.approved_by}${s.approved_at ? ` · ${s.approved_at.slice(0, 10)}` : ''}` : <span className="dim">not yet</span>}</dd>
            <dt>Written by</dt><dd>{s.created_by || '—'}</dd>
          </dl>
          <h3>References</h3>
          {s.refs.length === 0 ? <p className="dim">None.</p> : <ul>{s.refs.map((r, i) => {
            const h = refHref(r)
            return <li key={i}><span className="dim" style={{ fontSize: 11, textTransform: 'uppercase' }}>{r.kind}</span>{' '}
              {h ? <a href={h}>{r.label || r.id}</a> : <span>{r.label || r.id}</span>}{r.missing && <span className="dim"> (removed)</span>}</li>
          })}</ul>}
          <h3>Checksheets that follow it</h3>
          {s.checksheets.length === 0 ? <p className="dim" style={{ margin: 0 }}>None linked.</p>
            : <ul>{s.checksheets.map((c) => <li key={c.id}><a href={`#/printables?t=checksheets&f=${c.id}`}>{c.label}</a> <span className="dim">v{c.version}</span></li>)}</ul>}
          {canWrite && s.status !== 'archived' && !linking && <button type="button" className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => setLinking(true)}>Link checksheets…</button>}
          {linking && <LinkChecksheets s={s} onDone={() => { setLinking(false); load() }} />}
          <h3>Assets covered · {s.linked.length}</h3>
          {s.linked.length === 0 ? <p className="dim">Not tied to an asset class or code.</p>
            : <ul>{s.linked.slice(0, allAssets ? 300 : 12).map((a) => (
                <li key={a.id}><a href={`#/asset/${encodeURIComponent(a.code)}`}><span className="code">{a.code}</span></a> {a.name}</li>
              ))}{!allAssets && s.linked.length > 12 && <li><button type="button" className="btn ghost sm" onClick={() => setAllAssets(true)}>Show all {s.linked.length}</button></li>}
              {allAssets && s.linked.length > 300 && <li className="dim">…and {s.linked.length - 300} more</li>}</ul>}
        </aside>
      </div>
    </>
  )
}

function LinkChecksheets({ s, onDone }) {
  const [formats, setFormats] = useState(null)
  const [pick, setPick] = useState(() => new Set(s.checksheets.map((c) => c.id)))
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    getJSON('/api/checksheets/formats').then((r) => setFormats((r || []).filter((f) => f.status !== 'archived'))).catch((e) => setErr(String(e)))
  }, [])
  const ql = q.trim().toLowerCase()
  const save = () => send('PUT', `/api/sops/${s.id}/checksheets`, { format_ids: [...pick] }).then(onDone).catch((e) => setErr(e.message))
  return (
    <div className="sop-links" style={{ marginTop: 6 }}>
      {err && <div className="dm-err">{err}</div>}
      {formats === null ? <p className="dim">Loading formats…</p> : <>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter formats…" style={{ width: '100%' }} />
        <div style={{ maxHeight: 220, overflow: 'auto', margin: '4px 0' }}>
          {formats.filter((f) => has(ql, f.label, f.title, f.system)).map((f) => (
            <label key={f.id}><input type="checkbox" checked={pick.has(f.id)} onChange={() => setPick((p) => { const n = new Set(p); n.has(f.id) ? n.delete(f.id) : n.add(f.id); return n })} />
              {f.label}{f.sop_slug && f.sop_slug !== s.slug && <span className="dim"> (follows another SOP)</span>}</label>
          ))}
        </div>
        <div className="dm-actions" style={{ marginTop: 4 }}>
          <button type="button" className="btn sm" onClick={save}>Save links</button>
          <button type="button" className="btn ghost sm" onClick={onDone}>Cancel</button>
        </div>
      </>}
    </div>
  )
}

/* ── Editor (new SOP, edit a draft, or revise a published one) ───────────── */
export function SopEditor({ initial, onCancel, onSaved }) {
  const edit = !!initial?.id
  const [f, setF] = useState(() => ({
    title: initial?.title || '', number: initial?.number || '', system: initial?.system || '', asset_class: initial?.asset_class || '',
    asset_codes: initial?.asset_codes || '', task: initial?.task || '', purpose: initial?.purpose || '',
    safety: (initial?.safety || []).join('\n'), tools: (initial?.tools || []).join('\n'),
  }))
  const [steps, setSteps] = useState(() => initial?.steps?.length ? initial.steps.map((x) => ({ text: x.text || '', note: x.note || '' })) : [{ text: '', note: '' }])
  const [refs, setRefs] = useState(() => (initial?.refs || []).map((r) => ({ kind: r.kind, id: r.id || '', label: r.label || '' })))
  const [manuals, setManuals] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [aiNote, setAiNote] = useState('')
  const fromDraft = (d, model, note) => {
    setF((x) => ({ ...x, title: d.title || x.title, task: d.task || x.task, purpose: d.purpose || x.purpose,
      system: x.system || d.system || '', asset_class: x.asset_class || d.asset_class || '',
      safety: (d.safety || []).join('\n'), tools: (d.tools || []).join('\n') }))
    setSteps(d.steps.map((x) => ({ text: x.text, note: x.note || '' })))
    setAiNote(`Drafted by ${model || 'AI'} — check every step against the manual before you save.${note ? ` Note: ${note}` : ''}`)
  }
  useEffect(() => { getJSON('/api/manuals').then((r) => setManuals(r.manuals || [])).catch(() => {}) }, [])
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const setStep = (i, k, v) => setSteps((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
  const move = (i, d) => setSteps((xs) => { const n = [...xs]; const j = i + d; if (j < 0 || j >= n.length) return xs; [n[i], n[j]] = [n[j], n[i]]; return n })
  const addRef = (v) => {
    if (!v) return
    const m = manuals.find((x) => String(x.id) === v)
    if (!m) return
    setRefs((rs) => [...rs, m.drawing_id ? { kind: 'drawing', id: m.drawing_id, label: m.title } : { kind: 'manual', id: String(m.id), label: m.title }])
  }
  const save = (e) => {
    e.preventDefault()
    setErr('')
    if (!f.title.trim()) return setErr('Give the SOP a title.')
    setBusy(true)
    const body = { ...f, safety: lines(f.safety), tools: lines(f.tools),
      steps: steps.filter((x) => x.text.trim()), refs: refs.filter((r) => r.id || r.label.trim()) }
    ;(edit ? send('PUT', `/api/sops/${initial.id}`, body) : send('POST', '/api/sops', body))
      .then(onSaved).catch((x) => setErr(x.message)).finally(() => setBusy(false))
  }
  return (
    <form className="card" onSubmit={save}>
      <style>{SOP_CSS}</style>
      <style>{DOCS_CSS}</style>
      <h3 style={{ marginTop: 0 }}>{!edit ? 'New SOP' : initial.status === 'published' ? `Revise ${initial.number || 'SOP'} — saves as draft v${initial.version + 1}` : `Edit draft v${initial.version}`}</h3>
      {!edit && <AiDraft system={f.system} assetClass={f.asset_class} onDraft={fromDraft} />}
      {aiNote && <p className="sop-ai-note">{aiNote}</p>}
      <div className="dm-form">
        <label className="wide">Title<input value={f.title} onChange={set('title')} maxLength={240} required /></label>
        <label>Number<input value={f.number} onChange={set('number')} maxLength={40} placeholder="e.g. SOP-EL-004" /></label>
        <label>Task<input value={f.task} onChange={set('task')} maxLength={160} placeholder="e.g. Monthly check" /></label>
        <label>System<input value={f.system} onChange={set('system')} maxLength={80} /></label>
        <label>Asset class<input value={f.asset_class} onChange={set('asset_class')} maxLength={120} /></label>
        <label className="wide">Asset codes (optional; comma-separated, * wildcard)<input value={f.asset_codes} onChange={set('asset_codes')} maxLength={2000} /></label>
        <label className="wide">Purpose<textarea rows={2} value={f.purpose} onChange={set('purpose')} maxLength={4000} /></label>
        <label>Safety &amp; PPE (one per line)<textarea rows={4} value={f.safety} onChange={set('safety')} /></label>
        <label>Tools &amp; materials (one per line)<textarea rows={4} value={f.tools} onChange={set('tools')} /></label>
      </div>
      <h3>Steps</h3>
      {steps.map((x, i) => (
        <div className="sop-step-row" key={i}>
          <b>{i + 1}</b>
          <textarea rows={2} value={x.text} onChange={(e) => setStep(i, 'text', e.target.value)} placeholder="What to do" maxLength={1000} aria-label={`Step ${i + 1}`} />
          <input value={x.note} onChange={(e) => setStep(i, 'note', e.target.value)} placeholder="Caution / hold point (optional)" maxLength={500} aria-label={`Step ${i + 1} note`} />
          <span className="ctl">
            <button type="button" className="btn ghost sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
            <button type="button" className="btn ghost sm" onClick={() => move(i, 1)} disabled={i === steps.length - 1} aria-label="Move down">↓</button>
            <button type="button" className="btn ghost sm" onClick={() => setSteps((xs) => xs.length > 1 ? xs.filter((_, j) => j !== i) : [{ text: '', note: '' }])} aria-label="Remove step">✕</button>
          </span>
        </div>
      ))}
      <button type="button" className="btn ghost sm" onClick={() => setSteps((xs) => [...xs, { text: '', note: '' }])}>+ Step</button>
      <h3>References</h3>
      {refs.map((r, i) => (
        <div key={i} className="dm-actions" style={{ marginTop: 2 }}>
          <span className="dim" style={{ fontSize: 11, textTransform: 'uppercase', minWidth: 54 }}>{r.kind}</span>
          {r.kind === 'other' ? <input value={r.label} onChange={(e) => setRefs((rs) => rs.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} placeholder="Document / clause" maxLength={240} style={{ flex: 1 }} />
            : <span style={{ flex: 1 }}>{r.label || r.id}</span>}
          <button type="button" className="btn ghost sm" onClick={() => setRefs((rs) => rs.filter((_, j) => j !== i))} aria-label="Remove reference">✕</button>
        </div>
      ))}
      <div className="dm-actions" style={{ marginTop: 4 }}>
        <select value="" onChange={(e) => addRef(e.target.value)} aria-label="Add a manual reference">
          <option value="">+ Cite a manual…</option>
          {manuals.map((m) => <option key={m.id} value={String(m.id)}>{m.title}</option>)}
        </select>
        <button type="button" className="btn ghost sm" onClick={() => setRefs((rs) => [...rs, { kind: 'other', id: '', label: '' }])}>+ Other reference</button>
      </div>
      <div className="dm-actions" style={{ marginTop: 16 }}>
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save draft'}</button>
        <button className="btn ghost" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        <span className="dim" style={{ fontSize: 12 }}>An in-charge approves a draft to publish it.</span>
        {err && <span className="dm-err">{err}</span>}
      </div>
    </form>
  )
}

/* ── AI draft: photo of a manual page and/or spoken steps → editor fields ── */
// POST /api/sops/draft-from-photo returns a draft only; the person checks it,
// saves it as a draft, and an in-charge approves it like any other SOP.
function AiDraft({ system, assetClass, onDraft }) {
  const [photo, setPhoto] = useState(null)
  const [text, setText] = useState('')
  const [lang, setLang] = useVoiceLang()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const mic = useDictation((t) => setText((x) => (x ? `${x} ${t}` : t)), lang)
  const go = () => {
    setMsg('')
    if (!photo && text.trim().length < 10) return setMsg('Add a photo of the manual page, or say the steps.')
    const fd = new FormData()
    if (photo) fd.append('photo', photo)
    fd.append('text', text); fd.append('system', system || ''); fd.append('asset_class', assetClass || '')
    setBusy(true)
    send('POST', '/api/sops/draft-from-photo', fd)
      .then((r) => { if (r.draft) onDraft(r.draft, r.model, r.note); else setMsg(r.note || 'No draft — write it by hand.') })
      .catch((x) => setMsg(x.message)).finally(() => setBusy(false))
  }
  return (
    <div className="sop-ai">
      <b>Draft with AI</b>
      <span className="dim"> · photo of a manual page, or speak the steps. You check it; an in-charge approves.</span>
      <div className="dm-actions" style={{ marginTop: 8 }}>
        <label className="btn ghost sm" style={{ cursor: 'pointer' }}>
          📷 {photo ? photo.name.slice(0, 24) : 'Manual page photo'}
          <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden
                 onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
        </label>
        {photo && <button type="button" className="btn ghost sm" onClick={() => setPhoto(null)} aria-label="Remove photo">✕</button>}
        {mic && <button type="button" className={`btn ghost sm${mic.on ? ' on' : ''}`} onClick={mic.toggle}
                        aria-label="Dictate steps">{mic.on ? '■ Stop' : '🎤 Speak steps'}</button>}
        {mic && <LangPick lang={lang} setLang={setLang} />}
      </div>
      <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000}
                placeholder="Or type the steps as you would tell a new fitter…" aria-label="Steps in your words" />
      <div className="dm-actions">
        <button type="button" className="btn sm" onClick={go} disabled={busy}>{busy ? 'Drafting…' : 'Draft SOP'}</button>
        {msg && <span className="dm-err">{msg}</span>}
      </div>
    </div>
  )
}

/* ── Asset page card: the published SOPs that cover this asset ───────────── */
export function AssetSops({ code, location }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let alive = true
    setRows(null)
    getJSON(`/api/sops/for-asset?code=${encodeURIComponent(code)}&location=${encodeURIComponent(location || '')}`)
      .then((r) => alive && setRows(r)).catch(() => alive && setRows(false))
    return () => { alive = false }
  }, [code, location])
  if (!rows) return null
  return (
    <div className="card">
      <style>{SOP_CSS}</style>
      <div className="sect">
        <h3>SOPs <span className="dim">· {rows.length}</span></h3>
        {rows.length === 0 ? <p className="dim">No SOP covers this asset yet. <a href="#/sops">Browse SOPs</a>.</p>
          : <table className="jc-table corr-table">
              <tbody>{rows.map((s) => (
                <tr key={s.id}>
                  <td className="wrap-cell" data-l="SOP">
                    <a href={sopHref(s.id)}>{s.number && `${s.number} · `}{s.title}</a>
                    <div className="dim" style={{ fontSize: 12 }}>{s.task}{s.task && ' · '}{s.steps.length} steps · v{s.version}</div>
                  </td>
                  <td data-l="Print"><a className="btn ghost sm" href={printUrl(s.id)} target="_blank" rel="noreferrer">Print</a></td>
                </tr>
              ))}</tbody>
            </table>}
      </div>
    </div>
  )
}

/* ── every checksheet's "SOP" button ─────────────────────────────────────────
   The SOP a checksheet format follows (checksheet_formats.sop_slug): the
   published version, else the newest draft. One cached /api/sops list for the
   whole page. A format with no SOP yet: a writer drafts one from the
   checksheet (POST /api/sops/from-checksheet/<id>, deterministic, no AI). */
let _sops = null
const loadSops = (fresh = false) => {
  if (fresh || !_sops) _sops = getJSON('/api/sops').catch(() => [])
  return _sops
}
export const pickSop = (rows, slug) => {
  if (!slug) return null
  const xs = (rows || []).filter((x) => x.slug === slug && x.status !== 'archived')
  return xs.find((x) => x.status === 'published') || xs.sort((a, b) => b.version - a.version)[0] || null
}
export function useFormatSop(slug) {
  const [s, setS] = useState(undefined)   // undefined = loading, null = none
  useEffect(() => {
    let alive = true
    if (!slug) { setS(null); return undefined }
    loadSops().then((rows) => alive && setS(pickSop(rows, slug)))
    return () => { alive = false }
  }, [slug])
  return s
}

export function SopButton({ fmt, small = false, picker = false, mini = false }) {
  const [open, setOpen] = useState(false)
  const s = useFormatSop(fmt?.sop_slug)
  if (!fmt) return null
  const state = s ? s.status : 'none'
  const tip = s ? `${s.number || 'SOP'} · ${s.title}${s.status === 'draft' ? ' (draft, pending in-charge approval)' : ''}` : 'No SOP linked yet'
  return <>
    {mini ? <button type="button" className="mini-btn" title={tip} onClick={() => setOpen(true)}>SOP</button>
      : picker
      ? <button type="button" className="sop-pick" title={tip} aria-label={`SOP for ${fmt.label}`} onClick={(e) => { e.stopPropagation(); setOpen(true) }}>SOP</button>
      : <button type="button" className={`btn ${small ? 'ghost sm' : 'ghost'} sop-btn`} title={tip} onClick={() => setOpen(true)}>
          <span className={`dot ${state}`} aria-hidden="true" />SOP</button>}
    {open && <SopModal fmt={fmt} initial={s} onClose={() => setOpen(false)} />}
  </>
}

function SopModal({ fmt, initial, onClose }) {
  const { canWrite } = useMe()
  const [s, setS] = useState(initial || null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])
  const draft = () => {
    setBusy(true); setErr('')
    send('POST', `/api/sops/from-checksheet/${fmt.id}`, {})
      .then((x) => { fmt.sop_slug = x.slug; loadSops(true); setS(x) })
      .catch((e) => setErr(e.message))
      .finally(() => setBusy(false))
  }
  // portalled to <body>: the sheet card / picker may be transformed or clipped,
  // which would pin a position:fixed overlay to the card instead of the viewport
  return createPortal(
    <div className="sop-modal-bg no-print" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <style>{SOP_CSS}</style>
      <div className="sop-modal" role="dialog" aria-modal="true" aria-label={`SOP for ${fmt.label}`}>
        <div className="sm-head">
          <div className="t">
            <b>{s ? `${s.number ? `${s.number} · ` : ''}${s.title}` : `No SOP yet for ${fmt.label}`}</b>
            <small>{s ? <><Status s={s.status} long /> · v{s.version} · checksheet {fmt.label}</> : 'Procedure for this checksheet'}</small>
          </div>
          <div className="acts">
            {s && <a className="btn sm" href={sopHref(s.id)} onClick={onClose}>Open page</a>}
            {s && <a className="btn ghost sm" href={pdfUrl(s.id)} download>Download PDF</a>}
            {s && <a className="btn ghost sm" href={printUrl(s.id, '?autoprint=1')} target="_blank" rel="noreferrer">Print</a>}
            <button type="button" className="btn ghost sm" onClick={onClose} aria-label="Close">✕</button>
          </div>
        </div>
        {s ? <iframe title={`SOP ${s.number || s.title}`} src={printUrl(s.id, '?embed=1')} />
          : <div className="empty">
              <p style={{ marginTop: 0 }}>This checksheet does not follow an SOP yet.</p>
              {canWrite && fmt.id != null
                ? <p><button type="button" className="btn" disabled={busy} onClick={draft}>{busy ? 'Drafting…' : 'Draft the SOP from this checksheet'}</button>
                    <span className="dim" style={{ marginLeft: 8, fontSize: 12 }}>Its items in order, with safety, tools and the manuals of the same system. An in-charge approves it.</span></p>
                : <p className="dim">An in-charge or technician can draft one from this checksheet.</p>}
              {err && <p className="dm-err">{err}</p>}
            </div>}
      </div>
    </div>,
    document.body,
  )
}
