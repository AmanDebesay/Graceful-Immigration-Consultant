-- Comments and questions on goals and video scripts. Anyone who can see the goal or script can post; the owner is
-- notified (red counts, bell, pop-up, and a Teams message when a staff member posts). Questions stay open until answered.
create table if not exists public.discussion_comments (
  id           uuid primary key default gen_random_uuid(),
  entity       text not null check (entity in ('goal', 'script')),
  entity_id    uuid not null,
  parent_id    uuid references public.discussion_comments(id) on delete cascade,
  kind         text not null default 'comment' check (kind in ('comment', 'question')),
  body         text not null check (length(trim(body)) between 1 and 4000),
  author_id    uuid default auth.uid() references public.profiles(id) on delete set null,
  resolved_at  timestamptz,
  resolved_by  uuid references public.profiles(id) on delete set null,
  edited_at    timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists discussion_comments_e on public.discussion_comments (entity, entity_id, created_at);
create index if not exists discussion_comments_t on public.discussion_comments (created_at desc);

create table if not exists public.discussion_reads (
  user_id       uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  entity        text not null,
  entity_id     uuid not null,
  last_read_at  timestamptz not null default now(),
  primary key (user_id, entity, entity_id)
);

alter table public.discussion_comments enable row level security;
alter table public.discussion_reads enable row level security;
-- Visible when the goal or script is visible to you (their own row rules apply inside these checks).
drop policy if exists dc_select on public.discussion_comments;
create policy dc_select on public.discussion_comments for select to authenticated using (public.is_staff() and (
  (entity = 'goal' and exists (select 1 from public.staff_goals g where g.id = entity_id)) or
  (entity = 'script' and exists (select 1 from public.video_scripts s where s.id = entity_id))));
drop policy if exists dc_insert on public.discussion_comments;
create policy dc_insert on public.discussion_comments for insert to authenticated with check (public.is_staff() and author_id = auth.uid() and resolved_at is null and (
  (entity = 'goal' and exists (select 1 from public.staff_goals g where g.id = entity_id)) or
  (entity = 'script' and exists (select 1 from public.video_scripts s where s.id = entity_id))));
drop policy if exists dc_update on public.discussion_comments;
create policy dc_update on public.discussion_comments for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
drop policy if exists dc_delete on public.discussion_comments;
create policy dc_delete on public.discussion_comments for delete to authenticated using (author_id = auth.uid() or public.has_perm('staff.manage'));
drop policy if exists dr_own on public.discussion_reads;
create policy dr_own on public.discussion_reads for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Mark a question answered (or open again): the person who asked, or the owner / RCIC.
create or replace function public.discussion_resolve(p_id uuid, p_resolved boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c public.discussion_comments;
begin
  select * into c from public.discussion_comments where id = p_id;
  if not found then raise exception 'Not found.'; end if;
  if not (c.author_id = auth.uid() or public.has_perm('staff.manage') or public.has_perm('marketing.approve')) then raise exception 'Not allowed'; end if;
  update public.discussion_comments set resolved_at = case when p_resolved then now() end, resolved_by = case when p_resolved then auth.uid() end where id = p_id;
end $$;

-- What is new for me: comments by others on goals/scripts I can see, since I last opened that thread (last 60 days).
create or replace function public.discussion_unread() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
    select c.id, c.entity, c.entity_id, c.kind, left(c.body, 140) as body, c.created_at, c.author_id,
           coalesce(g.title, s.title) as title, g.user_id as goal_user
      from public.discussion_comments c
      left join public.staff_goals g on c.entity = 'goal' and g.id = c.entity_id
      left join public.video_scripts s on c.entity = 'script' and s.id = c.entity_id
      left join public.discussion_reads r on r.user_id = auth.uid() and r.entity = c.entity and r.entity_id = c.entity_id
     where c.author_id is distinct from auth.uid() and c.created_at > now() - interval '60 days'
       and c.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
       and (g.id is not null or s.id is not null)
     limit 100) x
$$;
create or replace function public.discussion_mark_read(p_entity text, p_id uuid) returns void language sql security definer set search_path = public as $$
  insert into public.discussion_reads (user_id, entity, entity_id, last_read_at) values (auth.uid(), p_entity, p_id, now())
  on conflict (user_id, entity, entity_id) do update set last_read_at = now()
$$;

-- Teams message to the owner when a staff member (not the owner) posts.
create or replace function public._discussion_notify() returns trigger language plpgsql security definer set search_path = public, net as $$
declare url text; who text; what text; link text; card jsonb;
begin
  if public.has_perm('staff.manage') then return null; end if;
  select teams_webhook_url into url from public.integration_settings where id = 1;
  if coalesce(url, '') = '' then return null; end if;
  select coalesce(full_name, email) into who from public.profiles where id = new.author_id;
  if new.entity = 'goal' then
    select 'goal “' || title || '”', 'https://gracefulimmigration.ca/app/#/goals?u=' || user_id || '&c=' || id into what, link from public.staff_goals where id = new.entity_id;
  else
    select 'video script ' || number || ' “' || title || '”', 'https://gracefulimmigration.ca/app/#/scripts/' || id into what, link from public.video_scripts where id = new.entity_id;
  end if;
  card := jsonb_build_object('type', 'AdaptiveCard', '$schema', 'http://adaptivecards.io/schemas/adaptive-card.json', 'version', '1.4',
    'body', jsonb_build_array(
      jsonb_build_object('type', 'TextBlock', 'weight', 'Bolder', 'size', 'Medium', 'wrap', true, 'color', case when new.kind = 'question' then 'Attention' else 'Default' end,
        'text', case when new.kind = 'question' then '❓ ' || coalesce(who, 'A team member') || ' asked a question' else '💬 ' || coalesce(who, 'A team member') || ' commented' end),
      jsonb_build_object('type', 'TextBlock', 'wrap', true, 'spacing', 'Small', 'text', 'On the ' || coalesce(what, new.entity) || ':'),
      jsonb_build_object('type', 'TextBlock', 'wrap', true, 'text', left(new.body, 600))),
    'actions', jsonb_build_array(jsonb_build_object('type', 'Action.OpenUrl', 'title', 'Open in Practice Hub', 'url', coalesce(link, 'https://gracefulimmigration.ca/app/'))));
  perform net.http_post(url := url, body := jsonb_build_object('type', 'message', 'attachments', jsonb_build_array(jsonb_build_object('contentType', 'application/vnd.microsoft.card.adaptive', 'content', card))),
    headers := '{"Content-Type": "application/json"}'::jsonb);
  return null;
exception when others then return null;  -- a failed alert never blocks the comment
end $$;
drop trigger if exists discussion_notify on public.discussion_comments;
create trigger discussion_notify after insert on public.discussion_comments for each row execute function public._discussion_notify();

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'discussion_comments') then
    alter publication supabase_realtime add table public.discussion_comments; end if;
end $$;

revoke all on function public._discussion_notify() from public, anon, authenticated;
revoke all on function public.discussion_resolve(uuid, boolean), public.discussion_unread(), public.discussion_mark_read(text, uuid) from public, anon;
grant execute on function public.discussion_resolve(uuid, boolean), public.discussion_unread(), public.discussion_mark_read(text, uuid) to authenticated;

-- ───────────── Personal notifications ("Hey Diyna, check what is assigned to you") ─────────────
-- Filled automatically: a new goal set for you, a video script published to you, a reply to your comment, or a new
-- comment on your goal or script. Shown as a pop-up when you sign in, in the bell, and live while you are online.
create table if not exists public.user_notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text,
  link        text,
  actor_id    uuid references public.profiles(id) on delete set null,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists user_notifications_u on public.user_notifications (user_id, read_at, created_at desc);
alter table public.user_notifications enable row level security;
drop policy if exists un_own on public.user_notifications;
create policy un_own on public.user_notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists un_read on public.user_notifications;
create policy un_read on public.user_notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public._notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text) returns void
language sql security definer set search_path = public as $$
  insert into public.user_notifications (user_id, kind, title, body, link, actor_id)
  select p_user, p_kind, left(p_title, 200), left(p_body, 400), p_link, auth.uid()
   where p_user is not null and p_user is distinct from auth.uid()
$$;

create or replace function public._notify_goal() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'standard' then
    perform public._notify(new.user_id, 'goal', 'New goal for you: ' || new.title,
      'Target ' || trim(to_char(new.target, 'FM999,999,999.##')) || coalesce(' ' || new.unit, '') || ', ' || to_char(new.period_start, 'Mon DD') || ' – ' || to_char(new.period_end, 'Mon DD'),
      '#/goals?c=' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists staff_goals_notify on public.staff_goals;
create trigger staff_goals_notify after insert on public.staff_goals for each row execute function public._notify_goal();

create or replace function public._notify_script() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'ready' and old.status = 'draft' then
    perform public._notify(new.assignee_id, 'script', 'New video script for you: ' || new.title,
      coalesce(left(new.main_message, 200), '') || case when new.due_date is not null then ' · Due ' || to_char(new.due_date, 'Mon DD') else '' end, '#/scripts/' || new.id);
  elsif new.assignee_id is distinct from old.assignee_id and new.status <> 'draft' then
    perform public._notify(new.assignee_id, 'script', 'Video script assigned to you: ' || new.title, coalesce(left(new.main_message, 200), ''), '#/scripts/' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists video_scripts_notify on public.video_scripts;
create trigger video_scripts_notify after update on public.video_scripts for each row execute function public._notify_script();

create or replace function public._notify_comment() returns trigger language plpgsql security definer set search_path = public as $$
declare who text; owner uuid; ttl text; lnk text; parent_author uuid;
begin
  select coalesce(full_name, email) into who from public.profiles where id = new.author_id;
  if new.entity = 'goal' then select user_id, title, '#/goals?c=' || id into owner, ttl, lnk from public.staff_goals where id = new.entity_id;
  else select assignee_id, title, '#/scripts/' || id into owner, ttl, lnk from public.video_scripts where id = new.entity_id; end if;
  if new.parent_id is not null then
    select author_id into parent_author from public.discussion_comments where id = new.parent_id;
    perform public._notify(parent_author, 'reply', coalesce(who, 'Someone') || ' replied to you on “' || coalesce(ttl, '') || '”', left(new.body, 300), lnk);
  end if;
  if owner is distinct from parent_author then
    perform public._notify(owner, 'comment', coalesce(who, 'Someone') || case when new.kind = 'question' then ' asked a question on “' else ' commented on “' end || coalesce(ttl, '') || '”', left(new.body, 300), lnk);
  end if;
  return null;
end $$;
drop trigger if exists discussion_notify_people on public.discussion_comments;
create trigger discussion_notify_people after insert on public.discussion_comments for each row execute function public._notify_comment();

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'user_notifications') then
    alter publication supabase_realtime add table public.user_notifications; end if;
end $$;
revoke all on function public._notify(uuid, text, text, text, text), public._notify_goal(), public._notify_script(), public._notify_comment() from public, anon, authenticated;

notify pgrst, 'reload schema';
