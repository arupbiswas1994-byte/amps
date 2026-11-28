// SPDX-License-Identifier: MIT
// IoT connect — the ampsTalk screen (/api/talk). A device (sensor, relay, PLC,
// meter) is registered against an asset, gets a token, and posts readings;
// an out-of-band reading raises a failure on that asset in the log book. This
// page lists the devices with their latest reading and band, shows one
// device's trend and breaches, and (admin) registers devices / rotates tokens.
// Rendered inside the shared PageFrame, so the Legacy and Modern looks both use it.
import { useEffect, useMemo, useState } from 'react'
import { API, getJSON, useRefreshSignal, triggerRefresh } from './api.js'

const KINDS = ['sensor', 'relay', 'plc', 'meter']

/* What AMPS can talk to today, stated plainly. The Siemens rows run through the
   amps_edge gateway (gateway/ in the repo): read-only, tested against simulators
   only — no field trial on real hardware yet, so the label says so. */
export const CONNECTORS = [
  { id: 'http', name: 'HTTP / JSON', how: 'Any device or script that can POST', state: 'live', label: 'Live' },
  { id: 'pubsub', name: 'Cloud Pub/Sub push', how: 'Same address, token as attribute', state: 'live', label: 'Live' },
  { id: 's7-opcua', name: 'Siemens SIMATIC S7-1200/1500 (OPC UA)', how: 'amps_edge gateway · read-only · Basic256Sha256', state: 'sim', label: 'Tested on simulator · field trial pending' },
  { id: 's7-native', name: 'Siemens S7 native (PUT/GET)', how: 'amps_edge gateway · read-only · S7-300/400, 1200/1500 with PUT/GET', state: 'sim', label: 'Tested on simulator · field trial pending' },
  { id: 'modbus', name: 'Modbus TCP', how: '', state: 'planned', label: 'Planned' },
  { id: 'mqtt', name: 'MQTT broker', how: '', state: 'planned', label: 'Planned' },
  { id: 'bacnet', name: 'BACnet/IP', how: '', state: 'planned', label: 'Planned' },
]

/* how a device is wired in: straight HTTP, or the edge gateway in front of a PLC */
const VIA = [
  { id: 'direct', label: 'Direct (HTTP / JSON)' },
  { id: 's7-opcua', label: 'Siemens S7 via OPC UA (gateway)' },
  { id: 's7-native', label: 'Siemens S7 native PUT/GET (gateway)' },
]
const GW_DEFAULT = [['motor_temp_c', '°C', 'Temp'], ['vibration_mms', 'mm/s', 'Vibration'], ['current_a', 'A', 'Current']]
const gwTags = (metrics) => (metrics.length ? metrics.map((m) => [m, '', m]) : GW_DEFAULT)

export const gatewayYaml = (via, code = 'YOUR-DEVICE-CODE', metrics = []) => {
  const tags = gwTags(metrics)
  const head = [
    `# amps_edge gateway - READ-ONLY. Tested on simulator, field trial pending.`,
    `amps:`,
    `  url: ${baseUrl()}`,
    `  device: ${code}`,
    `  token_env: AMPS_DEVICE_TOKEN      # the token never goes in this file`,
    `poll_s: 5                          # default 5 s, minimum 1 s`,
    `buffer: { path: /var/lib/amps-edge/outbox.sqlite }`,
    `source:`,
  ]
  if (via === 's7-native') {
    return [...head,
      `  driver: s7                       # PUT/GET allowed, DB not optimized`,
      `  host: 192.168.0.1`,
      `  rack: 0`,
      `  slot: 1`,
      `  tags:`,
      ...tags.map(([m, u], i) => `    - { db: 1, offset: ${i * 4}, type: REAL, metric: ${m}${u ? `, unit: "${u}"` : ''} }`),
    ].join('\n')
  }
  return [...head,
    `  driver: opcua`,
    `  endpoint: opc.tcp://192.168.0.1:4840   # the CPU, or better a SCADA/mirror OPC UA server`,
    `  security: Basic256Sha256          # + certificate, private_key, username, password_env`,
    `  tags:`,
    ...tags.map(([m, u, member]) => `    - { node: 'ns=3;s="DB_Motor"."${member}"', metric: ${m}${u ? `, unit: "${u}"` : ''} }`),
  ].join('\n')
}
const gatewayCmd = [
  `export AMPS_DEVICE_TOKEN=amt_YOUR_TOKEN          # shown once, when you connect`,
  `python3 -m amps_edge -c amps-gateway.yaml --probe   # look first: lists tags, sends nothing`,
  `python3 -m amps_edge -c amps-gateway.yaml           # poll + send, read-only`,
].join('\n')
const ONLINE_MS = 15 * 60e3
const DAY_MS = 24 * 3600e3

/* ampsTalk times are naive IST — read them as +05:30, whatever the browser's zone */
export const tsMs = (s) => {
  if (!s) return NaN
  const t = String(s).replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}+05:30`)
}
export const ago = (s) => {
  const ms = Date.now() - tsMs(s)
  if (!Number.isFinite(ms)) return 'never'
  const m = Math.max(0, Math.round(ms / 60e3))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ${m % 60 ? `${m % 60}m ` : ''}ago`
  const d = Math.floor(h / 24)
  return `${d} day${d > 1 ? 's' : ''} ago`
}
const num = (v) => (v == null || !Number.isFinite(+v) ? '—' : (Math.abs(v) >= 100 ? (+v).toFixed(0) : (+v).toFixed(Math.abs(v) >= 10 ? 1 : 2)).replace(/\.0+$|(\.\d*[1-9])0+$/, '$1'))
const bandText = (b) => (!b ? '—' : b.min != null && b.max != null ? `${num(b.min)}–${num(b.max)}` : b.max != null ? `≤ ${num(b.max)}` : b.min != null ? `≥ ${num(b.min)}` : '—')
const baseUrl = () => (API || (typeof location !== 'undefined' ? location.origin : '')).replace(/\/$/, '')

async function post(path, body) {
  const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : Array.isArray(j.detail) ? j.detail.map((d) => d.msg).join('; ') : `HTTP ${r.status}`)
  return j
}

/* devices + the newest 1000 readings (one call each), refetched on every live
   'talk.reading' / write event through the shared refresh signal */
export function useTalk(path) {
  const sig = useRefreshSignal()
  const [st, set] = useState({ data: null, error: null })
  useEffect(() => {
    if (!path) return undefined
    let alive = true
    getJSON(path).then((data) => alive && set({ data, error: null })).catch((e) => alive && set((s) => ({ data: s.data, error: String(e.message || e) })))
    return () => { alive = false }
  }, [path, sig])
  return st
}

function summarise(devices, readings) {
  const now = Date.now()
  const last = {}; const breach24 = {}; let r24 = 0; let b24 = 0
  for (const r of readings) {            // newest first
    const ms = tsMs(r.ts)
    const key = `${r.device}|${r.metric}`
    if (!last[key]) last[key] = r
    if (!last[r.device]) last[r.device] = r
    if (now - ms <= DAY_MS) {
      r24 += 1
      if (r.breach) { b24 += 1; breach24[r.device] = (breach24[r.device] || 0) + 1 }
    }
  }
  const capped = readings.length >= 1000 && now - tsMs(readings[readings.length - 1]?.ts) <= DAY_MS
  const rows = devices.map((d) => {
    const seen = tsMs(d.last_seen)
    const online = Number.isFinite(seen) && now - seen <= ONLINE_MS
    const state = breach24[d.code] ? 'breach' : online ? 'online' : 'silent'
    return { ...d, online, state, latest: last[d.code] || null, breaches: breach24[d.code] || 0 }
  })
  return { rows, last, online: rows.filter((r) => r.online).length, r24, b24, capped }
}

function copyText(t) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(t)
  const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select()
  try { document.execCommand('copy') } finally { ta.remove() }
  return Promise.resolve()
}
function CopyBtn({ text, label = 'Copy' }) {
  const [ok, setOk] = useState(false)
  return (
    <button type="button" className="btn ghost sm iot-copy" onClick={() => copyText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1500) }, () => {})}>
      {ok ? 'Copied' : label}
    </button>
  )
}

const curlFor = (device = 'YOUR-DEVICE-CODE', token = 'amt_YOUR_TOKEN', metric = 'temp_c', value = 71.5) => [
  `curl -X POST ${baseUrl()}/api/talk/telemetry \\`,
  `  -H 'Content-Type: application/json' \\`,
  `  -H 'X-AMPS-Device-Token: ${token}' \\`,
  `  -d '${JSON.stringify({ device, readings: [{ metric, value }] })}'`,
].join('\n')

function CodeBlock({ text }) {
  return (
    <div className="iot-code">
      <pre>{text}</pre>
      <CopyBtn text={text} />
    </div>
  )
}

function HowToConnect({ admin }) {
  return (
    <section className="card viz-card iot-how">
      <h2 className="viz-h">How to connect</h2>
      <ol className="iot-steps">
        <li><b>Register it against an asset.</b> {admin ? 'Use Connect a device: the asset, a code, a name and the safe band for each metric.' : 'An admin registers the device against its asset with the safe band for each metric.'}</li>
        <li><b>Copy the token.</b> It is shown once, when the device is registered or its token is rotated. AMPS keeps only a hash.</li>
        <li><b>The device posts JSON.</b> One reading or a batch (up to 500) to the telemetry address, with the token in a header.</li>
      </ol>
      <CodeBlock text={curlFor()} />
      <p className="dim iot-note">Cloud Pub/Sub push subscriptions and MQTT gateways work too: point them at the same address, with the token as the <code>token</code> message attribute or the header.</p>
    </section>
  )
}

function Connectors() {
  return (
    <section className="card viz-card iot-conn" aria-label="Connectors">
      <h2 className="viz-h">Connectors <span className="viz-note">what AMPS can read from today</span></h2>
      <ul className="iot-conn-l">
        {CONNECTORS.map((c) => (
          <li key={c.id}>
            <span className={`iot-conn-s c-${c.state}`}>{c.label}</span>
            <span className="iot-conn-n"><b>{c.name}</b>{c.how && <span className="dim">{c.how}</span>}</span>
          </li>
        ))}
      </ul>
      <p className="dim iot-note">Siemens connectors are read-only: the gateway reads tags and never writes to the PLC. Tested against S7-style simulators; a field trial on real hardware is pending. Siemens and SIMATIC are trademarks of Siemens AG; AMPS is not affiliated with Siemens.</p>
    </section>
  )
}

function GatewayHelp({ via, code, metrics }) {
  return (
    <div className="iot-gw">
      <h3 className="iot-sub">Gateway config <span className="dim">amps-gateway.yaml on the edge box (Raspberry Pi, IOT2050, any Linux)</span></h3>
      <CodeBlock text={gatewayYaml(via, code, metrics)} />
      <h3 className="iot-sub">Run it</h3>
      <CodeBlock text={gatewayCmd} />
      <p className="dim iot-note">Read-only by design · tested on simulator, field trial pending. On a live system: written permission from the owner, the owner's engineer enables OPC UA (never us), isolated port or read-only VLAN, Basic256Sha256 with a read-only user. Full checklist in gateway/README.md.</p>
    </div>
  )
}

/* one metric's trend: the line, its band as dashed lines, breaches as red dots */
function Spark({ metric, pts, band, unit }) {
  const W = 260; const H = 64; const pad = 6
  const vals = pts.map((p) => p.value)
  const lo = Math.min(...vals, band?.min ?? Infinity, band?.max ?? Infinity)
  const hi = Math.max(...vals, band?.min ?? -Infinity, band?.max ?? -Infinity)
  const span = hi - lo || 1
  const t0 = pts[0] ? tsMs(pts[0].ts) : 0
  const tn = pts.length ? tsMs(pts[pts.length - 1].ts) : 1
  const x = (p) => pad + ((tsMs(p.ts) - t0) / ((tn - t0) || 1)) * (W - 2 * pad)
  const y = (v) => H - pad - ((v - lo) / span) * (H - 2 * pad)
  const latest = pts[pts.length - 1]
  return (
    <div className="iot-spark">
      <div className="iot-spark-h">
        <b>{metric}</b>
        <span className="dim">band {bandText(band)}{unit ? ` ${unit}` : ''}</span>
        <span className={`iot-now${latest?.breach ? ' bad' : ''}`}>{num(latest?.value)}{unit ? ` ${unit}` : ''}</span>
      </div>
      {pts.length > 1 ? (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${metric} trend, ${pts.length} readings`}>
          {band?.max != null && <line className="iot-band" x1={0} x2={W} y1={y(band.max)} y2={y(band.max)} />}
          {band?.min != null && <line className="iot-band" x1={0} x2={W} y1={y(band.min)} y2={y(band.min)} />}
          <polyline className="iot-line" points={pts.map((p) => `${x(p).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')} />
          {pts.filter((p) => p.breach).map((p) => <circle key={p.id} className="iot-bdot" cx={x(p)} cy={y(p.value)} r={2.8} />)}
        </svg>
      ) : <p className="dim iot-note">{pts.length ? 'One reading so far.' : 'No readings yet.'}</p>}
    </div>
  )
}

function DeviceSide({ dev, admin, onClose, onRotated }) {
  const { data, error } = useTalk(`/api/talk/readings?device=${encodeURIComponent(dev.code)}&limit=500`)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const rows = data || []
  const metrics = useMemo(() => {
    const m = {}
    for (const r of [...rows].reverse()) (m[r.metric] = m[r.metric] || []).push(r)   // oldest → newest
    for (const k of Object.keys(dev.thresholds || {})) m[k] = m[k] || []
    return m
  }, [rows, dev.thresholds])
  const breaches = rows.filter((r) => r.breach).slice(0, 12)
  const rotate = async () => {
    if (!window.confirm(`Rotate the token for ${dev.code}?\n\nThe current token stops working at once; the device must be given the new one.`)) return
    setBusy(true); setErr('')
    try { onRotated(await post(`/api/talk/devices/${encodeURIComponent(dev.code)}/rotate`)) } catch (e) { setErr(String(e.message || e)) } finally { setBusy(false) }
  }
  return (
    <section className="card viz-card iot-dev">
      <div className="iot-dev-h">
        <span className={`iot-dot s-${dev.state}`} />
        <div className="iot-dev-id">
          <b>{dev.name}</b>
          <span className="dim"><span className="code">{dev.code}</span> · {dev.kind} · <a href={`#/asset/${encodeURIComponent(dev.asset_code)}`}>{dev.asset_code}</a></span>
          <span className="dim">{dev.online ? 'Online' : 'Silent'} · last seen {ago(dev.last_seen)}</span>
        </div>
        <button type="button" className="icon-btn iot-x" aria-label="Close device" title="Back to How to connect" onClick={onClose}>×</button>
      </div>
      {error && !data && <p className="dim">Readings unavailable — {error}.</p>}
      {!data && !error && <p className="dim">Loading readings…</p>}
      {data && Object.entries(metrics).map(([m, pts]) => (
        <Spark key={m} metric={m} pts={pts} band={dev.thresholds?.[m]} unit={pts.find((p) => p.unit)?.unit} />
      ))}
      {data && (
        <div className="iot-br">
          <h3 className="iot-sub">Breaches <span className="dim">{breaches.length ? `latest ${breaches.length}` : ''}</span></h3>
          {!breaches.length ? <p className="dim iot-note">None in the recent readings.</p> : (
            <ul>
              {breaches.map((r) => (
                <li key={r.id}>
                  <span className="dt">{ago(r.ts)}</span>
                  <span><b>{r.metric} {num(r.value)}{r.unit ? ` ${r.unit}` : ''}</b> {r.breach === 'max' ? 'above' : 'below'} {num(dev.thresholds?.[r.metric]?.[r.breach])}</span>
                  {r.failure_id ? <a href={`#/log?edit=${r.failure_id}`}>Failure #{r.failure_id} →</a> : <span className="dim">—</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {admin && (
        <div className="iot-dev-f">
          <button type="button" className="btn ghost sm" disabled={busy} onClick={rotate}>{busy ? 'Rotating…' : 'Rotate token'}</button>
          {err && <span className="iot-err">{err}</span>}
        </div>
      )}
    </section>
  )
}

function TokenOnce({ issued, onDone }) {
  const { token, code, asset_code: asset, thresholds } = issued
  const metric = Object.keys(thresholds || {})[0] || 'temp_c'
  return (
    <section className="card viz-card iot-once" role="status">
      <h2 className="viz-h">{issued.rotated ? `New token for ${code}` : `${code} is connected to ${asset}`}</h2>
      <p className="iot-warn"><b>Shown once.</b> Copy the token now and put it on the device. AMPS keeps only a hash; if it is lost, rotate it.</p>
      <div className="iot-tok"><code>{token}</code><CopyBtn text={token} label="Copy token" /></div>
      {issued.via && issued.via !== 'direct' ? (
        <GatewayHelp via={issued.via} code={code} metrics={Object.keys(thresholds || {})} />
      ) : (<>
        <p className="dim iot-note">Test it from any shell — the reading lands on {asset} within a second:</p>
        <CodeBlock text={curlFor(code, token, metric)} />
      </>)}
      <div className="iot-dev-f"><button type="button" className="btn sm" onClick={onDone}>Done, I copied it</button></div>
    </section>
  )
}

function ConnectForm({ asset, onIssued, onCancel }) {
  const [f, setF] = useState({ asset_code: asset || '', code: '', name: '', kind: 'sensor', via: 'direct' })
  const [bands, setBands] = useState([{ metric: '', min: '', max: '' }])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const gw = f.via !== 'direct'
  const setVia = (e) => {
    const via = e.target.value
    setF({ ...f, via, kind: via === 'direct' ? f.kind : 'plc' })
    if (via !== 'direct' && bands.length === 1 && !bands[0].metric) setBands([{ metric: 'motor_temp_c', min: '', max: '85' }, { metric: 'vibration_mms', min: '', max: '7.1' }])
  }
  const setB = (i, k) => (e) => setBands(bands.map((b, j) => (j === i ? { ...b, [k]: e.target.value } : b)))
  const submit = async (e) => {
    e.preventDefault(); setErr('')
    const thresholds = {}
    for (const b of bands) {
      const m = b.metric.trim(); if (!m) continue
      const t = {}
      if (b.min !== '' && Number.isFinite(+b.min)) t.min = +b.min
      if (b.max !== '' && Number.isFinite(+b.max)) t.max = +b.max
      if (t.min != null && t.max != null && t.min > t.max) { setErr(`${m}: min is above max`); return }
      thresholds[m] = t
    }
    setBusy(true)
    try {
      const d = await post('/api/talk/devices', { code: f.code.trim(), name: f.name.trim(), asset_code: f.asset_code.trim(), kind: f.kind, thresholds })
      triggerRefresh(); onIssued({ ...d, via: f.via })
    } catch (x) { setErr(String(x.message || x)) } finally { setBusy(false) }
  }
  return (
    <form className="card viz-card iot-form" onSubmit={submit}>
      <h2 className="viz-h">Connect a device</h2>
      <div className="iot-fg">
        <label>Asset code<input required value={f.asset_code} onChange={set('asset_code')} placeholder="e.g. ESC-DUM-00" /></label>
        <label>Device code<input required minLength={2} maxLength={80} pattern="[A-Za-z0-9._\-]+" title="Letters, digits, dot, dash, underscore" value={f.code} onChange={set('code')} placeholder="e.g. ESC-DUM-00-TS1" /></label>
        <label>Name<input required minLength={2} maxLength={160} value={f.name} onChange={set('name')} placeholder="e.g. Escalator 1 motor sensor" /></label>
        <label>Kind<select value={f.kind} onChange={set('kind')} disabled={gw}>{KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
        <label>Connect via<select value={f.via} onChange={setVia}>{VIA.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
      </div>
      {gw && <p className="iot-note iot-sim"><b>Tested on simulator, field trial pending.</b> The amps_edge gateway reads PLC tags (read-only) and posts them here with this device's token. Compatible with Siemens SIMATIC S7-1200/1500.</p>}
      <h3 className="iot-sub">Safe band per metric <span className="dim">a reading outside it raises a failure on the asset</span></h3>
      <div className="iot-bands">
        {bands.map((b, i) => (
          <div className="iot-band-row" key={i}>
            <input aria-label="Metric" placeholder="metric, e.g. temp_c" value={b.metric} onChange={setB(i, 'metric')} />
            <input aria-label="Min" placeholder="min" inputMode="decimal" value={b.min} onChange={setB(i, 'min')} />
            <input aria-label="Max" placeholder="max" inputMode="decimal" value={b.max} onChange={setB(i, 'max')} />
            <button type="button" className="icon-btn" aria-label="Remove metric" title="Remove" disabled={bands.length === 1} onClick={() => setBands(bands.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <button type="button" className="btn ghost sm" onClick={() => setBands([...bands, { metric: '', min: '', max: '' }])}>+ Add metric</button>
      </div>
      {gw && <GatewayHelp via={f.via} code={f.code.trim() || 'YOUR-DEVICE-CODE'} metrics={bands.map((b) => b.metric.trim()).filter(Boolean)} />}
      {err && <p className="iot-err">{err}</p>}
      <div className="iot-dev-f">
        <button type="submit" className="btn sm" disabled={busy}>{busy ? 'Connecting…' : 'Connect and get token'}</button>
        <button type="button" className="btn ghost sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function EmptyPitch({ admin, onConnect }) {
  return (
    <section className="card viz-card iot-empty">
      <h2 className="viz-h">No devices connected yet</h2>
      <p>Connect a sensor, meter, relay or PLC to an asset and it reports straight into AMPS.</p>
      <ul className="iot-pitch">
        <li><b>A sensor reports to AMPS.</b> Temperature, vibration, voltage, pressure — whatever it measures, every few minutes.</li>
        <li><b>Out of band raises a failure.</b> A reading outside the safe band opens a failure on that asset automatically, once — not one per reading.</li>
        <li><b>The crew sees it in the log book.</b> Same place as every other failure, with the reading that tripped it.</li>
      </ul>
      {admin ? <button type="button" className="btn sm" onClick={onConnect}>Connect a device</button>
        : <p className="dim iot-note">An admin connects devices. The steps are on the right.</p>}
    </section>
  )
}

export default function IotPage({ PageFrame, me, asset = '' }) {
  const admin = me?.role === 'admin' || !!me?.devices_admin
  const dv = useTalk('/api/talk/devices')
  const rd = useTalk('/api/talk/readings?limit=1000')
  const [sel, setSel] = useState('')
  const [form, setForm] = useState(() => !!asset && admin)
  const [issued, setIssued] = useState(null)
  useEffect(() => { if (asset && admin) setForm(true) }, [asset, admin])
  const s = useMemo(() => summarise(dv.data || [], rd.data || []), [dv.data, rd.data])
  const rows = asset ? s.rows.filter((r) => r.asset_code === asset) : s.rows
  const cur = s.rows.find((r) => r.code === sel)
  const pick = (code) => {
    setSel(code === sel ? '' : code)
    if (innerWidth < 900) setTimeout(() => document.querySelector('.iot-page .pf-side')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }
  const n = (v) => v.toLocaleString()
  const loading = !dv.data && !dv.error
  return (
    <PageFrame title="IoT connect" className="iot-page"
      kpis={dv.data && <>
        <span className="dk"><b>{n(s.rows.length)}</b> devices</span>
        <span className="dk"><b>{n(s.online)}</b> online</span>
        <span className={`dk${s.rows.length - s.online ? ' dk-warn' : ''}`} title="No reading in the last 15 minutes"><b>{n(s.rows.length - s.online)}</b> silent</span>
        <span className="dk" title={s.capped ? 'Counted from the newest 1,000 readings' : undefined}><b>{n(s.r24)}{s.capped ? '+' : ''}</b> readings 24h</span>
        <span className={`dk${s.b24 ? ' dk-bad' : ''}`}><b>{n(s.b24)}</b> breach{s.b24 === 1 ? '' : 'es'} 24h</span>
      </>}
      actions={admin && !form && !issued && <button type="button" className="btn sm" onClick={() => setForm(true)}>Connect a device</button>}
      aside={cur ? <DeviceSide key={cur.code} dev={cur} admin={admin} onClose={() => setSel('')} onRotated={(d) => setIssued({ ...d, rotated: true })} />
        : <HowToConnect admin={admin} />}>
      {issued && <TokenOnce issued={issued} onDone={() => { setSel(issued.code); setIssued(null) }} />}
      {admin && form && !issued && <ConnectForm asset={asset} onIssued={(d) => { setForm(false); setIssued(d) }} onCancel={() => setForm(false)} />}
      {loading ? <p className="dim">Loading devices…</p>
        : dv.error && !dv.data ? <div className="card offline-note">IoT devices unavailable — {dv.error}.</div>
        : !s.rows.length ? (!form && !issued && <EmptyPitch admin={admin} onConnect={() => setForm(true)} />)
        : (
          <section className="card pf-list">
            <div className="pf-list-h">
              <h2 className="viz-h">Devices <span className="viz-note">{rows.length}{asset ? ` on ${asset}` : ''} · tap one for its readings</span></h2>
              {asset && <a className="crumb" href="#/iot">All devices</a>}
            </div>
            {!rows.length ? <p className="dim">No devices on {asset} yet.</p> : (
              <div className="pf-tw">
                <table className="pf-t iot-t">
                  <thead><tr><th>Device</th><th>Asset</th><th>Last reading</th><th>Kind</th><th>Band</th></tr></thead>
                  <tbody>{rows.map((d) => {
                    const l = d.latest
                    const b = l ? d.thresholds?.[l.metric] : null
                    return (
                      <tr key={d.code} className={sel === d.code ? 'on' : ''} onClick={() => pick(d.code)} tabIndex={0}
                          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(d.code))} aria-selected={sel === d.code}>
                        <td>
                          <span className="iot-cell">
                            <span className={`iot-dot s-${d.state}`} title={d.state === 'breach' ? `${d.breaches} breach${d.breaches > 1 ? 'es' : ''} in 24h` : d.online ? 'Online' : `Silent — last seen ${ago(d.last_seen)}`} />
                            <span><b className="code">{d.code}</b><span className="lt-sub dim">{d.name}</span></span>
                          </span>
                        </td>
                        <td><a href={`#/asset/${encodeURIComponent(d.asset_code)}`} onClick={(e) => e.stopPropagation()}>{d.asset_code}</a></td>
                        <td>{l ? <><span className={l.breach ? 'od' : ''}>{l.metric} <b>{num(l.value)}</b>{l.unit ? ` ${l.unit}` : ''}</span><span className="lt-sub dim">{ago(l.ts)}</span></>
                          : <span className="dim">{d.last_seen ? ago(d.last_seen) : 'never'}</span>}</td>
                        <td>{d.kind}</td>
                        <td className="dt">{l ? bandText(b) : Object.keys(d.thresholds || {}).length ? `${Object.keys(d.thresholds).length} metric${Object.keys(d.thresholds).length > 1 ? 's' : ''}` : '—'}</td>
                      </tr>
                    )
                  })}</tbody>
                </table>
              </div>
            )}
          </section>
        )}
      {!loading && <Connectors />}
    </PageFrame>
  )
}

/* asset page: the IoT connect button + "n devices · last reading …" */
export function AssetIot({ code }) {
  const dv = useTalk('/api/talk/devices')
  const mine = (dv.data || []).filter((d) => d.asset_code === code)
  const rd = useTalk(mine.length ? `/api/talk/readings?asset_code=${encodeURIComponent(code)}&limit=1` : '')
  const l = rd.data?.[0]
  return (
    <>
      <a className="btn ghost sm no-print" href={`#/iot?asset=${encodeURIComponent(code)}`} title="Sensors and meters reporting on this asset">IoT connect</a>
      {mine.length > 0 && (
        <a className="iot-asset-line" href={`#/iot?asset=${encodeURIComponent(code)}`}>
          <span className={`iot-dot s-${l?.breach ? 'breach' : mine.some((d) => Date.now() - tsMs(d.last_seen) <= ONLINE_MS) ? 'online' : 'silent'}`} />
          {mine.length} device{mine.length > 1 ? 's' : ''}{l ? ` · last reading ${l.metric} ${num(l.value)}${l.unit ? ` ${l.unit}` : ''}, ${ago(l.ts)}` : ' · no readings yet'}
        </a>
      )}
    </>
  )
}
