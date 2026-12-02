-- 1) Phone app notifications (web push): each device a staff member turns notifications on for, and a push for every
--    new dashboard notification (user_notifications) sent by the "push" function.
-- 2) Client updates on autopilot: when a case moves to a new stage, a friendly email to the client is drafted for the
--    owner to check and send (Today page). Nothing is sent without the owner.
-- 3) Weekly backup of the practice data to OneDrive (the "backup" function).

-- ── 1. Push subscriptions ──
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  device      text,
  created_at  timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists ps_own on public.push_subscriptions;
create policy ps_own on public.push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public._push_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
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
drop trigger if exists push_notify on public.user_notifications;
create trigger push_notify after insert on public.user_notifications for each row execute function public._push_notify();

-- ── 2. Client update drafts ──
create table if not exists public.client_update_drafts (
  id          uuid primary key default gen_random_uuid(),
  contact_id  uuid not null references public.contacts(id) on delete cascade,
  case_id     uuid references public.cases(id) on delete cascade,
  event       text not null,
  subject     text not null,
  body        text not null,
  status      text not null default 'draft' check (status in ('draft', 'sent', 'skipped')),
  created_at  timestamptz not null default now(),
  done_at     timestamptz,
  done_by     uuid references public.profiles(id) on delete set null,
  unique (case_id, event)
);
alter table public.client_update_drafts enable row level security;
drop policy if exists cud_select on public.client_update_drafts;
create policy cud_select on public.client_update_drafts for select to authenticated using (public.has_perm('crm.view'));
drop policy if exists cud_update on public.client_update_drafts;
create policy cud_update on public.client_update_drafts for update to authenticated using (public.my_role() = 'owner') with check (public.my_role() = 'owner');

create or replace function public._client_update_on_case() returns trigger language plpgsql security definer set search_path = public as $$
declare v_first text; v_email text; v_subj text; v_body text; v_owner uuid; v_what text := coalesce(nullif(new.title, ''), 'your application');
begin
  if new.status is not distinct from old.status or new.status not in ('in_progress', 'submitted', 'decision_pending', 'approved', 'refused') then return new; end if;
  select split_part(full_name, ' ', 1), email into v_first, v_email from public.contacts where id = new.contact_id;
  if coalesce(v_email, '') = '' then return new; end if;
  v_subj := case new.status
    when 'in_progress' then 'We have started preparing your application'
    when 'submitted' then 'Your application has been submitted to IRCC'
    when 'decision_pending' then 'Update on your application'
    when 'approved' then 'Good news about your application'
    else 'An update about your application' end || ' (' || new.case_number || ')';
  v_body := 'Dear ' || coalesce(nullif(v_first, ''), 'client') || E',\n\n' || case new.status
    when 'in_progress' then 'Thank you for your trust. We have started preparing ' || v_what || '. We will contact you if we need any documents or information from you.'
    when 'submitted' then 'We are pleased to let you know that ' || v_what || ' was submitted to Immigration, Refugees and Citizenship Canada (IRCC) on ' || to_char((now() at time zone 'America/Edmonton')::date, 'FMMonth FMDD, YYYY') || E'. IRCC will review it; processing times vary. We will let you know as soon as we receive any message or request from IRCC.\n\nPlease tell us right away about any change in your address, phone, family situation or travel plans.'
    when 'decision_pending' then 'Your application is now with IRCC for a decision. There is nothing you need to do at the moment. We will contact you as soon as we hear from IRCC.'
    when 'approved' then 'Congratulations! IRCC has approved ' || v_what || E'. We will contact you shortly about the next steps and any documents you will receive.'
    else 'We have received a decision from IRCC on ' || v_what || E'. Please contact us so we can go over it together and talk about your options.' end
    || E'\n\nIf you have any questions, simply reply to this email.\n\nWarm regards,\nGraceful Immigration Consultant Inc.';
  insert into public.client_update_drafts (contact_id, case_id, event, subject, body) values (new.contact_id, new.id, new.status, v_subj, v_body)
  on conflict (case_id, event) do nothing;
  select id into v_owner from public.profiles where role = 'owner' and active order by created_at limit 1;
  if v_owner is not null then perform public._notify(v_owner, 'update', 'Client update ready to send: ' || new.case_number, v_subj, '#/today'); end if;
  return new;
end $$;
drop trigger if exists client_update_on_case on public.cases;
create trigger client_update_on_case after update of status on public.cases for each row execute function public._client_update_on_case();

-- ── 3. Weekly backup to OneDrive (Sundays 3 a.m. Alberta) ──
select cron.unschedule('weekly-backup') where exists (select 1 from cron.job where jobname = 'weekly-backup');
select cron.schedule('weekly-backup', '0 9 * * 0', $$
  select net.http_post(
    url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/backup',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 120000)
$$);
create table if not exists public.backup_runs (
  id          uuid primary key default gen_random_uuid(),
  ran_at      timestamptz not null default now(),
  ok          boolean not null,
  folder      text,
  tables      int,
  rows        int,
  error       text
);
alter table public.backup_runs enable row level security;
drop policy if exists br_select on public.backup_runs;
create policy br_select on public.backup_runs for select to authenticated using (public.my_role() = 'owner');

-- ── 4. Notifications (and so phone pushes) for a missed call and a signed agreement ──
create or replace function public._notify_missed_call() returns trigger language plpgsql security definer set search_path = public as $$
declare v_owner uuid;
begin
  if new.direction = 'inbound' and new.status in ('missed', 'voicemail') and (tg_op = 'INSERT' or old.status is distinct from new.status)
     and new.created_by is null then   -- live calls from the phone line, not ones typed in or imported
    select id into v_owner from public.profiles where role = 'owner' and active order by created_at limit 1;
    if v_owner is not null then
      perform public._notify(v_owner, 'call', (case when new.status = 'voicemail' then 'Voicemail from ' else 'Missed call from ' end) || coalesce(new.caller_name, new.from_number, 'unknown caller'),
        coalesce(new.caller_location, '') , '#/calls');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists notify_missed_call on public.calls;
create trigger notify_missed_call after insert or update of status on public.calls for each row execute function public._notify_missed_call();

create or replace function public._notify_agreement_signed() returns trigger language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_name text;
begin
  if new.status = 'signed' and old.status is distinct from 'signed' then
    select id into v_owner from public.profiles where role = 'owner' and active order by created_at limit 1;
    select full_name into v_name from public.contacts where id = new.contact_id;
    if v_owner is not null then perform public._notify(v_owner, 'signed', 'Agreement signed: ' || new.number, coalesce(v_name, '') || ' signed. Give them their copy.', '#/agreements/' || new.id); end if;
  end if;
  return new;
end $$;
drop trigger if exists notify_agreement_signed on public.agreements;
create trigger notify_agreement_signed after update of status on public.agreements for each row execute function public._notify_agreement_signed();
