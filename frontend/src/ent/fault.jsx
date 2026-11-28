// SPDX-License-Identifier: MIT
// Find the fault — guided fault-finding: asset and failure → symptom → seen
// before (/api/similar) → drawings → checks (L0 rules) → likely cause (L2
// Gemini draft, L0 rules when AI is off) → raise the job card in the log book.
// Nothing here writes: the cause is a draft and the job card is raised by a
// person in the log book form.
import { useEffect, useMemo, useState } from 'react'
import { useLiveAssets } from '../api.js'
import { Icon, Page, Card, Pill, Skel, Err, Empty, AiNote, useData, call, go, assetHref, fmtHours, clip } from './ui.jsx'
import { DrawingsPanel, viewHref } from './drawings.jsx'

const STEPS = ['Asset', 'Symptom', 'Seen before', 'Drawings', 'Checks', 'Likely cause', 'Job card']
const RES = [['ok', 'OK'], ['fault', 'Fault'], ['skip', 'Skip']]
const href = (asset, f) => `#/fault?asset=${encodeURIComponent(asset)}${f ? `&f=${f}` : ''}`

function Pick() {
  const { assets, loading, error } = useLiveAssets()
  const [q, setQ] = useState('')
  const s = q.trim().toLowerCase()
  const list = useMemo(() => (s ? assets.filter((a) => [a.code, a.name, a.location].some((v) => (v || '').toLowerCase().includes(s))).slice(0, 30) : []), [assets, s])
  return (
    <Card title="Which asset?" meta="search, or open a failure and press Find the fault" flush>
      <div className="e-fbar"><input className="e-in" type="search" autoFocus placeholder="Search asset code, name or location" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search assets" /></div>
      <Err error={error} />
      {loading && !assets.length ? <div className="e-cb"><Skel rows={4} /></div> : !s ? <Empty>Type a code or a name. <a href="#/failures">Open failures</a> also have a Find the fault button.</Empty> : !list.length ? <Empty>No asset matches "{q}".</Empty> : (
        <div className="e-list">
          {list.map((a) => (
            <a key={`${a.line}|${a.code}`} className="e-li" href={href(a.code)}>
              <span style={{ flex: 1, minWidth: 0 }}><div className="e-ell"><code>{a.code}</code></div><div className="e-mut e-ell">{a.name}{a.location ? ` · ${a.location}` : ''}</div></span>
              <span className="e-btn sm">Start</span>
            </a>
          ))}
        </div>
      )}
    </Card>
  )
}

function Seen({ code, fid }) {
  const { data, loading, error } = useData(`/api/similar?asset_code=${encodeURIComponent(code)}${fid ? `&failure_id=${fid}` : ''}&k=3`)
  const m = data?.matches || []
  return (
    <Card title="3 · Seen before" meta={data?.mode ? (data.mode === 'embedding' ? 'L1 · meaning match' : 'L0 · word match') : ''} flush>
      <Err error={error} />
      {loading && !data ? <div className="e-cb"><Skel rows={3} /></div> : !m.length ? <Empty>Nothing like this has been fixed before on record.</Empty> : (
        <div className="e-list">
          {m.map((x) => (
            <div key={x.failure_id} className="e-li" style={{ alignItems: 'flex-start' }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <div className="e-ell"><code>{x.asset_code}</code> · {String(x.started_at).slice(0, 10)} <span className="e-mut">· {Math.round(x.score * 100)}% match</span></div>
                <div className="e-mut">{x.fault_type ? <b>{x.fault_type}. </b> : null}{clip(x.description, 110)}</div>
                <div><Icon n="done" s={12} /> {clip(x.fix, 160)}{x.downtime_hrs != null ? <span className="e-mut"> · down {fmtHours(x.downtime_hrs)}</span> : null}</div>
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

export default function Fault({ query, canWrite }) {
  const code = query?.get?.('asset') || ''
  const fid = Number(query?.get?.('f')) || null
  const fl = useData(code ? `/api/logbook?entry_type=failure&asset_code=${encodeURIComponent(code)}&limit=50` : null)
  const fails = useMemo(() => (Array.isArray(fl.data) ? fl.data : []).filter((e) => e.type === 'failure' || !e.type), [fl.data])
  const f = fid ? fails.find((e) => e.id === fid) : null
  const open = fails.filter((e) => !e.ended_at && e.state !== 'resolved').slice(0, 6)

  const [symptom, setSymptom] = useState('')
  const [checks, setChecks] = useState(null)
  const [res, setRes] = useState({})
  const [cause, setCause] = useState(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => { setSymptom(f ? `${f.fault_type ? `${f.fault_type}. ` : ''}${f.text || ''}`.trim() : ''); setChecks(null); setRes({}); setCause(null) }, [code, f?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const getChecks = async () => {
    setBusy('checks'); setErr('')
    try { const j = await call('POST', '/api/fault/checks', { asset_code: code, symptom }); setChecks(j.checks); setRes({}); setCause(null) } catch (e) { setErr(String(e.message || e)) } finally { setBusy('') }
  }
  const draft = async () => {
    setBusy('cause'); setErr('')
    const done = (checks || []).filter((c) => c.id !== 'safety').map((c) => ({ text: c.text, result: res[c.id] || 'skip', cause: c.cause || '', fix: c.fix || '' }))
    try { setCause(await call('POST', '/api/fault/cause', { asset_code: code, failure_id: f?.id || null, location: f?.station || '', symptom, checks: done })) } catch (e) { setErr(String(e.message || e)) } finally { setBusy('') }
  }
  const copy = async () => {
    if (!cause) return
    const t = `${code} — likely cause (draft, ${cause.layer}): ${cause.likely_cause}\n${cause.reasoning}\nNext:\n${cause.next_steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
    try { await navigator.clipboard.writeText(t); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* clipboard blocked */ }
  }

  if (!code) {
    return <Page crumb="Guided fault-finding" title="Find the fault"><Stepper at={0} /><Pick /></Page>
  }
  const marked = Object.keys(res).length
  const at = cause ? 5 : checks ? 4 : symptom ? 1 : 0
  const jobHref = f ? `#/log?d=${f.log_date}&edit=${f.id}&resp=job_card` : `#/snap/${encodeURIComponent(code)}`
  const byId = Object.fromEntries((cause?.similar || []).map((m) => [m.failure_id, m]))
  const dwg = Object.fromEntries((cause?.drawings || []).map((d) => [d.id, d]))

  return (
    <Page crumb={<><a href="#/fault">Find the fault</a> · guided</>} title={<><code>{code}</code>{f ? ` · ${f.fault_type || 'failure'}` : ''}</>}
      actions={<a className="e-btn sm" href={assetHref(code)}><Icon n="asset" s={14} />Asset</a>}>
      <Stepper at={at} />
      <div className="e-ff">
        <div className="e-grid">
          <Card title="1 · Asset and failure" meta={f ? `logged ${f.log_date}` : 'no failure picked'}>
            <Err error={fl.error} />
            {f ? <div>{f.fault_type && <b>{f.fault_type} · </b>}{f.text}{f.station ? <span className="e-mut"> · {f.station}</span> : null}</div>
              : fl.loading ? <Skel rows={2} /> : open.length ? (
                <div className="e-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <span className="e-mut">Open failures on this asset:</span>
                  {open.map((e) => <a key={e.id} className="e-chip" href={href(code, e.id)}>{e.log_date} · {clip(e.fault_type || e.text, 40)}</a>)}
                </div>
              ) : <div className="e-mut">No open failure on record. Describe the symptom below; report it with Snap when found.</div>}
          </Card>

          <Card title="2 · Symptom" meta="what you see, hear, smell or read">
            <div style={{ display: 'grid', gap: 8 }}>
              <textarea className="e-ta" rows={3} value={symptom} onChange={(e) => setSymptom(e.target.value)} placeholder="e.g. seal leaking at the drive end, water on the terminal box" aria-label="Symptom" />
              <div className="e-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="e-btn sm pri" disabled={!symptom.trim() || busy === 'checks'} onClick={getChecks}><Icon n="wrench" s={14} />{checks ? 'Refresh the checks' : 'Get the checks'}</button>
                <span className="e-layer hot">L0</span><span className="e-mut">rules only, no AI</span>
              </div>
            </div>
          </Card>

          <Card title="5 · Checks" meta={checks ? `${marked} of ${checks.length - 1} marked` : 'after the symptom'} flush>
            {!checks ? <Empty>Get the checks from the symptom first.</Empty> : (
              <div className="e-list">
                {checks.map((c, i) => (
                  <div key={c.id} className="e-li e-chk" style={{ alignItems: 'flex-start' }}>
                    <span className="e-num" style={{ width: 20 }}>{i === 0 ? '!' : i}</span>
                    <span style={{ flex: 1, minWidth: 0 }}><div>{c.text}</div><div className="e-mut">{c.why}</div></span>
                    {c.id === 'safety' ? <Pill tone="warn">First</Pill> : (
                      <div className="e-seg" role="group" aria-label={`Result: ${c.text}`}>
                        {RES.map(([k, l]) => <button key={k} type="button" className={res[c.id] === k ? 'on' : ''} aria-pressed={res[c.id] === k} onClick={() => setRes((r) => ({ ...r, [c.id]: k }))}>{l}</button>)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="6 · Likely cause" meta="draft — a person confirms">
            <div style={{ display: 'grid', gap: 10 }}>
              <div className="e-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="e-btn sm pri" disabled={!checks || busy === 'cause'} onClick={draft}><Icon n="agent" s={14} />{busy === 'cause' ? 'Drafting…' : cause ? 'Draft again' : 'Draft the likely cause'}</button>
                <span className="e-mut">Uses your checks, the past fixes and the drawings.</span>
              </div>
              {err && <div className="e-err">{err}</div>}
              {cause && (
                <AiNote title={`Likely cause · ${cause.layer === 'L2' ? 'Gemini' : 'rules'}`} layers={[cause.layer, ...(cause.similar_mode === 'embedding' ? ['L1'] : [])]}>
                  <div style={{ display: 'grid', gap: 8 }}>
                    <div><b>{cause.likely_cause}</b> <span className="e-mut">· confidence {Math.round((cause.confidence || 0) * 100)}%</span></div>
                    {cause.reasoning && <div className="e-ink2">{cause.reasoning}</div>}
                    {cause.next_steps?.length > 0 && <ol style={{ margin: 0, paddingLeft: 20 }}>{cause.next_steps.map((s) => <li key={s}>{s}</li>)}</ol>}
                    {(cause.cites_similar?.length > 0 || cause.cites_drawings?.length > 0) && (
                      <div className="e-refs">
                        {cause.cites_similar.map((id) => byId[id] && <span key={id} className="e-ref" title={byId[id].fix}>past fix · {byId[id].asset_code} {String(byId[id].started_at).slice(0, 10)}</span>)}
                        {cause.cites_drawings.map((id) => dwg[id] && <a key={id} className="e-ref" href={viewHref(id)}>drawing · {clip(dwg[id].title, 40)}</a>)}
                      </div>
                    )}
                    {cause.note && <div className="e-mut">{cause.note}</div>}
                  </div>
                </AiNote>
              )}
            </div>
          </Card>

          <Card title="7 · Raise the job card" meta="in the log book, by a person">
            <div className="e-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {canWrite
                ? <a className={`e-btn sm${cause ? ' pri' : ''}`} href={jobHref}><Icon n="jobs" s={14} />{f ? 'Raise job card' : 'Report the failure first'}</a>
                : <span className="e-mut">Sign in as a writer to raise a job card.</span>}
              <button type="button" className="e-btn sm" disabled={!cause} onClick={copy}>{copied ? 'Copied' : 'Copy the draft'}</button>
              <a className="e-btn sm" href={`#/letters/draft?asset=${encodeURIComponent(code)}${f ? `&f=${f.id}` : ''}`}><Icon n="letter" s={14} />Draft a letter</a>
              <button type="button" className="e-btn sm ghost" onClick={() => go(`#/agent?q=${encodeURIComponent(`${code}: ${symptom} What else should we check?`)}`)}><Icon n="agent" s={14} />Ask the agent</button>
            </div>
          </Card>
        </div>
        <div className="e-grid">
          <Seen code={code} fid={f?.id} />
          <DrawingsPanel code={code} location={f?.station || ''} title="4 · Drawings and manuals" />
        </div>
      </div>
    </Page>
  )
}

function Stepper({ at }) {
  return (
    <div className="e-steps e-ff-steps" aria-label="Progress">
      {STEPS.map((t, i) => <div key={t} className={`e-step${i === at ? ' on' : ''}`}><div className="n">Step {i + 1}</div><b>{t}</b></div>)}
    </div>
  )
}
