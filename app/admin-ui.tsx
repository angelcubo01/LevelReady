import { useStudentText } from './student-language'

/** Small pieces shared by the administration forms and tables. */

/** Marks a required field. Inputs also carry the `required` attribute, which screen readers announce. */
export const Req = () => <span className="req" aria-hidden="true">*</span>
export function Opt() {
  const { t } = useStudentText()
  return <span className="opt">{t('optional')}</span>
}

export function RequiredNote() {
  const { t } = useStudentText()
  return <p className="form-hint"><span className="req" aria-hidden="true">*</span> {t('Required field. Fields without * are optional.')}</p>
}

export function ago(value: string | null, t: ReturnType<typeof useStudentText>['t']) {
  if (!value) return t('Never')
  const days = Math.floor((Date.now() - Date.parse(value)) / 86_400_000)
  if (days <= 0) return t('Today')
  if (days === 1) return t('Yesterday')
  if (days < 30) return t('{n} days ago', { n: days })
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
