export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-row border border-dashed border-line-strong px-6 py-10 text-center">
      <p className="text-section text-fg">{title}</p>
      {body && <p className="mt-1 text-body text-muted">{body}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}
