// SPDX-License-Identifier: MIT
// ⌘K command palette — replaces the magic ball, dock and terminal.
// Type to jump to a page or an asset; type a command (L0, parsed here, no
// model) to get a draft write card; anything else goes to the agent
// (/api/ai/ask). Nothing is saved until a person presses Confirm, and the
// backend still checks the login's scope.
import { useEffect, useMemo, useRef, useState } from 'react'
import { triggerRefresh, useLiveAssets } from '../api.js'
import { Icon, call, go, isoDay } from './ui.jsx'

const now = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const shiftNow = () => { const h = new Date().getHours(); return h >= 6 && h < 14 ? 'M' : h >= 14 && h < 22 ? 'E' : 'N' }
const num = (s) => Number(String(s || '').replace('#', '')) || null

export const COMMANDS = [
  ['report <asset> <what happened>', 'File a failure on an asset'],
  ['ack <#id> [note]', 'Acknowledge a failure'],
  ['jobcard <#id> <work to do>', 'Raise a job card on a failure'],
  ['close <#id> <what was done>', 'Rectify and close a failure'],
  ['done <pm id>', 'Mark a planned PM done'],
  ['open <asset>', 'Open an asset'],
]

/** text → write draft | nav | null (= ask the agent). Deterministic (L0). */
export function parse(text) {
  const t = text.trim(), [w, a1, ...rest] = t.split(/\s+/), cmd = (w || '').toLowerCase(), more = rest.join(' ')
  const day = isoDay(), time = now()
  if (cmd === 'open' && a1) return { kind: 'nav', to: `/asset/${encodeURIComponent(a1)}` }
  if ((cmd === 'report' || cmd === 'fault') && a1 && more.length >= 3) {
    const body = { log_date: day, shift: shiftNow(), type: 'failure', time, asset_code: a1, text: more }
    return { kind: 'write', title: `File a failure on ${a1}`, lines: [`${day} ${time} · shift ${body.shift}`, more], run: () => call('POST', '/api/logbook', body), done: (r) => `Filed failure #${r.id} on ${a1}.` }
  }
  const id = num(a1)
  if (cmd === 'ack' && id) {
    const body = { acknowledged: true, ack: { date: day, time, text: more || 'Acknowledged' }, progress: 'open' }
    return { kind: 'write', title: `Acknowledge failure #${id}`, lines: [body.ack.text], run: () => call('PUT', `/api/logbook/${id}/resolution`, body), done: () => `Failure #${id} acknowledged.` }
  }
  if ((cmd === 'jobcard' || cmd === 'job') && id && more.length >= 3) {
    const body = { acknowledged: true, progress: 'job_card', detail: { date: day, time, text: more, via_job_card: true } }
    return { kind: 'write', title: `Raise a job card on failure #${id}`, lines: [more], run: () => call('PUT', `/api/logbook/${id}/resolution`, body), done: () => `Job card raised on #${id}.` }
  }
  if ((cmd === 'close' || cmd === 'rectify') && id && more.length >= 3) {
    const body = { progress: 'rectified', detail: { date: day, time, text: more, remarks: 'Closed' } }
    return { kind: 'write', title: `Rectify and close failure #${id}`, lines: [more], run: () => call('PUT', `/api/logbook/${id}/resolution`, body), done: () => `Failure #${id} closed.` }
  }
  if (cmd === 'done' && id) {
    const body = { done_date: day, shift: shiftNow(), time }
    return { kind: 'write', title: `Mark planned PM ${id} done`, lines: [`Files the maintenance entry for ${day}`], run: () => call('POST', `/api/planned/${id}/done`, body), done: (r) => `PM ${id} done · log entry #${r.log_entry_id}.` }
  }
  return null
}

export const layerOf = (r) => (!r?.model ? 'L0' : r.fallback || r.provider === 'gemma-onprem' ? 'L1' : 'L2')
export const tidy = (t) => String(t || '').replace(/^\s*[*-]\s+/gm, '• ').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1')

/** The agent's draft PM plan as a confirm-to-apply write card (null if none). */
export const planCard = (p) => (p ? { title: `Apply PM plan draft · ${p.count} assets (${p.scope})`, lines: (p.changes || []).slice(0, 4).map((c) => `${c.code || c.asset_code || ''} ${(c.before || []).join('/')} → ${(c.after || []).join('/')}`), run: () => call('POST', `/api/ai/plan/${p.id}/apply`), done: (x) => `Plan applied · ${x.applied ?? '?'} saved, ${x.skipped ?? 0} skipped.` } : null)

export function WriteCard({ card, canWrite }) {
  const [st, set] = useState({ s: 'draft' })
  const confirm = async () => {
    set({ s: 'busy' })
    try { const r = await card.run(); triggerRefresh(); set({ s: 'ok', msg: card.done ? card.done(r) : 'Saved.' }) } catch (x) { set({ s: 'err', msg: String(x.message || x) }) }
  }
  return (
    <div className={`e-wc ${st.s}`}>
      <div className="e-row"><span className="e-layer">draft</span><b>{card.title}</b></div>
      {card.lines?.map((l, i) => <div key={i} className="e-ink2" style={{ marginTop: 4 }}>{l}</div>)}
      {st.s === 'draft' && (canWrite
        ? <div className="e-row"><button type="button" className="e-btn sm pri" onClick={confirm}>Confirm</button><button type="button" className="e-btn sm ghost" onClick={() => set({ s: 'cancel' })}>Discard</button></div>
        : <div className="e-mut" style={{ marginTop: 8 }}>Viewer login. Sign in as staff to confirm.</div>)}
      {st.s === 'busy' && <div className="e-mut" style={{ marginTop: 8 }}>Saving…</div>}
      {st.s === 'ok' && <div style={{ marginTop: 8, color: 'var(--e-good)' }}>{st.msg}</div>}
      {st.s === 'err' && <div style={{ marginTop: 8, color: 'var(--e-crit)' }}>{st.msg}</div>}
      {st.s === 'cancel' && <div className="e-mut" style={{ marginTop: 8 }}>Discarded. Nothing saved.</div>}
    </div>
  )
}

export default function Palette({ onClose, canWrite, nav }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [out, setOut] = useState(null) // {kind:'write'|'answer'|'busy'|'error', …}
  const inp = useRef(null)
  const { assets } = useLiveAssets()
  useEffect(() => { inp.current?.focus() }, [])

  const t = q.trim().toLowerCase()
  const parsed = useMemo(() => (q.trim() ? parse(q) : null), [q])
  const items = useMemo(() => {
    const pages = nav.filter(([, l]) => !t || l.toLowerCase().includes(t)).slice(0, t ? 6 : 14).map(([h, l, ic]) => ({ k: `p${h}`, grp: 'Go to', ic, label: l, run: () => { if (/^https?:/.test(h)) window.open(h, '_blank', 'noopener'); else go(`#${h}`); onClose() } }))
    const hits = t.length >= 2 ? assets.filter((a) => `${a.code} ${a.name} ${a.location || ''}`.toLowerCase().includes(t)).slice(0, 6)
      .map((a) => ({ k: `a${a.line}|${a.code}`, grp: 'Assets', ic: 'asset', label: a.code, sub: `${a.name}${a.location ? ` · ${a.location}` : ''}`, run: () => { go(`#/asset/${encodeURIComponent(a.code)}`); onClose() } })) : []
    const cmds = !t ? COMMANDS.map(([c, d]) => ({ k: `c${c}`, grp: 'Commands', ic: 'draft', code: c, sub: d, run: () => { setQ(`${c.split(' ')[0]} `); inp.current?.focus() } })) : []
    const first = parsed?.kind === 'write'
      ? [{ k: 'w', grp: 'Draft', ic: 'draft', label: parsed.title, sub: 'Review, then Confirm', run: () => setOut(parsed) }]
      : parsed?.kind === 'nav' ? [{ k: 'n', grp: 'Go to', ic: 'asset', label: `Open ${q.trim().split(/\s+/)[1]}`, run: () => { go(`#${parsed.to}`); onClose() } }] : []
    const askIt = q.trim().length > 3 && !parsed ? [{ k: 'ask', grp: 'Ask the agent', ic: 'agent', label: q.trim(), sub: 'Answer from the live records', run: () => ask(q.trim()) }] : []
    return [...first, ...pages, ...hits, ...askIt, ...cmds]
  }, [t, q, parsed, assets, nav]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSel(0) }, [q])

  async function ask(question) {
    setOut({ kind: 'busy' })
    try {
      const r = await call('POST', '/api/ai/ask', { question: question.slice(0, 500), history: [] })
      const plan = planCard(r.plan)
      setOut({ kind: 'answer', text: r.answer, layer: layerOf(r), model: r.model, tools: r.tools?.length || 0, plan })
    } catch (x) { setOut({ kind: 'error', text: String(x.message || x) }) }
  }

  const key = (e) => {
    if (e.key === 'Escape') onClose()
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); items[sel]?.run() }
  }
  let lastGrp = ''
  return (
    <div className="e-veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="e-pal" role="dialog" aria-label="Command palette">
        <input ref={inp} value={q} onChange={(e) => { setQ(e.target.value); setOut(null) }} onKeyDown={key} placeholder="Jump to a page or asset, type a command, or ask a question" aria-label="Command" />
        <div className="e-pal-body">
          {out?.kind === 'write' && <WriteCard card={out} canWrite={canWrite} />}
          {out?.kind === 'busy' && <div className="e-ans">Looking it up…</div>}
          {out?.kind === 'error' && <div className="e-ans" style={{ color: 'var(--e-crit)' }}>Agent unavailable: {out.text}</div>}
          {out?.kind === 'answer' && (
            <>
              <div className="e-ans">{tidy(out.text)}
                <div className="e-draft" style={{ marginTop: 8 }}><span className="e-layer hot">{out.layer}</span> {out.model || 'deterministic'}{out.tools ? ` · ${out.tools} lookups` : ''} · draft, a person confirms</div>
              </div>
              {out.plan && <WriteCard card={out.plan} canWrite={canWrite} />}
            </>
          )}
          {!out && items.map((it, i) => {
            const head = it.grp !== lastGrp ? (lastGrp = it.grp) : null
            return (
              <div key={it.k}>
                {head && <div className="e-pal-grp">{head}</div>}
                <button type="button" className={`e-pal-it${i === sel ? ' sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={it.run}>
                  <Icon n={it.ic} s={14} />{it.code ? <code>{it.code}</code> : <span className="e-ell">{it.label}</span>}{it.sub && <span className="e-mut e-ell">{it.sub}</span>}
                </button>
              </div>
            )
          })}
          {!out && !items.length && <div className="e-empty">No match. Press Enter to ask the agent.</div>}
        </div>
        <div className="e-pal-foot"><span>↑↓ move</span><span>↵ run</span><span>esc close</span><span className="e-sp" /><span>Commands are L0 (no model). Writes wait for Confirm.</span></div>
      </div>
    </div>
  )
}
