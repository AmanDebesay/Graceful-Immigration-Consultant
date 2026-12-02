-- Documents still missing from a client: once a week a friendly reminder is drafted for the owner (Today → Client updates
-- to send) listing what the case checklist still needs. Time on a case: entries from the case timer, to bill hourly files.

create or replace function public.doc_reminder_sweep() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_week text := to_char((now() at time zone 'America/Edmonton')::date, 'IYYY-IW'); v_owner uuid;
begin
  for r in select c.id as contact_id, c.full_name, c.email, k.id as case_id, k.case_number,
                  string_agg('• ' || i.label, E'\n' order by i.sort) as list, count(*) as missing
           from public.case_checklist_items i
           join public.case_checklists l on l.id = i.checklist_id
           join public.cases k on k.id = l.case_id
           join public.contacts c on c.id = k.contact_id
           where i.stage = 'documents' and i.status = 'todo' and i.required and l.created_at < now() - interval '7 days'
             and k.status in ('open', 'in_progress') and coalesce(c.email, '') <> ''
             and not exists (select 1 from public.client_documents d where d.checklist_item_id = i.id)
           group by c.id, c.full_name, c.email, k.id, k.case_number loop
    insert into public.client_update_drafts (contact_id, case_id, event, subject, body)
    values (r.contact_id, r.case_id, 'docs:' || v_week, 'Documents we still need for your application (' || r.case_number || ')',
      'Dear ' || split_part(r.full_name, ' ', 1) || E',\n\nTo keep your application moving, we still need the following:\n\n' || r.list
      || E'\n\nYou can upload them securely in your client portal, or reply to this email with them attached. If anything is hard to get, let us know and we will help.\n\nThank you,\nGraceful Immigration Consultant Inc.')
    on conflict do nothing;
    if found then n := n + 1; end if;
  end loop;
  if n > 0 then
    select id into v_owner from public.profiles where role = 'owner' and active order by created_at limit 1;
    if v_owner is not null then perform public._notify(v_owner, 'update', n || ' document reminder' || case when n > 1 then 's' else '' end || ' ready to send', 'Clients with documents still missing: review them on Today', '#/today'); end if;
  end if;
  return n;
end $$;
revoke execute on function public.doc_reminder_sweep() from public, anon, authenticated;
select cron.unschedule('doc-reminders') where exists (select 1 from cron.job where jobname = 'doc-reminders');
select cron.schedule('doc-reminders', '0 15 * * 1', $$select public.doc_reminder_sweep()$$);   -- Mondays, 8 a.m. Alberta

create table if not exists public.time_entries (
  id          uuid primary key default gen_random_uuid(),
  case_id     uuid not null references public.cases(id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete set null,
  started_at  timestamptz not null,
  minutes     int not null check (minutes between 1 and 1440),
  note        text,
  billed      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists time_entries_case on public.time_entries (case_id, started_at desc);
alter table public.time_entries enable row level security;
drop policy if exists te_select on public.time_entries;
create policy te_select on public.time_entries for select to authenticated using (public.has_perm('crm.view'));
drop policy if exists te_insert on public.time_entries;
create policy te_insert on public.time_entries for insert to authenticated with check (public.has_perm('crm.edit') and user_id = auth.uid());
drop policy if exists te_update on public.time_entries;
create policy te_update on public.time_entries for update to authenticated using (public.has_perm('crm.edit')) with check (public.has_perm('crm.edit'));
drop policy if exists te_delete on public.time_entries;
create policy te_delete on public.time_entries for delete to authenticated using (user_id = auth.uid() or public.my_role() = 'owner');
