-- Comments on a video script that is still a draft don't notify the marketing person (she can't open drafts yet).
create or replace function public._notify_comment() returns trigger language plpgsql security definer set search_path = public as $$
declare who text; owner uuid; ttl text; lnk text; parent_author uuid; st text;
begin
  select coalesce(full_name, email) into who from public.profiles where id = new.author_id;
  if new.entity = 'goal' then select user_id, title, '#/goals?c=' || id into owner, ttl, lnk from public.staff_goals where id = new.entity_id;
  else select assignee_id, title, '#/scripts/' || id, status into owner, ttl, lnk, st from public.video_scripts where id = new.entity_id;
    if st = 'draft' and owner is not null and not exists (select 1 from public.profiles pr where pr.id = owner and (pr.role = 'owner' or exists (select 1 from public.role_permissions rp where rp.role = pr.role and rp.permission = 'marketing.approve'))) then owner := null; end if;
  end if;
  if new.parent_id is not null then
    select author_id into parent_author from public.discussion_comments where id = new.parent_id;
    perform public._notify(parent_author, 'reply', coalesce(who, 'Someone') || ' replied to you on “' || coalesce(ttl, '') || '”', left(new.body, 300), lnk);
  end if;
  if owner is distinct from parent_author then
    perform public._notify(owner, 'comment', coalesce(who, 'Someone') || case when new.kind = 'question' then ' asked a question on “' else ' commented on “' end || coalesce(ttl, '') || '”', left(new.body, 300), lnk);
  end if;
  return null;
end $$;
revoke all on function public._notify_comment() from public, anon, authenticated;
