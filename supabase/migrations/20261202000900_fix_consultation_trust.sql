-- One-time correction (owner's request, Dec 2 2026): one client's $50 consultation fee (INV-1011) was paid by card on
-- Nov 30 and Stripe paid it out into the CLIENT (trust) account ($48.25 after Stripe's $1.75 fee), but the books recorded it
-- as business money in 1020 Stripe Balance. The consultation was held Dec 2 (pathway assessment final), so the fee is earned
-- and, being invoiced, may now leave the client account (CICC Client Account Regulation s. 6.1(a)(iii)).
-- The books now show what happened at the bank:
--   Nov 30  card payment PMT-00007 and its Stripe-fee entry reversed;
--           client account deposit for the client: $48.25 in the trust bank + $1.75 Stripe fee = $50 held for the client;
--   Dec 2   INV-1011 paid from the client account: $48.25 to the operating account, the client's balance back to $0.
-- Runs once (skips itself if PMT-00007 is already void).
do $$
declare
  v_pay public.payments; v_inv public.invoices; v_c uuid; v_fee_entry uuid; v_t uuid; v_e uuid; v_p uuid; v_fee_acct uuid;
begin
  select * into v_pay from public.payments where number = 'PMT-00007';
  if not found or v_pay.voided then raise notice 'Nothing to do'; return; end if;
  select * into v_inv from public.invoices where number = 'INV-1011';
  v_c := v_pay.contact_id;
  if v_inv.contact_id is distinct from v_c then raise exception 'INV-1011 is not this client''s invoice'; end if;
  select id into v_fee_acct from public.accounts where code = '5200';
  select e.id into v_fee_entry from public.journal_entries e where e.memo = 'Stripe processing fee for INV-1011' and e.source_type = 'manual' limit 1;

  -- 1) Undo the card payment (as "void payment" does) and the Stripe fee entry, dated Nov 30
  perform public._reverse_entry(v_pay.entry_id, date '2026-11-30', 'payment_void', 'Void payment PMT-00007: the card money was paid out into the client (trust) account');
  if v_fee_entry is not null then perform public._reverse_entry(v_fee_entry, date '2026-11-30', 'manual', 'Stripe fee for INV-1011 moved to the client-account deposit'); end if;
  perform set_config('gi.posting', 'on', true);
  update public.invoices i set amount_paid = i.amount_paid - a.amount, status = case when i.amount_paid - a.amount <= 0 then 'open' else 'partial' end
    from public.payment_applications a where a.payment_id = v_pay.id and i.id = a.invoice_id;
  update public.payments set voided = true where id = v_pay.id;

  -- 2) Nov 30: held in the client account for the client ($48.25 arrived; Stripe kept $1.75)
  insert into public.trust_transactions (contact_id, txn_date, type, amount, method, reference, memo)
  values (v_c, date '2026-11-30', 'deposit', 50, 'card', 'Stripe payout', 'Consultation fee paid by card (INV-1011), held in the client account until the consultation; Stripe fee $1.75')
  returning id into v_t;
  v_e := public._post_entry(date '2026-11-30', 'Consultation fee into the client account (Stripe payout $48.25 + $1.75 Stripe fee)', 'trust', v_t, jsonb_build_array(
    jsonb_build_object('account_id', public.acct('trust_bank'), 'debit', 48.25, 'contact_id', v_c, 'description', 'Stripe payout into the client account'),
    jsonb_build_object('account_id', v_fee_acct, 'debit', 1.75, 'contact_id', v_c, 'description', 'Stripe fee taken from the payout'),
    jsonb_build_object('account_id', public.acct('trust_liability'), 'credit', 50, 'contact_id', v_c, 'description', 'Consultation fee held for the client')));
  update public.trust_transactions set entry_id = v_e where id = v_t;

  -- 3) Dec 2: consultation held, INV-1011 paid from the client account; $48.25 moved to the operating account
  insert into public.payments (contact_id, payment_date, amount, method, deposit_account_id, reference, memo, receipt_pending)
  values (v_c, date '2026-12-02', 50, 'trust', public.acct('operating_bank'), 'INV-1011', 'Consultation held Dec 2: fee moved from the client account to operating ($48.25 transferred)', false)
  returning id into v_p;
  v_e := public._post_entry(date '2026-12-02', 'INV-1011 paid from the client account (consultation held Dec 2)', 'payment', v_p, jsonb_build_array(
    jsonb_build_object('account_id', public.acct('trust_liability'), 'debit', 50, 'contact_id', v_c, 'description', 'Earned fee: consultation held'),
    jsonb_build_object('account_id', public.acct('ar'), 'credit', 50, 'contact_id', v_c, 'description', 'INV-1011 paid'),
    jsonb_build_object('account_id', public.acct('operating_bank'), 'debit', 48.25, 'contact_id', v_c, 'description', 'Transfer from the client account'),
    jsonb_build_object('account_id', public.acct('trust_bank'), 'credit', 48.25, 'contact_id', v_c, 'description', 'Transfer to the operating account')));
  update public.payments set entry_id = v_e where id = v_p;
  insert into public.payment_applications (payment_id, invoice_id, amount) values (v_p, v_inv.id, 50);
  update public.invoices set amount_paid = amount_paid + 50, status = case when amount_paid + 50 >= total then 'paid' else 'partial' end where id = v_inv.id;
  perform set_config('gi.posting', 'off', true);

  insert into public.activities (type, contact_id, body)
  values ('note', v_c, 'Books corrected: the $50 consultation fee (INV-1011) was held in the client account from Nov 30 ($48.25 after the Stripe fee) and moved to the operating account on Dec 2 after the consultation.');
  update public.contacts set stage = 'assessed' where id = v_c and stage in ('new', 'contacted', 'consultation_booked');
end $$;
