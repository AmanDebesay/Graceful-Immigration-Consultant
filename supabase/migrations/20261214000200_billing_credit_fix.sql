-- Fix: milestone positions from jsonb_array_elements ... with ordinality are bigint; _billing_draft takes int.

create or replace function public._billing_on_case() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status is distinct from old.status and new.status::text in ('submitted', 'approved', 'refused', 'withdrawn', 'closed') then
    select a.id, (m.i - 1)::int as idx into r
    from public.agreements a,
      jsonb_array_elements(case when jsonb_typeof(a.data->'milestones') = 'array' then a.data->'milestones' else '[]'::jsonb end) with ordinality m(v, i)
    where a.contact_id = new.contact_id and a.status = 'signed' and (a.case_id = new.id or a.case_id is null)
      and public._ms_fee(m.v) > 0
      and not exists (select 1 from public.billing_charges b where b.agreement_id = a.id and b.milestone_index = m.i - 1 and b.status <> 'cancelled')
    order by (a.case_id = new.id) desc nulls last, a.client_signed_at, m.i
    limit 1;
    if r.id is not null then
      perform public._billing_draft(r.id, r.idx, 'case', 'Case ' || new.case_number || ' is now ' || new.status::text || '. Check this is the milestone the work finished.', new.assigned_to);
    end if;
  end if;
  return new;
exception when others then   -- billing must never stop a case from being updated
  raise warning 'billing_on_case: %', sqlerrm;
  return new;
end $$;

create or replace function public.billing_sweep() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select a.id, a.number, (m.i - 1)::int as idx, m.v from public.agreements a,
             jsonb_array_elements(case when jsonb_typeof(a.data->'milestones') = 'array' then a.data->'milestones' else '[]'::jsonb end) with ordinality m(v, i)
           where a.status = 'signed' and public._ms_fee(m.v) > 0
             and (case when coalesce(m.v->>'due', '') ~ '^\d{4}-\d{2}-\d{2}$' then (m.v->>'due')::date end) <= (now() at time zone 'America/Edmonton')::date
             and (case when coalesce(m.v->>'due', '') ~ '^\d{4}-\d{2}-\d{2}$' then (m.v->>'due')::date end) >= (now() at time zone 'America/Edmonton')::date - 60   -- older ones are for the catch-up
             and not exists (select 1 from public.billing_charges b where b.agreement_id = a.id and b.milestone_index = m.i - 1) loop
    perform public._billing_draft(r.id, r.idx, 'milestone_due', 'Agreement ' || r.number || ': the date for this milestone (' || (r.v->>'due') || ') has passed');
    n := n + 1;
  end loop;
  return n;
end $$;
