'use client'

import { useState, type FormEvent } from 'react'
import { api, message } from './client'
import { StudentLanguage, useStudentText } from './student-language'
import type { StudentLocale } from '../lib/student-locale'

export function SignIn(props: { mode: 'login' | 'temporary'; email?: string; workspaceName?: string }) {
  const [locale, setLocale] = useState<StudentLocale>('es')
  return <StudentLanguage locale={locale}>
    <select className="login-language" value={locale} aria-label={locale === 'es' ? 'Idioma' : 'Language'}
      onChange={event => setLocale(event.target.value as StudentLocale)}>
      <option value="es">Español</option><option value="en">English</option>
    </select>
    <WorkspaceAccount {...props}/>
  </StudentLanguage>
}

export default function WorkspaceAccount({ mode, email, workspaceName = 'Personal Workspace', studentLocale }: {
  mode: 'login' | 'temporary' | 'account'
  email?: string
  workspaceName?: string
  studentLocale?: StudentLocale
}) {
  const { t } = useStudentText()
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

  if (mode !== 'account') {
    const login = mode === 'login'
    return <div className="auth-shell">
      <aside className="auth-brand" aria-hidden="true">
        <div className="auth-brand-top">
          <img src="/levelready.svg" width={44} height={44} alt="" />
          <span>LevelReady</span>
        </div>
        <div className="auth-brand-copy">
          <h2>{t('Exam preparation, measured.')}</h2>
          <p>{t('Mock exams, practice by part and detailed feedback for your academy, all in one place.')}</p>
          <ul>
            <li><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m4 10.5 4 4 8-9" /></svg>{t('Full mock exams and practice by part')}</li>
            <li><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m4 10.5 4 4 8-9" /></svg>{t('Detailed feedback on every attempt')}</li>
            <li><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m4 10.5 4 4 8-9" /></svg>{t('Progress tracking for students and teachers')}</li>
          </ul>
        </div>
        <small>© {new Date().getFullYear()} LevelReady</small>
      </aside>
      <section className="auth-panel">
        <div className="auth-form-wrap">
          <img className="auth-logo-mobile" src="/levelready.svg" width={44} height={44} alt="LevelReady" />
          <header>
            <h1>{t(login ? 'Welcome back' : 'Change your temporary password')}</h1>
            <p>{login ? t('Sign in to your LevelReady account.') : workspaceName + (email ? ' · ' + email : '')}</p>
          </header>
          {error && <p className="notice notice-error" role="alert">{t(error)}</p>}
          <form onSubmit={submit} className="auth-form">
            {login && <label>{t('Email')}
              <span className="auth-field">
                <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2.5" y="4.5" width="15" height="11" rx="2" /><path d="m3 6 7 5 7-5" /></svg>
                <input name="email" type="email" autoComplete="username" placeholder="name@academy.com" required maxLength={254} autoFocus />
              </span>
            </label>}
            <label>{t(login ? 'Password' : 'Current password')}
              <span className="auth-field">
                <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg>
                <input name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••" required maxLength={1024} />
                <button type="button" className="auth-eye" onClick={() => setVisible(!visible)} aria-label={t(visible ? 'Hide password' : 'Show password')} aria-pressed={visible}>
                  <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M1.5 10S4.5 4.5 10 4.5 18.5 10 18.5 10 15.5 15.5 10 15.5 1.5 10 1.5 10Z" /><circle cx="10" cy="10" r="2.5" />
                    {visible && <path d="m3 17 14-14" />}
                  </svg>
                </button>
              </span>
            </label>
            {!login && <label>{t('New password')}
              <span className="auth-field">
                <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg>
                <input name="newPassword" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={8} maxLength={1024} />
              </span>
            </label>}
            {login && <div className="auth-row">
              <label className="auth-check"><input name="remember" type="checkbox" /> {t('Remember me')}</label>
              <button type="button" className="text-button" onClick={() => setHelp(!help)} aria-expanded={help}>{t('Forgot password?')}</button>
            </div>}
            {help && <p className="auth-help" role="status">{t('Ask this installation’s administrator to reset your password.')}</p>}
            <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>{t(busy ? 'Please wait…' : login ? 'Sign in' : 'Change password')}</button>
          </form>
          {!login && <button className="text-button" disabled={busy} onClick={() => void send('sign-out')}>{t('Sign out')}</button>}
          <small className="auth-foot">{t('Protected access · Authorized users only')}</small>
        </div>
      </section>
    </div>
  }

  return <section className="surface workspace-account">
    <div>
      <h1>{t('My Account')}</h1>
      <p>{workspaceName}{email ? ' · ' + email : ''}</p>
    </div>
    {error && <p className="notice notice-error" role="alert">{t(error)}</p>}
    {studentLocale && <form className="workspace-account" onSubmit={event => {
      event.preventDefault()
      void send('language', { language: new FormData(event.currentTarget).get('language') })
    }}>
      <label>{t('Interface language')}<select name="language" aria-label={t('Interface language')} defaultValue={studentLocale} disabled={busy}>
        <option value="en" lang="en">English</option>
        <option value="es" lang="es">Español</option>
      </select></label>
      <small>{t('Applies to the interface and feedback. Exam material stays in English.')}</small>
      <button type="submit" className="btn btn-outline" disabled={busy}>{t('Save language')}</button>
    </form>}
    <form onSubmit={submit} className="workspace-account">
      <label>{t('Current password')}<input name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required maxLength={1024} /></label>
      <label>{t("New password")}<input name="newPassword" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={8} maxLength={1024} /></label>
      <div className="workspace-account-options">
        <button type="button" className="text-button" onClick={() => setVisible(!visible)}>{t(visible ? 'Hide password' : 'Show password')}</button>
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy}>{t(busy ? 'Please wait…' : 'Change password')}</button>
    </form>
    <button className="text-button" disabled={busy} onClick={() => void send('sign-out')}>{t("Sign out")}</button>
  </section>
}
