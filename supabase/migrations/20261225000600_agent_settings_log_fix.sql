-- The activity log says "settings changed" only when the owner changes a switch or the mailboxes, not when the
-- automatic email check records the time it last ran.
create or replace function public._agent_settings_log() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.enabled, new.can_cases, new.can_email, new.can_files, new.can_money, new.can_web, new.mailboxes)
     is not distinct from (old.enabled, old.can_cases, old.can_email, old.can_files, old.can_money, old.can_web, old.mailboxes) then
    return new;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  insert into public.agent_log (actor, action, detail, user_id)
  values ('owner', 'setting', format('Agent %s; cases %s, email %s, files %s, money %s, web %s; mailboxes: %s',
    case when new.enabled then 'ON' else 'OFF' end, new.can_cases, new.can_email, new.can_files, new.can_money, new.can_web,
    coalesce(nullif(array_to_string(new.mailboxes, ', '), ''), 'own mailbox')), auth.uid());
  return new;
end $$;
revoke all on function public._agent_settings_log() from public, anon, authenticated;
