type AccessRecipient = { address: string; name: string; locale: 'es' | 'en'; kind: 'create' | 'reset' }
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)

/** A successful response means Resend accepted the message, not that it was delivered. */
export async function sendAccessEmail(recipient: AccessRecipient, password: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY?.trim()
  if (!key) return false
  try {
    const base = new URL(process.env.B2_PUBLIC_URL?.trim() || 'https://levelready.angelpicado.com')
    if (base.protocol !== 'https:') return false
    const url = new URL('/', base).toString()
    const es = recipient.locale === 'es'
    const title = recipient.kind === 'create' ? (es ? 'Tu cuenta est\u00e1 lista' : 'Your account is ready') : (es ? 'Tu contrase\u00f1a se ha restablecido' : 'Your password has been reset')
    const subject = `LevelReady: ${title}`
    const instruction = es ? 'Usa estos datos para entrar. Tendr\u00e1s que cambiar la contrase\u00f1a al iniciar sesi\u00f3n.' : 'Use these details to sign in. You will need to change your password when you sign in.'
    const login = es ? 'Iniciar sesi\u00f3n' : 'Sign in'
    const text = `${es ? 'Hola' : 'Hello'} ${recipient.name},\n\n${title}. ${instruction}\n\n${es ? 'Correo' : 'Email'}: ${recipient.address}\n${es ? 'Contrase\u00f1a temporal' : 'Temporary password'}: ${password}\n\n${login}: ${url}\n\nLevelReady`
    const html = `<!doctype html><html lang="${recipient.locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head><body style="margin:0;background:#f4f2fb;font-family:Arial,sans-serif;color:#211b36"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden"><tr><td style="background:#30215a;padding:25px 32px;color:#fff;font-size:23px;font-weight:bold">Level<span style="color:#cbbaff">Ready</span></td></tr><tr><td style="padding:36px 32px;font-size:16px;line-height:1.6"><h1 style="margin:0 0 20px;font-size:26px;line-height:1.25">${escapeHtml(title)}</h1><p>${es ? 'Hola' : 'Hello'} ${escapeHtml(recipient.name)},</p><p>${escapeHtml(instruction)}</p><div style="background:#f6f3fd;border-radius:10px;padding:18px 20px;margin:24px 0"><span>${es ? 'Correo' : 'Email'}: ${escapeHtml(recipient.address)}</span><br><span>${es ? 'Contrase\u00f1a temporal' : 'Temporary password'}:</span><br><strong style="font-size:20px;overflow-wrap:anywhere">${escapeHtml(password)}</strong></div><p style="margin:28px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#6942bd;color:#fff;text-decoration:none;font-weight:bold;padding:14px 24px;border-radius:8px">${login}</a></p><p style="color:#665e73;font-size:14px">${es ? 'Si no esperabas este mensaje, ponte en contacto con tu administrador.' : 'If you were not expecting this email, contact your administrator.'}</p></td></tr><tr><td style="padding:20px 32px;background:#faf9fd;color:#665e73;font-size:13px">LevelReady</td></tr></table></td></tr></table></body></html>`
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.RESEND_FROM?.trim() || 'LevelReady <hola@levelready.angelpicado.com>', to: [recipient.address], subject, html, text }),
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) console.error('Access email rejected by Resend:', response.status)
    return response.ok
  } catch { console.error('Access email request failed'); return false }
}
