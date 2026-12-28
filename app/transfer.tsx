'use client'

import { useState, type FormEvent } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, FileLock2, KeyRound, LockKeyhole, ShieldCheck, LoaderCircle } from 'lucide-react'
import { PAPERS, PAPER_IDS, type Run } from '../lib/exam'
import { message } from './client'

type Result = {
  added: number; skipped: number; assets: number; keyImported: boolean; installVoices: boolean
  browser?: { theme: 'light' | 'dark' | null; speed: number }; phases: Record<string, number>
}

function label(run: Run) {
  const { paper, part } = run.scope
  const name = !paper ? 'Full exam' : PAPERS[paper].short + (part ? ' · Part ' + part : '')
  const date = new Date(run.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
  return name + ' · ' + (run.source === 'demo' ? 'Demo' : 'AI') + ' #' + run.materialNumber + ' · ' + date
}

function browserPreferences() {
  const phases: Record<string, number> = {}
  let theme = null, speed = 1
  try {
    theme = localStorage.getItem('b2-theme')
    speed = Number(sessionStorage.getItem('b2-practice-speed')) || 1
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!
      if (/^b2-speaking-[0-9a-f-]{36}$/.test(key)) phases[key.slice(-36)] = Number(localStorage.getItem(key)) || 0
    }
  } catch {}
  return { phases, browser: { theme, speed } }
}

function applyBrowser(result: Result) {
  for (const [id, phase] of Object.entries(result.phases)) localStorage.setItem('b2-speaking-' + id, String(phase))
  if (!result.browser) return
  const { theme, speed } = result.browser
  if (theme) {
    localStorage.setItem('b2-theme', theme)
    document.documentElement.dataset.theme = theme
  } else {
    localStorage.removeItem('b2-theme')
    delete document.documentElement.dataset.theme
  }
  sessionStorage.setItem('b2-practice-speed', String(speed))
  window.dispatchEvent(new StorageEvent('storage', { key: 'b2-theme', newValue: theme }))
}

async function checked(response: Response) {
  if (!response.ok) {
    const problem = await response.json().catch(() => undefined)
    throw new Error(problem?.error || 'Transfer interrupted. Please try again.')
  }
  return response
}

export default function Transfer({ runs, initial, hasKey, onRestore }: {
  runs: Run[]; initial?: string; hasKey: boolean; onRestore: () => Promise<unknown>
}) {
  const [importing, setImporting] = useState(false)
  const [target, setTarget] = useState(initial || 'all')
  const [subset, setSubset] = useState('')
  const [settings, setSettings] = useState(!initial)
  const [includeKey, setIncludeKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const selected = runs.find(item => item.id === target)

  function switchMode(value: boolean) {
    if (busy || value === importing) return
    setImporting(value); setIncludeKey(false); setSettings(!value && !selected)
    setNotice(''); setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const password = String(fields.get('password'))
    setError(''); setNotice('')
    if (password.trim().length < 12) { setError('Use at least 12 characters for the transfer password.'); return }
    if (!importing && password !== fields.get('confirm')) { setError('The passwords do not match.'); return }
    setBusy(true)
    try {
      const options = { password, settings, key: includeKey }
      if (!importing) {
        const [paper, part] = subset.split('/')
        const response = await checked(await fetch('/api/transfer/export', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...options, ...browserPreferences(), target, paper: paper || undefined, part: part ? Number(part) : undefined }),
        }))
        const blob = await response.blob()
        if (!blob.size) throw new Error('Empty download. Try exporting again.')
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = 'LevelReady-' + (selected ? (selected.scope.mode === 'exam' ? 'Exam-' : 'Practice-') + selected.materialNumber : target) + '-' + new Date().toISOString().slice(0, 10) + '.b2ready'
        document.body.append(link); link.click(); link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
        setNotice('Encrypted file prepared. Keep your password separate from the download.')
      } else {
        const file = fields.get('backup')
        if (!(file instanceof File) || !file.size) throw new Error('Choose a LevelReady file first.')
        const response = await checked(await fetch('/api/transfer/import', {
          method: 'POST',
          body: new Blob([JSON.stringify(options) + '\n', file], { type: 'application/octet-stream' }),
        }))
        const result: Result = await response.json()
        let info = 'Imported ' + result.added + ' saved items and ' + result.assets + ' media files. ' + result.skipped + ' existing items skipped.'
        if (result.browser) info += ' Preferences restored.'
        if (result.keyImported) info += ' API key restored.'
        if (result.installVoices) info += ' Run Enable local voices.cmd to generate new Kokoro recordings on this PC.'
        if (includeKey && !result.keyImported) info += ' The file contained no API key.'
        try { applyBrowser(result) } catch { info += ' The browser blocked local preferences.' }
        setNotice(info)
        await onRestore()
      }
      form.reset()
      setIncludeKey(false)
    } catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }

  return <div className="transfer-grid">
    <section className="surface transfer-panel">
      <div className="voice-modes" role="group" aria-label="Transfer direction">
        <button disabled={busy} aria-pressed={!importing} onClick={() => switchMode(false)}><ArrowDownToLine size={17}/>Export</button>
        <button disabled={busy} aria-pressed={importing} onClick={() => switchMode(true)}><ArrowUpFromLine size={17}/>Import</button>
      </div>
      <form key={String(importing)} onSubmit={submit}>
        <fieldset disabled={busy}>
          {importing ? <label className="transfer-field">Encrypted file<input type="file" name="backup" accept=".levelready,.b2ready" required/></label> : <>
            <label className="transfer-field">What to export
              <select value={target} onChange={event => {
                const id = event.target.value
                setTarget(id); setSubset(''); setSettings(id === 'all' || id === 'settings'); setIncludeKey(false); setNotice('')
              }}>
                <option value="all">Entire library · {runs.length} saved items</option>
                <option value="settings">Settings only</option>
                {runs.map(item => <option key={item.id} value={item.id}>{label(item)}</option>)}
              </select>
            </label>
            {selected && !selected.scope.part && <label className="transfer-field">Material
              <select value={subset} onChange={event => setSubset(event.target.value)}>
                <option value="">Entire item with progress</option>
                {PAPER_IDS.filter(p => !selected.scope.paper || p === selected.scope.paper).map(p =>
                  <optgroup key={p} label={PAPERS[p].label}>
                    {!selected.scope.paper && <option value={p}>{PAPERS[p].short} · Whole paper</option>}
                    {PAPERS[p].parts.map((name, i) => <option key={name} value={p + '/' + (i + 1)}>Part {i + 1} · {name}</option>)}
                  </optgroup>)}
              </select>
            </label>}
          </>}
          <label className="transfer-check"><input type="checkbox" checked={settings} disabled={!importing && target === 'settings'} onChange={e => setSettings(e.target.checked)}/>
            <span>{importing ? 'Replace preferences from file' : 'Include preferences'}<small>Models, budget, usage history, theme and listening speed</small></span>
          </label>
          <label className="transfer-check"><input type="checkbox" checked={includeKey} disabled={!importing && !hasKey} onChange={e => setIncludeKey(e.target.checked)}/>
            <span>{importing ? 'Restore API key from file' : 'Include my OpenAI API key'}<small>{importing ? 'Replaces the saved key only if the file contains one.' : hasKey ? 'Anyone with the file and password can use your key.' : 'No API key configured on this computer.'}</small></span>
          </label>
          <label className="transfer-field">Transfer password<input type="password" autoComplete={importing ? 'current-password' : 'new-password'} name="password" minLength={12} maxLength={256} placeholder="At least 12 characters" required/></label>
          {!importing && <label className="transfer-field">Confirm password<input type="password" name="confirm" autoComplete="new-password" maxLength={256} required/></label>}
          <button type="submit" className="btn btn-primary wide">
            {busy ? <LoaderCircle size={18} className="spin"/> : <LockKeyhole size={17}/>}
            {busy ? importing ? 'Checking and importing…' : 'Preparing file…' : importing ? 'Import backup' : 'Export encrypted file'}
          </button>
        </fieldset>
      </form>
      {error && <div role="alert" className="notice notice-error">{error}</div>}
      {notice && <div role="status" className="notice"><ShieldCheck size={18}/>{notice}</div>}
    </section>
    <aside className="surface transfer-guide">
      <span className="paper-icon reading"><FileLock2 size={22}/></span>
      <h2>{importing ? 'Restore on this PC' : 'One portable file'}</h2>
      <p>{importing ? 'Select your .levelready file and enter the password you used when exporting. Existing items with the same ID are skipped.' :
        target === 'settings' ? 'Move your preferences without copying any exam material.' :
        subset ? 'This paper or exercise opens as new practice with its original recordings and images. Your attempts stay on this PC.' :
        'Includes questions, answers, reports, listening audio, photographs, speaking recordings and transcripts.'}</p>
      <p>{importing ? 'Choose whether to restore preferences and the API key. Both options are off by default.' : 'On the other PC, open LevelReady → Transfer → Import. No exam regeneration is needed.'}</p>
      <p>Timed attempts keep their original deadlines.</p>
      <div className="transfer-note"><KeyRound size={18}/>Keep this password safe. LevelReady cannot recover it.</div>
    </aside>
  </div>
}
