// SPDX-License-Identifier: MIT
// Failures — lifecycle tabs (open / acknowledged / job card / resolved), search,
// period, class and open-age filters, a slim chip header, the analytics in the
// right sidebar, CSV and print.
// Same data as the classic board: failure-stats + the failure ledger.
import { useEffect, useState } from 'react'
import { useMe } from '../api.js'
import { FailureDrawer } from './detail.jsx'
import { Icon, useData, ageDays, fmtHours, fmtNum, monthLabel, clip, Page, Card, Skel, Err, Empty, Bars, Columns, Pill, downloadCsv } from './ui.jsx'

const PERIODS = [['All time', 36500, 12], ['Last 12 months', 365, 12], ['Last 90 days', 90, 6], ['Last 30 days', 30, 3]]
const TABS = [['open', 'Open', 'Nothing done yet'], ['acknowledged', 'Acknowledged', 'Noted, not yet fixed'], ['job_card', 'Job card', 'Job card issued to an agency'], ['resolved', 'Resolved', 'Rectified']]
const AGES = [['b1', '≤ 14 d', 0, 14], ['b2', '15–30 d', 15, 30], ['b3', '31–90 d', 31, 90], ['b4', '> 90 d', 91, Infinity]]
const PAGE = 150
const keep = (k, d) => { try { const v = localStorage.getItem(`ent.fail.${k}`); return v == null ? d : JSON.parse(v) } catch { return d } }
const save = (k, v) => { try { localStorage.setItem(`ent.fail.${k}`, JSON.stringify(v)) } catch { /* private mode */ } }
const restored = (f) => (f.ended_at ? (f.ended_at.slice(11, 16) === '00:00' ? f.ended_at.slice(0, 10) : f.ended_at.slice(0, 16).replace('T', ' ')) : '')

export default function Failures({ line = '' }) {
  const { me, canWrite, loading: meLoading } = useMe()
  const anon = me?.auth_enabled && me?.username === 'viewer'
  const [tab, setTab] = useState(() => keep('tab', 'open'))
  const [period, setPeriod] = useState(() => keep('period', 0))
  const [cls, setCls] = useState(() => keep('cls', ''))
  const [viz, setViz] = useState(() => keep('viz', true))
  const [q, setQ] = useState('')
  const [age, setAge] = useState([])
  const [limit, setLimit] = useState(PAGE)
  const [sel, setSel] = useState(null)
  useEffect(() => { save('tab', tab); save('period', period); save('cls', cls); save('viz', viz) }, [tab, period, cls, viz])
  useEffect(() => setLimit(PAGE), [tab, q, cls, period, line, age])

  const [plabel, days, months] = PERIODS[period] || PERIODS[0]
  const lq = line ? `&line=${encodeURIComponent(line)}` : ''
  const fs = useData(`/api/logbook/failure-stats?days=${days}&months=${months}${lq}`)
  const lg = useData(meLoading || anon ? null : `/api/logbook?entry_type=failure&limit=5000${lq}`)
  const st = fs.data
  const rows = lg.data || []

  const since = days >= 36500 ? '' : new Date(Date.now() - days * 864e5).toISOString().slice(0, 10)
  const ql = q.trim().toLowerCase()
  const match = (r) => (!since || r.log_date >= since) && (!cls || (r.category || 'Unclassified') === cls)
    && (!ql || [r.asset_code, r.text, r.fault_type, r.attended_by, r.category, r.station].some((v) => (v || '').toLowerCase().includes(ql)))
  const by = Object.fromEntries(TABS.map(([k]) => [k, rows.filter((r) => r.state === k && match(r))]))
  const shown = by[tab] || []
  const buckets = AGES.map(([k, l, lo, hi]) => [k, l, lo, hi, shown.filter((r) => r.state !== 'resolved' && ageDays(r.log_date) >= lo && ageDays(r.log_date) <= hi).length]).filter((b) => b[4] > 0)
  const inAge = (r) => !age.length || buckets.some(([k, , lo, hi]) => age.includes(k) && ageDays(r.log_date) >= lo && ageDays(r.log_date) <= hi)
  const view = tab === 'resolved' ? shown : shown.filter(inAge)
  const timed = rows.filter((r) => r.down_hours != null && (!since || r.log_date >= since)).map((r) => r.down_hours).sort((a, b) => a - b)
  const median = timed.length ? (timed[(timed.length - 1) >> 1] + timed[timed.length >> 1]) / 2 : null
  const per = st?.per_month || []
  const prev3 = per.slice(0, 3).reduce((a, m) => a + m.count, 0), last3 = per.slice(-3).reduce((a, m) => a + m.count, 0)

  const csv = () => downloadCsv(`amps-failures-${tab}-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['asset', (f) => f.asset_code], ['class', (f) => f.category], ['occurred', (f) => f.log_date], ['restored', restored], ['down_hours', (f) => f.down_hours],
    ['state', (f) => f.state], ['team', (f) => f.attended_by || f.entered_by], ['fault_type', (f) => f.fault_type], ['what_happened', (f) => f.text],
  ], view)
  const print = () => { setLimit(Infinity); setTimeout(() => window.print(), 300) }

  return (
    <Page crumb={line ? `Failures · ${line}` : ''} title="Failures"
      chips={st ? [
        { label: 'failures', value: fmtNum(st.total), title: plabel },
        { label: 'open', value: fmtNum(st.open), tone: st.open > 0 ? 'crit' : '', on: tab === 'open', onClick: () => setTab('open'), title: `${fmtNum(st.outstanding)} outstanding — list the open ones` },
        { label: 'downtime', value: st.measured ? fmtHours(st.downtime_hours) : '—', title: st.measured ? `${fmtNum(st.measured)} timed · ${st.downtime_hours} h in total · longest ${fmtHours(st.longest_hours)}` : 'no clock times' },
        { label: median != null && !anon ? 'typical restore' : 'MTTR', value: fmtHours(median != null && !anon ? median : st.mttr_hours), title: median != null && !anon ? `median · mean ${fmtHours(st.mttr_hours)}` : 'mean' },
        { label: 'unlinked', value: fmtNum(st.unlinked), tone: st.unlinked > 0 ? 'warn' : '', title: 'no asset yet' },
      ] : [{ label: 'failures', value: null }]}
      actions={<>
        <button type="button" className={`e-btn sm${viz ? '' : ' ghost'}`} onClick={() => setViz((v) => !v)} aria-pressed={viz}>Analytics</button>
        {!anon && <button type="button" className="e-btn sm" onClick={csv} disabled={!view.length}><Icon n="download" s={14} />CSV</button>}
        {!anon && <button type="button" className="e-btn sm" onClick={print}><Icon n="print" s={14} />Print</button>}
        {canWrite && <a className="e-btn sm pri" href="#/log"><Icon n="plus" s={14} />Log a failure</a>}
      </>}>
      <Err error={fs.error || lg.error} />
      <div className={viz ? 'e-grid e-g2 e-pf' : ''}>
        <div style={{ minWidth: 0 }}>
          {anon ? (
            <Card><Empty>The summary is public. <a href="#/login">Sign in</a> to see the individual failure records.</Empty></Card>
          ) : (
            <div className={`e-split${sel ? ' open' : ''}`}>
            <Card flush title={
              <div className="e-tabs" role="tablist">{TABS.map(([k, l, tip]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} title={tip} onClick={() => { setTab(k); setAge([]) }}>{l}<span className="e-c">{(by[k] || []).length}</span></button>
              ))}</div>}>
              <div className="e-fbar">
                <input className="e-in" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search asset, fault, crew…" aria-label="Search failures" />
                <select className="e-sel" value={period} onChange={(e) => setPeriod(Number(e.target.value))} aria-label="Period">{PERIODS.map(([l], i) => <option key={l} value={i}>{l}</option>)}</select>
                <select className="e-sel" value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Class"><option value="">All classes</option>{(st?.by_class || []).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}{cls && !(st?.by_class || []).some((c) => c.name === cls) && <option value={cls}>{cls}</option>}</select>
                {tab !== 'resolved' && buckets.map(([k, l, , , n]) => <button key={k} type="button" className={`e-chip${age.includes(k) ? ' on' : ''}`} aria-pressed={age.includes(k)} onClick={() => setAge(age.includes(k) ? age.filter((x) => x !== k) : [...age, k])}>{l} · {n}</button>)}
                {(q || cls || age.length > 0) && <button type="button" className="e-btn sm ghost" onClick={() => { setQ(''); setCls(''); setAge([]) }}>Clear</button>}
                <span className="e-sp" /><span className="e-mut">{fmtNum(view.length)} shown</span>
              </div>
              {lg.loading && !lg.data ? <div className="e-cb"><Skel /></div> : view.length === 0
                ? <Empty>{tab === 'open' ? 'No open failures. Nothing waiting.' : 'Nothing matches this filter.'}</Empty>
                : (
                  <div className="e-tw">
                    <table className="e-t">
                      <thead><tr><th>{tab === 'resolved' ? 'State' : 'Pending'}</th><th>Asset</th><th>Fault, what happened</th><th className="hide-s">Team</th><th>Occurred</th><th className="n">Down</th>{canWrite && <th aria-label="Action" />}</tr></thead>
                      <tbody>
                        {view.slice(0, limit).map((f) => {
                          const a = ageDays(f.log_date), done = f.state === 'resolved' || !!f.ended_at, rest = restored(f)
                          return (
                            <tr key={f.id} className={`e-click${sel?.id === f.id ? ' sel' : ''}`} aria-selected={sel?.id === f.id} onClick={() => setSel(sel?.id === f.id ? null : f)}>
                              <td>{done ? <Pill k="resolved">Restored</Pill> : <Pill tone={a > 90 ? 'crit' : a > 30 ? 'warn' : 'plain'}>{a} d</Pill>}</td>
                              <td>{f.asset_code ? <code className="e-nw">{f.asset_code}</code> : <Pill tone="warn">Unlinked</Pill>}{f.category && <div className="e-mut">{f.category}</div>}</td>
                              <td style={{ minWidth: 220 }}>{f.fault_type && <b>{f.fault_type} · </b>}{clip(f.text, 180)}</td>
                              <td className="hide-s">{f.attended_by || f.entered_by || '—'}</td>
                              <td className="e-num">{f.log_date}<div className="e-mut">{rest ? `→ ${rest}` : `→ ${(TABS.find(([k]) => k === f.state) || [, 'open'])[1].toLowerCase()}`}</div></td>
                              <td className="n">{f.down_hours != null ? fmtHours(f.down_hours) : '—'}</td>
                              {canWrite && <td onClick={(e) => e.stopPropagation()}><a className="e-btn sm ghost" href={`#/log?d=${f.log_date}&edit=${f.id}${done ? '' : '&resp=rectification'}`}>{done ? 'Edit' : 'Resolve'}</a></td>}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                    {view.length > limit && <div className="e-cb e-row"><span className="e-mut">{fmtNum(limit)} of {fmtNum(view.length)}</span><button type="button" className="e-btn sm" onClick={() => setLimit((l) => l + PAGE)}>Show more</button><button type="button" className="e-btn sm ghost" onClick={() => setLimit(Infinity)}>Show all</button></div>}
                  </div>
                )}
            </Card>
            {sel && <FailureDrawer f={sel} onClose={() => setSel(null)} canWrite={canWrite} />}
            </div>
          )}
        </div>
        {viz && (
          <div className="e-grid">
            {!st ? <Skel /> : (
              <>
                <Card title="Failures per month" meta={`last ${months} months · ${last3 < prev3 ? 'improving' : last3 > prev3 ? 'worsening' : 'steady'} (${last3} vs ${prev3})`}>
                  <Columns values={per.map((p) => p.count)} labels={per.map((p) => monthLabel(p.month))} />
                </Card>
                <Card title="By asset class" meta={plabel.toLowerCase()}>
                  {st.by_class.length ? <Bars rows={st.by_class.map((c) => ({ label: c.name, value: c.count, onClick: () => setCls(c.name) }))} /> : <Empty>Nothing in this window.</Empty>}
                </Card>
                <Card title="Fault types" meta={plabel.toLowerCase()}>
                  {st.by_fault.length ? <Bars rows={st.by_fault.map((c) => ({ label: c.name, value: c.count }))} /> : <Empty>No fault types classified in this window.</Empty>}
                </Card>
                <Card title="Repeat offenders" meta="most failures">
                  {st.by_asset.length ? <Bars rows={st.by_asset.map((c) => ({ label: c.name, value: c.count, href: `#/asset/${encodeURIComponent(c.name)}`, tone: 'crit' }))} /> : <Empty>Nothing in this window.</Empty>}
                </Card>
              </>
            )}
          </div>
        )}
      </div>
    </Page>
  )
}
