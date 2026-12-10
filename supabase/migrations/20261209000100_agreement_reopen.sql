-- Reopen an agreement to edit it (same agreement, same number). Used when a sent, signed or voided agreement has to change,
-- for example when the wrong person signed it. The version as it stood (frozen text, fingerprint, every signature with its
-- date and IP, paper scan, void reason) is kept in agreement_versions and stays viewable; the agreement then becomes a
-- draft again. After editing, the RCIC signs and sends it again and it gets a new fingerprint and new signing links.

create table if not exists public.agreement_versions (
  id            uuid primary key default gen_random_uuid(),
  agreement_id  uuid not null references public.agreements(id) on delete cascade,
  version_no    int  not null,
  status        text not null,                       -- what it was when reopened: sent, viewed, signed or void
  snapshot      jsonb not null,                      -- the whole agreement row as it stood
  signers       jsonb not null default '[]'::jsonb,  -- the other clients' signer rows as they stood
  reason        text not null,
  reopened_by   uuid references public.profiles(id) on delete set null,
  reopened_at   timestamptz not null default now(),
  unique (agreement_id, version_no)
);
alter table public.agreement_versions enable row level security;
drop policy if exists agreement_versions_select on public.agreement_versions;
create policy agreement_versions_select on public.agreement_versions for select to authenticated
  using (public.has_perm('agreements.manage') or public.has_perm('crm.view'));
grant select on public.agreement_versions to authenticated;

-- A reopened draft holds the record of earlier versions, so it can't be deleted (only a data-retention purge can).
create or replace function public.agreements_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_mode text := coalesce(current_setting('gi.agreement', true), '');
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and v_mode <> 'purge' then raise exception 'Only draft agreements can be deleted. Void it instead.'; end if;
    if v_mode <> 'purge' and exists (select 1 from public.agreement_versions where agreement_id = old.id) then
      raise exception 'This agreement has earlier versions on record, so it can''t be deleted. Void it instead.';
    end if;
    return old;
  end if;
  if old.status <> 'draft' and v_mode not in ('on', 'purge')
     and (to_jsonb(new) - 'drive_item_id') is distinct from (to_jsonb(old) - 'drive_item_id') then
    raise exception 'This agreement has been sent and can no longer be edited. Reopen it to edit it.';
  end if;
  return new;
end $$;

create or replace function public.reopen_agreement(p_id uuid, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare v public.agreements; v_no int; v_name text;
begin
  if not public.has_perm('agreements.manage') then raise exception 'Only the RCIC can reopen an agreement.'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Say why it is being reopened.'; end if;
  select * into v from public.agreements where id = p_id for update;
  if v.id is null then raise exception 'Agreement not found.'; end if;
  if v.status = 'draft' then raise exception 'This agreement is already a draft.'; end if;
  select coalesce(max(version_no), 0) + 1 into v_no from public.agreement_versions where agreement_id = p_id;
  select full_name into v_name from public.profiles where id = auth.uid();

  insert into public.agreement_versions (agreement_id, version_no, status, snapshot, signers, reason, reopened_by)
  values (p_id, v_no, v.status, to_jsonb(v),
          coalesce((select jsonb_agg(to_jsonb(s) order by s.position) from public.agreement_signers s where s.agreement_id = p_id), '[]'::jsonb),
          btrim(p_reason), auth.uid());

  perform set_config('gi.agreement', 'on', true);
  update public.agreements set status = 'draft', body_html = null, body_sha256 = null,
    rcic_name = null, rcic_signature = null, rcic_signed_at = null, rcic_user = null,
    signing_token = null, token_expires_at = null, sent_at = null, viewed_at = null,
    client_name = null, client_signature = null, client_initials = null, client_signed_at = null, client_ip = null, client_user_agent = null,
    void_reason = null, voided_at = null, sign_method = 'electronic', paper_scan_path = null, paper_signed_on = null,
    copy_sent_at = null, drive_item_id = null, review_requested_at = null, review_requested_by = null, reviewer_id = null, review_note = null
  where id = p_id;
  perform set_config('gi.agreement', '', true);

  delete from public.agreement_signers where agreement_id = p_id;   -- recreated with new links when it is sent again
  delete from public.service_ends where agreement_id = p_id;        -- the service is open again once it is signed again
  insert into public.agreement_events (agreement_id, event, actor_id, details)
  values (p_id, 'reopened', auth.uid(), jsonb_build_object('by', v_name, 'note', btrim(p_reason), 'version', v_no, 'was', v.status));
  perform public.log_audit('agreement_reopened', 'agreements', p_id::text, jsonb_build_object('number', v.number, 'version', v_no, 'was', v.status, 'reason', btrim(p_reason)));
  return v_no;
end $$;
revoke all on function public.reopen_agreement(uuid, text) from public, anon;
grant execute on function public.reopen_agreement(uuid, text) to authenticated;
