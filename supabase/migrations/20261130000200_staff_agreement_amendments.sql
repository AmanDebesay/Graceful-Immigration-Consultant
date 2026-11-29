-- Changing a signed staff agreement: an amended version is drafted, sent and signed like any agreement.
-- When it is signed it replaces the earlier one, which becomes 'superseded' (kept as the record, no longer in effect).
-- Payroll uses only agreements in effect (status 'signed'), so it switches to the new terms automatically.
alter table public.staff_agreements add column if not exists amends_id uuid references public.staff_agreements(id) on delete set null;
alter table public.staff_agreements drop constraint if exists staff_agreements_status_check;
alter table public.staff_agreements add constraint staff_agreements_status_check check (status in ('draft', 'sent', 'signed', 'void', 'superseded'));

-- Record rules (same as before, plus: a superseded agreement can't come back into effect).
create or replace function public.staff_agreement_guard() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('signed', 'superseded') then raise exception 'A signed staff agreement can''t be deleted. Void it or amend it instead.'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    new.number := old.number; new.created_by := old.created_by; new.created_at := old.created_at;
    if old.status in ('signed', 'superseded') and new.status in ('signed', 'superseded') and (new.data is distinct from old.data or new.body_html is distinct from old.body_html or new.pay is distinct from old.pay
        or new.employee_signature is distinct from old.employee_signature or new.employer_signature is distinct from old.employer_signature) then
      raise exception 'This agreement is signed and can''t be changed. Use “Amend” to make a new version.';
    end if;
    if old.status = 'void' and new.status <> 'void' then raise exception 'A voided agreement can''t be reopened. Make a copy instead.'; end if;
    if old.status = 'superseded' and new.status <> 'superseded' then raise exception 'This agreement was replaced by a newer version and can''t come back into effect.'; end if;
  end if;
  new.updated_at := now(); new.updated_by := coalesce(auth.uid(), new.updated_by);
  if new.sent_html is not null and (tg_op = 'INSERT' or new.sent_html is distinct from old.sent_html) then
    new.body_sha256 := encode(digest(convert_to(new.sent_html, 'UTF8'), 'sha256'), 'hex');
  end if;
  if new.status = 'signed' and new.pay is null then new.pay := public._staff_pay_from_data(new.data); end if;
  if tg_op = 'UPDATE' and new.status <> old.status then
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'staff_agreement_' || new.status, 'staff_agreement', new.id, jsonb_build_object('number', new.number, 'employee', new.employee_name, 'role', new.role_title));
  end if;
  return new;
end $$;

-- When an amended version is signed, the one it amends is replaced.
create or replace function public._staff_supersede() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'signed' and new.amends_id is not null and (tg_op = 'INSERT' or old.status is distinct from 'signed') then
    update public.staff_agreements set status = 'superseded' where id = new.amends_id and status = 'signed';
    if found then
      insert into public.staff_agreement_events (agreement_id, event) values (new.amends_id, 'Replaced by amended agreement ' || new.number);
      insert into public.staff_agreement_events (agreement_id, event) values (new.id, 'Replaces agreement ' || (select number from public.staff_agreements where id = new.amends_id));
    end if;
  end if;
  return null;
end $$;
drop trigger if exists staff_agreement_supersede on public.staff_agreements;
create trigger staff_agreement_supersede after insert or update of status on public.staff_agreements for each row execute function public._staff_supersede();
revoke all on function public._staff_supersede() from public, anon, authenticated;

-- Staff keep seeing their earlier (replaced) agreements.
drop policy if exists staff_agr_own on public.staff_agreements;
create policy staff_agr_own on public.staff_agreements for select to authenticated
  using (public.is_staff() and profile_id = auth.uid() and status in ('sent', 'signed', 'superseded'));
drop policy if exists staff_agr_events_sel on public.staff_agreement_events;
create policy staff_agr_events_sel on public.staff_agreement_events for select to authenticated
  using (public.has_perm('staff.manage') or exists (select 1 from public.staff_agreements a where a.id = agreement_id and a.profile_id = auth.uid() and a.status in ('sent', 'signed', 'superseded')));

notify pgrst, 'reload schema';
