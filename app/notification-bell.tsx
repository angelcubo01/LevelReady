'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { api } from './client'
import { useStudentText } from './student-language'

type Item = { id: string; message: string; createdAt: string; link: string | null }

/** Unread messages from the academy: an exam was sent to you, or your teacher marked your work. */
export default function NotificationBell() {
  const { t, intlLocale } = useStudentText()
  const [items, setItems] = useState<Item[]>([])
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const load = useCallback(() => { api<Item[]>('notifications').then(setItems).catch(() => undefined) }, [])
  useEffect(() => {
    load()
    const timer = setInterval(load, 60_000)
    return () => clearInterval(timer)
  }, [load])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  async function read(item?: Item) {
    setItems(await api<Item[]>('notifications', 'POST', item ? { id: item.id } : {}))
    if (item?.link) window.location.href = '/' + item.link
  }

  return <div className="notification-bell" ref={root}>
    <button type="button" className="icon-button" aria-label={items.length ? t('{n} unread messages', { n: items.length }) : t('Messages')} aria-expanded={open} onClick={() => { if (!open) load(); setOpen(!open) }}>
      <Bell size={19} />{items.length > 0 && <span className="pill">{items.length}</span>}</button>
    {open && <div className="surface notification-list" role="region" aria-label={t("Messages")}>
      {items.length ? <>
        {items.map(item => <button type="button" className="text-button" key={item.id} onClick={() => void read(item)}>
          {item.message}<br /><small>{new Date(item.createdAt).toLocaleString(intlLocale, { dateStyle: 'medium', timeStyle: 'short' })}</small></button>)}
        <button type="button" className="text-button" onClick={() => void read()}>{t("Mark all as read")}</button>
      </> : <p>{t("No new messages.")}</p>}
    </div>}
  </div>
}
