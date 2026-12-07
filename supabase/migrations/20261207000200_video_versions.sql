-- Video scripts: the marketing workflow.
-- 1. The owner publishes the script to marketing.
-- 2. The marketing person reviews it, translates it and sends THEIR VERSION for approval: a video, typed text
--    (e.g. the translated script) and/or a PDF. Each send is a numbered version kept on the script.
-- 3. The owner (or whoever approves marketing) approves it, or comments what to change.
-- 4. The marketing person fixes it and sends the next version. Approved: they can post it.
-- Uploading a file no longer sends it for approval by itself; the marketing person clicks "Send for approval".

create table if not exists public.video_script_versions (
  id            uuid primary key default gen_random_uuid(),
  script_id     uuid not null references public.video_scripts(id) on delete cascade,
  version       int not null,
  text          text check (text is null or length(text) <= 60000),
  note          text check (note is null or length(note) <= 4000),
  media_ids     uuid[] not null default '{}',
  submitted_by  uuid references public.profiles(id),
  submitted_at  timestamptz not null default now(),
  decision      text check (decision in ('approved', 'changes')),
  decision_note text check (decision_note is null or length(decision_note) <= 4000),
  decided_by    uuid references public.profiles(id),
  decided_at    timestamptz,
  unique (script_id, version)
);
create index if not exists video_script_versions_s on public.video_script_versions (script_id, version);
alter table public.video_script_versions enable row level security;
drop policy if exists vsv_select on public.video_script_versions;
create policy vsv_select on public.video_script_versions for select to authenticated
  using (exists (select 1 from public.video_scripts s where s.id = script_id));
-- Written only through the two functions below.

-- The marketing person (who makes the video or wrote the script) or an approver sends a version for approval.
create or replace function public.video_version_submit(p_script uuid, p_text text, p_note text, p_media uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare s record; v int; vid uuid; post uuid;
begin
  select * into s from public.video_scripts where id = p_script for update;
  if s.id is null then raise exception 'Script not found.'; end if;
  if not (public.has_perm('marketing.approve') or (public.has_perm('marketing.edit') and auth.uid() in (s.assignee_id, s.created_by))) then
    raise exception 'Only the person making this video can send it for approval.';
  end if;
  if s.status in ('draft', 'review') then raise exception 'The script is not published to marketing yet.'; end if;
  if coalesce(trim(p_text), '') = '' and coalesce(array_length(p_media, 1), 0) = 0 then
    raise exception 'Add your version: type or paste the text, or choose the video or PDF.';
  end if;
  if exists (select 1 from unnest(coalesce(p_media, '{}')) m where not exists (select 1 from public.video_script_media x where x.id = m and x.script_id = p_script)) then
    raise exception 'A chosen file is not on this script.';
  end if;
  if exists (select 1 from public.video_script_versions where script_id = p_script and decision is null) then
    raise exception 'A version is already waiting for approval.';
  end if;
  select coalesce(max(version), 0) + 1 into v from public.video_script_versions where script_id = p_script;
  insert into public.video_script_versions (script_id, version, text, note, media_ids, submitted_by)
    values (p_script, v, nullif(trim(p_text), ''), nullif(trim(p_note), ''), coalesce(p_media, '{}'), auth.uid()) returning id into vid;
  post := s.content_post_id;
  if post is null then
    insert into public.content_posts (title, kind, platforms, status, planned_on, notes, assignee_id)
      values (s.title, 'video', s.platforms, 'for_approval', s.due_date, 'From script ' || s.number, coalesce(s.assignee_id, auth.uid())) returning id into post;
    update public.video_scripts set content_post_id = post where id = p_script;
  else
    -- approved_by is left as is: the content guard lets only approvers change it; the new decision sets it.
    update public.content_posts set status = 'for_approval', review_note = null where id = post and status <> 'posted';
  end if;
  return vid;
end $$;

-- The approver approves the version or asks for changes (with a comment). The marketing person is notified
-- (through the content decision trigger), and the Marketing item follows.
create or replace function public.video_version_decide(p_version uuid, p_ok boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare r record; s record;
begin
  if not public.has_perm('marketing.approve') then raise exception 'Only the RCIC can approve marketing content.'; end if;
  select * into r from public.video_script_versions where id = p_version for update;
  if r.id is null then raise exception 'Version not found.'; end if;
  if r.decision is not null then raise exception 'This version was already decided.'; end if;
  if not p_ok and coalesce(trim(p_note), '') = '' then raise exception 'Say what to change.'; end if;
  update public.video_script_versions set decision = case when p_ok then 'approved' else 'changes' end,
    decision_note = nullif(trim(p_note), ''), decided_by = auth.uid(), decided_at = now() where id = p_version;
  select * into s from public.video_scripts where id = r.script_id;
  if s.content_post_id is not null then
    update public.content_posts set status = case when p_ok then 'approved' else 'rejected' end,
      review_note = nullif(trim(p_note), ''), approved_by = case when p_ok then auth.uid() end, approved_at = case when p_ok then now() end
     where id = s.content_post_id and status <> 'posted';
  end if;
end $$;

revoke all on function public.video_version_submit(uuid, text, text, uuid[]), public.video_version_decide(uuid, boolean, text) from public, anon;
grant execute on function public.video_version_submit(uuid, text, text, uuid[]), public.video_version_decide(uuid, boolean, text) to authenticated;

-- Waiting-for-approval notices for a script's version open the script, not the Marketing page.
create or replace function public._notify_content_approval() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; sc uuid; lnk text;
begin
  if new.status = 'for_approval' and (tg_op = 'INSERT' or old.status is distinct from 'for_approval') then
    select id into sc from public.video_scripts where content_post_id = new.id limit 1;
    lnk := case when sc is not null then '#/scripts/' || sc else '#/marketing' end;
    for r in select p.id from public.profiles p
              where coalesce(p.active, true) and p.id is distinct from auth.uid()
                and (p.role = 'owner' or exists (select 1 from public.role_permissions rp where rp.role = p.role and rp.permission = 'marketing.approve'))
    loop
      perform public._notify(r.id, 'approval', 'Waiting for your approval: ' || new.title,
        case when sc is not null then 'Marketing sent their version. Open the script to approve it or comment what to change.'
             else 'Watch it on the Marketing page and approve it before it is posted.' end, lnk);
    end loop;
  end if;
  return null;
end $$;

-- The decision notice tells them to send the next version.
create or replace function public._notify_content_decision() returns trigger language plpgsql security definer set search_path = public as $$
declare u uuid; sc record; lnk text;
begin
  if new.status in ('approved', 'rejected') and old.status is distinct from new.status then
    select id, created_by, assignee_id into sc from public.video_scripts where content_post_id = new.id limit 1;
    lnk := case when sc.id is not null then '#/scripts/' || sc.id else '#/marketing' end;
    for u in select distinct x from unnest(array[new.assignee_id, sc.assignee_id, sc.created_by]) x
              where x is not null and x is distinct from auth.uid() loop
      if new.status = 'approved' then
        perform public._notify(u, 'approval', '✅ Approved: ' || new.title,
          'You can post it now.' || coalesce(' Note: ' || nullif(trim(new.review_note), ''), ''), lnk);
      else
        perform public._notify(u, 'approval', '✏️ Changes asked: ' || new.title,
          coalesce(nullif(trim(new.review_note), ''), 'See the comment.') || ' Fix it and send the new version for approval.', lnk);
      end if;
    end loop;
  end if;
  return null;
end $$;
