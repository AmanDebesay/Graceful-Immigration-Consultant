-- Video scripts for the marketing team member: the owner/RCIC writes the script (hook, scenes, call to action, caption),
-- the dashboard makes a formal PDF on the letterhead, and the PDF plus any images/videos are kept in OneDrive:
--   <files user's OneDrive>/Graceful Marketing/Video Scripts/<VS-number> <title>/
-- Writers: marketing.approve (owner, RCIC). The marketing role sees published scripts, uploads media and updates progress.
create sequence if not exists public.video_script_seq;
create table if not exists public.video_scripts (
  id               uuid primary key default gen_random_uuid(),
  number           text not null unique default ('VS-' || to_char(now() at time zone 'America/Edmonton', 'YYYY') || '-' || lpad(nextval('public.video_script_seq')::text, 4, '0')),
  title            text not null default 'New video script',
  video_type       text not null default 'short' check (video_type in ('short', 'reel', 'long', 'live', 'story', 'ad')),
  platforms        text[] not null default '{TikTok,Instagram,Facebook,YouTube}',
  target_seconds   int default 60,
  language         text default 'English',
  audience         text,
  goal             text,
  hook             text,
  scenes           jsonb not null default '[]'::jsonb,     -- [{heading, seconds, say, show}]
  cta              text,
  caption          text,
  hashtags         text,
  notes            text,                                    -- for the editor: music, style, b-roll, text on screen
  due_date         date,
  assignee_id      uuid references public.profiles(id) on delete set null,
  status           text not null default 'draft' check (status in ('draft', 'ready', 'filming', 'editing', 'done')),
  published_at     timestamptz,
  drive_folder_id  text,
  drive_folder_url text,
  pdf_item_id      text,
  pdf_url          text,
  pdf_saved_at     timestamptz,
  content_post_id  uuid references public.content_posts(id) on delete set null,
  task_id          uuid references public.tasks(id) on delete set null,
  created_by       uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists video_scripts_when on public.video_scripts (created_at desc);
drop trigger if exists video_scripts_touch on public.video_scripts;
create trigger video_scripts_touch before update on public.video_scripts for each row execute function public.touch_updated_at();

create table if not exists public.video_script_media (
  id             uuid primary key default gen_random_uuid(),
  script_id      uuid not null references public.video_scripts(id) on delete cascade,
  name           text not null,
  mime           text,
  size           bigint,
  drive_item_id  text not null,
  web_url        text,
  note           text,
  uploaded_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists video_script_media_s on public.video_script_media (script_id, created_at);

alter table public.video_scripts enable row level security;
alter table public.video_script_media enable row level security;
drop policy if exists vs_select on public.video_scripts;
create policy vs_select on public.video_scripts for select to authenticated
  using (public.has_perm('marketing.approve') or (public.has_perm('marketing.view') and status <> 'draft'));
drop policy if exists vs_write on public.video_scripts;
create policy vs_write on public.video_scripts for all to authenticated using (public.has_perm('marketing.approve')) with check (public.has_perm('marketing.approve'));
drop policy if exists vsm_select on public.video_script_media;
create policy vsm_select on public.video_script_media for select to authenticated using (exists (select 1 from public.video_scripts s where s.id = script_id));
-- Media rows are written by the marketing-files function (it checks the file is in the script's OneDrive folder).

-- The marketing team member moves a published script along (filming → editing → done).
create or replace function public.video_script_progress(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.has_perm('marketing.edit') or public.has_perm('marketing.approve')) then raise exception 'Not allowed'; end if;
  if p_status not in ('ready', 'filming', 'editing', 'done') then raise exception 'Unknown step.'; end if;
  update public.video_scripts set status = p_status where id = p_id and status <> 'draft';
  if not found then raise exception 'Script not found or not published yet.'; end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, details) values (auth.uid(), 'video_script_' || p_status, 'video_script', p_id::text, '{}');
end $$;
revoke all on function public.video_script_progress(uuid, text) from public, anon;
grant execute on function public.video_script_progress(uuid, text) to authenticated;

notify pgrst, 'reload schema';
