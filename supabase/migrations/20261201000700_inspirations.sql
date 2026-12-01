-- Team Inspiration on the dashboard: anyone on the team posts something inspiring (a quote, a verse, a thought,
-- a win), shown large on everyone's dashboard. Likes are a list of who liked it, changed only through inspiration_like.
create table if not exists public.inspirations (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body        text not null check (char_length(body) between 3 and 400),
  source      text check (char_length(source) <= 120),
  theme       text not null default 'navy' check (theme in ('navy', 'sunrise', 'forest', 'maple', 'plum')),
  liked_by    uuid[] not null default '{}',
  created_at  timestamptz not null default now()
);
create index if not exists inspirations_when on public.inspirations (created_at desc);
alter table public.inspirations enable row level security;
drop policy if exists insp_select on public.inspirations;
create policy insp_select on public.inspirations for select to authenticated using (public.is_staff());
drop policy if exists insp_insert on public.inspirations;
create policy insp_insert on public.inspirations for insert to authenticated with check (public.is_staff() and author_id = auth.uid() and liked_by = '{}');
drop policy if exists insp_delete on public.inspirations;
create policy insp_delete on public.inspirations for delete to authenticated using (author_id = auth.uid() or public.my_role() = 'owner');

create or replace function public.inspiration_like(p_id uuid) returns uuid[]
language plpgsql security definer set search_path = public as $$
declare v uuid[];
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  update public.inspirations
     set liked_by = case when auth.uid() = any(liked_by) then array_remove(liked_by, auth.uid()) else liked_by || auth.uid() end
   where id = p_id returning liked_by into v;
  if not found then raise exception 'Post not found.'; end if;
  return v;
end $$;
grant execute on function public.inspiration_like(uuid) to authenticated;
