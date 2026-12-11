-- "File at a glance" on the client page: the applicant(s) (basic details, more than one allowed), the sponsor, and a short
-- note of what the case is about. Kept on the client file as
-- { about, applicants: [{name, relationship, dob, country, uci, app_no, email, phone, note}],
--   sponsor: {name, relationship, status, address, email, phone, note} }.
alter table public.client_files add column if not exists glance jsonb not null default '{}'::jsonb;
grant update (glance) on public.client_files to authenticated;
