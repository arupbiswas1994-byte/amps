// SPDX-License-Identifier: MIT
// Dashboard (26 Nov rework) — chip header (assets, open failures, PM compliance,
// PM overdue, open job cards); main = the day's log book grouped by shift (or
// just this shift) + today's scheduled PM; sidebar = open failures, on shift (roster), open job
// cards (27 Nov, replaced the failures-per-month chart), the agent risk brief. Counts live once, in the
// chips. Real data only: assets + schedule, me/today, logbook, failure-stats, risk.
import { useState } from 'react'
import MyDay, { OnShift, useToday } from '../myday.jsx'
import { useLiveAssets } from '../api.js'
import { pmCompliance, inService, assetKey } from '../pmstat.js'
import { Icon, useData, go, fmtNum, fmtDate, assetHref, isoDay, daysAgo, clip, Page, Card, Skel, AiNote } from './ui.jsx'

const SHIFT = { M: 'Morning', E: 'Evening', N: 'Night', G: 'General', R: 'Rest' }
const ORDER = ['N', 'M', 'G', 'E']

function ShiftLog() {
  const sh = useToday().data?.shift
  const [scope, setScope] = useState('day')
  // a night shift that started yesterday keeps yesterday's duty date
  const date = sh?.code === 'N' && new Date().getHours() < 12 ? daysAgo(1) : isoDay()
  const one = scope === 'shift' && sh?.code
  const lb = useData(`/api/logbook?log_date=${date}${one ? `&shift=${sh.code}` : ''}&limit=100`)
  const rows = Array.isArray(lb.data) ? lb.data : []
  const groups = ORDER.concat([...new Set(rows.map((r) => r.shift))].filter((c) => !ORDER.includes(c)))
    .map((c) => [c, rows.filter((r) => (r.shift || '') === (c || ''))]).filter(([, r]) => r.length)
  const tm = (s) => (s && String(s).length > 10 ? String(s).slice(11, 16) : '')

  return (
    <Card title={one ? `${SHIFT[sh.code] || 'Shift'} shift log` : 'Today’s log'}
      meta={lb.loading && !lb.data ? '' : `${rows.length >= 100 ? '100+' : rows.length} entr${rows.length === 1 ? 'y' : 'ies'} · ${fmtDate(date)}`}
      actions={<>
        <div className="e-seg" role="tablist" aria-label="Log scope">
          <button type="button" className={scope === 'day' ? 'on' : ''} onClick={() => setScope('day')}>Today</button>
          <button type="button" className={scope === 'shift' ? 'on' : ''} onClick={() => setScope('shift')} disabled={!sh}>This shift</button>
        </div>
        <a className="e-btn sm ghost" href="#/log">Log book</a>
      </>} flush>
      {lb.loading && !lb.data ? <div className="e-cb"><Skel rows={4} /></div>
        : !rows.length ? <div className="e-empty">{one ? `Nothing logged in the ${(SHIFT[sh.code] || '').toLowerCase()} shift yet.` : 'Nothing logged today yet.'}</div>
        : (
          <div className="e-list" style={{ maxHeight: 420, overflowY: 'auto' }}>
            {groups.map(([c, list]) => (
              <div key={c || '-'}>
                {!one && <div className="e-slh">{SHIFT[c] || 'No shift'} · {list.length}</div>}
                {list.map((r) => (
                  <a key={r.id} className="e-li e-sl" href={r.asset_code ? assetHref(r.asset_code) : '#/log'}>
                    <span className="tm">{tm(r.at)}</span>
                    <span className="tx">
                      <span className="t">{clip(r.text, 140)}</span>
                      <span className="d">{[r.asset_code, r.station, r.entered_by].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className={`ty ${r.type || ''}`}>{String(r.subtype || r.type || 'entry').replace(/_/g, ' ')}</span>
                  </a>
                ))}
              </div>
            ))}
          </div>
        )}
    </Card>
  )
}

export default function Home({ me }) {
  const fs = useData('/api/logbook/failure-stats?days=90&months=6')
  const rk = useData('/api/risk')
  const today = useToday().data
  const { assets: all, sched, openFail, loading, schedLoading } = useLiveAssets()

  const st = fs.data || {}
  const risk = Array.isArray(rk.data) ? rk.data : []
  const red = risk.filter((r) => r.level === 'red').sort((a, b) => (b.score || 0) - (a.score || 0))
  const openItems = st.open_items || []
  // the header figures — the same formula as the Legacy dashboard and Maintenance
  const assets = all.filter(inService)
  const ready = !loading && !schedLoading
  const c = pmCompliance(assets, (a) => sched[assetKey(a)])
  const openF = assets.reduce((n, a) => { const o = openFail[assetKey(a)]; return n + (o?.open || 0) + (o?.ack || 0) + (o?.jobcard || 0) }, 0)

  return (
    <Page title="Dashboard"
      actions={<><button type="button" className="e-btn pri" onClick={() => go('#/snap')}><Icon n="snap" s={14} />Snap &amp; report</button><button type="button" className="e-btn" onClick={() => go('#/log')}><Icon n="log" s={14} />Open log book</button></>}
      chips={[
        { label: 'assets in service', value: loading ? null : fmtNum(assets.length), href: '#/assets', title: 'Assets in service (spares and decommissioned not counted)' },
        { label: 'open failures', value: ready ? fmtNum(openF) : null, tone: openF ? 'crit' : '', href: '#/failures', title: 'Failures open, acknowledged or on a job card' },
        { label: 'PM compliance', value: ready ? `${c.pct}%` : null, tone: ready ? { good: 'good', warn: 'warn', bad: 'crit' }[c.cls] : '', href: '#/pm',
          title: ready ? `${fmtNum(c.compliant)} of ${fmtNum(c.inCycle)} in-cycle assets within schedule` : '' },
        { label: 'PM overdue', value: ready ? fmtNum(c.lapsed) : null, tone: c.lapsed ? 'crit' : '', href: '#/pm', title: 'Routine PM lapsed (awaiting 1st service and 5-Yearly counted apart)' },
        { label: 'open job cards', value: today ? fmtNum(today.jobs?.open_count || 0) : null, href: '#/job-cards', title: 'Job cards not yet closed' },
      ]}>
      <div className="e-grid e-g2 e-pf">
        <div className="e-grid">
          <ShiftLog />
          <MyDay variant="ent" me={me} show={['pm']} />
        </div>
        <div className="e-grid e-dash-side">
          <Card title="Open failures" meta={fs.data ? `${fmtNum(st.outstanding ?? openItems.length)} outstanding` : ''} actions={<a className="e-btn sm ghost" href="#/failures">All</a>} flush>
            {fs.loading && !fs.data ? <div className="e-cb"><Skel rows={3} /></div>
              : !openItems.length ? <div className="e-empty">No open failures. All clear.</div>
              : <div className="e-list">{openItems.slice(0, 5).map((f) => (
                <a key={f.id} className="e-li" href={f.asset_code ? assetHref(f.asset_code) : '#/failures'}>
                  <span style={{ minWidth: 0, flex: 1 }}><span className="t" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{clip(f.text, 90)}</span>
                    <span className="d">{[f.asset_code, fmtDate(f.log_date)].filter(Boolean).join(' · ')}</span></span>
                </a>))}</div>}
          </Card>
          <OnShift variant="ent" />
          {/* open job cards replace the failures-per-month chart (Arup 27 Nov); the chart lives on Failures ▸ Analysis */}
          <MyDay variant="ent" me={me} show={['jobs']} />
          <AiNote layers={['L0', 'L3']} title="Risk brief">
            {rk.loading && !rk.data ? 'Reading the risk model…' : red.length
              ? <>{red.length} asset{red.length === 1 ? '' : 's'} in the high-risk band. {red.slice(0, 3).map((r) => <div key={r.asset_code} className="e-mut"><a href={assetHref(r.asset_code)}><b>{r.asset_code}</b></a> · {(r.reasons || [])[0] || `score ${fmtNum(r.score)}`}</div>)}</>
              : 'No asset is in the high-risk band right now.'}
          </AiNote>
        </div>
      </div>
    </Page>
  )
}
