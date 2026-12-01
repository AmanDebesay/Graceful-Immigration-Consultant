-- AI Intake (owner only): token counts are logged like the other AI features (the content is never stored).
alter table public.ai_usage drop constraint if exists ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check check (kind in ('staff', 'public', 'receipt', 'intake'));
