// SPDX-License-Identifier: BUSL-1.1
// Magic ball + Ask AMPS terminal — the agent's hands and legs.
// The ball floats like an Android assistive-touch button: drag it to any edge,
// tap it for the quick workflows. The terminal at the bottom takes plain
// commands (report, ack, job card, close, PM done, open) and free questions.
// Commands are parsed here first (L0, deterministic); anything else goes to the
// agent (/api/ai/ask). Every write is a draft card — nothing is saved until a
// person presses Confirm, and the backend still checks the login's scope.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { API, triggerRefresh } from '../api.js'
import { Icon, go, isoDay } from './shared.jsx'

const now = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const shiftNow = () => { const h = new Date().getHours(); return h >= 6 && h < 14 ? 'M' : h >= 14 && h < 22 ? 'E' : 'N' }

async function call(method, path, body) {
  const r = await fetch(`${API}${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : Array.isArray(j.detail) ? j.detail.map((d) => d.msg).join('; ') : `HTTP ${r.status}`)
  return j
}

const HELP = [
  ['report <asset> <what happened>', 'file a failure on an asset'],
  ['ack <#id> [note]', 'acknowledge a failure'],
  ['jobcard <#id> <work to do>', 'raise a job card on a failure'],
  ['close <#id> <what was done>', 'rectify and close a failure'],
  ['pm today', "list today's and overdue PM"],
  ['done <pm id>', 'mark a planned PM done'],
  ['open <asset>', 'jump to an asset'],
  ['go <home|jobs|pm|failures|assets|log|planner|snap>', 'move around'],
  ['anything else', 'asked to the AMPS agent'],
]
const PAGES = { home: '/', jobs: '/m/jobs', pm: '/m/pm', failures: '/m/failures', assets: '/m/assets', agent: '/m/agent', snap: '/m/snap', log: '/log', planner: '/planner', dash: '/dash', docs: '/printables' }
const id = (s) => Number(String(s || '').replace('#', '')) || null

/** text → { kind:'write', title, lines[], run() } | { kind:'nav', to } | { kind:'local', … } | null (ask the agent) */
function parse(text) {
  const t = text.trim(), [w, a1, ...rest] = t.split(/\s+/), cmd = (w || '').toLowerCase(), more = rest.join(' ')
  const day = isoDay(), time = now()
  if (cmd === 'help' || t === '?') return { kind: 'help' }
  if (cmd === 'go' && PAGES[(a1 || '').toLowerCase()]) return { kind: 'nav', to: PAGES[a1.toLowerCase()] }
  if (cmd === 'open' && a1) return { kind: 'nav', to: `/asset/${encodeURIComponent(a1)}` }
  if (cmd === 'pm' && /^today$/i.test(a1 || '')) return { kind: 'pm' }
  if ((cmd === 'report' || cmd === 'fault') && a1 && more.length >= 3) {
    const body = { log_date: day, shift: shiftNow(), type: 'failure', time, asset_code: a1, text: more }
    return { kind: 'write', title: `File a failure on ${a1}`, lines: [`${day} ${time} · shift ${body.shift}`, more], run: () => call('POST', '/api/logbook', body), done: (r) => `Filed failure #${r.id} on ${a1}.` }
  }
  const fid = id(a1)
  if (cmd === 'ack' && fid) {
    const body = { acknowledged: true, ack: { date: day, time, text: more || 'Acknowledged via AMPS terminal' }, progress: 'open' }
    return { kind: 'write', title: `Acknowledge failure #${fid}`, lines: [body.ack.text], run: () => call('PUT', `/api/logbook/${fid}/resolution`, body), done: () => `Failure #${fid} acknowledged.` }
  }
  if ((cmd === 'jobcard' || cmd === 'job') && fid && more.length >= 3) {
    const body = { acknowledged: true, progress: 'job_card', detail: { date: day, time, text: more, via_job_card: true } }
    return { kind: 'write', title: `Raise a job card on failure #${fid}`, lines: [more], run: () => call('PUT', `/api/logbook/${fid}/resolution`, body), done: () => `Job card raised on #${fid}.` }
  }
  if ((cmd === 'close' || cmd === 'rectify') && fid && more.length >= 3) {
    const body = { progress: 'rectified', detail: { date: day, time, text: more, remarks: 'Closed' } }
    return { kind: 'write', title: `Rectify and close failure #${fid}`, lines: [more], run: () => call('PUT', `/api/logbook/${fid}/resolution`, body), done: () => `Failure #${fid} rectified and closed.` }
  }
  if (cmd === 'done' && fid) {
    const body = { done_date: day, shift: shiftNow(), time }
    return { kind: 'write', title: `Mark planned PM ${fid} done`, lines: [`files the maintenance entry for ${day}`], run: () => call('POST', `/api/planned/${fid}/done`, body), done: (r) => `PM ${fid} done · log entry #${r.log_entry_id}.` }
  }
  return null
}

const LAYER = (r) => (!r?.model ? 'L0 deterministic' : r.fallback || r.provider === 'gemma-onprem' ? 'L1 self-hosted' : 'L2 Gemini agent')

// agent answers arrive as light markdown — show bullets and codes, not the marks
const tidy = (t) => String(t || '').replace(/^\s*[*-]\s+/gm, '• ').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1')

function Card({ e, onUpdate, canWrite }) {
  if (e.kind === 'me') return <div className="m-t-me">› {e.text}</div>
  if (e.kind === 'note') return <div className={`m-t-note${e.bad ? ' m-t-bad' : ''}`}>{e.text}</div>
  if (e.kind === 'help') return <div className="m-t-help">{HELP.map(([c, d]) => <div key={c}><code>{c}</code><span>{d}</span></div>)}</div>
  if (e.kind === 'answer') return (
    <div className="m-t-ans">
      {e.steps?.length > 0 && <div className="m-t-steps">{e.steps.map((t, i) => <ToolStep key={i} t={t} />)}</div>}
      <div style={{ whiteSpace: 'pre-wrap' }}>{tidy(e.text)}</div>
      <div className="m-t-meta">{e.layer}{e.tools ? ` · ${e.tools} lookups` : ''} · draft — a person confirms</div>
      {e.plan && <WriteCard e={{ ...e.plan, state: e.planState }} canWrite={canWrite} onUpdate={(s) => onUpdate({ planState: s })} />}
    </div>
  )
  if (e.kind === 'write') return <WriteCard e={e} canWrite={canWrite} onUpdate={(s) => onUpdate({ state: s })} />
  if (e.kind === 'pm') return <PmList onPick={e.onPick} />
  return null
}

// one lookup the agent made, shown as a step card above its answer
function ToolStep({ t }) {
  const args = Object.entries(t.args || {}).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ')
  return <div className="m-t-step"><Icon n="search" s={12} /><b>{String(t.tool || 'tool').replace(/_/g, ' ')}</b><span title={args}>{args || '—'}</span>{t.draft && <i>draft</i>}</div>
}

/** open/closed state of the one Ask AMPS modal — remembered per browser; first visit: closed (compact modal, Arup 11-25) */
export const AGENT_WIDE = '(min-width: 901px)'
export function useAgentOpen() {
  const [open, set] = useState(() => { try { return localStorage.getItem('amps-agent-modal') === '1' } catch { /* private mode */ } return false })
  const setOpen = (v) => set((o) => { const n = typeof v === 'function' ? v(o) : v; try { localStorage.setItem('amps-agent-modal', n ? '1' : '0') } catch { /* private mode */ } return n })
  return [open, setOpen]
}

function WriteCard({ e, onUpdate, canWrite }) {
  const st = e.state || { s: 'draft' }
  const confirm = async () => {
    onUpdate({ s: 'busy' })
    try { const r = await e.run(); triggerRefresh(); onUpdate({ s: 'ok', msg: e.done ? e.done(r) : 'Saved.' }) } catch (x) { onUpdate({ s: 'err', msg: String(x.message || x) }) }
  }
  return (
    <div className={`m-t-card m-t-${st.s}`}>
      <div className="m-t-ct"><Icon n="spark" s={14} /> <b>{e.title}</b></div>
      {e.lines?.map((l, i) => <div key={i} className="m-t-line">{l}</div>)}
      {st.s === 'draft' && (canWrite
        ? <div className="m-row"><button onClick={confirm}>Confirm</button><button className="m-ghost" onClick={() => onUpdate({ s: 'cancel' })}>Cancel</button></div>
        : <div className="m-t-line">Viewer login — sign in as staff to confirm.</div>)}
      {st.s === 'busy' && <div className="m-t-line">Saving…</div>}
      {st.s === 'ok' && <div className="m-t-line m-t-good">✓ {st.msg}</div>}
      {st.s === 'err' && <div className="m-t-line m-t-bad">✗ {st.msg}</div>}
      {st.s === 'cancel' && <div className="m-t-line">Cancelled — nothing saved.</div>}
    </div>
  )
}

function PmList({ onPick }) {
  const [rows, set] = useState(null)
  useEffect(() => {
    const m = isoDay().slice(0, 7)
    fetch(`${API}/api/planned?month=${m}`).then((r) => r.json()).then((d) => set((Array.isArray(d) ? d : []).filter((r) => r.state === 'today' || r.state === 'overdue').slice(0, 12))).catch(() => set([]))
  }, [])
  if (!rows) return <div className="m-t-note">Reading the plan…</div>
  if (!rows.length) return <div className="m-t-note">Nothing due today and nothing overdue this month.</div>
  return (
    <div className="m-t-help">
      {rows.map((r) => (
        <div key={r.id}><code>{r.asset_code}</code><span>{r.cycle} · {r.state === 'overdue' ? `overdue since ${r.planned_date}` : 'today'}{r.contractor ? ` · ${r.contractor}` : ''}</span><button className="m-t-mini" onClick={() => onPick(`done ${r.id}`)}>Done…</button></div>
      ))}
    </div>
  )
}

export function Terminal({ open, setOpen, seed, onSeeded, canWrite }) {
  const [log, setLog] = useState([{ kind: 'note', text: 'Ask AMPS anything, or give it a job. Type help for the commands. Every write waits for your Confirm.' }])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const hist = useRef([])
  const inp = useRef(null), body = useRef(null)
  const push = (e) => setLog((l) => [...l, { ...e, key: Math.random() }])
  useLayoutEffect(() => { if (body.current) body.current.scrollTop = body.current.scrollHeight }, [log, open])
  useEffect(() => { if (seed != null) { setOpen(true); setQ(seed.text); if (seed.run) run(seed.text); else setTimeout(() => inp.current?.focus(), 50); onSeeded() } }, [seed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e) => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) { e.preventDefault(); setOpen(true); setTimeout(() => inp.current?.focus(), 50) } if (e.key === 'Escape' && document.activeElement?.closest?.('.m-term')) setOpen(false) }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [setOpen])

  async function run(text) {
    const t = (text ?? q).trim(); if (!t) return
    setQ(''); setOpen(true); push({ kind: 'me', text: t })
    const p = parse(t)
    if (p?.kind === 'help') return push({ kind: 'help' })
    if (p?.kind === 'nav') { go(`#${p.to}`); return push({ kind: 'note', text: `Opened ${p.to}.` }) }
    if (p?.kind === 'pm') return push({ kind: 'pm', onPick: (c) => run(c) })
    if (p?.kind === 'write') return push(p)
    setBusy(true)
    try {
      const r = await call('POST', '/api/ai/ask', { question: t.slice(0, 500), history: hist.current.slice(-6) })
      hist.current.push({ role: 'user', text: t }, { role: 'assistant', text: String(r.answer || '').slice(0, 2000) })
      const plan = r.plan ? { kind: 'write', title: `Apply PM plan draft · ${r.plan.count} assets (${r.plan.scope})`, lines: r.plan.changes.slice(0, 4).map((c) => `${c.code || c.asset_code || ''} ${(c.before || []).join('/')} → ${(c.after || []).join('/')}`), run: () => call('POST', `/api/ai/plan/${r.plan.id}/apply`), done: (x) => `Plan applied · ${x.applied ?? '?'} saved, ${x.skipped ?? 0} skipped.` } : null
      push({ kind: 'answer', text: r.answer, layer: LAYER(r), tools: r.tools?.length || 0, steps: r.tools || [], plan })
    } catch (x) { push({ kind: 'note', bad: true, text: `Agent unavailable: ${x.message || x}` }) }
    setBusy(false)
  }
  const update = (key, patch) => setLog((l) => l.map((e) => (e.key === key ? { ...e, ...patch } : e)))

  // closed: just the one Ask AMPS button; open: the docked sidebar (full-screen sheet on phones)
  if (!open) return (
    <button type="button" className="m-ask-pill" onClick={() => { setOpen(true); setTimeout(() => inp.current?.focus(), 50) }} aria-label="Open Ask AMPS" aria-expanded="false">
      <span className="m-orb"><Icon n="spark" s={14} /></span>Ask AMPS<kbd>/</kbd>
    </button>
  )
  return (
    <aside className="m-term m-term-open" role="dialog" aria-label="Ask AMPS agent">
      <div className="m-t-body" ref={body}>
        <div className="m-t-head"><span className="m-orb"><Icon n="spark" s={14} /></span><b>Ask AMPS</b><button className="m-x" onClick={() => setOpen(false)} aria-label="Close Ask AMPS" aria-expanded="true" title="Close (Esc)">✕</button><span className="m-mut">agent · looks up the records, drafts the write · nothing is saved until you Confirm</span></div>
        <div className="m-t-acts" role="toolbar" aria-label="Quick jobs">
          {ACTIONS.filter(([l]) => l !== 'Ask AMPS').map(([label, ic, a]) => (
            <button key={label} type="button" onClick={() => (a.nav ? go(`#${a.nav}`) : a.run ? run(a.text) : (setQ(a.text), inp.current?.focus()))}>
              <Icon n={ic} s={14} />{label}
            </button>
          ))}
        </div>
        {log.map((e) => <Card key={e.key || e.text} e={e} canWrite={canWrite} onUpdate={(p) => update(e.key, p)} />)}
        {busy && <div className="m-t-note">Thinking · looking up the records…</div>}
      </div>
      <form className="m-t-in" onSubmit={(e) => { e.preventDefault(); run() }}>
        <span className="m-t-prompt">›</span>
        <input ref={inp} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask AMPS or give it a job…" aria-label="Ask AMPS" />
        <button type="submit" disabled={busy}>Run</button>
      </form>
    </aside>
  )
}

const ACTIONS = [
  ['Report a fault', 'snap', { text: 'report ' }],
  ['Snap & report', 'snap', { nav: '/m/snap' }],
  ['PM due today', 'pm', { text: 'pm today', run: true }],
  ['Raise job card', 'jobs', { text: 'jobcard #' }],
  ['Close a failure', 'failures', { text: 'close #' }],
  ['Draft a PM plan', 'planner', { text: 'Draft a PM plan for the assets with the most failures this month' }],
  ['Why is it failing?', 'agent', { text: 'Which asset is failing most this month and why?', run: true }],
  ['Ask AMPS', 'spark', { text: '' }],
]

export function MagicBall({ onAction }) {
  const [pos, setPos] = useState(() => { try { return JSON.parse(localStorage.getItem('amps-ball')) || null } catch { return null } })
  const [open, setOpen] = useState(false)
  const drag = useRef(null)
  const place = pos || { side: 'r', y: 0.42 }
  const down = (e) => { drag.current = { x0: e.clientX, y0: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId) }
  const move = (e) => {
    const d = drag.current; if (!d) return
    if (Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) > 6) d.moved = true
    if (d.moved) { setOpen(false); setPos({ side: e.clientX < innerWidth / 2 ? 'l' : 'r', y: Math.min(0.88, Math.max(0.1, e.clientY / innerHeight)), live: e.clientX }) }
  }
  const up = () => {
    const d = drag.current; drag.current = null
    if (!d) return
    if (!d.moved) return setOpen((o) => !o)
    setPos((p) => { const n = { side: p.side, y: p.y }; try { localStorage.setItem('amps-ball', JSON.stringify(n)) } catch { /* private mode */ } return n })
  }
  useEffect(() => { if (!open) return undefined; const k = (e) => e.key === 'Escape' && setOpen(false); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [open])
  const style = { top: `calc(${place.y * 100}% - 28px)`, ...(place.live != null ? { left: place.live - 28 } : place.side === 'l' ? { left: 14 } : { right: 14 }) }
  return (
    <>
      {open && <div className="m-ball-veil" onClick={() => setOpen(false)} />}
      <div className={`m-ball-wrap m-ball-${place.side}${open ? ' m-ball-open' : ''}`} style={style}>
        <button className="m-ball" onPointerDown={down} onPointerMove={move} onPointerUp={up} aria-label="AMPS quick workflows" aria-expanded={open}>
          <span className="m-ball-core"><Icon n="spark" s={22} /></span>
        </button>
        {open && (
          <div className="m-ball-menu" role="menu">
            <div className="m-ball-title">AMPS workflows<small>drafts until you confirm</small></div>
            {ACTIONS.map(([label, ic, a], i) => (
              <button key={label} role="menuitem" style={{ animationDelay: `${i * 28}ms` }} onClick={() => { setOpen(false); onAction(a) }}>
                <span className="m-ball-ic"><Icon n={ic} s={18} /></span>{label}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
