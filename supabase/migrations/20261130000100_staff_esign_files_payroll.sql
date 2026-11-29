-- Staff agreements, signed online like DocuSign; staff files; payroll from the signed pay terms.
--  * E-signing: the employer signs in the dashboard; the employee signs from a private email link (or in their own
--    dashboard). Every step is logged (sent, viewed, signed, completed, with IP and device) for the signature certificate.
--    The exact text sent is frozen (sent_html + SHA-256 fingerprint); once both have signed it becomes the record.
--  * Staff can see their own sent/signed agreements, their files and their approved pay stubs.
--  * Staff files: a private folder per employee (storage bucket staff-files/<employee id>/…).
--  * Payroll: pay runs whose lines start from each employee's signed pay terms (staff_agreements.pay).

-- ───────────── E-signing ─────────────
alter table public.staff_agreements
  add column if not exists sign_token uuid unique,
  add column if not exists sent_html text,
  add column if not exists body_sha256 text,
  add column if not exists sent_at timestamptz,
  add column if not exists viewed_at timestamptz,
  add column if not exists employee_signed_name text,
  add column if not exists employee_signature text,
  add column if not exists employee_signed_at timestamptz,
  add column if not exists employee_ip text,
  add column if not exists employee_ua text,
  add column if not exists employer_signed_name text,
  add column if not exists employer_signature text,
  add column if not exists employer_signed_at timestamptz,
  add column if not exists employer_signed_by uuid references public.profiles(id) on delete set null,
  add column if not exists sign_method text check (sign_method in ('electronic', 'paper', 'uploaded')),
  add column if not exists file_path text,
  add column if not exists file_name text,
  add column if not exists pay jsonb;

create table if not exists public.staff_agreement_events (
  id            bigint generated always as identity primary key,
  agreement_id  uuid not null references public.staff_agreements(id) on delete cascade,
  event         text not null,
  ip            text,
  user_agent    text,
  actor_id      uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists staff_agreement_events_a on public.staff_agreement_events (agreement_id, created_at);
alter table public.staff_agreement_events enable row level security;

-- Pay terms (for payroll) read from the agreement's facts.
create or replace function public._staff_pay_from_data(d jsonb) returns jsonb language sql immutable as $$
  select case when d->>'kind' = 'contractor' then jsonb_build_object('type', 'contract', 'amount', nullif(d->>'fee_amount', '')::numeric,
           'currency', coalesce(nullif(d->>'fee_currency', ''), 'USD'), 'period', coalesce(nullif(d->>'fee_period', ''), 'month'),
           'start_date', nullif(d->>'start_date', ''), 'end_date', nullif(d->>'end_date', ''))
         else jsonb_build_object('type', coalesce(nullif(d->>'pay_type', ''), 'hourly'), 'rate', nullif(regexp_replace(coalesce(d->>'wage', ''), '[^0-9.]', '', 'g'), '')::numeric,
           'currency', 'CAD', 'frequency', coalesce(nullif(d->>'pay_frequency', ''), 'every two weeks'), 'vacation_pct', coalesce(nullif(d->>'vacation_pct', '')::numeric, 4),
           'hours_expected', nullif(regexp_replace(coalesce(d->>'hours_expected', ''), '[^0-9.]', '', 'g'), '')::numeric,
           'start_date', nullif(d->>'start_date', ''),
           'end_date', coalesce(nullif(d->>'end_date', ''), case when d->>'term_type' = 'fixed' and nullif(d->>'start_date', '') is not null and coalesce(nullif(d->>'term_months', '')::int, 0) > 0
             then ((d->>'start_date')::date + make_interval(months => (d->>'term_months')::int) - interval '1 day')::date::text end))
    end
$$;

-- Already-signed agreements get their pay terms now (before the stricter record rules below).
update public.staff_agreements set pay = public._staff_pay_from_data(data), sign_method = coalesce(sign_method, 'paper') where status = 'signed' and pay is null;

-- Record rules: signed agreements can't change (text, facts or pay); pay terms are captured when it is signed.
create or replace function public.staff_agreement_guard() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'signed' then raise exception 'A signed staff agreement can''t be deleted. Void it instead.'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    new.number := old.number; new.created_by := old.created_by; new.created_at := old.created_at;
    if old.status = 'signed' and new.status = 'signed' and (new.data is distinct from old.data or new.body_html is distinct from old.body_html or new.pay is distinct from old.pay
        or new.employee_signature is distinct from old.employee_signature or new.employer_signature is distinct from old.employer_signature) then
      raise exception 'This agreement is signed and can''t be changed. Make a copy for a new agreement.';
    end if;
    if old.status = 'void' and new.status <> 'void' then raise exception 'A voided agreement can''t be reopened. Make a copy instead.'; end if;
  end if;
  new.updated_at := now(); new.updated_by := coalesce(auth.uid(), new.updated_by);
  if new.sent_html is not null and (tg_op = 'INSERT' or new.sent_html is distinct from old.sent_html) then
    new.body_sha256 := encode(digest(convert_to(new.sent_html, 'UTF8'), 'sha256'), 'hex');
  end if;
  if new.status = 'signed' and new.pay is null then new.pay := public._staff_pay_from_data(new.data); end if;
  if tg_op = 'UPDATE' and new.status <> old.status then
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'staff_agreement_' || new.status, 'staff_agreement', new.id, jsonb_build_object('number', new.number, 'employee', new.employee_name, 'role', new.role_title));
  end if;
  return new;
end $$;
drop trigger if exists staff_agreement_guard_ins on public.staff_agreements;
create trigger staff_agreement_guard_ins before insert on public.staff_agreements for each row execute function public.staff_agreement_guard();

-- Both signed: the agreement is complete and the sent text becomes the record.
create or replace function public._staff_sign_complete(p_id uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare a public.staff_agreements;
begin
  select * into a from public.staff_agreements where id = p_id;
  if a.employee_signed_at is null or a.employer_signed_at is null or a.status <> 'sent' then return false; end if;
  update public.staff_agreements set status = 'signed', sign_method = 'electronic', signed_on = (now() at time zone 'America/Edmonton')::date,
         body_html = coalesce(a.sent_html, a.body_html) where id = p_id;
  insert into public.staff_agreement_events (agreement_id, event) values (p_id, 'Completed: signed by both parties');
  return true;
end $$;

create or replace function public._staff_check_sig(p_name text, p_signature text) returns void language plpgsql immutable as $$
begin
  if coalesce(length(trim(p_name)), 0) < 2 then raise exception 'Type your full legal name.'; end if;
  if coalesce(length(p_signature), 0) < 2 then raise exception 'Add your signature.'; end if;
  if length(p_signature) > 400000 then raise exception 'The signature image is too large.'; end if;
end $$;

-- Public (private link): what the employee sees.
create or replace function public.staff_sign_view(p_token uuid, p_ip text, p_ua text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.staff_agreements;
begin
  select * into a from public.staff_agreements where sign_token = p_token;
  if not found or a.status not in ('sent', 'signed') then raise exception 'This signing link is no longer valid. Ask the office for a new one.'; end if;
  if a.viewed_at is null then update public.staff_agreements set viewed_at = now() where id = a.id; end if;
  insert into public.staff_agreement_events (agreement_id, event, ip, user_agent) values (a.id, 'Opened by the employee', p_ip, left(p_ua, 300));
  return jsonb_build_object('id', a.id, 'number', a.number, 'status', a.status, 'employee_name', a.employee_name, 'role_title', a.role_title,
    'kind', a.data->>'kind', 'html', coalesce(a.body_html, a.sent_html), 'body_sha256', a.body_sha256,
    'employee_signed_name', a.employee_signed_name, 'employee_signature', a.employee_signature, 'employee_signed_at', a.employee_signed_at, 'employee_ip', a.employee_ip,
    'employer_signed_name', a.employer_signed_name, 'employer_signature', a.employer_signature, 'employer_signed_at', a.employer_signed_at, 'signed_on', a.signed_on,
    'events', (select coalesce(jsonb_agg(jsonb_build_object('event', e.event, 'created_at', e.created_at, 'ip', e.ip, 'user_agent', e.user_agent) order by e.created_at), '[]') from public.staff_agreement_events e where e.agreement_id = a.id));
end $$;

create or replace function public.staff_sign_sign(p_token uuid, p_name text, p_signature text, p_ip text, p_ua text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.staff_agreements; done boolean;
begin
  perform public._staff_check_sig(p_name, p_signature);
  select * into a from public.staff_agreements where sign_token = p_token for update;
  if not found or a.status <> 'sent' then raise exception 'This agreement can''t be signed with this link. Ask the office for a new one.'; end if;
  if a.employee_signed_at is not null then raise exception 'You have already signed this agreement.'; end if;
  update public.staff_agreements set employee_signed_name = trim(p_name), employee_signature = p_signature, employee_signed_at = now(), employee_ip = p_ip, employee_ua = left(p_ua, 300) where id = a.id;
  insert into public.staff_agreement_events (agreement_id, event, ip, user_agent) values (a.id, 'Signed by the employee (' || trim(p_name) || ')', p_ip, left(p_ua, 300));
  done := public._staff_sign_complete(a.id);
  return jsonb_build_object('id', a.id, 'number', a.number, 'employee_name', a.employee_name, 'complete', done);
end $$;

-- Signed in the dashboard: the employee (their own agreement) or the employer (staff.manage).
create or replace function public.staff_sign_in_app(p_id uuid, p_as text, p_name text, p_signature text, p_ip text default null, p_ua text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.staff_agreements; done boolean;
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  perform public._staff_check_sig(p_name, p_signature);
  select * into a from public.staff_agreements where id = p_id for update;
  if not found or a.status <> 'sent' then raise exception 'Send the agreement for signature first.'; end if;
  if p_as = 'employer' then
    if not public.has_perm('staff.manage') then raise exception 'Only the owner can sign for the employer.'; end if;
    if a.employer_signed_at is not null then raise exception 'The employer has already signed.'; end if;
    update public.staff_agreements set employer_signed_name = trim(p_name), employer_signature = p_signature, employer_signed_at = now(), employer_signed_by = auth.uid() where id = p_id;
    insert into public.staff_agreement_events (agreement_id, event, ip, user_agent, actor_id) values (p_id, 'Signed for the employer (' || trim(p_name) || ')', p_ip, left(p_ua, 300), auth.uid());
  elsif p_as = 'employee' then
    if a.profile_id is distinct from auth.uid() then raise exception 'This is not your agreement.'; end if;
    if a.employee_signed_at is not null then raise exception 'You have already signed.'; end if;
    update public.staff_agreements set employee_signed_name = trim(p_name), employee_signature = p_signature, employee_signed_at = now(), employee_ip = p_ip, employee_ua = left(p_ua, 300) where id = p_id;
    insert into public.staff_agreement_events (agreement_id, event, ip, user_agent, actor_id) values (p_id, 'Signed by the employee in their dashboard (' || trim(p_name) || ')', p_ip, left(p_ua, 300), auth.uid());
  else raise exception 'Unknown signer.'; end if;
  done := public._staff_sign_complete(p_id);
  return jsonb_build_object('complete', done);
end $$;

-- Owner: send (freezes the text and makes the private link), or recall to edit (clears both signatures).
create or replace function public.staff_agreement_send(p_id uuid, p_html text) returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.staff_agreements; t uuid;
begin
  if not public.has_perm('staff.manage') then raise exception 'Not allowed'; end if;
  select * into a from public.staff_agreements where id = p_id for update;
  if not found or a.status not in ('draft', 'sent') then raise exception 'Only a draft can be sent.'; end if;
  if coalesce(length(p_html), 0) < 200 then raise exception 'The agreement text is empty.'; end if;
  if coalesce(a.employee_email, a.data->>'employee_email', '') = '' then raise exception 'Add the employee''s email address first.'; end if;
  t := coalesce(a.sign_token, gen_random_uuid());
  update public.staff_agreements set status = 'sent', sent_html = p_html, sign_token = t, sent_at = now(),
         employee_email = coalesce(nullif(a.employee_email, ''), a.data->>'employee_email') where id = p_id;
  insert into public.staff_agreement_events (agreement_id, event, actor_id) values (p_id, case when a.status = 'sent' then 'Sent again for signature' else 'Sent for signature' end, auth.uid());
  return t;
end $$;
create or replace function public.staff_agreement_recall(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('staff.manage') then raise exception 'Not allowed'; end if;
  update public.staff_agreements set status = 'draft', sign_token = null, sent_html = null, body_sha256 = null, viewed_at = null,
    employee_signed_name = null, employee_signature = null, employee_signed_at = null, employee_ip = null, employee_ua = null,
    employer_signed_name = null, employer_signature = null, employer_signed_at = null, employer_signed_by = null
   where id = p_id and status = 'sent';
  if not found then raise exception 'Only an agreement waiting for signature can be recalled.'; end if;
  insert into public.staff_agreement_events (agreement_id, event, actor_id) values (p_id, 'Recalled for changes (earlier link and signatures cancelled)', auth.uid());
end $$;

-- Who can see what.
drop policy if exists staff_agr_own on public.staff_agreements;
create policy staff_agr_own on public.staff_agreements for select to authenticated
  using (public.is_staff() and profile_id = auth.uid() and status in ('sent', 'signed'));
drop policy if exists staff_agr_events_sel on public.staff_agreement_events;
create policy staff_agr_events_sel on public.staff_agreement_events for select to authenticated
  using (public.has_perm('staff.manage') or exists (select 1 from public.staff_agreements a where a.id = agreement_id and a.profile_id = auth.uid() and a.status in ('sent', 'signed')));


-- ───────────── Staff files ─────────────
insert into storage.buckets (id, name, public, file_size_limit) values ('staff-files', 'staff-files', false, 26214400) on conflict (id) do nothing;
drop policy if exists staff_files_read on storage.objects;
create policy staff_files_read on storage.objects for select to authenticated
  using (bucket_id = 'staff-files' and (public.has_perm('staff.manage') or (public.is_staff() and (storage.foldername(name))[1] = auth.uid()::text)));
drop policy if exists staff_files_write on storage.objects;
create policy staff_files_write on storage.objects for insert to authenticated with check (bucket_id = 'staff-files' and public.has_perm('staff.manage'));
drop policy if exists staff_files_change on storage.objects;
create policy staff_files_change on storage.objects for update to authenticated using (bucket_id = 'staff-files' and public.has_perm('staff.manage'));
drop policy if exists staff_files_delete on storage.objects;
create policy staff_files_delete on storage.objects for delete to authenticated using (bucket_id = 'staff-files' and public.has_perm('staff.manage'));

create table if not exists public.staff_documents (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  kind          text not null default 'other' check (kind in ('agreement', 'id', 'tax', 'banking', 'certificate', 'performance', 'other')),
  title         text not null,
  file_path     text not null,
  file_name     text,
  size          bigint,
  agreement_id  uuid references public.staff_agreements(id) on delete set null,
  uploaded_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists staff_documents_p on public.staff_documents (profile_id, created_at desc);
alter table public.staff_documents enable row level security;
drop policy if exists staff_docs_sel on public.staff_documents;
create policy staff_docs_sel on public.staff_documents for select to authenticated using (public.has_perm('staff.manage') or (public.is_staff() and profile_id = auth.uid()));
drop policy if exists staff_docs_write on public.staff_documents;
create policy staff_docs_write on public.staff_documents for all to authenticated using (public.has_perm('staff.manage')) with check (public.has_perm('staff.manage'));

-- ───────────── Payroll ─────────────
create table if not exists public.payroll_runs (
  id            uuid primary key default gen_random_uuid(),
  period_start  date not null,
  period_end    date not null,
  pay_date      date,
  status        text not null default 'draft' check (status in ('draft', 'approved', 'paid')),
  notes         text,
  created_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  approved_at   timestamptz,
  approved_by   uuid references public.profiles(id) on delete set null,
  paid_at       date,
  check (period_end >= period_start)
);
create table if not exists public.payroll_lines (
  id                uuid primary key default gen_random_uuid(),
  run_id            uuid not null references public.payroll_runs(id) on delete cascade,
  profile_id        uuid references public.profiles(id) on delete set null,
  agreement_id      uuid references public.staff_agreements(id) on delete set null,
  employee_name     text not null,
  pay_type          text not null check (pay_type in ('hourly', 'salary', 'contract')),
  currency          text not null default 'CAD',
  rate              numeric not null default 0,
  hours             numeric not null default 0,
  regular           numeric not null default 0,
  vacation_pay      numeric not null default 0,
  other_earnings    numeric not null default 0,
  gross             numeric not null default 0,
  cpp               numeric not null default 0,
  ei                numeric not null default 0,
  tax               numeric not null default 0,
  other_deductions  numeric not null default 0,
  net               numeric not null default 0,
  basis             text,          -- how the pay was worked out, shown on the pay stub
  notes             text,
  created_at        timestamptz not null default now()
);
create index if not exists payroll_lines_run on public.payroll_lines (run_id);
create index if not exists payroll_lines_p on public.payroll_lines (profile_id);
alter table public.payroll_runs enable row level security;
alter table public.payroll_lines enable row level security;
create or replace function public.can_payroll() returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('staff.manage') or public.has_perm('finance.manage') $$;
drop policy if exists payroll_runs_all on public.payroll_runs;
create policy payroll_runs_all on public.payroll_runs for all to authenticated using (public.can_payroll()) with check (public.can_payroll());
-- (helpers read past the row rules, so the two tables' rules don't loop into each other)
create or replace function public._payroll_run_released(p_run uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.payroll_runs r where r.id = p_run and r.status in ('approved', 'paid')) $$;
create or replace function public._payroll_run_mine(p_run uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.payroll_lines l where l.run_id = p_run and l.profile_id = auth.uid()) $$;
drop policy if exists payroll_runs_own on public.payroll_runs;
create policy payroll_runs_own on public.payroll_runs for select to authenticated
  using (public.is_staff() and status in ('approved', 'paid') and public._payroll_run_mine(id));
drop policy if exists payroll_lines_all on public.payroll_lines;
create policy payroll_lines_all on public.payroll_lines for all to authenticated using (public.can_payroll()) with check (public.can_payroll());
drop policy if exists payroll_lines_own on public.payroll_lines;
create policy payroll_lines_own on public.payroll_lines for select to authenticated
  using (public.is_staff() and profile_id = auth.uid() and public._payroll_run_released(run_id));

-- An approved pay run is locked; only a draft's lines can change. Status changes are audited.
create or replace function public.payroll_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare st text;
begin
  if tg_table_name = 'payroll_lines' then
    select status into st from public.payroll_runs where id = coalesce(new.run_id, old.run_id);
    if st is distinct from 'draft' then raise exception 'This pay run is approved. Reopen it to make changes.'; end if;
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.status = 'paid' then raise exception 'A paid pay run can''t be deleted.'; end if;
    return old;
  end if;
  if old.status = 'paid' and new.status <> 'paid' then raise exception 'A paid pay run can''t be reopened.'; end if;
  if new.status = 'approved' and old.status = 'draft' then new.approved_at := now(); new.approved_by := auth.uid(); end if;
  if new.status <> old.status then
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'payroll_' || new.status, 'payroll_run', new.id::text, jsonb_build_object('period', new.period_start || ' to ' || new.period_end));
  end if;
  return new;
end $$;
drop trigger if exists payroll_lines_guard on public.payroll_lines;
create trigger payroll_lines_guard before insert or update or delete on public.payroll_lines for each row execute function public.payroll_guard();
drop trigger if exists payroll_runs_guard on public.payroll_runs;
create trigger payroll_runs_guard before update or delete on public.payroll_runs for each row execute function public.payroll_guard();

revoke all on function public._staff_pay_from_data(jsonb), public._staff_sign_complete(uuid), public._staff_check_sig(text, text) from public, anon, authenticated;
revoke all on function public.staff_sign_view(uuid, text, text), public.staff_sign_sign(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.staff_sign_in_app(uuid, text, text, text, text, text), public.staff_agreement_send(uuid, text), public.staff_agreement_recall(uuid), public.can_payroll() from public, anon;
grant execute on function public.staff_sign_in_app(uuid, text, text, text, text, text), public.staff_agreement_send(uuid, text), public.staff_agreement_recall(uuid), public.can_payroll() to authenticated;

notify pgrst, 'reload schema';
