-- Services on a client file. Each signed retainer-type agreement (retainer, limited scope, document review, monitoring)
-- is one service. A service ends when its end date passes (expired), when a closing letter is sent, or when staff mark it
-- done here. The client journey then starts again for the next service, which opens when a new agreement is signed.
-- Signed agreements can't be edited, so the end is recorded in its own table (undo = delete the row).
create table if not exists public.service_ends (
  id            uuid primary key default gen_random_uuid(),
  contact_id    uuid not null references public.contacts(id) on delete cascade,
  agreement_id  uuid not null unique references public.agreements(id) on delete cascade,
  ended_on      date not null default current_date,
  reason        text not null check (char_length(btrim(reason)) between 1 and 200),
  note          text,
  ended_by      uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists service_ends_contact_idx on public.service_ends (contact_id);
alter table public.service_ends enable row level security;
drop policy if exists service_ends_select on public.service_ends;
create policy service_ends_select on public.service_ends for select to authenticated using (public.has_perm('crm.view'));
drop policy if exists service_ends_write on public.service_ends;
create policy service_ends_write on public.service_ends for all to authenticated using (public.has_perm('crm.edit')) with check (public.has_perm('crm.edit'));
grant select, insert, update, delete on public.service_ends to authenticated;
