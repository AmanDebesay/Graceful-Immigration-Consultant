-- Credit: billing the work done for a client, step by step, matched to the milestones of their signed agreement.
--   billing_charges  one piece of work to bill: usually an agreement milestone (the fee comes from the agreement and must
--                    match it), or an extra service from Products & Services. Lifecycle:
--                      todo        work to prepare (assigned to someone: check the work is done, confirm where the client
--                                  pays from, add notes)
--                      ready       prepared, waiting for the owner's approval
--                      invoiced    approved by the owner: invoice posted, and taken from trust when the client has money there
--                      done_before billed before this system (catch-up: linked to an existing invoice or marked as billed)
--                      cancelled   not to be billed (with a reason)
--   tax_places       GST/HST rate by where the client pays from (place of supply: the client's address); outside Canada
--                    is zero-rated (Excise Tax Act, Schedule VI, Part V). Tax is only charged when a GST/HST number is set.
-- Drafts are created automatically (a milestone date passes, an agreement is signed, a case is submitted or decided) and
-- by staff ("work done"). Nothing reaches the client until the owner approves.

insert into public.permissions (key, label, category) values
  ('billing.prepare', 'Prepare charges for work done (client credit)', 'Billing')
on conflict (key) do nothing;
insert into public.role_permissions (role, permission) values
  ('rcic', 'billing.prepare'), ('case_manager', 'billing.prepare'), ('assistant', 'billing.prepare')
on conflict do nothing;

-- ── Tax by place of supply ──
create table if not exists public.tax_places (
  code  text primary key,
  name  text not null,
  rate  numeric(5,2) not null check (rate >= 0 and rate <= 30),
  label text not null,
  sort  int not null default 0
);
insert into public.tax_places (code, name, rate, label, sort) values
  ('AB', 'Alberta', 5, 'GST', 1), ('BC', 'British Columbia', 5, 'GST', 2), ('MB', 'Manitoba', 5, 'GST', 3),
  ('NB', 'New Brunswick', 15, 'HST', 4), ('NL', 'Newfoundland and Labrador', 15, 'HST', 5), ('NS', 'Nova Scotia', 14, 'HST', 6),
  ('NT', 'Northwest Territories', 5, 'GST', 7), ('NU', 'Nunavut', 5, 'GST', 8), ('ON', 'Ontario', 13, 'HST', 9),
  ('PE', 'Prince Edward Island', 15, 'HST', 10), ('QC', 'Quebec', 5, 'GST', 11), ('SK', 'Saskatchewan', 5, 'GST', 12),
  ('YT', 'Yukon', 5, 'GST', 13), ('OUT', 'Outside Canada', 0, 'Zero-rated', 99)
on conflict (code) do nothing;
alter table public.tax_places enable row level security;
drop policy if exists tax_places_select on public.tax_places;
create policy tax_places_select on public.tax_places for select to authenticated using (public.has_perm('billing.prepare') or public.has_perm('finance.view'));

create or replace function public.tax_place_set(p_code text, p_rate numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() <> 'owner' or not public.has_perm('finance.manage') then raise exception 'Only the owner can change tax rates.'; end if;
  if p_rate is null or p_rate < 0 or p_rate > 30 then raise exception 'Enter a rate between 0 and 30.'; end if;
  update public.tax_places set rate = round(p_rate, 2), label = case when code = 'OUT' then 'Zero-rated' when p_rate > 5 then 'HST' else 'GST' end where code = p_code;
  perform public.log_audit('tax_rate_changed', 'tax_places', p_code, jsonb_build_object('rate', p_rate));
end $$;
revoke execute on function public.tax_place_set(text, numeric) from public, anon;
grant execute on function public.tax_place_set(text, numeric) to authenticated;

alter table public.invoices add column if not exists tax_place text;

-- ── Charges ──
create table if not exists public.billing_charges (
  id             uuid primary key default gen_random_uuid(),
  contact_id     uuid not null references public.contacts(id) on delete cascade,
  agreement_id   uuid references public.agreements(id) on delete set null,
  milestone_index int,                                   -- position in agreements.data->'milestones' (0 = first)
  case_id        uuid references public.cases(id) on delete set null,
  item_id        uuid references public.items(id) on delete set null,
  description    text not null,
  amount         numeric(12,2) not null check (amount >= 0),   -- before tax
  place          text references public.tax_places(code),
  tax_rate       numeric(5,2),
  status         text not null default 'todo' check (status in ('todo', 'ready', 'invoiced', 'done_before', 'cancelled')),
  source         text not null default 'manual' check (source in ('milestone_due', 'signed', 'case', 'work_done', 'manual', 'catchup')),
  why            text,
  notes          text,
  assigned_to    uuid references public.profiles(id) on delete set null,
  prepared_by    uuid references public.profiles(id) on delete set null,
  prepared_at    timestamptz,
  approved_by    uuid references public.profiles(id) on delete set null,
  approved_at    timestamptz,
  invoice_id     uuid references public.invoices(id) on delete set null,
  payment_id     uuid references public.payments(id) on delete set null,
  cancel_reason  text,
  auto_key       text unique,
  created_by     uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists billing_charges_contact_idx on public.billing_charges (contact_id);
create index if not exists billing_charges_status_idx on public.billing_charges (status);
-- A milestone is billed once (a cancelled charge does not count)
create unique index if not exists billing_charges_one_per_milestone on public.billing_charges (agreement_id, milestone_index)
  where agreement_id is not null and milestone_index is not null and status <> 'cancelled';
drop trigger if exists billing_charges_touch on public.billing_charges;
create trigger billing_charges_touch before update on public.billing_charges for each row execute function public.touch_updated_at();

alter table public.billing_charges enable row level security;
drop policy if exists billing_charges_select on public.billing_charges;
create policy billing_charges_select on public.billing_charges for select to authenticated
  using (public.has_perm('billing.prepare') or public.has_perm('finance.view'));
-- All changes go through the functions below.

-- The milestones of an agreement as rows
create or replace function public._agr_milestone(p_agreement uuid, p_index int) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when jsonb_typeof(a.data->'milestones') = 'array' then a.data->'milestones'->p_index end from public.agreements a where a.id = p_agreement
$$;
create or replace function public._ms_fee(m jsonb) returns numeric language sql immutable as $$
  select case when coalesce(m->>'fee', '') ~ '^[0-9]+(\.[0-9]+)?$' then round((m->>'fee')::numeric, 2) else 0 end
$$;

create or replace function public._owner_id() returns uuid language sql stable security definer set search_path = public as $$
  select id from public.profiles where role = 'owner' and active order by created_at limit 1
$$;

-- Keep a task in step with each charge, so the work can be assigned and shows in Tasks
create or replace function public._billing_task() returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text; v_key text := 'bill:' || new.id;
begin
  select full_name into v_name from public.contacts where id = new.contact_id;
  if new.status = 'todo' then
    insert into public.tasks (contact_id, title, details, due_date, priority, assigned_to, link, auto_key)
    values (new.contact_id, 'Prepare charge: ' || coalesce(v_name, 'client') || ' · ' || new.description,
      coalesce(new.why || E'\n', '') || 'Check the work is done, confirm where the client pays from, then send it for approval (client file → Credit).',
      (now() at time zone 'America/Edmonton')::date + 2, 'normal', new.assigned_to, '#/contacts/' || new.contact_id || '?tab=credit', v_key)
    on conflict (auto_key) where auto_key is not null do update set assigned_to = excluded.assigned_to, done = false, done_at = null;
  else
    update public.tasks set done = true, done_at = coalesce(done_at, now()) where auto_key = v_key and not done;
  end if;
  if new.status = 'ready' and (tg_op = 'INSERT' or old.status is distinct from 'ready') and public._owner_id() is not null then
    perform public._notify(public._owner_id(), 'invoice', 'Charge to approve: ' || coalesce(v_name, 'client'),
      new.description || ' · $' || to_char(new.amount, 'FM999,999,990.00'), '#/billing');
  end if;
  return new;
end $$;
drop trigger if exists billing_task on public.billing_charges;
create trigger billing_task after insert or update of status, assigned_to on public.billing_charges for each row execute function public._billing_task();

-- Create a charge for a milestone (or return the one that exists). Internal: no permission check.
create or replace function public._billing_draft(p_agreement uuid, p_index int, p_source text, p_why text, p_assigned uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.agreements; m jsonb; v_id uuid; v_case uuid;
begin
  select * into a from public.agreements where id = p_agreement;
  if a.id is null or a.status <> 'signed' then return null; end if;
  m := public._agr_milestone(p_agreement, p_index);
  if m is null then return null; end if;
  select id into v_id from public.billing_charges where agreement_id = p_agreement and milestone_index = p_index and status <> 'cancelled';
  if v_id is not null then return v_id; end if;
  v_case := a.case_id;
  insert into public.billing_charges (contact_id, agreement_id, milestone_index, case_id, description, amount, source, why, assigned_to, created_by)
  values (a.contact_id, a.id, p_index, v_case,
    a.number || ' · ' || coalesce(nullif(trim(m->>'name'), ''), 'Milestone ' || (p_index + 1)), public._ms_fee(m), p_source, p_why,
    coalesce(p_assigned, (select assigned_to from public.cases where id = v_case), public._owner_id()), auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public._billing_draft(uuid, int, text, text, uuid) from public, anon, authenticated;

-- ── Staff actions ──
create or replace function public._require_billing() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_perm('billing.prepare') or public.has_perm('finance.manage')) then raise exception 'Not allowed'; end if;
end $$;

-- "Work done" on a milestone, or an extra service charge (p_agreement null)
create or replace function public.billing_add(p_contact uuid, p_agreement uuid, p_index int, p_description text, p_amount numeric,
  p_item uuid default null, p_case uuid default null, p_assigned uuid default null, p_why text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; a public.agreements;
begin
  perform public._require_billing();
  if p_agreement is not null then
    select * into a from public.agreements where id = p_agreement;
    if a.id is null or a.contact_id <> p_contact then raise exception 'That agreement is not this client''s.'; end if;
    if a.status <> 'signed' then raise exception 'Only a signed agreement can be billed.'; end if;
    if public._agr_milestone(p_agreement, p_index) is null then raise exception 'That milestone is not in the agreement.'; end if;
    if public._ms_fee(public._agr_milestone(p_agreement, p_index)) <= 0 then raise exception 'This milestone has no fee in the agreement.'; end if;
    if exists (select 1 from public.billing_charges where agreement_id = p_agreement and milestone_index = p_index and status <> 'cancelled') then
      raise exception 'This milestone already has a charge.'; end if;
    v_id := public._billing_draft(p_agreement, p_index, 'work_done', coalesce(nullif(trim(p_why), ''), 'Work marked done'), coalesce(p_assigned, auth.uid()));
  else
    if coalesce(trim(p_description), '') = '' then raise exception 'Describe the service.'; end if;
    if p_amount is null or p_amount <= 0 then raise exception 'Enter the price.'; end if;
    insert into public.billing_charges (contact_id, case_id, item_id, description, amount, source, why, assigned_to)
    values (p_contact, p_case, p_item, trim(p_description), round(p_amount, 2), 'manual', nullif(trim(p_why), ''), coalesce(p_assigned, auth.uid()))
    returning id into v_id;
  end if;
  perform public.log_audit('charge_added', 'billing_charges', v_id::text, jsonb_build_object('contact', p_contact, 'agreement', p_agreement, 'milestone', p_index));
  return v_id;
end $$;

-- Prepared: where the client pays from (sets the tax), notes, and sent to the owner for approval
create or replace function public.billing_prepare(p_id uuid, p_place text, p_notes text default null, p_description text default null, p_amount numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.billing_charges; v_rate numeric;
begin
  perform public._require_billing();
  select * into c from public.billing_charges where id = p_id for update;
  if c.id is null then raise exception 'Charge not found.'; end if;
  if c.status not in ('todo', 'ready') then raise exception 'This charge is already %.', c.status; end if;
  select rate into v_rate from public.tax_places where code = p_place;
  if v_rate is null then raise exception 'Choose where the client pays from.'; end if;
  update public.billing_charges set place = p_place, tax_rate = v_rate, notes = nullif(trim(p_notes), ''),
    -- an agreement milestone keeps the agreement's wording and fee; an extra service can be adjusted
    description = case when agreement_id is null and coalesce(trim(p_description), '') <> '' then trim(p_description) else description end,
    amount = case when agreement_id is null and p_amount is not null and p_amount > 0 then round(p_amount, 2) else amount end,
    status = 'ready', prepared_by = auth.uid(), prepared_at = now()
  where id = p_id;
end $$;

create or replace function public.billing_assign(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_billing();
  update public.billing_charges set assigned_to = p_user where id = p_id and status in ('todo', 'ready');
end $$;

create or replace function public.billing_cancel(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.billing_charges;
begin
  perform public._require_billing();
  select * into c from public.billing_charges where id = p_id for update;
  if c.status not in ('todo', 'ready') then raise exception 'Only a charge that is not invoiced can be cancelled.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason.'; end if;
  update public.billing_charges set status = 'cancelled', cancel_reason = trim(p_reason) where id = p_id;
  perform public.log_audit('charge_cancelled', 'billing_charges', p_id::text, jsonb_build_object('reason', p_reason, 'description', c.description, 'amount', c.amount));
end $$;

-- Owner: send a prepared charge back to the person preparing it
create or replace function public.billing_send_back(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() <> 'owner' then raise exception 'Only the owner can do this.'; end if;
  update public.billing_charges set status = 'todo', notes = trim(both E'\n' from coalesce(notes, '') || E'\nOwner: ' || coalesce(p_note, ''))
  where id = p_id and status = 'ready';
  if found then
    perform public._notify(c.assigned_to, 'invoice', 'Charge sent back to you', coalesce(p_note, ''), '#/billing')
      from public.billing_charges c where c.id = p_id and c.assigned_to is not null;
  end if;
end $$;

-- ── Owner approval: invoice posted, and taken from trust when there is money there ──
create or replace function public.billing_approve(p_id uuid, p_from_trust boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.billing_charges; a public.agreements; m jsonb; s record; v_inv uuid; v_num text; v_rate numeric; v_total numeric;
  v_bal numeric; v_take numeric := 0; v_pay uuid; v_acct uuid; v_today date := (now() at time zone 'America/Edmonton')::date;
begin
  if public.my_role() <> 'owner' or not public.has_perm('finance.manage') then raise exception 'Only the owner can approve a charge.'; end if;
  select * into c from public.billing_charges where id = p_id for update;
  if c.id is null then raise exception 'Charge not found.'; end if;
  if c.status <> 'ready' then raise exception 'This charge is not waiting for approval.'; end if;
  if c.place is null then raise exception 'Where the client pays from is not set.'; end if;
  -- Everything must still match the signed agreement
  if c.agreement_id is not null then
    select * into a from public.agreements where id = c.agreement_id;
    if a.status <> 'signed' then raise exception 'The agreement is no longer signed (%). Check it before billing.', a.status; end if;
    m := public._agr_milestone(c.agreement_id, c.milestone_index);
    if m is null then raise exception 'The milestone is no longer in the agreement.'; end if;
    if public._ms_fee(m) <> c.amount then
      raise exception 'The agreement now says $% for this milestone, the charge says $%. Cancel this charge and mark the work done again.', public._ms_fee(m), c.amount;
    end if;
  end if;

  select gst_number into s from public.org_settings where id = 1;
  v_rate := case when coalesce(s.gst_number, '') <> '' then coalesce(c.tax_rate, 0) else 0 end;
  v_acct := coalesce((select income_account_id from public.items where id = c.item_id), public.acct('service_income'));

  insert into public.invoices (contact_id, case_id, notes, tax_place, created_by)
  values (c.contact_id, c.case_id, case when c.agreement_id is not null then 'Agreement ' || a.number || ': ' || coalesce(nullif(trim(m->>'name'), ''), 'milestone') ||
      case when coalesce(trim(m->>'included'), '') <> '' then E'\n' || trim(m->>'included') else '' end end, c.place, auth.uid())
  returning id, number into v_inv, v_num;
  insert into public.invoice_lines (invoice_id, position, item_id, description, quantity, unit_price, taxable, tax_rate, account_id)
  values (v_inv, 0, c.item_id, c.description, 1, c.amount, v_rate > 0, v_rate, v_acct);
  perform public.post_invoice(v_inv);
  select total into v_total from public.invoices where id = v_inv;

  if p_from_trust then
    v_bal := public.trust_balance(c.contact_id);
    v_take := least(greatest(v_bal, 0), v_total);
    if v_take > 0 then
      v_pay := public.receive_payment(c.contact_id, v_today, 'trust', null, v_num, 'Earned fees from trust: ' || c.description,
        jsonb_build_array(jsonb_build_object('invoice_id', v_inv, 'amount', v_take)));
    end if;
  end if;

  update public.billing_charges set status = 'invoiced', invoice_id = v_inv, payment_id = v_pay, approved_by = auth.uid(), approved_at = now() where id = p_id;
  perform public.log_audit('charge_approved', 'billing_charges', p_id::text,
    jsonb_build_object('invoice', v_num, 'total', v_total, 'tax_rate', v_rate, 'place', c.place, 'from_trust', v_take));
  return jsonb_build_object('invoice_id', v_inv, 'number', v_num, 'total', v_total, 'from_trust', v_take, 'payment_id', v_pay);
end $$;

-- ── Catch-up for files done before: a milestone already billed (linked to its invoice, or just marked) ──
create or replace function public.billing_mark_done_before(p_agreement uuid, p_index int, p_invoice uuid, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.agreements; m jsonb; v_id uuid; inv public.invoices;
begin
  if not public.has_perm('finance.manage') then raise exception 'Only someone who keeps the books can do this.'; end if;
  select * into a from public.agreements where id = p_agreement;
  if a.id is null then raise exception 'Agreement not found.'; end if;
  m := public._agr_milestone(p_agreement, p_index);
  if m is null then raise exception 'That milestone is not in the agreement.'; end if;
  if p_invoice is not null then
    select * into inv from public.invoices where id = p_invoice;
    if inv.id is null or inv.contact_id <> a.contact_id or inv.status in ('draft', 'void') then raise exception 'Choose a posted invoice of this client.'; end if;
  elsif coalesce(trim(p_note), '') = '' then raise exception 'Say how it was billed (for example: paid in cash, invoice in the old system).';
  end if;
  select id into v_id from public.billing_charges where agreement_id = p_agreement and milestone_index = p_index and status <> 'cancelled' for update;
  if v_id is not null and exists (select 1 from public.billing_charges where id = v_id and status in ('invoiced', 'done_before')) then
    raise exception 'This milestone is already billed.'; end if;
  if v_id is null then
    insert into public.billing_charges (contact_id, agreement_id, milestone_index, case_id, description, amount, source, status, invoice_id, notes, approved_by, approved_at)
    values (a.contact_id, a.id, p_index, a.case_id, a.number || ' · ' || coalesce(nullif(trim(m->>'name'), ''), 'Milestone ' || (p_index + 1)),
      public._ms_fee(m), 'catchup', 'done_before', p_invoice, nullif(trim(p_note), ''), auth.uid(), now())
    returning id into v_id;
  else
    update public.billing_charges set status = 'done_before', source = 'catchup', invoice_id = p_invoice,
      notes = trim(both E'\n' from coalesce(notes, '') || E'\n' || coalesce(p_note, '')), approved_by = auth.uid(), approved_at = now() where id = v_id;
  end if;
  perform public.log_audit('charge_billed_before', 'billing_charges', v_id::text, jsonb_build_object('agreement', a.number, 'milestone', p_index, 'invoice', inv.number, 'note', p_note));
  return v_id;
end $$;

-- Undo a catch-up mark made by mistake
create or replace function public.billing_undo_done_before(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('finance.manage') then raise exception 'Not allowed'; end if;
  delete from public.billing_charges where id = p_id and status = 'done_before';
  perform public.log_audit('charge_billed_before_undone', 'billing_charges', p_id::text, '{}'::jsonb);
end $$;

do $$ declare f text; begin
  foreach f in array array['billing_add(uuid, uuid, int, text, numeric, uuid, uuid, uuid, text)', 'billing_prepare(uuid, text, text, text, numeric)',
    'billing_assign(uuid, uuid)', 'billing_cancel(uuid, text)', 'billing_send_back(uuid, text)', 'billing_approve(uuid, boolean)',
    'billing_mark_done_before(uuid, int, uuid, text)', 'billing_undo_done_before(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public._agr_milestone(uuid, int), public._owner_id(), public._require_billing() from public, anon, authenticated;

-- ── Automatic drafts ──
-- An agreement is signed: a first milestone payable on signing ("upon signing", "retainer", "deposit", "initial")
create or replace function public._billing_on_signed() returns trigger language plpgsql security definer set search_path = public as $$
declare m jsonb;
begin
  if new.status = 'signed' and old.status is distinct from 'signed' then
    m := public._agr_milestone(new.id, 0);
    if m is not null and public._ms_fee(m) > 0 and coalesce(m->>'name', '') ~* '(sign|retainer|deposit|initial|upfront|up-front|start)' then
      perform public._billing_draft(new.id, 0, 'signed', 'Agreement ' || new.number || ' signed');
    end if;
  end if;
  return new;
exception when others then   -- billing must never stop an agreement from being signed
  raise warning 'billing_on_signed: %', sqlerrm;
  return new;
end $$;
drop trigger if exists billing_on_signed on public.agreements;
create trigger billing_on_signed after update of status on public.agreements for each row execute function public._billing_on_signed();

-- A case is submitted or decided: the next milestone not yet billed, in the agreement for that case (or the client's)
create or replace function public._billing_on_case() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status is distinct from old.status and new.status::text in ('submitted', 'approved', 'refused', 'withdrawn', 'closed') then
    select a.id, m.i - 1 as idx into r
    from public.agreements a,
      jsonb_array_elements(case when jsonb_typeof(a.data->'milestones') = 'array' then a.data->'milestones' else '[]'::jsonb end) with ordinality m(v, i)
    where a.contact_id = new.contact_id and a.status = 'signed' and (a.case_id = new.id or a.case_id is null)
      and public._ms_fee(m.v) > 0
      and not exists (select 1 from public.billing_charges b where b.agreement_id = a.id and b.milestone_index = m.i - 1 and b.status <> 'cancelled')
    order by (a.case_id = new.id) desc nulls last, a.client_signed_at, m.i
    limit 1;
    if r.id is not null then
      perform public._billing_draft(r.id, r.idx, 'case', 'Case ' || new.case_number || ' is now ' || new.status::text || '. Check this is the milestone the work finished.', new.assigned_to);
    end if;
  end if;
  return new;
exception when others then   -- billing must never stop a case from being updated
  raise warning 'billing_on_case: %', sqlerrm;
  return new;
end $$;
drop trigger if exists billing_on_case on public.cases;
create trigger billing_on_case after update of status on public.cases for each row execute function public._billing_on_case();

-- Daily: milestones whose date has passed
create or replace function public.billing_sweep() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select a.id, a.number, m.i - 1 as idx, m.v from public.agreements a,
             jsonb_array_elements(case when jsonb_typeof(a.data->'milestones') = 'array' then a.data->'milestones' else '[]'::jsonb end) with ordinality m(v, i)
           where a.status = 'signed' and public._ms_fee(m.v) > 0
             and (case when coalesce(m.v->>'due', '') ~ '^\d{4}-\d{2}-\d{2}$' then (m.v->>'due')::date end) <= (now() at time zone 'America/Edmonton')::date
             and (case when coalesce(m.v->>'due', '') ~ '^\d{4}-\d{2}-\d{2}$' then (m.v->>'due')::date end) >= (now() at time zone 'America/Edmonton')::date - 60   -- older ones are for the catch-up
             and not exists (select 1 from public.billing_charges b where b.agreement_id = a.id and b.milestone_index = m.i - 1) loop
    perform public._billing_draft(r.id, r.idx, 'milestone_due', 'Agreement ' || r.number || ': the date for this milestone (' || (r.v->>'due') || ') has passed');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.billing_sweep() from public, anon, authenticated;
select cron.unschedule('billing-sweep') where exists (select 1 from cron.job where jobname = 'billing-sweep');
select cron.schedule('billing-sweep', '10 14 * * *', $$select public.billing_sweep()$$);
