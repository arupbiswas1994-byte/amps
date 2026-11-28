// SPDX-License-Identifier: BUSL-1.1
// Agent — chat over /api/ai/ask with history. Each answer shows what it
// looked up and which layer answered; a drafted PM plan is a write card a
// person confirms. ?q= from other screens is sent once on open.
import { useEffect, useRef, useState } from 'react'
import { Icon, call, Page, Card, AI_LAYERS } from './ui.jsx'
import { WriteCard, planCard, layerOf, tidy } from './palette.jsx'

const SUGGEST = [
  'Which failures are still open this week?',
  'Which assets are at the highest risk right now?',
  'Which agencies have overdue PM this month?',
  'How is MTTR trending over the last three months?',
]
const TOOL = {
  list_sites: 'Sites', search_assets: 'Asset register', overdue_pm: 'PM schedule',
  failure_summary: 'Failure log', asset_history: 'Asset history', draft_pm_plan: 'Maintenance plan',
}
const hotOf = (m) => {
  if (!m || m.error) return new Set()
  const h = new Set([layerOf(m)])
  if ((m.tools || []).some((t) => /risk|predict/i.test(t.tool || ''))) h.add('L3')
  return h
}

export default function Agent({ query, canWrite }) {
  const [msgs, setMsgs] = useState([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const sent = useRef(false)
  const end = useRef(null)

  async function ask(text) {
    const question = (text ?? q).trim().slice(0, 500)
    if (!question || busy) return
    setQ('')
    const history = msgs.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text })).slice(-6)
    setMsgs((m) => [...m, { role: 'user', text: question }])
    setBusy(true)
    try {
      const r = await call('POST', '/api/ai/ask', { question, history })
      setMsgs((m) => [...m, { role: 'assistant', text: r.answer, tools: r.tools, model: r.model, provider: r.provider, fallback: r.fallback, plan: planCard(r.plan) }])
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', text: String(e.message || e) || 'The agent could not answer just now.', error: true }])
    } finally { setBusy(false) }
  }

  useEffect(() => {
    const pre = query?.get?.('q')
    if (pre && !sent.current) { sent.current = true; ask(pre) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }) }, [msgs, busy])

  const last = [...msgs].reverse().find((m) => m.role === 'assistant')
  const hot = hotOf(last)

  return (
    <Page crumb="Answers from the live records" title="Agent"
      actions={msgs.length > 0 && <button type="button" className="e-btn sm" onClick={() => setMsgs([])} disabled={busy}>New chat</button>}>
      <div className="e-grid e-gs">
        <Card flush className="e-chat">
          <div className="e-msgs" aria-live="polite">
            {!msgs.length && (
              <div className="e-empty" style={{ padding: '40px 12px' }}>
                <b style={{ color: 'var(--e-ink)' }}>Ask in plain words: English, हिन्दी or বাংলা.</b>
                <div>Every answer is looked up in the register, PM schedule and failure log.</div>
              </div>
            )}
            {msgs.map((m, i) => m.role === 'user' ? <div key={i} className="e-me">{m.text}</div> : (
              <div key={i} className={`e-bot${m.error ? ' err' : ''}`}>
                {!!m.tools?.length && <div className="e-refs" style={{ marginBottom: 6 }}>{[...new Set(m.tools.map((t) => TOOL[t.tool] || t.tool))].map((t) => <span key={t} className="e-ref"><Icon n="search" s={11} />{t}</span>)}</div>}
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.error ? m.text : tidy(m.text)}</div>
                {m.plan && <WriteCard card={m.plan} canWrite={canWrite} />}
                {!m.error && <div className="e-draft" style={{ marginTop: 6 }}><span className="e-layer hot">{layerOf(m)}</span> {m.model ? `${m.model} · ${m.provider === 'gemma-onprem' ? `on-prem${m.fallback ? ' fallback' : ''}` : 'cloud'}` : 'rules and SQL'} · draft, a person confirms</div>}
              </div>
            ))}
            {busy && <div className="e-bot e-mut">Looking it up…</div>}
            <div ref={end} />
          </div>
          <div className="e-row" style={{ padding: '0 16px 8px', flexWrap: 'wrap', gap: 6 }}>
            {SUGGEST.map((s) => <button type="button" key={s} className="e-chip" onClick={() => ask(s)} disabled={busy}>{s}</button>)}
          </div>
          <form className="e-ask" onSubmit={(e) => { e.preventDefault(); ask() }}>
            <input className="e-in" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about any asset, failure or PM…" aria-label="Ask the agent" />
            <button type="submit" className="e-btn pri" disabled={busy || !q.trim()}>Send</button>
          </form>
        </Card>
        <Card title="How the agent answers">
          <div className="e-stack" style={{ display: 'grid', gap: 10 }}>
            {AI_LAYERS.map(([id, name, desc]) => (
              <div key={id} className="e-row" style={{ alignItems: 'flex-start', gap: 8 }}>
                <span className={`e-layer${hot.has(id) ? ' hot' : ''}`}>{id}</span>
                <div><b style={{ fontSize: 13 }}>{name}</b><div className="e-mut" style={{ fontSize: 12 }}>{desc}</div></div>
              </div>
            ))}
            <div className="e-draft">{last && !last.error ? 'Highlighted: the layer behind the last answer.' : 'Ask a question to see which layer answers.'}</div>
            <div className="e-draft">Every AI output is a draft. A person confirms every record.</div>
          </div>
        </Card>
      </div>
    </Page>
  )
}
