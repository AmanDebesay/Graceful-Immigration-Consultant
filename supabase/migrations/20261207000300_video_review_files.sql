-- Video scripts: files put in "Marketing's version" without clicking "Send for approval" (or before that button
-- existed) can be approved, or changes asked, by the RCIC directly. The decision is recorded as a numbered version
-- (sent by whoever uploaded the files), so it shows on the script, on the files and in the version history.
create or replace function public.video_version_review_files(p_script uuid, p_media uuid[], p_ok boolean, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s record; v int; vid uuid; who uuid; at timestamptz; old_st text;
begin
  if not public.has_perm('marketing.approve') then raise exception 'Only the RCIC can approve marketing content.'; end if;
  select * into s from public.video_scripts where id = p_script for update;
  if s.id is null then raise exception 'Script not found.'; end if;
  if coalesce(array_length(p_media, 1), 0) = 0 then raise exception 'Choose the files to approve.'; end if;
  if exists (select 1 from unnest(p_media) m where not exists (select 1 from public.video_script_media x where x.id = m and x.script_id = p_script)) then
    raise exception 'A chosen file is not on this script.';
  end if;
  if exists (select 1 from public.video_script_versions where script_id = p_script and decision is null) then
    raise exception 'A version is already waiting for approval: approve it or comment on it first.';
  end if;
  if not p_ok and coalesce(trim(p_note), '') = '' then raise exception 'Say what to change.'; end if;
  select uploaded_by, created_at into who, at from public.video_script_media where id = any(p_media) order by created_at desc limit 1;
  select coalesce(max(version), 0) + 1 into v from public.video_script_versions where script_id = p_script;
  insert into public.video_script_versions (script_id, version, note, media_ids, submitted_by, submitted_at, decision, decision_note, decided_by, decided_at)
    values (p_script, v, 'Put in Marketing’s version (not sent with Send for approval).', p_media, who, coalesce(at, now()),
            case when p_ok then 'approved' else 'changes' end, nullif(trim(p_note), ''), auth.uid(), now())
    returning id into vid;
  select status into old_st from public.content_posts where id = s.content_post_id;
  if s.content_post_id is not null then
    update public.content_posts set status = case when p_ok then 'approved' else 'rejected' end,
      review_note = nullif(trim(p_note), ''), approved_by = case when p_ok then auth.uid() end, approved_at = case when p_ok then now() end
     where id = s.content_post_id and status <> 'posted';
  end if;
  -- The Marketing item's status did not change (so its trigger sends nothing): tell the uploader here.
  if who is not null and who is distinct from auth.uid() and (old_st is null or old_st = 'posted' or old_st = case when p_ok then 'approved' else 'rejected' end) then
    perform public._notify(who, 'approval', case when p_ok then '✅ Approved: ' else '✏️ Changes asked: ' end || s.title,
      case when p_ok then 'You can post it now.' || coalesce(' Note: ' || nullif(trim(p_note), ''), '')
           else trim(p_note) || ' Fix it and send the new version for approval.' end, '#/scripts/' || s.id);
  end if;
  return vid;
end $$;
revoke all on function public.video_version_review_files(uuid, uuid[], boolean, text) from public, anon;
grant execute on function public.video_version_review_files(uuid, uuid[], boolean, text) to authenticated;
