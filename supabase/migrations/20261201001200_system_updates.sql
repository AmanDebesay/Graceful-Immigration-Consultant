-- System updates: plain-language messages to the team about what changed in the dashboard and how to use it.
-- Drafted automatically from the dashboard's change history (the system-updates function), reviewed and approved by the
-- owner, then sent: each team member in the audience gets a notification and can read it on the System updates page.
create table if not exists public.system_updates (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 3 and 200),
  body        text not null,
  audience    text[] not null default '{}',          -- roles; empty = everyone on the team
  status      text not null default 'draft' check (status in ('draft', 'sent', 'dismissed')),
  from_sha    text,
  to_sha      text,
  changes     jsonb not null default '[]'::jsonb,    -- the change notes it was written from
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  sent_by     uuid references public.profiles(id) on delete set null
);
create index if not exists system_updates_when on public.system_updates (status, created_at desc);
alter table public.system_updates enable row level security;
drop policy if exists su_select on public.system_updates;
create policy su_select on public.system_updates for select to authenticated using (
  public.my_role() = 'owner' or (public.is_staff() and status = 'sent' and (audience = '{}' or public.my_role()::text = any(audience))));
drop policy if exists su_owner on public.system_updates;
create policy su_owner on public.system_updates for update to authenticated using (public.my_role() = 'owner' and status = 'draft') with check (public.my_role() = 'owner');

-- Approve & send (owner only): mark it sent and notify everyone in the audience.
create or replace function public.system_update_send(p_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare u record; r record; n int := 0;
begin
  if public.my_role() <> 'owner' then raise exception 'Only the owner can send system updates.'; end if;
  update public.system_updates set status = 'sent', sent_at = now(), sent_by = auth.uid() where id = p_id and status = 'draft' returning * into u;
  if not found then raise exception 'This update was already sent or discarded.'; end if;
  for r in select id from public.profiles where active and role <> 'client' and id <> auth.uid()
            and (u.audience = '{}' or role::text = any(u.audience)) loop
    perform public._notify(r.id, 'update', 'System update: ' || u.title, 'See what is new in your dashboard and how to use it.', '#/updates/' || u.id);
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.system_update_send(uuid) to authenticated;
