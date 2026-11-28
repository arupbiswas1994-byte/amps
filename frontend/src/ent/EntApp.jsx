// SPDX-License-Identifier: MIT
// AMPS enterprise UI shell (11-23) — 48px top bar, grouped sidebar, ⌘K command
// palette. Native views render for their routes; the deep feature bodies that
// are reused (log book, planner, register, asset page, checksheets, tenders,
// guide) render in .ent-legacy, re-skinned onto the same tokens, so every
// legacy feature stays reachable. "Legacy look" in the account menu is the
// fallback.
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import './ent.css'
import { ORG, OPERATOR, LIVE, DECK_URL, apiLogout } from '../api.js'
import { Icon, useData, go, initials } from './ui.jsx'
import Palette from './palette.jsx'
import { ShiftChip } from '../myday.jsx'

const Home = lazy(() => import('./home.jsx'))
const Failures = lazy(() => import('./failures.jsx'))
const Jobs = lazy(() => import('./jobs.jsx'))
const Pm = lazy(() => import('./pm.jsx'))
const Snap = lazy(() => import('./snap.jsx'))
const Agent = lazy(() => import('./agent.jsx'))
const Drawings = lazy(() => import('./docs.jsx'))
const Letters = lazy(() => import('./letters.jsx'))
const Fault = lazy(() => import('./fault.jsx'))

// old modern-layer links keep working
const ALIAS = { '/m/jobs': '/job-cards', '/m/pm': '/pm', '/m/failures': '/failures', '/m/assets': '/assets', '/m/agent': '/agent', '/m/snap': '/snap', '/dash': '/', '/board': '/' }

export const NAV = [
  // Dashboard, Operate and Assets & plan flat at the top, outside the groups (Arup 27 Nov)
  ['', [
    ['/', 'Dashboard', 'home'],
    ['/log', 'Log book', 'log'], ['/failures', 'Failures', 'failures'],
    ['/job-cards', 'Job cards', 'jobs'], ['/snap', 'Snap & report', 'snap'], ['/fault', 'Find the fault', 'wrench'],
    ['/assets', 'Assets', 'asset'], ['/pm', 'Maintenance', 'pm'], ['/planner', 'Planner', 'planner'], ['/roster', 'Duty roster', 'roster'],
  ]],
  ['Documents', [
    ['/drawings', 'Drawings & Manuals', 'drawing'], ['/checksheets', 'Checksheets', 'sheet'],
    ...(LIVE ? [['/sops', 'SOPs', 'sheet']] : []),
    ['/tags', 'QR tags', 'qr'], ['/letters', 'Letters', 'letter'],
    ...(OPERATOR ? [['/tenders', 'Tenders', 'tender']] : []),
  ]],
  ['AI & IoT', [['/agent', 'Agent', 'agent'], ['/iot', 'IoT connect', 'iot']]],
  ['Guide', [['/guide', 'Features', 'guide'], [DECK_URL, 'Deck', 'deck']]],  // AI layers + MCP = tabs on Features (27 Nov)
]
const FLAT = NAV.flatMap(([, it]) => it)
// which nav entry a deeper route belongs to
const OWN = [
  [/^\/asset\//, '/assets'], [/^\/line\/.+\/assets$/, '/assets'], [/^\/line\/.+\/failures$/, '/failures'],
  [/^\/maintenance$/, '/pm'], [/^\/line\/.+\/maintenance$/, '/pm'],
  [/^\/line\//, '/'], [/^\/snap\//, '/snap'], [/^\/print\//, '/failures'], [/^\/letters\//, '/letters'],
  [/^\/(features|ai|mcp)$/, '/guide'], [/^\/drawings\//, '/drawings'], [/^\/manuals(\/|$)/, '/drawings'], [/^\/sops\//, '/sops'], [/^\/tenders\//, '/tenders'], [/^\/printables$/, '/checksheets'],
]
const activeOf = (p) => (FLAT.some(([h]) => h === p) ? p : (OWN.find(([re]) => re.test(p)) || [])[1] || '')

function useTheme() {
  const [t, setT] = useState(() => { try { return localStorage.getItem('amps-theme') || '' } catch { return '' } })
  useEffect(() => {
    const el = document.documentElement
    if (t) el.setAttribute('data-theme', t); else el.removeAttribute('data-theme')
  }, [t])
  const dark = t ? t === 'dark' : typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches
  const flip = () => { const n = dark ? 'light' : 'dark'; setT(n); try { localStorage.setItem('amps-theme', n) } catch { /* private mode */ } }
  return [dark, flip]
}

function Account({ me, onPassword, onClassic }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    addEventListener('pointerdown', off); addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', off); removeEventListener('keydown', esc) }
  }, [open])
  const logout = async () => { try { await apiLogout() } finally { location.hash = '#/'; location.reload() } }
  const name = me?.full_name || me?.username || ''
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="e-av" onClick={() => setOpen((o) => !o)} aria-label="Account" aria-expanded={open} title={name}>{initials(name)}</button>
      {open && (
        <div className="e-menu" role="menu">
          <div className="e-mh"><b>{name}</b>{me?.role || 'staff'}{me?.line ? ` · ${me.line}` : ''}{me?.depot ? ` · ${me.depot}` : ''}</div>
          <hr />
          <button type="button" className="e-mi" onClick={() => { setOpen(false); onPassword() }}>Change password</button>
          <a className="e-mi" href="#/welcome" onClick={() => setOpen(false)}>Public landing page</a>
          <button type="button" className="e-mi" onClick={() => { setOpen(false); onClassic() }} title="Modern is the main product; Classic is the simpler register view">Classic look
            <small className="e-mi-hint">Modern is the main product; Classic is the simpler register view</small></button>
          <hr />
          <button type="button" className="e-mi" onClick={logout}>Sign out</button>
        </div>
      )}
    </div>
  )
}

export default function EntApp({ me, routePath, query, legacy, sitePick, onClassic, onPassword }) {
  const [dark, flipTheme] = useTheme()
  const [pal, setPal] = useState(false)
  const path = ALIAS[routePath] || routePath || '/'
  const act = activeOf(path)
  const stats = useData('/api/logbook/failure-stats?days=30').data
  const outstanding = stats?.outstanding ?? stats?.open

  useEffect(() => { document.body.classList.add('ent-on'); return () => document.body.classList.remove('ent-on') }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [path])
  // phone: the docked page header sits under the sticky section tabs
  const tabsRef = useRef(null)
  useEffect(() => {
    const el = tabsRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--e-tabs-h', `${el.offsetHeight}px`))
    ro.observe(el); return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const k = (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); setPal(true) }
    }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [])

  const views = {
    '/': Home, '/failures': Failures, '/job-cards': Jobs, '/pm': Pm, '/maintenance': Pm, '/snap': Snap, '/agent': Agent,
    '/drawings': Drawings, '/drawings/view': Drawings, '/letters': Letters, '/letters/view': Letters, '/letters/draft': Letters, '/fault': Fault,
  }
  const lineFail = path.match(/^\/line\/(.+)\/failures$/)
  // the Legacy per-line Maintenance link lands on the same page, scoped to the line
  const lineMaint = path.match(/^\/line\/(.+)\/maintenance$/)
  const View = views[path] || (lineFail ? Failures : lineMaint ? Pm : null)
  const canWrite = !!me && me.username !== 'viewer' && me.role !== 'viewer'

  const navLink = ([h, label, ic]) => h === DECK_URL ? (
    <a key={h} href={h} target="_blank" rel="noopener" className="e-nav"><Icon n={ic} />{label}</a>
  ) : (
    <a key={h} href={`#${h}`} className={`e-nav${act === h ? ' on' : ''}`} aria-current={act === h ? 'page' : undefined}>
      <Icon n={ic} />{label}{h === '/failures' && outstanding > 0 && <span className="e-cnt" title="Outstanding failures, last 30 days">{outstanding}</span>}
    </a>
  )

  return (
    <div className="ent">
      <header className="e-top">
        {/* the logo opens the shared landing, as Brand does in Classic */}
        <a className="e-brand" href={OPERATOR ? '#/' : '#/welcome'} title="AMPS home"><span className="e-mark">A</span>AMPS <small>{ORG}</small></a>
        <button type="button" className="e-search" onClick={() => setPal(true)} aria-label="Search or run a command">
          <Icon n="search" s={14} /><span>Search, jump or give a command…</span><i className="e-kbd">⌘K</i>
        </button>
        <span className="e-sp" />
        {me && <ShiftChip />}
        {/* site switcher in the bar, as at the Buildathon: network view + one site or all */}
        {sitePick ? <span className="e-site">{sitePick}</span> : <span className="e-org">{me?.line || ORG}</span>}
        <button type="button" className="e-ib" onClick={flipTheme} aria-label={dark ? 'Light theme' : 'Dark theme'} title={dark ? 'Light theme' : 'Dark theme'}><Icon n={dark ? 'sun' : 'moon'} /></button>
        <Account me={me} onPassword={onPassword} onClassic={onClassic} />
      </header>
      <nav ref={tabsRef} className="e-tabs-m" aria-label="Sections">
        {FLAT.map(([h, l]) => h === DECK_URL
          ? <a key={h} href={h} target="_blank" rel="noopener">{l}</a>
          : <a key={h} href={`#${h}`} className={act === h ? 'on' : ''}>{l}</a>)}
      </nav>
      <div className="e-body">
        <nav className="e-side" aria-label="Main">
          {NAV.map(([g, items]) => <div key={g || 'top'}>{g && <div className="e-grp">{g}</div>}{items.map(navLink)}</div>)}
          <div className="e-sidefoot">{ORG} · every AI output is a draft; a person confirms every record.</div>
        </nav>
        <main className="e-main">
          <Suspense fallback={<div className="e-empty">Loading…</div>}>
            {View
              ? <View me={me} query={query} path={path} line={lineFail || lineMaint ? decodeURIComponent((lineFail || lineMaint)[1]) : ''} canWrite={canWrite} />
              : <div className="ent-legacy shell">{legacy}</div>}
          </Suspense>
        </main>
      </div>
      {pal && <Palette onClose={() => setPal(false)} canWrite={canWrite} nav={FLAT} />}
    </div>
  )
}
