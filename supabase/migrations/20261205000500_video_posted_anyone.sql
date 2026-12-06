-- "Posted / Not posted" on a script card: the marketing person (writer or assignee, as the table's rules allow)
-- can set it at any time, like the owner and the office admin. Who set it is kept.
create or replace function public._video_script_posted_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.posted_at is not distinct from old.posted_at then
    new.posted_by := old.posted_by; return new;
  end if;
  new.posted_by := case when new.posted_at is null then null else auth.uid() end;
  return new;
end $$;
