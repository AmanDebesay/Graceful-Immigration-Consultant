-- 1. Meetings: the office admin / assistant can schedule meetings too (new permission meetings.manage), and the minutes
--    are posted to the attendees: each one is notified, sees them as new in Meetings and confirms they read them.
--    Action items in the minutes become tasks for the person named.
-- 2. Video scripts: the marketing person (marketing.edit) writes her own scripts, edits and deletes them, and posts them
--    for approval. The owner and the office admin (marketing.approve) approve; she is notified clearly.

insert into public.permissions (key, label, category) values
  ('meetings.manage', 'Schedule team meetings, send agendas and post minutes', 'Team')
on conflict (key) do nothing;
insert into public.role_permissions (role, permission) values
  ('assistant', 'meetings.manage'), ('assistant', 'marketing.view'), ('assistant', 'marketing.approve')
on conflict do nothing;

-- ───────────────────────────── Meetings ─────────────────────────────
alter table public.meetings add column if not exists minutes_json jsonb;               -- the formal minutes (summary, discussion, decisions, actions, next meeting)
alter table public.meetings add column if not exists minutes_posted_at timestamptz;
alter table public.meetings add column if not exists minutes_posted_by uuid references public.profiles(id) on delete set null;
alter table public.meeting_attendees add column if not exists minutes_read_at timestamptz;

create or replace function public.can_manage_meetings() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_perm('staff.manage') or public.has_perm('meetings.manage')
$$;

drop policy if exists meetings_select on public.meetings;
create policy meetings_select on public.meetings for select to authenticated
  using (public.can_manage_meetings() or (public.is_staff() and status <> 'draft' and public.is_meeting_attendee(id)));
drop policy if exists meetings_write on public.meetings;
create policy meetings_write on public.meetings for all to authenticated
  using (public.can_manage_meetings()) with check (public.can_manage_meetings());
drop policy if exists meeting_attendees_select on public.meeting_attendees;
create policy meeting_attendees_select on public.meeting_attendees for select to authenticated
  using (public.can_manage_meetings() or (public.is_staff() and public.is_meeting_attendee(meeting_id)));
drop policy if exists meeting_attendees_write on public.meeting_attendees;
create policy meeting_attendees_write on public.meeting_attendees for all to authenticated
  using (public.can_manage_meetings()) with check (public.can_manage_meetings());

-- Posts the minutes: saves them, marks the meeting as held, makes a task for each action item and notifies every attendee.
-- p_actions: [{ "title": "...", "user_id": "uuid", "due": "YYYY-MM-DD" }]
create or replace function public.meeting_post_minutes(p_meeting uuid, p_minutes text, p_data jsonb default null, p_actions jsonb default '[]'::jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare m record; a jsonb; n int := 0; u uuid; d date; r record;
begin
  if not public.can_manage_meetings() then raise exception 'Not allowed'; end if;
  select * into m from public.meetings where id = p_meeting;
  if not found then raise exception 'Meeting not found.'; end if;
  if m.status = 'draft' then raise exception 'Publish the meeting first.'; end if;
  if coalesce(trim(p_minutes), '') = '' then raise exception 'Write the minutes first.'; end if;
  update public.meetings set minutes = left(trim(p_minutes), 60000), minutes_json = p_data, minutes_posted_at = now(), minutes_posted_by = auth.uid(),
         status = case when status = 'published' then 'done' else status end
   where id = p_meeting;
  update public.meeting_attendees set minutes_read_at = null where meeting_id = p_meeting;
  for a in select * from jsonb_array_elements(case when jsonb_typeof(p_actions) = 'array' then p_actions else '[]'::jsonb end) loop
    continue when coalesce(trim(a->>'title'), '') = '';
    u := null; d := null;
    begin u := (a->>'user_id')::uuid; exception when others then u := null; end;
    continue when u is null or not exists (select 1 from public.profiles p where p.id = u and p.role <> 'client');
    begin d := nullif(a->>'due', '')::date; exception when others then d := null; end;
    insert into public.tasks (title, assigned_to, due_date, created_by, meeting_id, details)
    values (left(trim(a->>'title'), 300), u, d, auth.uid(), p_meeting, 'Action item from the meeting “' || m.title || '” (' || to_char(m.starts_at at time zone 'America/Edmonton', 'Mon DD, YYYY') || ').');
    n := n + 1;
  end loop;
  for r in select user_id from public.meeting_attendees where meeting_id = p_meeting loop
    perform public._notify(r.user_id, 'meeting', 'Meeting minutes posted: ' || m.title,
      'Read the summary, the decisions and your action items, then confirm you read them.', '#/meetings/' || p_meeting);
  end loop;
  insert into public.audit_log (actor_id, action, entity, entity_id, details) values (auth.uid(), 'meeting_minutes_posted', 'meeting', p_meeting::text, jsonb_build_object('tasks', n));
  return n;
end $$;

-- An attendee confirms they read the minutes.
create or replace function public.meeting_minutes_read(p_meeting uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  update public.meeting_attendees set minutes_read_at = now(), read_at = coalesce(read_at, now()) where meeting_id = p_meeting and user_id = auth.uid();
end $$;

revoke all on function public.can_manage_meetings(), public.meeting_post_minutes(uuid, text, jsonb, jsonb), public.meeting_minutes_read(uuid) from public, anon;
grant execute on function public.can_manage_meetings(), public.meeting_post_minutes(uuid, text, jsonb, jsonb), public.meeting_minutes_read(uuid) to authenticated;

-- ───────────────────────────── Video scripts ─────────────────────────────
alter table public.video_scripts drop constraint if exists video_scripts_status_check;
alter table public.video_scripts add constraint video_scripts_status_check check (status in ('draft', 'review', 'ready', 'filming', 'editing', 'done'));
alter table public.video_scripts add column if not exists approved_at timestamptz;
alter table public.video_scripts add column if not exists approved_by uuid references public.profiles(id) on delete set null;
alter table public.video_scripts add column if not exists review_note text;      -- the approver's note (approval message or changes asked)
alter table public.video_scripts add column if not exists review_at timestamptz;

drop policy if exists vs_select on public.video_scripts;
create policy vs_select on public.video_scripts for select to authenticated
  using (public.has_perm('marketing.approve') or (public.has_perm('marketing.view') and (status <> 'draft' or created_by = auth.uid())));
drop policy if exists vs_write on public.video_scripts;
drop policy if exists vs_insert on public.video_scripts;
create policy vs_insert on public.video_scripts for insert to authenticated
  with check (public.has_perm('marketing.approve') or (public.has_perm('marketing.edit') and created_by = auth.uid()));
drop policy if exists vs_update on public.video_scripts;
create policy vs_update on public.video_scripts for update to authenticated
  using (public.has_perm('marketing.approve') or (public.has_perm('marketing.edit') and (created_by = auth.uid() or assignee_id = auth.uid())))
  with check (public.has_perm('marketing.approve') or (public.has_perm('marketing.edit') and (created_by = auth.uid() or assignee_id = auth.uid())));
drop policy if exists vs_delete on public.video_scripts;
create policy vs_delete on public.video_scripts for delete to authenticated
  using (public.has_perm('marketing.approve') or (public.has_perm('marketing.edit') and created_by = auth.uid()));

-- Only approvers approve: anyone else's edits keep the approval fields, and a draft they post goes to "Waiting for approval".
create or replace function public._video_script_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.has_perm('marketing.approve') then return new; end if;
  if tg_op = 'INSERT' then
    new.approved_at := null; new.approved_by := null; new.review_note := null; new.review_at := null;
    if new.status <> 'draft' then new.status := 'draft'; end if;
    return new;
  end if;
  new.approved_at := old.approved_at; new.approved_by := old.approved_by; new.review_note := old.review_note; new.review_at := old.review_at;
  if new.status = 'ready' and old.status in ('draft', 'review') and old.approved_at is null then new.status := 'review'; end if;
  return new;
end $$;
drop trigger if exists video_scripts_guard on public.video_scripts;
create trigger video_scripts_guard before insert or update on public.video_scripts for each row execute function public._video_script_guard();

-- Posted for approval: everyone who approves is notified.
create or replace function public._notify_script_review() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status = 'review' and old.status is distinct from 'review' then
    for r in select p.id from public.profiles p
              where coalesce(p.active, true) and (p.role = 'owner' or exists (select 1 from public.role_permissions rp where rp.role = p.role and rp.permission = 'marketing.approve'))
    loop
      perform public._notify(r.id, 'approval', 'Video script waiting for your approval: ' || new.title,
        coalesce(left(new.main_message, 200), 'Open it in Video Scripts and approve it.'), '#/scripts/' || new.id);
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists video_scripts_review_notify on public.video_scripts;
create trigger video_scripts_review_notify after update of status on public.video_scripts for each row execute function public._notify_script_review();

-- Approve, or ask for changes. The writer and the person making the video are notified.
create or replace function public.video_script_review(p_id uuid, p_ok boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare s record; who text; u uuid;
begin
  if not public.has_perm('marketing.approve') then raise exception 'Only the owner or the office admin can approve scripts.'; end if;
  select * into s from public.video_scripts where id = p_id;
  if not found then raise exception 'Script not found.'; end if;
  select coalesce(full_name, email) into who from public.profiles where id = auth.uid();
  if p_ok then
    update public.video_scripts set approved_at = now(), approved_by = auth.uid(), review_note = nullif(left(trim(coalesce(p_note, '')), 2000), ''), review_at = now(),
           status = case when status in ('draft', 'review') then 'ready' else status end,
           published_at = coalesce(published_at, now())
     where id = p_id;
  else
    if coalesce(trim(p_note), '') = '' then raise exception 'Say what to change.'; end if;
    update public.video_scripts set approved_at = null, approved_by = null, review_note = left(trim(p_note), 2000), review_at = now(),
           status = case when status = 'review' then 'draft' else status end
     where id = p_id;
  end if;
  for u in select distinct x from unnest(array[s.created_by, s.assignee_id]) x where x is not null loop
    if p_ok then
      perform public._notify(u, 'approval', '✅ Approved: ' || s.title,
        'Approved by ' || coalesce(who, 'the office') || '. You can go ahead: film it, edit it and post it.' || coalesce(' Note: ' || nullif(trim(coalesce(p_note, '')), ''), ''), '#/scripts/' || p_id);
    else
      perform public._notify(u, 'approval', '✏️ Changes asked: ' || s.title, coalesce(who, 'The office') || ': ' || left(trim(p_note), 300), '#/scripts/' || p_id);
    end if;
  end loop;
  insert into public.audit_log (actor_id, action, entity, entity_id, details) values (auth.uid(), case when p_ok then 'video_script_approved' else 'video_script_changes' end, 'video_script', p_id::text, '{}');
end $$;
revoke all on function public.video_script_review(uuid, boolean, text) from public, anon;
grant execute on function public.video_script_review(uuid, boolean, text) to authenticated;

-- Progress only after the script is published or approved (not while it waits for approval).
create or replace function public.video_script_progress(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.has_perm('marketing.edit') or public.has_perm('marketing.approve')) then raise exception 'Not allowed'; end if;
  if p_status not in ('ready', 'filming', 'editing', 'done') then raise exception 'Unknown step.'; end if;
  update public.video_scripts set status = p_status where id = p_id and status not in ('draft', 'review');
  if not found then raise exception 'Script not found, or it is not approved yet.'; end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, details) values (auth.uid(), 'video_script_' || p_status, 'video_script', p_id::text, '{}');
end $$;

notify pgrst, 'reload schema';

-- Scripts the owner already published count as approved.
update public.video_scripts set approved_at = coalesce(published_at, updated_at), approved_by = created_by where status not in ('draft', 'review') and approved_at is null;

-- ───────────────────────────── My Development: the guided plan ─────────────────────────────
-- The guided template's answers for a goal: { strengths, improve, vision, resources, measure, checkin }
alter table public.pd_goals add column if not exists plan jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';
