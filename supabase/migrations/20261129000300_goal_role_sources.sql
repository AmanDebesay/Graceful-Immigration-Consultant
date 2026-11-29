-- Goals that fit each role and count themselves from the dashboard records:
--   client_calls      calls to clients logged on their file (Log activity -> Call) + outbound calls in the Call Log
--   emails_sent       emails to clients logged on their file
--   tasks_assigned    tasks this person gave to someone else
--   checklists_done   document checklists assigned to them and approved
--   deadlines_met     deadlines assigned to them, done on or before the due date
--   cases_submitted   applications assigned to them, marked submitted
--   cases_opened      new files opened (created by or assigned to them)
--   invoices_sent     invoices they created and sent
--   payments_recorded payments they recorded
--   expenses_recorded expenses they recorded
alter table public.staff_goals drop constraint if exists staff_goals_source_check;
alter table public.staff_goals add constraint staff_goals_source_check check (source in ('manual', 'posts_published', 'new_followers', 'social_calls', 'calls_logged',
  'tasks_done', 'active_hours', 'consults_paid', 'client_calls', 'emails_sent', 'tasks_assigned', 'checklists_done', 'deadlines_met', 'cases_submitted', 'cases_opened',
  'invoices_sent', 'payments_recorded', 'expenses_recorded'));

create or replace function public._goal_auto_value(g public.staff_goals) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare f timestamptz := (g.period_start::timestamp at time zone 'America/Edmonton');
        t timestamptz := ((g.period_end + 1)::timestamp at time zone 'America/Edmonton');
        ch text := lower(split_part(coalesce(g.channel, ''), ' ', 1));
begin
  return case g.source
    when 'posts_published' then (select count(*) from public.content_posts p where p.status = 'posted' and p.posted_at >= f and p.posted_at < t
        and (p.assignee_id = g.user_id or p.created_by = g.user_id) and (ch = '' or exists (select 1 from unnest(p.platforms) x where lower(x) like ch || '%')))
    when 'new_followers' then (select coalesce(sum(p.new_followers), 0) from public.content_posts p where p.status = 'posted' and p.posted_at >= f and p.posted_at < t
        and (p.assignee_id = g.user_id or p.created_by = g.user_id) and (ch = '' or exists (select 1 from unnest(p.platforms) x where lower(x) like ch || '%')))
    when 'social_calls' then (select count(*) from public.calls c where c.occurred_at >= f and c.occurred_at < t
        and (case when ch = '' then c.source in ('tiktok', 'facebook', 'instagram', 'youtube', 'whatsapp') else c.source = ch end))
    when 'calls_logged' then (select count(*) from public.calls c where c.created_by = g.user_id and c.occurred_at >= f and c.occurred_at < t)
    when 'tasks_done' then (select count(*) from public.tasks k where k.assigned_to = g.user_id and k.done and k.done_at >= f and k.done_at < t)
    when 'active_hours' then (select round(coalesce(sum(w.active_seconds), 0) / 3600.0, 1) from public.work_sessions w where w.user_id = g.user_id and w.started_at >= f and w.started_at < t)
    when 'consults_paid' then (select count(*) from public.pending_bookings b where b.status = 'paid' and b.paid_at >= f and b.paid_at < t)
    when 'client_calls' then (select count(*) from public.activities a where a.author_id = g.user_id and a.type = 'call' and coalesce(a.occurred_at, a.created_at) >= f and coalesce(a.occurred_at, a.created_at) < t)
      + (select count(*) from public.calls c where c.created_by = g.user_id and c.direction = 'outbound' and c.occurred_at >= f and c.occurred_at < t)
    when 'emails_sent' then (select count(*) from public.activities a where a.author_id = g.user_id and a.type = 'email' and coalesce(a.occurred_at, a.created_at) >= f and coalesce(a.occurred_at, a.created_at) < t)
    when 'tasks_assigned' then (select count(*) from public.tasks k where k.created_by = g.user_id and k.assigned_to is distinct from g.user_id and k.created_at >= f and k.created_at < t)
    when 'checklists_done' then (select count(*) from public.case_checklists l where l.assigned_to = g.user_id and l.stage = 'approved' and l.approved_at >= f and l.approved_at < t)
    when 'deadlines_met' then (select count(*) from public.deadlines d where d.assigned_to = g.user_id and d.done and d.done_at >= f and d.done_at < t
        and (d.done_at at time zone 'America/Edmonton')::date <= d.due_on)
    when 'cases_submitted' then (select count(*) from public.cases c where c.assigned_to = g.user_id and c.submitted_on between g.period_start and g.period_end)
    when 'cases_opened' then (select count(*) from public.cases c where (c.created_by = g.user_id or c.assigned_to = g.user_id) and c.opened_on between g.period_start and g.period_end)
    when 'invoices_sent' then (select count(*) from public.invoices i where i.created_by = g.user_id and i.status <> 'void' and i.sent_at >= f and i.sent_at < t)
    when 'payments_recorded' then (select count(*) from public.payments p where p.created_by = g.user_id and not p.voided and p.created_at >= f and p.created_at < t)
    when 'expenses_recorded' then (select count(*) from public.expenses e where e.created_by = g.user_id and not e.voided and e.created_at >= f and e.created_at < t)
  end;
end $$;
revoke all on function public._goal_auto_value(public.staff_goals) from public, anon, authenticated;
