'use client'

import { useState, type FormEvent } from 'react'
import { api, message } from './client'

export default function WorkspaceAccount({ mode, email, workspaceName = 'Personal Workspace' }: {
  mode: 'login' | 'temporary' | 'account'
  email?: string
  workspaceName?: string
}) {
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState('')
  const [help, setHelp] = useState(false)

  async function send(action: string, input: object = {}) {
    setError('')
    setBusy(true)
    try {
      await api('workspace-session/' + action, 'POST', input)
      window.location.reload()
    } catch (problem) {
      setError(message(problem))
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (mode === 'login') {
      void send('sign-in', { email: form.get('email'), password: form.get('password'), remember: form.has('remember') })
    } else {
      void send('change-password', { currentPassword: form.get('password'), newPassword: form.get('newPassword') })
    }
  }

  return <section className="surface workspace-account">
    {mode !== 'account' && <img src="/levelready.svg" width={52} height={52} alt="LevelReady" />}
    <div>
      <h1>{mode === 'login' ? 'Sign in' : mode === 'temporary' ? 'Change your temporary password' : 'My Account'}</h1>
      <p>{workspaceName}{email ? ' · ' + email : ''}</p>
    </div>
    {error && <p className="notice notice-error" role="alert">{error}</p>}
    <form onSubmit={submit} className="workspace-account">
      {mode === 'login' && <label>Email<input name="email" type="email" autoComplete="username" required maxLength={254} /></label>}
      <label>{mode === 'login' ? 'Password' : 'Current password'}<input name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required maxLength={1024} /></label>
      {mode !== 'login' && <label>New password<input name="newPassword" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={8} maxLength={1024} /></label>}
      <div className="workspace-account-options">
        <button type="button" className="text-button" onClick={() => setVisible(!visible)}>{visible ? 'Hide password' : 'Show password'}</button>
        {mode === 'login' && <label><input name="remember" type="checkbox" /> Remember me</label>}
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Change password'}</button>
    </form>
    {mode === 'login'
      ? <button className="text-button" onClick={() => setHelp(!help)} aria-expanded={help}>Forgot password?</button>
      : <button className="text-button" disabled={busy} onClick={() => void send('sign-out')}>Sign out</button>}
    {help && <p>Ask this installation’s administrator to reset your password.</p>}
  </section>
}
