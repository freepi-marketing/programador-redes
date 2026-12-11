import { Segmented } from '@/components/ui'

export function InboxTabs({ active, unreadComments, unreadDms }: { active: 'comentarios' | 'mensajes'; unreadComments: number; unreadDms: number }) {
  return (
    <Segmented
      items={[
        { label: unreadComments > 0 ? `Comentarios (${unreadComments})` : 'Comentarios', href: '/bandeja', active: active === 'comentarios' },
        { label: unreadDms > 0 ? `Mensajes (${unreadDms})` : 'Mensajes', href: '/bandeja/mensajes', active: active === 'mensajes' },
      ]}
    />
  )
}
