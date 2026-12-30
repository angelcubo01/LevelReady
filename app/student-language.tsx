'use client'

import { createContext, useCallback, useContext, useEffect, type ReactNode } from 'react'
import { languageTag, type StudentLocale } from '../lib/student-locale'
import { studentText, type TextValues } from '../lib/student-text'

const languageContext = createContext<StudentLocale>('en')

export function StudentLanguage({ locale, children }: { locale: StudentLocale; children: ReactNode }) {
  useEffect(() => {
    const previous = document.documentElement.lang
    document.documentElement.lang = locale
    return () => { document.documentElement.lang = previous }
  }, [locale])
  return <languageContext.Provider value={locale}><div lang={locale}>{children}</div></languageContext.Provider>
}

export function useStudentText() {
  const locale = useContext(languageContext)
  const t = useCallback((source: string, values?: TextValues) => studentText(locale, source, values), [locale])
  return { t, locale, intlLocale: languageTag(locale) }
}
