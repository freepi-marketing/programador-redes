import type { Metadata } from 'next'
import { JetBrains_Mono, Poppins, Sacramento, Unbounded } from 'next/font/google'
import { cookies } from 'next/headers'
import { parseTheme, THEME_COOKIE } from '@/lib/theme'
import './globals.css'

const poppins = Poppins({ variable: '--font-poppins', weight: ['400', '500', '600'], subsets: ['latin'] })
const unbounded = Unbounded({ variable: '--font-unbounded', weight: ['500', '600', '700'], subsets: ['latin'] })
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
    <html lang="es" data-theme={theme} className={`${poppins.variable} ${unbounded.variable} ${jetbrains.variable} ${sacramento.variable}`}>
      <body>{children}</body>
    </html>
  )
}
