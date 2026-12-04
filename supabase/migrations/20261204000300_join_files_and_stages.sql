-- 1) Join files: a sponsor, payer, family member or duplicate record joined into the main client's file. All their records
--    move to the main file; the person stays as a contact (file_of = main) so receipts and emails can still go to them,
--    but they no longer show as a separate client.
-- 2) File stages: one client file divided into Stage 1, Stage 2, ... by dates. Closing a stage opens the next one;
--    records dated up to the close date belong to the earlier stage.

alter table public.contacts add column if not exists file_of uuid references public.contacts(id) on delete set null;
alter table public.contacts add column if not exists file_role text check (file_role in ('sponsor', 'payer', 'family', 'duplicate', 'other'));
create index if not exists contacts_file_of on public.contacts (file_of) where file_of is not null;

create or replace function public.join_contact_into(p_main uuid, p_other uuid, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := '{}'::jsonb; n int; t text; m public.contacts; o public.contacts; moved text := '';
  lbl text := case p_role when 'sponsor' then 'Sponsor' when 'payer' then 'Payer' when 'family' then 'Family member'
                          when 'duplicate' then 'Other record of the same person' else 'Other person on the file' end;
begin
  if public.my_role() <> 'owner' then raise exception 'Only the owner can join files.'; end if;
  if p_main is null or p_other is null or p_main = p_other then raise exception 'Choose two different clients.'; end if;
  if p_role not in ('sponsor', 'payer', 'family', 'duplicate', 'other') then raise exception 'Choose how this person is related to the file.'; end if;
  select * into m from public.contacts where id = p_main;
  select * into o from public.contacts where id = p_other;
  if m.id is null or o.id is null then raise exception 'Client not found.'; end if;
  if m.file_of is not null then raise exception 'The main file is itself part of another file. Open that file instead.'; end if;

  -- Re-filing the same records under the main client is not a change to amounts or dates; allow it for this step only.
  perform set_config('gi.posting', 'on', true);
  perform set_config('gi.agreement', 'on', true);
  perform set_config('gi.books', 'override', true);

  foreach t in array array['intake_submissions', 'notes', 'tasks', 'deals', 'activities', 'cases', 'journal_lines', 'invoices', 'payments',
    'trust_transactions', 'expenses', 'agreements', 'appointments', 'key_dates', 'chat_messages', 'receipts', 'client_documents',
    'pathway_assessments', 'portal_messages', 'submission_letters', 'rep_forms', 'deadlines', 'correspondence', 'quotes', 'calls', 'flags',
    'etransfers', 'ircc_form_drafts', 'client_update_drafts', 'service_ends', 'case_assessments', 'client_summaries'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('update public.%I set contact_id = $1 where contact_id = $2', t) using p_main, p_other;
    get diagnostics n = row_count;
    if n > 0 then v := v || jsonb_build_object(t, n); end if;
  end loop;
  -- agreement_signers keep who actually signed; the main file's stages are kept (the dates still divide the moved records)
  if to_regclass('public.file_stages') is not null then execute 'delete from public.file_stages where contact_id = $1' using p_other; end if;

  -- the client file (practice details): keep the main one; take the other's if the main has none
  if exists (select 1 from public.client_files where contact_id = p_main) then
    delete from public.client_files where contact_id = p_other;
  else
    update public.client_files set contact_id = p_main where contact_id = p_other;
  end if;
  if p_role = 'sponsor' then update public.client_files set sponsor_contact_id = p_other where contact_id = p_main and sponsor_contact_id is null; end if;
  if p_role = 'payer' then update public.client_files set payer_contact_id = p_other where contact_id = p_main and payer_contact_id is null; end if;

  -- people already joined to the other record now belong to the main file
  update public.contacts set file_of = p_main where file_of = p_other;
  update public.contacts set file_of = p_main, file_role = p_role where id = p_other;
  update public.contacts set profile = jsonb_set(coalesce(profile, '{}'::jsonb), '{people}',
      to_jsonb(trim(both E'\n' from coalesce(profile->>'people', '') || E'\n' || o.full_name || ': ' || lower(lbl))))
    where id = p_main and coalesce(profile->>'people', '') not ilike '%' || o.full_name || '%';

  select coalesce(string_agg(replace(key, '_', ' ') || ' ' || value, ', '), 'nothing') into moved from jsonb_each_text(v);
  insert into public.notes (contact_id, author_id, pinned, body)
    values (p_main, auth.uid(), false, format('%s joined into this file as %s on %s. Moved to this file: %s.', o.full_name, lower(lbl),
      to_char((now() at time zone 'America/Edmonton')::date, 'FMMonth FMDD, YYYY'), moved));
  return v;
end $$;
revoke all on function public.join_contact_into(uuid, uuid, text) from public;
grant execute on function public.join_contact_into(uuid, uuid, text) to authenticated;

create table if not exists public.file_stages (
  id          uuid primary key default gen_random_uuid(),
  contact_id  uuid not null references public.contacts(id) on delete cascade,
  number      int not null check (number >= 1),
  name        text check (char_length(name) <= 120),
  started_on  date not null,
  closed_on   date,
  note        text,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (contact_id, number)
);
alter table public.file_stages enable row level security;
drop policy if exists file_stages_select on public.file_stages;
drop policy if exists file_stages_write on public.file_stages;
create policy file_stages_select on public.file_stages for select to authenticated using (public.has_perm('crm.view'));
create policy file_stages_write on public.file_stages for all to authenticated using (public.has_perm('crm.edit')) with check (public.has_perm('crm.edit'));
