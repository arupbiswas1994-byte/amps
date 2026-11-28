// SPDX-License-Identifier: MIT
// My day — the one signed-in home shared by both UIs (25 Nov). Reads
// GET /api/me/today (shift, PM due today/overdue, open job cards, open
// failures, one agent note). `variant` ('ent' | 'classic') only switches
// class names; myday.css maps each onto its own theme's tokens.
import { useCallback, useEffect, useRef, useState } from 'react'
import { API } from './api.js'
import { useLiveEvents } from './live.jsx'
import './myday.css'

const PATH = '/api/me/today'

/** useToday() → { data, loading, status: 'ok'|'missing'|'auth'|'error', error }.
    Refetches on live write/failure events (debounced 1s) and every 60s;
    background refetches keep the last data on screen. */
export function useToday() {
  const [st, set] = useState({ data: null, loading: true, status: 'ok', error: null })
  const alive = useRef(true)
  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API}${PATH}`, { credentials: 'same-origin' })
      if (!alive.current) return
      if (r.status === 404) { set({ data: null, loading: false, status: 'missing', error: null }); return }
      if (r.status === 401) { set({ data: null, loading: false, status: 'auth', error: null }); return }
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const data = await r.json()
      if (alive.current) set({ data, loading: false, status: 'ok', error: null })
    } catch (e) {
      // keep the last good data; only surface the error when there is none
      if (alive.current) set((s) => ({ ...s, loading: false, status: s.data ? 'ok' : 'error', error: String(e.message || e) }))
    }
  }, [])
  useEffect(() => {
    alive.current = true
    load()
    const t = setInterval(load, 60000)
    return () => { alive.current = false; clearInterval(t) }
  }, [load])
  const deb = useRef(null)
  useEffect(() => () => clearTimeout(deb.current), [])
  useLiveEvents(['write', 'failure.raised'], () => {
    clearTimeout(deb.current)
    deb.current = setTimeout(load, 1000)
  })
  return st
}

const SHIFT = { M: 'Morning', E: 'Evening', N: 'Night', G: 'General' }
const left = (m) => {
  if (m == null || isNaN(m)) return ''
  const h = Math.floor(m / 60), mm = Math.round(m % 60)
  return m <= 0 ? 'ended' : `${h ? `${h}h ` : ''}${mm}m left`
}
const greet = () => { const h = new Date().getHours(); return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
const href = (code) => `#/asset/${encodeURIComponent(code)}`
const day = (s) => {
  if (!s) return ''
  const d = new Date(String(s).length <= 10 ? `${s}T00:00` : s)
  if (isNaN(d)) return String(s)
  const t = new Date()
  const same = d.toDateString() === t.toDateString()
  const hasTime = String(s).length > 10
  if (same) return hasTime ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false }) : 'today'
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}
const sevTone = (s) => (/crit|high|major|red|1/i.test(String(s || '')) ? 'crit' : /med|minor|amber|2/i.test(String(s || '')) ? 'warn' : '')

function Skel({ rows = 3 }) {
  return <div aria-busy="true">{Array.from({ length: rows }, (_, i) => <div key={i} className="md-skel" style={{ width: `${86 - i * 14}%` }} />)}</div>
}

function List({ title, count, all, allLabel = 'See all', rows, loading, empty, render }) {
  return (
    <section className="md-card">
      <div className="md-ch">
        <h2>{title}</h2>
        {count != null && <span className="md-n">{count}</span>}
        <span className="md-sp" />
        <a className="md-all" href={all}>{allLabel} →</a>
      </div>
      {loading ? <div className="md-cb"><Skel /></div>
        : !rows.length ? <div className="md-empty">{empty}</div>
        : <div className="md-list">{rows.map(render)}</div>}
    </section>
  )
}

function Row({ code, title, sub, tag, tone }) {
  return (
    <a className="md-li" href={code ? href(code) : undefined}>
      <span className="md-lt">
        <span className="md-t">{title || '—'}</span>
        <span className="md-d">{sub}</span>
      </span>
      {tag && <span className={`md-tag ${tone || ''}`}>{tag}</span>}
    </a>
  )
}

/** Date + shift for the ent top bar (26 Nov: the greeting block is gone from
    the ent dashboard): "Thu 26 Nov · Evening 14:00–22:00 · 1h 53m left". */
export function ShiftChip() {
  const { data } = useToday()
  const sh = data?.shift
  const date = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
  return (
    <span className={`e-shift${sh ? ` s-${sh.code || 'G'}` : ''}`} title={sh ? 'Your shift' : 'Today'}>
      {sh && <i aria-hidden="true" />}<span className="e-shift-d">{date}</span>
      {sh && <span>{sh.label || SHIFT[sh.code] || 'Shift'} {sh.start}–{sh.end}{sh.left_min != null ? <span className="e-shift-l"> · {left(sh.left_min)}</span> : ''}</span>}
    </span>
  )
}

/** Classic-skin shift chip (the ent one lives in ent.css). */
export function ShiftPill() {
  const sh = useToday().data?.shift
  if (!sh) return null
  return (
    <span className="md-classic md-pillwrap">
      <span className={`md-shift s-${sh.code || 'G'}`} title="Your shift"><i aria-hidden="true" />
        {sh.label || SHIFT[sh.code] || 'Shift'} · {sh.start}–{sh.end}{sh.left_min != null ? ` · ${left(sh.left_min)}` : ''}</span>
    </span>
  )
}

const LOG_SHIFT = { ...SHIFT, R: 'Rest' }
const LOG_ORDER = ['N', 'M', 'G', 'E']
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const clip = (s, n) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s || '—')

/** Classic dashboard's day log (26 Nov) — the same view as the Modern
    dashboard: today's log book grouped by shift, or just this shift. */
export function DayLog() {
  const sh = useToday().data?.shift
  const [scope, setScope] = useState('day')
  const [st, set] = useState({ rows: null, error: null })
  const d = new Date(); if (sh?.code === 'N' && d.getHours() < 12) d.setDate(d.getDate() - 1)
  const date = ymd(d)
  const one = scope === 'shift' && sh?.code
  const url = `/api/logbook?log_date=${date}${one ? `&shift=${sh.code}` : ''}&limit=100`
  useEffect(() => {
    let ok = true
    fetch(`${API}${url}`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => ok && set({ rows: Array.isArray(j) ? j : [], error: null }))
      .catch((e) => ok && set((s) => ({ rows: s.rows, error: String(e.message || e) })))
    return () => { ok = false }
  }, [url])
  const rows = st.rows || []
  const groups = LOG_ORDER.concat([...new Set(rows.map((r) => r.shift))].filter((c) => !LOG_ORDER.includes(c)))
    .map((c) => [c, rows.filter((r) => (r.shift || '') === (c || ''))]).filter(([, r]) => r.length)
  const tm = (s) => (s && String(s).length > 10 ? String(s).slice(11, 16) : '')
  return (
    <div className="md md-classic md-flat">
      <section className="md-card">
        <div className="md-ch">
          <h2>{one ? `${LOG_SHIFT[sh.code] || 'Shift'} shift log` : 'Today’s log'}</h2>
          {st.rows && <span className="md-n">{rows.length >= 100 ? '100+' : rows.length}</span>}
          <span className="md-sp" />
          <span className="md-seg" role="tablist" aria-label="Log scope">
            <button type="button" className={scope === 'day' ? 'on' : ''} onClick={() => setScope('day')}>Today</button>
            <button type="button" className={scope === 'shift' ? 'on' : ''} onClick={() => setScope('shift')} disabled={!sh}>This shift</button>
          </span>
          <a className="md-all" href="#/log">Log book →</a>
        </div>
        {!st.rows ? (st.error ? <div className="md-empty">Could not load the log ({st.error}).</div> : <div className="md-cb"><Skel /></div>)
          : !rows.length ? <div className="md-empty">{one ? `Nothing logged in the ${(LOG_SHIFT[sh.code] || '').toLowerCase()} shift yet.` : 'Nothing logged today yet.'}</div>
          : (
            <div className="md-list" style={{ maxHeight: 420, overflowY: 'auto' }}>
              {groups.map(([c, list]) => (
                <div key={c || '-'}>
                  {!one && <div className="md-slh">{LOG_SHIFT[c] || 'No shift'} · {list.length}</div>}
                  {list.map((r) => (
                    <a key={r.id} className="md-li md-sl" href={r.asset_code ? href(r.asset_code) : '#/log'}>
                      <span className="tm">{tm(r.at)}</span>
                      <span className="md-lt"><span className="md-t">{clip(r.text, 140)}</span>
                        <span className="md-d">{[r.asset_code, r.station, r.entered_by].filter(Boolean).join(' · ')}</span></span>
                      <span className={`md-tag${r.type === 'failure' ? ' crit' : ''}`}>{String(r.subtype || r.type || 'entry').replace(/_/g, ' ')}</span>
                    </a>
                  ))}
                </div>
              ))}
            </div>
          )}
      </section>
    </div>
  )
}

const ROSTER_CODES = ['M', 'G', 'E', 'N']

/** Dashboard sidebar (27 Nov): who is on duty this shift, from the active duty
    roster — names + role, then a head count per shift for the day. */
export function OnShift({ variant = 'classic' }) {
  const sh = useToday().data?.shift
  const [st, set] = useState({ roster: null, error: null })
  useEffect(() => {
    let ok = true
    fetch(`${API}/api/roster/active`, { credentials: 'same-origin' })
      .then((r) => (r.status === 404 ? null : r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => ok && set({ roster: j || { people: [] }, error: null }))
      .catch((e) => ok && set({ roster: null, error: String(e.message || e) }))
    return () => { ok = false }
  }, [])
  // the roster week starts Monday; a night shift before noon is yesterday's duty
  const d = new Date(); if (sh?.code === 'N' && d.getHours() < 12) d.setDate(d.getDate() - 1)
  const wd = (d.getDay() + 6) % 7
  const people = st.roster?.people || []
  const code = (p) => (p.week || [])[wd] || ''
  const now = sh?.code ? people.filter((p) => code(p) === sh.code) : []
  const counts = ROSTER_CODES.map((c) => [c, people.filter((p) => code(p) === c).length]).filter(([, n]) => n)
  const rest = people.filter((p) => code(p) === 'R').length
  const v = variant === 'classic' ? 'md-classic' : 'md-ent'
  return (
    <div className={`md ${v} md-flat`}>
      <section className="md-card">
        <div className="md-ch">
          <h2>On shift{sh ? ` · ${sh.label || SHIFT[sh.code] || ''}` : ''}</h2>
          {st.roster && sh && <span className="md-n">{now.length}</span>}
          <span className="md-sp" />
          <a className="md-all" href="#/roster">Roster →</a>
        </div>
        {!st.roster ? (st.error ? <div className="md-empty">Could not load the roster ({st.error}).</div> : <div className="md-cb"><Skel rows={2} /></div>)
          : !people.length ? <div className="md-empty">No active roster yet — set one on Duty roster.</div>
          : <>
            {!now.length ? <div className="md-empty">{sh ? 'Nobody rostered on this shift.' : 'No shift running now.'}</div>
              : <div className="md-list">{now.slice(0, 8).map((p) => (
                <span key={p.name} className="md-li"><span className="md-lt"><span className="md-t">{p.name}</span></span>
                  {p.role && <span className="md-tag info">{p.role}</span>}</span>))}
                {now.length > 8 && <div className="md-empty">+{now.length - 8} more</div>}</div>}
            <div className="md-d md-roster-sum">Today: {counts.map(([c, n]) => `${SHIFT[c]} ${n}`).join(' · ') || 'nobody on duty'}{rest ? ` · rest ${rest}` : ''}</div>
          </>}
      </section>
    </div>
  )
}

/** The shared signed-in home. `me` (optional) supplies the name while the
    day view loads or when the endpoint isn't there yet. Classic only: the
    greeting head with `actions` at its right; ent puts date + shift in the
    top bar (ShiftChip) and the buttons in its page header. */
export default function MyDay({ variant = 'ent', me, actions, flat = false, show = ['head', 'note', 'kpis', 'pm', 'jobs', 'fail'] }) {
  const on = (k) => show.includes(k)
  const { data, loading, status, error } = useToday()
  const v = variant === 'classic' ? 'md-classic' : 'md-ent'
  const who = data?.me || me || {}
  const first = (who.full_name || who.username || '').split(' ')[0]
  const sh = data?.shift
  const pm = data?.pm || {}
  const jobs = data?.jobs || {}
  const fail = data?.failures || {}
  const busy = loading && !data
  const pmAll = variant === 'classic' ? '#/planner' : '#/pm'
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })
  const pmRows = [...(pm.overdue || []).map((r) => ({ ...r, late: true })), ...(pm.today || [])].slice(0, 10)

  const kpis = [
    { k: 'PM today', v: pm.today_count, s: pm.done_today != null ? `${pm.done_today} done` : '', href: pmAll },
    { k: 'PM tasks late', v: pm.overdue_count, s: 'tasks past due, your line', href: pmAll, crit: pm.overdue_count > 0 },
    { k: 'Open job cards', v: jobs.open_count, s: 'not yet closed', href: '#/job-cards' },
    { k: 'Open failures', v: fail.open_count, s: 'awaiting action', href: '#/failures', crit: fail.open_count > 0 },
  ]

  return (
    <div className={`md ${v}${flat ? ' md-flat' : ''}`}>
      {variant === 'classic' && on('head') && <div className="md-head">
        <div className="md-hl">
          <div className="md-crumb">{today}{who.line ? ` · ${who.line}` : ''}{who.depot ? ` · ${who.depot}` : ''}</div>
          <h1>{first ? `${greet()}, ${first}` : 'My day'}</h1>
          {sh && (
            <span className={`md-shift s-${sh.code || 'G'}`} title="Your shift">
              <i aria-hidden="true" />{sh.label || SHIFT[sh.code] || 'Shift'} · {sh.start}–{sh.end}{sh.left_min != null ? ` · ${left(sh.left_min)}` : ''}
            </span>
          )}
        </div>
        {actions && <div className="md-act">{actions}</div>}
      </div>}

      {status === 'missing' ? (
        <div className="md-quiet">Your day view (shift, today's PM, open jobs and failures) is coming with the next server update. Everything else works as before.</div>
      ) : status === 'auth' ? (
        <div className="md-quiet">Your session has ended. <a href="#/" onClick={(e) => { e.preventDefault(); location.reload() }}>Sign in again</a> to see your day.</div>
      ) : status === 'error' ? (
        <div className="md-quiet">Could not load your day ({error}). It will retry in a minute.</div>
      ) : (
        <>
          {on('note') && (busy || data?.note) && <div className="md-note"><b>Agent</b>{busy ? <span className="md-skel md-skel-in" /> : <span>{data.note}</span>}</div>}

          {on('kpis') && <div className="md-kpis">
            {kpis.map((k) => (
              <a key={k.k} className={`md-kpi${k.crit ? ' crit' : ''}`} href={k.href}>
                <span className="k">{k.k}</span>
                <span className="v">{busy ? '…' : (k.v ?? 0)}</span>
                <span className="s">{busy ? '' : k.s}</span>
              </a>
            ))}
          </div>}

          <div className={`md-grid${['', ' md-g1', ' md-g2'][show.filter((k) => ['pm', 'jobs', 'fail'].includes(k)).length] || ''}`}>
            {on('pm') && <List title="Today's PM" count={busy ? null : (pm.today_count || 0) + (pm.overdue_count || 0)} all={pmAll} rows={pmRows} loading={busy}
              empty="No PM due today and nothing overdue."
              render={(r) => <Row key={`${r.late ? 'o' : 't'}${r.id}`} code={r.asset_code} title={r.title} sub={[r.asset_code, r.asset_name].filter(Boolean).join(' · ')}
                tag={r.late ? `Overdue · ${day(r.due)}` : 'Today'} tone={r.late ? 'crit' : 'warn'} />} />}
            {on('jobs') && <List title="Open job cards" count={busy ? null : jobs.open_count} all="#/job-cards" rows={jobs.open || []} loading={busy}
              empty="No open job cards."
              render={(r) => <Row key={r.id} code={r.asset_code} title={r.title} sub={[r.asset_code, day(r.date), r.attended_by].filter(Boolean).join(' · ')}
                tag={r.status ? String(r.status).replace(/_/g, ' ') : null} tone="info" />} />}
            {on('fail') && <List title="Open failures" count={busy ? null : fail.open_count} all="#/failures" rows={fail.open || []} loading={busy}
              empty="No open failures. All clear."
              render={(r) => <Row key={r.id} code={r.asset_code} title={r.title} sub={[r.asset_code, day(r.raised_at)].filter(Boolean).join(' · ')}
                tag={r.severity || 'Open'} tone={sevTone(r.severity) || 'crit'} />} />}
          </div>
        </>
      )}
    </div>
  )
}
