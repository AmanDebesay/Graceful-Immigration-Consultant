-- IMM 5670 (Sponsorship Undertaking and Settlement Plan, Groups of Five) can be prepared and filled like IMM 5476.
-- The draft starts from the client file: the client as the principal applicant, and people joined to the file as
-- sponsors as the first group members. The RCIC completes the rest on the review page (with AI help, owner only).

insert into public.ircc_forms (code, title, category, page_url, pdf_url, sort)
values ('IMM5670', 'Sponsorship Undertaking and Settlement Plan – Groups of Five (G5)', 'Refugees',
        'https://www.canada.ca/en/immigration-refugees-citizenship/services/application/application-forms-guides/imm5670.html',
        'https://www.canada.ca/content/dam/ircc/documents/pdf/english/kits/forms/imm5670/01-06-2026/imm5670e.pdf', 60)
on conflict (code) do nothing;

create or replace function public._ircc_form_draft(p_contact uuid, p_case uuid, p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c record; o record; rep jsonb; v jsonb; d uuid; t uuid; owner uuid; nm text[]; rn text[];
  k_id uuid; k_type text; k_no text; k_uci text; pr jsonb; g text; mem jsonb;
begin
  if p_code not in ('IMM5476', 'IMM5670') then raise exception 'This form can''t be filled automatically yet.'; end if;
  select id into d from public.ircc_form_drafts where contact_id = p_contact and code = p_code and status = 'review' order by created_at desc limit 1;
  if d is not null then return d; end if;
  select * into c from public.contacts where id = p_contact;
  if not found then raise exception 'Client not found.'; end if;
  select id, application_type, ircc_file_number, uci into k_id, k_type, k_no, k_uci
    from public.cases where contact_id = p_contact and (p_case is null or id = p_case) order by created_at desc limit 1;
  nm := regexp_split_to_array(trim(c.full_name), '\s+');

  if p_code = 'IMM5670' then
    pr := coalesce(c.profile, '{}'::jsonb);
    g := lower(coalesce(pr->>'gender', ''));
    -- people joined to this file as sponsors become the first group members
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'family', upper((regexp_split_to_array(trim(s.full_name), '\s+'))[array_length(regexp_split_to_array(trim(s.full_name), '\s+'), 1)]),
        'given', nullif(array_to_string((regexp_split_to_array(trim(s.full_name), '\s+'))[1:array_length(regexp_split_to_array(trim(s.full_name), '\s+'), 1) - 1], ' '), ''),
        'dob', to_char(s.date_of_birth, 'YYYY-MM-DD'), 'address', s.address, 'city', s.city, 'province', s.province, 'postal', s.postal_code,
        'cell', s.phone, 'email', s.email)) order by s.created_at), '[]'::jsonb)
      into mem from public.contacts s where s.file_of = p_contact and s.file_role = 'sponsor';
    v := jsonb_build_object(
      'pa', jsonb_strip_nulls(jsonb_build_object(
        'family', upper(nm[array_length(nm, 1)]), 'given', nullif(array_to_string(nm[1:array_length(nm, 1) - 1], ' '), ''),
        'dob', to_char(c.date_of_birth, 'YYYY-MM-DD'), 'birthplace', pr->>'place_of_birth', 'cit', c.citizenship,
        'sex', case when g like 'f%' then 'F' when g like 'm%' then 'M' when g <> '' then 'X' end,
        'marital', initcap(replace(pr->>'marital_status', '_', ' ')))),
      'members', mem, 'fam', '[]'::jsonb, 'linked', '[]'::jsonb, 'needs', '[]'::jsonb);
    insert into public.ircc_form_drafts (contact_id, case_id, code, "values", created_by) values (p_contact, k_id, p_code, v, auth.uid()) returning id into d;
    return d;
  end if;

  select * into o from public.org_settings where id = 1;
  rep := coalesce(o.ircc_rep, '{}'::jsonb);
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
