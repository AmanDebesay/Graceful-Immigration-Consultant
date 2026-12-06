-- Excel tracker in OneDrive ("Practice Hub Reports/Graceful Tracker.xlsx"): each update is logged here; the Reports
-- page shows the last one with a link to open the file. Owner only.
create table if not exists public.tracker_runs (
  id      uuid primary key default gen_random_uuid(),
  ran_at  timestamptz not null default now(),
  ok      boolean not null,
  url     text,
  files   int,
  rows    int,
  error   text
);
alter table public.tracker_runs enable row level security;
drop policy if exists tr_select on public.tracker_runs;
create policy tr_select on public.tracker_runs for select to authenticated using (public.my_role() = 'owner');

-- Rebuilt every night at about 3 a.m. Lethbridge time (same shared secret as the other jobs).
select cron.unschedule('excel-tracker') where exists (select 1 from cron.job where jobname = 'excel-tracker');
select cron.schedule('excel-tracker', '5 10 * * *', $$
  select net.http_post(
    url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/tracker',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 120000)
$$);
