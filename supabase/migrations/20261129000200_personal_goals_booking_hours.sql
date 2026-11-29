-- 1) Personal goals: each employee can set their own goals next to the standard goals the owner expects.
--    Standard goals are set only by the owner (staff.manage); personal goals by the employee (or the owner).
-- 2) Live tracking: goal changes and progress updates are pushed to open Goals pages (Supabase Realtime, RLS applies).
-- 3) Online booking hours, set in Business Settings: the website offers only these hours where the Outlook calendar is free.

alter table public.staff_goals add column if not exists kind text not null default 'standard' check (kind in ('standard', 'personal'));

drop policy if exists staff_goals_write on public.staff_goals;
drop policy if exists staff_goals_manage on public.staff_goals;
create policy staff_goals_manage on public.staff_goals for all to authenticated
  using (public.has_perm('staff.manage')) with check (public.has_perm('staff.manage'));
drop policy if exists staff_goals_own_insert on public.staff_goals;
create policy staff_goals_own_insert on public.staff_goals for insert to authenticated
  with check (public.is_staff() and user_id = auth.uid() and kind = 'personal');
drop policy if exists staff_goals_own_update on public.staff_goals;
create policy staff_goals_own_update on public.staff_goals for update to authenticated
  using (public.is_staff() and user_id = auth.uid() and kind = 'personal') with check (user_id = auth.uid() and kind = 'personal');
drop policy if exists staff_goals_own_delete on public.staff_goals;
create policy staff_goals_own_delete on public.staff_goals for delete to authenticated
  using (public.is_staff() and user_id = auth.uid() and kind = 'personal');

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'staff_goals') then
    alter publication supabase_realtime add table public.staff_goals; end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'goal_updates') then
    alter publication supabase_realtime add table public.goal_updates; end if;
end $$;

-- days: weekday (0 = Sunday … 6 = Saturday) -> open ranges in Alberta time; a day with no ranges is closed.
alter table public.org_settings add column if not exists booking_rules jsonb not null default
  '{"days":{"1":[["09:00","17:00"]],"2":[["09:00","17:00"]],"3":[["09:00","17:00"]],"4":[["09:00","17:00"]],"5":[["09:00","17:00"]]},
    "lead_hours":12,"ahead_days":60,"buffer_min":15,"step_min":30,"holidays":true,"closed":[]}'::jsonb;

notify pgrst, 'reload schema';
