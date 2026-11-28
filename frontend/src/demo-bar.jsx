// SPDX-License-Identifier: MIT
// Demo workspace bar — only on an evaluation site with auditor auto-login
// (server flag AMPS_DEMO_AUTOLOGIN). Says what this site is and lets the
// visitor switch between the demo roles to see each role's home.
import { useState, useRef, useEffect } from 'react'
import { useMe, apiDemoLogin } from './api.js'
import './demo-bar.css'

const ROLES = [['technician', 'Technician'], ['supervisor', 'Supervisor'], ['incharge', 'In-charge']]

export default function DemoBar() {
  const { me } = useMe()
  const [busy, setBusy] = useState(false)
  const ref = useRef(null)
  // the landing's fixed bar sits just below this bar while it is on screen
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const sync = () => root.style.setProperty('--demo-bar-h', Math.max(0, el.getBoundingClientRect().bottom) + 'px')
    sync()
    const ro = new ResizeObserver(sync); ro.observe(el)
    window.addEventListener('scroll', sync, { passive: true })
    return () => { ro.disconnect(); window.removeEventListener('scroll', sync); root.style.removeProperty('--demo-bar-h') }
  }, [me && me.demo])
  if (!me || !me.demo) return null
  const pick = async (e) => {
    const role = e.target.value
    if (!role || role === me.role) return
    setBusy(true)
    try { await apiDemoLogin(role); location.hash = '#/' } finally { location.reload() }
  }
  return (
    <div className="demo-bar" role="status" ref={ref}>
      <span className="demo-bar-t"><b>Demo workspace:</b> sample data, resets nightly. Try anything.</span>
      <label className="demo-bar-r">
        <span>{me.full_name} ·</span>
        <select value={me.role} onChange={pick} disabled={busy} aria-label="Switch role">
          {ROLES.map(([r, label]) => <option key={r} value={r}>{label}</option>)}
        </select>
      </label>
    </div>
  )
}
