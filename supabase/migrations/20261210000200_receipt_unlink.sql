-- Link a payment: undo a wrong link. receipt_links lists the receipts that were moved to a client with Link a payment
-- (and who they came from); unlink_receipt moves one back to that person. Nothing is deleted: the move is made again in
-- the other direction (receipt, the invoice it paid, the books' lines and the e-Transfer), and both moves are in the audit log.

create or replace function public.receipt_links(p_contact uuid)
returns table (kind text, row_id uuid, from_contact uuid, from_name text, linked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select x.entity, x.entity_id::uuid, x.from_c, c.full_name, x.created_at
  from (select distinct on (a.entity, a.entity_id) a.entity, a.entity_id, a.created_at,
               (a.details->>'from_contact')::uuid as from_c, (a.details->>'to_contact')::uuid as to_c
          from public.audit_log a
         where a.action = 'receipt_moved_to_client'
         order by a.entity, a.entity_id, a.created_at desc) x
  left join public.contacts c on c.id = x.from_c
  where x.to_c = p_contact and public.has_perm('finance.view')
$$;
revoke all on function public.receipt_links(uuid) from public, anon;
grant execute on function public.receipt_links(uuid) to authenticated;

create or replace function public.unlink_receipt(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_from uuid; v_to uuid; v_cur uuid;
begin
  perform public._require_finance();
  select (details->>'from_contact')::uuid, (details->>'to_contact')::uuid into v_from, v_to
    from public.audit_log where action = 'receipt_moved_to_client' and entity = p_kind and entity_id = p_id::text
   order by created_at desc limit 1;
  if v_from is null then raise exception 'This receipt was not linked here with Link a payment. Use Move to another client instead.'; end if;
  if p_kind = 'payment' then select contact_id into v_cur from public.payments where id = p_id;
  else select contact_id into v_cur from public.trust_transactions where id = p_id; end if;
  if v_cur is distinct from v_to then raise exception 'This receipt has been moved again since it was linked.'; end if;
  perform public.move_receipt_to_client(p_kind, p_id, v_from, false);
  perform public.log_audit('receipt_unlinked', p_kind, p_id::text, jsonb_build_object('from_contact', v_to, 'back_to', v_from));
end $$;
revoke all on function public.unlink_receipt(text, uuid) from public, anon;
grant execute on function public.unlink_receipt(text, uuid) to authenticated;
