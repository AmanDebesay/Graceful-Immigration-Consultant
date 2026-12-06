-- Video scripts: "Posted / Not posted" on each script card. The owner or the office admin can set it at any time;
-- the marketing person (writer or assignee) only once the finished video is approved.
alter table public.video_scripts add column if not exists posted_at timestamptz;
alter table public.video_scripts add column if not exists posted_by uuid references public.profiles(id) on delete set null;

create or replace function public._video_script_posted_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.posted_at is not distinct from old.posted_at then
    new.posted_by := old.posted_by; return new;
  end if;
  if auth.uid() is not null and not public.has_perm('marketing.approve')
     and not exists (select 1 from public.content_posts c where c.id = new.content_post_id and c.status in ('approved', 'posted')) then
    raise exception 'The video must be approved by the RCIC before it is marked as posted.';
  end if;
  new.posted_by := case when new.posted_at is null then null else auth.uid() end;
  return new;
end $$;
drop trigger if exists video_scripts_posted_guard on public.video_scripts;
create trigger video_scripts_posted_guard before update on public.video_scripts for each row execute function public._video_script_posted_guard();
