import { Card, PageHeader } from '@/components/ui'
import { createClient } from '@/lib/supabase/server'
import { PasswordForm } from './password-form'

export default async function PasswordPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return (
    <div className="space-y-6">
      <PageHeader title="Tu contraseña" subtitle={`Para entrar como ${user?.email ?? ''} sin esperar el correo.`} />
      <Card className="max-w-md p-4">
        <PasswordForm />
      </Card>
    </div>
  )
}
