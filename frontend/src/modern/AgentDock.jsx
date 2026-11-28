// SPDX-License-Identifier: BUSL-1.1
/**
 * AgentDock — the modern agent (Ask AMPS agent) floated over the legacy shell.
 * Same commands, draft cards and Confirm as the modern UI; only the routing differs:
 * the legacy shell has no /m/* views, so those hashes are mapped to their legacy pages.
 */
import { useEffect, useState } from 'react'
import { Terminal, useAgentOpen } from './magic.jsx'
import { useMe } from '../api.js'
import './modern.css'

const LEGACY = { '/m/jobs': '/log', '/m/pm': '/planner', '/m/failures': '/failures', '/m/assets': '/assets', '/m/agent': '/ai', '/m/snap': '/log' }

// legacy = rewrite /m/* hashes to Classic pages; the ent shell routes them itself (its ALIAS)
export default function AgentDock({ legacy = true }) {
  const { canWrite } = useMe()
  // one Ask AMPS: compact light modal bottom-right, opened by its pill
  const [open, setOpen] = useAgentOpen()
  const [seed, setSeed] = useState(null) // eslint-disable-line no-unused-vars
  let theme = ''
  try { theme = localStorage.getItem('amps-theme') || '' } catch { /* private mode */ }

  useEffect(() => {
    if (!legacy) return undefined
    const fix = () => {
      const h = location.hash.replace(/^#/, ''), path = h.split('?')[0]
      if (path.startsWith('/m/')) location.replace(`#${LEGACY[path] || '/'}`)
    }
    fix()
    window.addEventListener('hashchange', fix)
    return () => window.removeEventListener('hashchange', fix)
  }, [legacy])

  return (
    <div className={`mx mx-float${open ? ' m-agent-open m-term-on' : ''}`} data-theme={theme || undefined}>
      <Terminal open={open} setOpen={setOpen} seed={seed} onSeeded={() => setSeed(null)} canWrite={canWrite} />
    </div>
  )
}
