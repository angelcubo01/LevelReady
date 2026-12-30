import { all } from '../db'
import { studentLanguage } from './student-language'

type Assignment = { title: string; teacher: string; dueAt: string | null; assignmentId: string }
type Recipient = { id: string; email: string; first_name: string }
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)

export function assignmentEmail(recipient: Recipient, assignment: Assignment, locale: 'en' | 'es', baseUrl: string, from: string) {
  const es = locale === 'es'
  const title = escapeHtml(assignment.title)
  const teacher = escapeHtml(assignment.teacher)
  const name = escapeHtml(recipient.first_name)
  const date = assignment.dueAt ? new Intl.DateTimeFormat(es ? 'es-ES' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(assignment.dueAt + 'T12:00:00Z')) : null
  const url = new URL('/?view=tasks', baseUrl).toString()
  const subject = (es ? 'Nueva tarea: ' : 'New assignment: ') + assignment.title
  const intro = es ? `${assignment.teacher} te ha asignado una nueva tarea.` : `${assignment.teacher} has assigned you a new task.`
  const text = `${es ? 'Hola' : 'Hello'} ${recipient.first_name},\n\n${intro}\n\n${assignment.title}${date ? `\n${es ? 'Fecha de entrega' : 'Due date'}: ${date}` : ''}\n\n${es ? 'Ver mi tarea' : 'View my assignment'}: ${url}\n\nLevelReady`
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head><body style="margin:0;background:#f4f2fb;font-family:Arial,sans-serif;color:#211b36"><div style="display:none;max-height:0;overflow:hidden">${escapeHtml(intro)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f2fb"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden"><tr><td style="background:#30215a;padding:25px 32px;color:#fff;font-size:23px;font-weight:bold">Level<span style="color:#cbbaff">Ready</span></td></tr><tr><td style="padding:36px 32px;font-size:16px;line-height:1.6"><p style="margin:0 0 12px;color:#6942bd;font-size:13px;font-weight:bold;letter-spacing:1px">${es ? 'NUEVA TAREA' : 'NEW ASSIGNMENT'}</p><h1 style="margin:0 0 20px;font-size:26px;line-height:1.25">${es ? 'Tu próxima tarea te espera' : 'Your next assignment is ready'}</h1><p>${es ? 'Hola' : 'Hello'} ${name},</p><p>${es ? `${teacher} te ha asignado una nueva tarea.` : `${teacher} has assigned you a new task.`}</p><div style="background:#f6f3fd;border-radius:10px;padding:18px 20px;margin:24px 0"><strong>${title}</strong>${date ? `<br><span style="color:#544a69">${es ? 'Fecha de entrega' : 'Due date'}: ${escapeHtml(date)}</span>` : ''}</div><p style="margin:28px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#6942bd;color:#fff;text-decoration:none;font-weight:bold;padding:14px 24px;border-radius:8px">${es ? 'Ver mi tarea' : 'View my assignment'}</a></p><p style="color:#665e73;font-size:14px">${es ? 'Entra en LevelReady para consultar los detalles y empezar cuando quieras.' : 'Sign in to LevelReady to see the details and get started.'}</p></td></tr><tr><td style="padding:20px 32px;background:#faf9fd;color:#665e73;font-size:13px">LevelReady · ${es ? 'Preparación que te lleva más lejos' : 'Practice that takes you further'}</td></tr></table></td></tr></table></body></html>`
  return { from, to: [recipient.email], subject, html, text }
}

/** Returns the number of messages Resend did not accept. Assignment creation is already committed. */
export async function sendAssignmentEmails(ids: string[], assignment: Assignment): Promise<number> {
  if (!ids.length) return 0
  const key = process.env.RESEND_API_KEY?.trim()
  const from = process.env.RESEND_FROM?.trim() || 'LevelReady <hola@levelready.angelpicado.com>'
  const baseUrl = process.env.B2_PUBLIC_URL?.trim() || 'https://levelready.angelpicado.com'
  if (!key) return ids.length
  try {
    const parsed = new URL(baseUrl)
    if (parsed.protocol !== 'https:') throw new Error('B2_PUBLIC_URL must use HTTPS')
    const recipients = all<Recipient>(`SELECT id,email,first_name FROM users WHERE active=1 AND role='STUDENT' AND id IN (${ids.map(() => '?').join(',')})`, ...ids)
    let failed = ids.length - recipients.length
    for (let i = 0; i < recipients.length; i += 100) {
      if (i) await new Promise(resolve => setTimeout(resolve, 600))
      const batch = recipients.slice(i, i + 100)
      try {
        const response = await fetch('https://api.resend.com/emails/batch', {
          method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `assignment/${assignment.assignmentId}/${i / 100}` },
          body: JSON.stringify(batch.map(recipient => assignmentEmail(recipient, assignment, studentLanguage(recipient.id), baseUrl, from))),
          signal: AbortSignal.timeout(15000),
        })
        if (!response.ok) { console.error('Assignment email rejected by Resend:', response.status); failed += batch.length }
      } catch { console.error('Assignment email request failed'); failed += batch.length }
    }
    return failed
  } catch { console.error('Assignment email configuration is invalid'); return ids.length }
}
