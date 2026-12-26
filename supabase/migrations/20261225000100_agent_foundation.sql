-- AI Agent foundation (owner only). The agent reads and PROPOSES; nothing changes until the owner approves each
-- proposal, one by one. Every proposal carries its full reasoning and the evidence it relied on (which email, file,
-- payment or record said what, with dates and amounts). Approved proposals are carried out by the agent function with
-- the owner's approval recorded; every read, proposal and decision is written to agent_log.
-- Only the owner can see or change any of this (by the owner's decision, not other staff).

-- Settings: one row. The agent starts switched OFF.
create table if not exists public.agent_settings (
  id          int primary key default 1 check (id = 1),
  enabled     boolean not null default false,       -- master switch: off = the agent reads nothing and proposes nothing
  can_cases   boolean not null default true,        -- read client and case files, deadlines, notes
  can_email   boolean not null default false,       -- read company mailboxes (step 2)
  can_files   boolean not null default false,       -- read uploaded documents' contents
  can_money   boolean not null default false,       -- read invoices, payments and books; propose accounting entries
  can_web     boolean not null default false,       -- look up public sources (no client details ever sent)
  mailboxes   text[] not null default '{}',
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null
);
insert into public.agent_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.agent_proposals (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  kind        text not null check (kind in ('task', 'deadline', 'note', 'case_update', 'milestone', 'new_client', 'email_reply',
                'file_email', 'save_document', 'record_payment', 'invoice', 'journal', 'draft', 'request_docs', 'other')),
  title       text not null,                         -- one line: what it wants to do
  summary     text not null default '',              -- two or three sentences
  reasoning   text not null default '',              -- the full "why": how it came to this conclusion, step by step
  evidence    jsonb not null default '[]'::jsonb,    -- [{source, label, date, detail, link}] what it relied on
  confidence  text not null default 'medium' check (confidence in ('high', 'medium', 'low')),
  checks      jsonb not null default '[]'::jsonb,    -- what the owner should check before approving
  contact_id  uuid references public.contacts(id) on delete set null,
  case_id     uuid references public.cases(id) on delete set null,
  payload     jsonb not null default '{}'::jsonb,    -- the exact change that approving carries out
  status      text not null default 'pending' check (status in ('pending', 'approved', 'done', 'rejected', 'failed')),
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz,
  decision_note text,
  result      jsonb,
  error       text,
  run_id      uuid
);
create index if not exists agent_proposals_status on public.agent_proposals (status, created_at desc);
create index if not exists agent_proposals_case on public.agent_proposals (case_id, created_at desc);

create table if not exists public.agent_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       text not null check (actor in ('agent', 'owner')),
  action      text not null,                         -- read, propose, approve, reject, apply, fail, setting, run
  detail      text not null default '',
  contact_id  uuid references public.contacts(id) on delete set null,
  case_id     uuid references public.cases(id) on delete set null,
  proposal_id uuid references public.agent_proposals(id) on delete set null,
  run_id      uuid,
  user_id     uuid references public.profiles(id) on delete set null
);
create index if not exists agent_log_at on public.agent_log (at desc);

-- Owner only. Writes go through the agent function (service role); the owner's page only reads,
-- except the settings switches, which the owner may change directly.
alter table public.agent_settings enable row level security;
alter table public.agent_proposals enable row level security;
alter table public.agent_log enable row level security;

drop policy if exists agent_settings_owner_select on public.agent_settings;
create policy agent_settings_owner_select on public.agent_settings for select to authenticated using (public.my_role() = 'owner');
drop policy if exists agent_settings_owner_update on public.agent_settings;
create policy agent_settings_owner_update on public.agent_settings for update to authenticated
  using (public.my_role() = 'owner') with check (public.my_role() = 'owner');
drop policy if exists agent_proposals_owner_select on public.agent_proposals;
create policy agent_proposals_owner_select on public.agent_proposals for select to authenticated using (public.my_role() = 'owner');
drop policy if exists agent_log_owner_select on public.agent_log;
create policy agent_log_owner_select on public.agent_log for select to authenticated using (public.my_role() = 'owner');

drop policy if exists mfa_required on public.agent_settings;
create policy mfa_required on public.agent_settings as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
drop policy if exists mfa_required on public.agent_proposals;
create policy mfa_required on public.agent_proposals as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
drop policy if exists mfa_required on public.agent_log;
create policy mfa_required on public.agent_log as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

-- Settings changes are logged
create or replace function public._agent_settings_log() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  insert into public.agent_log (actor, action, detail, user_id)
  values ('owner', 'setting', format('Agent %s; cases %s, email %s, files %s, money %s, web %s',
    case when new.enabled then 'ON' else 'OFF' end, new.can_cases, new.can_email, new.can_files, new.can_money, new.can_web), auth.uid());
  return new;
end $$;
drop trigger if exists agent_settings_log on public.agent_settings;
create trigger agent_settings_log before update on public.agent_settings for each row execute function public._agent_settings_log();
revoke all on function public._agent_settings_log() from public, anon, authenticated;

-- Token counts of the agent's reviews are logged with the other AI usage
alter table public.ai_usage drop constraint if exists ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check check (kind in ('staff', 'public', 'receipt', 'intake', 'agent'));
