-- Personal development (PD) plans and contractor invoices.
--  * pd_goals: each team member's own development goals (a skill, course, certificate, language…) with simple steps they
--    tick off. Progress = steps done. The owner (staff.manage) sees everyone's plan and can leave a note (the person is notified).
--  * contractor_invoices: contractors (signed contractor agreement) send their invoice from the dashboard; the owner
--    approves, rejects (with a reason) or marks it paid. Totals are worked out by the database, never trusted from the browser.

-- ───────────── PD goals ─────────────
create table if not exists public.pd_goals (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  title          text not null check (length(trim(title)) between 2 and 200),
  area           text not null default 'skill' check (area in ('skill', 'course', 'certificate', 'language', 'leadership', 'tools', 'other')),
  why            text,
  steps          jsonb not null default '[]'::jsonb,       -- [{ "t": "Finish module 1", "done": false, "done_at": null }]
  target_date    date,
  support        text,                                      -- what help they need from the office (time, money, training)
  evidence_url   text,                                      -- certificate or proof link when done
  status         text not null default 'active' check (status in ('active', 'paused', 'done')),
  progress       int not null default 0,
  manager_note   text,
  manager_note_at timestamptz,
  completed_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists pd_goals_user on public.pd_goals (user_id, status);

create or replace function public._pd_goal_before() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; d int;
begin
  if jsonb_typeof(new.steps) <> 'array' then new.steps := '[]'::jsonb; end if;
  select count(*), count(*) filter (where coalesce((x->>'done')::boolean, false)) into n, d from jsonb_array_elements(new.steps) x;
  new.progress := case when new.status = 'done' then 100 when n = 0 then 0 else round(100.0 * d / n) end;
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then new.completed_at := now(); end if;
  if new.status <> 'done' then new.completed_at := null; end if;
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id; new.created_at := old.created_at;
    -- Only a manager writes the manager note; the person writes everything else.
    if new.manager_note is distinct from old.manager_note then
      if not public.has_perm('staff.manage') then new.manager_note := old.manager_note; else new.manager_note_at := now(); end if;
    end if;
  elsif not public.has_perm('staff.manage') then new.manager_note := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists pd_goals_before on public.pd_goals;
create trigger pd_goals_before before insert or update on public.pd_goals for each row execute function public._pd_goal_before();

alter table public.pd_goals enable row level security;
drop policy if exists pd_read on public.pd_goals;
create policy pd_read on public.pd_goals for select to authenticated using (public.is_staff() and (user_id = auth.uid() or public.has_perm('staff.manage')));
drop policy if exists pd_insert on public.pd_goals;
create policy pd_insert on public.pd_goals for insert to authenticated with check (public.is_staff() and (user_id = auth.uid() or public.has_perm('staff.manage')));
drop policy if exists pd_update on public.pd_goals;
create policy pd_update on public.pd_goals for update to authenticated using (public.is_staff() and (user_id = auth.uid() or public.has_perm('staff.manage')));
drop policy if exists pd_delete on public.pd_goals;
create policy pd_delete on public.pd_goals for delete to authenticated using (public.is_staff() and (user_id = auth.uid() or public.has_perm('staff.manage')));
grant select, insert, update, delete on public.pd_goals to authenticated;

create or replace function public._pd_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.manager_note is distinct from old.manager_note and coalesce(new.manager_note, '') <> '' then
    perform public._notify(new.user_id, 'pd', 'A note on your development goal “' || new.title || '”', left(new.manager_note, 300), '#/pd?g=' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists pd_goals_notify on public.pd_goals;
create trigger pd_goals_notify after update on public.pd_goals for each row execute function public._pd_notify();

-- ───────────── Contractor invoices ─────────────
create table if not exists public.contractor_invoices (
  id             uuid primary key default gen_random_uuid(),
  profile_id     uuid not null references public.profiles(id) on delete restrict default auth.uid(),
  agreement_id   uuid references public.staff_agreements(id) on delete set null,
  invoice_no     text not null check (length(trim(invoice_no)) between 1 and 40),
  issue_date     date not null default current_date,
  period_start   date,
  period_end     date,
  currency       text not null default 'USD' check (currency in ('USD', 'CAD', 'EUR', 'GBP', 'ETB')),
  lines          jsonb not null default '[]'::jsonb,        -- [{ "d": "10 short videos", "qty": 10, "rate": 25 }]
  subtotal       numeric(12,2) not null default 0,
  tax            numeric(12,2) not null default 0,
  total          numeric(12,2) not null default 0,
  pay_to         text,                                      -- how they want to be paid (account / transfer details)
  notes          text,
  file_path      text,                                      -- their own invoice PDF, in staff-files/<id>/invoices/
  status         text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'paid')),
  submitted_at   timestamptz not null default now(),
  reviewed_by    uuid references public.profiles(id) on delete set null,
  reviewed_at    timestamptz,
  review_note    text,
  paid_on        date,
  paid_method    text,
  paid_reference text,
  paid_cad       numeric(12,2),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (profile_id, invoice_no)
);
create index if not exists ci_status on public.contractor_invoices (status, submitted_at desc);

create or replace function public._ci_before() returns trigger language plpgsql security definer set search_path = public as $$
declare mgr boolean := public.has_perm('staff.manage') or public.has_perm('finance.manage'); s numeric;
begin
  if jsonb_typeof(new.lines) <> 'array' then new.lines := '[]'::jsonb; end if;
  select coalesce(sum(round(coalesce(nullif(x->>'qty', '')::numeric, 1) * coalesce(nullif(x->>'rate', '')::numeric, 0), 2)), 0) into s from jsonb_array_elements(new.lines) x;
  new.subtotal := s; new.tax := greatest(coalesce(new.tax, 0), 0); new.total := new.subtotal + new.tax;
  if tg_op = 'INSERT' then
    if not mgr then
      new.profile_id := auth.uid(); new.status := 'submitted'; new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
      new.paid_on := null; new.paid_method := null; new.paid_reference := null; new.paid_cad := null;
    end if;
    if new.total <= 0 then raise exception 'Add at least one line with an amount.'; end if;
    select id into new.agreement_id from public.staff_agreements where profile_id = new.profile_id and status = 'signed' order by signed_on desc nulls last limit 1;
    new.submitted_at := now();
  else
    new.profile_id := old.profile_id; new.created_at := old.created_at; new.submitted_at := old.submitted_at;
    if old.status = 'paid' and not mgr then raise exception 'This invoice is paid and can''t be changed.'; end if;
    if not mgr then
      -- The contractor may fix a submitted or rejected invoice; it goes back to "submitted" for review.
      if old.status not in ('submitted', 'rejected') then raise exception 'This invoice was approved. Ask the office if something needs to change.'; end if;
      new.status := 'submitted'; new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at; new.review_note := old.review_note;
      new.paid_on := null; new.paid_method := null; new.paid_reference := null; new.paid_cad := null;
      if old.status = 'rejected' then new.submitted_at := now(); end if;
    else
      if new.status is distinct from old.status then new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
      if new.status = 'paid' and new.paid_on is null then new.paid_on := current_date; end if;
    end if;
    if new.total <= 0 then raise exception 'Add at least one line with an amount.'; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists ci_before on public.contractor_invoices;
create trigger ci_before before insert or update on public.contractor_invoices for each row execute function public._ci_before();

create or replace function public._ci_guard_delete() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status in ('approved', 'paid') then raise exception 'An approved or paid invoice can''t be deleted.'; end if;
  return old;
end $$;
drop trigger if exists ci_guard_delete on public.contractor_invoices;
create trigger ci_guard_delete before delete on public.contractor_invoices for each row execute function public._ci_guard_delete();

alter table public.contractor_invoices enable row level security;
drop policy if exists ci_read on public.contractor_invoices;
create policy ci_read on public.contractor_invoices for select to authenticated using (public.is_staff() and (profile_id = auth.uid() or public.has_perm('staff.manage') or public.has_perm('finance.manage')));
drop policy if exists ci_insert on public.contractor_invoices;
create policy ci_insert on public.contractor_invoices for insert to authenticated with check (public.is_staff() and (profile_id = auth.uid() or public.has_perm('staff.manage') or public.has_perm('finance.manage')));
drop policy if exists ci_update on public.contractor_invoices;
create policy ci_update on public.contractor_invoices for update to authenticated using (public.is_staff() and (profile_id = auth.uid() or public.has_perm('staff.manage') or public.has_perm('finance.manage')));
drop policy if exists ci_delete on public.contractor_invoices;
create policy ci_delete on public.contractor_invoices for delete to authenticated using (public.is_staff() and (profile_id = auth.uid() or public.has_perm('staff.manage')));
grant select, insert, update, delete on public.contractor_invoices to authenticated;

-- Contractors upload their own invoice PDF into staff-files/<their id>/invoices/…
drop policy if exists staff_files_own_invoice on storage.objects;
create policy staff_files_own_invoice on storage.objects for insert to authenticated
  with check (bucket_id = 'staff-files' and public.is_staff() and (storage.foldername(name))[1] = auth.uid()::text and (storage.foldername(name))[2] = 'invoices');

-- Who gets told: the owner(s) when an invoice arrives (bell + Teams); the contractor when it is approved, rejected or paid.
create or replace function public._ci_notify() returns trigger language plpgsql security definer set search_path = public, net as $$
declare who text; amt text; url text; card jsonb; o record;
begin
  select coalesce(full_name, email) into who from public.profiles where id = new.profile_id;
  amt := to_char(new.total, 'FM999,999,990.00') || ' ' || new.currency;
  if tg_op = 'INSERT' or (new.status = 'submitted' and old.status = 'rejected') then
    for o in select id from public.profiles where role = 'owner' and active and id <> new.profile_id loop
      perform public._notify(o.id, 'invoice', coalesce(who, 'A contractor') || ' sent invoice ' || new.invoice_no, amt, '#/contractor-invoices?i=' || new.id);
    end loop;
    select teams_webhook_url into url from public.integration_settings where id = 1;
    if coalesce(url, '') <> '' then
      card := jsonb_build_object('type', 'AdaptiveCard', '$schema', 'http://adaptivecards.io/schemas/adaptive-card.json', 'version', '1.4',
        'body', jsonb_build_array(
          jsonb_build_object('type', 'TextBlock', 'weight', 'Bolder', 'size', 'Medium', 'wrap', true, 'text', '🧾 ' || coalesce(who, 'A contractor') || ' sent an invoice'),
          jsonb_build_object('type', 'TextBlock', 'wrap', true, 'text', 'Invoice ' || new.invoice_no || ' · ' || amt || coalesce(' · ' || to_char(new.period_start, 'Mon DD') || '–' || to_char(new.period_end, 'Mon DD, YYYY'), ''))),
        'actions', jsonb_build_array(jsonb_build_object('type', 'Action.OpenUrl', 'title', 'Review in Practice Hub', 'url', 'https://gracefulimmigration.ca/app/#/contractor-invoices?i=' || new.id)));
      begin
        perform net.http_post(url := url, body := jsonb_build_object('type', 'message', 'attachments', jsonb_build_array(jsonb_build_object('contentType', 'application/vnd.microsoft.card.adaptive', 'content', card))),
          headers := '{"Content-Type": "application/json"}'::jsonb);
      exception when others then null; end;
    end if;
  elsif new.status is distinct from old.status and new.status in ('approved', 'rejected', 'paid') then
    perform public._notify(new.profile_id, 'invoice',
      'Invoice ' || new.invoice_no || case new.status when 'approved' then ' was approved' when 'rejected' then ' needs changes' else ' was paid' end,
      case when new.status = 'rejected' then coalesce(new.review_note, 'Open it to see what to change.')
           when new.status = 'paid' then amt || coalesce(' · paid ' || to_char(new.paid_on, 'Mon DD, YYYY'), '') || coalesce(' · ' || new.paid_method, '')
           else amt || ' · payment is on its way' end,
      '#/my-invoices?i=' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists ci_notify on public.contractor_invoices;
create trigger ci_notify after insert or update on public.contractor_invoices for each row execute function public._ci_notify();

revoke all on function public._pd_goal_before(), public._pd_notify(), public._ci_before(), public._ci_guard_delete(), public._ci_notify() from public, anon, authenticated;
