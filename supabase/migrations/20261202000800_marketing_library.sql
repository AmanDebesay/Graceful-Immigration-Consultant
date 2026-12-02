-- Marketing library: folders the marketing team makes themselves (logos, templates, photos, campaigns…) and the files in
-- them, stored in OneDrive under "Graceful Marketing/Library/<folder path>". Seen with the Marketing Files page; no client data.
create table if not exists public.marketing_folders (
  id          uuid primary key default gen_random_uuid(),
  path        text not null unique check (char_length(path) between 1 and 300 and path !~ '(^/|/$|//)'),
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create table if not exists public.marketing_library (
  id            uuid primary key default gen_random_uuid(),
  folder_path   text not null references public.marketing_folders(path) on update cascade on delete cascade,
  name          text not null,
  mime          text,
  size          bigint,
  drive_item_id text not null,
  web_url       text,
  uploaded_by   uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists marketing_library_folder on public.marketing_library (folder_path, created_at desc);
alter table public.marketing_folders enable row level security;
alter table public.marketing_library enable row level security;
drop policy if exists mf_select on public.marketing_folders;
create policy mf_select on public.marketing_folders for select to authenticated using (public.has_perm('marketing.view'));
drop policy if exists mf_insert on public.marketing_folders;
create policy mf_insert on public.marketing_folders for insert to authenticated with check (public.has_perm('marketing.edit') or public.has_perm('marketing.approve'));
drop policy if exists ml_select on public.marketing_library;
create policy ml_select on public.marketing_library for select to authenticated using (public.has_perm('marketing.view'));
-- files are added and removed by the marketing-files function (it checks the OneDrive item first)
