-- AI Agent, client reviews (owner only): one review per client with what happened so far, what the agreement says, what
-- we know, and a short to-do list. The agent writes the words; the money and paperwork FLAGS are worked out here from
-- the records (never by the AI), so they are exact and always current.
create table if not exists public.agent_client_reviews (
  contact_id   uuid primary key references public.contacts(id) on delete cascade,
  status       text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  situation    text,
  agreement    text,
  known        jsonb not null default '[]'::jsonb,   -- short facts
  missing      jsonb not null default '[]'::jsonb,   -- what we don't have yet
  todo         jsonb not null default '[]'::jsonb,   -- [{id, text, who, due, urgent, why, evidence, state: open|added|dismissed, task_id}]
  error        text,
  queued_at    timestamptz not null default now(),
  started_at   timestamptz,
  reviewed_at  timestamptz
);
alter table public.agent_client_reviews enable row level security;
drop policy if exists agent_client_reviews_owner_select on public.agent_client_reviews;
create policy agent_client_reviews_owner_select on public.agent_client_reviews for select to authenticated using (public.my_role() = 'owner');
drop policy if exists mfa_required on public.agent_client_reviews;
create policy mfa_required on public.agent_client_reviews as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

-- Every client with something going on: figures and flags. level: red = act now, amber = soon, info = good to know.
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
    case when i.due_date < d.today then format('Payment not made: invoice %s, $%s, %s days late', i.number, to_char(i.balance, 'FM999,999,990.00'), d.today - i.due_date)
      else format('Invoice %s not paid yet: $%s, due %s', i.number, to_char(i.balance, 'FM999,999,990.00'), coalesce(i.due_date::text, 'no date')) end txt, '#/invoices/' || i.id link
    from public.invoices i, d where i.status not in ('void', 'draft', 'paid') and i.balance > 0.004
  union all select i.contact_id, 'amber', 2, format('Invoice for $%s is still a draft: finish and send it', to_char(i.total, 'FM999,999,990.00')), '#/invoices/' || i.id from public.invoices i where i.status = 'draft' and i.contact_id is not null
  union all select (x->>'contact_id')::uuid, 'red', 0, format('Move $%s from the trust account to operating at the bank (receipt %s, %s)', to_char((x->>'amount')::numeric, 'FM999,999,990.00'), x->>'number', x->>'date'), '#/trust' from due, jsonb_array_elements(j->'to_bank') x
  union all select (x->>'contact_id')::uuid, 'red', 0, format('Fees look earned and are still in trust ($%s held): invoice the work, then transfer. %s', to_char((x->>'balance')::numeric, 'FM999,999,990.00'), left(x->>'why', 160)), '#/trust' from due, jsonb_array_elements(j->'earned') x
  union all select t.contact_id, 'red', 0, format('Trust balance is below zero: $%s', to_char(t.bal, 'FM999,999,990.00')), '#/trust' from tr t where t.bal < -0.004
  union all select t.contact_id, 'amber', 1, format('$%s is in trust and $%s is owing on invoices: the invoice can be paid from trust', to_char(t.bal, 'FM999,999,990.00'), to_char(i.bal, 'FM999,999,990.00')), '#/contacts/' || t.contact_id
    from tr t join inv i on i.contact_id = t.contact_id where t.bal > 0.004 and i.bal > 0.004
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

create or replace function public.agent_client_flags()
returns table (contact_id uuid, client text, agreed numeric, invoiced numeric, paid numeric, owing numeric, trust numeric, active_cases int, flags jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.mfa_ok() or public.my_role() is distinct from 'owner' then raise exception 'Not allowed'; end if;
  return query select * from public._client_flags(null);
end $$;
revoke all on function public.agent_client_flags() from public, anon;
grant execute on function public.agent_client_flags() to authenticated;

-- Every weekday morning (7:00 in Alberta, 13:00/14:00 UTC): one reminder to the owner when files have red flags. Off with the agent.
create or replace function public.agent_flags_reminder() returns void language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_files int; v_flags int; v_names text;
begin
  if extract(hour from now() at time zone 'America/Edmonton') <> 7 then return; end if;
  if not exists (select 1 from public.agent_settings where id = 1 and enabled and can_money and can_cases) then return; end if;
  select count(*), coalesce(sum(n), 0), string_agg(client, ', ' order by n desc) filter (where rn <= 4) into v_files, v_flags, v_names
    from (select x.client, r.n, row_number() over (order by r.n desc) rn from public._client_flags(null) x
      cross join lateral (select count(*) n from jsonb_array_elements(x.flags) e where e->>'level' = 'red') r where r.n > 0) q;
  if v_files = 0 then return; end if;
  v_owner := public._owner_id();
  if v_owner is not null then
    perform public._notify(v_owner, 'invoice', format('%s client file%s need attention', v_files, case when v_files > 1 then 's' else '' end),
      format('%s red flag%s: %s%s', v_flags, case when v_flags > 1 then 's' else '' end, v_names, case when v_files > 4 then ' and more' else '' end), '#/agent');
  end if;
end $$;
revoke all on function public.agent_flags_reminder() from public, anon, authenticated;
select cron.unschedule('agent-flags') where exists (select 1 from cron.job where jobname = 'agent-flags');
select cron.schedule('agent-flags', '0 13,14 * * 1-5', 'select public.agent_flags_reminder()');
