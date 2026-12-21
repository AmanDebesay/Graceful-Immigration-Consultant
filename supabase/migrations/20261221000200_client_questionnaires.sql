-- Client questionnaires: staff send a secure link; the client fills in their own details (personal, passport, address,
-- status, education, work, travel, family, background) on any phone or computer without an account; staff review
-- the answers and apply them to the client file. Only a hash of the link's secret is stored.

create table if not exists public.client_questionnaires (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts(id) on delete cascade,
  case_id uuid references public.cases(id) on delete set null,
  token_hash text not null unique,
  sections text[] not null default '{}',
  lang text not null default 'en',
  answers jsonb not null default '{}'::jsonb,
  status text not null default 'sent' check (status in ('sent', 'in_progress', 'submitted', 'applied', 'cancelled')),
  expires_at timestamptz not null default now() + interval '30 days',
  sent_to text,
  sent_by uuid references public.profiles(id),
  sent_at timestamptz not null default now(),
  opened_at timestamptz,
  submitted_at timestamptz,
  applied_by uuid references public.profiles(id),
  applied_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists client_questionnaires_contact on public.client_questionnaires (contact_id, created_at desc);

alter table public.client_questionnaires enable row level security;
drop policy if exists cq_select on public.client_questionnaires;
create policy cq_select on public.client_questionnaires for select to authenticated using (public.has_perm('crm.view'));
drop policy if exists cq_update on public.client_questionnaires;
create policy cq_update on public.client_questionnaires for update to authenticated using (public.has_perm('crm.edit')) with check (public.has_perm('crm.edit'));
-- Created only by the questionnaire function (it makes the secret link); no direct inserts or deletes.
drop policy if exists mfa_required on public.client_questionnaires;
create policy mfa_required on public.client_questionnaires as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
