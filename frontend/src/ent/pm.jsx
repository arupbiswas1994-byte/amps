// SPDX-License-Identifier: MIT
// Maintenance — PM compliance, the same page as Legacy: total and A/B/C
// compliance, overdue, due soon, records awaited and awaiting 1st service as
// header chips; every asset by PM state (overdue first) in the main column, or
// the month's plan as a calendar (a toggle); the overdue breakup, overdue by
// system, compliance by agency and the sheet sync in the sidebar. Doing /
// skipping / rescheduling stays in the planner (one home per action).
import { useEffect, useMemo, useState } from 'react'
import { useLiveAssets } from '../api.js'
import { pmCompliance, pmByCrit, PM_ORDER, SCHED_FREQS, inService, assetKey } from '../pmstat.js'
import { Icon, useData, go, isoDay, fmtDate, fmtNum, assetHref, Page, Card, Skel, Err, Empty, Pill, Bars, AiNote } from './ui.jsx'

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const thisMonth = () => isoDay().slice(0, 7)
const shift = (ym, n) => { const [y, m] = ym.split('-').map(Number); return isoDay(new Date(y, m - 1 + n, 1)).slice(0, 7) }
const monthName = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) }
function grid(ym) {
  const [y, m] = ym.split('-').map(Number)
  const first = new Date(y, m - 1, 1), lead = (first.getDay() + 6) % 7
  const start = new Date(y, m - 1, 1 - lead)
  const cells = Math.ceil((lead + new Date(y, m, 0).getDate()) / 7) * 7
  return Array.from({ length: cells }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return { day: isoDay(d), n: d.getDate(), out: d.getMonth() !== m - 1 } })
}

// asset-list PM states: label and pill tone (never = planned, no 1st service yet)
const ROW = { overdue: ['Overdue', 'crit'], never: ['Awaiting 1st', 'info'], grace: ['Records awaited', 'warn'], due_soon: ['Due soon', 'warn'],
  long_overdue: ['5-Yearly due', ''], ok: ['On schedule', 'good'], none: ['Unscheduled', ''] }
const LIST_PAGE = 100
const keepView = () => { try { return localStorage.getItem('ent.maint.view') || 'list' } catch { return 'list' } }

export default function Pm({ query, line = '' }) {
  const qm = query?.get?.('month') || ''
  const [view, setView] = useState(() => (qm ? 'cal' : keepView()))   // asset list | calendar
  useEffect(() => { try { localStorage.setItem('ent.maint.view', view) } catch { /* private mode */ } }, [view])
  const [month, setMonth] = useState(/^\d{4}-\d{2}$/.test(qm) ? qm : thisMonth())
  const [sel, setSel] = useState('')
  const [fState, setFState] = useState('')   // asset list: PM-state filter ('' = all)
  const [shown, setShown] = useState(LIST_PAGE)
  const [bkSys, setBkSys] = useState('')     // overdue breakup: system filter
  const [bkStn, setBkStn] = useState('')     // overdue breakup: station filter
  useEffect(() => setShown(LIST_PAGE), [fState, line])
  const { assets: all, sched, loading, schedLoading } = useLiveAssets()
  const rowsQ = useData(view === 'cal' ? `/api/planned?month=${month}` : null)
  const sumQ = useData(`/api/planned/summary?month=${month}`)
  const syncQ = useData(`/api/sync/status${line ? `?line=${encodeURIComponent(line)}` : ''}`)
  const rows = useMemo(() => (Array.isArray(rowsQ.data) ? rowsQ.data : []), [rowsQ.data])
  const cons = sumQ.data?.contractors || []
  const today = isoDay()
  const byDay = useMemo(() => {
    const m = {}
    rows.forEach((r) => { const c = (m[r.planned_date] ||= { done: 0, due: 0, late: 0, skip: 0 }); if (r.state === 'done') c.done++; else if (r.state === 'overdue') c.late++; else if (r.state === 'skipped') c.skip++; else c.due++ })
    return m
  }, [rows])
  const worst = [...cons].sort((a, b) => b.overdue - a.overdue)[0]
  const dayRows = sel ? rows.filter((r) => r.planned_date === sel) : []
  const move = (n) => { setMonth(shift(month, n)); setSel('') }

  // compliance off the maintenance schedule — the formula Legacy uses (pmstat.js)
  const ready = !loading && !schedLoading
  const assets = all.filter((a) => inService(a) && (!line || a.line === line))
  const pm = (a) => sched[assetKey(a)]
  const c = pmCompliance(assets, pm)
  const critRows = pmByCrit(assets, pm)
  // lapsed routine PM by system, and the breakup by cycle (system + station filters)
  const bySys = {}
  const bkByFreq = {}; let bkNever = 0, bkLong = 0
  const bkMatch = (a) => (!bkSys || (a.sys || 'Unclassified') === bkSys) && (!bkStn || a.location === bkStn)
  assets.forEach((a) => {
    const s = pm(a)
    if (s?.state === 'overdue' && !s.never_done) { const sy = a.sys || 'Unclassified'; bySys[sy] = (bySys[sy] || 0) + 1 }
    if (!bkMatch(a)) return
    if (s?.never_done) bkNever += 1
    else if (s?.state === 'overdue') { if (s.next_frequency) bkByFreq[s.next_frequency] = (bkByFreq[s.next_frequency] || 0) + 1 }
    else if (s?.state === 'long_overdue') bkLong += 1
  })
  const topSys = Object.entries(bySys).sort((a, b) => b[1] - a[1]).slice(0, 8)
  const bkSystems = [...new Set(assets.map((a) => a.sys || 'Unclassified'))].sort()
  const bkStations = [...new Set(assets.map((a) => a.location).filter(Boolean))].sort()
  const bkRows = [
    ...SCHED_FREQS.filter((f) => bkByFreq[f]).map((f) => ({ label: f, value: bkByFreq[f], tone: 'crit' })),
    ...(bkNever ? [{ label: 'Awaiting 1st', value: bkNever }] : []),
    ...(bkLong ? [{ label: '5-Yearly', value: bkLong }] : []),
  ]
  // every asset by PM state, what needs doing first: lapsed, then awaiting 1st,
  // then the most days past due within a state
  const rowKey = (s) => (s?.never_done ? 'never' : s?.state || 'none')
  const rank = (k) => (k === 'never' ? 0.5 : PM_ORDER[k] ?? 5)
  const list = assets.map((a) => { const s = pm(a); return { a, s, k: rowKey(s) } })
    .filter((r) => !fState || r.k === fState)
    .sort((x, y) => rank(x.k) - rank(y.k) || (x.s?.days_left ?? 1e9) - (y.s?.days_left ?? 1e9) || x.a.code.localeCompare(y.a.code))
  const pick = (k) => () => { setFState(fState === k ? '' : k); setView('list') }
  const tone = (cls) => ({ good: 'good', warn: 'warn', bad: 'crit' }[cls] || '')
  const sync = syncQ.data

  return (
    <Page crumb={line ? `Maintenance · ${line}` : ''} title="Maintenance"
      chips={ready ? [
        { label: 'PM compliance', value: `${c.pct}%`, tone: tone(c.cls), title: `${fmtNum(c.compliant)} of ${fmtNum(c.inCycle)} in-cycle assets within schedule` },
        ...critRows.map((r) => ({ label: r.k, value: r.na ? '—' : `${r.pct}%`, tone: r.na ? '' : tone(r.cls),
          title: r.na ? `${r.label}: only ${r.inC} in cycle — too few for a %` : `${r.label}: ${fmtNum(r.ok)} of ${fmtNum(r.inC)} within schedule · ${fmtNum(r.od)} overdue` })),
        { label: 'overdue', value: fmtNum(c.lapsed), tone: c.lapsed ? 'crit' : '', on: fState === 'overdue', onClick: pick('overdue'), title: 'Routine PM lapsed — list them' },
        { label: 'due soon', value: fmtNum(c.bucket.due_soon), tone: c.bucket.due_soon ? 'warn' : '', on: fState === 'due_soon', onClick: pick('due_soon'), title: 'Due within the warning window — list them' },
        { label: 'records awaited', value: fmtNum(c.bucket.grace), on: fState === 'grace', onClick: pick('grace'), title: 'Lapsed ≤30 days, the agency record not yet checked (still compliant)' },
        { label: 'awaiting 1st', value: fmtNum(c.never), on: fState === 'never', onClick: pick('never'), title: 'Planned but never serviced yet (outside the %)' },
      ] : [{ label: 'PM compliance', value: null }]}
      actions={<>
        <div className="e-seg" role="group" aria-label="View">
          <button type="button" className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
          <button type="button" className={view === 'cal' ? 'on' : ''} onClick={() => setView('cal')}>Calendar</button>
        </div>
        <button type="button" className="e-btn sm pri" onClick={() => go('#/planner')}><Icon n="planner" s={14} />Open planner</button>
      </>}>
      {/* criticality window, as on the Metro box: the all-assets total on the left
          half, A/B/C as slim rows on the right; the screen below docks under it */}
      {ready && critRows.length > 0 && (() => {
        const meter = (r, full) => {
          const sum = r.segs.reduce((t, sg) => t + sg[2], 0) || 1
          return (
            <div className={`e-cmeter${full ? '' : ' slim'}`} role="img" aria-label={`${r.label} PM breakdown`}>
              {r.segs.filter(([, , n]) => n > 0).map(([k, label, n, cls]) => (
                <button type="button" key={k} className={`e-cseg ${cls}${n / sum < 0.06 ? ' sm' : ''}`} style={{ flex: `${n} 1 0` }}
                  title={`${full ? '' : `${r.k} · `}${label}: ${fmtNum(n)}`} onClick={pick(k)}>
                  <i /><b>{fmtNum(n)}</b>{full && <span>{label}</span>}
                </button>
              ))}
            </div>
          )
        }
        return (
          <Card flush className="e-crit">
            <div className="e-chalves">
              <div className="e-call">
                <div className="e-chead">
                  <span className={`e-cbig ${tone(c.cls)}`}>{c.pct}%</span>
                  <span className="e-ctxt"><b>All assets · PM compliance</b><span>{fmtNum(c.n)} assets{c.lapsed > 0 && <> · <em>{fmtNum(c.lapsed)} overdue</em></>}</span></span>
                </div>
                {meter({ k: '∑', label: 'All assets', segs: c.segs }, true)}
              </div>
              <div className="e-cabc">
                {critRows.map((r) => (
                  <div key={r.k} className={`e-crow cr-${r.k}`}>
                    <div className="e-chead">
                      <span className="e-cbadge">{r.k}</span>
                      <span className="e-ctxt"><b>{r.label}</b><span>{fmtNum(r.n)} assets{r.od > 0 && <> · <em>{fmtNum(r.od)} overdue</em></>}</span></span>
                      <span className={`e-cpct ${tone(r.cls)}`} title={r.na ? `Only ${r.inC} in cycle — too few for a %` : 'PM compliance'}>{r.na ? '—' : `${r.pct}%`}</span>
                    </div>
                    {meter(r, false)}
                  </div>
                ))}
              </div>
            </div>
          </Card>
        )
      })()}
      <div className="e-grid e-g2 e-pf">
        <div className="e-grid">
          {view === 'list' ? (
            <Card flush title={
              <div className="e-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={!fState} className={fState ? '' : 'on'} onClick={() => setFState('')}>All<span className="e-c">{fmtNum(c.n)}</span></button>
                {c.segs.map(([k, label, n]) => <button key={k} type="button" role="tab" aria-selected={fState === k} className={fState === k ? 'on' : ''} onClick={pick(k)}>{label}<span className="e-c">{fmtNum(n)}</span></button>)}
              </div>}>
              {!ready ? <div className="e-cb"><Skel /></div> : !list.length ? <Empty>No assets in this state.</Empty> : (
                <div className="e-tw">
                  <table className="e-t">
                    <thead><tr><th>Asset</th><th className="hide-s">System</th><th className="hide-s">Station</th><th>Crit.</th><th className="hide-s">Next cycle</th><th>Due</th><th>PM state</th></tr></thead>
                    <tbody>{list.slice(0, shown).map(({ a, s, k }) => (
                      <tr key={assetKey(a)}>
                        <td><a href={assetHref(a.code)}><code className="e-nw">{a.code}</code></a><div className="e-mut e-ell">{a.name}</div></td>
                        <td className="hide-s">{a.sys || '—'}</td>
                        <td className="hide-s">{a.location || '—'}</td>
                        <td>{a.criticality || '—'}</td>
                        <td className="hide-s">{s?.next_frequency || '—'}</td>
                        <td className="e-num">{s?.next_due ? fmtDate(s.next_due) : '—'}{s?.days_left < 0 && <div className="e-mut">{-s.days_left} d late</div>}</td>
                        <td><Pill tone={ROW[k][1]}>{ROW[k][0]}</Pill></td>
                      </tr>
                    ))}</tbody>
                  </table>
                  {list.length > shown && <div className="e-cb e-row"><span className="e-mut">{fmtNum(shown)} of {fmtNum(list.length)}</span><button type="button" className="e-btn sm" onClick={() => setShown((n) => n + LIST_PAGE)}>Show more</button></div>}
                </div>
              )}
            </Card>
          ) : (
            <>
              <Err error={rowsQ.error} />
              <Card title={`Calendar · ${monthName(month)}`} meta="click a day for its tasks"
                actions={<div className="e-seg" role="group" aria-label="Month">
                  <button type="button" onClick={() => move(-1)} aria-label="Previous month">‹</button>
                  <button type="button" onClick={() => { setMonth(thisMonth()); setSel('') }} className={month === thisMonth() ? 'on' : ''}>This month</button>
                  <button type="button" onClick={() => move(1)} aria-label="Next month">›</button>
                </div>}>
              {rowsQ.loading && !rowsQ.data ? <Skel rows={5} /> : (
                <div className="e-cal">
                  {DOW.map((d) => <div key={d} className="dh">{d}</div>)}
                  {grid(month).map((c) => {
                    const k = byDay[c.day]
                    return (
                      <button type="button" key={c.day} disabled={!k} aria-pressed={sel === c.day}
                        className={`${c.out ? 'x' : ''}${c.day === today ? ' td' : ''}${sel === c.day ? ' sel' : ''}`}
                        onClick={() => setSel(sel === c.day ? '' : c.day)}>
                        <b>{c.n}</b>
                        {k?.done > 0 && <span className="ev done">{k.done} done</span>}
                        {k?.due > 0 && <span className="ev due">{k.due} due</span>}
                        {k?.late > 0 && <span className="ev late">{k.late} overdue</span>}
                        {k?.skip > 0 && <span className="ev skip">{k.skip} skipped</span>}
                      </button>
                    )
                  })}
                </div>
              )}
              {!rowsQ.loading && !rows.length && <Empty>Nothing planned for {monthName(month)}. <a href="#/planner">Plan it in the planner</a>.</Empty>}
                </Card>
              {sel && (
                <Card title={`${fmtDate(sel)} · ${dayRows.length} task${dayRows.length === 1 ? '' : 's'}`} flush actions={<button type="button" className="e-btn sm ghost" onClick={() => setSel('')}>Close</button>}>
                  <div className="e-list">{dayRows.map((r) => (
                    <a key={r.id} className="e-li" href={assetHref(r.asset_code)}>
                      <span style={{ flex: 1, minWidth: 0 }}><div className="e-ell"><code>{r.asset_code}</code> {r.asset_name || r.system || ''}</div><div className="e-mut e-ell">{[r.task || r.cycle, r.contractor, r.station].filter(Boolean).join(' · ')}</div></span>
                      <Pill k={r.state}>{r.state === 'done' && r.done_on ? `Done ${fmtDate(r.done_on)}` : undefined}</Pill>
                    </a>
                  ))}</div>
                </Card>
              )}
            </>
          )}
        </div>
        <div className="e-grid">
          <Card title="Overdue breakup" meta="lapsed, by cycle">
            <div className="e-row" style={{ marginBottom: 12 }}>
              <select className="e-sel" value={bkSys} onChange={(e) => setBkSys(e.target.value)} aria-label="Breakup system"><option value="">All systems</option>{bkSystems.map((x) => <option key={x} value={x}>{x}</option>)}</select>
              <select className="e-sel" value={bkStn} onChange={(e) => setBkStn(e.target.value)} aria-label="Breakup station"><option value="">All stations</option>{bkStations.map((x) => <option key={x} value={x}>{x}</option>)}</select>
            </div>
            {!ready ? <Skel rows={3} /> : bkRows.length ? <Bars rows={bkRows} /> : <Empty>No lapsed routine PM{bkSys || bkStn ? ' for this selection' : ''}.</Empty>}
          </Card>
          <Card title="Overdue by system" meta={topSys.length ? `top ${topSys.length}` : ''}>
            {!ready ? <Skel rows={3} /> : topSys.length ? <Bars rows={topSys.map(([label, value]) => ({ label, value, tone: 'crit' }))} /> : <Empty>No routine PM overdue.</Empty>}
          </Card>
          <Card title="By agency" meta={monthName(month)} flush>
            {sumQ.error ? <Empty>Sign in to see the agencies' plan.</Empty> : sumQ.loading && !sumQ.data ? <div className="e-cb"><Skel rows={3} /></div> : !cons.length ? <Empty>No agencies this month.</Empty> : (
              <div className="e-tw"><table className="e-t"><thead><tr><th>Agency</th><th className="n">Done</th><th className="n">Overdue</th><th className="n">Compliance</th></tr></thead>
                <tbody>{cons.map((c) => <tr key={c.contractor || '-'}><td>{c.contractor || 'In-house'}</td><td className="n">{c.done}/{c.planned - c.skipped}</td><td className="n">{c.overdue || '—'}</td>
                  <td className="n"><Pill tone={c.compliance == null ? 'plain' : c.compliance >= 90 ? 'good' : c.compliance >= 70 ? 'warn' : 'crit'}>{c.compliance == null ? '—' : `${c.compliance}%`}</Pill></td></tr>)}</tbody></table></div>
            )}
          </Card>
          <Card title="Sheet sync" meta={sync?.at ? `last pulled ${new Date(sync.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}>
            {!sync ? <Empty>No sheet sync recorded yet. Each scheduled pull from the coordination sheets reports here: rows imported, rows held and why.</Empty> : (
              <div className="e-grid" style={{ gap: 6 }}>
                {Object.entries(sync.lines || {}).map(([ln, x]) => (
                  <div key={ln} className="e-row"><b>{ln}</b><span className="e-mut">{fmtNum(x.imported)} imported{x.pending ? ` · ${fmtNum(x.pending)} waiting` : ''}</span><span className="e-sp" /><Pill tone={x.held_count ? 'warn' : 'good'}>{x.held_count ? `${x.held_count} held` : 'nothing held'}</Pill></div>
                ))}
              </div>
            )}
          </Card>
          {worst && worst.overdue > 0 && (
            <AiNote layers={['L0']} title="Suggestion">
              <b>{worst.contractor || 'In-house'}</b> has the most overdue: {worst.overdue} task{worst.overdue === 1 ? '' : 's'} this month. Re-slot them in the planner or chase the agency.
              <div className="e-row" style={{ marginTop: 8 }}>
                <button type="button" className="e-btn sm" onClick={() => go('#/planner')}>Open planner</button>
                <button type="button" className="e-btn sm ghost" onClick={() => go(`#/agent?q=${encodeURIComponent(`${worst.contractor} has ${worst.overdue} overdue PM tasks in ${monthName(month)}. Which assets, and how should we re-plan?`)}`)}>Ask the agent</button>
              </div>
            </AiNote>
          )}
        </div>
      </div>
    </Page>
  )
}
