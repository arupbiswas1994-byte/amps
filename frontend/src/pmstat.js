// SPDX-License-Identifier: MIT
// PM compliance — one formula for both looks (the Legacy Maintenance page and
// dashboard chips, the Modern Maintenance page and Home). Moved out of
// LineDashboard unchanged; `pmOf(asset)` returns that asset's schedule row
// (/api/maintenance/schedule, keyed by line|code) or undefined.

export const SCHED_FREQS = ['Monthly', 'Quarterly', 'Half-Yearly', 'Yearly', '5-Yearly']
export const CRIT = [['A', 'Vital'], ['B', 'Important'], ['C', 'Tolerable']]

// assets that count: in active service (spares and decommissioned do not)
export const inService = (a) => a.status !== 'decommissioned' && a.status !== 'spare'

export function pmCompliance(list, pmOf) {
  // Routine (short-cycle) overdue is the actionable headline; the 5-Yearly
  // overhaul backlog is counted apart so it does not swamp the number the PCEE
  // acts on. Un-scheduled assets (no plan, no logged maintenance) are their own bucket.
  const b = { ok: 0, due_soon: 0, grace: 0, overdue: 0, long_overdue: 0, none: 0 }
  list.forEach((a) => { b[pmOf(a)?.state || 'none'] += 1 })
  // routine overdue split into "never serviced" (has a plan but no first PM yet —
  // an onboarding backlog) and genuinely "lapsed" (was serviced, fell behind)
  const never = list.filter((a) => pmOf(a)?.never_done).length
  const lapsed = b.overdue - never
  const scheduled = list.length - b.none
  // compliance measured over assets already in the maintenance cycle (serviced at least once)
  const inCycle = scheduled - never
  // "compliant" = not lapsed: on schedule, due soon, or records awaited (lapsed
  // ≤30d on a Monthly+ cycle, agency record not yet checked)
  const compliant = b.ok + b.due_soon + b.grace
  const pct = inCycle > 0 ? Math.round((compliant / inCycle) * 100) : (scheduled ? 100 : 0)
  // stacked bar segments (best → worst); never-serviced and unscheduled are
  // neutral onboarding backlog, not breakdowns
  const segs = [
    ['ok', 'On schedule', b.ok, 'seg-ok'], ['due_soon', 'Due soon', b.due_soon, 'seg-due'],
    ['grace', 'Records awaited', b.grace, 'seg-grace'], ['overdue', 'Overdue', lapsed, 'seg-od'],
    ['never', 'Awaiting 1st service', never, 'seg-never'], ['long_overdue', '5-Yearly due', b.long_overdue, 'seg-long'],
    ['none', 'Unscheduled', b.none, 'seg-none'],
  ].filter(([, , n]) => n > 0)
  return { n: list.length, bucket: b, never, lapsed, scheduled, inCycle, compliant, pct,
    cls: pct >= 90 ? 'good' : pct >= 70 ? 'warn' : 'bad', segs }
}

// the same figures per criticality A/B/C; under 10 assets in cycle a % is noise
// (C: 1 in cycle → "0%") so `na` asks the view to show a dash
export const pmByCrit = (list, pmOf) => CRIT.map(([k, label]) => {
  const r = pmCompliance(list.filter((a) => a.criticality === k), pmOf)
  return { ...r, k, label, ok: r.compliant, inC: r.inCycle, od: r.lapsed, na: r.inCycle < 10 }
}).filter((r) => r.n > 0)

// PM-state order for the Maintenance asset list: what needs doing first
export const PM_ORDER = { overdue: 0, long_overdue: 1, grace: 2, due_soon: 3, ok: 4, none: 5 }

// schedule / open-failure maps are keyed line|code (codes repeat across lines)
export const assetKey = (a) => `${a.line || ''}|${a.code}`
