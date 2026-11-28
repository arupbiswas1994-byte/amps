// SPDX-License-Identifier: MIT
// FailureDrawer — the side panel a failure / job card row opens: what happened,
// the asset's drawings and manuals, and the next steps (find the fault, open
// the asset, resolve in the log book, ask the agent).
import { useEffect, useRef } from 'react'
import { Icon, go, fmtHours, assetHref, Card, Pill } from './ui.jsx'
import { DrawingsPanel } from './drawings.jsx'

export function FailureDrawer({ f, jc, onClose, canWrite }) {
  const box = useRef(null)
  useEffect(() => { box.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }) }, [f?.id])
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [onClose])
  if (!f) return null
  const done = f.state === 'resolved' || !!f.ended_at
  const ask = `${f.asset_code || 'An asset'} has a failure: ${f.fault_type ? `${f.fault_type}. ` : ''}${(f.text || '').slice(0, 240)} What has failed like this before, and what should we check first?`
  return (
    <aside className="e-drawer e-grid" ref={box} aria-label="Failure detail">
      <Card title={f.asset_code ? <code>{f.asset_code}</code> : 'Unlinked failure'} meta={f.category || ''}
        actions={<button type="button" className="e-btn sm ghost" onClick={onClose} aria-label="Close"><Icon n="x" s={14} /></button>}>
        <div style={{ display: 'grid', gap: 10 }}>
          <div>{f.fault_type && <b>{f.fault_type} · </b>}{f.text || '—'}</div>
          <dl className="e-dl">
            <dt>State</dt><dd>{done ? <Pill k="resolved">Restored</Pill> : <Pill k={f.state || 'open'} />}</dd>
            <dt>Occurred</dt><dd>{f.log_date}{f.started_at && f.started_at.slice(11, 16) !== '00:00' ? ` ${f.started_at.slice(11, 16)}` : ''}</dd>
            {f.ended_at && <><dt>Restored</dt><dd>{f.ended_at.slice(0, 16).replace('T', ' ')}</dd></>}
            {f.down_hours != null && <><dt>Down</dt><dd>{fmtHours(f.down_hours)}</dd></>}
            {(f.station || jc?.station) && <><dt>Station</dt><dd>{f.station || jc.station}</dd></>}
            {(f.attended_by || f.entered_by) && <><dt>Team</dt><dd>{f.attended_by || f.entered_by}</dd></>}
            {jc && <><dt>Job card</dt><dd>{jc.attended_by || '—'} · {jc.log_date}{jc.text ? <div className="e-mut">{jc.text}</div> : null}</dd></>}
          </dl>
          <div className="e-row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {f.asset_code && <a className="e-btn sm pri" href={`#/fault?asset=${encodeURIComponent(f.asset_code)}&f=${f.id}`}><Icon n="wrench" s={14} />Find the fault</a>}
            {f.asset_code && <a className="e-btn sm" href={assetHref(f.asset_code)}><Icon n="asset" s={14} />Asset</a>}
            {canWrite && <a className="e-btn sm" href={`#/log?d=${f.log_date}&edit=${f.id}${done ? '' : '&resp=rectification'}`}>{done ? 'Edit' : 'Resolve'}</a>}
            <button type="button" className="e-btn sm ghost" onClick={() => go(`#/agent?q=${encodeURIComponent(ask)}`)}><Icon n="agent" s={14} />Ask</button>
          </div>
        </div>
      </Card>
      {f.asset_code && <DrawingsPanel code={f.asset_code} location={f.station || jc?.station || ''} title="Drawings and manuals" />}
    </aside>
  )
}
