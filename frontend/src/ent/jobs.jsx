// SPDX-License-Identifier: MIT
// Job cards — every failure that ever had a job card: open / penalty / closed /
// all, search, agency filter, open-age chips, sort, avg turnaround, raise single
// or bulk (the log book's JobCardEntry), approval, scans, CSV and print.
import { useEffect, useState } from 'react'
import { API, W, useMe, getJSON, triggerRefresh } from '../api.js'
import { JobCardEntry, AttachmentUpload } from '../logbook.jsx'
import { JobCardApproval } from '../approval.jsx'
import { FailureDrawer } from './detail.jsx'
import { Icon, useData, fmtNum, clip, Page, Card, Kpis, Skel, Err, Empty, Pill, downloadCsv, isoDay } from './ui.jsx'

const PAGE = 150
const AGES = [['b1', '≤ 14 d', 0, 14], ['b2', '15–30 d', 15, 30], ['b3', '31–90 d', 31, 90], ['b4', '> 90 d', 91, Infinity]]
const STAT = { open: ['crit', 'Open', 'Open, awaiting close-out'], closed: ['good', 'Closed', 'Closed by the agency'], penalty: ['warn', 'Penalty', 'We fixed it (agency default)'] }
const days = (a, b) => Math.max(0, Math.round(((b ? new Date(`${b}T00:00:00`) : Date.now()) - new Date(`${a}T00:00:00`)) / 864e5))
const issuer = (v) => (v && v !== 'unknown' && !v.endsWith('-import') ? v : '')
const attUrl = (a) => a.url || `${API}/api/logbook/attachments/${a.id}`

function Scans({ jc, rb, canWrite }) {
  const [open, setOpen] = useState(false)
  const items = [...(jc.attachments || []), ...(rb?.attachments || [])]
  if (!canWrite && !items.length) return null
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <button type="button" className="e-btn sm ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{items.length ? `${items.length} scan${items.length > 1 ? 's' : ''}` : 'Add scan'}</button>
      {open && (canWrite
        ? <AttachmentUpload entryId={jc.id} existing={jc.attachments || []} label="Job card scan, photo or PDF" />
        : <div className="e-row">{items.map((a) => <a key={a.id} href={attUrl(a)} target="_blank" rel="noreferrer" className="e-chip">{a.filename}</a>)}</div>)}
      {open && canWrite && rb?.attachments?.length > 0 && <div className="e-row"><span className="e-mut">Closure proof</span>{rb.attachments.map((a) => <a key={a.id} href={attUrl(a)} target="_blank" rel="noreferrer" className="e-chip">{a.filename}</a>)}</div>}
    </div>
  )
}

export default function Jobs({ line = '' }) {
  const { me, canWrite } = useMe()
  const [tab, setTab] = useState('open')
  const [q, setQ] = useState('')
  const [ag, setAg] = useState('')
  const [age, setAge] = useState([])
  const [sort, setSort] = useState('recent')
  const [add, setAdd] = useState(null)
  const [limit, setLimit] = useState(PAGE)
  const [sel, setSel] = useState(null)
  const [assets, setAssets] = useState([])
  useEffect(() => setLimit(PAGE), [tab, q, ag, age, sort, line])
  useEffect(() => { if (canWrite) getJSON('/api/assets').then(setAssets).catch(() => {}) }, [canWrite])
  const lq = line ? `&line=${encodeURIComponent(line)}` : ''
  const { data, loading, error } = useData(`/api/logbook?entry_type=failure&limit=5000${lq}`)

  const all = (data || []).filter((f) => f.job_card_by).map((f) => {
    const jc = f.job_card_by, rb = f.resolved_by
    return { f, jc, rb, status: !rb ? 'open' : rb.via_job_card ? 'closed' : 'penalty', age: days(jc.log_date, rb ? rb.log_date : null) }
  })
  const agencies = [...new Set(all.map((c) => c.jc.attended_by).filter(Boolean))].sort()
  const ql = q.trim().toLowerCase()
  const cards = all.filter((c) => (!ag || c.jc.attended_by === ag) && (!ql || [c.f.asset_code, c.f.fault_type, c.f.text, c.f.station, c.f.category, c.jc.attended_by, c.jc.entered_by, c.jc.text].some((v) => (v || '').toLowerCase().includes(ql))))
  const by = { open: cards.filter((c) => c.status === 'open'), penalty: cards.filter((c) => c.status === 'penalty'), closed: cards.filter((c) => c.status === 'closed'), all: cards }
  const SORTS = {
    recent: ['Newest raised', (a, b) => (b.jc.log_date < a.jc.log_date ? -1 : b.jc.log_date > a.jc.log_date ? 1 : b.f.id - a.f.id)],
    oldest: ['Longest pending', (a, b) => b.age - a.age],
    asset: ['Asset code', (a, b) => (a.f.asset_code || '').localeCompare(b.f.asset_code || '')],
    agency: ['Agency', (a, b) => (a.jc.attended_by || '').localeCompare(b.jc.attended_by || '')],
    station: [W.Station, (a, b) => (a.f.station || a.jc.station || '').localeCompare(b.f.station || b.jc.station || '')],
  }
  const buckets = AGES.map(([k, l, lo, hi]) => [k, l, lo, hi, by.open.filter((c) => c.age >= lo && c.age <= hi).length]).filter((b) => b[4] > 0)
  const inAge = (c) => !age.length || buckets.some(([k, , lo, hi]) => age.includes(k) && c.status === 'open' && c.age >= lo && c.age <= hi)
  const view = by[tab].slice().sort(SORTS[sort][1]).filter(inAge)
  const done = [...by.closed, ...by.penalty]
  const turn = done.length ? Math.round(done.reduce((s, c) => s + c.age, 0) / done.length) : null

  const csv = () => downloadCsv(`amps-job-cards-${isoDay()}.csv`, [
    ['Raised', (c) => c.jc.log_date], ['Status', (c) => STAT[c.status][1]], ['Asset', (c) => c.f.asset_code], [W.Station, (c) => c.f.station || c.jc.station], ['Class', (c) => c.f.category],
    ['Fault', (c) => c.f.fault_type || c.f.text], ['Issued by', (c) => issuer(c.jc.entered_by)], ['Issued to', (c) => c.jc.attended_by], ['Job card detail', (c) => c.jc.text],
    ['Closed', (c) => c.rb?.log_date], ['Age (d)', (c) => c.age], ['Action taken', (c) => c.rb && (c.rb.action_taken || c.rb.text)],
  ], view)
  const print = () => { setLimit(Infinity); setTimeout(() => window.print(), 300) }

  return (
    <Page crumb={line || me?.line || ''} title="Job cards"
      actions={<>
        <button type="button" className="e-btn sm" onClick={csv} disabled={!view.length}><Icon n="download" s={14} />CSV</button>
        <button type="button" className="e-btn sm" onClick={print}><Icon n="print" s={14} />Print</button>
        {canWrite && <button type="button" className={`e-btn sm${add === 'bulk' ? ' pri' : ''}`} onClick={() => setAdd((v) => (v === 'bulk' ? null : 'bulk'))}>Bulk raise</button>}
        {canWrite && <button type="button" className="e-btn sm pri" onClick={() => setAdd((v) => (v === 'single' ? null : 'single'))}><Icon n="plus" s={14} />Raise job card</button>}
      </>}>
      <Err error={error} />
      <Kpis items={[
        { label: 'Open', value: data ? fmtNum(by.open.length) : null, sub: 'awaiting close-out', crit: by.open.length > 0, onClick: () => setTab('open') },
        { label: 'Penalty', value: data ? fmtNum(by.penalty.length) : null, sub: 'we fixed, agency default', onClick: () => setTab('penalty') },
        { label: 'Closed', value: data ? fmtNum(by.closed.length) : null, sub: 'by the agency', onClick: () => setTab('closed') },
        { label: 'Avg turnaround', value: data ? (turn != null ? `${turn} d` : '—') : null, sub: 'raised to closed' },
      ]} />
      {canWrite && add && (
        <Card title={add === 'bulk' ? 'Bulk raise job cards' : 'Raise a job card'} actions={<button type="button" className="e-btn sm ghost" onClick={() => setAdd(null)}>Close</button>}>
          <div className="ent-legacy"><JobCardEntry assets={assets} systems={[...new Set(assets.map((a) => a.system).filter(Boolean))].sort()} defaultDate={isoDay()} bulk={add === 'bulk'} onClose={() => setAdd(null)} onDone={() => { setAdd(null); triggerRefresh() }} /></div>
        </Card>
      )}
      <div className={`e-split${sel ? ' open' : ''}`}>
      <Card flush title={
        <div className="e-tabs" role="tablist">{[['open', 'Open'], ['penalty', 'Penalty'], ['closed', 'Closed'], ['all', 'All']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} title={STAT[k]?.[2] || 'Every job card'} onClick={() => { setTab(k); if (k !== 'open' && k !== 'all') setAge([]) }}>{l}<span className="e-c">{by[k].length}</span></button>
        ))}</div>}>
        <div className="e-fbar">
          <input className="e-in" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search asset, fault, agency…" aria-label="Search job cards" />
          <select className="e-sel" value={ag} onChange={(e) => setAg(e.target.value)} aria-label="Issued to"><option value="">All agencies</option>{agencies.map((a) => <option key={a}>{a}</option>)}</select>
          <select className="e-sel" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
          {(tab === 'open' || tab === 'all') && buckets.map(([k, l, , , n]) => <button key={k} type="button" className={`e-chip${age.includes(k) ? ' on' : ''}`} aria-pressed={age.includes(k)} onClick={() => setAge(age.includes(k) ? age.filter((x) => x !== k) : [...age, k])}>{l} · {n}</button>)}
          {(q || ag || age.length > 0) && <button type="button" className="e-btn sm ghost" onClick={() => { setQ(''); setAg(''); setAge([]) }}>Clear</button>}
          <span className="e-sp" /><span className="e-mut">{fmtNum(view.length)} shown</span>
        </div>
        {loading && !data ? <div className="e-cb"><Skel /></div> : view.length === 0 ? <Empty>{tab === 'open' ? 'No open job cards. Nothing to chase.' : 'None in this view.'}</Empty> : (
          <div className="e-tw">
            <table className="e-t">
              <thead><tr><th>{tab === 'open' ? 'Pending' : 'Status'}</th><th>Asset</th><th>Fault</th><th>Issued to</th><th>Raised</th><th className="hide-s">Job card</th>{canWrite && <th aria-label="Action" />}</tr></thead>
              <tbody>
                {view.slice(0, limit).map(({ f, jc, rb, status, age: a }) => {
                  const by_ = issuer(jc.entered_by)
                  return (
                    <tr key={f.id} className={`e-click${sel?.f.id === f.id ? ' sel' : ''}`} aria-selected={sel?.f.id === f.id} onClick={() => setSel(sel?.f.id === f.id ? null : { f, jc })}>
                      <td>{status === 'open' ? <Pill tone={a > 90 ? 'crit' : a > 30 ? 'warn' : 'plain'}>{a} d</Pill> : <Pill tone={STAT[status][0]}>{STAT[status][1]} · {a} d</Pill>}</td>
                      <td><code>{f.asset_code || '—'}</code><div className="e-mut">{[f.station || jc.station, f.category].filter(Boolean).join(' · ')}</div></td>
                      <td style={{ minWidth: 200 }}>{f.fault_type && <b>{f.fault_type} · </b>}{clip(f.text, 160)}</td>
                      <td>{jc.attended_by || '—'}{by_ && by_ !== jc.attended_by && <div className="e-mut">by {by_}</div>}</td>
                      <td className="e-num">{jc.log_date}<div className="e-mut">{rb ? `→ ${rb.log_date}` : '→ open'}</div></td>
                      <td className="hide-s" onClick={(e) => e.stopPropagation()}><div className="e-mut" title={jc.text}>{clip(jc.text, 60)}</div><div className="ent-legacy"><JobCardApproval jc={jc} f={f} /></div><Scans jc={jc} rb={rb} canWrite={canWrite} /></td>
                      {canWrite && <td onClick={(e) => e.stopPropagation()}>{status === 'open'
                        ? <div className="e-row"><a className="e-btn sm" href={`#/log?d=${f.log_date}&edit=${f.id}&resp=rectification`}>Close</a><a className="e-btn sm ghost" href={`#/log?d=${jc.log_date}&edit=${jc.id}`}>Edit</a></div>
                        : <a className="e-btn sm ghost" href={`#/log?d=${jc.log_date}&edit=${jc.id}`}>Edit</a>}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {view.length > limit && <div className="e-cb e-row"><span className="e-mut">{fmtNum(limit)} of {fmtNum(view.length)}</span><button type="button" className="e-btn sm" onClick={() => setLimit((l) => l + PAGE)}>Show more</button><button type="button" className="e-btn sm ghost" onClick={() => setLimit(Infinity)}>Show all</button></div>}
          </div>
        )}
      </Card>
      {sel && <FailureDrawer f={sel.f} jc={sel.jc} onClose={() => setSel(null)} canWrite={canWrite} />}
      </div>
    </Page>
  )
}
