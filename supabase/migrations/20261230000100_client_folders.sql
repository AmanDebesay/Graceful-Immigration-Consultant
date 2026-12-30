-- Folders staff make themselves in a client's documents: at the top of the client's folder, or inside one of the six
-- standard folders, or inside each other. The same folder is made in OneDrive. A document in one of them has folder_id;
-- without it, the document is in the standard folder of its category.
create table if not exists public.client_folders (
  id             uuid primary key default gen_random_uuid(),
  contact_id     uuid not null references public.contacts(id) on delete cascade,
  parent_id      uuid references public.client_folders(id) on delete cascade,
  category       text check (category in ('agreements', 'documents', 'forms', 'correspondence', 'decisions', 'representative')),   -- directly inside this standard folder
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  drive_item_id  text not null unique,
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  check (parent_id is null or category is null)
);
create index if not exists client_folders_contact on public.client_folders (contact_id);
create index if not exists client_folders_parent on public.client_folders (parent_id);
alter table public.client_folders enable row level security;
-- Read only here: folders are made, renamed and removed by the "files" function, which changes OneDrive too.
drop policy if exists client_folders_select on public.client_folders;
create policy client_folders_select on public.client_folders for select to authenticated using (public.has_perm('documents.view'));
drop policy if exists mfa_required on public.client_folders;
create policy mfa_required on public.client_folders as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

alter table public.client_documents add column if not exists folder_id uuid references public.client_folders(id) on delete set null;
create index if not exists client_documents_folder on public.client_documents (folder_id);

-- Joining two client files moves these folders along with the documents.
do $$
declare d text := pg_get_functiondef('public.join_contact_into(uuid, uuid, text)'::regprocedure);
begin
  if d not like '%''client_folders''%' then
    if d not like '%''client_documents'',%' then raise exception 'join_contact_into has changed: add client_folders by hand'; end if;
    execute replace(d, '''client_documents'',', '''client_documents'', ''client_folders'',');
  end if;
end $$;
