-- Morning brief (a notification, so a phone push, at 8 a.m.), page errors reported to the owner, sign-in alerts for new
-- devices, payment reminders drafted for overdue invoices (sent only after the owner reviews them), and the Google review
-- link added to the "approved" client update.

-- ── Morning brief ──
create or replace function public.morning_brief() returns int
language plpgsql security definer set search_path = public as $$
declare p record; n int := 0; v_today date := (now() at time zone 'America/Edmonton')::date; parts text[]; c int;
begin
  for p in select id, role from public.profiles where active and role not in ('client') loop
    parts := '{}';
    select count(*) into c from public.tasks where assigned_to = p.id and not done and due_date <= v_today;
    if c > 0 then parts := parts || (c || ' task' || case when c > 1 then 's' else '' end || ' due'); end if;
    if p.role in ('owner', 'rcic', 'case_manager', 'assistant') then
      select count(*) into c from public.deadlines where not done and due_on <= v_today + 2;
      if c > 0 then parts := parts || (c || ' deadline' || case when c > 1 then 's' else '' end || ' in the next 2 days'); end if;
      select count(*) into c from public.appointments where (starts_at at time zone 'America/Edmonton')::date = v_today;
      if c > 0 then parts := parts || (c || ' appointment' || case when c > 1 then 's' else '' end || ' today'); end if;
    end if;
    if p.role = 'owner' then
      select count(*) into c from public.calls cl where cl.direction = 'inbound' and cl.status in ('missed', 'voicemail') and cl.called_back_at is null
        and cl.occurred_at > now() - interval '7 days' and cl.category not in ('spam', 'wrong_number', 'personal')
        and not exists (select 1 from public.calls o where right(regexp_replace(coalesce(case when o.direction = 'outbound' then o.to_number else o.from_number end, ''), '\D', '', 'g'), 10)
                        = right(regexp_replace(coalesce(cl.from_number, ''), '\D', '', 'g'), 10) and (o.direction = 'outbound' or o.status = 'answered') and o.occurred_at > cl.occurred_at);
      if c > 0 then parts := parts || (c || ' call' || case when c > 1 then 's' else '' end || ' to return'); end if;
      select count(*) into c from public.tasks where auto_key like 'trust:%' and not done;
      if c > 0 then parts := parts || (c || ' earned fee' || case when c > 1 then 's' else '' end || ' to move from trust'); end if;
      select count(*) into c from public.client_update_drafts where status = 'draft';
      if c > 0 then parts := parts || (c || ' client message' || case when c > 1 then 's' else '' end || ' to review'); end if;
    end if;
    if array_length(parts, 1) > 0 then
      perform public._notify(p.id, 'brief', 'Good morning: your day', array_to_string(parts, ' · '), '#/today');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.morning_brief() from public, anon, authenticated;
select cron.unschedule('morning-brief') where exists (select 1 from cron.job where jobname = 'morning-brief');
select cron.schedule('morning-brief', '0 15 * * 1-6', $$select public.morning_brief()$$);   -- 8 a.m. Alberta (9 a.m. in summer), Mon–Sat

-- ── Page errors (seen by the owner on Practice Health) ──
create table if not exists public.app_errors (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  user_id   uuid default auth.uid() references public.profiles(id) on delete set null,
  page      text,
  message   text not null,
  detail    text,
  browser   text
);
alter table public.app_errors enable row level security;
drop policy if exists ae_insert on public.app_errors;
create policy ae_insert on public.app_errors for insert to authenticated with check (user_id = auth.uid());
drop policy if exists ae_select on public.app_errors;
create policy ae_select on public.app_errors for select to authenticated using (public.my_role() = 'owner');

-- ── Sign-in alerts: a notification when an account is used on a new device or browser ──
create table if not exists public.login_devices (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  device_id   text not null,
  label       text,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  primary key (user_id, device_id)
);
alter table public.login_devices enable row level security;
drop policy if exists ld_select on public.login_devices;
create policy ld_select on public.login_devices for select to authenticated using (user_id = auth.uid());
create or replace function public.register_device(p_device text, p_label text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_new boolean; v_others int;
begin
  if auth.uid() is null or coalesce(p_device, '') = '' then return false; end if;
  select count(*) into v_others from public.login_devices where user_id = auth.uid();
  insert into public.login_devices (user_id, device_id, label) values (auth.uid(), left(p_device, 80), left(p_label, 200))
  on conflict (user_id, device_id) do update set last_seen = now(), label = excluded.label
  returning (xmax = 0) into v_new;
  if v_new and v_others > 0 then
    perform public._notify(auth.uid(), 'security', 'New sign-in to your account', 'Your account was opened on ' || coalesce(p_label, 'a new device') || '. If this was not you, change your password now and tell the owner.', '#/account');
  end if;
  return v_new;
end $$;
grant execute on function public.register_device(text, text) to authenticated;

-- ── Payment reminders for overdue invoices: drafted for the owner (Today → Client updates to send) ──
create unique index if not exists client_update_drafts_event on public.client_update_drafts (contact_id, event);
create or replace function public.invoice_reminder_sweep() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_today date := (now() at time zone 'America/Edmonton')::date; v_step int; v_owner uuid;
begin
  for r in select i.id, i.number, i.contact_id, i.case_id, i.balance, i.due_date, i.pay_token, c.full_name, c.email
           from public.invoices i join public.contacts c on c.id = i.contact_id
           where i.status in ('open', 'partial') and i.balance > 0 and i.due_date < v_today and coalesce(c.email, '') <> '' loop
    v_step := case when v_today - r.due_date >= 30 then 30 when v_today - r.due_date >= 14 then 14 else 1 end;
    insert into public.client_update_drafts (contact_id, case_id, event, subject, body)
    values (r.contact_id, r.case_id, 'invoice:' || r.id || ':' || v_step,
      case when v_step = 1 then 'Friendly reminder: invoice ' else 'Reminder: invoice ' end || r.number || ' is past due',
      'Dear ' || split_part(r.full_name, ' ', 1) || E',\n\nThis is a ' || case when v_step = 1 then 'friendly ' else '' end || 'reminder that invoice ' || r.number
        || ' has a balance of $' || to_char(r.balance, 'FM999,999,990.00') || ', which was due on ' || to_char(r.due_date, 'FMMonth FMDD, YYYY') || '.'
        || case when r.pay_token is not null then E'\n\nYou can pay securely online here: https://gracefulimmigration.ca/public/pay.html?i=' || r.id || '&k=' || r.pay_token else '' end
        || E'\n\nIf you have already paid, thank you, and please ignore this message. If you would like to set up a payment plan, simply reply to this email.\n\nWarm regards,\nGraceful Immigration Consultant Inc.')
    on conflict do nothing;
    if found then n := n + 1; end if;
  end loop;
  if n > 0 then
    select id into v_owner from public.profiles where role = 'owner' and active order by created_at limit 1;
    if v_owner is not null then perform public._notify(v_owner, 'invoice', n || ' payment reminder' || case when n > 1 then 's' else '' end || ' ready to send', 'Overdue invoices: review them on Today', '#/today'); end if;
  end if;
  return n;
end $$;
revoke execute on function public.invoice_reminder_sweep() from public, anon, authenticated;
select cron.unschedule('invoice-reminders') where exists (select 1 from cron.job where jobname = 'invoice-reminders');
select cron.schedule('invoice-reminders', '30 14 * * 1-5', $$select public.invoice_reminder_sweep()$$);

-- ── "Approved" client update: ask for a Google review (link from Business Settings → Reviews) ──
create or replace function public._client_update_review() returns trigger language plpgsql security definer set search_path = public as $$
declare v_url text;
begin
  if new.event = 'approved' then
    select write_review_url into v_url from public.review_summary where id = 1;
    if coalesce(v_url, '') <> '' then
      new.body := replace(new.body, E'\n\nIf you have any questions, simply reply to this email.',
        E'\n\nIf you were happy with our help, it would mean a lot if you shared your experience in a short Google review: ' || v_url || E'\n\nIf you have any questions, simply reply to this email.');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists client_update_review on public.client_update_drafts;
create trigger client_update_review before insert on public.client_update_drafts for each row execute function public._client_update_review();
