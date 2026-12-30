export const STUDENT_LOCALES = ['en', 'es'] as const
export type StudentLocale = typeof STUDENT_LOCALES[number]

export const languageTag = (locale: StudentLocale) => locale === 'es' ? 'es-ES' : 'en-GB'
