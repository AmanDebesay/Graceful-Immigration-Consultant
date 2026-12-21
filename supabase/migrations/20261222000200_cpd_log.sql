-- CPD log (continuing professional development): each team member records the courses and hours they complete,
-- with the certificate, for the College's yearly CPD requirement. People see and change their own entries; whoever
-- manages staff sees everyone's (for the compliance pack). Certificates go in a private bucket, one folder per person.
-- The yearly target and the month the CPD year starts are practice rules (org_settings.rules: cpd_hours,
-- cpd_year_start_month), so they can be changed if the College changes them.
create table if not exists public.cpd_entries (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  taken_on    date not null,
  title       text not null check (length(title) between 1 and 200),
  provider    text check (length(provider) <= 150),
  hours       numeric(4,1) not null check (hours > 0 and hours <= 40),
  kind        text not null default 'elective' check (kind in ('mandatory', 'elective')),
  notes       text check (length(notes) <= 1000),
  file_path   text,
  file_name   text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists cpd_entries_person on public.cpd_entries (profile_id, taken_on desc);
drop trigger if exists cpd_entries_touch on public.cpd_entries;
create trigger cpd_entries_touch before update on public.cpd_entries for each row execute function public.touch_updated_at();

alter table public.cpd_entries enable row level security;
drop policy if exists cpd_select on public.cpd_entries;
create policy cpd_select on public.cpd_entries for select to authenticated
  using (public.is_staff() and (profile_id = auth.uid() or public.has_perm('staff.manage')));
drop policy if exists cpd_write on public.cpd_entries;
create policy cpd_write on public.cpd_entries for all to authenticated
  using (public.is_staff() and (profile_id = auth.uid() or public.has_perm('staff.manage')))
  with check (public.is_staff() and (profile_id = auth.uid() or public.has_perm('staff.manage')));
drop policy if exists mfa_required on public.cpd_entries;
create policy mfa_required on public.cpd_entries as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cpd-certificates', 'cpd-certificates', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
drop policy if exists cpd_files_select on storage.objects;
create policy cpd_files_select on storage.objects for select to authenticated
  using (bucket_id = 'cpd-certificates' and public.is_staff() and ((storage.foldername(name))[1] = auth.uid()::text or public.has_perm('staff.manage')));
drop policy if exists cpd_files_insert on storage.objects;
create policy cpd_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'cpd-certificates' and public.is_staff() and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists cpd_files_delete on storage.objects;
create policy cpd_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'cpd-certificates' and public.is_staff() and ((storage.foldername(name))[1] = auth.uid()::text or public.has_perm('staff.manage')));

-- Defaults for the yearly target (16 hours, CPD year from July 1). Change them in Business Settings.
update public.org_settings set rules = coalesce(rules, '{}'::jsonb) || jsonb_build_object('cpd_hours', 16, 'cpd_year_start_month', 7)
where id = 1 and not (coalesce(rules, '{}'::jsonb) ? 'cpd_hours');
