-- Video scripts: the owner publishing a script is not an approval. Approval is for the finished video: the marketing
-- person makes it, puts it in "Final video" (the Marketing item goes to "Waiting for RCIC approval"), and the owner or
-- the office admin approves it or asks for changes. Scripts the marketing person writes herself are still approved first.

-- Scripts published by the office were marked approved by their own writer: clear that.
update public.video_scripts set approved_at = null, approved_by = null
 where approved_by is not null and approved_by = created_by;

-- The video is approved or changes are asked: the marketing person (and the script's writer) are notified.
create or replace function public._notify_content_decision() returns trigger language plpgsql security definer set search_path = public as $$
declare u uuid; sc record; lnk text;
begin
  if new.status in ('approved', 'rejected') and old.status is distinct from new.status then
    select id, created_by, assignee_id into sc from public.video_scripts where content_post_id = new.id limit 1;
    lnk := case when sc.id is not null then '#/scripts/' || sc.id else '#/marketing' end;
    for u in select distinct x from unnest(array[new.assignee_id, sc.assignee_id, sc.created_by]) x
              where x is not null and x is distinct from auth.uid() loop
      if new.status = 'approved' then
        perform public._notify(u, 'approval', '✅ Video approved: ' || new.title,
          'You can post it now.' || coalesce(' Note: ' || nullif(trim(new.review_note), ''), ''), lnk);
      else
        perform public._notify(u, 'approval', '✏️ Changes asked on the video: ' || new.title,
          coalesce(nullif(trim(new.review_note), ''), 'See the note.') || ' Put the new cut in Final video.', lnk);
      end if;
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists content_posts_decision_notify on public.content_posts;
create trigger content_posts_decision_notify after update of status on public.content_posts
  for each row execute function public._notify_content_decision();
