import { requireRole } from '@/lib/auth/server-role'

export default async function PautasLayout({ children }: { children: React.ReactNode }) {
  await requireRole(['admin', 'pautas'])
  return children
}
