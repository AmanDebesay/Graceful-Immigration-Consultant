-- Graceful Sign: a signed document can be voided (kept on record, marked as no longer valid), and the owner can delete a
-- document completely (e.g. a test). Both need a reason; a deletion is written to the Audit Log first.

create or replace function public.esign_void(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('esign.send') then raise exception 'You do not have permission to void documents.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason.'; end if;
  update public.sign_envelopes set status = 'voided', voided_reason = trim(p_reason), updated_at = now()
    where id = p_id and status in ('sent', 'completed');
  if not found then raise exception 'Only a document waiting for signatures or a signed document can be voided.'; end if;
  delete from public.sign_secrets where signer_id in (select id from public.sign_signers where envelope_id = p_id);
  insert into public.sign_events (envelope_id, kind, detail, actor_id) values (p_id, 'voided', jsonb_build_object('reason', trim(p_reason)), auth.uid());
end $$;
revoke all on function public.esign_void(uuid, text) from public, anon;
grant execute on function public.esign_void(uuid, text) to authenticated;

-- Owner only. Returns the stored file paths so the app removes the files.
create or replace function public.esign_delete(p_id uuid, p_reason text) returns text[] language plpgsql security definer set search_path = public as $$
declare v record; who jsonb;
begin
  if public.my_role() <> 'owner' then raise exception 'Only the owner can delete a document.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for deleting.'; end if;
  select * into v from public.sign_envelopes where id = p_id;
  if not found then raise exception 'Document not found.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'email', email, 'status', status, 'signed_at', signed_at)), '[]') into who from public.sign_signers where envelope_id = p_id;
  insert into public.audit_log (actor_id, action, entity, entity_id, details) values (auth.uid(), 'esign_deleted', 'sign_envelope', p_id::text,
    jsonb_build_object('title', v.title, 'status', v.status, 'contact_id', v.contact_id, 'reason', trim(p_reason), 'signers', who,
      'original_sha256', v.original_sha256, 'final_sha256', v.final_sha256, 'completed_at', v.completed_at));
  delete from public.sign_envelopes where id = p_id;
  return array_remove(array[v.original_path, v.final_path, p_id::text || '/certificate.pdf'], null);
end $$;
revoke all on function public.esign_delete(uuid, text) from public, anon;
grant execute on function public.esign_delete(uuid, text) to authenticated;
