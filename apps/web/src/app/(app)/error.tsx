'use client'

import { useEffect } from 'react'
import { Button, EmptyState } from '@/components/ui'

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])
  return (
    <EmptyState
      title="Algo salió mal"
      body="No se pudo cargar esta página. Tus datos siguen a salvo; intenta de nuevo."
      action={<Button variant="primary" onClick={reset}>Reintentar</Button>}
    />
  )
}
