-- AI Agent, step 2: email (owner only). When the agent is on and "Read company email" is allowed, every 15 minutes it
-- reads new emails in the chosen company mailboxes. Each email is first matched to a client WITHOUT AI (sender address
-- on file, our file or case number, an IRCC application number or UCI on a case). Bulk mail (newsletters, no-reply,
-- Outlook's "Other" tab) is listed but not sent to the AI. The rest is read by the AI, which writes a short summary,
-- sets a flag (deadline, needs reply, decision, money, FYI) and proposes actions: link the email to the client file,
-- deadlines, tasks and a reply draft. Every action waits for the owner's approval, one by one, with its reasons.
create table if not exists public.agent_mail (
  id              uuid primary key default gen_random_uuid(),
  message_id      text not null unique,
  mailbox         text not null,
  conversation_id text,
  received_at     timestamptz not null,
  sender          text,
  sender_name     text,
  subject         text,
  preview         text,
  web_link        text,
  has_attachments boolean not null default false,
  contact_id      uuid references public.contacts(id) on delete set null,
  case_id         uuid references public.cases(id) on delete set null,
  matched_by      text,                 -- email, file_no, case_no, application_no, uci, agent, owner
  flag            text check (flag in ('deadline', 'reply', 'decision', 'money', 'fyi')),
  summary         text,
  status          text not null default 'new' check (status in ('new', 'skipped', 'reviewed', 'failed')),
  skip_reason     text,
  linked          boolean not null default false,  -- saved on the client file (after approval)
  created_at      timestamptz not null default now()
);
create index if not exists agent_mail_received on public.agent_mail (received_at desc);
create index if not exists agent_mail_status on public.agent_mail (status, received_at);

alter table public.agent_mail enable row level security;
drop policy if exists agent_mail_owner_select on public.agent_mail;
create policy agent_mail_owner_select on public.agent_mail for select to authenticated using (public.my_role() = 'owner');
drop policy if exists mfa_required on public.agent_mail;
create policy mfa_required on public.agent_mail as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

alter table public.agent_settings add column if not exists mail_checked_at timestamptz;
alter table public.agent_settings add column if not exists mail_errors jsonb;

-- Check the mailboxes every 15 minutes (the function does nothing unless the agent is on and email reading is allowed)
select cron.unschedule('agent-mail') where exists (select 1 from cron.job where jobname = 'agent-mail');
select cron.schedule('agent-mail', '7,22,37,52 * * * *', $cron$
  select net.http_post(url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/agent',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
    body := '{"action":"scan_mail"}'::jsonb, timeout_milliseconds := 30000)
$cron$);
