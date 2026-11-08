-- Reporte semanal por Telegram: uno por marca y semana (entity = marca, threshold = lunes de la semana, AAAAMMDD).
alter table public.notifications_sent drop constraint notifications_sent_kind_check;
alter table public.notifications_sent add constraint notifications_sent_kind_check check (kind in (
  'activated', 'stats_baseline', 'target_published', 'target_failed', 'target_review', 'milestone', 'comment', 'needs_reconnect',
  'ad_baseline', 'ad_summary', 'ad_cap', 'ad_plan_budget', 'ad_account_problem', 'ad_campaign_stopped', 'ad_account_disconnected',
  'team_share', 'pauta_budget', 'token_expiring', 'weekly_report'
));
