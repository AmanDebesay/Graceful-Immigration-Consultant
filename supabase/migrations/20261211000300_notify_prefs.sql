-- Smarter alerts: each person chooses which notifications reach the phone (push). Everything still lands in the bell.
-- notify_prefs = { "mode": "all" | "important", "quiet": true|false, "quiet_from": 21, "quiet_to": 7 }  (hours, Alberta time)
-- "important" pushes only: morning brief, sign-in alerts, calls, signed agreements, client replies, approvals, meetings, money.
-- Quiet hours: no push overnight except sign-in alerts (they wait in the bell and the morning brief).
alter table public.profiles add column if not exists notify_prefs jsonb not null default '{}'::jsonb;
grant update (notify_prefs) on public.profiles to authenticated;   -- profiles_update_self limits it to your own row

create or replace function public._push_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare v jsonb; h int;
begin
  select coalesce(notify_prefs, '{}'::jsonb) into v from public.profiles where id = new.user_id;
  if coalesce(v->>'mode', 'all') = 'important' and new.kind not in ('brief', 'security', 'call', 'signed', 'reply', 'approval', 'meeting', 'invoice') then return new; end if;
  if coalesce((v->>'quiet')::boolean, false) and new.kind <> 'security' then
    h := extract(hour from (now() at time zone 'America/Edmonton'))::int;
    if (coalesce((v->>'quiet_from')::int, 21) > coalesce((v->>'quiet_to')::int, 7) and (h >= coalesce((v->>'quiet_from')::int, 21) or h < coalesce((v->>'quiet_to')::int, 7)))
       or (coalesce((v->>'quiet_from')::int, 21) < coalesce((v->>'quiet_to')::int, 7) and h >= coalesce((v->>'quiet_from')::int, 21) and h < coalesce((v->>'quiet_to')::int, 7)) then return new; end if;
  end if;
  if exists (select 1 from public.push_subscriptions where user_id = new.user_id) then
    perform net.http_post(
      url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
      body := jsonb_build_object('user_id', new.user_id, 'title', new.title, 'body', coalesce(new.body, ''), 'link', coalesce(new.link, '#/')),
      timeout_milliseconds := 10000);
  end if;
  return new;
exception when others then return new;   -- a notification is never lost because a push failed
end $$;
