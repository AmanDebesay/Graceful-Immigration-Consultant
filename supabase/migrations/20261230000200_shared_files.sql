-- Shared Files: the SharePoint folder all staff use from the dashboard. The owner connects it (function "shared-files").
alter table public.integration_settings
  add column if not exists shared_drive_id text,
  add column if not exists shared_folder_id text,
  add column if not exists shared_name text,
  add column if not exists shared_url text;
