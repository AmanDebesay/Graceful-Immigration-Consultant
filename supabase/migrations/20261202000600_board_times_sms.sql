-- Case board extras and consultation text reminders.
-- processing_times: typical IRCC processing time per application type (kept by the owner from canada.ca), used to show an
-- expected decision date on each submitted case. Text reminders: 24 hours and 1 hour before a consultation, by SMS from the
-- practice's Twilio line (Canadian/US numbers only), sent by the sms-reminders function every 15 minutes.

create table if not exists public.processing_times (
  application_type text primary key,
  months           numeric(5,1) not null check (months > 0 and months < 240),
  note             text,
  updated_at       timestamptz not null default now(),
  updated_by       uuid default auth.uid() references public.profiles(id) on delete set null
);
alter table public.processing_times enable row level security;
drop policy if exists pt_select on public.processing_times;
create policy pt_select on public.processing_times for select to authenticated using (public.has_perm('crm.view'));
drop policy if exists pt_write on public.processing_times;
create policy pt_write on public.processing_times for all to authenticated using (public.my_role() = 'owner') with check (public.my_role() = 'owner');

alter table public.appointments add column if not exists reminders_sent int[] not null default '{}';
alter table public.org_settings add column if not exists sms_reminders boolean not null default true;

select cron.unschedule('sms-reminders') where exists (select 1 from cron.job where jobname = 'sms-reminders');
select cron.schedule('sms-reminders', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/sms-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 30000)
$$);
