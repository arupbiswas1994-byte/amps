// SPDX-License-Identifier: BUSL-1.1
// Snap & report — pick the asset, then the existing #/snap/<code> flow takes
// the photo + one line and the agent drafts the entry for a person to confirm.
import { useMemo, useState } from 'react'
import { useLiveAssets } from '../api.js'
import { Icon, Page, Card, Skel, Err, Empty, Pill } from './ui.jsx'

const STEPS = [
  ['asset', 'Pick the asset', 'Scan its QR tag on site, or search it here.'],
  ['snap', 'Photo and one line', 'Take a picture and say what is wrong, in any language.'],
  ['draft', 'Agent drafts, you confirm', 'The agent drafts the failure entry. A person confirms it before it is recorded.'],
]

export default function Snap() {
  const { assets, risk, loading, error } = useLiveAssets()
  const [q, setQ] = useState('')
  const riskOf = (a) => risk?.[`${a.line || ''}|${a.code}`]
  const s = q.trim().toLowerCase()
  const list = useMemo(() => (s
    ? assets.filter((a) => [a.code, a.name, a.location].some((v) => (v || '').toLowerCase().includes(s))).slice(0, 30)
    : [...assets].filter((a) => riskOf(a)).sort((a, b) => (riskOf(b).score || 0) - (riskOf(a).score || 0)).slice(0, 12)),
  [assets, risk, s]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Page crumb="Report a problem in under a minute" title="Snap & report">
      <div className="e-steps" style={{ marginBottom: 12 }}>
        {STEPS.map(([ic, t, d], i) => (
          <div key={t} className={`e-step${i === 0 ? ' on' : ''}`}><div className="n">Step {i + 1}</div><b><Icon n={ic} s={14} /> {t}</b><div className="e-mut">{d}</div></div>
        ))}
      </div>
      <Card title={s ? `${list.length}${list.length === 30 ? '+' : ''} match${list.length === 1 ? '' : 'es'}` : 'Quick picks · highest risk first'} flush>
        <div className="e-fbar"><input className="e-in" type="search" autoFocus placeholder="Search asset code, name or location" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search assets" /></div>
        <Err error={error} />
        {loading && !assets.length ? <div className="e-cb"><Skel rows={5} /></div> : !list.length ? <Empty>{s ? `No asset matches "${q}".` : 'No risk-scored assets yet. Search above.'}</Empty> : (
          <div className="e-list">
            {list.map((a) => {
              const r = riskOf(a)
              return (
                <a key={`${a.line}|${a.code}`} className="e-li" href={`#/snap/${encodeURIComponent(a.code)}`}>
                  <span style={{ flex: 1, minWidth: 0 }}><div className="e-ell"><code>{a.code}</code></div><div className="e-mut e-ell">{a.name}{a.location ? ` · ${a.location}` : ''}</div></span>
                  {r?.level && <Pill k={r.level} />}
                  <span className="e-btn sm">Report</span>
                </a>
              )
            })}
          </div>
        )}
      </Card>
    </Page>
  )
}
