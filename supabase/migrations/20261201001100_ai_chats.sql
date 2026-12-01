-- AI Assistant history for the marketing team member (marketing & graphics specialist), so the owner can see what she
-- is learning and support her. She sees her own questions; owners see everyone's. The owner's own chats are not saved.
-- Written only by the ai-assist function (service role); nobody edits or deletes them from the dashboard.
create table if not exists public.ai_chats (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  question    text not null,
  answer      text,
  created_at  timestamptz not null default now()
);
create index if not exists ai_chats_user on public.ai_chats (user_id, created_at desc);
alter table public.ai_chats enable row level security;
drop policy if exists aic_select on public.ai_chats;
create policy aic_select on public.ai_chats for select to authenticated using (user_id = auth.uid() or public.my_role() = 'owner');
