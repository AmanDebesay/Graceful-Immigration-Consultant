-- An invoice covered by money already in the client's trust account says so, instead of "Payment not made".
create or replace function public._client_flags(p_contact uuid default null)
returns table (contact_id uuid, client text, agreed numeric, invoiced numeric, paid numeric, owing numeric, trust numeric, active_cases int, flags jsonb)
language sql stable security definer set search_path = public as $$
with d as (select (now() at time zone 'America/Edmonton')::date as today),
c as (select id, full_name from public.contacts where p_contact is null or id = p_contact),
due as (select public._trust_transfers_due() j),
inv as (select i.contact_id, sum(i.total) total, sum(i.amount_paid) paid, sum(i.balance) bal from public.invoices i where i.status not in ('void', 'draft') group by 1),
tr as (select l.contact_id, sum(l.credit - l.debit) bal from public.journal_lines l where l.account_id = public.acct('trust_liability') and l.contact_id is not null group by 1),
agr as (select a.contact_id, sum(public._ms_fee(m)) fee from public.agreements a, jsonb_array_elements(case when jsonb_typeof(a.data->'milestones') = 'array' then a.data->'milestones' else '[]'::jsonb end) m
        where a.status = 'signed' and a.type in ('retainer', 'limited_scope') group by 1),
cs as (select k.contact_id, count(*)::int n from public.cases k where k.status in ('open', 'in_progress', 'submitted', 'decision_pending') group by 1),
f as (
  -- Money
  select i.contact_id, case when i.due_date < d.today then 'red' else 'amber' end lvl, 1 ord,
    case when coalesce(t.bal, 0) >= i.balance then format('Pay invoice %s ($%s) from trust: the client''s $%s is already in the trust account. Check the work is done first', i.number, to_char(i.balance, 'FM999,999,990.00'), to_char(t.bal, 'FM999,999,990.00'))
      when i.due_date < d.today then format('Payment not made: invoice %s, $%s, %s days late', i.number, to_char(i.balance, 'FM999,999,990.00'), d.today - i.due_date)
      else format('Invoice %s not paid yet: $%s, due %s', i.number, to_char(i.balance, 'FM999,999,990.00'), coalesce(i.due_date::text, 'no date')) end txt, '#/invoices/' || i.id link
    from public.invoices i cross join d left join tr t on t.contact_id = i.contact_id where i.status not in ('void', 'draft', 'paid') and i.balance > 0.004
  union all select i.contact_id, 'amber', 2, format('Invoice for $%s is still a draft: finish and send it', to_char(i.total, 'FM999,999,990.00')), '#/invoices/' || i.id from public.invoices i where i.status = 'draft' and i.contact_id is not null
  union all select (x->>'contact_id')::uuid, 'red', 0, format('Move $%s from the trust account to operating at the bank (receipt %s, %s)', to_char((x->>'amount')::numeric, 'FM999,999,990.00'), x->>'number', x->>'date'), '#/trust' from due, jsonb_array_elements(j->'to_bank') x
  union all select (x->>'contact_id')::uuid, 'red', 0, format('Fees look earned and are still in trust ($%s held): invoice the work, then transfer. %s', to_char((x->>'balance')::numeric, 'FM999,999,990.00'), left(x->>'why', 160)), '#/trust' from due, jsonb_array_elements(j->'earned') x
  union all select t.contact_id, 'red', 0, format('Trust balance is below zero: $%s', to_char(t.bal, 'FM999,999,990.00')), '#/trust' from tr t where t.bal < -0.004
  union all select t.contact_id, 'amber', 3, format('$%s is in trust but there is no signed agreement on file', to_char(t.bal, 'FM999,999,990.00')), '#/contacts/' || t.contact_id
    from tr t where t.bal > 0.004 and not exists (select 1 from public.agreements a where a.contact_id = t.contact_id and a.status = 'signed')
  union all select b.contact_id, 'amber', 2, format('Work to bill: %s, $%s (%s)', left(b.description, 90), to_char(b.amount, 'FM999,999,990.00'), case b.status when 'ready' then 'waiting for your approval' else 'to prepare' end), '#/billing' from public.billing_charges b where b.status in ('todo', 'ready')
  union all select e.contact_id, 'red', 1, format('E-transfer of $%s received %s has no receipt yet', to_char(e.amount, 'FM999,999,990.00'), e.received_at::date), '#/client-receipts' from public.etransfers e where e.status = 'new' and e.contact_id is not null
  -- Agreements
  union all select a.contact_id, case when a.sent_at < now() - interval '7 days' then 'red' else 'amber' end, 4, format('%s agreement %s sent %s, not signed yet', initcap(replace(a.type, '_', ' ')), a.number, a.sent_at::date), '#/agreements/' || a.id
    from public.agreements a where a.status in ('sent', 'viewed') and a.sent_at is not null
  union all select a.contact_id, 'amber', 5, format('%s agreement %s is still a draft', initcap(replace(a.type, '_', ' ')), a.number), '#/agreements/' || a.id from public.agreements a where a.status = 'draft'
  union all select cs.contact_id, 'red', 4, 'Active case with no signed service agreement in the Hub', '#/contacts/' || cs.contact_id from cs
    where not exists (select 1 from public.agreements a where a.contact_id = cs.contact_id and a.status = 'signed' and a.type in ('retainer', 'limited_scope', 'doc_review', 'monitoring'))
  -- Dates
  union all select x.contact_id, 'red', 0, format('Deadline missed: %s (%s)', left(x.title, 120), x.due_on), '#/deadlines' from public.deadlines x, d where not x.done and x.due_on < d.today
  union all select x.contact_id, 'amber', 2, format('Deadline soon: %s (%s)', left(x.title, 120), x.due_on), '#/deadlines' from public.deadlines x, d where not x.done and x.due_on between d.today and d.today + 14
  union all select t.contact_id, 'amber', 6, format('%s overdue task%s, oldest: %s', count(*), case when count(*) > 1 then 's' else '' end, left((array_agg(t.title order by t.due_date))[1], 100)), '#/tasks'
    from public.tasks t, d where not t.done and t.due_date < d.today and t.contact_id is not null and coalesce(t.auto_key, '') not like 'trust:%' group by t.contact_id
)
select c.id, c.full_name, coalesce(agr.fee, 0), coalesce(inv.total, 0), coalesce(inv.paid, 0), coalesce(inv.bal, 0), coalesce(tr.bal, 0), coalesce(cs.n, 0),
  coalesce((select jsonb_agg(jsonb_build_object('level', f.lvl, 'text', f.txt, 'link', f.link) order by (f.lvl = 'red') desc, f.ord, f.txt) from f where f.contact_id = c.id), '[]'::jsonb)
from c left join agr on agr.contact_id = c.id left join inv on inv.contact_id = c.id left join tr on tr.contact_id = c.id left join cs on cs.contact_id = c.id
where p_contact is not null or cs.n > 0 or coalesce(inv.bal, 0) > 0.004 or abs(coalesce(tr.bal, 0)) > 0.004 or agr.fee is not null or exists (select 1 from f where f.contact_id = c.id)
$$;
revoke all on function public._client_flags(uuid) from public, anon, authenticated;
grant execute on function public._client_flags(uuid) to service_role;

