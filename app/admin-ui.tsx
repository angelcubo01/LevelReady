/** Small pieces shared by the administration forms and tables. */

/** Marks a required field. Inputs also carry the `required` attribute, which screen readers announce. */
export const Req = () => <span className="req" aria-hidden="true">*</span>
export const Opt = () => <span className="opt">optional</span>
export const RequiredNote = () => <p className="form-hint"><span className="req" aria-hidden="true">*</span> Required field. Fields without * are optional.</p>

export function ago(value: string | null) {
  if (!value) return 'Never'
  const days = Math.floor((Date.now() - Date.parse(value)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 30) return days + ' days ago'
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
