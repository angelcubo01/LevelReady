'use client'

import { useEffect, useState } from 'react'
import { KeyRound, RefreshCw } from 'lucide-react'
import { api, message } from './client'
import { Opt, Req } from './admin-ui'

type Status = { key: { lastFour: string; updatedAt: string } | null; creditUsd: number | null; since: string | null }
type Live = {
  from: string; spendUsd: number; remainingUsd: number | null; creditUsd: number | null
  days: { date: string; usd: number }[]; lineItems: { item: string; usd: number }[]; checkedAt: string
}
const usd = (value: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value)

/** OpenAI organisation billing: the Admin key, the credit that was loaded, and the real spend from OpenAI. */
export default function AdminBilling() {
  const [status, setStatus] = useState<Status>()
  const [live, setLive] = useState<Live>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    void api<Status>('openai-billing').then(setStatus).catch(error => setProblem(message(error)))
  }, [])

  async function send(input: object, text: string) {
    setBusy(true); setProblem(''); setNotice('')
    try { setStatus(await api<Status>('openai-billing', 'POST', input)); setLive(undefined); setNotice(text) }
    catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  async function check() {
    setBusy(true); setProblem(''); setNotice('')
    try {
      const result = await api<Status & { live: Live }>('openai-billing?live=1')
      setStatus(result); setLive(result.live)
    } catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  if (!status) return <section className="surface demo-panel">{problem ? <p className="notice notice-error" role="alert">{problem}</p> : <p>Loading billing…</p>}</section>
  const max = Math.max(0.01, ...(live?.days.map(day => day.usd) ?? []))

  return <div className="insights">
    <section className="surface demo-panel">
      <h2>OpenAI credit</h2>
      <p className="insight-note">OpenAI has no API for the remaining credit, so record the credit you loaded. The balance is that credit minus the real spend OpenAI reports since that date. Amounts are in US dollars, as OpenAI bills.</p>
      {problem && <p className="notice notice-error" role="alert">{problem}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {live && <div className="insight-kpis">
        <div className="insight-kpi"><span>Real spend since {live.from}</span><strong>{usd(live.spendUsd)}</strong><small>From the OpenAI Costs API</small></div>
        <div className="insight-kpi"><span>Credit loaded</span><strong>{live.creditUsd === null ? '—' : usd(live.creditUsd)}</strong><small>{live.creditUsd === null ? 'Record it below' : 'Entered by you'}</small></div>
        <div className="insight-kpi"><span>Estimated remaining</span><strong>{live.remainingUsd === null ? '—' : usd(live.remainingUsd)}</strong><small>Credit minus real spend</small></div>
      </div>}
      <div className="demo-actions">
        <button className="btn btn-primary" type="button" disabled={busy || !status.key} onClick={() => void check()}>
          <RefreshCw size={16} className={busy ? 'spin' : ''} />Check real spend</button>
        {live && <small className="form-hint">Checked {new Date(live.checkedAt).toLocaleString('en-GB')}</small>}
      </div>
      {!status.key && <p className="form-hint">Add the Admin key below to read real spend.</p>}
    </section>

    {live && live.days.length > 0 && <div className="insight-charts">
      <section className="surface demo-panel insight-chart">
        <h3>Real spend per day</h3>
        <ul className="insight-bars">{live.days.map(day => <li key={day.date}>
          <span className="insight-bar-label">{day.date}</span>
          <span className="insight-track"><span className="insight-fill" style={{ width: (day.usd / max) * 100 + '%' }} /></span>
          <strong>{usd(day.usd)}</strong>
        </li>)}</ul>
      </section>
      <section className="surface demo-panel insight-chart">
        <h3>Real spend by item</h3>
        <ul className="insight-bars">{live.lineItems.map(item => <li key={item.item}>
          <span className="insight-bar-label">{item.item}</span>
          <span className="insight-track"><span className="insight-fill" style={{ width: (item.usd / Math.max(0.01, live.lineItems[0].usd)) * 100 + '%' }} /></span>
          <strong>{usd(item.usd)}</strong>
        </li>)}</ul>
      </section>
    </div>}

    <section className="surface demo-panel">
      <h2>Credit loaded</h2>
      <form className="demo-form" onSubmit={event => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const raw = String(form.get('credit') ?? '').trim()
        void send({ action: 'credit', creditUsd: raw === '' ? null : Number(raw), since: raw === '' ? null : form.get('since') }, raw === '' ? 'Credit cleared.' : 'Credit saved.')
      }}>
        <div className="demo-two-columns">
          <label><span className="field-label">Credit (USD)<Opt /></span>
            <input name="credit" type="number" min={0} max={10_000_000} step="0.01" defaultValue={status.creditUsd ?? ''} placeholder="Leave empty to clear" /></label>
          <label><span className="field-label">Loaded on<Req /></span>
            <input name="since" type="date" required defaultValue={status.since ?? new Date().toISOString().slice(0, 10)} /></label>
        </div>
        <p className="form-hint">Spend from this date onwards is subtracted. When you top up, enter the new total and the top-up date.</p>
        <button className="btn btn-outline" type="submit" disabled={busy}>Save credit</button>
      </form>
    </section>

    <section className="surface demo-panel">
      <h2><KeyRound size={18} /> OpenAI Admin key</h2>
      <p>{status.key ? `••••${status.key.lastFour} · Updated ${new Date(status.key.updatedAt).toLocaleDateString('en-GB')}` : 'No Admin key saved.'}</p>
      <p className="insight-note">Only used to read billing data. It is encrypted on this computer and never shown again. Create it in the OpenAI organisation settings under Admin keys; it starts with sk-admin-.</p>
      <form className="demo-form" onSubmit={event => {
        event.preventDefault()
        const form = event.currentTarget
        const key = String(new FormData(form).get('key') ?? '')
        void send({ action: 'key', key }, 'Admin key saved.').then(() => form.reset())
      }}>
        <label><span className="field-label">{status.key ? 'Replacement Admin key' : 'Admin key'}<Req /></span>
          <input name="key" type="password" required minLength={19} maxLength={600} placeholder="sk-admin-…" autoComplete="off" spellCheck={false} /></label>
        <div className="demo-actions">
          <button className="btn btn-primary" type="submit" disabled={busy}>Save key</button>
          {status.key && <button className="btn btn-outline" type="button" disabled={busy} onClick={() => {
            if (window.confirm('Remove the OpenAI Admin key?')) void send({ action: 'key', key: null }, 'Admin key removed.')
          }}>Remove key</button>}
        </div>
      </form>
    </section>
  </div>
}
