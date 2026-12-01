-- My Desk on the dashboard: each person's own widgets (clocks, weather, to-dos, notes, daily verse or quote).
-- One row per person; only they can see or change it.
create table if not exists public.staff_desk (
  user_id     uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  settings    jsonb not null default '{}'::jsonb,
  todos       jsonb not null default '[]'::jsonb,
  notes       text,
  updated_at  timestamptz not null default now()
);
alter table public.staff_desk enable row level security;
drop policy if exists desk_own on public.staff_desk;
create policy desk_own on public.staff_desk for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop trigger if exists staff_desk_touch on public.staff_desk;
create trigger staff_desk_touch before update on public.staff_desk for each row execute function public.touch_updated_at();

-- Marketing content sent for approval (with "Ask for approval", or automatically when the finished video is put in
-- "Final video" on its script) notifies everyone who approves: bell, live pop-up and the sign-in summary.
create or replace function public._notify_content_approval() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status = 'for_approval' and (tg_op = 'INSERT' or old.status is distinct from 'for_approval') then
    for r in select p.id from public.profiles p
              where coalesce(p.active, true) and (p.role = 'owner' or exists (select 1 from public.role_permissions rp where rp.role = p.role and rp.permission = 'marketing.approve'))
    loop
      perform public._notify(r.id, 'approval', 'Waiting for your approval: ' || new.title,
        'Watch it on the Marketing page and approve it before it is posted.', '#/marketing');
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists content_posts_approval_notify on public.content_posts;
create trigger content_posts_approval_notify after insert or update of status on public.content_posts
  for each row execute function public._notify_content_approval();
