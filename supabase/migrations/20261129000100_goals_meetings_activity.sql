-- Staff performance: goals & KPIs per employee, meeting agendas pushed to staff, and a click-by-click activity log.
--  * staff_goals / goal_updates: targets set by the owner (staff.manage); each person sees their own and records progress.
--    Some goals count themselves from data already in the hub (posts published, calls from social media, tasks done, hours…).
--  * meetings / meeting_attendees: an agenda is published to the people invited; each confirms they read it.
--  * activity_events: pages opened and buttons/links clicked in the dashboard, to the second. Never what is typed.
--    Kept 13 months, then deleted automatically. Staff are told about it once (profiles.activity_notice_at).

-- ───────────────────────────── Goals & KPIs ─────────────────────────────
create table if not exists public.staff_goals (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  title         text not null check (length(trim(title)) between 1 and 200),
  description   text,
  category      text not null default 'growth' check (category in ('growth', 'content', 'leads', 'sales', 'clients', 'quality', 'learning', 'admin', 'other')),
  channel       text,                                     -- TikTok, YouTube, Instagram…
  unit          text,                                     -- followers, videos, calls, hours, %
  measure       text not null default 'total' check (measure in ('total', 'gain', 'max')),  -- reach a total / grow by / stay at or below
  baseline      numeric not null default 0,
  target        numeric not null,
  current       numeric,                                  -- latest recorded value (manual goals)
  source        text not null default 'manual' check (source in ('manual', 'posts_published', 'new_followers', 'social_calls', 'calls_logged', 'tasks_done', 'active_hours', 'consults_paid')),
  period_start  date not null,
  period_end    date not null,
  weight        int not null default 1 check (weight between 1 and 10),
  status        text not null default 'active' check (status in ('active', 'achieved', 'missed', 'cancelled')),
  created_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (period_end >= period_start)
);
create index if not exists staff_goals_user on public.staff_goals (user_id, period_end desc);
drop trigger if exists staff_goals_touch on public.staff_goals;
create trigger staff_goals_touch before update on public.staff_goals for each row execute function public.touch_updated_at();

create table if not exists public.goal_updates (
  id           uuid primary key default gen_random_uuid(),
  goal_id      uuid not null references public.staff_goals(id) on delete cascade,
  value        numeric not null,
  note         text check (length(note) <= 1000),
  recorded_on  date not null default ((now() at time zone 'America/Edmonton')::date),
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists goal_updates_goal on public.goal_updates (goal_id, recorded_on desc, created_at desc);

alter table public.staff_goals enable row level security;
alter table public.goal_updates enable row level security;
drop policy if exists staff_goals_select on public.staff_goals;
create policy staff_goals_select on public.staff_goals for select to authenticated
  using (public.is_staff() and (user_id = auth.uid() or public.has_perm('staff.manage')));
drop policy if exists staff_goals_write on public.staff_goals;
create policy staff_goals_write on public.staff_goals for all to authenticated
  using (public.has_perm('staff.manage')) with check (public.has_perm('staff.manage'));

drop policy if exists goal_updates_select on public.goal_updates;
create policy goal_updates_select on public.goal_updates for select to authenticated
  using (exists (select 1 from public.staff_goals g where g.id = goal_id));      -- staff_goals RLS decides
drop policy if exists goal_updates_insert on public.goal_updates;
create policy goal_updates_insert on public.goal_updates for insert to authenticated
  with check (public.is_staff() and created_by = auth.uid()
    and exists (select 1 from public.staff_goals g where g.id = goal_id and (g.user_id = auth.uid() or public.has_perm('staff.manage'))));
drop policy if exists goal_updates_delete on public.goal_updates;
create policy goal_updates_delete on public.goal_updates for delete to authenticated
  using (public.has_perm('staff.manage') or (public.is_staff() and created_by = auth.uid()));

-- The goal's current value follows its latest progress update.
create or replace function public._goal_sync_current() returns trigger language plpgsql security definer set search_path = public as $$
declare g uuid := coalesce(new.goal_id, old.goal_id);
begin
  update public.staff_goals set current = (select u.value from public.goal_updates u where u.goal_id = g order by u.recorded_on desc, u.created_at desc limit 1)
   where id = g;
  return null;
end $$;
drop trigger if exists goal_updates_sync on public.goal_updates;
create trigger goal_updates_sync after insert or delete on public.goal_updates for each row execute function public._goal_sync_current();

-- Value of a goal that counts itself, for its period (Alberta days).
create or replace function public._goal_auto_value(g public.staff_goals) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare f timestamptz := (g.period_start::timestamp at time zone 'America/Edmonton');
        t timestamptz := ((g.period_end + 1)::timestamp at time zone 'America/Edmonton');
        ch text := lower(split_part(coalesce(g.channel, ''), ' ', 1));
begin
  return case g.source
    when 'posts_published' then (select count(*) from public.content_posts p where p.status = 'posted' and p.posted_at >= f and p.posted_at < t
        and (p.assignee_id = g.user_id or p.created_by = g.user_id) and (ch = '' or exists (select 1 from unnest(p.platforms) x where lower(x) like ch || '%')))
    when 'new_followers' then (select coalesce(sum(p.new_followers), 0) from public.content_posts p where p.status = 'posted' and p.posted_at >= f and p.posted_at < t
        and (p.assignee_id = g.user_id or p.created_by = g.user_id) and (ch = '' or exists (select 1 from unnest(p.platforms) x where lower(x) like ch || '%')))
    when 'social_calls' then (select count(*) from public.calls c where c.occurred_at >= f and c.occurred_at < t
        and (case when ch = '' then c.source in ('tiktok', 'facebook', 'instagram', 'youtube', 'whatsapp') else c.source = ch end))
    when 'calls_logged' then (select count(*) from public.calls c where c.created_by = g.user_id and c.occurred_at >= f and c.occurred_at < t)
    when 'tasks_done' then (select count(*) from public.tasks k where k.assigned_to = g.user_id and k.done and k.done_at >= f and k.done_at < t)
    when 'active_hours' then (select round(coalesce(sum(w.active_seconds), 0) / 3600.0, 1) from public.work_sessions w where w.user_id = g.user_id and w.started_at >= f and w.started_at < t)
    when 'consults_paid' then (select count(*) from public.pending_bookings b where b.status = 'paid' and b.paid_at >= f and b.paid_at < t)
  end;
end $$;

-- Values of the self-counting goals the caller may see: {goal_id: value}.
create or replace function public.goal_auto_values(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(g.id, public._goal_auto_value(g)), '{}'::jsonb)
    from public.staff_goals g
   where g.id = any(p_ids) and g.source <> 'manual' and public.is_staff()
     and (g.user_id = auth.uid() or public.has_perm('staff.manage'))
$$;

-- ───────────────────────────── Meetings ─────────────────────────────
create table if not exists public.meetings (
  id                uuid primary key default gen_random_uuid(),
  title             text not null check (length(trim(title)) between 1 and 200),
  purpose           text,
  starts_at         timestamptz not null,
  duration_min      int not null default 30 check (duration_min between 5 and 600),
  location          text,
  teams             boolean not null default true,
  join_url          text,
  outlook_event_id  text,
  agenda            jsonb not null default '[]'::jsonb,   -- [{title, owner_id, minutes, notes}]
  minutes           text,                                 -- what was decided (after the meeting)
  status            text not null default 'draft' check (status in ('draft', 'published', 'done', 'cancelled')),
  published_at      timestamptz,
  created_by        uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists meetings_when on public.meetings (starts_at desc);
drop trigger if exists meetings_touch on public.meetings;
create trigger meetings_touch before update on public.meetings for each row execute function public.touch_updated_at();

create table if not exists public.meeting_attendees (
  meeting_id  uuid not null references public.meetings(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  read_at     timestamptz,
  response    text check (response in ('yes', 'no', 'maybe')),
  comment     text check (length(comment) <= 2000),
  primary key (meeting_id, user_id)
);
create index if not exists meeting_attendees_user on public.meeting_attendees (user_id, read_at);

create or replace function public.is_meeting_attendee(p_meeting uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.meeting_attendees a where a.meeting_id = p_meeting and a.user_id = auth.uid())
$$;

alter table public.meetings enable row level security;
alter table public.meeting_attendees enable row level security;
drop policy if exists meetings_select on public.meetings;
create policy meetings_select on public.meetings for select to authenticated
  using (public.has_perm('staff.manage') or (public.is_staff() and status <> 'draft' and public.is_meeting_attendee(id)));
drop policy if exists meetings_write on public.meetings;
create policy meetings_write on public.meetings for all to authenticated
  using (public.has_perm('staff.manage')) with check (public.has_perm('staff.manage'));
drop policy if exists meeting_attendees_select on public.meeting_attendees;
create policy meeting_attendees_select on public.meeting_attendees for select to authenticated
  using (public.has_perm('staff.manage') or (public.is_staff() and public.is_meeting_attendee(meeting_id)));
drop policy if exists meeting_attendees_write on public.meeting_attendees;
create policy meeting_attendees_write on public.meeting_attendees for all to authenticated
  using (public.has_perm('staff.manage')) with check (public.has_perm('staff.manage'));

-- An attendee confirms they read the agenda, says if they will attend, and can add a comment or topic.
create or replace function public.meeting_ack(p_meeting uuid, p_response text default null, p_comment text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  update public.meeting_attendees set read_at = coalesce(read_at, now()),
         response = coalesce(nullif(p_response, ''), response),
         comment = case when p_comment is null then comment else nullif(left(trim(p_comment), 2000), '') end
   where meeting_id = p_meeting and user_id = auth.uid();
  if not found then raise exception 'You are not invited to this meeting.'; end if;
end $$;

-- Action items from a meeting become tasks linked to it.
alter table public.tasks add column if not exists meeting_id uuid references public.meetings(id) on delete set null;

-- ───────────────────────────── Activity log ─────────────────────────────
create table if not exists public.activity_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  session_id  uuid,                    -- the dashboard visit (work_sessions.id)
  at          timestamptz not null,
  kind        text not null check (kind in ('open', 'page', 'click', 'away', 'back', 'idle', 'active', 'signout')),
  page        text,
  label       text,
  target      text
);
create index if not exists activity_events_user_at on public.activity_events (user_id, at desc);
create index if not exists activity_events_at on public.activity_events (at desc);
alter table public.activity_events enable row level security;
drop policy if exists activity_events_select on public.activity_events;
create policy activity_events_select on public.activity_events for select to authenticated
  using (public.is_staff() and (user_id = auth.uid() or public.has_perm('staff.manage')));
-- Rows are written only through track_events.

create or replace function public.track_events(p_session uuid, p_events jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  if jsonb_typeof(p_events) <> 'array' then return; end if;
  insert into public.activity_events (user_id, session_id, at, kind, page, label, target)
  select auth.uid(), p_session,
         least(greatest(coalesce((e->>'at')::timestamptz, now()), now() - interval '2 days'), now()),
         e->>'kind', left(e->>'page', 80), left(e->>'label', 120), left(e->>'target', 160)
    from (select value e from jsonb_array_elements(p_events) limit 300) x
   where e->>'kind' in ('open', 'page', 'click', 'away', 'back', 'idle', 'active', 'signout');
end $$;

-- Team overview for a date range (Alberta days): time, sign-ins, clicks, first/last seen and busiest hours per person.
create or replace function public.activity_summary(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f timestamptz := (p_from::timestamp at time zone 'America/Edmonton');
        t timestamptz := ((p_to + 1)::timestamp at time zone 'America/Edmonton');
begin
  if not public.has_perm('staff.manage') then raise exception 'Only the owner can see the whole team.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'user_id', p.id,
      'active_seconds', coalesce((select sum(w.active_seconds) from public.work_sessions w where w.user_id = p.id and w.started_at >= f and w.started_at < t), 0),
      'visits', (select count(*) from public.work_sessions w where w.user_id = p.id and w.started_at >= f and w.started_at < t),
      'signins', (select count(distinct coalesce(w.auth_session, w.id)) from public.work_sessions w where w.user_id = p.id and w.started_at >= f and w.started_at < t),
      'days', (select count(distinct (w.started_at at time zone 'America/Edmonton')::date) from public.work_sessions w where w.user_id = p.id and w.started_at >= f and w.started_at < t and w.active_seconds > 0),
      'first_seen', (select min(w.started_at) from public.work_sessions w where w.user_id = p.id and w.started_at >= f and w.started_at < t),
      'last_seen', (select max(w.last_seen_at) from public.work_sessions w where w.user_id = p.id and w.started_at >= f and w.started_at < t),
      'clicks', (select count(*) from public.activity_events a where a.user_id = p.id and a.at >= f and a.at < t and a.kind = 'click'),
      'pages', (select count(*) from public.activity_events a where a.user_id = p.id and a.at >= f and a.at < t and a.kind = 'page'),
      'heat', coalesce((select jsonb_object_agg(k, n) from (
          select extract(isodow from a.at at time zone 'America/Edmonton')::int || '-' || extract(hour from a.at at time zone 'America/Edmonton')::int k, count(*) n
            from public.activity_events a where a.user_id = p.id and a.at >= f and a.at < t and a.kind = 'click' group by 1) h), '{}'::jsonb)
    ) order by p.full_name)
    from public.profiles p where p.active and p.role <> 'client' and public.is_company_email(p.email)), '[]'::jsonb);
end $$;

-- One-time notice to staff that their dashboard activity is recorded (Alberta PIPA: employees are told what is collected and why).
alter table public.profiles add column if not exists activity_notice_at timestamptz;
create or replace function public.ack_activity_notice() returns void
language sql security definer set search_path = public as $$
  update public.profiles set activity_notice_at = coalesce(activity_notice_at, now()) where id = auth.uid() and public.is_staff()
$$;

-- Keep the click log 13 months.
do $$ begin
  perform cron.unschedule('activity-events-retention') where exists (select 1 from cron.job where jobname = 'activity-events-retention');
  perform cron.schedule('activity-events-retention', '17 9 * * *', 'delete from public.activity_events where at < now() - interval ''13 months''');
end $$;

revoke all on function public._goal_sync_current(), public._goal_auto_value(public.staff_goals) from public, anon, authenticated;
revoke all on function public.goal_auto_values(uuid[]), public.is_meeting_attendee(uuid), public.meeting_ack(uuid, text, text),
  public.track_events(uuid, jsonb), public.activity_summary(date, date), public.ack_activity_notice() from public, anon;
grant execute on function public.goal_auto_values(uuid[]), public.is_meeting_attendee(uuid), public.meeting_ack(uuid, text, text),
  public.track_events(uuid, jsonb), public.activity_summary(date, date), public.ack_activity_notice() to authenticated;

notify pgrst, 'reload schema';
