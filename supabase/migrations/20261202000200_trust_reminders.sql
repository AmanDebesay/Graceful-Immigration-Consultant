-- Earned fees in the client (trust) account: a to-do reminder for the RCIC to invoice and move the money to the operating
-- account when work is done: a consultation finished, a pathway assessment marked final, a case submitted or decided, or a
-- milestone date in a signed agreement passed. CICC Client Account Regulation 2021-001 s. 6.1(a)(iii): fees may leave the
-- client account only after an invoice is issued to the client; s. 6.4: by cheque or electronic transfer to the licensee's own
-- business account. The reminders close themselves when a payment is taken from the client's trust funds.
-- Also: client_account_report(month) for the monthly reconciliation the regulation requires (s. 9.1).

alter table public.tasks add column if not exists auto_key text;
create unique index if not exists tasks_auto_key on public.tasks (auto_key) where auto_key is not null;

-- One reminder per event (auto_key); only when the client has money in trust.
create or replace function public._trust_reminder(p_contact uuid, p_key text, p_why text) returns void
language plpgsql security definer set search_path = public as $$
declare v_bal numeric; v_owner uuid; v_name text; v_ms text;
begin
  if p_contact is null then return; end if;
  v_bal := public.trust_balance(p_contact);
  if v_bal <= 0 or exists (select 1 from public.tasks where auto_key = p_key) then return; end if;
  select id into v_owner from public.profiles where role = 'owner' and active order by created_at limit 1;
  select full_name into v_name from public.contacts where id = p_contact;
  -- The fee schedule from the client's signed agreement(s), to help decide what is earned now
  select string_agg(format('%s: $%s%s', coalesce(nullif(m->>'name', ''), 'Milestone'), coalesce(m->>'fee', '0'), case when coalesce(m->>'due', '') <> '' then ' (due ' || (m->>'due') || ')' else '' end), '; ')
    into v_ms from public.agreements a, jsonb_array_elements(case when jsonb_typeof(a.data->'milestones') = 'array' then a.data->'milestones' else '[]'::jsonb end) m
    where a.contact_id = p_contact and a.status = 'signed';
  insert into public.tasks (contact_id, title, details, due_date, priority, assigned_to, created_by, link, auto_key)
  values (p_contact, 'Move earned fees from trust: ' || coalesce(v_name, 'client'),
    p_why || '. Trust balance: $' || to_char(v_bal, 'FM999,999,990.00') || '.' ||
    case when v_ms is not null then E'\nFees in the agreement: ' || v_ms || '.' else '' end ||
    E'\n1. Billing → New invoice for the work done (the invoice must be issued to the client before the money leaves the client account).' ||
    E'\n2. Receive payment → "Transfer from client''s trust funds" (or Trust → Pay invoice from trust).' ||
    E'\n3. Move the money at the bank: cheque, or e-transfer to the business account in your name. This reminder closes itself after step 2.',
    ((now() at time zone 'America/Edmonton')::date + 3), 'high', v_owner, null, '#/contacts/' || p_contact, p_key)
  on conflict do nothing;
  if v_owner is not null then
    perform public._notify(v_owner, 'invoice', 'Earned fees to move from trust: ' || coalesce(v_name, 'client'), p_why, '#/contacts/' || p_contact);
  end if;
end $$;
revoke execute on function public._trust_reminder(uuid, text, text) from public, anon, authenticated;

-- Pathway assessment marked final = the consultation is done
create or replace function public._trust_on_pathway() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'final' and old.status is distinct from 'final' then
    perform public._trust_reminder(new.contact_id, 'trust:pa:' || new.id, 'Consultation finished: pathway assessment ' || new.number || ' marked final');
  end if;
  return new;
end $$;
drop trigger if exists trust_on_pathway on public.pathway_assessments;
create trigger trust_on_pathway after update of status on public.pathway_assessments for each row execute function public._trust_on_pathway();

-- Case submitted, decided or closed = a stage of the work is done
create or replace function public._trust_on_case() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('submitted', 'approved', 'refused', 'withdrawn', 'closed') then
    perform public._trust_reminder(new.contact_id, 'trust:case:' || new.id || ':' || new.status,
      'Case ' || new.case_number || ' is now ' || case new.status when 'submitted' then 'submitted to IRCC' when 'approved' then 'approved' when 'refused' then 'refused' when 'withdrawn' then 'withdrawn' else 'closed' end);
  end if;
  return new;
end $$;
drop trigger if exists trust_on_case on public.cases;
create trigger trust_on_case after update of status on public.cases for each row execute function public._trust_on_case();

-- Daily: consultations that have ended, and agreement milestones whose date has passed
create or replace function public.trust_reminder_sweep() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id, contact_id, starts_at from public.appointments
           where kind = 'consultation' and contact_id is not null and coalesce(ends_at, starts_at + interval '1 hour') < now()
             and starts_at > now() - interval '21 days' loop
    perform public._trust_reminder(r.contact_id, 'trust:appt:' || r.id, 'Consultation held on ' || to_char(r.starts_at at time zone 'America/Edmonton', 'Mon DD, YYYY'));
    n := n + 1;
  end loop;
  for r in select a.id, a.contact_id, a.number, m.i, m.v from public.agreements a,
             jsonb_array_elements(case when jsonb_typeof(a.data->'milestones') = 'array' then a.data->'milestones' else '[]'::jsonb end) with ordinality m(v, i)
           where a.status = 'signed' and (case when coalesce(m.v->>'due', '') ~ '^\d{4}-\d{2}-\d{2}$' then (m.v->>'due')::date end) <= (now() at time zone 'America/Edmonton')::date
             and (case when coalesce(m.v->>'fee', '') ~ '^[0-9]+(\.[0-9]+)?$' then (m.v->>'fee')::numeric else 0 end) > 0 loop
    perform public._trust_reminder(r.contact_id, 'trust:ms:' || r.id || ':' || r.i,
      'Agreement ' || r.number || ' milestone "' || coalesce(nullif(r.v->>'name', ''), 'Milestone') || '" ($' || (r.v->>'fee') || ') was due ' || (r.v->>'due'));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.trust_reminder_sweep() from public, anon, authenticated;
select cron.unschedule('trust-reminders') where exists (select 1 from cron.job where jobname = 'trust-reminders');
select cron.schedule('trust-reminders', '0 14 * * *', $$select public.trust_reminder_sweep()$$);

-- Money taken from the client's trust funds for an invoice: the reminders for that client are done.
create or replace function public._trust_done() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.method = 'trust' and not new.voided then
    update public.tasks set done = true, done_at = now(),
      details = coalesce(details, '') || E'\nDone: ' || new.number || ' ($' || to_char(new.amount, 'FM999,999,990.00') || ') moved from trust on ' || new.payment_date
    where contact_id = new.contact_id and auto_key like 'trust:%' and not done;
  end if;
  return new;
end $$;
drop trigger if exists trust_done on public.payments;
create trigger trust_done after insert on public.payments for each row execute function public._trust_done();

-- Monthly client account report (CICC Client Account Regulation s. 9.1): what each client had in the client account at the
-- start and end of the month, every movement in the month (with the invoice it paid), and the book balance to reconcile with
-- the bank statement.
create or replace function public.client_account_report(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_from date := date_trunc('month', p_month)::date; v_to date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_liab uuid := public.acct('trust_liability'); v_bank uuid := public.acct('trust_bank');
begin
  if not public.has_perm('finance.view') then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'from', v_from, 'to', v_to,
    'clients', coalesce((select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object('contact_id', c.id, 'name', c.full_name,
        'opening', coalesce(sum(l.credit - l.debit) filter (where e.entry_date < v_from), 0),
        'received', coalesce(sum(l.credit) filter (where e.entry_date between v_from and v_to), 0),
        'paid_out', coalesce(sum(l.debit) filter (where e.entry_date between v_from and v_to), 0),
        'closing', coalesce(sum(l.credit - l.debit) filter (where e.entry_date <= v_to), 0)) x
      from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.contacts c on c.id = l.contact_id
      where l.account_id = v_liab and e.entry_date <= v_to
      group by c.id, c.full_name
      having coalesce(sum(l.credit - l.debit) filter (where e.entry_date <= v_to), 0) <> 0
          or coalesce(sum(l.credit + l.debit) filter (where e.entry_date between v_from and v_to), 0) <> 0) s), '[]'::jsonb),
    'movements', coalesce((select jsonb_agg(jsonb_build_object('date', e.entry_date, 'name', c.full_name, 'in', l.credit, 'out', l.debit,
        'what', coalesce(l.description, e.memo), 'ref', coalesce(p.number, t.reference, ''), 'method', coalesce(p.method, t.method, ''),
        'invoices', (select string_agg(i.number, ', ') from public.payment_applications pa join public.invoices i on i.id = pa.invoice_id where pa.payment_id = p.id))
        order by e.entry_date, e.entry_no)
      from public.journal_lines l join public.journal_entries e on e.id = l.entry_id left join public.contacts c on c.id = l.contact_id
        left join public.payments p on e.source_type = 'payment' and p.id = e.source_id
        left join public.trust_transactions t on e.source_type = 'trust' and t.id = e.source_id
      where l.account_id = v_liab and e.entry_date between v_from and v_to), '[]'::jsonb),
    'liability_total', (select coalesce(sum(l.credit - l.debit), 0) from public.journal_lines l join public.journal_entries e on e.id = l.entry_id where l.account_id = v_liab and e.entry_date <= v_to),
    'bank_book', (select coalesce(sum(l.debit - l.credit), 0) from public.journal_lines l join public.journal_entries e on e.id = l.entry_id where l.account_id = v_bank and e.entry_date <= v_to),
    'bank_statement', (select jsonb_build_object('date', r.statement_date, 'balance', r.ending_balance) from public.reconciliations r
      where r.account_id = v_bank and r.statement_date between v_from and v_to order by r.statement_date desc limit 1),
    'signed_off', (select jsonb_build_object('at', m.signed_at, 'note', m.note) from public.month_closes m where m.month = v_from)
  );
end $$;
grant execute on function public.client_account_report(date) to authenticated;
