-- IMM 1344 (Application to Sponsor, Sponsorship Agreement and Undertaking) can be prepared from the client file too.
-- Like IMM 5532, the draft starts empty; the review page fills it from the client and sponsor files.
create or replace function public.ircc_form_draft(p_contact uuid, p_case uuid default null, p_code text default 'IMM5476') returns uuid
language plpgsql security definer set search_path = public as $$
declare d uuid; k uuid;
begin
  if not public.has_perm('documents.upload') or not public.mfa_ok() then raise exception 'Not allowed'; end if;
  if p_code in ('IMM5406', 'IMM5669', 'IMM5532', 'IMM1344') then
    if not exists (select 1 from public.contacts where id = p_contact) then raise exception 'Client not found.'; end if;
    select id into d from public.ircc_form_drafts where contact_id = p_contact and code = p_code and status = 'review' order by created_at desc limit 1;
    if d is not null then return d; end if;
    select id into k from public.cases where contact_id = p_contact and (p_case is null or id = p_case) order by created_at desc limit 1;
    insert into public.ircc_form_drafts (contact_id, case_id, code, "values", created_by) values (p_contact, k, p_code, '{}'::jsonb, auth.uid()) returning id into d;
    return d;
  end if;
  return public._ircc_form_draft(p_contact, p_case, p_code);
end $$;
