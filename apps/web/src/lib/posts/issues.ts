import type { Issue } from '@programador/publishers/rules'

export interface GroupedIssue extends Issue {
  count: number
}

/** Un aviso por problema (las reglas emiten uno por archivo), con conteo; primero los errores. */
export function groupIssues(issues: Issue[]): GroupedIssue[] {
  const groups: GroupedIssue[] = []
  for (const issue of issues) {
    const same = groups.find((g) => g.code === issue.code && g.message === issue.message && g.severity === issue.severity)
    if (same) same.count++
    else groups.push({ ...issue, count: 1 })
  }
  return groups.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1))
}
