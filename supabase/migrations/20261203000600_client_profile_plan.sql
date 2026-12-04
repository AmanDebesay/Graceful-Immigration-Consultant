-- Client page: extra applicant facts for "What we know" (passport, marital status, place of birth, immigration history,
-- people around the client), filled by hand or from AI Intake; and the service type that decides which journey steps show.
alter table public.contacts add column if not exists profile jsonb not null default '{}'::jsonb;
alter table public.contacts add column if not exists journey_plan jsonb;
