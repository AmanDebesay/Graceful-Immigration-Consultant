-- Assess case: the owner's internal conversations with the AI about which direction a client's case should take.
-- Only the owner can see, add or change them (other staff can't, by the owner's choice).
create table if not exists public.case_assessments (
  id          uuid primary key default gen_random_uuid(),
  contact_id  uuid not null references public.contacts(id) on delete cascade,
  title       text not null default 'Case assessment' check (char_length(title) between 1 and 200),
  messages    jsonb not null default '[]'::jsonb,   -- [{role: 'user'|'assistant', content, at, files?}]
  decision    text,                                 -- the direction chosen, when the RCIC records it
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists case_assessments_contact on public.case_assessments (contact_id, updated_at desc);

alter table public.case_assessments enable row level security;
drop policy if exists case_assessments_owner on public.case_assessments;
create policy case_assessments_owner on public.case_assessments for all to authenticated
  using (public.my_role() = 'owner') with check (public.my_role() = 'owner');
