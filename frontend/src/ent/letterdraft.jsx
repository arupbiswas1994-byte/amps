// SPDX-License-Identifier: BUSL-1.1
// Draft a letter — a new letter or a reply, grounded in the record: the thread
// (the letter answered, what it cites, other letters on the same asset), the
// asset's failures, its drawings and any linked contract clauses. POST
// /api/correspondence/draft returns a draft (Gemini L2, else the L0 template)
// and what it cites; every reference shows as a chip. The person edits it, then
// prints or copies it. Nothing is saved and nothing is sent from here.
import { useEffect, useMemo, useState } from 'react'
import { partyOf } from '../letters.jsx'
import { Icon, Page, Card, Err, Empty, AiNote, useData, call, assetHref, clip } from './ui.jsx'
import { RefChip, letterHref } from './letters.jsx'
import { viewHref } from './drawings.jsx'

const fmtD = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')
const label = (raw) => { const p = partyOf(raw); return p?.label || raw || '' }
const failHref = (f) => `#/log?d=${f.log_date}&edit=${f.id}`

function Chips({ d, only }) {
  const c = d.context, pick = (k) => (only ? c[k].filter((x) => d.cites[k].includes(x.id)) : c[k])
  const L = pick('letters'), F = pick('failures'), D = pick('drawings'), C = pick('clauses')
  if (!L.length && !F.length && !D.length && !C.length && !(d.assets || []).length) return null
  return (
    <div className="e-refs">
      {L.map((r) => <RefChip key={`l${r.id}`} r={r} />)}
      {F.map((f) => <a key={`f${f.id}`} className="e-ref" href={failHref(f)} title={f.text}><b>Failure</b>{f.asset_code} {fmtD(f.log_date)}</a>)}
      {D.map((x) => <a key={`d${x.id}`} className="e-ref" href={viewHref(x.id)} title={x.title}><b>Drawing</b>{clip(x.title, 36)}</a>)}
      {C.map((x) => <span key={`c${x.id}`} className="e-ref" title={x.extract}><b>Clause</b>{x.vol} {x.clause || x.topic}</span>)}
      {!only && (d.assets || []).map((a) => <a key={`a${a}`} className="e-ref" href={assetHref(a)}><Icon n="asset" s={11} />{a}</a>)}
    </div>
  )
}

/** The letter as it will print: the page's own letterhead, ref line, subject, body. */
function Sheet({ from, to, refLine, subject, body }) {
  return (
    <article className="e-letter">
      <div className="lh"><span><b>{from || '—'}</b></span><span className="mono">No. ______________<br />{new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</span></div>
      <p>To,<br />{to || '—'}</p>
      {refLine && <p className="mono">Ref: {refLine}</p>}
      <div className="sub">Sub: {subject || '—'}</div>
      {(body || '').split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
      <p style={{ marginTop: 28 }}>{from ? `(${from})` : ''}</p>
    </article>
  )
}

export default function LetterDraft({ query }) {
  const reply = query?.get?.('reply') || ''
  const asset = query?.get?.('asset') || ''
  const fid = query?.get?.('f') || ''
  const orig = useData(reply ? `/api/correspondence/${encodeURIComponent(reply)}` : null)
  const reg = useData('/api/correspondence')
  const rows = useMemo(() => (Array.isArray(reg.data) ? reg.data : []), [reg.data])
  const [purpose, setPurpose] = useState('')
  const [refs, setRefs] = useState([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [d, setD] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [copied, setCopied] = useState(false)
  const r0 = orig.data

  useEffect(() => { if (r0) { setFrom((v) => v || label(r0.recipient)); setTo((v) => v || label(r0.sender)) } }, [r0])

  const draft = async () => {
    setBusy(true); setError(null)
    try {
      const j = await call('POST', '/api/correspondence/draft', {
        reply_to: reply ? Number(reply) : null, asset_code: asset || null, failure_id: fid ? Number(fid) : null,
        to: to || null, purpose, refs: refs.map((x) => x.id),
      })
      setD(j); setSubject(j.subject); setBody(j.body)
      if (!from && j.from) setFrom(label(j.from))
      if (!to && j.to) setTo(label(j.to))
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const text = () => [...(from ? [`From: ${from}`] : []), `To: ${to || '—'}`, ...(d?.ref_line ? [`Ref: ${d.ref_line}`] : []), `Sub: ${subject}`, '', body].join('\n')
  const copy = async () => {
    try { await navigator.clipboard.writeText(text()); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* clipboard blocked */ }
  }
  const addable = rows.filter((x) => String(x.id) !== reply && !refs.some((y) => y.id === x.id))
  const title = r0 ? `Reply · ${r0.ref_no || r0.subject}` : asset ? `Letter · ${asset}` : 'New letter'
  const back = r0 ? <a className="e-btn sm ghost" href={letterHref(r0.id)}><span aria-hidden="true">←</span>The letter</a>
    : <a className="e-btn sm ghost" href="#/letters"><span aria-hidden="true">←</span>Letters</a>

  return (
    <Page crumb={<>Letters · draft</>} title={title}
      actions={<>{back}{d && <>
        <button type="button" className="e-btn sm" onClick={copy}><Icon n="sheet" s={14} />{copied ? 'Copied' : 'Copy'}</button>
        <button type="button" className="e-btn sm pri" onClick={() => window.print()}><Icon n="print" s={14} />Print</button>
      </>}</>}>
      <div className="e-ff">
        <div className="e-grid">
          <Card title="1 · What the letter should say" meta="in your words" className="e-noprint">
            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'minmax(0, 1fr)' }}>
              <div className="e-ld-2">
                <label className="e-fl">From<input className="e-in" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Your office" /></label>
                <label className="e-fl">To<input className="e-in" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Addressee" /></label>
              </div>
              <label className="e-fl">Purpose
                <textarea className="e-in" rows={3} value={purpose} onChange={(e) => setPurpose(e.target.value)}
                  placeholder={r0 ? 'e.g. Settings accepted; ask for the load study by month end.' : 'e.g. Ask the vendor to attend and send the test report.'} />
              </label>
              <div>
                <div className="e-mut" style={{ fontSize: 12, marginBottom: 4 }}>Also cite</div>
                <div className="e-refs">
                  {r0 && <span className="e-ref on" title="The letter you are replying to"><b>Reply to</b>{r0.ref_no}</span>}
                  {refs.map((x) => (
                    <span key={x.id} className="e-ref"><b>{x.mode === 'email' ? 'Email' : x.mode === 'mom' ? 'MOM' : 'Letter'}</b>{x.ref_no}
                      <button type="button" className="e-x" onClick={() => setRefs(refs.filter((y) => y.id !== x.id))} aria-label={`Remove ${x.ref_no}`}>×</button></span>
                  ))}
                  {refs.length < 8 && addable.length > 0 && (
                    <select className="e-sel" value="" onChange={(e) => { const x = rows.find((y) => String(y.id) === e.target.value); if (x) setRefs([...refs, x]) }} aria-label="Add a letter to cite">
                      <option value="">+ letter on record…</option>
                      {addable.slice(0, 200).map((x) => <option key={x.id} value={x.id}>{x.ref_no || x.id} · {clip(x.subject, 60)}</option>)}
                    </select>
                  )}
                </div>
              </div>
              <div className="e-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="e-btn pri" onClick={draft} disabled={busy}><Icon n="agent" s={14} />{busy ? 'Drafting…' : d ? 'Draft again' : 'Draft the letter'}</button>
                <span className="e-mut" style={{ fontSize: 13 }}>Uses the thread, the asset's failures, its drawings and linked clauses. Nothing is sent.</span>
              </div>
              <Err error={error} />
            </div>
          </Card>

          {d && (
            <Card title="2 · The draft" meta="edit before you print" className="e-noprint">
              <AiNote title={`Letter · ${d.layer === 'L2' ? 'Gemini' : 'template'}`} layers={[d.layer]}>
                <div style={{ display: 'grid', gap: 10, marginTop: 6 }}>
                  {d.ref_line && <div className="e-mut" style={{ fontSize: 12.5 }}>Ref: {d.ref_line}</div>}
                  <label className="e-fl">Subject<input className="e-in" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
                  <label className="e-fl">Body<textarea className="e-in e-ld-body" rows={12} value={body} onChange={(e) => setBody(e.target.value)} /></label>
                  <div><div className="e-mut" style={{ fontSize: 12, marginBottom: 4 }}>Cites</div><Chips d={d} only /></div>
                  {d.note && <div className="e-mut" style={{ fontSize: 12.5 }}>{d.note}</div>}
                </div>
              </AiNote>
            </Card>
          )}

          {d && (
            <div>
              <div className="e-mut e-noprint" style={{ fontSize: 12, margin: '2px 0 6px' }}>3 · Preview — prints like this</div>
              <Sheet from={from} to={to} refLine={d.ref_line} subject={subject} body={body} />
            </div>
          )}
        </div>

        <div className="e-grid e-noprint">
          {r0 && (
            <Card title="Replying to" meta={fmtD(r0.date)}>
              <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
                <a href={letterHref(r0.id)}><b>{r0.subject || r0.ref_no}</b></a>
                <code style={{ fontSize: 12 }}>{r0.ref_no}</code>
                <div className="e-mut">{clip(r0.brief, 280)}</div>
                <div className="e-mut" style={{ fontSize: 12 }}>{label(r0.sender)} → {label(r0.recipient)}</div>
              </div>
            </Card>
          )}
          <Card title="On record" meta={d ? `${d.context.letters.length + d.context.failures.length + d.context.drawings.length + d.context.clauses.length}` : ''}>
            {!d ? <Empty>Draft once to see the thread, failures and drawings it draws on.</Empty> : (
              <div style={{ display: 'grid', gap: 12, fontSize: 13 }}>
                {d.context.letters.length > 0 && <div><div className="e-mut" style={{ fontSize: 12, marginBottom: 4 }}>Thread</div>
                  <div style={{ display: 'grid', gap: 6 }}>{d.context.letters.map((x) => (
                    <div key={x.id}><RefChip r={x} /> <span className="e-mut">{fmtD(x.date)} · {clip(x.subject, 70)}</span></div>
                  ))}</div></div>}
                {d.context.failures.length > 0 && <div><div className="e-mut" style={{ fontSize: 12, marginBottom: 4 }}>Failures</div>
                  <div style={{ display: 'grid', gap: 6 }}>{d.context.failures.map((f) => (
                    <a key={f.id} href={failHref(f)}><code>{f.asset_code}</code> {fmtD(f.log_date)} · {f.fault_type || clip(f.text, 60)}{f.restored ? '' : ' · open'}</a>
                  ))}</div></div>}
                {(d.context.drawings.length > 0 || d.context.clauses.length > 0 || (d.assets || []).length > 0) && <div>
                  <div className="e-mut" style={{ fontSize: 12, marginBottom: 4 }}>Assets, drawings, clauses</div>
                  <Chips d={{ ...d, context: { ...d.context, letters: [], failures: [] } }} />
                </div>}
              </div>
            )}
          </Card>
        </div>
      </div>
    </Page>
  )
}
