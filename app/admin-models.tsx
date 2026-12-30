'use client'

import { useStudentText } from './student-language'

import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { jobIds, jobs, localModel, type Job, type ModelCard } from '../lib/catalogue'
import { api, message } from './client'
import { ratesUrl, tariff } from './model-prices'

type Overrides = Partial<Record<Job, string>>
export type AdminModels = {
  jobs: typeof jobs; defaults: Record<Job, string>; localVoices: boolean; cards: ModelCard[]
  refreshed: string | null
  platform: Record<Job, string>
  academies: { id: string; name: string; overrides: Overrides }[]
}
type Refresh = AdminModels & { added: string[] }

/**
 * Chooses the model for each task. With `academyId` set it edits that academy's overrides;
 * without it, the platform-wide defaults that every academy inherits.
 */
export default function AdminModels({ academyId, academyName }: { academyId?: string; academyName?: string }) {
  const { t } = useStudentText()
  const [data, setData] = useState<AdminModels>()
  const [draft, setDraft] = useState<Partial<Record<Job, string | null>>>({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [added, setAdded] = useState<string[]>([])

  async function load() {
    setProblem('')
    try { setData(await api<AdminModels>('admin-models')) }
    catch (error) { setProblem(message(error)) }
  }
  useEffect(() => { void load() }, [])

  const overrides: Overrides = data?.academies.find(item => item.id === academyId)?.overrides ?? {}
  const scope = academyId ? t("Academy") : t("Platform")
  // The value the select shows. In an academy, '' means "follow the platform default".
  const current = (role: Job): string => {
    if (role in draft) return draft[role] ?? (academyId ? '' : data?.platform[role] ?? '')
    if (academyId) return overrides[role] ?? ''
    return data?.platform[role] ?? ''
  }
  const inherits = (role: Job) => Boolean(academyId) && current(role) === ''
  const dirty = Object.keys(draft).length > 0

  async function save() {
    setBusy(true); setProblem(''); setNotice('')
    try {
      const changes = Object.fromEntries(Object.entries(draft).map(([role, id]) => [role, id ?? null]))
      setData(await api<AdminModels>('admin-models', 'POST', { action: 'save', academyId: academyId ?? null, changes }))
      setDraft({})
      setNotice(academyId ? t("Models saved for") + ' ' + academyName + '.' : t("Platform models saved. Academies without their own choice use these."))
    } catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  async function refresh() {
    if (!academyId) return
    setBusy(true); setProblem(''); setNotice(''); setAdded([])
    try {
      const result = await api<Refresh>('admin-models', 'POST', { action: 'refresh', academyId })
      const { added: fresh, ...next } = result
      setData(next)
      setAdded(fresh)
      setNotice(fresh.length
        ? fresh.length + ' ' + t("new model") + (fresh.length === 1 ? '' : 's') + ' ' + t("found and added to the list.")
        : t("Model list refreshed. No new models since the last check."))
    } catch (error) { setProblem(message(error)) }
    finally { setBusy(false) }
  }

  if (!data) return <section className="surface demo-panel">{problem ? <p className="notice notice-error" role="alert">{t(problem)}</p> : <p>{t("Loading models…")}</p>}</section>

  return <section className="surface demo-panel">
    <div className="insight-head">
      <div>
        <h2>{t("AI models ·")} {scope}</h2>
        <p className="insight-note">{academyId
          ? t("Leave a task on “Platform default” to follow the platform choice. Only tasks you change here apply to this academy.")
          : t("Applies to every academy that has not chosen its own model for a task.")}</p>
      </div>
      {academyId && <button className="btn btn-outline" type="button" disabled={busy} onClick={() => void refresh()}>
        <RefreshCw size={16} className={busy ? 'spin' : ''} />{t("Refresh model list")}</button>}
    </div>
    <p className="insight-note">{data.refreshed
      ? data.cards.length + ' ' + t("compatible models · Checked") + ' ' + new Date(data.refreshed).toLocaleString('en-GB')
      : t("Reference list. Refresh to check the project for compatible models.")}</p>
    {problem && <p className="notice notice-error" role="alert">{t(problem)}</p>}
    {notice && <p className="notice" role="status">{t(notice)}</p>}
    {added.length > 0 && <div className="notice" role="status">{t("New:")} {added.join(', ')}</div>}
    <div className="model-grid">{jobIds.map(role => {
      const options = data.cards.filter(card => card.jobs.includes(role))
      const value = current(role)
      // Price the model that will actually run: the academy's choice, or the platform default it inherits.
      const effective = value || data.platform[role]
      const card = data.cards.find(item => item.id === effective)
      const isNew = (id: string) => added.includes(id)
      return <div className="model-field" key={role}>
        <label htmlFor={'admin-model-' + role}>{t(jobs[role])}{inherits(role) && <small className="opt"> {t("· platform default")}</small>}</label>
        <select id={'admin-model-' + role} value={value} disabled={busy}
          onChange={event => setDraft({ ...draft, [role]: event.target.value === '' ? null : event.target.value })}>
          {academyId && <option value="">{t("Platform default (")}{data.platform[role]})</option>}
          {!academyId && !value && <option value="" disabled>{t("Select a model")}</option>}
          {role === 'synthesis' && <option value={localModel} disabled={!data.localVoices}>{t("Kokoro · Local voices · $0")}</option>}
          {value && value !== localModel && !options.some(item => item.id === value) && <option value={value}>{value} {t("(not in list)")}</option>}
          {options.map(item => <option key={item.id} value={item.id}>{item.id}{isNew(item.id) ? ' ' + t("· new") : ''}</option>)}
        </select>
        {role === 'synthesis' && effective === localModel
          ? <div className="model-price">{t("Runs on your CPU. Text, transcription, assessment and live calls still use the API.")}</div>
          : card ? <div className="model-price">{tariff(card, role).map(line => <span key={line}>{line}</span>)}
            <a target="_blank" rel="noreferrer" href={ratesUrl(card)}>{t("Rates ·")} {card.date}</a></div>
          : <small className="error-text">{t("Model")} {effective} {t("is outside this list. Check access before use.")}</small>}
      </div>
    })}</div>
    <div className="inline-actions">
      <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={() => void save()}>{t("Save models")}</button>
      {academyId && <button type="button" className="text-button" disabled={busy} onClick={() => {
        setDraft(Object.fromEntries(jobIds.map(role => [role, null])))
        setNotice('All tasks set to the platform default. Save to apply.')
      }}>{t("Use platform defaults")}</button>}
    </div>
  </section>
}
