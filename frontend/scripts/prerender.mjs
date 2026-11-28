// SPDX-License-Identifier: MIT
// Pre-render the public, crawlable pages before `vite build` (runs as prebuild).
// The app is a hash-routed SPA: without JavaScript a crawler sees 7 words.
// This writes plain HTML that needs no JS:
//   public/pricing/index.html         price list (proposed prices, as in the deck)
//   public/features-audit/index.html  dated audit of every feature + status counts
//   public/robots.txt, public/sitemap.xml
// and a static summary inside <div id="root"> of index.html (React replaces it).
// Feature rows are read from src/features.jsx, so the audit cannot drift from the app.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const SITE = process.env.AMPS_PUBLIC_URL || 'https://amps.binihost.com'
const today = new Date().toISOString().slice(0, 10)

// --- feature rows from the app source -------------------------------------
const src = readFileSync(join(root, 'src/features.jsx'), 'utf8')
const start = src.indexOf('export const FEATURE_GROUPS = [')
const end = src.indexOf('\n]\n', start)
const aVal = (src.match(/const A = '([^']+)'/) || [])[1] || ''
const arr = src.slice(start + 'export const FEATURE_GROUPS = '.length, end + 2)
// eslint-disable-next-line no-new-func
const GROUPS = new Function('A', `return ${arr}`)(aVal)
const LABEL = { live: 'Live', demo: 'Demo', sim: 'Tested on simulator', planned: 'Planned' }
const rows = GROUPS.flatMap(([g, list]) => list.map(([id, name, desc, st, href]) => ({ g, id, name, desc, st, href })))
const count = rows.reduce((m, r) => ({ ...m, [r.st]: (m[r.st] || 0) + 1 }), {})

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const page = (title, desc, path, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE}${path}"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${SITE}/pitch/01.webp">
<link rel="icon" type="image/svg+xml" href="/operator-logo.svg">
<style>
:root{--bg:#fff;--fg:#14202b;--mute:#5a6b7a;--line:#dfe6ec;--pri:#0078B4;--ok:#1d8a4e;--warn:#b26a00}
@media (prefers-color-scheme:dark){:root{--bg:#0f161d;--fg:#e6edf3;--mute:#9aabb9;--line:#24313d;--pri:#4fb0e8;--ok:#4fc983;--warn:#f0a840}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:960px;margin:0 auto;padding:24px 16px 64px}a{color:var(--pri)}
nav{display:flex;gap:16px;flex-wrap:wrap;padding:12px 16px;border-bottom:1px solid var(--line)}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}
.chip{font-size:12px;padding:2px 8px;border-radius:10px;border:1px solid var(--line);white-space:nowrap}
.live{color:var(--ok)}.planned{color:var(--mute)}.demo,.sim{color:var(--warn)}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
.card{border:1px solid var(--line);border-radius:10px;padding:14px}.card b{font-size:20px;display:block}
small,.mute{color:var(--mute)}.wrap{overflow-x:auto}
</style></head><body>
<nav><a href="/"><b>AMPS</b></a><a href="/pricing/">Pricing</a><a href="/features-audit/">Feature audit</a><a href="/deck/">Deck</a><a href="/#/features">Try the demo</a></nav>
<main>${body}</main></body></html>
`

// --- pricing (proposed prices, the same as deck slide 12; change both together)
const PLANS = [
  ['Community', 'Open source, your server', 'Free · MIT', 'Asset register, QR tags, log book, PM plans and due lists. Docker Compose install.', 'Available now'],
  ['Starter', 'Hosted by us', '₹999 / month* (about ₹12,000 a year)', '1 site, up to 10 users. Snap & Report, SOP from a photo, Ask AMPS, monthly AI allowance.', 'From Q2 2027 (needs multi-tenant hosting; waitlist now)'],
  ['Agentic AMPS Cloud', 'Managed, we run it', '₹1.8 L / site / year*', 'Up to 25 users per site, BigQuery ML across sites, backups, updates, uptime.', 'Pilot terms on request'],
  ['Agentic AMPS Self-hosted', 'Plant box, offline-first', '₹1.5 L / site / year*', 'Full agentic layer on hardware the plant owns; data stays on site; Gemma on the box, Gemini optional.', 'Pilot terms on request'],
]
const pricing = page('AMPS pricing — per site, not per user', 'AMPS price list: free MIT core, Starter ₹999 a month (from Q2 2027), plant plans from ₹1.5 L per site per year.', '/pricing/', `
<h1>Pricing</h1><p>Per site, not per user: adding the whole crew costs nothing extra.</p>
<div class="wrap"><table><thead><tr><th>Plan</th><th>How it runs</th><th>Price</th><th>What you get</th><th>Availability</th></tr></thead><tbody>
${PLANS.map((p) => `<tr><td><b>${esc(p[0])}</b></td><td>${esc(p[1])}</td><td>${esc(p[2])}</td><td>${esc(p[3])}</td><td>${esc(p[4])}</td></tr>`).join('\n')}
</tbody></table></div>
<p>Network contracts for many depots from ₹10 L a year. Add-ons: Cloud ML on Self-hosted ₹75,000 a year, IoT gateway ₹50,000 a year, onboarding ₹0.5–5 L one-time.</p>
<p class="mute">* Proposed prices, to be tested with the first ~10 plants. Prices exclude GST. Page generated ${today}.</p>
<p>Questions: <a href="mailto:support@binihost.com">support@binihost.com</a></p>`)

// --- feature audit ---------------------------------------------------------
const audit = page(`AMPS feature audit — ${count.live || 0} of ${rows.length} live (${today})`,
  `Dated public audit of every AMPS feature: ${count.live || 0} live, ${count.demo || 0} demo, ${count.sim || 0} tested on simulator, ${count.planned || 0} planned.`, '/features-audit/', `
<h1>Feature audit</h1>
<p>Audited <b>${today}</b> from the app's own feature list. Each row says how a stranger can check it on the public demo.</p>
<div class="cards">
<div class="card"><b class="live">${count.live || 0}</b>Live: works on the demo against the running backend (sample data)</div>
<div class="card"><b class="demo">${count.demo || 0}</b>Demo: shown on a generated sample set only</div>
<div class="card"><b class="sim">${count.sim || 0}</b>Tested on simulator: field trial pending</div>
<div class="card"><b class="planned">${count.planned || 0}</b>Planned: not built yet</div>
</div>
<h2>Every feature</h2><div class="wrap"><table><thead><tr><th>Area</th><th>Feature</th><th>What it does</th><th>Status</th><th>Check it</th></tr></thead><tbody>
${rows.map((r) => `<tr><td>${esc(r.g)}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.desc)}</td><td><span class="chip ${r.st}">${LABEL[r.st] || r.st}</span></td><td>${r.href && r.st !== 'planned' ? `<a href="/${esc(r.href)}">open</a>` : '—'}</td></tr>`).join('\n')}
</tbody></table></div>
<p class="mute">Sample data only on this site. Real operator data never appears here. The demo opens with one click ("Enter the demo").</p>`)

// --- index.html static summary (crawler view) -------------------------------
const summary = `<!-- prerender:start --><div style="max-width:960px;margin:0 auto;padding:24px 16px;font:16px/1.55 system-ui,sans-serif">
<h1>AMPS — Asset Maintenance &amp; Preventive Scheduling</h1>
<p>Open-source maintenance records for plants and depots: a QR-first asset register, preventive-maintenance plans and due lists, failures, job cards, a digital log book, checksheets, drawings, letters and an AI agent that reads the plant's own records. Runs hosted or on a plant box, offline-first.</p>
<p><b>${count.live || 0} of ${rows.length} features live</b> on the public demo (audited ${today}). Running in production at a pilot site in India.</p>
<h2>What it does</h2>
<ul>${GROUPS.map(([g, list]) => `<li><b>${esc(g)}</b>: ${list.filter((r) => r[3] !== 'planned').map((r) => esc(r[1])).join(', ') || 'planned'}</li>`).join('')}</ul>
<p>Per site, not per user: the whole crew can use it for one price. The core is free under the MIT licence.</p>
<ul><li><a href="/features-audit/">Feature audit</a> — every feature with its status</li>
<li><a href="/pricing/">Pricing</a> — free MIT core; plant plans from ₹1.5 L per site per year</li>
<li><a href="/deck/">Deck</a></li><li><a href="mailto:support@binihost.com">support@binihost.com</a></li></ul>
<noscript><p>The app needs JavaScript; the pages linked above do not.</p></noscript></div><!-- prerender:end -->`
const idxPath = join(root, 'index.html')
let idx = readFileSync(idxPath, 'utf8')
idx = idx.replace(/<div id="root">[\s\S]*?<\/div>\n(\s*<script>)/, `<div id="root">${summary}</div>\n$1`)
writeFileSync(idxPath, idx)

const out = (p, s) => { mkdirSync(dirname(join(root, 'public', p)), { recursive: true }); writeFileSync(join(root, 'public', p), s) }
out('pricing/index.html', pricing)
out('features-audit/index.html', audit)
out('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`)
// RFC 9116: how to report a vulnerability, readable without the repository
const expires = new Date(Date.now() + 180 * 864e5).toISOString().slice(0, 10)
out('.well-known/security.txt', `Contact: mailto:support@binihost.com\nExpires: ${expires}T00:00:00.000Z\nPreferred-Languages: en, bn, hi\nCanonical: ${SITE}/.well-known/security.txt\n`)
out('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/pricing/', '/features-audit/', '/deck/'].map((p) => `  <url><loc>${SITE}${p}</loc><lastmod>${today}</lastmod></url>`).join('\n')}\n</urlset>\n`)
writeFileSync(join(root, 'public/features-audit/counts.json'), JSON.stringify({ date: today, total: rows.length, ...count }, null, 2) + '\n')
console.log(`prerender: ${rows.length} features (${JSON.stringify(count)}) → pricing, features-audit, robots, sitemap, index summary`)
