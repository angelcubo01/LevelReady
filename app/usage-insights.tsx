'use client'

import { useStudentText } from './student-language'

import { useEffect, useState } from 'react'
import type { adminInsights } from '../lib/multiacademy/insights'
import { eur, PAPERS, type Paper } from '../lib/exam'
import { api, message } from './client'
import { ago } from './admin-ui'

type Insights = ReturnType<typeof adminInsights>
type Column = { label: string; title: string; value: number }

const euro = (micros: number) => eur(micros / 1_000_000)
const plural = (count: number, word: string) => count + ' ' + word + (count === 1 ? '' : 's')
const roles: Record<string, string> = { SUPER_ADMIN: 'Platform administrator', ACADEMY_ADMIN: 'Academy administrator', TEACHER: 'Teacher', STUDENT: 'Student' }

/** Round the top of a scale up to a clean number so the gridlines land on round values. */
function ceiling(value: number) {
  if (value <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(value))
  return Math.ceil(value / magnitude) * magnitude
}

/** Vertical bars on one shared axis. Each column has a full-height hit area with its own tooltip. */
function Columns({ items, format, label }: { items: Column[]; format: (value: number) => string; label: string }) {
  const width = 640
  const height = 200
  const left = 52
  const top = 8
  const bottom = 26
  const plot = height - top - bottom
  const max = ceiling(Math.max(0, ...items.map(item => item.value)))
  const band = (width - left) / Math.max(items.length, 1)
  const bar = Math.max(4, band * 0.6)
  return <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="insight-svg">
    {[0, 1, 2, 3, 4].map(step => {
      const y = top + plot - (plot * step) / 4
      return <g key={step}>
        <line x1={left} x2={width} y1={y} y2={y} className="insight-grid" />
        <text x={left - 8} y={y + 4} textAnchor="end" className="insight-tick">{format((max * step) / 4)}</text>
      </g>
    })}
    {items.map((item, index) => {
      const x = left + index * band
      const h = (plot * item.value) / max
      return <g key={index}>
        <rect x={x + (band - bar) / 2} y={top + plot - h} width={bar} height={h} rx={3} className="insight-bar" />
        <rect x={x} y={top} width={band} height={plot} className="insight-hit"><title>{item.title}</title></rect>
        {item.label && <text x={x + band / 2} y={height - 7} textAnchor="middle" className="insight-tick">{item.label}</text>}
      </g>
    })}
  </svg>
}

/** Horizontal bars for categories. The value is written beside each bar, so nothing depends on colour. */
function Bars({ rows, format }: { rows: { label: string; value: number }[]; format: (value: number) => string }) {
  const max = Math.max(1, ...rows.map(row => row.value))
  return <ul className="insight-bars">{rows.map(row => <li key={row.label}>
    <span className="insight-bar-label">{row.label}</span>
    <span className="insight-track"><span className="insight-fill" style={{ width: (row.value / max) * 100 + '%' }} /></span>
    <strong>{format(row.value)}</strong>
  </li>)}</ul>
}

export default function UsageInsights({ academyId }: { academyId?: string }) {
  const { t } = useStudentText()
  const [data, setData] = useState<Insights>()
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [month, setMonth] = useState<string>()

  async function load(next?: string) {
    setBusy(true)
    setProblem('')
    const params = new URLSearchParams()
    if (next) params.set('month', next)
    if (academyId) params.set('academy', academyId)
    try { setData(await api<Insights>('insights' + (params.size ? '?' + params : ''))) }
    catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  useEffect(() => { void load(month) }, [academyId, month])

  if (!data) return <section className="surface demo-panel insights" aria-busy={!problem}>
    {problem ? <p className="notice notice-error" role="alert">{t(problem)}</p> : <p>{t("Loading usage…")}</p>}
  </section>

  const { totals, elapsed, days, byKind, byPaper, people, academies, scope } = data
  const shown = days.slice(0, elapsed)
  const activeCount = totals.activeUsers || 1
  const search = query.trim().toLowerCase()
  const visible = people.filter(person => !search || (person.name + ' ' + person.email + ' ' + person.academy).toLowerCase().includes(search))
  const maxAttempts = Math.max(1, ...people.map(person => person.attempts))
  const tiles = [
    { label: 'Active accounts', value: String(totals.activeUsers), note: String(totals.neverSignedIn) + ' ' + t("never signed in") },
    { label: 'Signed in, last 7 days', value: String(totals.signedIn7d), note: Math.round((totals.signedIn7d / activeCount) * 100) + t("% of active accounts") },
    { label: 'Learners practising', value: String(totals.learners), note: 'with at least one attempt this month' },
    { label: 'Attempts', value: String(totals.attempts), note: totals.exams + ' ' + t('Full exams') + ' ' + t("generated") },
    { label: 'Spend this month', value: euro(totals.spendMicros), note: totals.budgetMicros ? t("of") + ' ' + euro(totals.budgetMicros) + ' ' + t("budget") : t("No budget set") },
  ]

  return <div className="insights">
    <section className="surface demo-panel">
      <div className="insight-head">
        <div><h2>{t("Usage")}</h2><p className="insight-note">{scope === 'platform' ? t("All academies") : t("Your academy")}{t(". Days are counted in Madrid time, the same as billing.")}</p></div>
        <label className="insight-month">{t("Month")} <input type="month" value={data.month} disabled={busy} onChange={event => event.target.value && setMonth(event.target.value)} /></label>
      </div>
      {problem && <p className="notice notice-error" role="alert">{t(problem)}</p>}
      <div className="insight-kpis">{tiles.map(tile => <div className="insight-kpi" key={tile.label}>
        <span>{t(tile.label)}</span><strong>{tile.value}</strong><small>{t(tile.note)}</small>
      </div>)}</div>
    </section>

    {elapsed === 0
      ? <section className="surface demo-panel"><p>{t("This month has not started yet.")}</p></section>
      : <div className="insight-charts">
        <section className="surface demo-panel insight-chart insight-wide">
          <h3>{t("Attempts per day")}</h3>
          <p>{t("Each bar is one day. Hover a day for its attempts and learners.")}</p>
          <Columns label="Attempts per day" format={value => String(Math.round(value))} items={shown.map((day, index) => ({
            label: index === 0 || (index + 1) % 5 === 0 ? String(index + 1) : '',
            title: day.date + ': ' + plural(day.attempts, 'attempt') + ' · ' + plural(day.learners, 'learner'),
            value: day.attempts,
          }))} />
        </section>
        <section className="surface demo-panel insight-chart insight-wide">
          <h3>{t("Spend per day")}</h3>
          <p>{t("Tracked AI usage and recorded expenses, by the day they happened.")}</p>
          <Columns label="Spend per day" format={value => eur(value)} items={shown.map((day, index) => ({
            label: index === 0 || (index + 1) % 5 === 0 ? String(index + 1) : '',
            title: day.date + ': ' + euro(day.spendMicros),
            value: day.spendMicros / 1_000_000,
          }))} />
        </section>
        <section className="surface demo-panel insight-chart">
          <h3>{t("Attempts by paper")}</h3>
          <p>{t("Which parts learners are practising.")}</p>
          <Bars format={value => String(value)} rows={byPaper.map(item => ({ label: PAPERS[item.paper as Paper].label, value: item.attempts }))} />
        </section>
        <section className="surface demo-panel insight-chart">
          <h3>{t("Spend by type")}</h3>
          <p>{t("What the money went on this month. Smaller types are grouped into Other.")}</p>
          {byKind.length
            ? <Bars format={euro} rows={byKind.map(item => ({ label: item.kind, value: item.micros }))} />
            : <p>{t("No spend recorded this month.")}</p>}
        </section>
        {scope === 'platform' && <section className="surface demo-panel insight-chart">
          <h3>{t("Spend by academy")}</h3>
          <p>{t("Recorded spend this month, with each academy’s budget beside it.")}</p>
          {academies.length
            ? <Bars format={euro} rows={academies.map(item => ({ label: item.name + ' (of ' + euro(item.budgetMicros) + ')', value: item.usedMicros }))} />
            : <p>{t("No academies yet.")}</p>}
        </section>}
      </div>}

    <section className="surface demo-panel">
      <h2>{t("People")}</h2>
      <p className="insight-note">{t("Sorted by attempts this month. Last sign-in is when each person last signed in.")}</p>
      <div className="insight-search"><label>{t("Search")}<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t("Name, email or academy")} /></label></div>
      <div className="demo-table-scroll"><table className="demo-table insight-table">
        <thead><tr>
          <th scope="col">{t("Person")}</th>
          {scope === 'platform' && <th scope="col">{t("Academy")}</th>}
          <th scope="col">{t("Role")}</th><th scope="col">{t("Status")}</th><th scope="col">{t("Last sign-in")}</th>
          <th scope="col">{t("Attempts")}</th><th scope="col">{t("Full exams")}</th><th scope="col">{t("Spend")}</th>
        </tr></thead>
        <tbody>{visible.map(person => <tr key={person.id}>
          <td data-label={t("Person")}>{person.name}<br /><small>{person.email}</small></td>
          {scope === 'platform' && <td data-label={t("Academy")}>{person.academy}</td>}
          <td data-label={t("Role")}>{t(roles[person.role] ?? person.role)}</td>
          <td data-label={t("Status")}>{person.active ? t("Active") : t("Inactive")}</td>
          <td data-label={t("Last sign-in")}>{ago(person.lastLoginAt, t)}</td>
          <td data-label={t("Attempts")}><span className="insight-mini" style={{ width: Math.max(2, (person.attempts / maxAttempts) * 72) + 'px' }} aria-hidden="true" />{person.attempts}</td>
          <td data-label={t("Full exams")}>{person.exams}</td>
          <td data-label={t("Spend")}>{euro(person.spendMicros)}</td>
        </tr>)}</tbody>
      </table></div>
      {!visible.length && <p className="insight-note">{t("No one matches this search.")}</p>}
    </section>
  </div>
}
