-- Link a payment to the applicant it was for.
-- Money is often sent by someone else (a parent, spouse or sponsor). If the receipt was issued with the sender as the
-- client, it can be moved to the applicant: the receipt, the invoice it paid and the client on the books' lines move;
-- amounts, dates, accounts and receipt numbers do not change. The sender stays on the receipt as "Received from" and
-- can be saved as the applicant's payer.

create or replace function public.move_receipt_to_client(p_kind text, p_id uuid, p_contact uuid, p_set_payer boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare p public.payments; t public.trust_transactions; v_old uuid; v_old_name text; v_new_name text; v_inv uuid[]; v_entries uuid[];
begin
  perform public._require_finance();
  select full_name into v_new_name from public.contacts where id = p_contact;
  if v_new_name is null then raise exception 'Client not found.'; end if;

  if p_kind = 'payment' then
    select * into p from public.payments where id = p_id for update;
    if not found then raise exception 'Receipt not found.'; end if;
    if p.voided then raise exception 'This receipt is void.'; end if;
    if p.method = 'trust' then raise exception 'This payment was taken from the client''s trust money, so it stays with that client.'; end if;
    v_old := p.contact_id;
    if v_old = p_contact then raise exception 'This receipt is already for %.', v_new_name; end if;
    select coalesce(array_agg(invoice_id), '{}') into v_inv from public.payment_applications where payment_id = p.id;
    -- An invoice can move only if no other payment paid part of it.
    if exists (select 1 from public.payment_applications a join public.payments o on o.id = a.payment_id
                where a.invoice_id = any(v_inv) and a.payment_id <> p.id and not o.voided) then
      raise exception 'The invoice this receipt paid was also paid by another receipt. Move the other receipt too, or ask the bookkeeper.';
    end if;
    if exists (select 1 from public.invoices where id = any(v_inv) and contact_id <> v_old) then
      raise exception 'The invoice this receipt paid belongs to a different client.';
    end if;
    select full_name into v_old_name from public.contacts where id = v_old;
    v_entries := array_remove(array[p.entry_id] || coalesce((select array_agg(entry_id) from public.invoices where id = any(v_inv)), '{}'), null);

    perform set_config('gi.posting', 'on', true);
    update public.invoices set contact_id = p_contact,
      bill_to = coalesce(bill_to, jsonb_build_object('name', v_old_name))
     where id = any(v_inv);
    perform set_config('gi.posting', 'off', true);
    update public.payments set contact_id = p_contact, received_from = coalesce(nullif(trim(received_from), ''), v_old_name) where id = p.id;
    update public.journal_lines set contact_id = p_contact where entry_id = any(v_entries) and contact_id = v_old;
    delete from public.stage_money where contact_id = v_old and ((kind = 'payment' and row_id = p.id) or (kind = 'invoice' and row_id = any(v_inv)));
    update public.etransfers set contact_id = p_contact where payment_id = p.id;

  elsif p_kind = 'trust' then
    select * into t from public.trust_transactions where id = p_id for update;
    if not found then raise exception 'Trust receipt not found.'; end if;
    if t.type <> 'deposit' then raise exception 'Only money received into trust can be moved.'; end if;
    if t.moved_to_payment is not null then raise exception 'This money was already moved out of trust.'; end if;
    v_old := t.contact_id;
    if v_old = p_contact then raise exception 'This receipt is already for %.', v_new_name; end if;
    if public.trust_balance(v_old) < t.amount then
      raise exception 'Part of this money was already used from trust for %. Fix the later trust entries first.', (select full_name from public.contacts where id = v_old);
    end if;
    select full_name into v_old_name from public.contacts where id = v_old;
    update public.trust_transactions set contact_id = p_contact, received_from = coalesce(nullif(trim(received_from), ''), v_old_name) where id = t.id;
    update public.journal_lines set contact_id = p_contact where entry_id = t.entry_id and contact_id = v_old;
    delete from public.stage_money where contact_id = v_old and kind = 'trust' and row_id = t.id;
    update public.etransfers set contact_id = p_contact where trust_id = t.id;
  else
    raise exception 'Unknown receipt kind.';
  end if;

  -- The sender becomes the applicant's payer (if no payer is recorded yet).
  if p_set_payer then
    insert into public.client_files (contact_id, payer_contact_id, updated_by) values (p_contact, v_old, auth.uid())
      on conflict (contact_id) do update set payer_contact_id = coalesce(client_files.payer_contact_id, excluded.payer_contact_id), updated_by = auth.uid();
  end if;
  perform public.log_audit('receipt_moved_to_client', p_kind, p_id::text,
    jsonb_build_object('from_contact', v_old, 'to_contact', p_contact, 'set_payer', p_set_payer));
end $$;
revoke all on function public.move_receipt_to_client(text, uuid, uuid, boolean) from public, anon;
grant execute on function public.move_receipt_to_client(text, uuid, uuid, boolean) to authenticated;
