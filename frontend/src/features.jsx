// SPDX-License-Identifier: MIT
// Features — the public, auditable list of what AMPS does (#/features).
// One component, rendered by both looks: Legacy draws it in its own shell,
// Modern embeds it through the shared legacy page switch (like iot.jsx).
// Top: "Why AMPS" + a savings estimator driven only by the viewer's inputs.
// Below: every feature with an honest status chip, a Try link and an
// "audited" tick kept in this browser (localStorage) for a walk-through.
import { useEffect, useMemo, useState } from 'react'
import { apiDemoLogin, PUBLIC_DEMO } from './api.js'
import './features.css'

/* Live = works on this site against the running backend (sample data).
   Demo = shown here on a generated sample register only.
   Planned = not built into this product yet. */
const STATUS = {
  live: ['Live', 'Works on this site, against the running backend (sample data)'],
  demo: ['Demo', 'Shown here on a generated sample set only'],
  sim: ['Tested on simulator', 'Built and tested against a PLC simulator; field trial pending'],
  planned: ['Planned', 'Not built into this product yet'],
}

const A = 'CWD-CEN-PMP-01' // a sample pump with an IoT sensor on this demo

export const FEATURE_GROUPS = [
  ['Assets & QR', [
    ['assets', 'Asset register', 'Every asset with class, site, criticality, status and codal life; filter, search, CSV import.', 'live', '#/assets'],
    ['asset-page', 'Asset page', 'One page per asset: history, PM due, failures, drawings, sensor readings.', 'live', `#/asset/${A}`],
    ['qr', 'QR tags', 'Print a QR label per asset; a phone scan opens that asset\'s page, no login needed to read.', 'live', '#/tags'],
  ]],
  ['Maintenance / PM planner', [
    ['dashboard', 'Dashboard', 'First screen after sign-in: open job cards, today\'s log and PM due today, for the shift on duty.', 'live', '#/'],
    ['my-day', 'My day', 'PM due today, overdue PM, open job cards and open failures for the shift.', 'live', '#/'],
    ['planner', 'PM planner', 'Monthly to 5-yearly plans per asset; last done is read from the log book.', 'live', '#/planner'],
    ['pm-board', 'Maintenance board', 'PM due and overdue, ranked by criticality, with compliance figures.', 'live', '#/pm'],
    ['auto-plan', 'AI PM plan', 'A deterministic scheduler builds the plan; the model only explains it. A person accepts it.', 'live', '#/planner?auto=1'],
    ['roster', 'Duty roster', 'Month matrix of staff and shifts (M, E, N, G, rest), with who is on shift right now.', 'live', '#/roster'],
    ['crit', 'Criticality chart', 'PM due and overdue split by A, B and C criticality, so the A class is done first.', 'live', '#/pm'],
    ['spares', 'Spares & procurement', 'Spares stock and purchase letters.', 'planned', null],
  ]],
  ['Failures & analysis', [
    ['failures', 'Failures board', 'Open and closed failures per site; downtime worked out from failure to rectification.', 'live', '#/failures'],
    ['seen-before', 'Seen before', 'Similar past failures for the same kind of asset, found by meaning, not keywords.', 'live', `#/asset/${A}`],
    ['risk', 'Risk flag', 'Rule score per asset from repeat failures, breakdowns and lapsed PM.', 'live', '#/'],
    ['fault', 'Find the fault', 'Seen before, drawings, rule checks and a likely-cause draft in one place (Modern look).', 'live', `#/fault?asset=${A}`],
  ]],
  ['Log book', [
    ['log', 'Digital log book', 'Shift-wise entries: routine, failure, rectification, job card; grid entry pastes from Excel.', 'live', '#/log'],
    ['log-import', 'Bulk history import', 'Load years of register history from CSV in one go.', 'live', '#/log'],
  ]],
  ['Job cards', [
    ['jobcards', 'Job cards', 'Issue a job card to an agency against a failure; track until rectified; print.', 'live', '#/job-cards'],
  ]],
  ['Checksheets & SOPs', [
    ['checksheets', 'Checksheets', 'Printable maintenance checksheet formats per equipment type, pre-filled from the register.', 'live', '#/checksheets'],
    ['sops', 'SOPs', 'Standard operating procedures: numbered steps with cautions and hold points, safety & PPE, tools, version and approval. Every checksheet has an SOP button; an in-charge approves before it is published.', 'live', '#/sops'],
    ['sop-ai', 'SOP from a photo or voice', 'Photograph a manual page or speak the steps; Gemini drafts the SOP (steps, cautions, PPE, tools) into the editor. It stays a draft until an in-charge approves it.', 'live', '#/sops'],
  ]],
  ['Drawings & manuals', [
    ['drawings', 'Drawings register', 'Drawings linked to assets and sites, with a viewer. This demo shows a generated sample register (Modern look).', 'demo', '#/drawings'],
    ['manuals', 'Manuals', 'Equipment / OEM manuals (PDF or scans) tagged to a system, asset class or asset codes; open beside the assets they cover in the same viewer as drawings.', 'live', '#/manuals'],
  ]],
  ['Letters / correspondence', [
    ['letters', 'Letters register', 'Inward/outward letters filed against sites and assets (Modern look). No letters are loaded on this demo.', 'live', '#/letters'],
    ['letter-draft', 'AI letter draft', 'Drafts a reply or a request letter from the records; a person edits and sends it.', 'live', '#/letters/draft'],
  ]],
  ['Tenders / contracts reader', [
    ['tenders', 'Tenders & contracts reader', 'Reads a contract volume into clauses and obligations. Parked to keep the product on maintenance.', 'planned', null],
  ]],
  ['IoT connect (ampsTalk)', [
    ['iot', 'IoT connect', 'Register a sensor, relay, PLC or meter against an asset; it posts readings with its own token.', 'live', '#/iot'],
    ['s7', 'Connect via Siemens S7', 'AMPS Edge gateway reads S7-1200/1500 tags over OPC UA (or S7comm), read-only, with store-and-forward; posts to IoT connect.', 'sim', '#/iot'],
    ['iot-breach', 'Auto failure on breach', 'A reading outside its band files a failure on that asset for the crew to confirm.', 'live', `#/iot?asset=${A}`],
  ]],
  ['Snap & report', [
    ['snap', 'Snap & report', 'Photo or voice (English, Bengali, Hindi) of a fault becomes a draft failure entry; a person confirms.', 'live', `#/snap/${A}`],
  ]],
  ['Agent / Ask AMPS + AI layers', [
    ['ask', 'Ask AMPS agent', 'Questions in plain words, answered from the live records with tool calls. Every action is a draft, a person confirms.', 'live', '#/agent'],
    ['l0', 'L0 · Deterministic', 'Rules, SQL and thresholds: PM due, risk score, IoT bands. No model.', 'live', '#ft-ai'],
    ['l1', 'L1 · Self-hosted embeddings', 'EmbeddingGemma semantic search on our own server ("Seen before"). Nothing leaves the site.', 'live', '#ft-ai'],
    ['l2', 'L2 · Gemini agent', 'Gemini calling tools on the live records: Ask AMPS, Snap & report, drafts.', 'live', '#ft-ai'],
    ['mcp', 'MCP server', 'The same six read-only tools for any agent (Antigravity, Claude and others).', 'live', '#ft-mcp'],
    ['l3', 'L3 · Machine learning', 'BigQuery ML failure prediction and risk (cloud). Today the risk flag is the L0 rule score.', 'planned', null],
  ]],
  ['Site Telegram group', [
    ['tg-site', 'One group per site', 'The site\'s Telegram group with the AMPS agent in it, both ways. Signed-in staff post a photo or a line and it becomes a draft log entry or Snap report; a person confirms every record.', 'planned', null],
    ['tg-post', 'AMPS posts to the group', 'Shift handovers, failure alerts, PM due today and overdue A-class items, posted at the shift change.', 'planned', null],
    ['tg-ask', 'Ask in the group', 'Questions in the thread are answered read-only from the live records, and the thread is kept as site context for the agent.', 'planned', null],
  ]],
  ['Sites', [
    ['sites', 'All sites', 'Every site at a glance, with its live counts.', 'live', '#/sites'],
  ]],
  ['Two looks + dark mode', [
    ['looks', 'Modern and Classic looks', 'Same menu in both: Dashboard, Operate, Assets & plan, Documents, Guide. Switch from the account menu; the choice is remembered.', 'live', null],
    ['dark', 'Dark mode', 'Light/dark toggle in the Modern look; follows the system setting by default.', 'live', null],
  ]],
  ['Roles / login', [
    ['roles', 'Roles and line scope', 'Admin, in-charge, supervisor, technician and viewer; a user can be scoped to one line or site.', 'live', '#/login'],
    ['login-modes', 'Open-read or login-only', 'Reads can stay open for QR walk-up (as here), or a site can require login for everything.', 'live', null],
  ]],
  ['Phone use', [
    ['phone', 'Phone-first screens', 'Every screen works at phone width; scan a QR, log a fault, take a photo on site.', 'live', `#/asset/${A}`],
  ]],
]

const KEY = 'amps-features-audited'
const readTicks = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch { return {} } }

const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`
const hrs = (n) => `${(Math.round(n * 10) / 10).toLocaleString('en-IN')} h`

/* example inputs only — the viewer replaces them with their own plant */
const EXAMPLE = { techs: 20, paperH: 1.5, rate: 250, days: 26, bdPerMonth: 6, bdHours: 4, dtRate: 20000, paperCut: 50, bdCut: 20 }
const FIELDS = [
  ['techs', 'Technicians', '', 1],
  ['paperH', 'Paperwork hours per person per day', 'h', 0.25],
  ['rate', 'Cost per hour of staff time', '₹', 10],
  ['days', 'Working days per month', 'days', 1],
  ['bdPerMonth', 'Breakdowns per month', '', 1],
  ['bdHours', 'Downtime hours per breakdown', 'h', 0.5],
  ['dtRate', 'Downtime cost per hour', '₹', 500],
  ['paperCut', 'Assumed reduction in paperwork time', '%', 5],
  ['bdCut', 'Assumed reduction in breakdowns', '%', 5],
]

function Estimator() {
  const [v, setV] = useState(EXAMPLE)
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.value }))
  const n = (k) => { const x = parseFloat(v[k]); return Number.isFinite(x) && x > 0 ? x : 0 }
  const pct = (k) => Math.min(100, n(k)) / 100
  const paperHrs = n('techs') * n('paperH') * n('days') * pct('paperCut')
  const paperRs = paperHrs * n('rate')
  const bdAvoided = n('bdPerMonth') * pct('bdCut')
  const dtHrs = bdAvoided * n('bdHours')
  const dtRs = dtHrs * n('dtRate')
  const month = paperRs + dtRs
  return (
    <section className="ft-est" aria-label="Savings estimator">
      <div className="ft-est-in">
        <div className="ft-est-h">
          <h3>3 · Savings estimator</h3>
          <span className="ft-ex">Example inputs, change to your plant</span>
        </div>
        <div className="ft-grid">
          {FIELDS.map(([k, label, unit, step]) => (
            <label key={k} className="ft-f">
              <span>{label}</span>
              <span className="ft-inp">
                {unit === '₹' && <i>₹</i>}
                <input type="number" inputMode="decimal" min="0" step={step} max={unit === '%' ? 100 : undefined} value={v[k]} onChange={set(k)} />
                {unit && unit !== '₹' && <i>{unit}</i>}
              </span>
            </label>
          ))}
        </div>
        <button type="button" className="btn ghost sm" onClick={() => setV(EXAMPLE)}>Reset to example</button>
      </div>
      <div className="ft-out" aria-live="polite">
        <div className="ft-bucket">
          <small>(a) Manpower / admin time</small>
          <b>{hrs(paperHrs)}<em> / month</em></b>
          <span>{inr(paperRs)} / month</span>
          <p className="dim">technicians × paperwork h/day × working days × % reduction × cost/h</p>
        </div>
        <div className="ft-bucket">
          <small>(b) Breakdowns / downtime</small>
          <b>{hrs(dtHrs)}<em> downtime avoided / month</em></b>
          <span>{inr(dtRs)} / month</span>
          <p className="dim">breakdowns/month × % reduction × downtime h × downtime cost/h</p>
        </div>
        <div className="ft-total">
          <div><small>Estimated saving per month</small><b>{inr(month)}</b></div>
          <div><small>Per year</small><b>{inr(month * 12)}</b></div>
          <div><small>Hours saved per year</small><b>{hrs((paperHrs + dtHrs) * 12)}</b></div>
        </div>
        <p className="ft-fine">An estimate from your own inputs, nothing more. The two reduction percentages are
          assumptions for you to set; AMPS does not claim them. Licence, setup and sensor costs are not included.</p>
      </div>
    </section>
  )
}

function Why() {
  return (
    <section className="card ft-why" aria-label="Why AMPS">
      <h2>Why AMPS</h2>
      <div className="ft-why-cols">
        <div>
          <h3>1 · The problem</h3>
          <p>Most plants and maintenance depots still run on paper: register log books, paper checksheets,
            job cards and letter files. Moving to Industry 4.0 needs these records digitised first; sensors and
            analytics have nothing to work on until then.</p>
        </div>
        <div>
          <h3>2 · What AMPS changes</h3>
          <ul>
            <li>Paper registers become one digital record</li>
            <li>A QR on each asset opens its history on a phone</li>
            <li>Failures and preventive maintenance in one place</li>
            <li>The agent drafts; a person confirms</li>
            <li>An IoT reading out of band raises a failure on its own</li>
          </ul>
        </div>
      </div>
      <Estimator />
    </section>
  )
}

/* ---- How it runs: hybrid architecture (inline SVG, two layouts) ----------
   Solid = in the code today · dashed = planned. "sim" = tested on simulator. */
const ARCH = [
  ['1 · Site (plant / depot)', [
    ['PLCs & sensors', 'Siemens S7 · OPC UA', 'live'],
    ['AMPS Edge gateway', 'OPC UA / S7 read-only|store-and-forward outbox', 'sim'],
    ['Phones', 'QR scan · Snap & report|on the site network', 'live'],
    ['Phone offline queue', 'log faults with no signal', 'planned'],
    ['On-prem AMPS box', 'same stack, local Postgres|runs without internet', 'live'],
  ]],
  ['2 · Sync', [
    ['Imports, keyed on source', 'registers / sheets → AMPS|re-runs never duplicate', 'live'],
    ['Box → cloud sync', 'daily or near-real-time|one way for records', 'planned'],
  ]],
  ['3 · Cloud (choose one)', [
    ['Google Cloud', 'Cloud Run · BigQuery|Postgres or AlloyDB', 'live'],
    ['binihost managed', 'k3s (this site)', 'live'],
    ['Your own cloud', 'containers + Postgres', 'live'],
    ['Core', 'API (FastAPI) · web app|Postgres + pgvector · Redis', 'live'],
  ]],
  ['4 · AI layers', [
    ['L0 · Rules', 'deterministic|cloud + on-prem', 'live'],
    ['L1 · Embeddings search', 'self-hosted|cloud + on-prem', 'live'],
    ['L2 · Gemini drafts', 'a person confirms|cloud only', 'live'],
    ['L3 · BigQuery ML risk', 'cloud only|not in the app yet', 'planned'],
  ]],
  ['5 · Users', [
    ['Role-based login', 'admin · in-charge · supervisor|technician · viewer', 'live'],
    ['Two looks', 'Legacy and Modern|dark mode', 'live'],
    ['Reports / PDF', 'printouts · checksheets|job cards', 'live'],
  ]],
]

function ArchBox({ x, y, w, h, item }) {
  const [t, sub, st] = item
  const lines = sub.split('|')
  return (
    <g className={`ar-b ar-${st}`}>
      <rect x={x} y={y} width={w} height={h} rx="8" />
      <text x={x + 10} y={y + 18} className="ar-t">{t}</text>
      {lines.map((l, i) => <text key={i} x={x + 10} y={y + 34 + i * 13} className="ar-s">{l}</text>)}
      {st !== 'live' && <text x={x + w - 8} y={y + h - 8} className="ar-tag" textAnchor="end">{st === 'sim' ? 'tested on simulator' : 'planned'}</text>}
    </g>
  )
}

const Arrow = ({ x1, y1, x2, y2 }) => <line x1={x1} y1={y1} x2={x2} y2={y2} className="ar-arrow" markerEnd="url(#ar-head)" />
const ArDefs = () => (
  <defs><marker id="ar-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0 0 10 5 0 10z" className="ar-head" /></marker></defs>
)

function ArchWide() {   // left to right, desktop / tablet
  const W = 196, G = 30, H = 72, GAP = 8, TOP = 34
  const tallest = Math.max(...ARCH.map(([, it]) => it.length))
  const VH = TOP + tallest * (H + GAP) + 4
  return (
    <svg className="ar-svg ar-wide" viewBox={`0 0 ${5 * W + 4 * G} ${VH}`} role="img" aria-label="AMPS hybrid architecture, site to users">
      <ArDefs />
      {ARCH.map(([head, items], c) => {
        const x = c * (W + G)
        return (
          <g key={head}>
            <text x={x + 2} y={18} className="ar-h">{head}</text>
            {items.map((it, i) => <ArchBox key={it[0]} x={x} y={TOP + i * (H + GAP)} w={W} h={H} item={it} />)}
            {c < 4 && <Arrow x1={x + W + 3} y1={TOP + H / 2} x2={x + W + G - 3} y2={TOP + H / 2} />}
          </g>
        )
      })}
    </svg>
  )
}

function ArchNarrow() {   // top to bottom, phone
  const VW = 380, H = 72, GAP = 8, COLW = (VW - GAP) / 2
  let y = 0
  const parts = []
  ARCH.forEach(([head, items], c) => {
    parts.push(<text key={head} x={2} y={y + 16} className="ar-h">{head}</text>)
    y += 26
    items.forEach((it, i) => {
      const col = i % 2, row = Math.floor(i / 2)
      parts.push(<ArchBox key={it[0]} x={col * (COLW + GAP)} y={y + row * (H + GAP)} w={COLW} h={H} item={it} />)
    })
    y += Math.ceil(items.length / 2) * (H + GAP)
    if (c < ARCH.length - 1) { parts.push(<Arrow key={head + '-a'} x1={VW / 2} y1={y} x2={VW / 2} y2={y + 20} />); y += 24 }
  })
  return (
    <svg className="ar-svg ar-narrow" viewBox={`0 0 ${VW} ${y + 2}`} role="img" aria-label="AMPS hybrid architecture, site to users">
      <ArDefs />{parts}
    </svg>
  )
}

function Architecture() {
  return (
    <section className="card ft-arch" id="architecture" aria-label="How it runs: hybrid architecture">
      <h2>How it runs: hybrid architecture</h2>
      <ArchWide />
      <ArchNarrow />
      <div className="ar-key">
        <span><i className="ar-sw" /> in the code today</span>
        <span><i className="ar-sw ar-sw-sim" /> tested on simulator</span>
        <span><i className="ar-sw ar-sw-p" /> planned</span>
      </div>
      <ul className="ar-notes">
        <li><b>Data stays on site if required:</b> the whole stack runs on one on-prem box with its own Postgres.</li>
        <li><b>Works offline:</b> the on-prem box needs no internet, and the Edge gateway buffers readings until the link is back.</li>
        <li><b>No vendor lock-in:</b> open standards (OPC UA today, MQTT planned), plain Postgres, HTTPS/JSON APIs.</li>
      </ul>
    </section>
  )
}

// in-page sections (#ft-*): hash routing owns location.hash, so these scroll instead
export const jumpTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
const JUMPS = [['ft-list', 'Features'], ['ft-ai', '✦ AI layers'], ['ft-mcp', 'MCP'], ['ft-why', 'Why AMPS'], ['ft-arch', 'Architecture']]

export default function FeaturesPage({ PageFrame, anon = false, priv = false, extra = null, deck = '' }) {
  const [ticks, setTicks] = useState(readTicks)
  const [busy, setBusy] = useState('')
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(ticks)) } catch { /* private mode */ } }, [ticks])
  const all = useMemo(() => FEATURE_GROUPS.flatMap(([, items]) => items), [])
  const counts = useMemo(() => all.reduce((c, f) => ({ ...c, [f[3]]: (c[f[3]] || 0) + 1 }), {}), [all])
  const done = all.filter((f) => ticks[f[0]]).length
  const toggle = (id) => setTicks((t) => { const n = { ...t }; if (n[id]) delete n[id]; else n[id] = new Date().toISOString().slice(0, 10); return n })

  /* anonymous visitor: one click signs in as the demo user, then opens the screen */
  const tryIt = (href) => async (e) => {
    if (href.startsWith('#ft-')) { e.preventDefault(); jumpTo(href.slice(1)); return }
    if (!anon) return
    e.preventDefault()
    if (priv) { location.hash = '#/login'; return } // login-only site: screens open after sign-in
    setBusy(href)
    try { await apiDemoLogin() } catch { /* fall through: the route shows its own sign-in */ }
    location.hash = href
    location.reload()
  }

  const kpis = (
    <>
      <span className="ft-k"><b>{all.length}</b> features</span>
      <span className="ft-k"><b>{counts.live || 0}</b> live</span>
      <span className="ft-k"><b>{counts.demo || 0}</b> demo</span>
      <span className="ft-k"><b>{counts.sim || 0}</b> on simulator</span>
      <span className="ft-k"><b>{counts.planned || 0}</b> planned</span>
      {!PUBLIC_DEMO && <span className="ft-k ft-k-aud"><b>{done}</b> / {all.length} audited</span>}
    </>
  )
  // the "audited" walk-through ticks are an internal QA aid: never on the public demo
  // section chips sit in the docked page header (Arup 27 Nov); the one in view is lit
  const jumps = JUMPS.filter(([id]) => extra || (id !== 'ft-ai' && id !== 'ft-mcp'))
  const [here, setHere] = useState('ft-list')
  useEffect(() => {
    const on = () => {
      let cur = jumps[0][0]
      for (const [id] of jumps) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < 160) cur = id }
      setHere(cur)
    }
    window.addEventListener('scroll', on, { passive: true }); on()
    return () => window.removeEventListener('scroll', on)
  }, [extra]) // eslint-disable-line react-hooks/exhaustive-deps
  const actions = (
    <nav className="ft-jump" aria-label="On this page">
      {jumps.map(([id, l]) => (
        <button key={id} type="button" className={here === id ? 'on' : ''} onClick={() => jumpTo(id)}>{l}</button>))}
      {deck && <a href={deck} target="_blank" rel="noopener">Deck ↗</a>}
      {!PUBLIC_DEMO && done > 0 && <button type="button" className="btn ghost sm" onClick={() => setTicks({})}>Clear ticks</button>}
    </nav>
  )
  const body = (
    <div className="ft">
      <section className="card ft-legend" id="ft-list" aria-label="Status key">
        {Object.entries(STATUS).map(([k, [label, desc]]) => (
          <span key={k}><span className={`ft-chip s-${k}`}>{label}</span> {desc}</span>
        ))}
        {priv ? <span className="dim">This site runs on real plant data, so every screen opens after sign-in. "Try it" takes you to the sign-in page.</span>
          : <span className="dim">Data on this site is a generated sample set (no real plant). {!PUBLIC_DEMO && '"audited" ticks stay in this browser only.'}</span>}
        {anon && !priv && <span className="dim">"Try it" signs you in as the demo user (no password).</span>}
      </section>
      <div className="ft-groups">
      {FEATURE_GROUPS.map(([group, items]) => (
        <section key={group} className="card ft-group">
          <h2 className="ft-gh">{group}</h2>
          <ul className="ft-list">
            {items.map(([id, name, what, st, href]) => (
              <li key={id} className={`ft-row${PUBLIC_DEMO ? ' no-aud' : ticks[id] ? ' is-aud' : ''}`}>
                {!PUBLIC_DEMO && <label className="ft-tick" title="Mark as audited">
                  <input type="checkbox" checked={!!ticks[id]} onChange={() => toggle(id)} />
                  <span>audited</span>
                </label>}
                <div className="ft-main">
                  <div className="ft-name">{name} <span className={`ft-chip s-${st}`}>{STATUS[st][0]}</span></div>
                  <div className="ft-what">{what}</div>
                </div>
                <div className="ft-try">
                  {href ? <a href={href} onClick={tryIt(href)}>{busy === href ? 'Opening…' : 'Try it →'}</a> : <span className="dim">—</span>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      </div>
      {extra}
      <div id="ft-why" className="ft-anchor"><Why /></div>
      <div id="ft-arch" className="ft-anchor"><Architecture /></div>
    </div>
  )
  return PageFrame ? <PageFrame title="Features" kpis={kpis} actions={actions}>{body}</PageFrame> : body
}
