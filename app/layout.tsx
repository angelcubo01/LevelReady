import type { Metadata } from 'next'
import Script from 'next/script'
import './levelready.css'
import './workspace.css'

export const metadata: Metadata = {
  applicationName: 'LevelReady',
  icons: { icon: { url: '/levelready.svg', type: 'image/svg+xml', sizes: 'any' } },
  title: 'LevelReady · B1, B2 and C1 exam practice',
  description: 'Cambridge B1 Preliminary, B2 First and C1 Advanced mock exams, practice by part and detailed feedback.',
}
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning>
    <head>
      <meta name="color-scheme" content="light dark" />
    </head>
    <body>
      <Script id="b2ready-theme" strategy="beforeInteractive">{`try {
        const theme = localStorage.getItem('b2-theme')
        if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
      } catch {}`}</Script>
      {children}
    </body>
  </html>
}
