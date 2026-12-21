-- Two-step verification is required for every staff account.
-- Staff (any role except client) see and change nothing in the database until their session has passed the
-- code check (aal2), whether the code comes from an authenticator app or a text message.
-- Clients: optional; a client who turned it on must also pass the code check.

create or replace function public.mfa_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or (
        not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified')
        and exists (select 1 from public.profiles where id = auth.uid() and role = 'client')
      )
$$;

-- A second, restrictive rule on every table with row security: it must pass as well as the table's own rules.
-- profiles is left readable for the signed-in person's own row (the app needs the role to show the set-up screen),
-- but changes to it also need the code check.
do $$
declare t record;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and c.relname <> 'profiles'
  loop
    execute format('drop policy if exists mfa_required on public.%I', t.relname);
    execute format('create policy mfa_required on public.%I as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok())', t.relname);
  end loop;
end $$;

drop policy if exists mfa_required_update on public.profiles;
create policy mfa_required_update on public.profiles as restrictive for update to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

-- Files in storage follow the same rule.
drop policy if exists mfa_required on storage.objects;
create policy mfa_required on storage.objects as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
