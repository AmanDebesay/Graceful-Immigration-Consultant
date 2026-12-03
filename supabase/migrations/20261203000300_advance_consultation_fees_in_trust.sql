-- Consultation fees paid in advance (card, at booking) are the client's money until the consultation is held, so they are
-- held in the client (trust) account, not income (CICC Client Account Regulation 2021-001 s. 4.2: unearned money goes into
-- the client account). The owner's decision of Dec 3, 2026; Stripe pays out to the client account.
--   At booking: the consultation invoice is issued (open) and the card money is held for the client: Stripe balance (in
--   transit to the client account) / Client trust liability. Stripe's fee is the business's cost (5200), so the client
--   account holds the fee less than is owed until the business's own money covers it (s. 5.1(a)); Trust shows it.
--   The appointment is linked to the client, so once the consultation has ended the "move earned fees" reminder appears;
--   paying the invoice from the client's trust funds then moves the fee to operating and closes the reminder.
--   Stripe payouts are recorded with stripe_payout_record: into the client account (or operating, if Stripe pays there).
alter table public.stripe_payments add column if not exists trust_id uuid references public.trust_transactions(id) on delete set null;

create or replace function public.stripe_record_booking(p_session text, p_name text, p_email text, p_phone text, p_item text, p_desc text,
  p_net numeric, p_gst numeric, p_fee numeric, p_date date, p_reference text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_contact uuid; v_inv public.invoices; v_inv_id uuid; v_item public.items; v_entry uuid; v_t uuid; v_lines jsonb;
        v_clear uuid := public.acct('stripe_clearing'); v_fee_acct uuid := (select id from public.accounts where code = '5200');
        v_rate numeric := case when round(coalesce(p_gst, 0), 2) > 0 then (select coalesce(gst_rate, 5) from public.org_settings where id = 1) else 0 end;
begin
  if exists (select 1 from public.stripe_payments where session_id = p_session) then
    return (select coalesce(trust_id, payment_id) from public.stripe_payments where session_id = p_session);
  end if;
  select id into v_contact from public.contacts where lower(email) = lower(p_email) order by created_at limit 1;
  if v_contact is null then
    insert into public.contacts (full_name, email, phone, source, stage) values (left(p_name, 120), lower(p_email), nullif(p_phone, ''), 'website', 'consultation_booked')
    returning id into v_contact;
  end if;
  -- the booked consultation belongs to this client (so the reminder comes once it has been held)
  update public.appointments set contact_id = v_contact
   where id = (select appointment_id from public.pending_bookings where session_id = p_session) and contact_id is null;
  select * into v_item from public.items where name = p_item limit 1;

  insert into public.invoices (contact_id, issue_date, due_date, notes)
  values (v_contact, p_date, p_date, 'Paid by card when booking on the website. Held in the client account until the consultation is held.')
  returning id into v_inv_id;
  insert into public.invoice_lines (invoice_id, position, item_id, description, quantity, unit_price, taxable, tax_rate, account_id)
  values (v_inv_id, 0, v_item.id, left(p_desc, 300), 1, round(p_net, 2), v_rate > 0, v_rate,
          coalesce(v_item.income_account_id, public.acct('consult_income'), public.acct('service_income')));
  select * into v_inv from public.invoices where id = v_inv_id;
  select jsonb_agg(x) into v_lines from (
    select jsonb_build_object('account_id', public.acct('ar'), 'debit', v_inv.total, 'contact_id', v_contact, 'description', 'Invoice ' || v_inv.number) x
    union all
    select jsonb_build_object('account_id', account_id, 'credit', sum(amount), 'contact_id', v_contact, 'description', 'Invoice ' || v_inv.number)
      from public.invoice_lines where invoice_id = v_inv_id group by account_id
    union all
    select jsonb_build_object('account_id', public.acct('gst'), 'credit', v_inv.tax_total, 'contact_id', v_contact, 'description', 'GST on ' || v_inv.number)
      where v_inv.tax_total > 0) s;
  v_entry := public._post_entry(p_date, 'Invoice ' || v_inv.number, 'invoice', v_inv_id, v_lines, null);
  perform set_config('gi.posting', 'on', true);
  update public.invoices set status = 'open', entry_id = v_entry, sent_at = now() where id = v_inv_id;
  perform set_config('gi.posting', 'off', true);

  -- The card money: held for the client (in transit at Stripe until it pays out to the client account)
  insert into public.trust_transactions (contact_id, txn_date, type, amount, method, reference, memo, received_from)
  values (v_contact, p_date, 'deposit', v_inv.total, 'card', left(p_reference, 120),
          'Consultation fee paid in advance by card (' || v_inv.number || '), held until the consultation is held', left(p_name, 120))
  returning id into v_t;
  v_entry := public._post_entry(p_date, 'Consultation fee paid in advance by card (' || v_inv.number || '): held for the client', 'trust', v_t, jsonb_build_array(
    jsonb_build_object('account_id', v_clear, 'debit', v_inv.total, 'contact_id', v_contact, 'description', 'Card payment at Stripe, paid out to the client account'),
    jsonb_build_object('account_id', public.acct('trust_liability'), 'credit', v_inv.total, 'contact_id', v_contact, 'description', 'Consultation fee held for the client')), null);
  update public.trust_transactions set entry_id = v_entry where id = v_t;

  if coalesce(p_fee, 0) > 0 and v_fee_acct is not null then
    perform public._post_entry(p_date, 'Stripe processing fee for ' || v_inv.number || ' (business cost)', 'manual', null, jsonb_build_array(
      jsonb_build_object('account_id', v_fee_acct, 'debit', round(p_fee, 2), 'description', 'Stripe fee'),
      jsonb_build_object('account_id', v_clear, 'credit', round(p_fee, 2), 'description', 'Stripe fee')), null);
  end if;
  insert into public.stripe_payments (session_id, invoice_id, payment_id, trust_id, amount, fee) values (p_session, v_inv_id, null, v_t, v_inv.total, round(coalesce(p_fee, 0), 2));
  perform public.log_audit('online_payment', 'invoice', v_inv_id::text, jsonb_build_object('number', v_inv.number, 'total', v_inv.total, 'source', 'website booking', 'held_in', 'client account'));
  return v_t;
end $$;
revoke execute on function public.stripe_record_booking(text, text, text, text, text, text, numeric, numeric, numeric, date, text) from public, anon, authenticated;
grant execute on function public.stripe_record_booking(text, text, text, text, text, text, numeric, numeric, numeric, date, text) to service_role;

-- A Stripe payout that reached the bank: Stripe balance → the account it landed in. Once per payout.
create or replace function public.stripe_payout_record(p_payout text, p_date date, p_amount numeric, p_to text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_to uuid := case p_to when 'trust' then public.acct('trust_bank') when 'operating' then public.acct('operating_bank') end; v_id uuid;
begin
  perform public._require_finance();
  if v_to is null then raise exception 'Choose the account the payout went into.'; end if;
  if p_payout !~ '^po_[A-Za-z0-9]+$' then raise exception 'Not a Stripe payout.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount.'; end if;
  if exists (select 1 from public.journal_entries where memo like 'Stripe payout ' || p_payout || ' %') then raise exception 'This payout is already recorded.'; end if;
  v_id := public._post_entry(p_date, 'Stripe payout ' || p_payout || ' to the ' || case p_to when 'trust' then 'client account' else 'operating account' end, 'transfer', null, jsonb_build_array(
    jsonb_build_object('account_id', v_to, 'debit', p_amount, 'description', 'Stripe payout'),
    jsonb_build_object('account_id', public.acct('stripe_clearing'), 'credit', p_amount, 'description', 'Stripe payout')));
  perform public.log_audit('stripe_payout', 'journal', v_id::text, jsonb_build_object('payout', p_payout, 'amount', p_amount, 'to', p_to));
  return v_id;
end $$;
revoke execute on function public.stripe_payout_record(text, date, numeric, text) from public, anon;
grant execute on function public.stripe_payout_record(text, date, numeric, text) to authenticated;

-- Payment reminders: not for invoices the client's money in the client account already covers.
create or replace function public.invoice_reminder_sweep() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_today date := (now() at time zone 'America/Edmonton')::date; v_step int; v_owner uuid;
begin
  for r in select i.id, i.number, i.contact_id, i.case_id, i.balance, i.due_date, i.pay_token, c.full_name, c.email
           from public.invoices i join public.contacts c on c.id = i.contact_id
           where i.status in ('open', 'partial') and i.balance > 0 and i.due_date < v_today and coalesce(c.email, '') <> ''
             -- not when the client's money in the client account already covers it (paid in advance, moved once earned)
             and public.trust_balance(i.contact_id) < i.balance loop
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
