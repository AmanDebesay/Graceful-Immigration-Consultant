-- What the owner teaches the AI agent: general rules, or facts and corrections about one client. The agent function adds
-- the active ones to every AI request about that work. They change what it proposes, never what it is allowed to do.
create table if not exists public.agent_lessons (
  id          uuid primary key default gen_random_uuid(),
  body        text not null check (length(btrim(body)) between 3 and 1000),
  contact_id  uuid references public.contacts(id) on delete cascade,   -- null = applies to everything
  active      boolean not null default true,
  proposal_id uuid references public.agent_proposals(id) on delete set null,   -- learned from rejecting this one
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists agent_lessons_contact on public.agent_lessons (contact_id) where active;
alter table public.agent_lessons enable row level security;
drop policy if exists agent_lessons_owner on public.agent_lessons;
create policy agent_lessons_owner on public.agent_lessons for all to authenticated
  using (public.my_role() = 'owner') with check (public.my_role() = 'owner');
drop policy if exists mfa_required on public.agent_lessons;
create policy mfa_required on public.agent_lessons as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

-- Every change shows in the agent's Activity tab
create or replace function public._agent_lessons_log() returns trigger language plpgsql security definer set search_path = public as $$
declare r public.agent_lessons := case when tg_op = 'DELETE' then old else new end;
begin
  if tg_op = 'UPDATE' then new.updated_at := now(); r := new; end if;
  insert into public.agent_log (actor, action, detail, contact_id, user_id)
  values ('owner', 'teach', format('%s: %s', case tg_op when 'INSERT' then 'Taught' when 'DELETE' then 'Removed'
    else case when old.active and not new.active then 'Turned off' when new.active and not old.active then 'Turned on' else 'Changed' end end, r.body),
    (select c.id from public.contacts c where c.id = r.contact_id), auth.uid());
  return r;
end $$;
revoke all on function public._agent_lessons_log() from public, anon, authenticated;
drop trigger if exists agent_lessons_log on public.agent_lessons;
create trigger agent_lessons_log before insert or update or delete on public.agent_lessons for each row execute function public._agent_lessons_log();
