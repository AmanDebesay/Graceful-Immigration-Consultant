-- Trust → operating transfers, reviewed weekly.
-- 1. trust_bank_moves: a payment taken from a client's trust funds (receive_payment with method 'trust') moves the money
--    in the books at once; the money must still be moved between the bank accounts. Marking it here says that was done.
-- 2. trust_transfers_due(): one list of (a) earned fees waiting to be invoiced and moved (the open trust reminders) and
--    (b) moves recorded in the books but not yet done at the bank (not marked here and not ticked in Banking → Reconcile).
-- 3. trust_weekly_sweep(): every Friday, a task "Trust → operating transfers and reconcile" for the owner, with the totals.
-- CICC Client Account Regulation 2021-001: fees leave the client account only after an invoice (s. 6.1(a)(iii)), by cheque
-- or electronic transfer to the licensee's business account (s. 6.4); the client account is reconciled (s. 9.1).

create table if not exists public.trust_bank_moves (
  payment_id uuid primary key references public.payments(id) on delete cascade,
  moved_on   date not null,
  note       text,
  marked_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  marked_at  timestamptz not null default now()
);
alter table public.trust_bank_moves enable row level security;
drop policy if exists trust_bank_moves_select on public.trust_bank_moves;
create policy trust_bank_moves_select on public.trust_bank_moves for select to authenticated using (public.has_perm('finance.view'));

create or replace function public._trust_transfers_due() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_bank uuid := public.acct('trust_bank');
begin
  return jsonb_build_object(
    'earned', coalesce((select jsonb_agg(jsonb_build_object('task_id', t.id, 'contact_id', t.contact_id, 'client', c.full_name,
        'why', split_part(coalesce(t.details, ''), E'\n', 1), 'due_date', t.due_date, 'balance', public.trust_balance(t.contact_id)) order by t.created_at)
      from public.tasks t join public.contacts c on c.id = t.contact_id
      where t.auto_key like 'trust:%' and t.auto_key not like 'trust:weekly:%' and not t.done and t.contact_id is not null
        and public.trust_balance(t.contact_id) > 0), '[]'::jsonb),
    'to_bank', coalesce((select jsonb_agg(jsonb_build_object('payment_id', p.id, 'number', p.number, 'date', p.payment_date, 'amount', p.amount,
        'contact_id', p.contact_id, 'client', c.full_name) order by p.payment_date, p.number)
      from public.payments p join public.contacts c on c.id = p.contact_id
      where p.method = 'trust' and not p.voided
        and not exists (select 1 from public.trust_bank_moves m where m.payment_id = p.id)
        and not exists (select 1 from public.journal_lines l where l.entry_id = p.entry_id and l.account_id = v_bank and (l.cleared or l.reconciled_id is not null))), '[]'::jsonb),
    'last_reconciled', (select max(statement_date) from public.reconciliations where account_id = v_bank),
    'last_reconciled_operating', (select max(statement_date) from public.reconciliations where account_id = public.acct('operating_bank'))
  );
end $$;
revoke execute on function public._trust_transfers_due() from public, anon, authenticated;

create or replace function public.trust_transfers_due() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('finance.view') then raise exception 'Not allowed'; end if;
  return public._trust_transfers_due();
end $$;
revoke execute on function public.trust_transfers_due() from public, anon;
grant execute on function public.trust_transfers_due() to authenticated, service_role;

-- Mark moves as done at the bank (or undo one mark)
create or replace function public.mark_trust_moved(p_ids uuid[], p_date date, p_note text default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public._require_finance();
  if p_date is null then raise exception 'Enter the date of the bank transfer.'; end if;
  insert into public.trust_bank_moves (payment_id, moved_on, note, marked_by)
  select p.id, p_date, nullif(trim(p_note), ''), auth.uid() from public.payments p
  where p.id = any(p_ids) and p.method = 'trust' and not p.voided
  on conflict (payment_id) do nothing;
  get diagnostics n = row_count;
  perform public.log_audit('trust_moved_at_bank', 'payments', array_to_string(p_ids, ','), jsonb_build_object('date', p_date, 'count', n, 'note', p_note));
  return n;
end $$;
revoke execute on function public.mark_trust_moved(uuid[], date, text) from public, anon;
grant execute on function public.mark_trust_moved(uuid[], date, text) to authenticated;

create or replace function public.unmark_trust_moved(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_finance();
  delete from public.trust_bank_moves where payment_id = p_id;
  perform public.log_audit('trust_moved_at_bank_undone', 'payments', p_id::text, '{}'::jsonb);
end $$;
revoke execute on function public.unmark_trust_moved(uuid) from public, anon;
grant execute on function public.unmark_trust_moved(uuid) to authenticated;

-- Friday task for the owner: what to move and a reminder to reconcile. Last week's open one is closed (replaced).
create or replace function public.trust_weekly_sweep() returns void
language plpgsql security definer set search_path = public as $$
declare v jsonb; v_owner uuid; v_key text; v_ne int; v_nb int; v_tb numeric; v_te numeric; v_lr date;
begin
  v := public._trust_transfers_due();
  select id into v_owner from public.profiles where role = 'owner' and active order by created_at limit 1;
  v_key := 'trust:weekly:' || to_char((now() at time zone 'America/Edmonton')::date, 'IYYY-IW');
  if exists (select 1 from public.tasks where auto_key = v_key) then return; end if;
  v_ne := jsonb_array_length(v->'earned'); v_nb := jsonb_array_length(v->'to_bank');
  select coalesce(sum((x->>'amount')::numeric), 0) into v_tb from jsonb_array_elements(v->'to_bank') x;
  select coalesce(sum((x->>'balance')::numeric), 0) into v_te from jsonb_array_elements(v->'earned') x;
  v_lr := (v->>'last_reconciled')::date;
  update public.tasks set done = true, done_at = now(), details = coalesce(details, '') || E'\nReplaced by this week''s check.'
    where auto_key like 'trust:weekly:%' and not done;
  insert into public.tasks (title, details, due_date, priority, assigned_to, link, auto_key)
  values ('Weekly: trust → operating transfers and reconcile',
    case when v_nb > 0 then format(E'Move at the bank: %s payment(s) taken from trust, $%s in all (Trust → Transfers to make). Mark each as done once moved.\n', v_nb, to_char(v_tb, 'FM999,999,990.00')) else E'Nothing recorded in the books is waiting to be moved at the bank.\n' end ||
    case when v_ne > 0 then format(E'Earned fees to invoice and move: %s client(s), $%s in trust between them. Invoice the work, then Receive payment → Transfer from client''s trust funds.\n', v_ne, to_char(v_te, 'FM999,999,990.00')) else '' end ||
    E'Then Banking → Reconcile: tick the trust account and the operating account against the bank (last trust reconciliation: ' || coalesce(to_char(v_lr, 'Mon DD, YYYY'), 'never') || ').',
    (now() at time zone 'America/Edmonton')::date, case when v_nb > 0 or v_ne > 0 then 'high' else 'normal' end, v_owner, '#/trust', v_key);
  if v_owner is not null and (v_nb > 0 or v_ne > 0) then
    perform public._notify(v_owner, 'invoice', 'Weekly trust check: transfers to make',
      case when v_nb > 0 then format('$%s to move at the bank. ', to_char(v_tb, 'FM999,999,990.00')) else '' end ||
      case when v_ne > 0 then format('%s client(s) with earned fees to invoice.', v_ne) else '' end, '#/trust');
  end if;
end $$;
revoke execute on function public.trust_weekly_sweep() from public, anon, authenticated;

select cron.unschedule('trust-weekly') where exists (select 1 from cron.job where jobname = 'trust-weekly');
select cron.schedule('trust-weekly', '0 15 * * 5', $$select public.trust_weekly_sweep()$$);   -- Fridays, 8 a.m. Alberta (9 a.m. in summer)
