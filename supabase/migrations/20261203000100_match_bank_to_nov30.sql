-- One-time correction (owner's request, Dec 3 2026): the books now match the bank statements to Nov 30, 2026.
-- No client details here (the repository is public); records are found by their numbers.
--
-- What the statements showed:
--   RBC chequing (Oct 13 – Nov 23, now closed): owner loan $800 (Oct 30); ATM withdrawal $155 on Nov 2 ($140 camera +
--   $10 tripod paid in cash + $5 ATM operator fee), Interac fee $2, monthly fee $6; client payment $300 (Nov 17, INV-1007);
--   the whole $937 moved to TD on Nov 23.
--   TD operating: $937 from RBC (Nov 23), monthly plan fee $3.60 (Nov 30).
--   TD client account: $400 (Nov 27) + $100 (Nov 30) from clients, monthly plan fee $3.60 (Nov 30); the owner then moved
--   $25 of the business's own money in to cover bank fees (CICC Client Account Regulation s. 5.1(a)).
--   Stripe has not paid out INV-1011's card payment yet: it never went into the client account, so the Dec 2 correction
--   (20261202000900) is undone and the card payment PMT-00007, whose receipt the client already has, stands again.
--   Expenses bought before the business account existed, or with personal money, were paid by the owner personally.
do $$
declare
  v_op uuid := public.acct('operating_bank'); v_tb uuid := public.acct('trust_bank'); v_sh uuid := public.acct('shareholder_loan');
  v_fee uuid; v_rbc uuid; p7 public.payments; p8 public.payments; t4 public.trust_transactions; v_inv uuid; x record;
  v_today date := (now() at time zone 'America/Edmonton')::date;
begin
  if exists (select 1 from public.accounts where code = '1001') then raise notice 'Already done'; return; end if;
  select id into v_fee from public.accounts where code = '5200';
  insert into public.accounts (code, name, type, subtype, description)
  values ('1001', 'RBC Business Chequing (closed)', 'asset', 'bank', 'First business account, Oct 13 to Nov 23, 2026. Its balance was moved to TD.')
  returning id into v_rbc;

  -- 1) Undo the Dec 2 client-account correction: the card money is still at Stripe
  select * into p8 from public.payments where number = 'PMT-00008';
  select * into p7 from public.payments where number = 'PMT-00007';
  select * into t4 from public.trust_transactions where number = 'TRD-00004';
  select invoice_id into v_inv from public.payment_applications where payment_id = p7.id limit 1;
  perform set_config('gi.posting', 'on', true);
  delete from public.payment_applications where payment_id = p8.id;
  delete from public.payments where id = p8.id;
  delete from public.journal_entries where id = p8.entry_id;
  delete from public.trust_transactions where id = t4.id;
  delete from public.journal_entries where id = t4.entry_id;
  -- the reversals of the card payment and of its Stripe fee entry go, so both stand again
  delete from public.journal_entries where reverses in (p7.entry_id, (select id from public.journal_entries where memo = 'Stripe processing fee for INV-1011' and source_type = 'manual'));
  update public.payments set voided = false where id = p7.id;
  update public.invoices set amount_paid = total, status = 'paid' where id = v_inv;
  perform set_config('gi.posting', 'off', true);
  insert into public.activities (type, contact_id, body)
  values ('note', p7.contact_id, 'Books corrected (Dec 3): the $50 card payment for INV-1011 is waiting at Stripe ($48.25 after the $1.75 Stripe fee). It never went into the client account; it is recorded in the operating account when Stripe pays it out.');

  -- 2) RBC: the owner loan and the client payment of Nov 17 went into RBC, not TD
  update public.journal_lines set account_id = v_rbc, description = 'Owner loan to the business (e-Transfer into RBC)'
   where account_id = v_op and entry_id = (select id from public.journal_entries where memo = 'Owner contributed from personal funds' and source_type = 'transfer');
  update public.journal_entries set memo = 'Owner loan to the business (e-Transfer into RBC)' where memo = 'Owner contributed from personal funds' and source_type = 'transfer';
  update public.journal_lines set account_id = v_rbc where account_id = v_op and entry_id = (select entry_id from public.payments where number = 'PMT-00004');
  update public.payments set deposit_account_id = v_rbc where number = 'PMT-00004';

  -- camera and tripod: paid with the cash withdrawn from RBC on Nov 2
  for x in select * from public.expenses where payee ilike 'Canon Camera%' and amount = 150 and not voided loop
    update public.expenses set payment_account_id = v_rbc, memo = 'Camera $140 + tripod $10, paid in cash withdrawn from RBC on Nov 2' where id = x.id;
    update public.journal_lines set account_id = v_rbc where entry_id = x.entry_id and account_id = v_op;
  end loop;
  perform public._post_entry(date '2026-11-02', 'RBC fees: ATM operator fee $5 (in the $155 withdrawal), Interac fee $2, monthly fee $6', 'manual', null, jsonb_build_array(
    jsonb_build_object('account_id', v_fee, 'debit', 13, 'description', 'RBC ATM, Interac and monthly fees'),
    jsonb_build_object('account_id', v_rbc, 'credit', 13, 'description', 'RBC ATM, Interac and monthly fees')));
  perform public._post_entry(date '2026-11-23', 'RBC balance moved to the TD operating account', 'transfer', null, jsonb_build_array(
    jsonb_build_object('account_id', v_op, 'debit', 937, 'description', 'From RBC'),
    jsonb_build_object('account_id', v_rbc, 'credit', 937, 'description', 'To TD operating')));

  -- 3) Paid personally by the owner (owed back to the owner, like the other personal-card expenses)
  for x in select * from public.expenses where not voided and payment_account_id = v_op and (
      (payee ilike 'MOBIFOTO%' and amount = 31.49) or (payee ilike 'Green Screen%' and amount = 15) or
      (payee ilike 'Ubeesize%' and amount = 76.62) or (payee ilike 'NICOLE BORAS%' and amount = 200)) loop
    update public.expenses set payment_account_id = v_sh, memo = concat_ws(' ', nullif(memo, ''), 'Paid personally by the owner.') where id = x.id;
    update public.journal_lines set account_id = v_sh where entry_id = x.entry_id and account_id = v_op;
  end loop;

  -- 4) TD monthly plan fees (Nov 30). The client-account fee is the business's cost, never the clients'.
  perform public._post_entry(date '2026-11-30', 'TD monthly plan fee, operating account', 'manual', null, jsonb_build_array(
    jsonb_build_object('account_id', v_fee, 'debit', 3.60, 'description', 'TD monthly plan fee'),
    jsonb_build_object('account_id', v_op, 'credit', 3.60, 'description', 'TD monthly plan fee')));
  perform public._post_entry(date '2026-11-30', 'TD monthly plan fee, client account (a business cost, covered with the business''s own money)', 'manual', null, jsonb_build_array(
    jsonb_build_object('account_id', v_fee, 'debit', 3.60, 'description', 'TD monthly plan fee, client account'),
    jsonb_build_object('account_id', v_tb, 'credit', 3.60, 'description', 'TD monthly plan fee')));

  -- 5) The business's own money into the client account for bank fees
  perform public._post_entry(v_today, 'Business''s own money into the client account to cover bank fees (CICC Client Account Regulation s. 5.1(a))', 'transfer', null, jsonb_build_array(
    jsonb_build_object('account_id', v_tb, 'debit', 25, 'description', 'Own money for bank fees (not client money)'),
    jsonb_build_object('account_id', v_op, 'credit', 25, 'description', 'To the client account for bank fees')));

  -- 6) One $400 e-Transfer into the client account on Nov 27 paid for two clients' status checks ($200 each). PMT-00013
  --    recorded one of them again as a new e-Transfer into operating, which never came: it is voided. The work is not done
  --    yet, so both $200 stay in the client account (unearned) and INV-1009 stays open until it is.
  select * into p8 from public.payments where number = 'PMT-00013' and not voided;
  if found then
    perform public._reverse_entry(p8.entry_id, v_today, 'payment_void', 'Void payment PMT-00013: this $200 is already held in the client account (Nov 27 e-Transfer)');
    perform set_config('gi.posting', 'on', true);
    update public.invoices i set amount_paid = i.amount_paid - a.amount, status = case when i.amount_paid - a.amount <= 0 then 'open' else 'partial' end
      from public.payment_applications a where a.payment_id = p8.id and i.id = a.invoice_id;
    update public.payments set voided = true where id = p8.id;
    perform set_config('gi.posting', 'off', true);
    insert into public.activities (type, contact_id, body)
    values ('note', p8.contact_id, 'Books corrected (Dec 3): the $200 for INV-1009 is held in the client account since the Nov 27 e-Transfer (one $400 e-Transfer for two clients); the second payment recorded on Dec 2 was a duplicate and is voided. It moves to operating when the work is done.');
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (null, 'books_corrected', 'journal', null, jsonb_build_object('note', 'Books matched to the RBC and TD statements to Nov 30, 2026; client-account correction of Dec 2 undone (card payment still at Stripe); duplicate INV-1009 payment voided (the $200 stays in the client account until earned).'));
end $$;
