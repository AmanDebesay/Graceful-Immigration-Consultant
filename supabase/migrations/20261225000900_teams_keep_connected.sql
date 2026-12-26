-- Teams: remember the person's Microsoft id (one request fewer per refresh) and, when Microsoft ends a sign-in, the
-- reason. A passing network problem no longer disconnects anyone.
alter table public.teams_tokens add column if not exists ms_id text;
alter table public.teams_tokens add column if not exists problem text;
