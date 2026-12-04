-- Client summary: the assessment summary letters the owner writes (with the AI's help) and emails to a client.
-- Owner only, like Assess case. The sent email itself is also kept on the client's file (Emails) by the normal email sending.
create table if not exists public.client_summaries (
  id             uuid primary key default gen_random_uuid(),
  contact_id     uuid not null references public.contacts(id) on delete cascade,
  assessment_id  uuid references public.case_assessments(id) on delete set null,
  subject        text not null default '' check (char_length(subject) <= 300),
  body           text not null default '',
  status         text not null default 'draft' check (status in ('draft', 'sent')),
  sent_at        timestamptz,
  sent_to        text,
  created_by     uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists client_summaries_contact on public.client_summaries (contact_id, updated_at desc);

alter table public.client_summaries enable row level security;
drop policy if exists client_summaries_owner on public.client_summaries;
create policy client_summaries_owner on public.client_summaries for all to authenticated
  using (public.my_role() = 'owner') with check (public.my_role() = 'owner');
