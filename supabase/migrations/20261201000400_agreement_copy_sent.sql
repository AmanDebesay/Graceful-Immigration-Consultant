-- Client agreements: track the RA 5.5 step "signed copy given to the client", so the progress bar on an agreement
-- (Sent → Opened → Signed → Copy emailed → Filed) shows what is still to do.
alter table public.agreements add column if not exists copy_sent_at timestamptz;

create or replace function public.agreement_copy_sent(p_id uuid, p_to text default null, p_how text default 'email')
returns void language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.has_perm('agreements.manage') then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.agreements where id = p_id and status = 'signed') then raise exception 'The agreement is not signed yet.'; end if;
  select full_name into v_name from public.profiles where id = auth.uid();
  update public.agreements set copy_sent_at = coalesce(copy_sent_at, now()) where id = p_id;
  insert into public.agreement_events (agreement_id, event, actor_id, details)
  values (p_id, 'copy_sent', auth.uid(), jsonb_build_object('by', v_name, 'name', p_to, 'how', p_how));
end $$;
revoke all on function public.agreement_copy_sent(uuid, text, text) from public, anon;
grant execute on function public.agreement_copy_sent(uuid, text, text) to authenticated;
