/* ── Asset page "docs" buttons: Checksheet · Drawings · SOP ─────────────────
   One row in the asset hero. Each button views what already covers the asset,
   and — for a writer, the first time — creates it in place:
     Checksheet  published formats whose asset_class matches the asset's class
                 (or whose asset_code names it) → open it; none → new format
                 prefilled with this class/code (#/printables … &new=1).
     Drawings    drawings + manuals tagged to the asset → jump to the cards;
                 ＋ uploads a manual/drawing PDF tagged to this asset.
     SOP         SOP covering the asset → open it; none but a checksheet →
                 the checksheet's SOP button (draft from checksheet); none at
                 all → a new SOP prefilled with this class/code.
   Signed-out / read-only users see view buttons only. */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { getJSON, useMe } from './api.js'
import { ManualForm } from './manuals.jsx'
import { SopButton, SopEditor, sopHref } from './sops.jsx'

const CSS = `
.adocs { display: contents; }
.adocs-menu { position: relative; display: inline-block; }
.adocs-menu .pop { position: absolute; z-index: 50; top: calc(100% + 4px); left: 0; min-width: 260px; max-width: 360px; background: var(--surface, #fff);
  border: 1px solid var(--line, #d8dde6); border-radius: 10px; box-shadow: 0 8px 24px rgba(10,14,22,.16); padding: 4px; }
.adocs-menu .pop a { display: block; padding: 8px 10px; border-radius: 6px; color: inherit; text-decoration: none; font-size: 13px; line-height: 1.3; }
.adocs-menu .pop a:hover { background: var(--hover, #f1f4f8); }
.adocs-menu .pop small { display: block; opacity: .65; }
.btn .adocs-n { display: inline-block; min-width: 18px; padding: 0 5px; margin-left: 5px; border-radius: 9px; background: var(--hover, #eef2f7); font-size: 11px; line-height: 18px; text-align: center; }
.adocs-bg { position: fixed; inset: 0; z-index: 1000; background: rgba(10,14,22,.55); display: flex; align-items: center; justify-content: center; padding: 16px; }
.adocs-modal { width: min(880px, 100%); max-height: 92vh; overflow: auto; border-radius: 12px; }
.adocs-modal > form.card, .adocs-modal > .card { margin: 0; }
@media (max-width: 640px) { .adocs-bg { padding: 0; } .adocs-modal { max-height: 100%; height: 100%; border-radius: 0; } }
`
const norm = (s) => String(s || '').trim().toUpperCase()
const codeHit = (field, code) => !!field && norm(field).split(/[\s,;/]+/).includes(norm(code))
const csHref = (id) => `#/printables?t=checksheets&f=${encodeURIComponent(id)}`
const forAsset = (kind, code, location) =>
  getJSON(`/api/${kind}/for-asset?code=${encodeURIComponent(code)}&location=${encodeURIComponent(location || '')}`)
const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

let _formats = null
const loadFormats = (fresh = false) => {
  if (fresh || !_formats) _formats = getJSON('/api/checksheets/formats').catch(() => [])
  return _formats
}

function Modal({ onClose, children, label }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])
  // portalled: the hero is transformed on some layouts, which would trap position:fixed
  return createPortal(
    <div className="adocs-bg no-print" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <style>{CSS}</style>
      <div className="adocs-modal" role="dialog" aria-modal="true" aria-label={label}>{children}</div>
    </div>, document.body)
}

function Menu({ label, n, items }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return undefined
    const k = (e) => { if (e.key === 'Escape' || !e.target.closest?.('.adocs-menu')) setOpen(false) }
    addEventListener('click', k); addEventListener('keydown', k)
    return () => { removeEventListener('click', k); removeEventListener('keydown', k) }
  }, [open])
  return (
    <span className="adocs-menu">
      <button className="btn ghost sm no-print" type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}<span className="adocs-n">{n}</span> ▾</button>
      {open && <div className="pop" role="menu">{items.map((x) => (
        <a key={x.href} role="menuitem" href={x.href} onClick={() => setOpen(false)}>{x.t}{x.s && <small>{x.s}</small>}</a>
      ))}</div>}
    </span>
  )
}

export function AssetDocsBar({ a, onChanged }) {
  const { canWrite } = useMe()
  const [fmts, setFmts] = useState(null)   // matching published checksheet formats
  const [docs, setDocs] = useState(null)   // drawings + manuals count
  const [sops, setSops] = useState(null)
  const [modal, setModal] = useState('')    // '' | upload | sop
  const [rev, setRev] = useState(0)
  useEffect(() => {
    let alive = true
    setFmts(null); setDocs(null); setSops(null)
    loadFormats(rev > 0).then((rows) => alive && setFmts((rows || []).filter((f) => (f.status || 'published') === 'published'
      && (norm(f.asset_class) === norm(a.cls) || codeHit(f.asset_code, a.code)))))
    Promise.all([forAsset('drawings', a.code, a.location).catch(() => null), forAsset('manuals', a.code, a.location).catch(() => null)])
      .then(([d, m]) => alive && setDocs(d || m ? (d || []).length + (m || []).length : false))
    forAsset('sops', a.code, a.location).then((r) => alive && setSops(r)).catch(() => alive && setSops(false))
    return () => { alive = false }
  }, [a.code, a.location, a.cls, rev])
  if (docs === false && sops === false) return null      // signed out: the doc APIs are login-only
  const done = () => { setModal(''); setRev((r) => r + 1); onChanged && onChanged() }
  const seed = { system: a.sys || '', asset_class: a.cls || '', asset_codes: a.code }
  const newCs = `#/printables?t=checksheets&new=1&cls=${encodeURIComponent(a.cls || '')}&code=${encodeURIComponent(a.code)}${a.sys ? `&sys=${encodeURIComponent(a.sys)}` : ''}`

  const checksheet = fmts === null ? null
    : fmts.length === 1 ? <a className="btn ghost sm no-print" href={csHref(fmts[0].id)} title={fmts[0].title || fmts[0].label}>Checksheet</a>
    : fmts.length > 1 ? <Menu label="Checksheets" n={fmts.length} items={fmts.map((f) => ({ href: csHref(f.id), t: f.label, s: f.title }))} />
    : canWrite ? <a className="btn ghost sm no-print" href={newCs} title={`No checksheet for ${a.cls || 'this asset'} yet — create the first one`}>＋ Checksheet</a>
    : null

  const drawings = docs === null || docs === false ? null : <>
    {docs > 0 && <button className="btn ghost sm no-print" type="button" onClick={() => jump('asset-drawings')}>Drawings<span className="adocs-n">{docs}</span></button>}
    {canWrite && <button className="btn ghost sm no-print" type="button" title="Upload a drawing or manual tagged to this asset"
                         onClick={() => setModal('upload')}>{docs > 0 ? '＋' : '＋ Drawing / manual'}</button>}
  </>

  const sop = sops === null || sops === false || fmts === null ? null
    : sops.length === 1 ? <a className="btn ghost sm no-print" href={sopHref(sops[0].id)} title={`${sops[0].number || 'SOP'} · ${sops[0].title}`}>SOP</a>
    : sops.length > 1 ? <Menu label="SOPs" n={sops.length} items={sops.map((s) => ({ href: sopHref(s.id), t: `${s.number ? `${s.number} · ` : ''}${s.title}`, s: s.task }))} />
    : fmts.length ? <SopButton fmt={fmts[0]} small />            /* draft from the checksheet */
    : canWrite ? <button className="btn ghost sm no-print" type="button" onClick={() => setModal('sop')}>＋ SOP</button>
    : null

  return <>
    <style>{CSS}</style>
    {checksheet}{drawings}{sop}
    {modal === 'upload' && <Modal label="Upload a drawing or manual" onClose={() => setModal('')}>
      <ManualForm initial={seed} onDone={done} onCancel={() => setModal('')} />
    </Modal>}
    {modal === 'sop' && <Modal label="New SOP" onClose={() => setModal('')}>
      <SopEditor initial={{ ...seed, title: `${a.cls || a.name} — maintenance procedure` }} onCancel={() => setModal('')}
                 onSaved={(s) => { done(); if (s?.id) location.hash = sopHref(s.id).slice(1) }} />
    </Modal>}
  </>
}
