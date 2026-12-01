-- Filled IRCC forms. When a client is retained, an IMM 5476 (Use of a Representative) is prepared from their profile,
-- their case and the representative details; the RCIC gets a task and a notification to review it. On "Approve", the
-- files function fills IRCC's official PDF and saves it in the client's OneDrive (Forms & submissions), IRCC-style name.
create table if not exists public.ircc_form_drafts (
  id           uuid primary key default gen_random_uuid(),
  contact_id   uuid not null references public.contacts(id) on delete cascade,
  case_id      uuid references public.cases(id) on delete set null,
  code         text not null default 'IMM5476',
  "values"     jsonb not null default '{}'::jsonb,
  status       text not null default 'review' check (status in ('review', 'approved', 'dismissed')),
  task_id      uuid references public.tasks(id) on delete set null,
  document_id  uuid references public.client_documents(id) on delete set null,
  file_name    text,
  edition      text,
  approved_by  uuid references public.profiles(id) on delete set null,
  approved_at  timestamptz,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists ircc_form_drafts_c on public.ircc_form_drafts (contact_id, code, created_at desc);
alter table public.ircc_form_drafts enable row level security;
drop policy if exists ifd_select on public.ircc_form_drafts;
create policy ifd_select on public.ircc_form_drafts for select to authenticated using (public.has_perm('documents.view'));
drop policy if exists ifd_update on public.ircc_form_drafts;
create policy ifd_update on public.ircc_form_drafts for update to authenticated using (public.has_perm('documents.upload')) with check (public.has_perm('documents.upload') and status <> 'approved');
drop trigger if exists ircc_form_drafts_touch on public.ircc_form_drafts;
create trigger ircc_form_drafts_touch before update on public.ircc_form_drafts for each row execute function public.touch_updated_at();

-- The representative's address in the parts IRCC asks for (filled once, remembered after each approval).
alter table public.org_settings add column if not exists ircc_rep jsonb;
update public.org_settings set ircc_rep = '{"unit":"3","street_no":"2318","street":"23rd St N","city":"Lethbridge","province":"AB","postal":"T1H 4R7","country":"Canada","phone_cc":"1"}'::jsonb
 where id = 1 and ircc_rep is null;

-- Prepares (or returns the open) IMM 5476 for a client. Values: a_* applicant, r_* representative.
create or replace function public._ircc_form_draft(p_contact uuid, p_case uuid, p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c record; o record; rep jsonb; v jsonb; d uuid; t uuid; owner uuid; nm text[]; rn text[];
  k_id uuid; k_type text; k_no text; k_uci text;
begin
  if p_code <> 'IMM5476' then raise exception 'Only IMM 5476 can be filled automatically so far.'; end if;
  select id into d from public.ircc_form_drafts where contact_id = p_contact and code = p_code and status = 'review' order by created_at desc limit 1;
  if d is not null then return d; end if;
  select * into c from public.contacts where id = p_contact;
  if not found then raise exception 'Client not found.'; end if;
  select id, application_type, ircc_file_number, uci into k_id, k_type, k_no, k_uci
    from public.cases where contact_id = p_contact and (p_case is null or id = p_case) order by created_at desc limit 1;
  select * into o from public.org_settings where id = 1;
  rep := coalesce(o.ircc_rep, '{}'::jsonb);
  nm := regexp_split_to_array(trim(c.full_name), '\s+');
  rn := regexp_split_to_array(trim(o.rcic_name), '\s+');
  v := jsonb_strip_nulls(jsonb_build_object(
    'action', '1',
    'a_family', upper(nm[array_length(nm, 1)]), 'a_given', nullif(array_to_string(nm[1:array_length(nm, 1) - 1], ' '), ''),
    'a_dob', to_char(c.date_of_birth, 'YYYY-MM-DD'), 'a_email', c.email, 'a_contact_alt', case when c.email is null then c.phone end,
    'a_app_type', coalesce(k_type, c.services[1]), 'a_app_no', k_no, 'a_uci', k_uci,
    'r_family', upper(rn[array_length(rn, 1)]), 'r_given', nullif(array_to_string(rn[1:array_length(rn, 1) - 1], ' '), ''),
    'r_cicc', o.licence_number, 'r_org', o.business_name, 'r_email', o.email, 'r_phone', o.phone,
    'r_unit', rep->>'unit', 'r_street_no', rep->>'street_no', 'r_street', rep->>'street', 'r_city', rep->>'city', 'r_province', rep->>'province',
    'r_postal', rep->>'postal', 'r_country', coalesce(rep->>'country', 'Canada'), 'r_phone_cc', coalesce(rep->>'phone_cc', '1'),
    'r_fax', rep->>'fax', 'r_fax_cc', rep->>'fax_cc'));
  insert into public.ircc_form_drafts (contact_id, case_id, code, "values", created_by) values (p_contact, k_id, p_code, v, auth.uid()) returning id into d;
  -- A task and a notification for the RCIC (the owner), linked to the review page
  select id into owner from public.profiles where role = 'owner' and active order by created_at limit 1;
  insert into public.tasks (contact_id, title, details, due_date, priority, assigned_to, created_by)
    values (p_contact, 'Review IMM 5476 (Use of a Representative) for ' || c.full_name,
            'Prepared from the client profile and your representative details. Open #/ircc-fill/' || d || ' to review, edit and approve; the filled form is saved in the client''s OneDrive.',
            (now() at time zone 'America/Edmonton')::date + 1, 'high', coalesce(c.assigned_to, owner), auth.uid()) returning id into t;
  update public.ircc_form_drafts set task_id = t where id = d;
  perform public._notify(coalesce(c.assigned_to, owner), 'form', 'IMM 5476 ready to review: ' || c.full_name,
    'Use of a Representative, filled from the client file. Review, edit and approve it.', '#/ircc-fill/' || d);
  return d;
end $$;
revoke execute on function public._ircc_form_draft(uuid, uuid, text) from public, anon, authenticated;

-- From the dashboard ("Fill IMM 5476" on a case): needs permission to save client documents
create or replace function public.ircc_form_draft(p_contact uuid, p_case uuid default null, p_code text default 'IMM5476') returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('documents.upload') then raise exception 'Not allowed'; end if;
  return public._ircc_form_draft(p_contact, p_case, p_code);
end $$;
grant execute on function public.ircc_form_draft(uuid, uuid, text) to authenticated;

-- Retained → prepare the IMM 5476 automatically (once per client while one is waiting for review).
create or replace function public._contact_retained_forms() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.stage = 'retained' and old.stage is distinct from 'retained' then
    perform public._ircc_form_draft(new.id, null, 'IMM5476');
  end if;
  return null;
exception when others then
  return null;   -- never block saving the client because the form could not be prepared
end $$;
drop trigger if exists contacts_retained_forms on public.contacts;
create trigger contacts_retained_forms after update of stage on public.contacts for each row execute function public._contact_retained_forms();
