import type { Metadata } from 'next'
import { Bricolage_Grotesque, JetBrains_Mono, Sacramento } from 'next/font/google'
import { cookies } from 'next/headers'
import { parseTheme, THEME_COOKIE } from '@/lib/theme'
import './globals.css'

const bricolage = Bricolage_Grotesque({ variable: '--font-bricolage', subsets: ['latin'] })
const jetbrains = JetBrains_Mono({ variable: '--font-jetbrains', subsets: ['latin'] })
const sacramento = Sacramento({ variable: '--font-sacramento', weight: '400', subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'Planner',
  description: 'Programa las publicaciones de tus marcas',
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // El tema sale de la cookie en el servidor: la página llega pintada sin parpadeo.
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value)
  return (
    <html lang="es" data-theme={theme} className={`${bricolage.variable} ${jetbrains.variable} ${sacramento.variable}`}>
      <body>{children}</body>
    </html>
  )
}
