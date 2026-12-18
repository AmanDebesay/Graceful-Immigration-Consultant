-- Refunds for work not done, on invoices already paid (the money is in the operating account or Stripe, not in trust;
-- money still in trust is refunded with Trust > Refund from trust). Owner only.
-- One entry reverses the fee income (by the invoice's own income accounts) and the GST/HST charged, and takes the money
-- out of the account it came into: Dr income, Dr GST/HST payable, Cr operating bank (or Stripe for a card refund).
-- The invoice stays paid and shows what was refunded; the GST/HST report counts the refunded tax.

create sequence if not exists public.refund_number_seq;

create table if not exists public.refunds (
  id           uuid primary key default gen_random_uuid(),
  number       text not null unique default ('RF-' || lpad(nextval('public.refund_number_seq')::text, 4, '0')),
  contact_id   uuid not null references public.contacts(id) on delete restrict,
  invoice_id   uuid not null references public.invoices(id) on delete restrict,
  refund_date  date not null,
  subtotal     numeric(14,2) not null,
  tax          numeric(14,2) not null default 0,
  total        numeric(14,2) not null check (total > 0),
  account_id   uuid references public.accounts(id),
  method       text not null check (method in ('etransfer', 'cheque', 'card', 'cash', 'bank', 'other')),
  reference    text,
  paid_to      text not null,
  reason       text not null check (char_length(reason) between 3 and 1000),
  entry_id     uuid references public.journal_entries(id),
  sent_at      timestamptz,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists refunds_invoice on public.refunds(invoice_id);
create index if not exists refunds_contact on public.refunds(contact_id);
alter table public.refunds enable row level security;
drop policy if exists refunds_select on public.refunds;
create policy refunds_select on public.refunds for select to authenticated using (public.has_perm('finance.view'));
grant select on public.refunds to authenticated;
grant update (sent_at) on public.refunds to authenticated;
drop policy if exists refunds_mark_sent on public.refunds;
create policy refunds_mark_sent on public.refunds for update to authenticated using (public.has_perm('finance.manage')) with check (public.has_perm('finance.manage'));

alter table public.invoices add column if not exists refunded numeric(14,2) not null default 0;

alter table public.journal_entries drop constraint if exists journal_entries_source_type_check;
alter table public.journal_entries add constraint journal_entries_source_type_check check (source_type = any (array['invoice', 'invoice_void', 'payment', 'payment_void',
  'expense', 'expense_void', 'bill', 'bill_void', 'bill_payment', 'trust', 'transfer', 'manual', 'trust_move', 'payment_move', 'refund']));

-- GST/HST report: tax refunded to clients lowers the tax collected
create or replace function public.report_gst(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.has_perm('finance.view') then jsonb_build_object(
    'collected', coalesce(sum(l.credit) filter (where e.source_type in ('invoice','invoice_void','refund')), 0) - coalesce(sum(l.debit) filter (where e.source_type in ('invoice','invoice_void','refund')), 0),
    'itc',       coalesce(sum(l.debit) filter (where e.source_type in ('expense','expense_void','bill','bill_void')), 0) - coalesce(sum(l.credit) filter (where e.source_type in ('expense','expense_void','bill','bill_void')), 0),
    'sales',     (select coalesce(sum(credit - debit), 0) from public.journal_lines l2 join public.journal_entries e2 on e2.id = l2.entry_id
                   join public.accounts a2 on a2.id = l2.account_id where a2.type = 'income' and e2.entry_date between p_from and p_to)
  ) end
  from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
  where l.account_id = public.acct('gst') and e.entry_date between p_from and p_to
$$;

-- p_amount = what goes back to the client, tax included. p_account = where it is paid from (default: the account the
-- invoice's last payment went into; a payment taken from trust landed in operating).
create or replace function public.refund_invoice(p_invoice uuid, p_date date, p_amount numeric, p_method text, p_account uuid,
  p_reference text, p_paid_to text, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v public.invoices; v_left numeric; v_tax numeric; v_sub numeric; v_acct uuid; v_id uuid; v_entry uuid; v_lines jsonb;
  v_shares jsonb; v_done numeric := 0; v_n int; i int := 0; r record; v_part numeric;
begin
  perform public._require_finance();
  if public.my_role() <> 'owner' then raise exception 'Only the owner can refund a client.'; end if;
  select * into v from public.invoices where id = p_invoice for update;
  if v.id is null then raise exception 'Invoice not found.'; end if;
  if v.status not in ('paid', 'partial') then raise exception 'Only a paid (or partly paid) invoice can be refunded. For money still in trust use Trust > Refund from trust; for an unpaid invoice use Void.'; end if;
  p_amount := round(coalesce(p_amount, 0), 2);
  v_left := v.amount_paid - v.refunded;
  if p_amount <= 0 then raise exception 'Enter the amount to refund.'; end if;
  if p_amount > v_left then raise exception 'The refund is more than what was paid on % and not yet refunded (%).', v.number, v_left; end if;
  if coalesce(trim(p_reason), '') = '' or char_length(trim(p_reason)) < 3 then raise exception 'Give the reason for the refund.'; end if;
  if coalesce(trim(p_paid_to), '') = '' then raise exception 'Who is the refund paid to?'; end if;
  if p_method not in ('etransfer', 'cheque', 'card', 'cash', 'bank', 'other') then raise exception 'Choose how the money was paid back.'; end if;

  -- the tax share of the refund, at the invoice's own ratio
  v_tax := case when v.total > 0 then round(p_amount * v.tax_total / v.total, 2) else 0 end;
  v_sub := p_amount - v_tax;
  v_acct := coalesce(p_account, (select case when p.method = 'trust' then public.acct('operating_bank') else p.deposit_account_id end
      from public.payment_applications pa join public.payments p on p.id = pa.payment_id
      where pa.invoice_id = p_invoice and not p.voided order by p.payment_date desc, p.created_at desc limit 1), public.acct('operating_bank'));
  if not exists (select 1 from public.accounts where id = v_acct and type = 'asset') then raise exception 'Choose the bank account the refund is paid from.'; end if;

  insert into public.refunds (contact_id, invoice_id, refund_date, subtotal, tax, total, account_id, method, reference, paid_to, reason)
  values (v.contact_id, p_invoice, coalesce(p_date, current_date), v_sub, v_tax, p_amount, v_acct, p_method, nullif(trim(p_reference), ''), trim(p_paid_to), trim(p_reason))
  returning id into v_id;

  -- income reversed in proportion to the invoice's income accounts (the last share takes the rounding)
  select jsonb_agg(jsonb_build_object('a', account_id, 's', s) order by s) into v_shares
    from (select account_id, sum(amount) s from public.invoice_lines where invoice_id = p_invoice group by account_id having sum(amount) <> 0) x;
  v_n := coalesce(jsonb_array_length(v_shares), 0);
  v_lines := jsonb_build_array(jsonb_build_object('account_id', v_acct, 'credit', p_amount, 'contact_id', v.contact_id, 'description', 'Refund on ' || v.number));
  if v_n = 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', public.acct('service_income'), 'debit', v_sub, 'contact_id', v.contact_id, 'description', 'Refund on ' || v.number));
  else
    for r in select * from jsonb_array_elements(v_shares) loop
      i := i + 1;
      v_part := case when i = v_n then v_sub - v_done else round(v_sub * (r.value->>'s')::numeric / nullif(v.subtotal, 0), 2) end;
      v_done := v_done + v_part;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', (r.value->>'a')::uuid, 'debit', v_part, 'contact_id', v.contact_id, 'description', 'Refund on ' || v.number));
    end loop;
  end if;
  if v_tax > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', public.acct('gst'), 'debit', v_tax, 'contact_id', v.contact_id, 'description', 'GST/HST refunded on ' || v.number));
  end if;
  v_entry := public._post_entry(coalesce(p_date, current_date), 'Refund on ' || v.number || ' to ' || trim(p_paid_to), 'refund', v_id, v_lines);
  update public.refunds set entry_id = v_entry where id = v_id;

  perform set_config('gi.posting', 'on', true);
  update public.invoices set refunded = refunded + p_amount where id = p_invoice;
  perform set_config('gi.posting', 'off', true);
  perform public.log_audit('refund', 'invoice', p_invoice::text, jsonb_build_object('number', v.number, 'refund', p_amount, 'tax', v_tax, 'reason', trim(p_reason)));
  return v_id;
end $$;
revoke execute on function public.refund_invoice(uuid, date, numeric, text, uuid, text, text, text) from public, anon;
grant execute on function public.refund_invoice(uuid, date, numeric, text, uuid, text, text, text) to authenticated;
