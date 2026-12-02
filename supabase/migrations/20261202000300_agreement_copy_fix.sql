-- "Copy given to client" was never recorded: the lock on sent agreements (agreements_guard) rejected the copy_sent_at update,
-- so the email went out but the step stayed open. The function now lifts the lock for that one update, like the other
-- agreement functions do. Copies already emailed (logged on the client file) are recorded from the email log.
create or replace function public.agreement_copy_sent(p_id uuid, p_to text default null, p_how text default 'email')
returns void language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.has_perm('agreements.manage') then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.agreements where id = p_id and status = 'signed') then raise exception 'The agreement is not signed yet.'; end if;
  select full_name into v_name from public.profiles where id = auth.uid();
  perform set_config('gi.agreement', 'on', true);
  update public.agreements set copy_sent_at = coalesce(copy_sent_at, now()) where id = p_id;
  perform set_config('gi.agreement', '', true);
  insert into public.agreement_events (agreement_id, event, actor_id, details)
  values (p_id, 'copy_sent', auth.uid(), jsonb_build_object('by', v_name, 'name', p_to, 'how', p_how));
end $$;
revoke all on function public.agreement_copy_sent(uuid, text, text) from public, anon;
grant execute on function public.agreement_copy_sent(uuid, text, text) to authenticated;

-- Back-fill: signed agreements whose "Your signed …" email is in the client's activity history
do $$
declare r record;
begin
  perform set_config('gi.agreement', 'on', true);
  for r in select a.id, x.occurred_at, x.author_id from public.agreements a
           join lateral (select occurred_at, author_id from public.activities
                         where contact_id = a.contact_id and type = 'email' and subject like 'Your signed %(' || a.number || ')'
                         order by occurred_at limit 1) x on true
           where a.status = 'signed' and a.copy_sent_at is null loop
    update public.agreements set copy_sent_at = r.occurred_at where id = r.id;
    insert into public.agreement_events (agreement_id, event, actor_id, details, created_at)
    values (r.id, 'copy_sent', r.author_id, jsonb_build_object('how', 'email', 'note', 'Recorded from the email log'), r.occurred_at);
  end loop;
  perform set_config('gi.agreement', '', true);
end $$;
