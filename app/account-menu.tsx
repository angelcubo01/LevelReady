'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { KeyRound, LogOut } from 'lucide-react'
import { api, message } from './client'
import { useStudentText } from './student-language'

function initials(name: string | undefined, email: string) {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length) return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()
  return (email[0] ?? '?').toUpperCase()
}

export default function AccountMenu({ email, name, role }: { email: string; name?: string; role?: string }) {
  const { t } = useStudentText()
  const [open, setOpen] = useState(false)
  const [changing, setChanging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [visible, setVisible] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])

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
    if (form.get('newPassword') !== form.get('confirmPassword')) { setError('The new passwords do not match.'); return }
    void send('change-password', { currentPassword: form.get('password'), newPassword: form.get('newPassword') })
  }

  function closeDialog() {
    if (busy) return
    setChanging(false); setError(''); setVisible(false)
  }

  return <div className="account-menu" ref={root}>
    <button type="button" className="account-avatar" aria-label={t("Account menu")} aria-haspopup="menu" aria-expanded={open} title={email} onClick={() => setOpen(!open)}>
      {initials(name, email)}
    </button>
    {open && <div className="account-popover surface" role="menu" aria-label={t("Account")}>
      <div className="account-identity">
        {name?.trim() && <strong>{name.trim()}</strong>}
        <small>{email}</small>
        {role && <small className="account-role">{role}</small>}
      </div>
      <button type="button" role="menuitem" onClick={() => { setOpen(false); setChanging(true) }}><KeyRound size={16} />{t("Change password")}</button>
      <button type="button" role="menuitem" disabled={busy} onClick={() => void send('sign-out')}><LogOut size={16} />{t("Sign out")}</button>
      {error && !changing && <p className="notice notice-error" role="alert">{t(error)}</p>}
    </div>}
    {changing && <dialog className="surface modal exam-dialog" aria-labelledby="password-title"
      ref={element => { if (element && !element.open) element.showModal() }}
      onCancel={event => { event.preventDefault(); closeDialog() }}>
      <h2 id="password-title">{t("Change password")}</h2>
      <p>{t("You will stay signed in here. Any other device or browser will be signed out.")}</p>
      {error && <p className="notice notice-error" role="alert">{t(error)}</p>}
      <form className="workspace-account" onSubmit={submit}>
        <label>{t("Current password")}<input name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required maxLength={1024} /></label>
        <label>{t("New password")}<input name="newPassword" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={8} maxLength={1024} /></label>
        <label>{t("Confirm new password")}<input name="confirmPassword" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={8} maxLength={1024} /></label>
        <div className="workspace-account-options">
          <button type="button" className="text-button" onClick={() => setVisible(!visible)}>{t(visible ? 'Hide passwords' : 'Show passwords')}</button>
        </div>
        <div className="account-dialog-actions">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={closeDialog}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{t(busy ? 'Please wait…' : 'Change password')}</button>
        </div>
      </form>
    </dialog>}
  </div>
}
