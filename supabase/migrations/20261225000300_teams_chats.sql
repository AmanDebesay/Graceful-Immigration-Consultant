-- Microsoft Teams chats in the Hub. Each staff member's own Microsoft sign-in, encrypted by the teams function.
-- No one can read this table from the browser (no policies); only the teams function (service role) uses it.
-- Messages are never stored: they stay in Microsoft 365.
create table if not exists public.teams_tokens (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  ms_email    text,
  access_enc  text not null,
  refresh_enc text not null,
  expires_at  timestamptz not null,
  updated_at  timestamptz not null default now()
);
alter table public.teams_tokens enable row level security;
drop policy if exists mfa_required on public.teams_tokens;
create policy mfa_required on public.teams_tokens as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
revoke all on public.teams_tokens from anon, authenticated;
