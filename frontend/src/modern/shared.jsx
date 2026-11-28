// Shared bits for the Modern UI views: icons, a live-refreshing fetch hook,
// small formatters and the prototype's line chart. Every view imports from here.
import { useEffect, useState } from 'react'
import { getJSON, useRefreshSignal } from '../api.js'

const P = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" />,
  snap: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  jobs: <><rect x="4" y="4" width="16" height="17" rx="2" /><path d="M9 4v3h6V4M8 12h8M8 16h5" /></>,
  asset: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" /></>,
  agent: <path d="M12 3l2.2 5.3L20 9l-4.4 3.8L17 19l-5-3-5 3 1.4-6.2L4 9l5.8-.7z" />,
  failures: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  pm: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  roster: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.6-5 6.5-5s5.7 1.5 6.5 5M16 4.5a3.5 3.5 0 010 7M18 15c2 .6 3.2 2.3 3.5 5" /></>,
  docs: <><path d="M6 2h9l5 5v15H6z" /><path d="M14 2v6h6M9 13h8M9 17h6" /></>,
  arch: <><path d="M12 2l9 5-9 5-9-5z" /><path d="M3 12l9 5 9-5M3 17l9 5 9-5" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></>,
  moon: <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />,
  log: <><path d="M5 3h11l3 3v15H5z" /><path d="M9 9h6M9 13h6M9 17h4" /></>,
  planner: <><path d="M4 6h16M4 12h10M4 18h7" /><circle cx="18" cy="16" r="3" /></>,
}

/** <Icon n="jobs" s={18} /> — 24-viewBox stroke icons from the prototype; n="spark" is filled. */
export function Icon({ n, s = 18 }) {
  if (n === 'spark') return <svg width={s} height={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" /></svg>
  return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>
}

/** useData('/api/x') → { data, loading, error }. Re-fetches on the shared live
    refresh signal (backend write / failure events), and when `path` changes.
    Pass null to skip. Keeps the last data while re-fetching (no flash). */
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

export const go = (h) => { location.hash = h }
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDay(d) }
export const fmtDate = (s) => { if (!s) return '—'; const d = new Date(s); return isNaN(d) ? s : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) }
export const fmtNum = (n, dp = 0) => (n == null || isNaN(n) ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: dp }))
export const initials = (s) => (s || '?').replace(/[^\p{L}\p{N}\s._-]/gu, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
export const assetHref = (code) => `#/asset/${encodeURIComponent(code)}`
export const STATE_PILL = { open: 'm-p-crit', acknowledged: 'm-p-warn', job_card: 'm-p-teal', resolved: 'm-p-good' }
export const STATE_LABEL = { open: 'Open', acknowledged: 'Acknowledged', job_card: 'Job card', resolved: 'Resolved' }
export const LEVEL_PILL = { red: 'm-p-crit', amber: 'm-p-warn', green: 'm-p-good' }

/** Prototype line chart: values[] → svg path + area + dots. */
export function LineChart({ values = [], labels = [], w = 320, h = 90, color = 'var(--m-teal)' }) {
  if (!values.length) return <div className="m-k">No data yet</div>
  const max = Math.max(1, ...values)
  const step = values.length > 1 ? w / (values.length - 1) : 0
  const pts = values.map((v, i) => [i * step, h - (v / max) * h + 4])
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`-6 -4 ${w + 12} ${h + 28}`} width="100%" className="m-spark" role="img" aria-label="trend">
      <path d={`${d} L${w},${h + 4} L0,${h + 4} Z`} fill={color} opacity=".1" />
      <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
      {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill={color} />)}
      {labels.map((l, i) => <text key={i} x={i * step} y={h + 22} fontSize="10" textAnchor="middle" fill="var(--m-muted)">{l}</text>)}
    </svg>
  )
}

export function Loading({ rows = 3 }) {
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{Array.from({ length: rows }, (_, i) => <div key={i} className="m-shim" style={{ width: `${90 - i * 15}%` }} />)}</div>
}
export function ErrorNote({ error }) {
  return error ? <div className="m-k" style={{ color: 'var(--m-crit)' }}>Could not load ({error}).</div> : null
}
