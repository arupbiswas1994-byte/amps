// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Arup Biswas
// AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

/* Modern "Drawings & Manuals": the native Drawings page with a Drawings |
   Manuals switch on top. Manuals (and SOPs) render from the Classic pages in
   manuals.jsx / sops.jsx through the legacy shell, so the switch is links. */
import Drawings from './drawings.jsx'

const TABS_CSS = `
.e-doctabs { display: flex; align-items: center; gap: 10px; margin: 0 0 10px; flex-wrap: wrap; }
.e-doctabs .t { font-size: 11.5px; letter-spacing: .06em; text-transform: uppercase; color: var(--e-ink-3, var(--e-ink-2)); }
.e-doctabs .e-seg a { display: inline-flex; align-items: center; height: 30px; padding: 0 14px; border-right: 1px solid var(--e-line); color: var(--e-ink-2); font-size: 12.5px; text-decoration: none; white-space: nowrap; }
.e-doctabs .e-seg a:last-child { border-right: 0; }
.e-doctabs .e-seg a.on { background: var(--e-acc-soft); color: var(--e-acc); font-weight: 600; }
`

export function DocSwitch({ title, tabs, at }) {
  return (
    <div className="e-doctabs">
      <style>{TABS_CSS}</style>
      <span className="t">{title}</span>
      <div className="e-seg" role="group" aria-label={title}>
        {tabs.map(([h, label]) => <a key={h} href={`#${h}`} className={at === h ? 'on' : ''} aria-current={at === h ? 'page' : undefined}>{label}</a>)}
      </div>
    </div>
  )
}

export default function DrawingsManuals(props) {
  return <>
    {props.path === '/drawings' && <DocSwitch title="Drawings & Manuals" tabs={[['/drawings', 'Drawings'], ['/manuals', 'Manuals']]} at="/drawings" />}
    <Drawings {...props} />
  </>
}
