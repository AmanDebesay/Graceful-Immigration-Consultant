-- Client summary: the letterhead lines (title, date, to, re, file no.) edited for each summary
alter table public.client_summaries add column if not exists header jsonb not null default '{}'::jsonb;
