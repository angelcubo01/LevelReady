'use client'

import { useEffect, useState } from 'react'
import { RefreshCw, ExternalLink } from 'lucide-react'
import { localModel, jobIds, jobs, type Catalogue, type Choices, type Job } from '../lib/catalogue'
import { api, message } from './client'
import { ratesUrl, tariff } from './model-prices'

export default function ModelSettings({ enabled, onSaved }: { enabled: boolean; onSaved: () => Promise<unknown> }) {
  const [data, setData] = useState<Catalogue>()
  const [draft, setDraft] = useState<Partial<Choices>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    void api<Catalogue>('models').then(result => { if (active) setData(result) })
      .catch(e => { if (active) setError(message(e)) })
    return () => { active = false }
  }, [])

  async function update(refresh: boolean) {
    setError(''); setNotice(''); setBusy(true)
    try {
      const result = await api<Catalogue>(refresh ? 'models/refresh' : 'models', 'POST', refresh ? {} : draft)
      setData(result)
      if (refresh) {
        setDraft(previous => Object.fromEntries(Object.entries(previous).filter(([role, id]) =>
          (role === 'synthesis' && result.localVoices && id === localModel) || result.cards.some(card => card.id === id && card.jobs.includes(role as Job)))))
        setNotice('Model list refreshed. Review the options before saving.')
      } else {
        setDraft({})
        setNotice('Model choices saved. New requests will use these models.')
        await onSaved()
      }
    } catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }
  const dirty = jobIds.some(role => draft[role] && draft[role] !== data?.choices[role])
  return <section className="surface usage-card model-settings">
    <div className="model-head"><h2>AI models</h2>
      <button className="btn btn-outline" type="button" disabled={!enabled || busy} onClick={() => void update(true)}>
        <RefreshCw size={16} className={busy ? 'spin' : ''}/>Refresh models</button></div>
    <p>{data?.refreshed
      ? data.cards.length + ' compatible models from your project · Checked ' + new Date(data.refreshed).toLocaleString('en-GB')
      : enabled ? 'Reference list. Refresh to check your OpenAI project for compatible models.' : 'Reference list. Save an API key to check which models your project can use.'}</p>
    <p>Standard USD rates per million tokens unless marked per minute. Prices come from OpenAI model pages. Models without verified capabilities are hidden.</p>
    {error && <p className="notice notice-error" role="alert">{error}</p>}
    {busy && <p role="status">Updating model settings…</p>}
    {data && <div className="model-grid">{jobIds.map(role => {
      const options = data.cards.filter(card => card.jobs.includes(role))
      const id = draft[role] ?? data.choices[role]
      const local = role === 'synthesis' && id === localModel
      const current = options.find(card => card.id === id)
      return <div key={role} className="model-field">
        <label htmlFor={'model-' + role}>{jobs[role]}</label>
        <select id={'model-' + role} value={local ? localModel : current?.id ?? ''} disabled={busy || (!options.length && role !== 'synthesis')}
          onChange={event => { setNotice(''); setDraft({ ...draft, [role]: event.target.value }) }}>
          {!current && !local && <option value="" disabled>{options.length ? 'Select a compatible model' : 'No compatible models found'}</option>}
          {role === 'synthesis' && <option value={localModel} disabled={!data.localVoices}>Kokoro · Local voices · $0</option>}
          {options.map(card => <option value={card.id} key={card.id}>{card.id}</option>)}
        </select>
        {role === 'synthesis' && !data.localVoices && <small>Run Enable local voices.cmd, then reload to unlock free speech synthesis.</small>}
        {local ? <div className="model-price">Runs on your CPU. Text, transcription, assessment and live calls still use the API.</div> : current ? <div className="model-price">{tariff(current, role).map(line => <span key={line}>{line}</span>)}
          <a target="_blank" rel="noreferrer" href={ratesUrl(current)}>Rates · {current.date} <ExternalLink size={12}/></a></div>
          : <small className="error-text">Current model {id} is outside this list. Check access before use.</small>}
      </div>
    })}</div>}
    <div className="inline-actions">
      <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={() => void update(false)}>Save models</button>
      <button type="button" className="text-button" disabled={!data || busy} onClick={() => {
        if (data) setDraft(Object.fromEntries(jobIds.filter(role => data.cards.some(card => card.id === data.defaults[role] && card.jobs.includes(role))).map(role => [role, data.defaults[role]])))
        setNotice('Compatible defaults selected. Save to apply.')
      }}>Use defaults</button>
      <a className="text-button" href="https://developers.openai.com/api/docs/pricing/" target="_blank" rel="noreferrer">OpenAI pricing <ExternalLink size={14}/></a>
    </div>
    {notice && <p role="status">{notice}</p>}
  </section>
}
