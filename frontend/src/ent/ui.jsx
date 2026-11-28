// SPDX-License-Identifier: MIT
// AMPS enterprise UI — shared primitives: icons, live fetch hook, formatters,
// page header, KPI strip, tables, pills, empty/error states, CSV + print.
import { useEffect, useState } from 'react'
import { API, getJSON, useRefreshSignal } from '../api.js'

const P = {
  home: <path d="M3 10.5 12 4l9 6.5V20H15v-5H9v5H3z" />,
  log: <><path d="M6 3h10l3 3v15H6z" /><path d="M9 9h7M9 13h7M9 17h4" /></>,
  planner: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  pm: <><path d="M4 12a8 8 0 1 0 3-6.2" /><path d="M4 4v4h4M12 8v4l3 2" /></>,
  failures: <><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></>,
  jobs: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4v3h6V4M9 12h6M9 16h4" /></>,
  asset: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9 9h6v6H9z" /></>,
  board: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  snap: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  agent: <><path d="M12 3v3M5 9h14v10H5z" /><circle cx="9.5" cy="14" r="1" /><circle cx="14.5" cy="14" r="1" /></>,
  drawing: <><path d="M3 5h18v14H3z" /><path d="M7 15l3-4 3 3 2-2 3 3" /></>,
  letter: <><path d="M3 6h18v12H3z" /><path d="m3 7 9 6 9-6" /></>,
  tender: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>,
  qr: <><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" /><path d="M14 14h3v3h-3zM20 14v6h-6" /></>,
  sheet: <><path d="M5 3h14v18H5z" /><path d="M8 8h1M11 8h5M8 12h1M11 12h5M8 16h1M11 16h5" /></>,
  deck: <><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M12 16v4M8 20h8M7 12l3-3 2 2 4-4" /></>,
  guide: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01" /></>,
  layers: <><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></>,
  roster: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.6-5 6.5-5s5.7 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2.3 3.5 5" /></>,
  sites: <><path d="M3 21h18M5 21V8l7-5 7 5v13" /><path d="M9 21v-6h6v6" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  print: <><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2" /><path d="M6 14h12v7H6z" /></>,
  download: <><path d="M12 3v12M7 10l5 5 5-5M4 21h16" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  chev: <path d="m9 6 6 6-6 6" />,
  ext: <><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v6H4V6h6" /></>,
  wrench: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L4 16.8V20h3.2l5.3-5.3a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.5-.5-.5-2.5z" />,
  draft: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></>,
  iot: <><circle cx="12" cy="16" r="1.5" /><path d="M8.5 12.5a5 5 0 0 1 7 0M5.5 9.5a9 9 0 0 1 13 0M2.5 6.5a13 13 0 0 1 19 0" /></>,
}

/** <Icon n="log" s={16} /> — 24-viewBox stroke icons, 1.75 stroke. */
export function Icon({ n, s = 16 }) {
  return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n] || P.sheet}</svg>
}

/** useData('/api/x') → { data, loading, error }; re-fetches on the live refresh
    signal (backend write / failure events). Pass null to skip. */
export function useData(path) {
  const sig = useRefreshSignal()
  const [st, set] = useState({ data: null, loading: !!path, error: null })
  useEffect(() => {
    if (!path) { set({ data: null, loading: false, error: null }); return undefined }
    let alive = true
    set((s) => ({ ...s, loading: true }))
    getJSON(path)
      .then((data) => alive && set({ data, loading: false, error: null }))
      .catch((e) => alive && set((s) => ({ ...s, loading: false, error: String(e.message || e) })))
    return () => { alive = false }
  }, [path, sig])
  return st
}

export async function call(method, path, body) {
  const r = await fetch(`${API}${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : Array.isArray(j.detail) ? j.detail.map((d) => d.msg).join('; ') : `HTTP ${r.status}`)
  return j
}

export const go = (h) => { location.hash = h }
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDay(d) }
export const ageDays = (d) => (d ? Math.max(0, Math.round((new Date(isoDay()) - new Date(String(d).slice(0, 10))) / 864e5)) : null)
export const fmtDate = (s, withYear) => {
  if (!s) return '—'
  const d = new Date(String(s).length === 10 ? `${s}T00:00` : s)
  if (isNaN(d)) return s
  const y = withYear || d.getFullYear() !== new Date().getFullYear()
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) })
}
export const fmtNum = (n, dp = 0) => (n == null || isNaN(n) ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: dp }))
export const fmtHours = (h) => (h == null ? '—' : h >= 48 ? `${fmtNum(h / 24, 1)} d` : `${fmtNum(h, 1)} h`)
export const initials = (s) => (s || '?').replace(/[^\p{L}\p{N}\s._-]/gu, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
export const assetHref = (code) => `#/asset/${encodeURIComponent(code)}`
export const clip = (s, n = 120) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s || '—')
export const monthLabel = (m) => { const d = new Date(`${m}-01T00:00`); return isNaN(d) ? m : d.toLocaleDateString('en-IN', { month: 'short' }) }

export const STATE = {
  open: ['crit', 'Open'], acknowledged: ['warn', 'Acknowledged'], job_card: ['info', 'Job card'], resolved: ['good', 'Resolved'],
  done: ['good', 'Done'], today: ['warn', 'Today'], upcoming: ['info', 'Upcoming'], overdue: ['crit', 'Overdue'], skipped: ['', 'Skipped'],
  red: ['crit', 'High'], amber: ['warn', 'Medium'], green: ['good', 'Low'],
}
export function Pill({ k, children, tone }) {
  const [t, label] = STATE[k] || [tone || '', k]
  return <span className={`e-pill ${tone ?? t}`}>{children ?? label}</span>
}

/** Page header. `chips` makes it the slim one: the title, then the page's
    figures as chips [{label, value, tone?, on?, href?, onClick?, title?}]
    inline beside it (wrapping on a phone), then the actions. */
export function Page({ crumb, title, actions, chips, children }) {
  // the header row docks under the top bar; a hairline + shadow once scrolled
  const [docked, setDocked] = useState(false)
  useEffect(() => {
    // hysteresis: the phone header shrinks when docked, so one threshold would flicker
    const on = () => setDocked((d) => (d ? scrollY > 4 : scrollY > 40))
    on(); addEventListener('scroll', on, { passive: true }); return () => removeEventListener('scroll', on)
  }, [])
  return (
    <>
      <div className={`e-ph${chips ? ' slim' : ''}${docked ? ' docked' : ''}`}>
        <div style={{ minWidth: 0 }}>{crumb && <div className="e-crumb">{crumb}</div>}<h1>{title}</h1></div>
        {chips && (
          <div className="e-pchips">{chips.filter(Boolean).map((c) => {
            const cls = `e-pc${c.tone ? ` ${c.tone}` : ''}${c.on ? ' on' : ''}`
            const body = <><b>{c.value ?? '…'}</b>{c.label}</>
            return c.href ? <a key={c.label} className={cls} href={c.href} title={c.title}>{body}</a>
              : c.onClick ? <button key={c.label} type="button" className={cls} onClick={c.onClick} title={c.title} aria-pressed={!!c.on}>{body}</button>
              : <span key={c.label} className={cls} title={c.title}>{body}</span>
          })}</div>
        )}
        {actions && <div className="e-row">{actions}</div>}
      </div>
      {children}
    </>
  )
}

export function Card({ title, meta, actions, children, flush, className = '' }) {
  return (
    <section className={`e-card ${className}`}>
      {(title || actions) && <div className="e-ch"><h2>{title}</h2>{meta && <span className="e-mut e-ell">{meta}</span>}<span className="e-sp" />{actions}</div>}
      <div className={`e-cb${flush ? ' flush' : ''}`}>{children}</div>
    </section>
  )
}

export function Kpis({ items }) {
  return (
    <div className="e-kpis">
      {items.map((k) => (
        <button type="button" key={k.label} className={`e-kpi${k.crit ? ' crit' : ''}`} onClick={k.href ? () => go(k.href) : k.onClick} title={k.title}>
          <div className="k">{k.label}</div>
          <div className="v">{k.value ?? '…'}{k.unit && <small> {k.unit}</small>}</div>
          {k.sub != null && <div className="s">{k.sub}</div>}
        </button>
      ))}
    </div>
  )
}

export const Skel = ({ rows = 4 }) => <div aria-busy="true">{Array.from({ length: rows }, (_, i) => <div key={i} className="e-skel" style={{ width: `${88 - i * 12}%` }} />)}</div>
export const Err = ({ error }) => (error ? <div className="e-err">Could not load: {error}</div> : null)
export const Empty = ({ children }) => <div className="e-empty">{children}</div>

/** Horizontal bars: rows [{label, value, href?, tone?}] scaled to the max. */
export function Bars({ rows, fmt = fmtNum, max: cap }) {
  const max = cap || Math.max(1, ...rows.map((r) => r.value || 0))
  return (
    <div className="e-bars">
      {rows.map((r) => (
        <div key={r.label} className="e-bar">
          <span className="e-ell" title={r.label}>{r.href ? <a href={r.href}>{r.label}</a> : r.label}</span>
          <span className="track"><span className={`fill ${r.tone || ''}`} style={{ width: `${(100 * (r.value || 0)) / max}%`, display: 'block' }} /></span>
          <span className="e-num">{fmt(r.value)}</span>
        </div>
      ))}
    </div>
  )
}

/** Slim column chart (no gradients): values[] + labels[]. */
export function Columns({ values = [], labels = [], h = 120 }) {
  if (!values.length) return <Empty>No data yet</Empty>
  const max = Math.max(1, ...values)
  // HTML bars, not a stretched SVG: the value and month labels stay crisp at any width
  return (
    <div className="e-cols" style={{ height: h }} role="img" aria-label={values.map((v, i) => `${labels[i] || i + 1}: ${v}`).join(', ')}>
      {values.map((v, i) => (
        <div key={i} className={`e-col${i === values.length - 1 ? ' on' : ''}`}>
          <div className="b"><span className="v">{v}</span><i style={{ height: `${(v / max) * 82}%` }} /></div>
          <span className="l">{labels[i]}</span>
        </div>
      ))}
    </div>
  )
}

/** CSV download of rows[] with columns [[header, row => value]]. */
export function downloadCsv(name, cols, rows) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const text = [cols.map(([h]) => esc(h)).join(','), ...rows.map((r) => cols.map(([, f]) => esc(f(r))).join(','))].join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export const AI_LAYERS = [
  ['L0', 'Deterministic', 'Rules, SQL and thresholds. No model.'],
  ['L1', 'Self-hosted embeddings', 'EmbeddingGemma semantic search on site. Nothing leaves the site.'],
  ['L2', 'Gemini agent', 'Gemini calling tools on the live records.'],
  ['L3', 'Machine learning', 'BigQuery ML failure prediction and risk (cloud).'],
]
/** Quiet AI note: a dashed card, the layer badges, and the draft rule. */
export function AiNote({ layers = [], children, title = 'AI draft' }) {
  return (
    <div className="e-ai">
      <div className="e-ai-tag"><Icon n="layers" s={12} />{title}{AI_LAYERS.map(([id]) => <span key={id} className={`e-layer${layers.includes(id) ? ' hot' : ''}`}>{id}</span>)}</div>
      <div>{children}</div>
      <div className="e-draft" style={{ marginTop: 6 }}>Draft only. A person confirms every record.</div>
    </div>
  )
}
