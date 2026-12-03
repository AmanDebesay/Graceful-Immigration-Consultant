-- Safeguards so money is recorded where it really went, once (lessons from the Nov 2026 bank reconciliation):
--   * Interac deposit emails name the account ("Account ending in 1234"): the last 4 digits of each bank account are kept in
--     settings, and the e-Transfer reader uses them before anything else.
--   * money_check: before a payment is typed in by hand, look for the same reference already recorded, an e-Transfer of the
--     same amount still waiting to be receipted, and money the client already has in the client account.
--   * money_health: client account shortfall (books less than owed to clients), the business's own money in the client
--     account (allowed for bank fees, CICC Client Account Regulation s. 5.1(a)), card money still at Stripe, e-Transfers
--     waiting, and bank accounts not reconciled for last month (s. 9.1).
alter table public.org_settings add column if not exists operating_last4 text check (operating_last4 ~ '^\d{3,4}$');
alter table public.org_settings add column if not exists trust_last4 text check (trust_last4 ~ '^\d{3,4}$');
alter table public.etransfers add column if not exists account_last4 text;

create or replace function public.money_check(p_contact uuid, p_amount numeric, p_reference text default null, p_date date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_ref text := nullif(upper(regexp_replace(coalesce(p_reference, ''), '\s', '', 'g')), ''); v_day date := coalesce(p_date, (now() at time zone 'America/Edmonton')::date);
begin
  if not public.has_perm('finance.manage') then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    -- the same e-Transfer / cheque reference already on a receipt
    'same_ref', case when v_ref is null then '[]'::jsonb else coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('kind', 'payment', 'number', p.number, 'amount', p.amount, 'date', p.payment_date, 'name', c.full_name) x
          from public.payments p left join public.contacts c on c.id = p.contact_id
         where not p.voided and upper(regexp_replace(coalesce(p.reference, ''), '\s', '', 'g')) = v_ref
        union all
        select jsonb_build_object('kind', 'trust', 'number', t.number, 'amount', t.amount, 'date', t.txn_date, 'name', c.full_name)
          from public.trust_transactions t left join public.contacts c on c.id = t.contact_id
         where t.type = 'deposit' and upper(regexp_replace(coalesce(t.reference, ''), '\s', '', 'g')) = v_ref) s), '[]'::jsonb) end,
    'etransfer_by_ref', (select jsonb_build_object('id', e.id, 'amount', e.amount, 'left', e.amount - e.receipted_amount, 'account', e.account, 'sender', e.sender_name)
                           from public.etransfers e where v_ref is not null and upper(e.reference) = v_ref limit 1),
    -- e-Transfers of this amount still waiting for a receipt (within 10 days)
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'amount', e.amount, 'left', e.amount - e.receipted_amount, 'sender', e.sender_name,
                  'date', (e.received_at at time zone 'America/Edmonton')::date, 'account', e.account, 'reference', e.reference) order by e.received_at desc)
                from public.etransfers e where e.status = 'new' and (e.amount - e.receipted_amount) >= p_amount - 0.005
                 and abs((e.received_at at time zone 'America/Edmonton')::date - v_day) <= 10), '[]'::jsonb),
    'etransfers_known', exists (select 1 from public.etransfers where received_at > now() - interval '30 days'),
    'trust_balance', case when p_contact is null then 0 else (select coalesce(sum(credit - debit), 0) from public.journal_lines
                       where account_id = public.acct('trust_liability') and contact_id = p_contact) end);
end $$;
revoke execute on function public.money_check(uuid, numeric, text, date) from public, anon;
grant execute on function public.money_check(uuid, numeric, text, date) to authenticated;

-- The business's own money into the client account to pay its bank fees (s. 5.1(a)), or the surplus back to operating.
-- Never client money: out is limited to what is above the total owed to clients.
create or replace function public.trust_own_funds(p_date date, p_amount numeric, p_in boolean, p_from uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_op uuid := coalesce(p_from, public.acct('operating_bank')); v_tb uuid := public.acct('trust_bank'); v_spare numeric; v_id uuid;
begin
  perform public._require_finance();
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount.'; end if;
  if not exists (select 1 from public.accounts where id = v_op and subtype = 'bank') then raise exception 'Choose the operating bank account.'; end if;
  if not p_in then
    select (select coalesce(sum(debit - credit), 0) from public.journal_lines where account_id = v_tb)
         - (select coalesce(sum(credit - debit), 0) from public.journal_lines where account_id = public.acct('trust_liability')) into v_spare;
    if p_amount > v_spare + 0.004 then raise exception 'Only % of the client account is the business''s own money. The rest belongs to clients.', round(greatest(v_spare, 0), 2); end if;
  end if;
  v_id := public._post_entry(p_date, case when p_in then 'Business''s own money into the client account for bank fees (CICC s. 5.1(a))'
                                          else 'Business''s own money back from the client account (not client money)' end, 'transfer', null, jsonb_build_array(
    jsonb_build_object('account_id', case when p_in then v_tb else v_op end, 'debit', p_amount, 'description', case when p_in then 'Own money for bank fees (not client money)' else 'Own money back from the client account' end),
    jsonb_build_object('account_id', case when p_in then v_op else v_tb end, 'credit', p_amount, 'description', case when p_in then 'To the client account for bank fees' else 'Own money back to operating' end)));
  perform public.log_audit(case when p_in then 'own_funds_in' else 'own_funds_out' end, 'trust', v_id::text, jsonb_build_object('amount', p_amount, 'date', p_date));
  return v_id;
end $$;
revoke execute on function public.trust_own_funds(date, numeric, boolean, uuid) from public, anon;
grant execute on function public.trust_own_funds(date, numeric, boolean, uuid) to authenticated;

create or replace function public.money_health() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_bank numeric; v_liab numeric; v_month date := (date_trunc('month', (now() at time zone 'America/Edmonton')) - interval '1 month')::date;
  v_end date := (date_trunc('month', (now() at time zone 'America/Edmonton')) - interval '1 day')::date;
begin
  if not public.has_perm('finance.view') then raise exception 'Not allowed'; end if;
  select coalesce(sum(debit - credit), 0) into v_bank from public.journal_lines where account_id = public.acct('trust_bank');
  select coalesce(sum(credit - debit), 0) into v_liab from public.journal_lines where account_id = public.acct('trust_liability');
  return jsonb_build_object(
    'trust_bank', v_bank, 'owed_to_clients', v_liab, 'own_funds', greatest(v_bank - v_liab, 0), 'shortfall', greatest(v_liab - v_bank, 0),
    'negative_clients', coalesce((select jsonb_agg(jsonb_build_object('contact_id', c.id, 'name', c.full_name, 'balance', b.bal)) from (
        select contact_id, sum(credit - debit) bal from public.journal_lines where account_id = public.acct('trust_liability') and contact_id is not null
        group by contact_id having sum(credit - debit) < -0.004) b join public.contacts c on c.id = b.contact_id), '[]'::jsonb),
    'stripe_waiting', (select coalesce(sum(debit - credit), 0) from public.journal_lines where account_id = public.acct('stripe_clearing')),
    'etransfers_waiting', (select count(*) from public.etransfers where status = 'new'),
    'etransfers_waiting_amount', (select coalesce(sum(amount - receipted_amount), 0) from public.etransfers where status = 'new'),
    'month', v_month, 'month_end', v_end,
    -- bank accounts with activity up to the end of last month whose last reconciliation is earlier than that
    'to_reconcile', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'code', a.code, 'last', r.last) order by a.code)
        from public.accounts a left join lateral (select max(statement_date) last from public.reconciliations where account_id = a.id) r on true
       where a.active and a.subtype in ('bank', 'trust_bank') and coalesce(a.system_key, '') <> 'stripe_clearing'
         and coalesce(r.last, date '1900-01-01') < v_end
         and exists (select 1 from public.journal_lines l join public.journal_entries e on e.id = l.entry_id where l.account_id = a.id and e.entry_date <= v_end)
         -- a closed account at $0 (e.g. the old RBC account) needs no more statements
         and (a.subtype = 'trust_bank' or (select coalesce(sum(l.debit - l.credit), 0) from public.journal_lines l where l.account_id = a.id) <> 0)), '[]'::jsonb));
end $$;
revoke execute on function public.money_health() from public, anon;
grant execute on function public.money_health() to authenticated;
