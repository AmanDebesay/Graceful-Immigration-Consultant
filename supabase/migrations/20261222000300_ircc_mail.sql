-- IRCC emails linked to client files. Every 15 minutes the ircc-mail function reads new emails from IRCC (and emails
-- carrying one of our file numbers) in the chosen company mailboxes. It links one to a client only on an exact number:
-- IRCC application / file number or UCI on a case or client file, our client file number (GIC-…) or case number (GI-…).
-- Then it saves the email and its attachments in the client's "04 Correspondence" folder and creates a task to log it
-- (the scope question and response deadline are answered by a person, as for any IRCC letter). Names alone never link:
-- those emails wait under "Needs a client" with suggestions. No AI reads these emails.
create table if not exists public.ircc_mail (
  id                uuid primary key default gen_random_uuid(),
  message_id        text not null unique,
  mailbox           text not null,
  received_at       timestamptz not null,
  sender            text,
  sender_name       text,
  subject           text,
  preview           text,
  kind              text not null default 'ircc' check (kind in ('ircc', 'file_no')),
  contact_id        uuid references public.contacts(id) on delete set null,
  case_id           uuid references public.cases(id) on delete set null,
  matched_by        text check (matched_by in ('application_no', 'uci', 'file_no', 'case_no', 'manual')),
  matched_value     text,
  candidates        jsonb not null default '[]'::jsonb,
  status            text not null default 'needs_client' check (status in ('needs_client', 'linked', 'logged', 'ignored')),
  saved             jsonb not null default '[]'::jsonb,
  correspondence_id uuid references public.correspondence(id) on delete set null,
  task_id           uuid references public.tasks(id) on delete set null,
  linked_by         uuid references public.profiles(id) on delete set null,
  linked_at         timestamptz,
  created_at        timestamptz not null default now()
);
create index if not exists ircc_mail_status on public.ircc_mail (status, received_at desc);
create index if not exists ircc_mail_contact on public.ircc_mail (contact_id, received_at desc);

alter table public.ircc_mail enable row level security;
drop policy if exists ircc_mail_select on public.ircc_mail;
create policy ircc_mail_select on public.ircc_mail for select to authenticated using (public.has_perm('crm.view'));
-- Staff can mark an email logged or ignored; linking, unlinking and saving files go through the ircc-mail function.
drop policy if exists ircc_mail_update on public.ircc_mail;
create policy ircc_mail_update on public.ircc_mail for update to authenticated using (public.has_perm('crm.edit')) with check (public.has_perm('crm.edit'));
drop policy if exists mfa_required on public.ircc_mail;
create policy mfa_required on public.ircc_mail as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

-- Which mailboxes to read (empty = the owner's own mailbox), when they were last read and any errors
alter table public.integration_settings add column if not exists ircc_mailboxes text[] not null default '{}';
alter table public.integration_settings add column if not exists ircc_mail_checked_at timestamptz;
alter table public.integration_settings add column if not exists ircc_mail_errors jsonb;

-- Read the mailbox every 15 minutes
select cron.unschedule('ircc-mail') where exists (select 1 from cron.job where jobname = 'ircc-mail');
select cron.schedule('ircc-mail', '*/15 * * * *', $cron$
  select net.http_post(url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/ircc-mail',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 120000)
$cron$);
