-- One e-Transfer can cover several receipts (e.g. $400 = $200 retainer for each of two family members).
-- receipted_amount = how much of it already has receipts; receipts = [{kind, id, amount}] (new or linked existing ones).
-- It stays on the "New e-Transfers" list until the full amount has receipts.
alter table public.etransfers add column if not exists receipted_amount numeric(12,2) not null default 0;
alter table public.etransfers add column if not exists receipts jsonb not null default '[]'::jsonb;
grant update (receipted_amount, receipts) on public.etransfers to authenticated;

-- Keep the old single links in the list too.
update public.etransfers set receipted_amount = amount,
  receipts = jsonb_build_array(jsonb_build_object('kind', case when payment_id is not null then 'payment' else 'trust' end, 'id', coalesce(payment_id, trust_id), 'amount', amount))
where status = 'receipted' and (payment_id is not null or trust_id is not null) and receipts = '[]'::jsonb;
