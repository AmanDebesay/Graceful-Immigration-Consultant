-- Closing a client file needs a reason (kept on the file and in the audit log), so a file is never closed by accident.
alter table public.client_files add column if not exists close_reason text;

drop function if exists public.close_client_file(uuid, date);
create or replace function public.close_client_file(p_contact uuid, p_retention date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v jsonb; v_fail text;
begin
  if not public.has_perm('files.close') then raise exception 'Only the RCIC can close a client file.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give the reason the file is being closed.'; end if;
  insert into public.client_files (contact_id, retention_until, updated_by) values (p_contact, p_retention, auth.uid())
  on conflict (contact_id) do update set retention_until = coalesce(p_retention, client_files.retention_until), updated_by = auth.uid();
  v := public.file_closing_check(p_contact);
  select string_agg(x->>'label', '; ') into v_fail from jsonb_array_elements(v) x where not (x->>'ok')::boolean;
  if v_fail is not null then raise exception 'The file cannot be closed yet: %', v_fail; end if;
  update public.client_files set closed_at = now(), closed_by = auth.uid(), closing = v, close_reason = trim(p_reason) where contact_id = p_contact;
  perform public.log_audit('file_closed', 'contact', p_contact::text, jsonb_build_object('checks', v, 'reason', trim(p_reason)));
end $$;
revoke execute on function public.close_client_file(uuid, date, text) from public, anon;
grant execute on function public.close_client_file(uuid, date, text) to authenticated;
