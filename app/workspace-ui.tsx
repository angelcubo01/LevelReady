'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, X, type LucideIcon } from 'lucide-react'
import { useStudentText } from './student-language'

export function Drawer({ title, children, busy, onClose }: {
  title: string; children: ReactNode; busy?: boolean; onClose: () => void
}) {
  const { t } = useStudentText()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="drawer" aria-label={title} onCancel={event => {
    event.preventDefault()
    if (!busy) onClose()
  }}>
    <header><h2>{title}</h2><button className="icon-button" disabled={busy} onClick={onClose} aria-label={t('Close')}><X size={20}/></button></header>
    <div className="drawer-content">{children}</div>
  </dialog>
}

export function useWorkspaceView<T extends string>(options: { id: T; title: string }[], initial: T) {
  const [view, setView] = useState(initial)
  const [menu, setMenu] = useState(false)
  const { t } = useStudentText()
  const allowed = options.map(item => item.id).join(',')
  const title = options.find(item => item.id === view)?.title
  useEffect(() => {
    function restore() {
      const next = new URLSearchParams(location.search).get('view')
      setView(next && allowed.split(',').includes(next) ? next as T : initial)
      setMenu(false)
    }
    restore()
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(false) }
    window.addEventListener('popstate', restore)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('popstate', restore)
      window.removeEventListener('keydown', escape)
    }
  }, [allowed, initial])
  useEffect(() => {
    if (title) document.title = t(title) + ' · LevelReady'
    window.scrollTo(0, 0)
  }, [view, title, t])
  function navigate(next: T) {
    if (view !== next) history.pushState(null, '', next === initial ? '/' : '?view=' + next)
    setView(next)
    setMenu(false)
  }
  return { view, navigate, menu, setMenu }
}

export function Dashboard({ name, label, cards, children }: {
  name: string; label: string; children?: ReactNode
  cards: { title: string; value?: string | number; icon: LucideIcon; action: () => void; detail: string }[]
}) {
  const { t } = useStudentText()
  return <section className="dashboard">
    <div className="welcome"><span className="eyebrow">{label}</span>
      <h1>{t('Hello, {name}', { name })}</h1>
    </div>
    <div className="dashboard-grid">{cards.map(({ title, value, icon: Icon, action, detail }) =>
      <button key={title} className="surface dash-card" onClick={action}>
        <span className="dash-icon"><Icon size={22}/></span><ArrowUpRight size={18}/>
        <strong>{value != null && <b>{value} </b>}{t(title)}</strong>
        <small>{t(detail)}</small>
      </button>)}</div>
    {children}
  </section>
}

export function Filters({ options, selected, onChange }: { options: string[]; selected: string; onChange: (value: string) => void }) {
  const { t } = useStudentText()
  return <div className="filter-tabs">{options.map(option => <button type="button" key={option}
    aria-pressed={option === selected} onClick={() => onChange(option)}>{t(option)}</button>)}</div>
}
